import {observedTests} from './test-scope.js'
import {createHash} from 'node:crypto'
import {field,need} from './store.js'
import {completionDecision,documentFiles} from './completion-policy.js'
import {deliveryFiles} from './delivery-evidence.js'
import {deliveryOperations} from './task-evidence.js'
import {peerVerified} from './peer-verification.js'
import {fingerprint,homeKey} from './workspace-knowledge.js'
import {resourcesFor} from './workspace-resources.js'
import {allowedSource} from './project-references.js'

const stale='交付或团队已变化，请重新核对本次结果'
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')

// Rework normally supersedes the entire delivery. The only exception is
// an explicit file supplement that names its original, still-visible reply.
function retainedFor(db,p,live,messages,answer,byRun){
  const r=p.receipt,d=p.execution?.leaderReview,source='m:'+r?.replySeq
  if(d?.action!=='rework'||!d.nextRun||r?.nextRun!==d.nextRun||!r.accepted||
    !live.some(x=>x.run===d.nextRun&&x.member===p.member)||!answer.replySources?.includes(source))return
  const m=messages.get(source),input=byRun.get(p.run)?.input
  if(!input||input.deleted||input.edited||m?.kind!=='reply'||m.agent!==p.member||m.run!==p.run||
    m.thread!==p.thread||m.anchor!==p.anchor||!documentFiles(m).length)return
  const spec=db.get('SELECT data FROM group_dispatch_specs WHERE run=?',d.nextRun)
  if(spec&&JSON.parse(spec.data).retainDocuments===source)return m
}

function originals(db,sid,answer,replies){
  return [answer,...replies].flatMap(m=>deliveryFiles(db,sid,m.run,m.key,documentFiles(m,true)))
}

// User acceptance belongs to a specific set of delivered runs, not a member,
// an entire session or a file name. Superseding a run invalidates the badge.
export function attachAcceptance(db,data,events=[]){
  const {sessionId:sid,bindingId:binding,team,group,projects}=data
  if(!binding||!group)return
  const saved=new Map(db.all('SELECT * FROM group_user_acceptance WHERE session=? AND binding=? AND team=?',sid,binding,team).map(e=>[e.anchor,e]))
  const messages=new Map()
  for(const m of group)messages.set(m.key,messages.has(m.key)?null:m)
  const rows=new Map(),plans=new Set((data.workflows||[]).map(w=>w.anchor))
  for(const p of projects){
    if(!p.anchor?.startsWith('u:')||p.kind!=='group'||plans.has(p.anchor))continue
    if(!rows.has(p.anchor))rows.set(p.anchor,[])
    rows.get(p.anchor).push(p)
  }
  if(!rows.size)return
  const operations=deliveryOperations(db,sid,team),observed=observedTests(db,sid,team)
  let scope,selection
  const references=()=>({
    scope:scope??=fingerprint([homeKey(data),binding,team,sid]),
    allowed:(key,index,version)=>allowedSource(selection??=resourcesFor({db},data),'delivery',key,index,version)
  })
  const summaries=new Map(),blocked=new Set(),byRun=new Map(),additions=new Map()
  for(const w of data.workControls||[])if(w.mode!=='release')blocked.add(w.anchor)
  const uncertain=leaderActions(events)
  for(const m of group){
    if(m.run&&m.kind==='user')byRun.set(m.run,byRun.has(m.run)?null:{input:m})
    if(m.replyTo&&m.key.startsWith('a:')&&m.text?.trim())summaries.set(m.replyTo,messages.get(m.key))
    if(m.deleted)continue
    const f=m.followup
    if(m.mine&&f?.anchor&&!['cancelled','choose'].includes(f.state)){
      if(!additions.has(f.anchor))additions.set(f.anchor,[])
      additions.get(f.anchor).push(m)
    }
    if(f?.anchor&&f.kind==='repair'&&(f.state==='pending'||f.blockedReason))blocked.add(f.anchor)
  }
  for(const [anchor,items] of rows){
    const prompt=messages.get(anchor),answer=summaries.get(anchor)
    if(!answer||answer.deleted||!prompt?.mine||prompt.deleted||prompt.edited||blocked.has(anchor)||prompt.leaderPlan&&!prompt.leaderPlan.accepted)continue
    const live=items.filter(p=>!p.receipt?.nextRun&&!p.execution?.leaderReview?.nextRun)
    if(!live.length||!live.some(p=>p.dispatchState==='done'))continue
    if(prompt.leaderTasks?.items.some(i=>['blocked','waiting','paused'].includes(i.state)))continue
    const receipts=[]
    for(const p of live){
      const r=p.receipt,reply=messages.get('m:'+r?.replySeq),task=byRun.get(p.run)
      if(p.status!=='done'||p.waiting||p.summaryGap||p.quality&&p.quality.status!=='passed'||p.execution?.leaderReview?.action==='ask'||
        p.dispatchState&&p.dispatchState!=='done'||!r?.accepted||r.state!=='done'||r.paused||r.op==='verify'||
        !reply||reply.deleted||reply.run!==p.run||reply.agent!==p.member||reply.kind!=='reply'||!reply.text?.trim()||
        reply.thread!==p.thread||reply.anchor!==anchor||!task||task.input.thread!==p.thread||task.input.anchor!==anchor||
        p.dispatchState==='done'&&!answer.replySources?.includes(reply.key))break
      task.reply=reply
      receipts.push([p.run,r.replySeq,reply.edited?reply.text:null,reply.fileVersions])
    }
    if(receipts.length!==live.length)continue
    const retained=new Map()
    for(const p of items){
      const prior=retainedFor(db,p,live,messages,answer,byRun)
      if(!prior)continue
      retained.set(p.run,prior)
      receipts.push([p.run,p.receipt.replySeq,null,prior.fileVersions])
    }
    const version=digest([anchor,prompt.text,answer.key,answer.text,answer.fileVersions,receipts.sort(([a],[b])=>a.localeCompare(b))])
    const record=saved.get(anchor),closed=!!(record?.closedAt&&record.version===version)
    // A human reopening or a superseded accepted version always wins.
    const files=originals(db,sid,answer,[...live.map(p=>byRun.get(p.run).reply),...retained.values()])
    const verified=new Set()
    const decision=completionDecision(prompt,answer,live,byRun,additions.get(anchor),operations,files,
      writer=>live.some(peer=>{
        if(!peerVerified(db,data,writer,peer,byRun,operations,references))return false
        verified.add(peer.run)
        return true
      }))
    const tests=live.flatMap(p=>{
      const list=observed.get(p.run)
      if(!list?.length)return []
      const bases=new Set(list.map(t=>t.base))
      return [{member:p.member,count:list.length,changed:operations.get(p.run)?.changes||0,
        suites:[...new Set(list.map(t=>[t.area,t.runner].filter(Boolean).join(' ')))],
        base:bases.size===1?list[0].base:null,matched:verified.has(p.run)&&list.every(t=>t.pinned)}]
    })
    const priorRisk=items.some(p=>{
      const op=operations.get(p.run)
      return (p.receipt?.nextRun||p.execution?.leaderReview?.nextRun)&&
        (op?.unknown||op?.written!=null||op?.tested!=null||op?.documents&&!retained.has(p.run)||p.receipt.toolCount>(op?.total||0))
    })
    const check=priorRisk||uncertain.has(anchor)
    const automatic=!record&&!check&&decision.automatic
    const readReply=!record&&!check&&decision.ordinaryQuestion&&!prompt.leaderPlan&&
      answer.agent===data.leader&&!answer.nativeAttachments&&!answer.media?.length&&answer.key
    const reopened=record&&!record.closedAt&&record.version===version
    const state=closed?'accepted':automatic?'automatic':reopened?'reopened':'review'
    const reason=closed?'你已确认本次交付。':reopened?'你已重新打开本次交付。':record?'交付版本已变化，请重新核对。':
      decision.documents?.missing?.length?decision.documents.reason:check?'请核对主会话或前序分工中的实际操作。':decision.reason
    prompt.delivery80={version,...tests.length?{tests}:{},revision:record?.revision||0,closed:closed||automatic,closedAt:closed?record.closedAt:null,
      kind:decision.kind,state,reason,...readReply&&{readReply},...decision.documents&&{documents:decision.documents},...automatic?{automatic:true}:{}}
  }
}

