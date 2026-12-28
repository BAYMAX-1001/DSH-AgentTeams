// The sidebar only selects the matching main-chat request. A direct run
// approval is scoped to a particular attempt and approval slot.
function openPlanRequest144(sid,data,plan){
  const items=dispatchRequests(data),todo=plan.snapshot?.todos?.[0]
  const request=items.find(i=>i.work?.anchor===plan.anchor)||
    items.find(i=>todo?.choice&&i.choice?.source===todo.source||
      todo?.run&&i.project?.run===todo.run&&(!todo.slot||i.project.waiting?.slot===todo.slot))||
    items.find(i=>i.plan?.id===plan.id)
  if(todo?.source&&!todo.choice)locate43(sid,data,todo.source,true)
  requestAction143(sid,data,request?{id:request.id}:{workflow:plan.id})
}

function InboxQuestion81({sid,data,index,card}){
  const {anchor,round,rows,plans,follow,ready}=card
  const prompt=round?.prompt
  const brief=text=>{
    const chars=Array.from(roundExcerpt37(text))
    return chars.length>32?chars.slice(0,32).join('')+'…':chars.join('')
  }
  const [saving,save]=useState(false),[error,warn]=useState('')
  const version=data.inboxArchive?.[anchor]
  const archive=async()=>{
    if(saving||!version)return
    save(true);warn('')
    try{
      await api('archiveInbox',{session:sid,team:data.team,bindingId:data.bindingId,anchor,
        op:version.archived?'restore':'archive',version:version.version,revision:version.revision})
      await refresh(sid,true)
    }catch(e){warn(brief(e.message||'待办操作失败，请刷新后重试。'))}
    finally{save(false)}
  }
  const title=brief(prompt?.text||plans[0]?.plan.goal||rows[0]?.p.execution?.task||'团队分工')
  const jump=item=>scope43(sid,data)?locate43(sid,data,item.key,true):openPanel(sid,{message:item.key,run:item.run})
  const control=version&&h('button',{type:'button',className:'at9-link at97-archive',disabled:saving,onClick:archive,
    title:version.archived?'恢复到当前待办':'只收起本条待办，保留原会话，不会验收或停止任务'},version.archived?'恢复':'归档')
  const heading=box('at97-inbox-head',h('strong',{title},title),
    (prompt||control)&&box('at97-inbox-actions',
      prompt&&btn(prompt.followup?'定位追加要求':'定位原问题',()=>jump(prompt),'at9-link'),control))
  if(version?.archived)return h('div',{className:'at80-item at97-archived','data-at81-anchor':anchor},
    heading,
    error&&h('div',{className:'at9-error',role:'alert'},error))
  // Resolve the same versioned choice as the composer, only when clicked.
  // A hold on the original question takes precedence over its branches.
  const handle=(matches,fallback)=>{
    const item=dispatchRequests(data).find(i=>i.work?.anchor===anchor||matches(i))
    if(item||fallback)return requestAction143(sid,data,item?{id:item.id}:fallback)
    if(prompt)jump(prompt)
  }
  const answer=ready&&index.messages.get(round.summary)
  const renderRun=({p,label,attention})=>{
    const duration=elapsed(p.execution?.elapsedMs??p.receipt?.elapsedMs)
    const view=()=>attention?handle(i=>i.project?.run===p.run||i.summaryKey===p.run||
      p.execution?.leaderReview?.action==='ask'&&i.clarify?.key===anchor,
      p.workflow&&p.quality?{workflow:p.workflow}:{run:p.run}):openRun(sid,p)
    return h('div',{key:p.run,className:'at80-row at81-run','data-attention':attention,'data-at81-run':p.run},
      h('strong',null,brief(p.name||'成员')+' · '+brief(label||statusName(p.status))),
      duration&&span('at9-subtle',duration),
      btn(attention?'在主会话处理':'查看进度',view,'at9-link'))
  }
  const renderFollow=item=>{
    const f=item.followup
    const status=f.state==='choose'?'追加要求待关联':f.blockedReason?'追加受阻':f.restorable?'可恢复接续':null
    if(!status&&rows.some(({p})=>p.run===f.nextRun||p.run===f.regressionRun))return null
    return h('div',{key:item.key,className:'at80-row at81-follow','data-attention':!!status},
      h('strong',null,status||'已登记追加要求'),
      status?btn('在主会话处理',()=>handle(i=>i.follow?.key===item.key),'at9-link'):
        btn('定位追加要求',()=>jump(item),'at9-link'))
  }
  const projected=new Set(plans.filter(row=>row.plan.snapshot).map(row=>row.plan.id))
  return h('section',{className:'at80-item at81-question','data-at81-anchor':anchor,'aria-label':title},
    heading,
    error&&h('div',{className:'at9-error',role:'alert'},error),
    !plans.length&&card.count>0&&box('at80-row at9-subtle',
      span('','已完成 '+card.done+' / '+card.count+' 项分工'),
      answer&&!answer.deleted&&btn('查看汇总',()=>jump(answer),'at9-link')),
    ...plans.map(({plan,reason,waiting,done,count})=>{
      const s=plan.snapshot
      const tracking=s?.pending&&s.running?'待处理 '+s.pending+' 项，另有 '+s.running+' 项执行中':reason||waiting
      return h('div',{key:plan.id,className:'at80-row at81-plan','data-attention':!!reason},
        h('strong',null,brief(tracking||'分步计划进行中')),
        count>0&&span('at9-subtle',done+' / '+count),
        btn(reason?'在主会话处理':'查看计划',()=>reason?openPlanRequest144(sid,data,plan):
          openPanel(sid,{workflow:plan.id}),'at9-link'))
    }),
    ...rows.filter(row=>!projected.has(row.p.workflow)||row.alert).map(renderRun),
    ...(card.choices||[]).map(q=>h('div',{key:q.source,className:'at80-row at81-choice','data-attention':true},
      h('strong',null,'确认变更归属'),btn('在主会话处理',()=>handle(i=>i.choice?.source===q.source),'at9-link'))),
    ...follow.map(renderFollow),
    ready&&(!version?.readReply||version.restored)&&btn('在主会话验收',()=>handle(i=>i.delivery?.anchor===anchor),'at9-link at81-delivery'))
}
function LeaderInbox80({sid,data}){
  const [open,toggle]=useState(true)
  const index=teamRounds37(data)
  const {pending,tracking,archived}=leaderInbox80(data,index,currentRun)
  const count=pending.length+tracking.length
  const [folds,setFolds]=useState({pending:true,tracking:true,archived:false})
  const [pages,setPages]=useState({})
  const section=(id,title,cards)=>{
    if(!cards.length)return null
    const pageCount=Math.ceil(cards.length/20),page=Math.min(pages[id]||0,pageCount-1)
    const turn=n=>setPages(old=>({...old,[id]:n}))
    return h('details',{key:id,className:'at81-section at97-inbox-group'+(id==='archived'?' at97-archive-list':''),
    'data-at81-list':id,open:folds[id],
    onToggle:e=>{
      if(e.target!==e.currentTarget)return
      const next=e.currentTarget.open
      setFolds(old=>old[id]===next?old:{...old,[id]:next})
    }},
    h('summary',null,title,span('at9-count',cards.length)),
    id==='archived'&&box('at9-subtle at97-archive-hint','归档仅收起待办。新交付、审批或告警会重新提醒。'),
    pageCount>1&&box('at9-row at19-pages',btn('上一页',()=>turn(page-1),'at9-link',!page),
      span('at9-subtle',(page+1)+' / '+pageCount),btn('下一页',()=>turn(page+1),'at9-link',page+1===pageCount)),
    ...(folds[id]||pageCount===1?cards.slice(page*20,(page+1)*20):[]).map(card=>h(InboxQuestion81,{key:card.anchor,sid,data,index,card})))
  }
  return h('div',{className:'at18-board at80-inbox',hidden:!count&&!archived.length},
    toolHeading('clock','负责人待办',open,()=>toggle(!open),'',
      span('at9-count'+(pending.length?' at81-pending':''),pending.length?'待处理 '+pending.length:count?'跟踪 '+count:archived.length?'无待办':'0')),
    open&&section('pending','待我处理',pending),
    open&&section('tracking','任务跟踪',tracking),
    open&&section('archived','已归档',archived))
}
