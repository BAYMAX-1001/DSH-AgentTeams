import {createHash} from 'node:crypto'
import {field,need} from './store.js'
import {finishWithoutReview} from './completion-policy.js'

const stale='交付或团队已变化，请重新核对本次结果'
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')

// User acceptance belongs to a specific set of delivered runs, not a member,
// an entire session or a file name. Superseding a run invalidates the badge.
export function attachAcceptance(db,data){
  const {sessionId:sid,bindingId:binding,team,group,projects}=data
  if(!binding||!group)return
  const saved=new Map(db.all('SELECT * FROM group_user_acceptance WHERE session=? AND binding=? AND team=?',sid,binding,team).map(e=>[e.anchor,e]))
  const messages=new Map(group.map(m=>[m.key,m]))
  const rows=new Map(),plans=new Set((data.workflows||[]).map(w=>w.anchor))
  for(const p of projects){
    if(!p.anchor?.startsWith('u:')||p.kind!=='group'||plans.has(p.anchor))continue
    if(!rows.has(p.anchor))rows.set(p.anchor,[])
    rows.get(p.anchor).push(p)
  }
  const summaries=new Map(),blocked=new Set(),byRun=new Map(),additions=new Map()
  for(const m of group){
    if(m.run&&m.kind==='user')byRun.set(m.run,{input:m})
    if(m.deleted)continue
    if(m.replyTo&&m.key.startsWith('a:')&&m.text?.trim())summaries.set(m.replyTo,m)
    const f=m.followup
    if(m.mine&&f?.anchor&&!['cancelled','choose'].includes(f.state)){
      if(!additions.has(f.anchor))additions.set(f.anchor,[])
      additions.get(f.anchor).push(m)
    }
    if(f?.anchor&&f.kind==='repair'&&(f.state==='pending'||f.blockedReason))blocked.add(f.anchor)
  }
  for(const [anchor,items] of rows){
    const prompt=messages.get(anchor),answer=summaries.get(anchor)
    if(!answer||!prompt?.mine||prompt.deleted||prompt.edited||blocked.has(anchor)||prompt.leaderPlan&&!prompt.leaderPlan.accepted)continue
    const live=items.filter(p=>!p.receipt?.nextRun&&!p.execution?.leaderReview?.nextRun)
    if(!live.length||!live.some(p=>p.dispatchState==='done'))continue
    const receipts=[]
    for(const p of live){
      const r=p.receipt,reply=messages.get('m:'+r?.replySeq)
      if(p.status!=='done'||p.waiting||p.summaryGap||p.quality?.status==='failed'||p.execution?.leaderReview?.action==='ask'||
        p.dispatchState&&p.dispatchState!=='done'||!r?.accepted||r.state!=='done'||r.paused||r.op==='verify'||
        !reply||reply.deleted||reply.run!==p.run||reply.agent!==p.member||reply.kind!=='reply'||!reply.text?.trim())break
      if(byRun.has(p.run))byRun.get(p.run).reply=reply
      receipts.push([p.run,r.replySeq,reply.edited?reply.text:null,reply.fileVersions])
    }
    if(receipts.length!==live.length)continue
    const version=digest([anchor,prompt.text,answer.key,answer.text,answer.fileVersions,receipts.sort(([a],[b])=>a.localeCompare(b))])
    const record=saved.get(anchor),closed=!!(record?.closedAt&&record.version===version)
    // A human reopening or a superseded accepted version always wins.
    const automatic=!record&&finishWithoutReview(prompt,answer,live,byRun,additions.get(anchor))
    prompt.delivery80={version,revision:record?.revision||0,closed:closed||automatic,closedAt:closed?record.closedAt:null,
      ...automatic?{automatic:true}:{}}
  }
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
