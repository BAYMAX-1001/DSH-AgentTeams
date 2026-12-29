import {createHash,hash} from 'node:crypto'
import {currentDeadline} from './deadline.js'
import {referenceScope} from './project-references.js'
import {writerWaiting} from './group-writers.js'
import {sessionHasWork} from './session-activity.js'
import {pollVersion,pollVersions} from './poll-version.js'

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
  // New clients retain unchanged rows by index. Treat the archive map as
  // ordered key/value pairs only on this wire path, never in the room model.
  const sparse=request.sparseRows===true,full=data
  let columns=request.indexSections===true?indexSections:sections
  if(sparse&&data.inboxArchive){
    columns=[...columns,'inboxArchive']
    data={...data,inboxArchive:Object.entries(data.inboxArchive)}
  }
  const keys=(request.messageRows===true?[...columns,'messages']:columns).filter(k=>Array.isArray(data[k]))
  const rows=keys.reduce((n,k)=>n+data[k].length,0)
  const stride=rows>limit?block:1
  const size=keys.reduce((n,k)=>n+Math.ceil(data[k].length/stride),0)
  if(!size||size>limit)return full
  const scope=digest([data.sessionId,data.team,data.bindingId,sparse])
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
  if(!base)return {format:'full',revision,data:full}
  if(revision===request.revision)return {format:'same',revision}
  for(const key of keys){
    const old=base.hashes[key],current=hashes[key]
    if(sparse){
      const edits=[]
      for(let j=0;j<current.length;j++){
        if(old?.[j]===current[j])continue
        const start=j*stride
        for(let i=start;i<Math.min(start+stride,data[key].length);i++)edits.push([i,data[key][i]])
      }
      delta[key]={length:data[key].length,edits}
      continue
    }
    delta[key]=data[key].map((v,i)=>{
      const index=Math.floor(i/stride)
      return old?.[index]===current[index]?null:v
    })
  }
  return {format:'delta',revision,base:request.revision,rest,delta,...sparse&&{sparse:true}}
}

