import {evidenceReview,pointEvidence} from './requirement-evidence.js'
import {assessReport} from './group-quality.js'
import {impactTitle,impactReason} from './leader-cycle.js'
import {conflictsFor,gapReason,gapsFor} from './leader-coordination.js'
import {activeQuestion,requirementPoints,trackedPoints} from './summary-check.js'
import {documentCheck} from './delivery-check.js'
import {deliveryFiles} from './delivery-evidence.js'

// A task has a single source of truth. Rebuild the short checklist from
// plans, committed addenda, public dispatches and review edges on each read.
// These display values are never read back as a grant or a success verdict.
const short=(text,n=72)=>text?.replace(/\s+/gu,' ').trim().slice(0,n)
const status=(state,reason,next)=>({state,reason:short(reason,140),...next?{next:short(next,140)}:{}})
const priority=['waiting','blocked','paused','review','running','pending','cancelled','done']
function checklist(items){
  if(!items.length)return
  const first=priority.map(state=>items.find(i=>i.state===state)).find(Boolean)
  return {state:first.state,reason:first.reason,...first.next?{next:first.next}:{},items}
}
const pending=reason=>status('pending',reason||'待负责人安排')
const review=reason=>status('review',reason||'等待负责人验收')
const blocked=(reason,next)=>status('blocked',reason||'请核对未完成的分工',next)
const waiting=(reason,next)=>status('waiting',reason||'等待用户确认',next)
const done=()=>status('done','已完成')
const stopped=()=>status('cancelled','已停止后续操作')
const paused=()=>status('paused','后续操作已暂停')
const active=p=>['running','queued','recovering','approval'].includes(p.status)

const resolveConflict='比对双方的原始依据和统计口径，仅复核争议项。仍无法判断时列出差异，请用户决定。'
function findings(checks,conflicts,run){
  const gaps=gapReason(gapsFor(checks))
  const disputed=conflicts?.flatMap(c=>[...c.passed,...c.failed].filter(r=>r.run===run).map(r=>r.check))
  const conflict=disputed?.length?'第 '+disputed.join('、')+' 项与另一份交付结论冲突':undefined
  return {reason:[conflict,gaps].filter(Boolean).join('。'),conflict}
}
function runState(p,byKey,checks,conflicts){
  const r=p.receipt,x=p.execution,decision=x?.leaderReview
  if(r?.paused||r?.state==='paused')return paused()
  if(['stopped','stopping','rejected'].includes(r?.state)||p.status==='cancelled')return status('cancelled',r?.label||'已停止')
  if(p.status==='approval')return waiting(r?.label||'等待审批')
  if(p.status==='queued')return pending('已排队，等待执行')
  if(active(p))return status('running',r?.label||'等待成员交付')
  if(decision?.action==='ask'&&!decision.answered)return waiting(decision.reason,'请回复负责人提出的问题，已交付的部分会保留。')
  if(p.status!=='done'||!r?.accepted||r.state!=='done')return blocked(r?.detail||r?.label||r?.advice,
    r?.toolCount?'先核对原分支已执行的操作和文件，避免重复执行。':r?.advice&&r.advice!==r.detail?r.advice:undefined)
  const reply=byKey.get('m:'+r.replySeq)
  if(!reply||reply.deleted||reply.edited||reply.run!==p.run||x?.task===null)return blocked('原分工或交付已变化，需重新核对')
  if(p.dispatchState==='failed')return blocked(p.dispatchIssue?.reason||'负责人未完成汇总','请核对原交付和已返回的内容，无需重派。')
  if(p.dispatchState==='cancelled')return stopped()
  if(decision?.answered)return review('已答复，等待负责人核对')
  if(decision)return done()
  const {reason,conflict}=findings(checks,conflicts,p.run)
  if(reason)return blocked(reason,conflict?resolveConflict:'按原编号补齐未通过或缺失的依据，保留已通过项。')
  if(p.dispatchState==='sent'||p.dispatchState==='pending')return review()
  if(p.dispatchState!=='done'||x?.leaderPlan)return blocked('未收到负责人的验收判断','请核对交付和未完成项，确认后再继续。')
  return status('done','成员已交付，负责人已回复')
}

