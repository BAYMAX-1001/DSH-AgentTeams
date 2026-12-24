// Aggregate only directories and documents that the local owner has bound.
// Keep the primary repository's module selection and per-file read guards.
import {lstat} from 'node:fs/promises'
import {basename,join,relative,isAbsolute,sep} from 'node:path'
import {gitRun} from './repository-git.js'
import {fingerprint} from './workspace-knowledge.js'
import {resourcesFor,roles,resourceIndex,fileChoices,fileId,filePathId,knowledgeChoices,workspaceResourceRevision} from './workspace-resources.js'
import {repository,directory} from './browser-locations.js'
import {scanProject} from './browser-project.js'
import {moduleSettings,selectedModules,liveModuleRevision} from './browser-modules.js'
import {buildDesign} from './browser-design.js'
import {operations} from './browser-journey.js'
import {need} from './store.js'

async function head(root,signal){
  try{
    const entry=await lstat(join(root,'.git'))
    if(!entry.isDirectory()&&!entry.isFile())return ''
    const hash=await gitRun(root,['rev-parse','--verify','HEAD'],signal)
    if(/^[0-9a-f]{40,64}$/i.test(hash))return hash
  }catch{signal?.throwIfAborted()}
  return ''
}
export async function resourceContext(room,r,index,repo,signal){
  const settings=resourcesFor(room,r)
  const primary={id:repo,index,name:basename(index.root),role:'primary',prefix:''}
  const repos=[primary],pinned=[],locked=[]
  let code=0,materials=0
  for(const item of settings.repos){
    if(!relative(index.root,item.path)){
      if(item.id!==repo){
        await resourceIndex(room,r,item,signal)
        primary.alias=item.id
      }
      primary.role=item.role
    }else{
      need(item.id!==repo,'项目仓库目录已变更，请核对绑定')
      const extra=await resourceIndex(room,r,item,signal)
      const prefix=roles[item.role]+'-'+repos.length+'-'+item.name+'/'
      repos.push({...item,index:extra,prefix})
    }
  }
  const excluded=new Set(settings.exclude.filter(x=>x.kind==='file').map(x=>x.pathId||x.id))
  const included=settings.include.filter(x=>x.kind==='file')
  for(const item of repos){
    const {id,role,index}=item
    const nested=repos.map(x=>relative(index.root,x.index.root))
      .filter(x=>x&&!isAbsolute(x)&&x!=='..'&&!x.startsWith('..'+sep)).map(x=>x.split(sep).join('/')+'/')
    // A nested test repository can never introduce executable routes via
    // the surrounding source repository. Analyse its files as evidence only.
    const valid=f=>!nested.some(dir=>f.name.startsWith(dir))&&(!excluded.size||
      !excluded.has(filePathId(index.root,f.name))&&!excluded.has(fileId(index.root,f.name)))
    item.index=role==='test'?{...index,files:[]}:nested.length||excluded.size?{...index,files:index.files.filter(valid)}:index
    if(role!=='test'&&item!==primary){
      const options=moduleSettings(room,r,index)
      item.modules=selectedModules(index,options.paths)??index.modules.map(m=>m.path)
      item.revision=options.revision
      locked.push([id,options.revision])
      const enabled=new Set(item.modules)
      code+=item.index.files.filter(f=>f.kind==='code'&&enabled.has(f.module)).length
    }
    if(!settings.version)continue
    const selected=included.filter(x=>x.repo===id||x.repo===item.alias)
    if(role!=='test'&&!selected.length)continue
    const choices=fileChoices(index,id,role).filter(valid)
    const files=new Map(index.files.map(f=>[f.name,f]))
    const byId=new Map(choices.map(x=>[x.id,x]))
    const allowed=selected.length?selected.map(x=>{
      const found=byId.get(x.id)
      need(found&&found.version===x.version,'已指定的仓库资料缺失或版本变化，请在项目资源中重新选择')
      return found
    }):choices
    for(const file of allowed){
      if(file.type==='code')continue
      pinned.push({...file,index,file:files.get(file.name),auto:!selected.length,group:role==='primary'?'工作区仓库':roles[role]+'仓 · '+item.name})
      locked.push([id,file.id,file.version])
      materials++
    }
  }
  const chosenIds=new Set(pinned.map(x=>x.id))
  need(included.every(x=>chosenIds.has(x.id)),'有指定资料不属于本次仓库，请在项目资源中核对绑定或移除旧选择')
  materials+=settings.include.filter(x=>x.kind!=='file').length
  const resourceSummary={code,materials,text:settings.version?
    '项目资源 · 附加源码 '+code+' 份，指定资料与用例 '+materials+' 份。生成时一并分析。':''}
  const knowledge=settings.include.filter(x=>x.kind==='knowledge')
  function check(){
    need(workspaceResourceRevision(room,r)===settings.version,'项目资源已变化，请重新生成')
    for(const item of settings.repos)
      need(!relative(directory(repository(room,r,item.id)),item.path),'资源仓库已变化，请重新核对')
    for(const item of repos)
      if(item.revision)need(liveModuleRevision(room,r,item.index)===item.revision,'附加仓库的验收模块已变化，请重新生成')
    if(knowledge.length){
      const visible=new Map(knowledgeChoices(room,r).map(row=>[row.id,row.version]))
      need(knowledge.every(x=>visible.get(x.id)===x.version),'所选知识的版本或可见范围已变化，请在项目资源中重新选择')
    }
  }
  return {settings,repos,pinned,locked,resourceSummary,check}
}
export async function scanResources(context,requirements,baseline={},options={}){
  const {repos,settings}=context
  if(!settings.version)return scanProject(repos[0].index.root,requirements,baseline,{...options,index:repos[0].index})
  const {signal}=options,files={},sources=[],front=[],back=[],warnings=[],snapshots=[]
  const read=new WeakMap()
  let base,limited=false
  for(const item of repos){
    const {id,name,role,index,prefix}=item
    const prior={}
    for(const [file,record] of Object.entries(baseline))if(file.startsWith(prefix))prior[file.slice(prefix.length)]=record
    const modules=role==='test'?[]:item===repos[0]?options.modules:item.modules
    const result=await scanProject(index.root,requirements,prior,{signal,index,modules,includeNames:role==='test'||prefix?[]:options.includeNames})
    base??=result
    limited||=result.plan.limited
    const commit=await head(index.root,signal)
    snapshots.push({id,name,role,commit,hash:result.plan.hash})
    warnings.push(...result.warnings)
    for(const [path,row] of Object.entries(result.files))files[prefix+path]=row
    for(const source of result.sources){
      source.name=prefix+source.name
      if(!source.test&&!source.doc){
        if(role==='frontend'&&!source.server&&!source.mini)source.ui=true
        if(role==='backend')source.service=true
        if(source.ui||source.mini)front.push(source.name)
        if(source.server||source.service&&!source.ui)back.push(source.name)
      }
      read.set(source,result.excerpt)
      sources.push(source)
    }
  }
  const changed=Object.keys(files).filter(k=>files[k].hash!==baseline[k]?.hash).concat(Object.keys(baseline).filter(k=>!Object.hasOwn(files,k)))
  const hash=fingerprint([settings.version,snapshots])
  const plan={...base.plan,limited,count:Object.keys(files).length,front,back,changed,hash,steps:operations}
  plan.design=buildDesign(sources,plan,requirements)
  plan.api=plan.design.resources[0]?.list||plan.api
  return {...base,sources,files,plan,snapshots,warnings,excerpt:source=>read.get(source)(source)}
}
