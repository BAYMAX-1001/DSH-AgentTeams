import {dispatchReason,dispatchReasons} from './dispatch-reason.js'
import {dispatchClaims,requestedActors} from './dispatch-claims.js'
import {userInstruction} from './delegation-scope.js'

const messages={
  missing:['未查到派单','本轮没有新增分工记录。请让负责人核对任务进度后正式派单。'],
  delivery:['交付待核对','负责人答复时，未查到对应成员的有效交付。请核对本轮分工和成员回复。'],
  acceptance:['验收待核对','已有成员交付，未查到对应的验收记录。请核对交付和验收结果。'],
  execution:['接单待核对','未查到对应成员的接单回执。请核对分工记录和执行日志。'],
  rejected:['派单未成功',dispatchReasons.dispatchFailed],
  misrouted:['未派单','负责人尝试用普通消息安排工作，成员没有收到新任务。请让负责人正式派单。'],
  followup:['后续分工未派发','未查到本次复核或返工的新任务。请核对原交付和处理结果。'],
  partial:['部分派单未成功','有成员未收到新任务。请核对各成员的分工，避免重复派发已登记的任务。'],
  unconfirmed:['未确认接单','分工已登记，但执行中断或失败。请先核对分工记录和执行日志。'],
  message:['仅传信，未派单','收件人没有本轮执行分支。这条消息不会启动任务，请让负责人正式委派。'],
  waiting:['等待文件','分工已登记。文件释放后会重新核对，暂时无需重派。'],
  approval:['等待审批','分工已登记，尚需审批。请在主会话处理。'],
  queued:['等待接单','分工已登记，尚未收到成员接单回执。'],
  draft:['草案待确认','计划尚未启动，请先确认草案。'],
  planned:['计划等待调度','本轮已保存计划，尚无成员接单。请查看当前步骤。']
}
const context=new Set(['runtime-context','time-context','skill-catalog'])
function parameters(call){
  try{return typeof call.arguments==='string'?JSON.parse(call.arguments):call.arguments}
  catch{return null}
}
function recordCall(turn,call,result){
  const args=parameters(call)
  if(call.name==='group_plan'&&args?.op==='list')return
  if(call.name==='group_review'&&Array.isArray(args?.decisions)&&
    args.decisions.every(d=>['accept','ask'].includes(d?.action)))return
  // Merely listing a plan or accepting an old result cannot clear a
  // failed dispatch. Only successful calls of the same action qualify.
  if(!result.isError&&call.name!=='group_mention'){
    if(turn.failed===call.name)turn.failed=null
    return
  }
  if(call.name==='group_send'&&!result.content?.some(b=>b.type==='text'&&b.text?.includes('未派单，收件人没有本轮执行分支')))return
  if(result.isError){
    const text=result.content?.find?.(part=>part?.type==='text')?.text
    turn.reason=dispatchReason(text)||dispatchReason(result.error?.message)||'dispatchFailed'
  }
  if(!result.isError)turn.failed=null
  else if(call.name==='group_send')turn.failed||='misrouted'
  else turn.failed=call.name
  // Tool completions may arrive in either order. An unrelated successful
  // receipt cannot clear a denial for another assignee in the same turn.
  const targets=call.name==='group_send'?[args]:call.name==='group_mention'?args?.tasks:null
  if(Array.isArray(targets))for(const target of targets)if(typeof target?.member==='string'){
    const name=target.member.trim().replace(/^[@＠]/u,'')
    if(call.name==='group_send'){
      turn.mail??=new Set()
      turn.mail.add(name)
    }else{
      const set=result.isError?'denied':'submitted'
      turn[set]??=new Set()
      turn[set].add(JSON.stringify([name,typeof target.task==='string'?target.task.trim():'']))
    }
  }
}
function partial(turn,work){
  if(!turn)return false
  if(turn.mail&&[...turn.mail].some(name=>!work.some(p=>p.name===name)))return true
  return turn.denied?[...turn.denied].some(key=>!turn.submitted?.has(key)):turn.failed==='group_mention'
}

