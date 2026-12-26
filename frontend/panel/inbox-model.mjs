// Follow-ups, deliveries and execution issues are derived from a single
// immutable room. Never store interaction state in this selector.
const inboxCache80=new WeakMap()
function leaderInbox80(data,index,currentRun){
  const cached=inboxCache80.get(data)
  if(cached&&cached.index===index&&cached.currentRun===currentRun)return cached.result
  const follow=data.group.filter(item=>{
    const f=item.followup
    if(item.deleted||!f||index.messages.get(f.anchor)?.delivery80?.closed)return false
    if(f.state==='choose'||f.restorable||f.blockedReason||f.canCancelRegression)return true
    return f.kind==='repair'&&(f.state==='pending'||currentRun(index.runs.get(f.regressionRun||f.nextRun)?.status))
  })
  const ready=[...index.rounds.values()].filter(r=>r.prompt?.delivery80&&!r.prompt.delivery80.closed)
  const issues=data.projects.filter(p=>!p.receipt?.nextRun&&!p.execution?.leaderReview?.nextRun&&
    !['replaced','stopped'].includes(p.receipt?.state)&&!index.messages.get(p.anchor)?.delivery80?.closed&&
    (p.status==='approval'||p.execution?.task!==null&&['warning','danger'].includes(p.execution?.monitor?.level)))
  const total=follow.length+ready.length+issues.length
  const result={follow,ready,issues,total}
  inboxCache80.set(data,{index,currentRun,result})
  return result
}

export { leaderInbox80 }
