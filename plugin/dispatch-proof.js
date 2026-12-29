import {dispatchReason,dispatchReasons} from './dispatch-reason.js'
// Only receipt data can establish that the team submitted work. Wording
// helps decide when to show a discrepancy. It never starts or retries a job.
const claim=/(?:已(?:经)?|刚刚?|刚才|现在|我把|我将|我(?:这边)?(?:又|也)?(?:重新)?)(?:[^。！？\n]{0,32}?)(?:派发|派单|下发|委派|分派|派给|派出|派下去|分配给|交给|安排给|安排.{0,12}(?:处理|修|补|执行)|让.{1,16}(?:修改|修复|补齐|处理|执行))|(?:派发|派单|下发|委派|分派|派给|派出)(?:了|成功|完毕|下去)|\b(?:already |successfully )?(?:dispatched|delegated|assigned the task)\b/iu
const reportedMail=/(?:已(?:经)?|刚|我).{0,24}(?:通知|告诉|发给|转告|联系).{0,24}(?:补齐|补交|修改|修复|重做|更新|处理|执行)/u
const posted=/(?:分工|任务)(?:已|已经)(?:成功)?(?:提交|派发)(?:到|至|给)?后台|(?:已经?|刚刚?)让.{1,24}?(?:开跑|开始工作|开工)|(?:已经?|刚刚?)安排.{1,24}?(?:开跑|开始工作|开工)/u
function claimsWork(text,data){
  if(!text)return false
  for(const line of text.slice(0,4096).replace(/「[^「」]*」|“[^“”]*”|\x60[^\x60]*\x60/g,'').split(/[。！？!?\n；]/u)){
    // A later qualification ("如果有结果我会通知你") does not deny an
    // explicit claim in the first clause. Keep corrections and quoted or
    // conditional statements out of the missing-receipt indicator.
    if(/更正|(?:实际上?|其实|但|却|结果)(?:仍|并|还|根本)?(?:没有|没|未|不曾|无法)(?:成功)?(?:派|提交|委派|交给)|(?:了|过)?吗\s*$|^\s*(?:你说|据说|假设|比如)/u.test(line))continue
    const statement=line.split(/[，,](?=\s*(?:如果|若有|稍后|我会|我将|预计|等到|之前|尚未看到))/u,1)[0]
    if(/^\s*>|如果|假如|若已|例如|举例|之前|上次|上轮|没有|未能|尚未|并未|未派|没派|无法|未实际|不能|不可|并非|不代表|未成功|失败|更正|是否|尚待|待确认|待审批|尚未接单|我会|我将|我打算|准备派|计划派|稍后|我可以|我建议|我还没|\b(?:not|never|if)\b/iu.test(statement))continue
    if(claim.test(statement)||reportedMail.test(statement)||posted.test(statement))return true
    const worker=/^\s*[@＠]?(.{1,64}?)\s*已(?:经)?(?:接单|开始执行|开始修改)(?:[，,\s]|$)/u.exec(statement)
    if(worker&&data.members?.some(m=>m.id!==data.leader&&m.name===worker[1]))return true
  }
  return false
}
const messages={
  missing:['未查到派单','本轮没有新增分工记录。请让负责人核对任务进度后正式派单。'],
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
export function attachDispatchChecks(data,events){
  // The human turn and a later review share an anchor. Follow-ups must
  // have a new run linked to this particular receipt, never the author's.
  const answers=new Map(),jobs=new Map(),plans=new Map(),notes=new Map()
  for(const m of data.group){
    if(m.originKey&&!m.formerLeader&&!m.edited&&!m.deleted&&m.agent===data.leader)
      answers.set(m.key,m)
  }
  if(!answers.size)return
  for(const p of data.projects)if(p.anchor&&!p.parent){
    if(!jobs.has(p.anchor))jobs.set(p.anchor,[])
    jobs.get(p.anchor).push(p)
  }
  for(const w of data.workflows||[])plans.set(w.anchor,w)
  for(const m of data.groupMail||[])if(!m.srcRun&&!m.dstRun&&m.intent==='message')notes.set(m.anchor,m)
  let anchor,answer,turn,sources
  for(const e of events){
    const d=e.data
    if(e.type==='turn/start'||e.type==='user/message'&&!context.has(d?.source?.kind)){
      const source=e.type==='user/message'&&d?.source
      sources=source?.kind==='agentteams-group-result'&&Array.isArray(source.runs)?new Set(source.runs):null
      anchor=sources?source.anchor:source?.kind==='user'&&d.id?'u:'+d.id:null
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
    const work=sources?all.filter(p=>sources.has(p.execution?.followupOf)):all
    const plan=!sources&&plans.get(key)
    const failed=turn?.failed
    let state
    if(work.length){
      if(partial(turn,work))state='partial'
      else if(work.some(p=>!p.receipt?.nextRun&&['blocked','failed','interrupted'].includes(p.status)&&p.receipt?.accepted===false))state='unconfirmed'
      else if(work.some(p=>p.receipt?.code==='writer_wait'))state='waiting'
      else if(work.some(p=>p.receipt?.state==='approval'&&!p.receipt.accepted))state='approval'
      else if(work.some(p=>['sending','queued','preparing'].includes(p.receipt?.state)&&!p.receipt.accepted))state='queued'
    }else if(sources){
      if(failed==='group_review'||claimsWork(answer.text,data))state='followup'
    }else if(failed==='group_mention'||failed==='group_plan')state='rejected'
    else if(plan&&claimsWork(answer.text,data)){
      if(plan.draft?.length)state='draft'
      else if(plan.state==='active')state='planned'
    }else if(failed==='misrouted')state='misrouted'
    else if(claimsWork(answer.text,data))state=notes.has(key)?'message':failed?'rejected':'missing'
    if(!state)continue
    const [title,detail]=messages[state]
    const code=['rejected','followup','partial'].includes(state)&&turn?.reason
    const why=code&&dispatchReasons[code]
    const cancelled=code==='refused'||code==='cancelled'
    answer.dispatchCheck={state,title:cancelled&&state==='rejected'?'本次未派单':title,
      detail:why?(state==='partial'?why+' 已有分工请勿重复派发。':why):detail}
  }
}
