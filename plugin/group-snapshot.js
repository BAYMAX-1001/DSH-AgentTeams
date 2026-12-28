import {hash} from 'node:crypto'

// Retain hashes only. The owner/session/route and fresh authorization are
// checked on every poll, even if a tab presents an old or foreign revision.
const states=new WeakMap()
const sections=['group','projects','callChains','members','tasks','workflows','reviewRows']
// Older clients reject unfamiliar delta keys. Only include these columns
// for a caller that opted into preserving the progress indexes.
const indexSections=[...sections,'taskContexts','workControls','archivedPlans']
// Thousands of independently serialized rows per refresh. Use the one-shot
// digest (Node >=22.13) without constructing a stream object for each row.
const digest=value=>hash('sha256',JSON.stringify(value),'base64url')
// Keep the same fixed number of hash slots for busy rooms. Larger rooms
// compare adjacent rows in small blocks but send the original per-row wire
// format, including null markers only for complete, unchanged blocks.
const limit=16000
const block=8
function hashSection(rows,stride){
  if(stride===1)return rows.map(digest)
  const hashes=[]
  for(let i=0;i<rows.length;i+=stride)hashes.push(digest(rows.slice(i,i+stride)))
  return hashes
}
export function roomSnapshot(env,data,request){
  if(request.protocol!==1||request.run||data.kind!=='team'||!data.active||!data.canPost||
    data.denied||data.archived||data.pending||!data.sessionId||!data.bindingId||!data.team)return data
  // Keep optional per-question rows in the same delta protocol as the feed.
  if(data.review59?.rows){
    const {review59,...rest}=data
    data={...rest,reviewRows:review59.rows}
  }
  const columns=request.indexSections===true?indexSections:sections
  const keys=(request.messageRows===true?[...columns,'messages']:columns).filter(k=>Array.isArray(data[k]))
  const rows=keys.reduce((n,k)=>n+data[k].length,0)
  const stride=rows>limit?block:1
  const size=keys.reduce((n,k)=>n+Math.ceil(data[k].length/stride),0)
  if(!size||size>limit)return data
  const scope=digest([data.sessionId,data.team,data.bindingId])
  let snapshots=states.get(env)
  if(!snapshots)states.set(env,snapshots=new Map())
  const prior=snapshots.get(request.revision)
  const base=prior?.scope===scope&&prior.stride===stride?prior:null
  const hashes={},rest={...data},delta={}
  for(const key of keys){
    delete rest[key]
    hashes[key]=hashSection(data[key],stride)
  }
  const revision=digest([scope,stride,hashes,rest])
  snapshots.delete(revision)
  snapshots.set(revision,{hashes,scope,size,stride})
  let total=0
  for(const s of snapshots.values())total+=s.size
  while(snapshots.size>32||total>limit*2){
    const oldest=snapshots.keys().next().value
    total-=snapshots.get(oldest).size
    snapshots.delete(oldest)
  }
  if(!base)return {format:'full',revision,data}
  if(revision===request.revision)return {format:'same',revision}
  for(const key of keys){
    const old=base.hashes[key],current=hashes[key]
    delta[key]=data[key].map((v,i)=>{
      const index=Math.floor(i/stride)
      return old?.[index]===current[index]?null:v
    })
  }
  return {format:'delta',revision,base:request.revision,rest,delta}
}

// Unchanged polls still authorize the route and read current DSH state.
// A proof lives with its bounded delta entry, never with a session object.
// SQLite's total_changes covers our own writes and data_version other
// connections. A write during a read disqualifies that entire sample.
function databaseVersion(room){
  if(room.db.db.isTransaction)return
  const row=room.db.get("SELECT total_changes() n,(SELECT data_version FROM pragma_data_version) v")
  return row.n+'/'+row.v
}
function indicators(flow,sid,data){
  if(data.kind!=='team'||!data.active||data.denied||data.pending)return
  if(flow.attention)data.unread=flow.attention.badge(sid)
  if(flow.health&&data.canPost)data.health=flow.health.roster(sid,data.bindingId)
}
function idleProof(room,data,p,version){
  const sid=data.sessionId
  if(!version||data.kind!=='team'||!data.active||!data.canPost||data.archived||data.pending||data.denied||
    !sid||!data.bindingId||!data.team||data.projects.length<32||room.group.control.work.pending.has(sid)||
    data.members.some(m=>m.state!=='idle')||data.projects.some(r=>r.status!=='done'||room.flow.active.has(r.thread)))return
  const session=room.ctx.agents?.get?.(sid)?.session||room.ctx.sessions?.get?.(sid)
  if(!session?.snapshotEvents)return
  if(room.group.current(sid,data.bindingId).team!==data.team)return
  const external=room.db.get(`SELECT 1 FROM group_workflows WHERE session=? AND state IN ('active','draft')
    UNION ALL SELECT 1 FROM team_session_runs s JOIN group_required_runs m ON m.run=s.run WHERE s.session=?
    UNION ALL SELECT 1 FROM group_repo_base WHERE session=? LIMIT 1`,sid,sid,sid)
  if(external)return
  try{return digest([version,p.indexSections===true,p.messageRows===true,data,session.snapshotEvents()])}
  catch{return undefined}
}
export async function sessionPacket(env,flow,sid,run,p){
  const room=env.team
  if(run||p.protocol!==1||p.reviewWorkspace||!room.decorateInfo){
    const data=await room.sessionInfo(sid,run,p.reviewWorkspace)
    indicators(flow,sid,data)
    return roomSnapshot(env,data,p)
  }
  const version=databaseVersion(room)
  const data=await room.sessions.info(sid)
  indicators(flow,sid,data)
  const proof=idleProof(room,data,p,version)
  const prior=states.get(env)?.get(p.revision)
  if(proof&&prior?.proof===proof&&performance.now()<prior.until&&version===databaseVersion(room))
    return {format:'same',revision:p.revision}
  await room.decorateInfo(data)
  const packet=roomSnapshot(env,data,p)
  const entry=packet.revision&&states.get(env)?.get(packet.revision)
  if(entry&&proof&&version===databaseVersion(room)){
    entry.proof=proof
    entry.until=performance.now()+45000
  }
  return packet
}
