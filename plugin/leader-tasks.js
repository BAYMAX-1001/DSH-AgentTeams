import {assessReport} from './group-quality.js'
import {impactTitle,impactReason} from './leader-cycle.js'
import {trackedPoints} from './summary-check.js'

// A task has a single source of truth. Rebuild the short checklist from
// plans, committed addenda, public dispatches and review edges on each read.
// These display values are never read back as a grant or a success verdict.
const short=(text,n=72)=>text?.replace(/\s+/gu,' ').trim().slice(0,n)
const status=(state,reason)=>({state,reason:short(reason,140)})
const priority=['waiting','blocked','paused','review','running','pending','cancelled','done']
function checklist(items){
  if(!items.length)return
  const first=priority.map(state=>items.find(i=>i.state===state)).find(Boolean)
  return {state:first.state,reason:first.reason,items}
}
const pending=reason=>status('pending',reason||'待负责人安排')
const review=reason=>status('review',reason||'等待负责人验收')
const blocked=reason=>status('blocked',reason||'请核对未完成的分工')
const waiting=reason=>status('waiting',reason||'等待用户确认')
const done=()=>status('done','已完成')
const stopped=()=>status('cancelled','已停止后续操作')
const paused=()=>status('paused','后续操作已暂停')
const active=p=>['running','queued','recovering','approval'].includes(p.status)

function runState(p,byKey,criteria){
  const r=p.receipt,x=p.execution,decision=x?.leaderReview
  if(r?.paused||r?.state==='paused')return paused()
  if(['stopped','stopping','rejected'].includes(r?.state)||p.status==='cancelled')return status('cancelled',r?.label||'已停止')
  if(p.status==='approval')return waiting(r?.label||'等待审批')
  if(p.status==='queued')return pending('已排队，等待执行')
  if(active(p))return status('running',r?.label||'等待成员交付')
  if(decision?.action==='ask')return waiting(decision.reason)
  if(p.status!=='done'||!r?.accepted||r.state!=='done')return blocked(r?.advice||r?.detail||r?.label)
  const reply=byKey.get('m:'+r.replySeq)
  if(!reply||reply.deleted||reply.edited||reply.run!==p.run||x?.task===null)return blocked('原分工或交付已变化，需重新核对')
  if(decision)return done()
  if(criteria?.length&&assessReport(criteria,reply.text||'').some(c=>c.passed!==true))return blocked('验收未通过或依据不完整，需核对失败项')
  if(p.dispatchState==='sent'||p.dispatchState==='pending')return review()
  if(p.dispatchState!=='done'||x?.leaderPlan)return blocked('未收到负责人的验收判断')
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
  return checklist(items)
}

const impactState=gate=>gate==='unmet'?status('done',impactReason(gate)):gate==='unknown'?waiting(impactReason(gate)):undefined
// Feed only real, same-anchor obligations back to the reviewer. The
// proposal from group_intent is advisory and never goes to a worker.
export function receiptTasks(payload){
  const {leaderPlan,results,repair,regression,impact,followups}=payload
  const items=results.map(r=>{
    const reason=r.actions.includes('retry')?'符合安全重试条件，核对后重试一次':
      r.actions.includes('accept')?'核对交付和剩余要求':r.actions.includes('rework')?'退回原成员补齐失败或缺失的证据':'说明阻塞和待确认事项'
    return {id:r.run,title:leaderPlan&&leaderPlan.stage!=='review'&&results.length===1?leaderPlan.title:short(r.task),owner:r.member,run:r.run,
      ...r.decision?r.decision.action==='ask'?waiting(r.decision.reason):done():
        r.actions.includes('accept')?review(reason):blocked(reason)}
  })
  const next=(source,title,owner,reason)=>items.push({id:source+':'+title,source,title,owner,...pending(reason)})
  if(impact){
    const title=impactTitle(impact.target,impact.similar)
    items.push({id:impact.source+':'+title,source:impact.source,title,owner:results.length===1?results[0].member:undefined,
      ...impactState(impact.gate)||pending(impact.conditional?'原分工验收后只读核查，有影响再确认处理范围':'原分工通过后只读核查')})
  }
  if(repair)next(repair.source,repair.readOnly?'提供修复建议和验证方法':'修复与自测',results.find(r=>r.run===repair.owner)?.member,'根因验收后继续')
  if(regression||repair?.regression)next(regression?.source||repair.source,'独立回归',regression?.member||repair.tester,'修复验收后继续')
  for(const f of followups||[])if(f.question||f.kind==='note')next(f.source,f.question?'回答追加问题':'核对补充要求','负责人','汇总时逐项核对')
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
    const items=jobs.map(p=>({id:p.run,run:p.run,owner:p.name,source:key,
      title:p.execution?.leaderPlan?.title||short(p.execution?.task)||'核对分工',...runState(p,byKey,checks.get(p.run))}))
    if(!items.length&&intent&&!['question','note','hold','cancel'].includes(intent.kind)){
      const next=intent.next?.length?intent.next:[intent.goal]
      const state=intent.state==='cancelled'?stopped():intent.requiresConfirmation?waiting(intent.reason):
        intent.state==='expired'||scheduler?.state==='blocked'?blocked(intent.reason||scheduler?.reason):pending(scheduler?.reason)
      next.forEach((title,n)=>items.push({id:key+':'+n,title:short(title),source:key,...n&&state.state!=='cancelled'?pending('等待前置步骤'):state}))
    }
    const last=jobs.at(-1),targets=new Set()
    const points=trackedPoints(m,answers.get(key),byKey)
    const covered=new Set(points.map(p=>p.source))
    const settled=jobs.length&&jobs.every(p=>p.dispatchState==='done')&&items.every(i=>i.state==='done')
    if(settled&&points.length){
      for(const {n,source,title,found} of points)items.push({id:key+':point:'+n,source,owner:members.get(data.leader),
        title:short(n+'. '+title),...found?status('done','已定位对应说明'):blocked('未找到第 '+n+' 项的汇总说明，请核对原交付')})
      const gaps=points.filter(p=>!p.found)
      if(gaps.length)last.summaryGap='汇总中未定位到第 '+gaps.map(p=>p.n).join('、')+' 项 · '+short(gaps[0].title)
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
      if((f.question||f.kind==='note')&&!(settled&&covered.has(source))){
        const answered=last?.dispatchState==='done'&&items.every(i=>i.state==='done')&&!points.length
        append('follow',f.question?'回答追加问题':'核对补充要求',answered?status('done','负责人已收到追加并回复'):
          pending('等待负责人结合交付核对'),members.get(data.leader))
      }
    }
    const ctrl=work.get(key)
    if(ctrl&&ctrl.mode!=='release')for(const item of items){
      if(!['done','cancelled'].includes(item.state)&&!ctrl.released?.includes(item.run))
        Object.assign(item,ctrl.mode==='halt'?stopped():paused())
    }
    if(items.length)m.leaderTasks=checklist(items)
  }
}