function planned(workflow,members){
  const {focus,draft,tasks}=workflow
  const items=[]
  for(const task of [...tasks.filter(t=>!t.supersededBy),...draft]){
    const proposed=draft.includes(task),phase=task.phase||task.stageId||task.id
    const current=proposed?waiting('计划草案待用户确认'):
      task.status==='done'?(task.reason?blocked(task.reason):task.quality&&task.quality.status!=='passed'?
        blocked(task.quality.issues?.[0]||task.quality.label):done()):
      task.status==='approval'?waiting('等待审批'):
      workflow.held?(/停止/u.test(workflow.held)?stopped():paused()):
      !task.run&&focus&&phase!==focus.phase?pending('等待当前阶段验收并明确推进'):
      !task.run&&task.reason&&task.reason!=='等待调度'?blocked(task.reason):
      task.status==='queued'?pending(task.after?.length?'等待前置步骤':'等待调度'):
      active(task)?status('running','等待成员交付'):blocked(task.reason)
    items.push({id:workflow.id+':'+(proposed?'draft:':'')+task.id,title:short(task.task),owner:members.get(task.member),
      run:task.run,...current})
  }
  if(focus?.ready&&focus.notice!=='已归档')items.push({id:workflow.id+':confirm',title:short(focus.stage)+'验收',
    ...waiting(focus.accepted?'已确认本阶段，等待明确推进':'请核对并确认本阶段交付')})
  if(workflow.progress?.blocked)items.push({id:workflow.id+':change',title:'复核最新变更',owner:'负责人',
    ...review(workflow.progress.message)})
  return checklist(items)
}

const impactState=gate=>gate==='unmet'?status('done',impactReason(gate)):gate==='unknown'?waiting(impactReason(gate)):undefined
// Report missing originals separately from missing *summary text*. Never
// grant a rework option or guess which of several authors owns a gap.
export function documentGap(payload,db,sid){
  const {results,request,followups=[],priorResults=[]}=payload
  if(payload.partial||payload.held||payload.awaitingUser?.length||payload.repair||payload.regression||
    payload.impact||payload.leaderPlan||followups.some(f=>['cancel','hold'].includes(f.kind))||
    results.some(r=>r.status!=='done'||r.reviewOf||r.decision))return
  const deliveries=[...results,...priorResults]
  const files=new Map(deliveries.map(r=>[r,deliveryFiles(db,sid,r.run,r.source,r.attachments)]))
  const attachments=deliveries.flatMap(r=>files.get(r))
  const gap=documentCheck([request,...followups.filter(f=>f.kind==='note').map(f=>f.text)],attachments)
  if(!gap?.missing.length)return
  let owners=results
  if(results.length>1)owners=results.filter(r=>{
    const own=documentCheck(r.task,files.get(r))
    return own?.missing.length&&gap.missing.every(label=>!label.endsWith('份独立文档附件')&&
      (own.missing.includes(label)||r.task.includes(label)))
  })
  const owner=owners.length===1?owners[0]:undefined
  const target=!gap.unverified&&owner?.actions?.includes('rework')&&!owner.checks?.some(c=>!c.passed)&&
    !payload.coordination?.conflicts?.length?owner:undefined
  const next=target?'确认原分工包含所缺文件后，仅退回该成员补交，保留已有成果。':
    '核对实际附件、分工和权限，说明缺口，不重复派发或宣称交付齐全。'
  for(const r of results)if(r===target||!target)r.decisionHint=next
  return {...gap,missing:gap.missing.slice(0,5),...target?{run:target.run}:{},next}
}