// Unchanged polls still authorize the route and read current DSH state.
// A proof lives with its bounded delta entry, never with a session object.
// A relevant write during a read disqualifies that entire sample.
const databaseVersion=(room,sid)=>pollVersion(room.db,sid)
function indicators(flow,sid,data){
  if(data.kind!=='team'||!data.active||data.denied||data.pending)return
  if(flow.attention)data.unread=flow.attention.badge(sid)
  if(flow.health&&data.canPost)data.health=flow.health.roster(sid,data.bindingId)
}
const finished=new Set(['done','interrupted','cancelled','rejected'])
// Host events may be edited in place. Hash all of them, but avoid allocating
// a single long UTF-16 string and its UTF-8 copy for every idle poll.
function eventDigest(events){
  if(!Array.isArray(events)||events.length<=64)return digest(events)
  const result=createHash('sha256')
  for(let i=0;i<events.length;i+=64)result.update(JSON.stringify(events.slice(i,i+64)))
  return result.digest('base64url')
}
// A completed transcript can be megabytes. Keep just the member branch
// identifiers and a digest of the non-SQLite inputs for the lifetime of the
// existing revision. No room objects, events, or response bodies are cached.
function idleSignature(room,header,p,branches,events){
  const sid=header.sessionId
  if(!header.active||!header.canPost||header.kind!=='team'||header.pending||header.archived||
     header.denied||room.closing||sessionHasWork(room,sid)||room.group.control.work.pending.has(sid))return
  const agent=room.ctx.agents?.get?.(sid)
  const session=agent?.session||room.ctx.sessions?.get?.(sid)
  if(!session?.snapshotEvents||branches.some(id=>room.ctx.agents?.get?.(id)?.status==='running'))return
  try{
    if(room.group.current(sid,header.bindingId).team!==header.team)return
    return digest([header,p.indexSections===true,p.messageRows===true,p.sparseRows===true,
      p.reviewWorkspace||null,agent?.model?.current?.(),events??eventDigest(session.snapshotEvents())])
  }catch{return undefined}
}
function idleProof(room,data,p,version,events){
  const {members,messages,projects,...header}=data
  if(members.length>32||projects.some(row=>!finished.has(row.status)))return
  const branches=members.map(m=>m.session).filter(Boolean)
  const signature=idleSignature(room,header,p,branches,events)
  if(signature)return {version,branches,signature}
}
function displayProof(room,data,p,version){
  const sid=data.sessionId
  if(!version||data.kind!=='team'||!data.active||!data.canPost||data.archived||data.pending||data.denied||
    !sid||!data.bindingId||!data.team||data.projects.length<32||room.group.control.work.pending.has(sid))return
  const active=[]
  for(const project of data.projects){
    if(project.waiting)return
    if(project.status==='running')active.push(project.run)
    else if(!finished.has(project.status)||room.flow.active.has(project.thread))return
  }
  if(data.members.some(m=>m.state!=='idle'&&!(active.length&&m.state==='running'&&!m.isLeader)))return
  const agent=room.ctx.agents?.get?.(sid)
  const session=agent?.session||room.ctx.sessions?.get?.(sid)
  if(!session?.snapshotEvents)return
  const route=room.group.current(sid,data.bindingId)
  if(route.team!==data.team)return
  // A draft or execution by itself lives in SQLite. Published files,
  // assigned materials and prior project reads can change without a write
  // and must be checked again, even on a completed plan awaiting review.
  const external=room.db.get(`SELECT 1 FROM group_media WHERE session=? AND seq>0
    UNION ALL SELECT 1 FROM team_session_runs s JOIN group_required_runs m ON m.run=s.run WHERE s.session=?
    UNION ALL SELECT 1 FROM project_references WHERE scope=? AND read=1
    LIMIT 1`,sid,sid,referenceScope(route))
  if(external)return
  // Completed repository pins are immutable database summaries here.
  // Worktree verification remains part of actions and active plans.
  const clocks=active.map(run=>{
    const row=room.db.get('SELECT request FROM group_execution_logs WHERE run=?',run)
    const clock=row&&currentDeadline(run,row.request)
    return [run,clock,clock&&clock.deadline<=Date.now(),writerWaiting(room.db,run)]
  })
  // Advancing elapsed time alone need not re-project thousands of rows.
  // Bound clock drift even with no incoming events. No response is retained.
  try{
    const events=eventDigest(session.snapshotEvents())
    return {signature:digest([version,p.indexSections===true,p.messageRows===true,p.sparseRows===true,
      p.reviewWorkspace||null,data,agent?.model?.current?.(),events,clocks]),ttl:active.length?3000:45000,
      idle:active.length?undefined:idleProof(room,data,p,version,events)}
  }
  catch{return undefined}
}
// Only identical simultaneous owner reads can share the pending response.
// Forget it as soon as the request resolves or rejects.
const inflight=new WeakMap()
export async function sessionPacket(env,flow,sid,run,p){
  if(run||p.protocol!==1||!env.team.decorateInfo||typeof p.revision!=='string')
    return readPacket(env,flow,sid,run,p)
  let jobs=inflight.get(env)
  if(!jobs)inflight.set(env,jobs=new Map())
  const version=databaseVersion(env.team,sid)
  if(!version)return readPacket(env,flow,sid,run,p)
  const key=JSON.stringify([sid,p.revision,p.reviewWorkspace,p.messageRows===true,p.indexSections===true,p.sparseRows===true,version])
  if(jobs.has(key))return jobs.get(key)
  const result=readPacket(env,flow,sid,run,p)
  jobs.set(key,result)
  try{return await result}finally{jobs.delete(key)}
}
async function readPacket(env,flow,sid,run,p){
  const room=env.team
  if(run||p.protocol!==1||!room.decorateInfo){
    const data=await room.sessionInfo(sid,run,p.reviewWorkspace)
    indicators(flow,sid,data)
    return roomSnapshot(env,data,p)
  }
  const versions=pollVersions(room.db,sid),version=versions?.live
  const prior=states.get(env)?.get(p.revision)
  const matches=stamp=>stamp&&prior?.idle&&(prior.idle.version===stamp.live||prior.idle.completed===stamp.completed)
  const idle=matches(versions)&&performance.now()<prior.until?prior.idle:null
  let matched
  let data=await room.sessions.info(sid,undefined,idle?header=>{
    indicators(flow,sid,header)
    if(idleSignature(room,header,p,idle.branches)!==idle.signature)return false
    matched=header
    return true
  }:undefined)
  if(matched){
    // The async session inspection can yield to another writer. Do not
    // mint a new proof or extend its lifetime from an unchanged poll.
    if(matched===data&&data.canPost&&!data.denied&&matches(pollVersions(room.db,sid)))
      return {format:'same',revision:p.revision}
    if(!data.canPost||data.denied)return data
    data=await room.sessions.info(sid)
  }
  indicators(flow,sid,data)
  const proof=displayProof(room,data,p,version)
  if(proof&&prior?.proof===proof.signature&&performance.now()<prior.until&&version===databaseVersion(room,sid))
    return {format:'same',revision:p.revision}
  await room.decorateInfo(data,p.reviewWorkspace)
  const packet=roomSnapshot(env,data,p)
  const entry=packet.revision&&states.get(env)?.get(packet.revision)
  if(entry&&proof&&!data.review59?.unavailable&&version===databaseVersion(room,sid)){
    // Decide only after decoration. A session can have all current runs
    // finished while its next step is still waiting for a peer's file.
    if(proof.idle&&data.workflows?.length&&data.workflows.every(w=>w.state==='done'&&!w.draft?.length)&&
       data.projects.every(p=>p.workflow&&p.status==='done'))proof.idle.completed=versions.completed
    entry.proof=proof.signature
    entry.idle=proof.idle
    entry.until=performance.now()+proof.ttl
  }
  return packet
}
