import {need} from './store.js'
import {fileChoices,isExcluded,knowledgeChoices,deliveryChoices,roles} from './workspace-resources.js'
import {moduleSettings,selectedModules} from './browser-modules.js'

// Use the same scoped, filtered indexes for the picker, generation and review.
// No path or file reference supplied by a client is ever opened directly.
export function materialOptions(room,r,context,feed,notes){
  const {repos,settings,pinned}=context
  const fixed=new Set(settings.include.map(x=>x.kind+':'+x.id))
  const options=new Map()
  function add(item,group){
    if(isExcluded(settings,item))return
    const {kind,id,name,version,ordinal,repo}=item
    options.set(id,{kind,id,name,version,ordinal,repo,group,test:!!item.test,pinned:fixed.has(kind+':'+id)})
  }
  for(const row of feed)if(row.supported)add(row,row.group)
  for(const row of notes)add(row,row.group)
  for(const item of repos){
    if(item.role==='test')continue
    const paths=item.modules??selectedModules(item.index,moduleSettings(room,r,item.index).paths)
    const scope=paths&&new Set(paths)
    const index={...item.index,files:item.index.files.filter(f=>
      (f.kind==='doc'||f.kind==='test')&&(!scope||scope.has(f.module)))}
    const label=item===repos[0]?'代码仓库':roles[item.role]+'仓 · '+item.name
    for(const row of fileChoices(index,item.id,item.role))add(row,label)
  }
  for(const item of pinned)add(item,item.group)
  return options
}

// A manual run replaces the implicit evidence set for this plan only.
// Keep repository roles, exclusions and version checks intact.
export async function selectedContext(room,r,context,selection,feed){
  if(selection===undefined)return context
  need(Array.isArray(selection),'请重新确认验收资料')
  feed??=selection.some(x=>x.kind==='delivery')?await deliveryChoices(room,r):[]
  const notes=selection.some(x=>x.kind==='knowledge')?knowledgeChoices(room,r):[]
  const options=materialOptions(room,r,context,feed,notes)
  const pinned=[],include=[],seen=new Set()
  const indexes=new Map(context.repos.map(x=>[x.id,x.index]))
  const existing=new Map(context.pinned.map(x=>[x.id,x]))
  const files=new Map()
  for(const ref of selection){
    const row=options.get(ref.id)
    need(row&&!seen.has(row.id)&&ref.kind===row.kind&&row.version===ref.version&&row.repo===ref.repo,
      '所选资料已变更或不再可用，请重新选择')
    seen.add(row.id)
    const item={...row,test:ref.test===true}
    if(row.kind!=='file'){include.push(item);continue}
    const known=existing.get(row.id)
    const index=known?.index||indexes.get(row.repo)
    if(!files.has(index))files.set(index,new Map(index.files.map(f=>[f.name,f])))
    const file=known?.file||files.get(index).get(row.name)
    need(file&&file.version===row.version,'仓库资料已变化，请重新选择')
    pinned.push({...item,index,file})
  }
  const check=()=>{
    context.check()
    if(include.some(x=>x.kind==='knowledge')){
      const current=new Map(knowledgeChoices(room,r).map(x=>[x.id,x.version]))
      need(include.every(x=>x.kind!=='knowledge'||current.get(x.id)===x.version),'所选知识已变化，请重新生成')
    }
  }
  return {...context,explicit:true,pinned,locked:[],check,settings:{...context.settings,include},
    resourceSummary:{text:'本次指定 '+selection.length+' 份项目资料，未自动追加其他文档或用例。'}}
}
