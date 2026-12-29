// Derive the inbox from the current room only. A prompt owns one card even
// when its branches need different actions or a follow-up starts another run.
const inboxCache80=new WeakMap()
function inboxRun81(p,currentRun){
  const e=p.execution,r=p.receipt,review=e?.leaderReview,quality=p.quality||e?.quality
  const alert=['warning','danger'].includes(e?.monitor?.level)&&
    (p.status!=='approval'||e.monitor.level==='danger')
  const entry=(label,reason,action='查看分工',attention=true)=>({p,label,reason,action,attention,alert})
  if(p.status==='approval')return entry('等待你的审批',p.waiting?.title||e?.approval||r?.label,'处理审批')
  if(review?.action==='ask'&&!review.answered)return entry('等待你补充',review.reason||'负责人有待确认的问题','查看追问')
  if(p.summaryGap&&!p.summaryReview)return entry('汇总待核对',p.summaryGap,'查看交付')
  if(p.dispatchState==='failed')return entry('负责人汇总失败','请核对成员交付和负责人回复。','查看交付')
  if(quality&&['failed','stale','pending'].includes(quality.status))return entry(
    quality.status==='failed'?'验收未通过':'等待你核验',quality.issues?.[0]||quality.issue||quality.label,'查看验收')
  if(r?.paused||r?.state==='paused')return entry('后续已暂停',e?.reason||r?.detail,'查看暂停原因')
  if(p.status==='blocked'&&p.workStatus?.run===p.run&&p.workStatus.leaderAction==='retry'&&
    ['pending','sent'].includes(p.dispatchState))
    return {...entry('等待负责人处理',p.workStatus.next.action,'查看分工',false),alert:false}
  if(alert)return entry(e.label||r?.label||'执行需核对',null,'查看分工')
  if(['blocked','interrupted','failed','rejected'].includes(p.status)||r?.state==='unconfirmed')
    return entry(r?.label||({blocked:'执行受阻',interrupted:'执行中断',failed:'执行失败',rejected:'审批已拒绝'})[p.status]||'交付待核对',
      e?.reason||r?.detail||r?.advice,'核对分工')
  if(p.status==='queued'||currentRun(p.status))
    return entry(e?.label||r?.label,null,'查看进度',false)
  if(['pending','sent'].includes(p.dispatchState))return entry('等待负责人汇总',null,'查看交付',false)
  if(p.summaryReview&&p.summaryGap)return entry(p.summaryAdopted?'已采用本次汇总 · 未验收':'结论待核对',p.summaryGap,'查看交付',false)
}
function inboxPlan81(plan){
  // The server has already checked the current runs, phase receipts and
  // plan version. Keep the legacy path below for older room snapshots.
  if(plan.snapshot){
    const {state,reason,done,total,todos}=plan.snapshot
    if(state==='done'||state==='stopped')return
    // One ambiguous message can be linked to several plans. Its separate
    // choice prompt belongs to the message, not to every candidate plan.
    const todo=todos.find(t=>!t.choice)
    return {plan,reason:todo?.reason,waiting:reason,done,count:total,todo}
  }
  const tasks=(plan.tasks||[]).filter(t=>!t.supersededBy)
  // Ordinary dependency and capacity waits have no user action. Keep
  // them visible without claiming the plan needs confirmation.
  const waiting=plan.progress?.blocked&&plan.progress.message||tasks.find(t=>!t.run&&t.reason)?.reason
  const issue=tasks.find(t=>t.reason&&(t.status==='done'||!t.run&&!t.reason.startsWith('等待')))
  const focus=plan.focus
  const reason=plan.held||plan.basis?.error||(plan.draft?.length?'等待你确认计划':
    focus?.following&&plan.turns?.some(t=>t.decision&&t.phase===focus.phase)?'等待你确认本步变更':
    focus?.ready&&focus.notice!=='已归档'?(!focus.accepted?'等待你验收当前步骤':plan.state==='done'&&!focus.returning&&!focus.next?.length?'等待你归档计划':'等待你推进下一步'):
    plan.progress?.blocked&&!tasks.some(t=>['failed','rejected','interrupted'].includes(t.status))?undefined:issue?.reason)
  if(!reason&&plan.state!=='active')return
  return {plan,reason,waiting,done:tasks.filter(t=>t.status==='done'&&!t.reason&&(!t.quality||t.quality.status==='passed')&&
    !(plan.progress?.blocked&&plan.progress.issues.some(x=>x.run===t.run))).length,
    count:tasks.length}
}
function leaderInbox80(data,index,currentRun){
  const cached=inboxCache80.get(data)
  if(cached&&cached.index===index&&cached.currentRun===currentRun)return cached.result
  const cards=new Map(),follow=[],ready=[],issues=[]
  const hidden=new Set((data.workControls||[]).filter(w=>w.mode==='halt').map(w=>w.anchor))
  const planRuns=new Map(),visibleRuns=new Set(),inactivePlans=new Set(),snapshots=new Map()
  for(const w of data.workflows||[]){
    if(!w.id||!w.anchor)continue
    if(w.archived||w.focus?.notice==='已归档'&&!w.draft?.length||w.held==='本次工作已停止'||
      ['done','stopped'].includes(w.snapshot?.state))inactivePlans.add(w.id)
    if(w.snapshot)snapshots.set(w.id,w.snapshot)
    planRuns.set(w.id,new Set((w.tasks||[]).filter(t=>!t.supersededBy&&t.run).map(t=>t.run)))
  }
  const get=anchor=>{
    if(!anchor||hidden.has(anchor))return
    if(cards.has(anchor))return cards.get(anchor)
    const round=index.rounds.get(anchor),prompt=round?.prompt
    // Direct mentions use r:<run> for grouping, but navigation needs m:<seq>.
    if(prompt&&(prompt.deleted||prompt.delivery80?.closed||index.messages.get(prompt.key)!==prompt))return
    const card={anchor,round,rows:[],plans:[],follow:[],done:0,count:0,attention:false}
    cards.set(anchor,card)
    return card
  }
  for(const w of data.workflows||[]){
    if(!w.id||inactivePlans.has(w.id))continue
    const info=inboxPlan81(w),card=info&&get(w.anchor)
    if(!card)continue
    card.plans.push(info)
    if(info.reason)card.attention=true
  }
  for(const p of data.projects){
    const r=p.receipt,e=p.execution
    if(!p.run||index.runs.get(p.run)!==p||e?.run&&e.run!==p.run||r?.nextRun||e?.leaderReview?.nextRun||e?.task===null||
      ['replaced','stopped'].includes(r?.state)||['stopped','cancelled','history'].includes(p.status)||
      inactivePlans.has(p.workflow)||planRuns.has(p.workflow)&&!planRuns.get(p.workflow).has(p.run))continue
    const card=get(p.anchor||'r:'+p.run)
    if(!card||card.anchor.startsWith('r:')&&card.round&&card.round.prompt.run===p.run&&
      card.round.prompt.thread!==p.thread)continue
    visibleRuns.add(p.run)
    if(['pending','sent'].includes(p.dispatchState))card.awaiting=true
    card.count++
    if(p.status==='done'&&r?.state!=='unconfirmed'&&(!p.quality||p.quality.status==='passed'))card.done++
    const row=inboxRun81(p,currentRun)
    if(!row)continue
    // A paused branch remains visible. Its old failure or approval is not
    // a second decision while a plan-level hold blocks those actions.
    const snapshot=snapshots.get(p.workflow)
    if(snapshot&&(snapshot.state==='paused'||r?.paused||r?.state==='paused')){
      row.attention=false
      row.alert=false
    }
    if(row.alert||p.status==='approval')issues.push(p)
    if(row.attention)card.attention=true
    card.rows.push(row)
  }
  for(const item of data.group){
    if(item.deleted||index.messages.get(item.key)!==item)continue
    // A completed dispatch can still have concrete missing evidence. Show
    // that obligation without offering to accept an incomplete delivery.
    if(!item.delivery80&&item.leaderTasks?.items){
      const card=cards.get(item.key)
      if(card?.round?.prompt===item&&!card.plans.length)for(const task of item.leaderTasks.items){
        if(!task.run||!visibleRuns.has(task.run)||!['blocked','waiting','paused'].includes(task.state))continue
        const p=index.runs.get(task.run)
        if(p?.anchor!==item.key||p.dispatchState!=='done'||p.status!=='done'||card.rows.some(row=>row.p===p))continue
        card.attention=true
        card.rows.push({p,label:'交付待核对',reason:task.reason,action:'查看分工',attention:true})
      }
    }
    if(item.delivery80&&!item.delivery80.closed){
      const card=get(item.key)
      if(card?.round?.prompt===item){
        ready.push(card.round)
        card.ready=card.attention=true
      }
    }
    const f=item.followup
    if(!f)continue
    const run=index.runs.get(f.regressionRun||f.nextRun)
    const decision=f.state==='choose'||f.restorable||f.blockedReason
    if(!decision&&!f.canCancelRegression&&!((f.kind==='repair'||f.impact)&&(f.state==='pending'||currentRun(run?.status))))continue
    const card=get(f.anchor||item.key)
    if(!card)continue
    // A stale receipt must not bring back a superseded or unrelated branch.
    if([f.nextRun,f.regressionRun].some(id=>{
      const p=index.runs.get(id)
      return id&&p&&(p.anchor||'r:'+p.run)!==card.anchor
    }))continue
    if(run&&!visibleRuns.has(run.run)&&!decision&&!f.canCancelRegression)continue
    if(decision||f.state==='pending'&&!card.awaiting)card.attention=true
    follow.push(item)
    card.follow.push(item)
  }
  // The same source may be offered to several plans. Keep one actionable
  // prompt on its source instead of raising an alert for each candidate.
  for(const q of data.requirementChoices||[]){
    const card=get(q.source)
    if(!card||!q.targets?.length)continue
    ;(card.choices??=[]).push(q)
    card.attention=true
  }
  const pending=[],tracking=[],archived=[]
  for(const card of cards.values()){
    if(!card.attention&&!card.rows.length&&!card.follow.length&&!card.plans.length)continue
    if(data.inboxArchive?.[card.anchor]?.archived)archived.push(card)
    else if(card.attention)pending.push(card)
    else tracking.push(card)
  }
  // Preserve the v80 event counts for consumers. The panel counts questions.
  const visible=a=>!data.inboxArchive?.[a]?.archived
  const result={follow:follow.filter(m=>visible(m.followup.anchor||m.key)),ready:ready.filter(r=>visible(r.anchor)),
    issues:issues.filter(p=>visible(p.anchor||'r:'+p.run)),pending,tracking,archived}
  result.total=result.follow.length+result.ready.length+result.issues.length
  inboxCache80.set(data,{index,currentRun,result})
  return result
}

export { leaderInbox80 }
