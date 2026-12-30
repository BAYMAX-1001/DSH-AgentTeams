import {isUtf8} from 'node:buffer'
import {createHash,randomUUID} from 'node:crypto'
import {closeSync,constants,fstatSync,lstatSync,mkdirSync,openSync,readFileSync,realpathSync,
  renameSync,rmdirSync,rmSync,unlinkSync,writeFileSync} from 'node:fs'
import {hostname} from 'node:os'
import {basename,dirname,isAbsolute,join,relative,resolve,sep} from 'node:path'
import {performance} from 'node:perf_hooks'
import {need,Notice} from './notice.js'

const unsafe='独立工作区不支持链接、特殊文件或不安全路径'
const changed='独立工作区的草稿或原文已变化，无法核实，请重新核对'
const hash=value=>createHash('sha256').update(value).digest('hex')
const stat=file=>lstatSync(file,{bigint:true,throwIfNoEntry:false})
const identity=s=>[s.dev,s.ino,s.birthtimeNs].join(':')
const regular=s=>s?.isFile()&&s.nlink===1n
const inside=(parent,file)=>{
  const path=relative(parent,file)
  return !isAbsolute(path)&&path!=='..'&&!path.startsWith('..'+sep)
}
const validId=id=>typeof id==='string'&&id.trim()||Number.isSafeInteger(id)
const validText=text=>typeof text==='string'&&text.isWellFormed()

function directory(path,create=false,optional=false){
  let s=stat(path)
  if(!s&&optional)return
  if(!s&&create){
    mkdirSync(path,{recursive:true,mode:0o700})
    s=stat(path)
  }
  need(s?.isDirectory()&&!s.isSymbolicLink(),unsafe)
  return identity(s)
}
function canonical(path){
  need(typeof path==='string'&&isAbsolute(path)&&!path.includes('\0'),unsafe)
  const full=resolve(path)
  const parents=[]
  for(let p=full;p!==dirname(p);p=dirname(p))parents.push(p)
  for(const p of parents.reverse())directory(p)
  const real=realpathSync.native(full)
  need(!real.split(sep).some(part=>/^\.git$/i.test(part)),unsafe)
  return real
}
function partsOf(path){
  need(validText(path),unsafe)
  const parts=path.split(/[\\/]/)
  for(const part of parts)need(part&&!/[<>:"|?*\x00-\x1f]|[. ]$|~\d+(?:\.|$)/.test(part)&&
    !/^(?:\.git$|(?:con|prn|aux|nul|conin\$|conout\$|com[\d¹²³]|lpt[\d¹²³]) *(?:\.|$))/i.test(part),unsafe)
  return parts
}
function checkFile(path){
  const s=stat(path)
  need(!s||regular(s),unsafe)
  return s
}
function checkTree(root,parts,create=false){
  let dir=root
  for(const part of parts.slice(0,-1)){
    dir=join(dir,part)
    if(!directory(dir,create,!create))return
  }
  return checkFile(join(dir,parts.at(-1)))
}
function contents(file,s){
  const fd=openSync(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0))
  try{
    const current=fstatSync(fd,{bigint:true})
    need(regular(current)&&identity(current)===identity(s),changed)
    const bytes=readFileSync(fd)
    const after=checkFile(file)
    need(after&&identity(after)===identity(s)&&after.ctimeNs===s.ctimeNs&&after.size===s.size,changed)
    need(isUtf8(bytes),changed)
    return bytes.toString('utf8')
  }finally{closeSync(fd)}
}

export function workspaceStorage(base){
  const storage=join(canonical(base),'isolated-workspaces')
  directory(storage,false,true)
  return storage
}

// Workers share the process time origin. A fresh process, including one
// reusing a PID, must never adopt a previous writer's unfinished drafts.
const instance=(pid,start,key)=>hash(JSON.stringify(['isolated-v1',hostname(),pid,start,key]))
export function workspaceOwner(home){
  const id=directory(home)
  need(!relative(home,realpathSync.native(home)),unsafe)
  const file=join(home,'owner.json'),s=checkFile(file)
  need(s&&s.size<=512n,changed)
  let owner
  try{owner=JSON.parse(contents(file,s))}catch{throw new Notice(changed)}
  const {pid,start,key,homeId}=owner??{}
  need(homeId===id&&Number.isInteger(pid)&&pid>0&&pid<=0x7fffffff&&Number.isFinite(start)&&start>0&&
    typeof key==='string'&&/^[a-f0-9]{64}$/.test(key)&&instance(pid,start,key)===basename(home),changed)
  return pid
}

