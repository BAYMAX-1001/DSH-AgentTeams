import {overlap} from './control.js'
import {missingWrite,writePaths,writerWait} from './group-writers.js'

export const fileReason=reason=>reason?.startsWith(writerWait)||reason===missingWrite

// A negative scheduling hint for this synchronous pass only. In particular,
// a replay can inherit a declaration, a collaborator may be read-only, and
// an empty scope can mean either a private file or the entire repository.
export function waitKey(node){
  if(node.replay||node.stageId||node.duty)return
  try{
    const paths=writePaths(node.task,node.writeScopes)
    if(paths.length)return JSON.stringify([node.member,node.kind,node.model,node.tools,node.eligible,
      node.phase,node.after,!!node.writeScopes?.length,paths])
  }catch{return} // Validate malformed legacy declarations in claim().
}

// Share a negative decision about an overlapping interrupted owner for
// this synchronous pass only. Never reuse an approval or skip a fresh claim
// for an unrelated or already released file. Any SQLite write invalidates it.
export function ownerDelays(db){
  const version=()=>db.get("SELECT total_changes() || ':' || data_version stamp FROM pragma_data_version").stamp
  let rules=[],stamp
  const valid=()=>rules.length&&stamp===version()
  return {
    remember(error){
      if(!error.deferrals?.length)return
      if(!valid())rules=[]
      rules.push(...error.deferrals)
      stamp=version()
    },
    holds(node){
      if(!valid())return false
      const paths=writePaths(node.task,node.writeScopes)
      return rules.some(test=>test(paths))
    },
    clear(){rules=[]}
  }
}

// A settlement in the same session can also free a member/slot or satisfy a
// dependency. Other sessions need only revisit the affected file waits.
export function queueWake(sessions,sid,id,node){
  if(!sessions.has(sid))sessions.set(sid,{local:false,files:new Map()})
  const target=sessions.get(sid)
  if(!id){target.local=true;return}
  if(!target.files.has(id))target.files.set(id,new Set())
  target.files.get(id).add(node)
}

// While catalog() is pending, combine *all* release signals. An ordinary
// wake (no target) always takes precedence over a narrower notification.
export function combineWake(current,extra){
  if(!current||!extra)return
  current.local||=extra.local
  for(const [id,nodes] of extra.files){
    if(!current.files.has(id))current.files.set(id,nodes)
    else for(const node of nodes)current.files.get(id).add(node)
  }
  return current
}

// Never store permissions or approvals here. The database wait is authoritative.
// After a restart, eviction, or change of ticket, conservatively wake the node.
export class WaitScopes{
  constructor(){this.hints=new Map()}
  forget(id,node){this.hints.delete(id+'\0'+node)}
  remember(w,row,scope,owner){
    this.forget(w.id,row.node)
    if(!scope?.root||!scope.paths?.length||!fileReason(row.reason))return
    if(this.hints.size>=4096)this.hints.delete(this.hints.keys().next().value)
    this.hints.set(w.id+'\0'+row.node,{version:w.version,rowid:row.rowid,reason:row.reason,scope,owner})
  }
  affected(row,run,released){
    const hint=this.hints.get(row.workflow+'\0'+row.node)
    if(!hint||!released?.root||!Array.isArray(released.paths)||!released.paths.length||hint.version!==row.version||
      hint.rowid!==row.rowid||hint.reason!==row.reason||run&&run===hint.owner)return true
    return released.root===hint.scope.root&&
      !!overlap({writeScopes:hint.scope.paths},{writeScopes:released.paths})
  }
}
