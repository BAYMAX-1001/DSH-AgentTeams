import {createHash} from 'node:crypto'
import {field,need} from './store.js'

// Separate from user acceptance: hiding a reminder grants no rights and
// never changes a run, its review, a workflow or the DSH transcript.
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const keyFor=(binding,team,anchor)=>'inbox97:'+digest([binding,team,anchor])
const stale='待办已更新，请核对最新状态后再操作。'
export function inboxVersions(db,data){
  const {sessionId:sid,bindingId:binding,team,group}=data
  if(!binding||!team||!group||!data.canPost)return
  const entries=new Map(),readable=new Map(),blocked=new Set()
  for(const a of data.summaryAlerts||[])blocked.add(a.anchor)
  for(const a of data.mainDelivery?.items||[])blocked.add('u:'+a.id)
  for(const w of data.workflows||[])blocked.add(w.anchor)
  for(const w of data.workControls||[])if(w.mode!=='release'||w.confirmation)blocked.add(w.anchor)
  const add=(anchor,value)=>{
    if(!anchor)return
    if(!entries.has(anchor))entries.set(anchor,[])
    entries.get(anchor).push(JSON.stringify(value))
  }
  // Skip elapsed time, polling counters and progress text. Only a meaningful
  // change in the question, delivery, approval or warning reopens the card.
  for(const p of data.projects||[]){
    const r=p.receipt,e=p.execution,v=e?.leaderReview
    if(p.workflow||p.status!=='done'||p.waiting||p.dispatchIssue||p.summaryGap||p.summaryReview||
      p.quality||e?.quality||r?.state!=='done'||r.paused||!r.accepted||v&&v.action!=='accept'||
      ['warning','danger'].includes(e?.monitor?.level))blocked.add(p.anchor)
    add(p.anchor||'r:'+p.run,['job',p.run,p.status,r?.state,r?.paused,r?.replySeq,r?.nextRun,
      p.dispatchState,p.quality?.status,e?.quality?.status,p.waiting?.title,v?.action,v?.nextRun,
      e?.monitor?.level,p.dispatchIssue?.code,r?.accepted])
  }
  for(const w of data.workflows||[])add(w.anchor,['plan',w.id,w.state,w.held,w.focus?.phase,w.focus?.ready,
    w.focus?.accepted,w.focus?.notice,w.draft?.map(d=>[d.id,d.member,d.task]),
    w.tasks?.map(t=>[t.id,t.run,t.status,t.supersededBy,t.quality?.status,t.reason])])
  for(const m of group){
    if(m.followup)blocked.add(m.followup.anchor||m.key)
    if(m.delivery80?.readReply&&!m.delivery80.closed&&m.delivery80.state==='review'&&
      !m.intent?.requiresConfirmation&&m.intent?.state!=='confirm'&&m.instruction?.scope!=='choose'&&
      m.scheduler?.state!=='blocked'&&!m.leaderTasks?.attention)readable.set(m.key,m.delivery80.readReply)
    if(m.followup)add(m.followup.anchor||m.key,['follow',m.key,m.followup.state,m.followup.nextRun,
      m.followup.regressionRun,m.followup.blockedReason,m.deleted,m.version])
    if(m.delivery80)add(m.key,['delivery',m.delivery80.version,m.delivery80.revision])
    if(m.replyTo&&m.key.startsWith('a:')&&entries.has(m.replyTo))add(m.replyTo,['reply',m.key,m.deleted,m.edited])
  }
  if(!entries.size)return
  const marks=new Map(db.all("SELECT item,version,data FROM group_marks WHERE session=? AND item GLOB 'inbox97:*'",sid).map(r=>[r.item,r]))
  data.inboxArchive=Object.fromEntries([...entries].map(([anchor,items])=>{
    const id=keyFor(binding,team,anchor),mark=marks.get(id),revision=mark?.version||0
    const version=digest([id,items.sort()])
    const readReply=!blocked.has(anchor)&&readable.get(anchor)
    const restored=mark?.data===JSON.stringify({restored:version})
    const archived=mark?.data===JSON.stringify({version})||
      !!readReply&&mark?.data===JSON.stringify({version,readReply})
    return [anchor,{version,revision,archived,...readReply&&{readReply},...restored&&{restored}}]
  }))
}
export async function archiveInbox(group,p){
  const sid=field(p.session,128),reading=p.op==='read'
  const items=reading?p.items:[p]
  need((reading||p.op==='archive'||p.op==='restore')&&Array.isArray(items)&&items.length>0&&items.length<=32,stale)
  const r=await group.room.workspace.checkSource(sid)
  need(r.kind==='team'&&r.bindingId&&r.bindingId===p.bindingId&&r.team===p.team,stale)
  const data=await group.room.sessionInfo(sid)
  need(data.canPost&&!data.archived&&!data.denied&&data.bindingId===r.bindingId&&data.team===r.team,stale)
  return group.db.tx(()=>{
    need(group.current(sid,r.bindingId).team===r.team,stale)
    // One snapshot for the visible batch. Ignore individual obsolete read
    // receipts. A user's explicit restore pins this version across reloads.
    const updated=[]
    for(const item of items){
      const anchor=field(item?.anchor,240),row=data.inboxArchive?.[anchor]
      const valid=row?.version&&row.version===item.version&&row.revision===item.revision&&row.archived===(p.op==='restore')
      if(reading&&(!valid||row.restored||!row.readReply||row.readReply!==item.readReply))continue
      need(valid,stale)
      const key=keyFor(r.bindingId,r.team,anchor)
      const old=group.db.get('SELECT version FROM group_marks WHERE session=? AND item=?',sid,key)
      if(reading&&(old?.version||0)!==row.revision)continue
      need((old?.version||0)===row.revision,stale)
      const archived=p.op!=='restore'
      const mark=archived?{version:row.version,...reading&&{readReply:row.readReply}}:{restored:row.version}
      group.db.sql('INSERT OR REPLACE INTO group_marks(session,item,version,data) VALUES(?,?,?,?)',
        sid,key,row.revision+1,JSON.stringify(mark))
      if(!reading)return {archived,revision:row.revision+1}
      updated.push(anchor)
    }
    return {updated}
  })
}
