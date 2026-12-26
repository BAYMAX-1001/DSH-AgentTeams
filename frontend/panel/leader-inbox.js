function InboxQuestion81({sid,data,index,card,canAppend}){
  const {anchor,round,rows,plans,follow,ready}=card
  const prompt=round?.prompt
  const title=roundExcerpt37(prompt?.text||plans[0]?.plan.goal||rows[0]?.p.execution?.task||'团队分工')
  const jump=item=>scope43(sid,data)?locate43(sid,data,item.key):openPanel(sid,{message:item.key,run:item.run})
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
    box('at80-row',h('strong',null,title),
      prompt&&btn(prompt.followup?'定位追加要求':'定位原问题',()=>jump(prompt),'at9-link')),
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
function LeaderInbox80({sid,data,daily=false}){
  // Preserve the same editor subtree across view switches once a card
  // is being used. Until then, follow the active view's default.
  const [manual,toggle]=useState(null)
  const open=manual??daily
  const index=teamRounds37(data)
  const {pending,tracking}=leaderInbox80(data,index,currentRun)
  const count=pending.length+tracking.length
  const topics=open&&count>0&&new Set(topics79(sid,data).map(t=>t.key))
  const section=(title,cards)=>cards.length>0&&h('div',{className:'at81-section','data-at81-list':cards===pending?'pending':'tracking',
    onChange:()=>toggle(true),onClick:()=>toggle(true)},
    box('at80-row at81-heading',h('strong',null,title),span('at9-count',cards.length)),
    ...cards.map(card=>h(InboxQuestion81,{key:card.anchor,sid,data,index,card,canAppend:topics.has(card.anchor)})))
  return h('div',{className:'at18-board at80-inbox',hidden:daily&&!count},
    toolHeading('clock','负责人待办',open,()=>toggle(!open),'',
      span('at9-count'+(pending.length?' at81-pending':''),pending.length?'待处理 '+pending.length:count?'跟踪 '+count:'0')),
    open&&!count&&box('at9-subtle','当前会话暂无待办。'),
    open&&section('待你处理',pending),
    open&&section('任务跟踪',tracking))
}
