// Owner-only projection of one public assignment and its own receipts.
// It is built on refresh so a withdrawn goal or report cannot survive in a
// cached summary. No model text, tool argument or result is used as a grant.
function evidence(p,messages){
  const r=p.receipt,x=p.execution,a=x.monitor?.activity
  const reply=messages.get('m:'+r.replySeq)
  if(r.accepted&&r.state==='done'&&p.status==='done'&&reply?.kind==='reply'&&
    reply.thread===p.thread&&reply.run===p.run&&reply.agent===p.member&&!reply.deleted&&!reply.edited){
    const accepted=x.leaderReview?.action==='accept'
    return {kind:accepted?'accepted':'delivery',source:reply.key,...!accepted&&{at:reply.time},
      label:accepted?'负责人已验收本次交付':'已收到成员交付'}
  }
  if(a?.lastOperation&&a.lastEffectiveAt)return {kind:'operation',at:a.lastEffectiveAt,
    label:a.lastOperation+'有成功回执'+(a.lastOperation==='验证命令'?'，测试结论待核对':'')}
  if(r.accepted&&r.acceptedAt)return {kind:'receipt',at:r.acceptedAt,label:'成员已接单'}
}

function interruption(p){
  const r=p.receipt,review=r.recovery,c=p.execution.monitor?.checkpoint
  const allowed=!!review?.allowed&&r.actions.includes('remaining')
  const completed=[]
  if(review?.confirmed)completed.push('已核对 '+review.confirmed+' 次操作回执')
  if(c?.writes?.verified&&c.writes.checked)completed.push('核验时 '+c.writes.checked+' 个文件与写入记录一致')
  const check=allowed?'核对未完成范围及原文件当前版本':
    review?.reason||c?.next||'先核对原会话、工具回执与文件，避免重复执行。'
  const outcome=r.operationOutcome
  return {allowed,...outcome&&{outcome},completed:completed.join('，')||'暂无可确认的操作结果',check,
    remaining:allowed?'你确认范围后，仅交接剩余工作':'暂不续跑，先核对原记录'}
}

export function workSummary(p,messages,projects,unchanged=true){
  const x=p.execution,r=p.receipt
  if(!x?.task||x.run!==p.run||!r||r.state==='replaced')return
  const result=evidence(p,messages)
  const summary={run:p.run,goal:x.task.split('\n')[0],...result&&{evidence:result}}
  const next=(owner,action,blocker)=>{
    summary.next={owner,action}
    if(blocker)summary.blocker=blocker
    return summary
  }
  const owner=p.name||'执行成员'
  if(r.state==='stopping'||r.state==='stopped'||r.state==='rejected')return next('你','核对已发生的操作',r.label)
  if(p.status==='approval')return next('你',p.waiting?.slot==='final'?'确认交付':'处理审批',r.label)
  if(r.paused)return next('你','决定是否继续',r.label)
  if(x.leaderReview?.action==='ask'&&!x.leaderReview.answered)return next('你','回复负责人',x.leaderReview.reason)
  if(x.leaderReview?.nextRun){
    const target=projects.get(x.leaderReview.nextRun)
    if(target?.anchor===p.anchor&&target?.name&&['running','queued','recovering'].includes(target.status))
      return next(target.name,'完成后续分工')
  }
  if(x.leaderCanRetry&&p.status==='blocked'&&['pending','sent'].includes(p.dispatchState)){
    summary.leaderAction='retry'
    return next('负责人','核对失败原因并决定是否重试',r.label)
  }
  if(['blocked','interrupted','failed'].includes(p.status)){
    summary.recovery=interruption(p)
    const fileCheck=r.code==='writer_required'||r.code==='merge_business'
    return next('你',summary.recovery.allowed?'核对剩余范围':'核对原分工',
      fileCheck?r.label:x.monitor?.checkpoint?.reason||r.label)
  }
  if(p.status==='recovering')return next('系统','核对原会话回执')
  if(p.status==='done'){
    if(!['accepted','delivery'].includes(result?.kind))return next('负责人','核对原分工与交付','未确认有效交付')
    if(p.dispatchState==='failed')return next('你','核对汇总状态','负责人未完成汇总')
    if(['pending','sent'].includes(p.dispatchState))return next('负责人',result.kind==='accepted'?'汇总已验收结果':'核对成员交付')
    return summary
  }
  const upstream=(p.status==='queued'?x.upstream:x.waitingFor).map(id=>projects.get(id))
    .filter(v=>v&&v.status!=='done'&&v.name)
  if(upstream.length){
    const names=[...new Set(upstream.map(v=>v.name))].join('、')
    return next(names,'提交上游结果','等待关联分工')
  }
  const report=p.progress?.at(-1)
  // Only the latest public snapshot for this assignment can describe work
  // accomplished. A successful tool call is evidence of the call alone.
  const steps=report?.steps||[]
  // An unstructured update does not erase the preceding achievement. A
  // newer list, including a correction with no done steps, supersedes it.
  if(unchanged&&!steps.length&&p.status==='running'&&r.accepted&&!r.nextRun&&!x.leaderReview?.nextRun&&
    (!x.member||x.member===p.member)&&!['paused','stopped','stopping'].includes(r.state)){
    const prior=p.progress?.findLast(entry=>entry.steps?.length)
    const last=prior?.steps.findLast(s=>s.state==='done')
    if(last&&prior.time>0&&prior.time<=report.time&&(!r.acceptedAt||prior.time>=r.acceptedAt)&&
      (!x.monitor?.startedAt||prior.time>=x.monitor.startedAt)&&!prior.edited&&!prior.deleted&&
      (!prior.run||prior.run===p.run)&&(!prior.agent||prior.agent===p.member))
      summary.previousAchievement={at:prior.time,title:last.title}
  }
  if(steps.length&&p.status==='running'&&r.accepted){
    const completed=steps.filter(s=>s.state==='done')
    const active=steps.filter(s=>s.state==='active')
    summary.milestone={at:report.time,completed:completed.length,total:steps.length,
      last:completed.at(-1)?.title,active:active[0]?.title,activeCount:active.length,
      upcoming:steps.find(s=>s.state==='next')?.title}
  }
  if(report?.blocker)return next('负责人','核对成员需要的条件','成员汇报 · '+report.blocker)
  const a=x.monitor?.activity
  if(a?.failureStreak>=2)return next('负责人','核对未成功的操作',a.notice)
  if(p.status==='queued'||!r.accepted)return next(owner,'等待接单')
  const step=summary.milestone
  if(step?.active&&step.upcoming)return next(owner,step.upcoming)
  if(step&&step.completed===step.total)return next(owner,'提交交付与核对依据')
  if(step?.active||step?.upcoming)return summary
  return next(owner,'继续本次分工并提交结果')
}
