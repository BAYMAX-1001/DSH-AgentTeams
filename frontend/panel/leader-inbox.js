function InboxQuestion81({sid,data,index,card,canAppend}){
  const {anchor,round,rows,plans,follow,ready}=card
  const prompt=round?.prompt
  const [saving,save]=useState(false),[error,warn]=useState('')
  const version=data.inboxArchive?.[anchor]
  const archive=async()=>{
    if(saving||!version)return
    save(true);warn('')
    try{
      await api('archiveInbox',{session:sid,team:data.team,bindingId:data.bindingId,anchor,
        op:version.archived?'restore':'archive',version:version.version,revision:version.revision})
      await refresh(sid,true)
    }catch(e){warn(e.message||'待办操作失败，请刷新后重试。')}
    finally{save(false)}
  }
  const title=roundExcerpt37(prompt?.text||plans[0]?.plan.goal||rows[0]?.p.execution?.task||'团队分工')
  const jump=item=>scope43(sid,data)?locate43(sid,data,item.key):openPanel(sid,{message:item.key,run:item.run})
  const control=version&&h('button',{type:'button',className:'at9-link at97-archive',disabled:saving,onClick:archive,
    title:version.archived?'恢复到当前待办':'只收起本条待办，保留原会话，不会验收或停止任务'},version.archived?'恢复':'归档')
  const heading=box('at97-inbox-head',h('strong',{title},title),
    (prompt||control)&&box('at97-inbox-actions',
      prompt&&btn(prompt.followup?'定位追加要求':'定位原问题',()=>jump(prompt),'at9-link'),control))
  if(version?.archived)return h('div',{className:'at80-item at97-archived','data-at81-anchor':anchor},
    heading,
    error&&h('div',{className:'at9-error',role:'alert'},error))
  // Followup62 already links to its repair and regression runs, including
  // their own approval cards. Keep exactly one launch point per run.
  const linked=new Set(follow.flatMap(m=>[m.followup.nextRun,m.followup.regressionRun]))
  const answer=ready&&index.messages.get(round.summary)
  const renderRun=({p,label,reason,action,attention,alert})=>{
    const e=p.execution,name=p.name||'成员'
    const status=label||statusName(p.status)
    const duration=elapsed(e?.elapsedMs??p.receipt?.elapsedMs)
    const progress=!attention&&p.status!=='done'&&(e?.progress||p.progress?.at(-1)?.text)
    const detail=reason||(!attention&&p.status!=='done'&&(e?.reason||p.receipt?.detail))
    return h('div',{key:p.run,className:'at81-run','data-attention':attention,'data-at81-run':p.run},
      box('at80-row',h('strong',null,name+' · '+status),
        duration&&span('at9-subtle',duration),
        !linked.has(p.run)&&btn(action,()=>openRun(sid,p),'at9-link')),
      e?.task&&e.task!==prompt?.text&&box('at81-task',roundExcerpt37(e.task)),
      detail&&detail!==status&&box('at81-reason',detail),
      progress&&progress!==detail&&box('at9-subtle','最近进展 · '+roundExcerpt37(progress)),
      alert&&h(RunAlert80,{sid,data,p}))
  }
  return h('section',{className:'at80-item at81-question','data-at81-anchor':anchor,'aria-label':title},
    heading,
    error&&h('div',{className:'at9-error',role:'alert'},error),
    !plans.length&&card.count>0&&box('at80-row at9-subtle',
      span('','已完成 '+card.done+' / '+card.count+' 项分工'),
      answer&&!answer.deleted&&btn('查看汇总',()=>jump(answer),'at9-link'),
      canAppend&&prompt&&h(Append62,{sid,data,item:prompt})),
    ...plans.map(({plan,reason,waiting,done,count})=>h('div',{key:plan.id,className:'at81-plan'},
      box('at80-row',h('strong',null,reason||waiting||'分步计划进行中'),
        btn(plan.draft?.length?'查看并确认计划':'查看计划',()=>openPanel(sid,{workflow:plan.id}),'at9-link')),
      count>0&&box('at9-subtle','计划已完成 '+done+' / '+count+' 项分工'))),
    ...rows.map(renderRun),
    ...follow.map(item=>h(Followup62,{key:item.key,sid,data,index,item})),
    ready&&h(DeliveryClose80,{sid,data,round}))
}
function LeaderInbox80({sid,data}){
  const [open,toggle]=useState(true)
  const index=teamRounds37(data)
  const {pending,tracking,archived}=leaderInbox80(data,index,currentRun)
  const count=pending.length+tracking.length
  const topics=open&&new Set(topics79(sid,data).map(t=>t.key))
  const [folds,setFolds]=useState({pending:true,tracking:true,archived:false})
  const section=(id,title,cards)=>cards.length>0&&h('details',{key:id,className:'at81-section at97-inbox-group'+(id==='archived'?' at97-archive-list':''),
    'data-at81-list':id,open:folds[id],
    onToggle:e=>{
      if(e.target!==e.currentTarget)return
      const next=e.currentTarget.open
      setFolds(old=>old[id]===next?old:{...old,[id]:next})
    }},
    h('summary',null,title,span('at9-count',cards.length)),
    id==='archived'&&box('at9-subtle at97-archive-hint','归档仅收起待办。新交付、审批或告警会重新提醒。'),
    ...cards.map(card=>h(InboxQuestion81,{key:card.anchor,sid,data,index,card,canAppend:id!=='archived'&&topics.has(card.anchor)})))
  return h('div',{className:'at18-board at80-inbox',hidden:!count&&!archived.length},
    toolHeading('clock','负责人待办',open,()=>toggle(!open),'',
      span('at9-count'+(pending.length?' at81-pending':''),pending.length?'待处理 '+pending.length:count?'跟踪 '+count:archived.length?'无待办':'0')),
    open&&section('pending','待我处理',pending),
    open&&section('tracking','任务跟踪',tracking),
    open&&section('archived','已归档',archived))
}
