import {createHash} from 'node:crypto'
import {statSync} from 'node:fs'
import {resolve} from 'node:path'
import {overlap} from './control.js'

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const intersects=(left,right)=>overlap({writeScopes:left},{writeScopes:right})
const narrow='请在主会话的「调整后续步骤」中将写入范围缩小到具体文件，再继续计划。'

// One review can cover several owners, but it can only release the exact
// files shown for each owner. Never enumerate a directory or read contents.
export function reviewScope(db,sid,root,paths,aliases,resolved){
  const cache=new Map()
  function inspect(path){
    if(cache.has(path))return cache.get(path)
    const file={path,keys:[path]}
    cache.set(path,file)
    if(!root)return file
    try{
      file.keys=aliases(root,[path]).keys
      const name=resolve(root,path),real=resolved(name)
      const s=statSync(name,{bigint:true,throwIfNoEntry:false})
      if(s?.isDirectory()){file.directory=true;return file}
      if(s&&!s.isFile())return file
      // An ordinary atomic save can replace a file at the reviewed path.
      // A hard link can instead point that same name at another unreviewed
      // file. Keep both the reviewed name and linked file identity in scope.
      if(s?.nlink>1n&&!s.ino)return file
      file.target=s?.nlink>1n?digest([real,String(s.dev),String(s.ino)]):digest(real)
      file.stamp=s?[s.dev,s.ino,s.size,s.ctimeNs,s.mtimeNs].map(String):null
    }catch{/* An inaccessible file is not a reviewable file. */}
    return file
  }
  return (row,held,manual)=>{
    const released=new Set(db.all('SELECT target FROM group_writer_releases WHERE generation=? AND interruptedAt=?',
      row.generation,row.updated).map(r=>r.target))
    if(!manual&&!released.size)return
    const conflicts=new Map()
    for(const path of paths){
      const incoming=inspect(path)
      if(!intersects(incoming.keys,held))continue
      if(!incoming.directory||row.session!==sid){
        conflicts.set(path,incoming)
        continue
      }
      // An incoming directory can intersect a narrower, same-session
      // declaration. Show only those named files. Directory x directory
      // has no bounded, privacy-preserving list of files to approve.
      const declared=JSON.parse(row.paths).map(inspect).filter(f=>intersects(f.keys,incoming.keys))
      if(!declared.length||declared.some(f=>!f.target))conflicts.set(path,incoming)
      else for(const f of declared)conflicts.set(f.path,f)
    }
    // A stale alias with no provable match must not clear a claim.
    if(!conflicts.size)return {blocked:{code:'scope',reason:narrow}}
    const files=[...conflicts.values()].filter(f=>!released.has(f.target))
    if(files.some(f=>!f.target))return {blocked:{code:'scope',reason:files.some(f=>f.directory)?
      '目录无法逐文件核对。'+narrow:'无法核对文件版本，请先检查仓库绑定和路径。'+narrow}}
    return {files}
  }
}

export function confirmScope(db,sid,key,check,reviews){
  const token=digest([check.ticket,key,reviews.map(({row,stamp,files})=>[
    row.generation,row.updated,stamp,files.map(f=>[f.path,f.target,f.stamp])])])
  if(check.approval!==token)return {token,count:reviews.length,
    actions:reviews.reduce((n,r)=>n+r.actions,0),
    paths:[...new Set(reviews.flatMap(r=>r.files.map(f=>f.path)))],
    owners:reviews.filter(r=>r.row.session===sid).map(r=>r.row.run)}
  // Called in the pending step's claim transaction. A failed launch rolls
  // back all partial releases and audit events together with the new run.
  for(const {row,files} of reviews){
    for(const file of files)db.sql('INSERT OR IGNORE INTO group_writer_releases VALUES(?,?,?)',
      row.generation,row.updated,file.target)
    db.sql('INSERT INTO events(ts,thread,actor,action,detail) VALUES(?,?,?,?,?)',
      Date.now(),row.thread,'用户','核对并解除中断占用','仅解除已核对的 '+files.length+' 项文件占用，保留原分工状态。')
  }
}
