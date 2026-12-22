import {randomUUID} from 'node:crypto'
import {accessSync,constants,realpathSync,statSync} from 'node:fs'
import {basename,isAbsolute,parse,relative} from 'node:path'
import {field,need,Notice} from './store.js'
import {homeKey} from './workspace-knowledge.js'
import {validateTarget} from './browser-journey.js'

// Preferences belong to the workspace. Execution authorization remains tied
// to a separate, reviewed plan and cannot be edited by saving this form.
export function initLocations(db){
  db.db.exec("CREATE TABLE IF NOT EXISTS browser_locations(home TEXT PRIMARY KEY,version TEXT NOT NULL,repo TEXT NOT NULL,url TEXT NOT NULL,folders TEXT NOT NULL)")
}
export function homepage(value,optional=false){
  const url=field(value,500,optional)
  if(!url&&optional)return ''
  try{validateTarget(url,'/home')}catch{throw new Notice('请填写本机或 HTTPS 项目首页，地址不带凭据、参数或片段。')}
  return url
}
function directory(input){
  const value=field(input,4096).replace(/^"([^"]+)"$/,'$1')
  const local=path=>isAbsolute(path)&&(process.platform!=='win32'||/^[a-z]:[\\/]/i.test(path))
  need(local(value)&&!/[^\S ]|[\x00-\x1f]/.test(value),'请填写本机文件夹的完整绝对路径')
  let root
  try{
    root=realpathSync.native(value)
    if(!statSync(root).isDirectory())throw Error()
    accessSync(root,constants.R_OK)
  }catch{throw new Notice('目录不存在或无法读取，请选择可访问的本机文件夹')}
  need(local(root)&&root!==parse(root).root,'请指定本机项目目录，不能选择整个磁盘')
  return root
}
function saved(room,r){
  const row=room.db.get('SELECT * FROM browser_locations WHERE home=?',homeKey(r))
  return row?{...row,folders:JSON.parse(row.folders)}:{version:'',folders:[]}
}
function entries(room,r,folders){
  const all=[{id:r.workspaceId,name:'当前工作区',path:r.workspace},...room.workspace.info().workspaces]
  const registered=[...new Map(all.filter(w=>w.path&&w.id).map(w=>[w.id,w])).values()]
    .map(w=>({id:w.id,name:w.name||basename(w.path),path:w.path}))
  return registered.concat(folders.map(({id,path})=>({id,path,name:basename(path),local:true})))
}
export function repository(room,r,id){
  if(!id||id===r.workspaceId)return r.workspace
  const item=entries(room,r,saved(room,r).folders).find(w=>w.id===id)
  need(item,'代码仓库不可用，请重新选择目录')
  if(item.local)need(directory(item.path)===item.path,'保存的目录指向已变化，请重新选择')
  return item.path
}
export function locations(room,r,project){
  const row=saved(room,r),repos=entries(room,r,row.folders)
  const approvedRepo=project?.approved?.ai.repo||r.workspaceId
  return {repos,approvedRepo,repo:row.repo||approvedRepo,homeUrl:row.url??project?.config.url??'',locationVersion:row.version}
}
function persist(room,r,row,repo,url){
  room.db.sql('INSERT OR REPLACE INTO browser_locations VALUES(?,?,?,?,?)',homeKey(r),randomUUID(),repo,url,JSON.stringify(row.folders))
}
export function saveLocation(room,r,p,project){
  const row=saved(room,r)
  need(p.locationVersion===row.version,'项目位置已在其他窗口更改，请重新展开验收面板')
  need(p.confirmed===true,'请确认要保存的项目位置')
  if(p.op==='removeLocation'){
    const id=field(p.repo,128)
    need(row.folders.some(x=>x.id===id),'仅可移除本工作区保存的本地目录')
    need(!room.db.get("SELECT 1 FROM browser_projects WHERE json_extract(content,'$.approved.ai.repo')=?",id),
      '该目录仍供已授权的验收使用，请先取消授权或确认其他项目')
    row.folders=row.folders.filter(x=>x.id!==id)
    persist(room,r,row,row.repo===id?r.workspaceId:row.repo,row.url)
    return
  }
  const url=homepage(p.url??row.url??project?.config.url??'',true)
  let repo=p.repo
  if(p.path!=null){
    const path=directory(p.path)
    const match=entries(room,r,row.folders).find(w=>relative(w.path,path)==='')
    if(match)repo=match.id
    else{
      repo='local-'+randomUUID()
      row.folders.push({id:repo,path})
    }
  }else repository(room,r,field(repo,128))
  persist(room,r,row,repo,url)
}
