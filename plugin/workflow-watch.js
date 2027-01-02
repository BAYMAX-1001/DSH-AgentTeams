import {randomUUID} from 'node:crypto'
import {need,field} from './store.js'

// Opaque, transient change hints only. No history reads, shared result cache
// or startup scan. Reconnects and eviction invalidate old cursors. A hint
// never carries any workflow data or replaces sessionInfo authorization.
const rooms=new WeakMap()
function cursor(db,sid){
  let roomsBySession=rooms.get(db)
  if(!roomsBySession)rooms.set(db,roomsBySession=new Map())
  let room=roomsBySession.get(sid)
  if(!room){
    // Evict only idle cursors. Keep the outstanding request limit separate.
    if(roomsBySession.size>=256){
      for(const [key,value] of roomsBySession)if(!value.waiters.size){
        roomsBySession.delete(key)
        break
      }
    }
    room={revision:randomUUID(),waiters:new Set()}
  }
  roomsBySession.delete(sid)
  roomsBySession.set(sid,room)
  return room
}
export async function workflowPacket(db,sid,read){
  // Capture before the async read. A plan committed while the snapshot is
  // being built must still wake the next subscription.
  const workflowCursor=cursor(db,sid).revision
  const packet=await read()
  if(packet.format)return {...packet,workflowCursor}
  // A very large room may legitimately exceed the delta cache budget.
  if(packet.kind==='team'&&packet.active&&packet.canPost&&!packet.denied&&!packet.archived&&!packet.pending)
    return {format:'full',workflowCursor,data:packet}
  return packet
}
export function notifyWorkflow(db,sid){
  const room=rooms.get(db)?.get(sid)
  if(!room||room.queued)return
  // save/claim may still be inside a synchronous transaction. Coalesce a
  // batch after it settles. A rollback can at worst cause one unchanged read.
  room.queued=true
  queueMicrotask(()=>{
    room.queued=false
    room.revision=randomUUID()
    for(const wake of room.waiters)wake()
  })
}
export function watchWorkflow(team,p,signal){
  const sid=field(p.session,128),binding=field(p.bindingId,128)
  need(team.group.current(sid,binding).team===p.team,'会话绑定已变化，请刷新。')
  const db=team.db,room=cursor(db,sid)
  if(field(p.cursor,64)!==room.revision)return {changed:true}
  const all=rooms.get(db)
  if(signal?.aborted||(all.watching||0)>=128)return {busy:true}
  return new Promise(resolve=>{
    const wake=()=>{
      clearTimeout(timeout)
      signal?.removeEventListener('abort',wake)
      if(room.waiters.delete(wake))all.watching--
      resolve({changed:room.revision!==p.cursor})
    }
    const timeout=setTimeout(wake,12000)
    timeout.unref()
    all.watching=(all.watching||0)+1
    room.waiters.add(wake)
    signal?.addEventListener('abort',wake,{once:true})
  })
}
export function closeWorkflowWatch(db){
  for(const room of rooms.get(db)?.values()||[])for(const wake of room.waiters)wake()
  rooms.delete(db)
}