// Feed only real, same-anchor obligations back to the reviewer. The
// proposal from group_intent is advisory and never goes to a worker.
export function receiptTasks(payload){
  const {leaderPlan,results,repair,regression,impact,followups}=payload
  const items=results.map(r=>{
    const {reason,conflict}=findings(r.checks,payload.coordination?.conflicts,r.run)
    const retry=r.actions.includes('retry')
    const next=payload.held?'仅汇总已有交付，等待新的明确指令。':
      retry?'仅重试这项分工一次，保留其他交付。':conflict?resolveConflict:
      r.actions.includes('rework')?'只退回失败项或缺失证据，保留已通过项。':
      r.receipt?.toolCount?'原分支已调用工具，先核对结果，不重复执行。':
      '列出缺口和可选处理方式，说明需要用户决定的事项。'
    return {id:r.run,title:leaderPlan&&leaderPlan.stage!=='review'&&results.length===1?leaderPlan.title:short(r.task),owner:r.member,run:r.run,
      ...payload.missingPoints?review('仅核对已有交付，补齐汇总'):
        r.decision?r.decision.action==='ask'?(r.decision.answered?review():waiting(r.decision.reason)):done():
        retry?blocked('临时失败，符合安全重试条件',next):
        reason?blocked(reason,next):r.actions.includes('accept')?review('核对交付和剩余要求'):
        blocked(r.receipt?.advice||'这项分工暂不能继续',next)}
  })
  const next=(source,title,owner,reason)=>items.push({id:source+':'+title,source,title,owner,...pending(reason)})
  if(payload.documentGap){
    const {run,reason,next}=payload.documentGap
    items.push({id:payload.anchor+':files',source:payload.anchor,title:'核对交付文件',
      owner:results.find(r=>r.run===run)?.member||'负责人',...blocked(reason,next)})
  }
  if(impact){
    const title=impactTitle(impact.target,impact.similar)
    items.push({id:impact.source+':'+title,source:impact.source,title,owner:results.length===1?results[0].member:undefined,
      ...impactState(impact.gate)||pending(impact.conditional?'原分工验收后只读核查，有影响再确认处理范围':'原分工通过后只读核查')})
  }
  if(repair)next(repair.source,repair.readOnly?'提供修复建议和验证方法':'修复与自测',results.find(r=>r.run===repair.owner)?.member,'根因验收后继续')
  if(regression||repair?.regression)next(regression?.source||repair.source,'独立回归',regression?.member||repair.tester,'修复验收后继续')
  const points=payload.points||(!payload.partial&&requirementPoints(payload))||[]
  const tracked=new Set(points.map(p=>p.source))
  for(const {source,n,title,required} of points){
    if(required===false)continue
    const missing=payload.missingPoints?.includes(n)
    items.push({id:source+':point:'+n,source,owner:'负责人',title:short(n+'. '+title),
      ...missing?blocked('汇总缺少第 '+n+' 项说明','只按已有交付补全汇总，无法核实时说明缺口。'):
        review('依据实际交付逐项核对')})
  }
  for(const f of followups||[])if((f.question||f.kind==='note')&&!tracked.has(f.source))
    next(f.source,f.question?'回答追加问题':'核对补充要求','负责人','汇总时逐项核对')
  return checklist(items)
}