// workSummary already verifies the run, thread, author and unedited public
// reply. A tool success or receipt of the request cannot prove delivery.
function discrepancy(claims,answer,work,all,sources,replies,user,roster){
  const listed=new Set(answer.replySources)
  const reports=sources?[...work,...all.filter(p=>listed.has(p.workStatus?.evidence?.source))]:work
  let requested,active
  for(const {kind,members,people,jobs,all:collective} of claims){
    // A review may report an original delivery, but only a new branch can
    // substantiate an assignment made during that review.
    let candidates=kind==='dispatch'?work:reports
    if(people||collective||jobs){
      // A superseded attempt and its replacement are not two jobs.
      active??=new Set(reports.map(p=>p.run))
      candidates=candidates.filter(p=>!active.has(p.receipt?.nextRun))
    }
    let expected=members
    if(user&&!members.length&&(people||collective)){
      requested??=requestedActors(userInstruction(user),roster)
      if(collective||requested.length===people)expected=requested
    }
    // "two members" requires two identities. "two assignments" may be
    // handled by one member. "all" requires every current branch.
    const enough=rows=>{
      if(!rows.length||jobs&&rows.length<jobs||collective&&rows.length<candidates.length)return false
      if(!people&&!expected.length)return true
      const ids=new Set(rows.map(p=>p.member))
      return (!people||ids.size>=people)&&expected.every(id=>ids.has(id))
    }
    if(kind==='dispatch'||candidates.length&&(people||collective)){
      if(!enough(candidates))return sources?'followup':work.length?'partial':'missing'
    }
    if(kind==='execution'){
      if(!enough(candidates.filter(p=>p.receipt?.accepted)))return sources?'followup':work.length?'execution':'missing'
    }else if(kind==='delivery'||kind==='acceptance'){
      const delivered=candidates.filter(p=>deliveredBy(p,answer,replies))
      if(!enough(delivered))return 'delivery'
      if(kind==='acceptance'&&!enough(delivered.filter(p=>p.workStatus.evidence.kind==='accepted')))return 'acceptance'
    }
  }
}
function deliveredBy(p,answer,replies){
  const e=p.workStatus?.evidence
  return p.workStatus?.run===p.run&&['delivery','accepted'].includes(e?.kind)&&
    replies.get(e.source)?.time<=answer.time
}
export function attachDispatchChecks(data,events){
  // The human turn and a later review share an anchor. Follow-ups must
  // have a new run linked to this particular receipt, never the author's.
  const answers=new Map(),jobs=new Map(),plans=new Map(),notes=new Map(),replies=new Map()
  for(const m of data.group){
    if(m.kind==='reply')replies.set(m.key,m)
    if(m.originKey&&!m.formerLeader&&!m.edited&&!m.deleted&&m.agent===data.leader)
      answers.set(m.key,m)
  }
  if(!answers.size)return
  const roster=(data.members||[]).filter(m=>m.id!==data.leader&&m.name).sort((a,b)=>b.name.length-a.name.length)
  for(const p of data.projects)if(p.anchor&&!p.parent){
    if(!jobs.has(p.anchor))jobs.set(p.anchor,[])
    jobs.get(p.anchor).push(p)
  }
  for(const w of data.workflows||[])plans.set(w.anchor,w)
  for(const m of data.groupMail||[])if(!m.srcRun&&!m.dstRun&&m.intent==='message')notes.set(m.anchor,m)
  let anchor,answer,turn,sources,user
  for(const e of events){
    const d=e.data
    if(e.type==='turn/start'||e.type==='user/message'&&!context.has(d?.source?.kind)){
      const source=e.type==='user/message'&&d?.source
      sources=source?.kind==='agentteams-group-result'&&Array.isArray(source.runs)?new Set(source.runs):null
      anchor=sources?source.anchor:source?.kind==='user'&&d.id?'u:'+d.id:null
      user=!sources&&anchor?d:null
      answer=turn=null
    }
    if(!anchor)continue
    if(e.type==='tool/call'&&d.callId&&['group_mention','group_plan','group_send','group_review'].includes(d.name)){
      turn??={calls:new Map()}
      turn.calls.set(d.callId,d)
    }
    if(e.type==='tool/result'&&turn?.calls.has(d.message?.toolCallId)){
      const call=turn.calls.get(d.message.toolCallId)
      turn.calls.delete(d.message.toolCallId)
      recordCall(turn,call,d.message)
    }
    if(e.type==='assistant/message'){
      answer=d.interrupted||d.message?.content?.some(b=>b.type==='tool-call')?null:answers.get('a:'+d.message?.id)
    }
    if(e.type!=='turn/end')continue
    const key=anchor
    anchor=null
    if(d?.reason?.kind!=='completed'||!answer||answer.originKey!==key||!!answer.replyTo!==!!sources)continue
    const all=jobs.get(key)||[]
    const work=all.filter(p=>!(p.created>answer.time)&&(sources?sources.has(p.execution?.followupOf):!p.execution?.followupOf))
    const plan=!sources&&plans.get(key)
    const failed=turn?.failed
    let state
    if(work.length){
      if(partial(turn,work))state='partial'
      else if(work.some(p=>!p.receipt?.nextRun&&['blocked','failed','interrupted'].includes(p.status)&&p.receipt?.accepted===false))state='unconfirmed'
      else if(work.some(p=>p.receipt?.code==='writer_wait'))state='waiting'
      else if(work.some(p=>p.receipt?.state==='approval'&&!p.receipt.accepted))state='approval'
      else if(work.some(p=>['sending','queued','preparing'].includes(p.receipt?.state)&&!p.receipt.accepted))state='queued'
    }else if(sources&&failed==='group_review')state='followup'
    else if(failed==='group_mention'||failed==='group_plan')state='rejected'
    else if(failed==='misrouted')state='misrouted'
    if(!state){
      const claims=dispatchClaims(answer.text,roster)
      if(!claims.length)continue
      if(!work.length&&plan?.draft?.length)state='draft'
      else if(!work.length&&plan?.state==='active')state='planned'
      else if(!work.length&&!sources&&notes.has(key))state='message'
      else state=discrepancy(claims,answer,work,all,sources,replies,user,roster)
    }
    if(!state)continue
    const [title,detail]=messages[state]
    const code=['rejected','followup','partial'].includes(state)&&turn?.reason
    const why=code&&dispatchReasons[code]
    const cancelled=code==='refused'||code==='cancelled'
    answer.dispatchCheck={state,title:cancelled&&state==='rejected'?'本次未派单':title,
      detail:why?(state==='partial'?why+' 已有分工请勿重复派发。':why):detail}
  }
}
