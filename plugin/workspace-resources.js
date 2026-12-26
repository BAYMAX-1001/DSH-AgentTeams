import {randomUUID} from 'node:crypto'
import {basename,relative,resolve} from 'node:path'
import {field,need} from './store.js'
import {fingerprint,homeKey} from './workspace-knowledge.js'
import {directory,homepage,initLocations,locations,registerResourceFolder,repository} from './browser-locations.js'
import {supported,limit} from './document-text.js'
import {indexProject,canonicalRoot} from './project-index.js'

export const roles={frontend:'前端',backend:'后端',fullstack:'全栈',test:'测试用例'}
const environments={local:'本地',test:'测试',staging:'预发布'}
function saved(room,r){
  const db=room?.db
  if(!db?.get||!r?.workspace||!db.get("SELECT 1 FROM sqlite_master WHERE name='workspace_resources' AND type='table'"))return null
  const row=db.get('SELECT version,content FROM workspace_resources WHERE home=?',homeKey(r))
  return row&&{...JSON.parse(row.content),version:row.version}
}
export function workspaceResourceRevision(room,r){
  return saved(room,r)?.version||''
}
export function resourcesFor(room,r){
  const value=saved(room,r)
  if(!value)return {version:'',repos:[],include:[],exclude:[],environments:[]}
  const visible=item=>item.kind!=='delivery'||item.session===r.session
  return {...value,include:value.include.filter(visible),exclude:value.exclude.filter(visible)}
}

const same=(a,b)=>a.kind===b.kind&&(a.id===b.id||a.kind==='delivery'&&a.key===b.key&&a.index===b.index)
export function isExcluded(settings,row){
  return settings.exclude.some(x=>same(x,row))
}
export function classifyDelivery(name){
  if(/测试报告|验收报告|test.report|acceptance.report/i.test(name))return '验收报告'
  if(/测试|用例|回归|test|cases?|regression|\.feature$/i.test(name))return '测试用例'
  if(/接口|api\b|openapi|swagger/i.test(name))return '接口文档'
  if(/需求|规格|产品|requirements?|prd\b|specification/i.test(name))return '需求文档'
  if(/设计|架构|方案|原型|design|architecture/i.test(name))return '设计文档'
  return '开发交付'
}
export async function deliveryChoices(room,r){
  const choices=[]
  for(const m of [...await room.group.feed(r.session,r.bindingId)].reverse()){
    if(m.deleted||!(m.kind==='reply'||m.mine||m.key.startsWith('a:')))continue
    for(const f of m.media||[]){
      const ordinal=m.fileVersions?.[f.index]
      if(!ordinal)continue
      const ref={key:m.key,run:m.run,version:m.version,index:f.index,ordinal}
      const category=classifyDelivery(f.name)
      choices.push({kind:'delivery',id:fingerprint(ref),name:f.name,version:m.version,key:m.key,index:f.index,
        category,ref,ordinal,session:r.session,shared:m.kind!=='reply',group:'交付中心',test:category==='测试用例',
        supported:supported.test(f.name)&&f.bytes<=limit})
    }
  }
  return choices
}
export function knowledgeChoices(room,r){
  return room.db.all(`SELECT m.id,m.title AS name,m.version,h.public,h.category
    FROM group_memory m JOIN group_memory_home h ON h.id=m.id
    LEFT JOIN group_memory_state s ON s.id=m.id
    WHERE m.scope='team' AND coalesce(s.paused,0)=0 AND (h.home=? OR h.public=1)
    ORDER BY m.updated DESC`,homeKey(r)).map(x=>({...x,kind:'knowledge',group:x.public?'公共知识':'工作区知识'}))
}
export function readKnowledge(room,r,item){
  const row=room.db.get(`SELECT coalesce(d.extracted,m.body) AS text FROM group_memory m
    JOIN group_memory_home h ON h.id=m.id LEFT JOIN group_memory_state s ON s.id=m.id
    LEFT JOIN group_documents d ON d.id=m.id
    WHERE m.scope='team' AND coalesce(s.paused,0)=0 AND (h.home=? OR h.public=1) AND m.id=? AND m.version=?`,
    homeKey(r),item.id,item.version)
  need(row,'所选知识的版本或可见范围已变更，请在项目资源中重新选择')
  return row.text
}
export const fileId=(root,name)=>fingerprint([root,name])
// A path under a bound subproject may also be addressed via its parent.
// Use the same identity for both without exposing absolute paths in plans.
export function filePathId(root,name){
  const path=resolve(root,name)
  return fingerprint(process.platform==='win32'?path.toLowerCase():path)
}
export function caseFile(f){
  return f.kind==='test'||f.kind==='doc'||f.kind==='code'||(f.kind==='config'&&
    /\.(?:json|ya?ml)$/i.test(f.name)&&!/(^|\/)(package|tsconfig|jsconfig|appsettings)\./i.test(f.name))
}
export function fileChoices(index,repo,role){
  return index.files.filter(f=>!f.binary||supported.test(f.name)&&f.size<=limit)
    .filter(f=>role==='test'?caseFile(f):['code','test','doc'].includes(f.kind))
    .map(f=>({kind:'file',id:fileId(index.root,f.name),pathId:filePathId(index.root,f.name),name:f.name,version:f.version,repo,
      type:role==='test'?'test':f.kind,test:role==='test'||f.kind==='test'}))
}
export async function resourceIndex(room,r,item,signal){
  const path=await canonicalRoot(repository(room,r,item.id))
  need(!relative(path,item.path),'仓库目录已变化，请在项目资源中重新选择')
  return indexProject(path,{db:room.db,scope:homeKey(r),signal})
}
const identity=({kind,id,version,repo,name,session,key,index,ordinal,test,type,pathId})=>kind==='delivery'?
  {kind,id,version,session,key,index,ordinal,test}:kind==='file'?{kind,id,version,repo,name,test,type,pathId}:{kind,id,version}
