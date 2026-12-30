import {createHash} from 'node:crypto'
import {writerRoot} from './group-writers.js'
import {join} from 'node:path'
import {need} from './store.js'
import {fileVeto,veto} from './policy.js'
import {agentPresetId} from './presets.js'
import {latestDelivery} from './resume-runtime.js'
import {writeCheckpoint} from './write-proof.js'

const stale='原成员、权限或分工回执已变化，请刷新后重新核对。'
const unavailable='无法确认原成员会话与接单记录，请先查看原会话。'
const missing='原请求的会话记录不完整，或已有更新的请求。未重发任务。'
const live=(ctx,id)=>ctx.agents?.get?.(id)?.session||ctx.sessions?.get?.(id)

function check(control,p,session){
  // Reuse the membership, delegation, revision and idle checks without
  // creating a replacement, granting a tool, or asking DSH to run anything.
  const {member,row,d}=control.replacement(p,session)
  const {room,db}=control
  const original=d.snapshot.agents.find(a=>a.id===member.id)
  need(p.member===row.member&&d.run===row.run&&member.id!==d.snapshot.leader&&original?.enabled&&
    !veto(member,'read',{})&&!veto(original,'read',{})&&!control.isPaused(row.session,row.run)&&
    !control.isStopped(row.session,row.run)&&db.base,stale)
  const branch=d.links.find(l=>l.agent===row.member)?.session
  need(branch&&!room.ctx.workspaceRegistry?.archivedSessionIds?.includes(branch)&&
    db.get("SELECT 1 FROM group_deliveries d JOIN group_execution_logs l ON l.run=d.run AND l.request=d.request "+
      "JOIN stages s ON s.run=d.run AND s.request=d.request AND s.state='failed' "+
      "WHERE d.run=? AND d.request=? AND d.accepted IS NOT NULL AND d.branch=? AND s.agent=?",
      row.run,p.request,branch,row.member),unavailable)
  const root=join(db.base,'workspaces','teams',row.team,row.thread)
  need(!fileVeto(root,d.cwd),stale)
  return {branch,root}
}

// Observe closed branches after a restart without mounting a new agent.
// Keep only the metadata and tool arguments needed for matching the proofs.
async function history(ctx,id){
  let ob
  try{
    ob=await ctx.sessionQuery.observeSession(id)
    const {cursor,header}=ob
    if(header?.id!==id||!Number.isSafeInteger(cursor)||cursor<0||cursor>=100000)return
    const events=[]
    let budget=32*1024*1024
    for(let i=0;i<=cursor;i+=512){
      const rows=await ob.data.readEvents(i,Math.min(i+512,cursor+1))
      if(!rows?.length||rows.length>512||ob.cursor!==cursor)return
      for(const {type,seq,data,surfaceOp,sourceEventSeqs} of rows){
        if(seq!==events.length)return
        if(type==='user/message')events.push({type,seq,surfaceOp,sourceEventSeqs,data:{role:data.role,source:data.source,content:data.content?.length?[1]:[]}})
        else if(type.startsWith('compaction/')){
          const {turn,compactionId,shadowedSeqs,shadowedRange,error}=data
          events.push({type,seq,surfaceOp,data:{turn,compactionId,shadowedSeqs,shadowedRange,error:!!error}})
        }
        else if(type==='tool/call'){
          const args=['write','edit'].includes(data.name)?data.arguments:null
          if(args&&(typeof args!=='string'||(budget-=args.length)<0))return
          events.push({type,seq,data:{name:data.name,arguments:args}})
        }
        else events.push({type,seq,data:type==='session/end-seed'?data:{turn:data?.turn}})
      }
    }
    if(events.length===cursor+1)return {id,header,events,inheritedEventCount:ob.inheritedEventCount}
  }catch{/* Host history errors must not leak paths or arguments. */}
  finally{try{ob?.[Symbol.dispose]?.()}catch{/* Disposed by host. */}}
}

export async function recheckWrites(control,p,session){
  const {room,db}=control,{ctx}=room
  need(p.confirmed===true&&typeof p.request==='string'&&p.request.length>0,stale)
  const {branch,root}=check(control,p,session)
  const current=live(ctx,branch)
  const source=current||await history(ctx,branch)
  need(source,missing)
  const h=source.header
  need(source.id===branch&&h?.id===branch&&h.origin==='side'&&!h.isSeeded&&h.parentSession===p.session&&
    h.agentPreset===agentPresetId(p.member),unavailable)
  let events,delivery,cwd
  try{
    events=current?current.snapshotEvents():source.events
    cwd=current?ctx.workingDirectory?.get?.(current):h.cwd
    if(Array.isArray(events)&&events.length<=100000)delivery=latestDelivery(source,events,p.request,{writeReview:true})
  }catch{/* Incomplete history is not proof. */}
  need(delivery,missing)
  need(!fileVeto(root,cwd),stale)
  const validate=()=>{
    const fresh=check(control,p,session)
    need(fresh.branch===branch&&fresh.root===root&&live(ctx,branch)===current,stale)
  }
  if(!current)validate()
  let issue
  const claim=db.get('SELECT root,paths FROM group_writer_claims WHERE run=? AND localAnchor IS NULL',p.run)
  const repo=claim&&writerRoot(room,p.session)
  const shared=repo&&createHash('sha256').update(repo.normalize('NFC').toLowerCase()).digest('hex')===claim.root?
    {repo,scope:new Set(JSON.parse(claim.paths))}:undefined
  const writes=writeCheckpoint(db,p.run,{root,events,guard:fileVeto,shared,issue:code=>{issue=code}})
  // Don't hold SQLite's writer lock while inspecting files. The version
  // includes the tool ledger and recheck revision, so only one click wins.
  return db.tx(()=>{
    validate()
    if(writes.shared){
      const fresh=db.get('SELECT root,paths FROM group_writer_claims WHERE run=? AND localAnchor IS NULL',p.run)
      need(writerRoot(room,p.session)===repo&&fresh?.root===claim.root&&fresh.paths===claim.paths,stale)
    }
    const result=room.group.monitor.log.recheckWrites(p.run,p.request,writes,issue)
    need(result,stale)
    return result
  })
}
