import {resolve} from 'node:path'
import {openWorkspace} from './isolated-workspace.js'
import {publishBatch,withPublishLock} from './isolated-publish.js'
import {need,Notice} from './notice.js'

const limit=1024*1024
const stale='工作区基准或文件内容已变化，请重新读取最新文件并核对原修改。'
const small=text=>typeof text==='string'&&text.isWellFormed()&&
  !text.includes('\0')&&text.length<=limit&&Buffer.byteLength(text)<=limit

// Use only the actual reader's authorized observation. A private copy is
// neither proof of a read nor permission to write the shared repository.
export function propose(p,base,text,expected=text){
  if(p.main||!p.shared||!small(text)||base!==null&&!small(base)||!small(expected))return
  p.proposal={base,text,expected}
}

// One isolated working tree per branch. Commit boundaries follow the native
// mutation receipts; a dependent step still needs the complete delivery set.
// Never re-run a native call just because its response went missing.
export function workspaceTools(db,canRead){
  const workspaces=new Map(),drafts=new WeakMap()
  let pendingBytes=0
  function release(exec){
    const d=drafts.get(exec)
    if(!d)return
    drafts.delete(exec)
    pendingBytes-=d.size
    const {entry,path,id,key}=d
    entry.busy.delete(key)
    try{
      if(entry.busy.size)entry.ws.discard(path)
      else{
        workspaces.delete(id)
        entry.ws.dispose()
      }
    }catch{
      // Cleanup cannot turn a witnessed mutation into a retryable failure.
      // An abandoned directory is reclaimed only after its owner has gone.
    }
  }
  function stage(p,exec,proposal,queued=false){
    if(!proposal||drafts.has(exec))return
    const {base,text}=proposal
    const size=Buffer.byteLength(base??'')+Buffer.byteLength(text)
    if(queued&&(pendingBytes+size>12*limit||workspaces.size>=64))return
    const path=p.observed,key=process.platform==='win32'?path.toLowerCase():path
    const id=JSON.stringify([p.sid,p.session.id,p.owner,p.root])
    let entry=workspaces.get(id)
    if(!entry){
      const ws=openWorkspace(db.base,p.root,p.session.id,p.owner)
      workspaces.set(id,entry={ws,busy:new Set()})
    }
    // Concurrent calls in one branch may be for the very same target.
    // Only its first caller can stage early. The others wait for a receipt.
    if(queued&&entry.busy.has(key))return
    need(!entry.busy.has(key),stale)
    entry.busy.add(key)
    drafts.set(exec,{id,key,entry,path,size})
    pendingBytes+=size
    try{
      const prior=entry.ws.stage(path,base,text)
      need(prior.base===base&&prior.text===text,stale)
    }catch(error){
      release(exec)
      throw error
    }
  }
  async function publish(p,exec,current,native){
    const {proposal,observed:path}=p
    const signal=exec.signal
    const authorized=()=>{
      signal.throwIfAborted()
      need(current()?.stamp===p.stamp,stale)
    }
    const exclusive=()=>withPublishLock([p.target],signal,async()=>{
      authorized()
      return native()
    },p.lease)
    // Leaders, opaque edits, large files and write-only grants cannot use a
    // new content read as a side effect of acquiring the publication lock.
    if(!proposal||!canRead(p,exec))return exclusive()
    need(resolve(p.root,path)===p.target,stale)
    authorized()
    stage(p,exec,proposal)
    const {entry:{ws},path:original}=drafts.get(exec)
    need(path===original,stale)
    let result
    try{
      const staged=ws.read(path)
      need(staged?.base===proposal.base&&staged.text===proposal.text,stale)
      await publishBatch(p.root,[{path,...staged}],{signal,lease:p.lease,
        validate([change]){
          authorized()
          need(canRead(p,exec)&&change.text===proposal.expected&&
            change.current===(p.merge?.current.text??proposal.base),stale)
        },
        async commit(){
          authorized()
          need(canRead(p,exec),stale)
          result=await native()
          if(result?.isError)throw new Notice('原生文件工具未完成本次写入。')
        }
      })
      return result
    }catch(error){
      if(result?.isError)return result
      throw error
    }finally{
      release(exec)
    }
  }
  return {stage,release,publish}
}