const current=(room,p)=>{
  const r=room.group.current(p.session,p.bindingId)
  need(r.kind==='team'&&r.team===p.team&&r.bindingId===p.bindingId&&!r.denied&&!r.archived&&r.active&&!r.pending,'请从当前团队主会话管理项目资源')
  return r
}
async function available(room,r){
  let deliveries=[],warning=''
  try{deliveries=await deliveryChoices(room,r)}
  catch{warning='交付中心暂时不可用，无法添加交付文件。'}
  return {deliveries,knowledge:knowledgeChoices(room,r),warning}
}
function validatedRepos(room,r,rows){
  need(Array.isArray(rows),'请选择仓库列表')
  const repos=[]
  for(const row of rows){
    const id=field(row?.id,128),role=field(row.role,16)
    need(Object.hasOwn(roles,role),'仓库类型无效')
    const path=directory(repository(room,r,id))
    need(!repos.some(x=>x.id===id||!relative(x.path,path)),'同一目录不能重复绑定')
    repos.push({id,role,name:basename(path),path})
  }
  return repos
}
function validatedEnvironments(rows){
  const used=new Set()
  need(Array.isArray(rows),'请填写环境网址')
  return rows.map(row=>{
    const id=field(row?.id,16)
    need(Object.hasOwn(environments,id)&&!used.has(id),'环境类型无效或重复')
    used.add(id)
    return {id,name:environments[id],url:homepage(row.url)}
  })
}
async function validateSelection(room,r,settings,selection){
  const availableItems=await available(room,r)
  const map=new Map([...availableItems.knowledge,...availableItems.deliveries.filter(d=>d.supported)].map(c=>[c.kind+c.id,c]))
  const indexes=new Set(),seen=new Set()
  for(const key of ['include','exclude']){
    const rows=selection[key]||[]
    need(Array.isArray(rows),'请选择资料')
    for(const row of rows){
      need(row&&typeof row.kind==='string'&&typeof row.id==='string','资料无效')
      if(row.kind==='file'&&!indexes.has(row.repo)){
        const repo=settings.repos.find(item=>item.id===row.repo)
        const primary=locations(room,r).repo
        need(repo||row.repo===primary,'请先绑定资料所在仓库')
        const index=repo?await resourceIndex(room,r,repo):await indexProject(repository(room,r,primary),{db:room.db,scope:homeKey(r)})
        for(const f of fileChoices(index,row.repo,repo?.role))map.set(f.kind+f.id,f)
        indexes.add(row.repo)
      }
      const k=row.kind+row.id,c=map.get(k)
      const identityKey=c?.pathId||k
      need(c&&!seen.has(identityKey)&&c.version===row.version&&(c.kind!=='file'||c.repo===row.repo),'选择重复或版本已变化，请刷新项目资源并重新选择')
      need(key==='exclude'||c.type!=='code','源码随仓库自动纳入，不能指定为测试资料')
      seen.add(identityKey)
      settings[key].push(identity(c))
    }
  }
}
export async function workspaceResources(room,p){
  const checked=await room.workspace.checkSource(p.session)
  need(checked?.session===p.session&&checked.bindingId===p.bindingId&&checked.team===p.team,'团队会话已变化')
  const r=current(room,p)
  initLocations(room.db)
  const value=resourcesFor(room,r),selection=locations(room,r)
  if(p.op==='status')return {...value,repo:selection.repo,homeUrl:selection.homeUrl,locationVersion:selection.locationVersion}
  if(p.op==='files'){
    const id=field(p.repo,128),role=field(p.role||'',16,true)
    need(!role||Object.hasOwn(roles,role),'仓库类型无效')
    const path=repository(room,r,id)
    const index=await indexProject(path,{db:room.db,scope:homeKey(r)})
    current(room,p)
    need(repository(room,r,id)===path,'仓库已变化，请重新选择')
    return {files:fileChoices(index,id,role),complete:index.complete}
  }
  if(p.op==='register'){
    need(p.confirmed===true&&p.locationVersion===selection.locationVersion,'请刷新后再登记目录')
    const path=directory(p.path)
    await canonicalRoot(p.path.trim().replace(/^"([^"]+)"$/,'$1'))
    current(room,p)
    need(locations(room,r).locationVersion===selection.locationVersion,'仓库列表已变化，请刷新')
    const repo=registerResourceFolder(room,r,path)
    const updated=locations(room,r)
    return {repo,folders:updated.repos,locationVersion:updated.locationVersion}
  }
  if(p.op==='save'){
    const proposed={repos:validatedRepos(room,r,p.repos),environments:validatedEnvironments(p.environments),include:[],exclude:[]}
    need(p.confirmed===true&&p.version===value.version&&p.locationVersion===selection.locationVersion,'项目资源已变化，请刷新后确认')
    await validateSelection(room,r,proposed,p)
    current(room,p)
    need(workspaceResourceRevision(room,r)===p.version&&locations(room,r).locationVersion===p.locationVersion,'项目资源已变化，请刷新后确认')
    need(fingerprint(validatedRepos(room,r,p.repos))===fingerprint(proposed.repos),'目录已变化，请重新选择')
    const old=saved(room,r)
    // Session attachments stay scoped even when another conversation saves.
    for(const k of ['include','exclude'])
      proposed[k].push(...(old?.[k]||[]).filter(x=>x.kind==='delivery'&&x.session!==r.session))
    room.db.sql('INSERT OR REPLACE INTO workspace_resources VALUES(?,?,?)',homeKey(r),randomUUID(),JSON.stringify(proposed))
  }else need(p.op==='catalog','项目资源操作无效')
  const assets=await available(room,r)
  current(room,p)
  const active=locations(room,r)
  return {...resourcesFor(room,r),...assets,repo:active.repo,homeUrl:active.homeUrl,folders:active.repos,
    locationVersion:active.locationVersion}
}
