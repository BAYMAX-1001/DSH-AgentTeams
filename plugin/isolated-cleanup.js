import {lstatSync,opendirSync,realpathSync,rmdirSync,unlinkSync} from 'node:fs'
import {join,relative} from 'node:path'
import {workspaceOwner,workspaceStorage} from './isolated-workspace.js'

function* children(path){
  const dir=opendirSync(path)
  try{
    for(let entry;(entry=dir.readSync());)yield entry.name
  }finally{dir.closeSync()}
}

function exited(pid){
  if(pid===process.pid)return false
  try{process.kill(pid,0)}catch(error){return error.code==='ESRCH'}
  return false
}

// Only descend into verified, abandoned scratch trees. Reject links and
// unexpected contents before deleting anything. Keep the marker until all
// drafts are gone so an interrupted cleanup itself can be retried.
function discard(home,pid){
  const dirs=[home],plan=[]
  for(const dir of dirs){
    if(relative(dir,realpathSync.native(dir)))return false
    for(const name of children(dir)){
      if(dir===home&&name==='owner.json')continue
      if(plan.length>=512||/^\.git$/i.test(name))return false
      const path=join(dir,name),s=lstatSync(path,{bigint:true})
      if(dir===home&&(!s.isDirectory()||!['files','records'].includes(name)))return false
      if(dir===join(home,'records')&&(!s.isFile()||!/(?:\.json(?:\.next)?|\.tmp)$/.test(name)))return false
      if(s.isDirectory())dirs.push(path)
      else if(!s.isFile()||s.nlink!==1n)return false
      plan.push({path,s})
    }
  }
  if(workspaceOwner(home)!==pid)return false
  for(const {path,s} of plan.reverse()){
    const now=lstatSync(path,{bigint:true})
    if(s.dev!==now.dev||s.ino!==now.ino||s.birthtimeNs!==now.birthtimeNs||
      relative(path,realpathSync.native(path)))return false
    if(now.isDirectory())rmdirSync(path)
    else if(now.isFile()&&now.nlink===1n)unlinkSync(path)
    else return false
  }
  if(workspaceOwner(home)!==pid)return false
  unlinkSync(join(home,'owner.json'))
  rmdirSync(home)
  return true
}

// Best effort on startup. A missing, busy or unrecognizable workspace is
// left alone. No project paths, pending writes or draft contents are read.
export function cleanupWorkspaces(base){
  let removed=0,checked=0,abandoned=0
  try{
    const storage=workspaceStorage(base)
    for(const name of children(storage)){
      if(++checked>256||abandoned>=16)break
      if(!/^[a-f0-9]{64}$/.test(name))continue
      try{
        const home=join(storage,name),pid=workspaceOwner(home)
        if(!exited(pid))continue
        abandoned++
        if(discard(home,pid))removed++
      }catch{} // Another process may have removed it first.
    }
  }catch{} // Never require the scratch directory to open the store.
  return removed
}
