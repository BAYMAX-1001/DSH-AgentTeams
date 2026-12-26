import {field,need} from './store.js'
import {homeKey,fingerprint} from './workspace-knowledge.js'
import {indexProject,projectModuleTypes,cachedProject} from './project-index.js'
import {repository} from './browser-locations.js'
import {locateProject} from './project-locator.js'
import {projectImpact} from './project-impact.js'
import {allowedSource,sourceRules,sourceRepos} from './project-references.js'
import {resourcesFor,workspaceResourceRevision} from './workspace-resources.js'

// Saved test scope is a preference, never an approval to run a plan.
function key(r,index){return fingerprint([homeKey(r),index.root])}
export function moduleSettings(room,r,index){
  if(room.db?.db)room.db.db.exec('CREATE TABLE IF NOT EXISTS browser_modules(scope TEXT PRIMARY KEY,paths TEXT NOT NULL)')
  const scope=key(r,index)
  const row=room.db?.get('SELECT paths FROM browser_modules WHERE scope=?',scope)
  const paths=row?JSON.parse(row.paths):null
  const overrides=index.overrides||[]
  return {paths,overrides,revision:fingerprint([scope,paths,overrides])}
}
export function selectedModules(index,paths){
  if(paths==null)return undefined
  const valid=new Set(index.modules.filter(m=>m.kinds.code).map(m=>m.path))
  need(Array.isArray(paths)&&paths.length<=valid.size&&paths.every(p=>valid.has(p))&&new Set(paths).size===paths.length,
    '所选模块已变更，请重新识别并核对验收范围')
  return [...paths].sort()
}
export function describeProject(room,r,index){
  const {modules,stats,changes,complete,diagnostics,directories}=index
  return {...moduleSettings(room,r,index),modules,stats,complete,
    changes:Object.fromEntries(Object.entries(changes).map(([k,v])=>[k,v.length])),
    diagnostics:diagnostics.slice(0,40),issues:stats.errors,directories}
}
const changing=new Set()
export function liveModuleRevision(room,r,index){
  if(changing.has(key(r,index)))return null
  const live=cachedProject(index.root,{db:room.db,scope:homeKey(r)})
  return moduleSettings(room,r,live||index).revision
}
export async function projectAction(room,r,p){
  const root=repository(room,r,p.repo),opts={db:room.db,scope:homeKey(r)}
  const selection=resourcesFor(room,r)
  const lookup=p.op==='locate'||p.op==='impact'
  const authorized=now=>!lookup||p.repo===now.workspaceId&&!!p.repo||
    sourceRepos(room,now,selection).some(repo=>repo.path===root&&(!p.repo||p.repo===repo.id||p.repo===repo.alias))
  need(authorized(r),'请先绑定要检索的项目仓库')
  const index=await indexProject(root,{...opts,refresh:p.op==='projectIndex'&&p.refresh===true})
  const current=()=>{
    const now=room.group.current(r.session,r.bindingId)
    need(homeKey(now)===opts.scope&&repository(room,now,p.repo)===root&&workspaceResourceRevision(room,now)===selection.version&&authorized(now),
      '仓库或项目资料已变更，请刷新后重试')
  }
  current()
  if(p.op==='projectIndex')return describeProject(room,r,index)
  if(lookup){
    const repo={id:p.repo,path:index.root,rules:sourceRules(selection)}
    index.files=index.files.filter(f=>allowedSource(selection,'file',repo,f.name,f.version))
    const query=field(p.query||'',400,true)
    need(query,'请输入业务关键词或文件相对路径')
    if(p.op==='locate')return locateProject(index,query,{limit:24})
    const file=field(p.file,4096)
    need(p.confirmed===true&&index.files.some(f=>f.name===file),'请选择索引中的文件进行影响分析')
    const result=await projectImpact(index,{query,file,limit:24,guard:current,repo:p.repo})
    current()
    return result
  }
  const scope=key(r,index)
  need(p.confirmed===true&&!changing.has(scope),'请确认本次修改，或等待其他设置保存完成')
  const previous=moduleSettings(room,r,index)
  need(previous.revision===p.revision,'模块设置已变化，请重新识别')
  changing.add(scope)
  try{
    if(p.op==='saveModules'){
      need(p.paths!==undefined,'请先选择验收模块')
      const paths=selectedModules(index,p.paths)
      if(paths)room.db.sql('INSERT OR REPLACE INTO browser_modules VALUES(?,?)',scope,JSON.stringify(paths))
      else room.db.sql('DELETE FROM browser_modules WHERE scope=?',scope)
      return describeProject(room,r,index)
    }
    need(p.op==='classifyModule'&&typeof p.path==='string'&&(p.path==='.'||index.directories.includes(p.path)),'请选择项目内的实际目录')
    const overrides=previous.overrides.filter(o=>o.path!==p.path)
    if(p.type!=='auto'){
      need(projectModuleTypes.includes(p.type),'此模块类型不可用')
      overrides.push({path:p.path,type:p.type})
    }
    const changed=await indexProject(root,{...opts,overrides})
    current()
    return describeProject(room,r,changed)
  }finally{changing.delete(scope)}
}