// Side-branch receipts cannot attest to actions taken by the leader. Look
// only at operation names on this turn, never tool arguments or output.
const ordinary=new Set(['read','read_image','grep','glob','web_search','web_fetch','todo_write',
  'group_mention','group_review','group_intent','group_history','group_read_attachment','group_knowledge',
  'group_project','group_status','group_permissions','group_inbox'])
function leaderActions(events){
  const uncertain=new Set()
  let anchor
  for(const {type,data} of events){
    if(type==='turn/start'||type==='turn/end')anchor=null
    if(type==='user/message'){
      if(data.source?.kind==='user')anchor='u:'+data.id
      if(data.source?.kind==='agentteams-group-result')anchor=data.source.anchor
    }
    if(anchor&&(type==='tool/call'&&!ordinary.has(data.name)||type==='tool/result'&&(data.error||data.message?.isError)))
      uncertain.add(anchor)
  }
  return uncertain
}

export async function confirmDelivery(group,p){
  const sid=field(p.session,128),key=field(p.anchor,240)
  need(p.confirmed===true&&['close','reopen'].includes(p.op),'请确认本次交付操作')
  const r=await group.room.workspace.checkSource(sid)
  need(r.kind==='team'&&r.bindingId&&r.bindingId===p.bindingId&&r.team===p.team,stale)
  const data=await group.room.sessionInfo(sid)
  need(data.canPost&&data.bindingId===r.bindingId&&data.team===r.team,stale)
  const ack=data.group?.find(m=>m.key===key)?.delivery80
  need(ack&&ack.version===p.version&&ack.revision===p.revision&&ack.closed===(p.op==='reopen'),stale)
  return group.db.tx(()=>{
    need(group.current(sid,r.bindingId).team===r.team,stale)
    const current=group.db.get('SELECT revision FROM group_user_acceptance WHERE session=? AND binding=? AND team=? AND anchor=?',sid,r.bindingId,r.team,key)
    need((current?.revision||0)===ack.revision,stale)
    const closedAt=p.op==='close'?Date.now():null
    group.db.sql('INSERT OR REPLACE INTO group_user_acceptance(session,binding,team,anchor,version,revision,closedAt) VALUES(?,?,?,?,?,?,?)',
      sid,r.bindingId,r.team,key,ack.version,ack.revision+1,closedAt)
    return {closed:!!closedAt,revision:ack.revision+1}
  })
}
