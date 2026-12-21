import {join,resolve,relative,basename,sep,isAbsolute} from 'node:path'
import {lstatSync, mkdirSync, readdirSync,readFileSync,realpathSync,writeFileSync,statSync} from 'node:fs'
import {need,field} from './store.js'
import {audit} from './policy.js'
export function directory(db,task){
  return db.get('SELECT workspace FROM team_rooms WHERE thread=?',task.id)?.workspace||join(db.base,'workspaces',task.snap.kind==='team'?'teams':'agents',task.snap.id,task.id)
}
function inside(root,path){
  const r=relative(realpathSync(root),realpathSync(path))
  return !isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+sep)
}
export function prepare(db,task){
  const root=directory(db,task)
  mkdirSync(root,{recursive:true})
  need(inside(db.base,root)&&!lstatSync(root).isSymbolicLink(),'工作目录无效')
  for(const name of ['shared','deliverables']){
    const folder=join(root,name)
    mkdirSync(folder,{recursive:true})
    need(inside(root,folder)&&!lstatSync(folder).isSymbolicLink(),'项目子目录无效')
  }
  return root
}
export function prepareOutput(db,task,path){
  need(/^deliverables\/[a-f0-9]{8}\/member-\d+-v\d+$/.test(path),'交付目录无效')
  const root=prepare(db,task)
  let dir=root
  for(const part of path.split('/')){
    dir=join(dir,part)
    mkdirSync(dir,{recursive:true})
    need(inside(root,dir)&&!lstatSync(dir).isSymbolicLink(),'成员交付目录无效')
  }
}
export function files(db,detail) {
  const root=detail.cwd,out=[]
  const code=detail.window?.code||db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='workspace_code_tasks'")&&db.get('SELECT 1 FROM workspace_code_tasks WHERE thread=?',detail.id)
  let checked=0
  function walk(dir,depth){
    if(depth>6||checked>=1500||out.length>=150)return
    for(const ent of readdirSync(dir,{withFileTypes:true})){
      if(++checked>1500||out.length>=150)break
      if(code&&!depth&&ent.name.toLowerCase()==='source')continue
      if(ent.isSymbolicLink()||ent.name.startsWith('.')||ent.name==='node_modules')continue
      const p=join(dir,ent.name)
      if(!inside(root,p))continue
      if(ent.isDirectory())walk(p,depth+1)
      if(ent.isFile()){
        const s=statSync(p)
        if(s.nlink===1)out.push({path:relative(root,p).split(sep).join('/'),size:s.size,time:s.mtimeMs})
      }
    }
  }
  try{if(inside(db.base,root)&&!lstatSync(root).isSymbolicLink())walk(root,0)}catch{}
  return out
}
export function checkedFileName(file) {
  const name=field(file.name,150)
  need(!/[<>:"/\\|?*\x00-\x1f]/.test(name)&&!name.startsWith('.')&&!/[. ]$/.test(name)&&! /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name),'文件名无效')
  need(typeof file.data==='string'&&file.data.length<=8388608&&/^[A-Za-z0-9+/]*={0,2}$/.test(file.data),'文件超过 6 MB 或格式错误')
  return name
}
export function upload(db,task,file) {
  const name=checkedFileName(file)
  const root=prepare(db,task)
  const path='shared/'+name
  try{writeFileSync(join(root,path),Buffer.from(file.data,'base64'),{flag:'wx'})}catch{need(false,'同名文件已存在或无法保存，请更换文件名')}
  audit(db,task.id,'Web','上传文件',path)
  return path
}
export function download(db,id,name){
  const detail=db.detail(field(id,50))
  const entry=files(db,detail).find(f=>f.path===name)
  need(entry && entry.size<=16*1024*1024,'文件不存在或超过 16 MB，请从任务目录查看')
  const path=resolve(detail.cwd,entry.path)
  need(inside(detail.cwd,path)&&lstatSync(path).isFile()&&statSync(path).nlink===1,'不支持链接文件')
  const data=readFileSync(path).toString('base64')
  audit(db,id,'Web','下载交付物',name)
  return {name:basename(path),data}
}
