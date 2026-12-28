import {replyTag,promptKey,intentRevision} from './prompt-replies.js'
import {need} from './store.js'
import {cycleIntent,readIntent} from './leader-cycle.js'
import {attachLeaderTasks} from './leader-tasks.js'
import {dshMode} from './group-dispatch.js'
import {gate,soloRequest,veto} from './policy.js'
import {draftRequest,explicitPlan} from './workflow-policy.js'

// A promise in prose is neither an authorization nor a receipt. Only bridge a
// short acknowledgement of an already authorised, unambiguous human cycle.
function acknowledged(events,anchor,cycle){
  const start=events.findLastIndex(e=>e.type==='turn/start')
  if(start<0)return false
  let seen=false,reply='',ended=false
  for(let i=start+1;i<events.length;i++){
    const {type,data}=events[i]
    if(type==='user/message'&&['user','agentteams-group-result'].includes(data.source?.kind)){
      if(seen||data.source.kind!=='user'||'u:'+data.id!==anchor)return false
      seen=true
    }
    if(type==='assistant/message'){
      if(!seen||data.interrupted||ended)return false
      for(const b of data.message?.content||[]){
        if(b.type==='tool-call'&&!['group_status','group_intent','group_permissions','group_history','group_project','group_knowledge'].includes(b.name))return false
        if(b.type==='text')reply+=b.text
      }
    }
    if(type==='turn/end')ended=data.reason?.kind==='completed'
  }
  // Fail closed on questions, refusals, requests for approval or a substantive
  // answer. Never extract the job, target, or permissions from model text.
  if(!ended||!reply.trim()||reply.length>160||/[?？]|暂时|等你|无法|需要|审批|确认后|不能|没有权限|请提供|稍后|已派|已经派|已完成|完成了/u.test(reply))return false
  // Match an acknowledgement with optional echoes of this exact human
  // topic. A substantive answer, refusal or another subject fails closed.
  for(const part of [cycle.topic,cycle.impact])if(part)reply=reply.replaceAll(part,'')
  const ok=reply.trim().replace(/[\s，。,！!.、：:「」]/gu,'')
  return ok.length<=80&&/^(?:好[的嘞]?|明白[了]?|收到[了]?|了解[了]?|没问题|我|这就|马上|会|先|已[经]?|按要求|立即|现在|正在|来|开始|进行|安排|派发|委派|给|开发成员|成员|查明|定位|排查|查一下|查清楚?|核实|核查|核对|看看|检查|跟进|着手|根因|原因|问题|再|并|和|然后|顺便|一起|一并|处理|影响范围|有没有|是否|受到?|影响|修复|测试|验证|后|记下[来]?了?|登记了?)+$/u.test(ok)
}
const changed='当前会话、任务或授权已变化，未自动派发。请核对后重新安排。'
const revision=s=>JSON.stringify([s.id,s.revision,s.leader,s.agents.map(a=>[a.id,a.revision])])
const ticket=(sid,binding,anchor)=>JSON.stringify([sid,binding,anchor])