// Both Git and plain folders use the text observed by the caller, including
// uncommitted changes. Only touched files appear in the tool's directory.
export function openWorkspace(base,root,session,run){
  need(validId(session)&&validId(run),unsafe)
  root=canonical(root)
  const storage=workspaceStorage(base)
  need(!inside(root,storage)&&!inside(storage,root),unsafe)
  const key=hash(JSON.stringify([root,session,run])),pid=process.pid,start=performance.timeOrigin
  const scope=instance(pid,start,key)
  const home=join(storage,scope),dir=join(home,'files'),records=join(home,'records')
  const rootId=directory(root)
  directory(storage,true)
  const created=mkdirSync(home,{recursive:true,mode:0o700})
  const homeId=directory(home)
  if(created)writeFileSync(join(home,'owner.json'),JSON.stringify({pid,start,key,homeId}),{flag:'wx',mode:0o600})
  else need(workspaceOwner(home)===pid,changed)
  const dirId=directory(dir,true),recordsId=directory(records,true)
  let disposed=false

  function verify(){
    need(!disposed&&directory(home)===homeId&&!relative(home,realpathSync.native(home))&&
      directory(dir)===dirId&&directory(records)===recordsId,changed)
  }
  // Write a complete file away from the visible tree before publishing it.
  function replace(file,text){
    const tmp=join(records,randomUUID()+'.tmp')
    try{
      writeFileSync(tmp,text,{flag:'wx',mode:0o600})
      renameSync(tmp,file)
    }catch(error){
      if(error.code!=='EEXIST'&&stat(tmp))unlinkSync(tmp)
      throw error
    }
  }
  function entry(path,create=false){
    const parts=partsOf(path)
    verify()
    need(directory(root)===rootId&&!relative(root,realpathSync.native(root)),changed)
    checkTree(root,parts)
    const name=parts.join('/')
    const key=hash(JSON.stringify([scope,process.platform==='win32'?name.toLowerCase():name]))
    const file=join(dir,...parts),record=join(records,key+'.json'),pending=record+'.next'
    const draft=checkTree(dir,parts,create),saved=checkFile(record),next=checkFile(pending)
    const seal=(base,text)=>hash(JSON.stringify([key,rootId,base,hash(text)]))
    // The candidate rename commits a stage. While updating, either the old
    // or the prepared record matches its exact bytes. No read locks or
    // project-wide scan are needed, including after an interrupted rename.
    function read(complete=false){
      if(!draft){
        need(!saved,changed)
        return
      }
      const text=contents(file,draft)
      for(const [path,s] of [[record,saved],[pending,next]]){
        if(!s)continue
        let data
        try{data=JSON.parse(contents(path,s))}catch{throw new Notice(changed)}
        if((data?.base===null||validText(data?.base))&&data.seal===seal(data.base,text)){
          if(complete&&path===pending)renameSync(pending,record)
          return {base:data.base,text}
        }
      }
      throw new Notice(changed)
    }
    function stage(before,text){
      const previous=read(true),base=previous?previous.base:before
      if(previous?.text===text)return previous
      replace(pending,JSON.stringify({base,seal:seal(base,text)}))
      replace(file,text)
      renameSync(pending,record)
      return {base,text}
    }
    function discard(){
      if(saved&&next&&draft)read(true)
      if(saved)renameSync(record,pending)
      if(draft&&(saved||next))unlinkSync(file)
      if(saved||next)unlinkSync(pending)
    }
    return {read,stage,discard}
  }
  return {dir,
    stage(path,before,candidate){
      need((before===null||validText(before))&&validText(candidate),'独立工作区需要有效的文本内容')
      return entry(path,true).stage(before,candidate)
    },
    read:path=>entry(path).read(),
    discard:path=>entry(path).discard(),
    dispose(){
      if(disposed)return
      verify()
      // Preserve proof of ownership until both text copies are gone.
      rmSync(dir,{recursive:true})
      rmSync(records,{recursive:true})
      unlinkSync(join(home,'owner.json'))
      rmdirSync(home)
      disposed=true
    }}
}