export function attachLeaderTasks(data,checks=new Map()){
  const byKey=new Map(data.group.map(m=>[m.key,m]))
  const members=new Map(data.members?.map(m=>[m.id,m.name]))
  const work=new Map(data.workControls?.map(c=>[c.anchor,c]))
  const workflows=new Map(data.workflows?.map(w=>[w.anchor,w]))
  const runs=new Map(),extras=new Map(),answers=new Map()
  for(const p of data.projects){
    if(!p.dispatchState||p.parent||!p.anchor||p.receipt?.nextRun||p.receipt?.state==='replaced')continue
    if(!runs.has(p.anchor))runs.set(p.anchor,[])
    runs.get(p.anchor).push(p)
  }
  for(const m of data.group){
    if(m.replyTo&&m.key.startsWith('a:')&&!m.deleted&&m.text?.trim())answers.set(m.replyTo,m)
    const anchor=m.followup?.anchor
    if(!m.mine||m.deleted||m.edited||!anchor||m.followup.state==='choose')continue
    if(!extras.has(anchor))extras.set(anchor,[])
    extras.get(anchor).push(m)
  }
  for(const m of data.group){
    const {key,intent,scheduler,followup}=m
    if(!m.mine||m.deleted||m.edited||!key.startsWith('u:')||followup&&followup.anchor!==key)continue
    if(workflows.has(key)){
      m.leaderTasks=planned(workflows.get(key),members)
      continue
    }
    const jobs=runs.get(key)||[],additions=extras.get(key)||[]
    const reports=new Map()
    for(const p of jobs){
      const reply=byKey.get('m:'+p.receipt?.replySeq),criteria=checks.get(p.run)
      if(criteria?.length&&p.status==='done'&&p.receipt?.accepted&&p.receipt.state==='done'&&
        reply?.run===p.run&&!reply.deleted&&!reply.edited&&p.execution?.task!==null)
        reports.set(p.run,assessReport(criteria,reply.text||''))
    }
    const conflicts=conflictsFor([...reports].map(([run,checks])=>({run,checks})))
    const items=jobs.map(p=>({id:p.run,run:p.run,owner:p.name,source:key,
      title:p.execution?.leaderPlan?.title||short(p.execution?.task)||'核对分工',...runState(p,byKey,reports.get(p.run),conflicts)}))
    if(!items.length&&intent&&!['question','note','hold','cancel'].includes(intent.kind)){
      const next=intent.next?.length?intent.next:[intent.goal]
      const state=intent.state==='answered'?review('已答复，等待负责人核对'):intent.state==='cancelled'?stopped():intent.requiresConfirmation?waiting(intent.reason):
        intent.state==='expired'||scheduler?.state==='blocked'?blocked(intent.reason||scheduler?.reason):pending(scheduler?.reason)
      next.forEach((title,n)=>items.push({id:key+':'+n,title:short(title),source:key,...n&&state.state!=='cancelled'?pending('等待前置步骤'):state}))
    }
    const last=jobs.at(-1),targets=new Set()
    const settled=jobs.length&&jobs.every(p=>p.dispatchState==='done')&&items.every(i=>i.state==='done')
    const points=settled?trackedPoints(m,answers.get(key),byKey):jobs.some(p=>!['cancelled','stopped','failed','denied'].includes(p.status))?requirementPoints({
      anchor:key,request:m.text,followups:additions.filter(a=>a.followup.state==='pending'||activeQuestion(a.followup))
        .map(a=>({source:a.key,text:a.text,kind:activeQuestion(a.followup)?'question':a.followup.kind}))}):[]
    const covered=new Set(points.map(p=>p.source))
    const required=points.filter(p=>p.required!==false||p.found)
    // Bind to the real accepted member reply. A summary cannot invent a
    // delivery, and superseded runs do not participate in the verdict.
    if(jobs.length&&jobs.every(p=>!active(p))){
      const results=jobs.map(p=>{
        const reply=byKey.get('m:'+p.receipt?.replySeq)
        const valid=p.status==='done'&&p.receipt?.accepted&&p.receipt.state==='done'&&
          reply?.run===p.run&&reply.thread===p.thread&&reply.agent===p.member&&!reply.edited&&!reply.deleted&&p.execution?.task!==null
        return {run:p.run,memberId:p.member,task:p.execution?.task,status:valid?'done':p.status==='done'?'unconfirmed':p.status,
          ...valid&&{source:reply.key,result:reply.text,hasFiles:!!reply.media?.length}}
      })
      const evidence=evidenceReview(m.text,results,(data.members||[]).filter(a=>a.id!==data.leader))
      if(points.length||jobs.length>1||evidence.issues.length||evidence.reports.some(r=>r.state==='弃权'||r.source&&settled))
        m.requirementEvidence={...evidence,requirements:pointEvidence(points,results)}
      if(settled)for(const [i,issue] of evidence.issues.entries()){
        const problem=issue.metric+(issue.version?' · '+issue.version:'')
        items.push({id:key+':evidence:'+i,source:key,title:'核对本轮交付',owner:members.get(issue.memberId),
          ...blocked(problem,issue.missingEvidence?'当前缺少可核实的依据。负责人核对原成员交付，仍有缺口则保留未核实状态。':'请查看原交付，只核对未通过或未完成的部分。')})
        last.summaryGap??=problem
      }
    }
    if(settled&&points.length){
      for(const {n,source,title,found,mismatch} of required)items.push({id:key+':point:'+n,source,owner:members.get(data.leader),
        ...mismatch?{summaryReview:true}:{},
        title:short(n+'. '+title),...found?status('done','已定位对应说明'):mismatch?
          mismatch.kind==='disagreement'?blocked('第 '+n+' 项的「'+mismatch.metric+'」存在分歧','请对照原交付并列说明差异，仅更正汇总。'):
          mismatch.kind==='unsupported'?blocked('第 '+n+' 项的「'+mismatch.metric+'」缺少数字依据','核对分组原文，删除未核实的数字或单独说明新依据。'):
          ['outcome','finding'].includes(mismatch.kind)?blocked('第 '+n+' 项未如实保留成员的「'+mismatch.metric+'」结论','请核对原交付，仅更正汇总。'):
          blocked('第 '+n+' 项的'+mismatch.metric+'数字与成员交付不符','请按原始交付核对统计范围和单位，只需修正汇总。'):blocked('未找到第 '+n+' 项的汇总说明','请对照原交付补齐结论或说明缺口，无需重派。')})
      const gaps=required.filter(p=>!p.found)
      const conflict=gaps.find(p=>p.mismatch)
      // A disagreement in the leader's wording still blocks acceptance.
      // It calls for tracking, not a new decision from the user.
      if(conflict&&!last.summaryGap&&gaps.every(p=>p.mismatch))last.summaryReview=true
      if(conflict?.mismatch.kind==='disagreement')last.summaryGap='第 '+conflict.n+' 项的成员交付存在分歧 · '+conflict.mismatch.metric
      else if(conflict?.mismatch.kind==='unsupported')last.summaryGap='第 '+conflict.n+' 项的分组数字缺少依据 · '+conflict.mismatch.metric
      else if(['outcome','finding'].includes(conflict?.mismatch.kind))last.summaryGap='第 '+conflict.n+' 项结论与成员交付不符 · '+conflict.mismatch.metric
      else if(conflict)last.summaryGap='第 '+conflict.n+' 项的'+conflict.mismatch.metric+'数字与成员交付不符，请核对原始依据。'
      else if(gaps.length)last.summaryGap='汇总中未定位到第 '+gaps.map(p=>p.n).join('、')+' 项 · '+short(gaps[0].title)
    }else if(points.length){
      for(const {n,source,title} of required)items.push({id:key+':point:'+n,source,owner:members.get(data.leader),
        title:short(n+'. '+title),...pending('等待负责人结合交付逐项核对')})
    }
    for(const extra of additions){
      const f=extra.followup,source=extra.key
      const hold=f.state==='cancelled'?stopped():f.state==='held'?paused():undefined
      const append=(id,title,current,owner)=>items.push({id:source+':'+id,title,source,owner,...hold||current})
      const expired=extra.intent?.state==='expired'
      const next=expired?blocked(extra.intent.reason):pending(f.conditional?'先核实根因，有影响再确认处理范围':'等待前置交付验收')
      if(f.kind==='repair'||f.kind==='investigate'&&!f.check){
        const title=f.impact?impactTitle(f.impact,f.similar):'修复与自测'
        const target=f.impact&&JSON.stringify([f.impact,f.similar,f.requires])
        if(!f.nextRun&&(!target||!targets.has(target))){
          append('next',title,impactState(f.state)||next,jobs.length===1?jobs[0].name:undefined)
          if(target&&!hold)targets.add(target)
        }
        if(f.regression&&!f.regressionRun)append('test','独立回归',
          f.regressionCancelled?stopped():f.blockedReason?blocked(f.blockedReason):next)
      }
      if((f.question||f.kind==='note')&&!covered.has(source)){
        const answered=last?.dispatchState==='done'&&items.every(i=>i.state==='done')&&!points.length
        append('follow',f.question?'回答追加问题':'核对补充要求',answered?status('done','负责人已收到追加并回复'):
          pending('等待负责人结合交付核对'),members.get(data.leader))
      }
    }
    const ctrl=work.get(key)
    if(ctrl&&ctrl.mode!=='release')for(const item of items){
      if(!['done','cancelled'].includes(item.state)&&!ctrl.released?.includes(item.run))
        Object.assign(item,ctrl.mode==='halt'?stopped():paused(),{next:undefined})
    }
    if(items.length)m.leaderTasks=checklist(items)
  }
}