export class LeaderScheduler{
  constructor(group){
    this.group=group
    this.db=group.db
    this.claims=new WeakMap()
    this.reads=new WeakMap()
    this.pending=new Set()
    this.db.db.exec("CREATE TABLE IF NOT EXISTS group_schedules(session TEXT NOT NULL,binding TEXT NOT NULL,anchor TEXT NOT NULL,"+
      "state TEXT NOT NULL, reason TEXT NOT NULL, run TEXT, PRIMARY KEY(session,binding,anchor))")
  }
  claim(agent,m){
    const session=agent.session
    this.claims.delete(session)
    this.reads.delete(session)
    if(session.header?.origin||!m.id||m.content?.length!==1||m.content[0]?.type!=='text')return
    const raw=m.content[0].text
    const text=m.source?.rpcId?.startsWith?.('leader-')?raw.trim().replace(/^@\S+\s+/,''):raw
    if(replyTag(text)||draftRequest(text)||explicitPlan(text))return
    const check=!cycleIntent(text)
    if(check&&!readIntent(text))return
    const {room,ctx}=this.group,sid=session.id
    const r=room.workspace.route(sid)
    if(r?.kind!=='team'||!r.active||r.pending||r.archived||r.denied||!r.bindingId)return
    const snap=this.db.snapshot(r.team)
    if(!this.group.followups.automatic(sid,r.bindingId,snap))return
    this.claims.set(session,{sid,binding:r.bindingId,anchor:'u:'+m.id,stamp:revision(snap),mode:dshMode(ctx,session),check})
  }
  readClaim(session,anchor){
    const claim=this.claims.get(session)||this.reads.get(session)
    if(!claim?.check||claim.anchor!==anchor)return
    if(this.group.workflow.count(session.id,anchor)||this.db.get('SELECT 1 FROM group_jobs WHERE session=? AND anchor=?',session.id,anchor))return
    const events=session.snapshotEvents(),input=events.find(e=>e.type==='user/message'&&e.data?.source?.kind==='user'&&'u:'+e.data.id===anchor)?.data
    if(input?.content?.length!==1||input.content[0].type!=='text')return
    const raw=input.content[0].text
    const check=readIntent(input.source.rpcId?.startsWith?.('leader-')?raw.trim().replace(/^@\S+\s+/,''):raw)
    if(check&&acknowledged(events,anchor,check))return check
  }
  idle(agent){
    const session=agent.session,claim=this.claims.get(session)
    if(!claim)return
    const {sid,binding,anchor}=claim,keys=[sid,binding,anchor],id=ticket(...keys)
    const {group,db}=this
    const cycle=group.followups.cycle(session,anchor)
    const ready=cycle&&this.ready(agent,session,claim)
    this.claims.delete(session)
    if(!ready)return
    const events=session.snapshotEvents()
    if(!acknowledged(events,anchor,cycle))return
    if(!db.sql("INSERT OR IGNORE INTO group_schedules VALUES(?,?,?,'pending','正在核对派发条件',NULL)",...keys).changes)return
    if(cycle.check)this.reads.set(session,claim)
    this.pending.add(id)
    this.schedule(agent,session,claim,cycle).then(reason=>{
      if(!group.dispatch.stopped&&reason)db.sql("UPDATE group_schedules SET state='blocked',reason=? WHERE session=? AND binding=? AND anchor=? AND state='pending'",
        reason,...keys)
    }).finally(()=>{
      this.pending.delete(id)
      if(this.reads.get(session)===claim)this.reads.delete(session)
    }).catch(()=>{}) // A lost reservation stays visible as blocked.
  }
  // This update shares the transaction with the real work reservation.
  started({sid,binding,anchor},run){
    need(this.db.sql("UPDATE group_schedules SET state='started',reason=?,run=? WHERE session=? AND binding=? AND anchor=? AND state='pending'",
      '已补派只读核查，验收后按原授权继续。',run,sid,binding,anchor).changes===1,changed)
  }
  ready(agent,session,{sid,binding,anchor,stamp,mode}){
    const {group,db}=this
    if(group.dispatch.stopped||agent.session!==session||agent.status!=='idle'||agent.inbox?.nextTurn?.length||agent.inbox?.nextStep?.length||
      group.ctx.agents?.get?.(sid)!==agent||dshMode(group.ctx,session)!==mode||soloRequest(session,anchor))return false
    const intent=group.intents.current(sid,binding,anchor,session.snapshotEvents())
    const cycle=group.followups.cycle(session,anchor)
    if(!cycle||!intent||intent.kind!==cycle.kind||cycle.kind==='repair'&&!intent.explicitRepair||
      intent.state!=='recorded'||intent.requiresConfirmation)return false
    let from
    try{from=group.scope(agent,null)}catch{return false}
    return !from.notice&&from.anchor===anchor&&from.binding===binding&&from.sid===sid&&revision(from.snap)===stamp&&
      !group.workflow.focus.notice(sid,binding,from.snap.id,anchor,from.userText)&&!draftRequest(from.userText)&&!explicitPlan(from.userText)&&
      !veto(from.actor,'team_dispatch',{})&&!veto(from.actor,'group_plan',{})&&group.followups.automatic(sid,binding,from.snap)&&
      !group.workflow.count(sid,anchor)&&!db.get('SELECT 1 FROM group_jobs WHERE session=? AND anchor=?',sid,anchor)
  }
  async schedule(agent,session,claim,cycle){
    try{
      const {snap}=this.group.scope(agent,null)
      const read=cycle.kind==='investigate'
      const candidates=snap.agents.filter(m=>m.enabled&&m.id!==snap.leader&&!gate(this.db,snap,m)&&
        (read?!veto(m,'read',{})||!veto(m,'group_project',{}):!veto(m,'write',{})||!veto(m,'edit',{})))
      const dev=candidates.filter(m=>/开发|程序员|软件工程师|研发|developer/i.test(m.duty||m.name))
      const busy=this.group.workflow.busy(claim.sid).members
      const pool=dev.length?dev:candidates
      const free=pool.filter(m=>!busy.has(m.id))
      const member=pool.length===1?pool[0]:free.length===1?free[0]:read?free[0]||pool[0]:null
      if(!member&&read)return '缺少可读项目资料的成员，请核对成员授权。'
      if(!member)return candidates.length?'有多名可执行成员，请指定由谁排查。':'缺少具备本地修复权限的开发成员，请核对成员授权。'
      const tasks=[{member:member.name,task:cycle.check?'依据已授权资料核对原要求，报告实际结论、依据与未覆盖部分。':
        '检查原问题的复现条件、实现路径和失败证据，给出影响范围及建议的验证方法。'}]
      const guard=()=>this.ready(agent,session,claim)&&acknowledged(session.snapshotEvents(),claim.anchor,cycle)
      const controller=new AbortController()
      let timer
      try{
        // A provider catalogue may ignore abort. Publish a bounded status,
        // and prevent a late resolution from starting a new job.
        const timeout=new Promise(resolve=>{
          timer=setTimeout(()=>{
            controller.abort()
            resolve('核对模型配置超时，未自动派发。请检查成员模型后继续。')
          },15000)
          timer.unref?.()
        })
        return await Promise.race([timeout,this.group.delegate(agent,null,{tasks},{callId:'schedule:'+claim.anchor},
          controller.signal,false,undefined,guard).then(()=>undefined)])
      }finally{clearTimeout(timer)}
    }catch{
      return changed
    }
  }
  blocked(sid,binding,anchor){
    const row=this.db.get('SELECT state FROM group_schedules WHERE session=? AND binding=? AND anchor=?',sid,binding,anchor)
    return row?.state==='blocked'||row?.state==='pending'&&!this.pending.has(ticket(sid,binding,anchor))
  }
  view(data){
    const {sessionId:sid,bindingId:binding}=data
    const rows=this.db.all('SELECT anchor,state,reason,run FROM group_schedules WHERE session=? AND binding=?',sid,binding)
    const messages=rows.length&&new Map(data.group.map(m=>[m.key,m]))
    for(const {anchor,state,reason,run} of rows){
      const m=messages.get(anchor)
      if(!m?.intent||m.intent.state==='cancelled'||m.deleted||m.edited)continue
      m.scheduler=state==='pending'&&!this.pending.has(ticket(sid,binding,anchor))?
        {state:'blocked',reason:'自动派发时服务中断，请核对已有分工后继续。'}:{state,reason,run}
      if(m.scheduler.state==='blocked'&&!m.intent.plan){
        if(m.intent.state==='answered')m.scheduler={state:'answered',reason:m.intent.reason}
        else if(!m.replyKey144){
          const row=this.group.intents.rows(sid,binding,anchor)[0]
          if(row)m.replyKey144=promptKey(sid,binding,'intent',anchor,intentRevision(row))
        }
      }
    }
    const checks=new Map(this.db.all("SELECT d.run,json_extract(s.data,'$.acceptance') AS criteria FROM group_dispatches d "+
      "JOIN group_dispatch_specs s ON s.run=d.run WHERE d.session=? AND d.binding=? AND json_array_length(s.data,'$.acceptance')>0",
      sid,binding).map(r=>[r.run,JSON.parse(r.criteria)]))
    attachLeaderTasks(data,checks)
  }
}
