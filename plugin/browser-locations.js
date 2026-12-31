import {randomUUID} from 'node:crypto'
import {sharePath} from './network-publish.js'
import {accessSync,constants,realpathSync,statSync} from 'node:fs'
import {basename,isAbsolute,parse,relative} from 'node:path'
import {field,need,Notice} from './store.js'
import {homeKey} from './workspace-knowledge.js'

// Preferences belong to the workspace. Execution authorization remains tied
// to a separate, reviewed plan and cannot be edited by saving this form.
export function initLocations(db){
  db.db.exec("CREATE TABLE IF NOT EXISTS workspace_resources(home TEXT PRIMARY KEY,version TEXT NOT NULL,content TEXT NOT NULL)")
  db.db.exec("CREATE TABLE IF NOT EXISTS session_repositories(home TEXT NOT NULL,session TEXT NOT NULL,repo TEXT NOT NULL,version TEXT NOT NULL,PRIMARY KEY(home,session));"+
    "CREATE TABLE IF NOT EXISTS workspace_git(home TEXT PRIMARY KEY,url TEXT NOT NULL);"+
    "CREATE TABLE IF NOT EXISTS repository_checkouts(home TEXT NOT NULL,url TEXT NOT NULL,repo TEXT NOT NULL,PRIMARY KEY(home,url))")
  db.db.exec("CREATE TABLE IF NOT EXISTS browser_locations(home TEXT PRIMARY KEY,version TEXT NOT NULL,repo TEXT NOT NULL,url TEXT NOT NULL,folders TEXT NOT NULL)")
}
export function homepage(value,optional=false){
  const url=field(value,500,optional)
  if(!url&&optional)return ''
  try{
    const u=new URL(url)
    if(u.username||u.password||u.search||u.hash||!/^\/[a-zA-Z0-9_/-]*$/.test(u.pathname)||
       !(u.protocol==='https:'||u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)))throw Error()
  }catch{throw new Notice('请填写本机或 HTTPS 项目首页，地址不带凭据、参数或片段。')}
  return url
}
export function directory(input){
  const value=field(input,4096).replace(/^"([^"]+)"$/,'$1')
  const local=path=>isAbsolute(path)&&(process.platform!=='win32'||/^[a-z]:[\\/]/i.test(path)||sharePath(path))
  need(local(value)&&!/[^\S ]|[\x00-\x1f]/.test(value),'请填写项目目录的完整绝对路径，Windows 也可用 SMB 共享子目录')
  let root
  try{
    root=realpathSync.native(value)
    if(!statSync(root).isDirectory())throw Error()
    accessSync(root,constants.R_OK)
  }catch{throw new Notice('目录不存在或无法读取，请选择 DSH 后端可访问的文件夹')}
  need(local(root)&&root!==parse(root).root,'请指定项目子目录，不能选择整个磁盘或共享根目录')
  return root
}
function saved(room,r){
  const row=room.db.get('SELECT * FROM browser_locations WHERE home=?',homeKey(r))
  if(row)return {...row,folders:JSON.parse(row.folders)}
  // Existing installations may have a homepage only in the approved project.
  const legacy=room.db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='browser_projects'")&&
    room.db.get("SELECT json_extract(content,'$.config.url') url FROM browser_projects WHERE scope=?",JSON.stringify([r.workspaceId,r.workspace,r.team]))
  return {version:'',folders:[],url:legacy?.url}
}
function entries(room,r,folders){
  const all=[{id:r.workspaceId,name:'当前工作区',path:r.workspace},...(room.workspace.info?.().workspaces||[])]
  const registered=[...new Map(all.filter(w=>w.path&&w.id).map(w=>[w.id,w])).values()]
    .map(w=>({id:w.id,name:w.name||basename(w.path),path:w.path}))
  return registered.concat(folders.map(({id,path})=>({id,path,name:basename(path),local:true})))
}
// No implicit working-directory default may hide an explicitly configured remote.
// Already reviewed plans always pass a pinned directory, even for legacy scans.
export const REMOTE=':git:'
function preference(room,r){
  const row=saved(room,r)
  const home=homeKey(r),session=r.session||r.sessionId
  const local=session&&room.db.get('SELECT repo,version FROM session_repositories WHERE home=? AND session=?',home,session)
  const git=room.db.get('SELECT url FROM workspace_git WHERE home=?',home)?.url||''
  const source=local?.repo?'session':row.repo?'workspace':git?'git':'none'
  const checkout=source==='git'&&room.db.get('SELECT repo FROM repository_checkouts WHERE home=? AND url=?',home,git)?.repo
  const repo=local?.repo||row.repo||checkout||(git?REMOTE:r.workspaceId)
  const locationVersion=local?.version?row.version+'|'+local.version:row.version
  return {row,source,repo,git,sessionRepo:local?.repo||'',workspaceRepo:row.repo||'',locationVersion}
}
function resolveRepository(room,r,id,verify=false){
  if(!id)id=preference(room,r).repo
  need(id!==REMOTE,'当前仅绑定 Git 地址，请先准备本地代码再扫描')
  if(id===r.workspaceId)return verify?directory(r.workspace):r.workspace
  const item=entries(room,r,saved(room,r).folders).find(w=>w.id===id)
  need(item,'代码仓库不可用，请重新选择目录')
  if(item.local)need(directory(item.path)===item.path,'保存的目录指向已变化，请重新选择')
  return verify&&!item.local?directory(item.path):item.path
}
export function repository(room,r,id){return resolveRepository(room,r,id)}
export function bindingInfo(room,r){
  const {source,repo,git}=preference(room,r)
  if(source==='none')return null
  if(repo===REMOTE)return {source,url:git}
  try{return {source,path:resolveRepository(room,r,repo,true),url:git||undefined}}
  catch{return {source,unavailable:true,url:git||undefined}}
}
export function locations(room,r,project){
  const {row,...selection}=preference(room,r),repos=entries(room,r,row.folders)
  const approvedRepo=project?.approved?.ai.repo||project?.scanRepo||r.workspaceId
  return {...selection,repos,approvedRepo,homeUrl:row.url??project?.config.url??''}
}
function persist(room,r,row,repo,url){
  room.db.sql('INSERT OR REPLACE INTO browser_locations VALUES(?,?,?,?,?)',homeKey(r),randomUUID(),repo,url,JSON.stringify(row.folders))
}
function pick(room,r,row,p){
  if(p.path!=null){
    const path=directory(p.path)
    const match=entries(room,r,row.folders).find(w=>relative(w.path,path)==='')
    if(match)return match.id
    const id='local-'+randomUUID()
    row.folders.push({id,path})
    return id
  }
  if(p.repo==='')return ''
  const id=field(p.repo,128)
  directory(repository(room,r,id))
  return id
}
function sessionBinding(room,r,repo){
  const session=field(r.session||r.sessionId,128)
  room.db.sql('INSERT OR REPLACE INTO session_repositories VALUES(?,?,?,?)',homeKey(r),session,repo,randomUUID())
}
// Register directories without implicitly redirecting a session, changing
// the default repository or authorizing execution against any site.
export function registerResourceFolder(room,r,path){
  const {row}=preference(room,r)
  const count=row.folders.length
  const id=pick(room,r,row,{path})
  if(row.folders.length!==count)persist(room,r,row,row.repo||'',row.url||'')
  return id
}
export function rememberCheckout(room,r,url,path){
  const {row,git,repo}=preference(room,r)
  need(url===git&&repo===REMOTE,'仓库绑定已更改，请重新核对')
  const id=pick(room,r,row,{path})
  room.db.sql('INSERT OR REPLACE INTO repository_checkouts VALUES(?,?,?)',homeKey(r),git,id)
  persist(room,r,row,row.repo||'',row.url||'')
}
export function gitAddress(value){
  const input=field(value,1024,true)
  if(!input)return ''
  const msg='请使用 HTTPS、ssh:// 或 git@主机:组织/仓库 地址，不含密码、令牌、查询参数或片段'
  need(!/[\s\\?#%\x00-\x1f]/.test(input)&&!/\/\.{1,2}(\/|$)/.test(input),msg)
  const scp=/^git@([a-z0-9.-]+):([^/].*)$/i.exec(input)
  const parsed=URL.parse(scp?'ssh://git@'+scp[1]+'/'+scp[2]:input)
  need(parsed&&/^(https:\/\/|ssh:\/\/|git@)/i.test(input)&&parsed.hostname&&!parsed.password&&
    (parsed.protocol==='https:'&&!parsed.username||parsed.protocol==='ssh:'&&(!parsed.username||parsed.username==='git'))&&
    /^\/[\p{L}\p{N}._~-]+(?:\/[\p{L}\p{N}._~-]+)*\/?$/u.test(decodeURI(parsed.pathname)),msg)
  return input
}
export function saveBinding(room,r,p,project){
  const {row,locationVersion}=preference(room,r)
  need(p.confirmed===true&&p.locationVersion===locationVersion,'仓库绑定已变化，请刷新后重新确认')
  const url=row.url??project?.config.url??''
  const count=row.folders.length
  const repo=pick(room,r,row,p)
  if(p.scope==='session'){
    sessionBinding(room,r,repo)
    if(count!==row.folders.length)persist(room,r,row,row.repo||'',url)
  }else{
    need(p.scope==='workspace'&&r.workspaceId,'请选择工作区或会话')
    room.db.sql('INSERT OR REPLACE INTO workspace_git VALUES(?,?)',homeKey(r),gitAddress(p.git))
    persist(room,r,row,repo,url)
  }
}
export function saveLocation(room,r,p,project){
  const {row,locationVersion,sessionRepo,repo:effective}=preference(room,r)
  need(p.locationVersion===locationVersion,'项目位置已在其他窗口更改，请重新展开验收面板')
  need(p.confirmed===true,'请确认要保存的项目位置')
  if(p.op==='removeLocation'){
    const id=field(p.repo,128)
    need(row.folders.some(x=>x.id===id),'仅可移除本工作区保存的本地目录')
    need(!room.db.get('SELECT 1 FROM session_repositories WHERE home=? AND repo=?',homeKey(r),id),'仍有会话绑定此目录，请先解除会话绑定')
    need(!room.db.get("SELECT 1 FROM workspace_resources w,json_each(w.content,'$.repos') m WHERE w.home=? AND json_extract(m.value,'$.id')=?",homeKey(r),id),
      '项目资源仍在使用此目录，请先移除仓库绑定')
    row.folders=row.folders.filter(x=>x.id!==id)
    room.db.sql('DELETE FROM repository_checkouts WHERE home=? AND repo=?',homeKey(r),id)
    persist(room,r,row,row.repo===id?'':row.repo||'',row.url)
    return
  }
  const url=homepage(p.url??row.url??project?.config.url??'',true)
  let workspaceRepo=row.repo||''
  // Editing the homepage or authorizing a plan must never promote a session
  // choice to the workspace default, or pin the inherited default to a chat.
  if(p.path!=null||p.repo!==effective){
    const id=pick(room,r,row,p)
    if(sessionRepo)sessionBinding(room,r,id)
    else workspaceRepo=id
  }
  persist(room,r,row,workspaceRepo,url)
}
