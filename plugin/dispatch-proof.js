import {isBackground} from './compaction-context.js'
import {dispatchReason,dispatchReasons} from './dispatch-reason.js'
import {dispatchClaims,requestedWork} from './dispatch-claims.js'
import {userInstruction} from './delegation-scope.js'

const messages={
  missing:['未查到派单','本轮没有新增分工记录。请让负责人核对任务进度后正式派单。'],
  delivery:['交付待核对','负责人答复时，有效交付不足。请核对本轮分工和成员回复。'],
  acceptance:['验收待核对','验收记录不足。请核对交付和验收结果。'],
  execution:['接单待核对','接单回执不足。请核对分工记录和执行日志。'],
  rejected:['派单未成功',dispatchReasons.dispatchFailed],
  misrouted:['未派单','负责人尝试用普通消息安排工作，成员没有收到新任务。请让负责人正式派单。'],
  followup:['后续分工未派发','未查到本次复核或返工的新任务。请核对原交付和处理结果。'],
  partial:['部分派单未成功','请核对收到任务的成员和分工数量，避免重复派发已登记的任务。'],
  unconfirmed:['未确认接单','分工已登记，但执行中断或失败。请先核对分工记录和执行日志。'],
  message:['仅传信，未派单','收件人没有本轮执行分支。这条消息不会启动任务，请让负责人正式委派。'],
  waiting:['等待文件','分工已登记。文件释放后会重新核对，暂时无需重派。'],
  member:['等待成员','分工已登记。成员空闲后会重新核对文件和权限，无需重派。'],
  approval:['等待审批','分工已登记，尚需审批。请在主会话处理。'],
  queued:['等待接单','分工已登记，尚未收到成员接单回执。'],
  draft:['草案待确认','计划尚未启动，请先确认草案。'],
  planned:['计划等待调度','本轮已保存计划，尚无成员接单。请查看当前步骤。']
}
function parameters(call){
  try{return typeof call.arguments==='string'?JSON.parse(call.arguments):call.arguments}
  catch{return null}
}
function recordCall(turn,call,result,policy){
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
    // DSH uses the same tool rejection for a manual rejection and policy=never.
    if(policy==='never'&&turn.reason==='host'&&/user rejected tool/i.test(text||result.error?.message))
      turn.reason='hostDisabled'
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

// A review can mention a source also present in the new work. Count its
// run once, and never treat a superseded attempt as another assignment.
function currentRuns(rows){
  const runs=new Map(rows.map(p=>[p.run,p]))
  return [...runs.values()].filter(p=>!runs.has(p.receipt?.nextRun))
}
// Only use the recorded assignment for a named task. A member can mention
// another job in a reply, which is never evidence that it was assigned.
const normalized=text=>typeof text==='string'?text.slice(0,2048).normalize('NFKC').replace(/\s+/gu,''):''
function assignedTask(p,inputs){
  const input=inputs.get(p.run)
  if(input&&(input.edited||input.deleted||input.thread!==p.thread||input.anchor!==p.anchor))return ''
  const execution=p.execution
  if(execution&&(execution.run!==p.run||execution.member&&execution.member!==p.member))return ''
  const task=normalized(execution?execution.task:input?.text||p.title||p.workStatus?.goal)
  // An exclusion or a reference to another job is not an assignment.
  return task.split(/无需|不要|不用|不负责|不涉及|不包含|不包括|交由|另由|仅供参考/u,1)[0]
}
function* namedClaims(claims){
  for(const c of claims){
    const labels=c.topic?.split(/以及|和|与|、/u).map(s=>s.trim())
    if(labels?.length>1&&labels.every(s=>s.length>=2)&&
       (c.members.length<=1||c.respective&&c.members.length===labels.length)){
      for(const [i,topic] of labels.entries())
        yield {...c,topic,members:c.members.length<=1?c.members:[c.members[i]]}
    }else yield c
  }
}
// Resolve an omitted recipient only from an explicit request in this turn.
// A task list describes coverage, not a minimum number of runs: a single
// job covering both objects can satisfy both for the same assignee.
function scopedClaims(raw,user,roster,hasWork){
  const claims=[...namedClaims(raw)]
  if(!claims.some(c=>!c.members.length&&(c.topic||c.unnamed||c.all||c.people)))return claims
  const requests=user?requestedWork(userInstruction(user),roster):[]
  const requested=[...new Set(requests.flatMap(r=>r.members))]
  const owners=new Map()
  for(const {members,topic} of namedClaims(requests)){
    if(!topic)continue
    const key=normalized(topic)
    if(!owners.has(key))owners.set(key,new Set())
    for(const id of members)owners.get(key).add(id)
  }
  const scoped=[]
  for(const claim of claims){
    if(claim.members.length){scoped.push(claim);continue}
    const ids=owners.get(normalized(claim.topic))
    if(claim.implicit&&!ids||claim.unnamed&&!requested.length&&!hasWork)continue
    if(ids)scoped.push({...claim,members:[...ids]})
    else if(claim.unnamed||claim.all||claim.people===requested.length)scoped.push({...claim,members:requested})
    else scoped.push(claim)
  }
  return scoped
}
function discrepancy(claims,answer,work,all,sources,replies,inputs){
  const listed=sources&&new Set(answer.replySources)
  const assigned=currentRuns(work)
  // A queued plan can acquire its members after the leader's answer. It
  // validates dispatch only, never a claim of execution or delivery then.
  const reports=sources?currentRuns([...work,...all.filter(p=>listed.has(p.workStatus?.evidence?.source))]):
    assigned.filter(p=>!(p.created>answer.time))
  const names=new Map()
  for(const {kind,members,people,jobs,ordinal,each,all:collective,topic} of claims){
    // A review may report an original delivery, but only a new branch can
    // substantiate an assignment made during that review.
    const scope=kind==='dispatch'?assigned:reports
    // A second member's receipt cannot satisfy "two jobs for A".
    const related=members.length?scope.filter(p=>members.includes(p.member)):scope
    const subject=normalized(topic)
    const candidates=subject?related.filter(p=>{
      if(!names.has(p.run))names.set(p.run,assignedTask(p,inputs))
      return names.get(p.run).includes(subject)
    }):related
    // With several indistinguishable assignments, an unqualified claim
    // cannot borrow the sole successful receipt. Explicit counts and
    // ordinal lists continue to use their own thresholds.
    const ambiguous=!jobs&&!ordinal&&members.length>0&&candidates.length>new Set(candidates.map(p=>p.member)).size
    // "two members" requires two identities. "two assignments" may be
    // handled by one member. "all" requires every current branch.
    const enough=rows=>{
      if(!rows.length||jobs&&rows.length<jobs||(collective||ambiguous)&&rows.length<candidates.length)return false
      if(!people&&!members.length)return true
      if(each&&members.some(id=>rows.filter(p=>p.member===id).length<jobs))return false
      const ids=new Set(rows.map(p=>p.member))
      return (!people||ids.size>=people)&&members.every(id=>ids.has(id))
    }
    const warning=state=>{
      const received=candidates.filter(hasReceipt)
      const delivered=received.filter(p=>deliveredBy(p,answer,replies))
      const accepted=delivered.filter(p=>p.workStatus.evidence.kind==='accepted')
      // The existing notice displays only the counts for this claim. Never
      // expose internal run IDs, tool output or another request's receipts.
      const note=ambiguous||subject&&!candidates.length?'任务对应关系未核实。':''
      const other=related.length-candidates.length
      const counts=note+'相关分工登记 '+candidates.length+' 项，已接单 '+received.length+' 项，已交付 '+delivered.length+' 项，已验收 '+accepted.length+' 项。'+
        (other?(members.length===1?'同一成员':'')+'本轮另有 '+other+' 项分工。':'')
      return {state,counts}
    }
    if(kind==='dispatch'||candidates.length&&(people||collective)){
      if(!enough(candidates))return warning(sources?'followup':work.length?'partial':'missing')
    }
    if(kind==='execution'){
      if(!enough(candidates.filter(hasReceipt)))return warning(sources?'followup':work.length?'execution':'missing')
    }else if(kind==='delivery'||kind==='acceptance'){
      const delivered=candidates.filter(p=>deliveredBy(p,answer,replies))
      if(!enough(delivered))return warning('delivery')
      if(kind==='acceptance'&&!enough(delivered.filter(p=>p.workStatus.evidence.kind==='accepted')))return warning('acceptance')
    }
  }
}
// Waiting jobs can be acknowledged later. Only a delivery needs an
// actual reply dated no later than the leader's answer.
function hasReceipt(p){
  const r=p.receipt
  return r?.accepted&&(!r.run||r.run===p.run)&&(!r.member||r.member===p.member)
}
function deliveredBy(p,answer,replies){
  const e=p.workStatus?.evidence
  const reply=replies.get(e?.source)
  return hasReceipt(p)&&p.workStatus?.run===p.run&&['delivery','accepted'].includes(e?.kind)&&
    reply?.time<=answer.time&&!reply.deleted&&!reply.edited&&(!reply.run||reply.run===p.run)&&
    (!reply.agent||reply.agent===p.member)&&(!reply.thread||reply.thread===p.thread)
}
export function attachDispatchChecks(data,events){
  // The human turn and a later review share an anchor. Follow-ups must
  // have a new run linked to this particular receipt, never the author's.
  const answers=new Map(),jobs=new Map(),plans=new Map(),notes=new Map(),replies=new Map(),inputs=new Map()
  for(const m of data.group){
    if(m.kind==='reply')replies.set(m.key,m)
    if(m.kind==='user'&&m.run)inputs.set(m.run,m)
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
  let anchor,answer,turn,sources,user,policy
  for(const e of events){
    const d=e.data
    if(e.type==='approval/policy')policy=d?.policy
    if(e.type==='turn/start'||e.type==='user/message'&&!isBackground(e)){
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
      recordCall(turn,call,d.message,policy)
    }
    if(e.type==='assistant/message'){
      answer=d.interrupted||d.message?.content?.some(b=>b.type==='tool-call')?null:answers.get('a:'+d.message?.id)
    }
    if(e.type!=='turn/end')continue
    const key=anchor
    anchor=null
    if(d?.reason?.kind!=='completed'||!answer||answer.originKey!==key||!!answer.replyTo!==!!sources)continue
    const all=jobs.get(key)||[]
    const plan=!sources&&plans.get(key)
    const failed=turn?.failed
    let steps
    const work=all.filter(p=>{
      if(sources)return !(p.created>answer.time)&&sources.has(p.execution?.followupOf)
      if(p.execution?.followupOf)return false
      if(!(p.created>answer.time))return true
      // The same anchor may also contain later manual dispatches. Accept
      // only a current, fully matched run of this turn's confirmed plan.
      if(failed||!plan?.id||p.workflow!==plan.id||!['active','done'].includes(plan.state)||!p.run||!p.thread)return false
      steps??=new Map(plan.tasks?.map(t=>[t.run,t]))
      const t=steps.get(p.run)
      return !!t&&!t.supersededBy&&t.id===p.node&&t.thread===p.thread&&t.member===p.member
    })
    let state,counts
    if(work.length){
      if(partial(turn,work))state='partial'
      else if(work.some(p=>!p.receipt?.nextRun&&['blocked','failed','interrupted'].includes(p.status)&&p.receipt?.accepted===false))state='unconfirmed'
      else if(work.some(p=>p.receipt?.code==='writer_wait'))state='waiting'
      else if(work.some(p=>p.receipt?.code==='member_wait'))state='member'
      else if(work.some(p=>p.receipt?.state==='approval'&&!p.receipt.accepted))state='approval'
      else if(work.some(p=>['sending','queued','preparing'].includes(p.receipt?.state)&&!p.receipt.accepted))state='queued'
    }else if(sources&&failed==='group_review')state='followup'
    else if(failed==='group_mention'||failed==='group_plan')state='rejected'
    else if(failed==='misrouted')state='misrouted'
    if(!state){
      const claims=scopedClaims(dispatchClaims(answer.text,roster),user,roster,work.length||sources)
      if(!claims.length)continue
      if(!work.length&&plan?.draft?.length)state='draft'
      else if(!work.length&&plan?.state==='active')state='planned'
      else if(!work.length&&!sources&&notes.has(key))state='message'
      else ({state,counts}=discrepancy(claims,answer,work,all,sources,replies,inputs)||{})
    }
    if(!state)continue
    const [title,detail]=messages[state]
    const code=['rejected','followup','partial'].includes(state)&&turn?.reason
    const why=code&&dispatchReasons[code]
    const cancelled=code==='refused'||code==='cancelled'
    answer.dispatchCheck={state,title:cancelled&&state==='rejected'?'本次未派单':title,
      ...code==='interruptedFile'&&{interruptedFile:true},
      detail:(counts||'')+(why?(state==='partial'?why+' 已有分工请勿重复派发。':why):detail)}
  }
}
