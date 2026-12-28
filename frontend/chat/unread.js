// Keep only event IDs locally. A remount must neither drop an unread
// result nor replay the entire room as new on the first visit.
function signals62(index,data){
  const signals=new Map()
  for(const r of index.rounds.values()){
    if(!r.dispatch58||r.prompt.deleted)continue
    const active=r.projects.filter(p=>!p.receipt?.nextRun&&!p.execution?.leaderReview?.nextRun)
    // A concurrent approval and a delivery must be independently readable.
    // Store only durable event keys, never task text or a member name.
    const anchor=r.anchor
    for(const issue of active){
      if(!runIssue86(issue)||index.runs.get(issue.run)!==issue)continue
      const label=issue.status==='approval'?'待审批':issue.execution?.leaderReview?.action==='ask'&&!issue.execution.leaderReview.answered?'需要你确认':
        ['pending','stale'].includes((issue.quality||issue.execution?.quality)?.status)?'待核验':'执行异常'
      signals.set('issue:'+issue.run,{id:[issue.run,issue.status,label].join('|'),label,anchor,issue,attention:true})
    }
    const finals=r.answers58.filter(m=>m.replyTo===anchor)
    for(const member of pendingResults86(index,r,active,finals)){
      signals.set('result:'+member.key,{id:member.key,anchor,key:member.key,attention:false,
        label:(member.name||'成员')+'已交付'})
    }
    const missed=active.every(p=>!['pending','sent'].includes(p.dispatchState))&&
      r.extras62?.findLast(m=>(m.followup.kind==='repair'||m.followup.impact)&&m.followup.state==='pending')
    const key=finals.at(-1)?.key
    if(!key&&!missed)continue
    const label=missed?(missed.followup.kind==='repair'?'修复尚未启动':'追查尚未启动'):'有新结果'
    signals.set(anchor,{id:['',label,key].join('|'),label,key,anchor,attention:!!missed})
  }
  for(const w of data.workflows||[]){
    if(!w.id||index.messages.get(w.anchor)?.deleted||w.focus?.notice==='已归档')continue
    const issue=w.tasks.find(t=>!t.supersededBy&&t.status==='approval')||w.tasks.find(t=>!t.supersededBy&&
      (['failed','blocked','interrupted','rejected'].includes(t.status)||t.quality&&t.quality.status!=='passed'))
    const blocked=w.progress?.blocked&&!w.held&&!w.draft.length
    const stage=!issue&&!blocked&&!w.basis?.error&&!w.draft.length&&w.anchor?.startsWith('u:')&&completedStages101(index,w)[0]
    const label=issue?.status==='approval'?'计划待审批':issue||w.basis?.error?'计划需处理':
      w.draft.length?'计划待确认':blocked?'交付待核对':stage?'第 '+stage.number+' 步已交付':w.state==='done'&&!w.focus?'计划已完成':''
    if(label)signals.set('plan:'+w.id,{id:stage?.key||[w.id,w.version,issue?.run,label,
      ...(blocked?[w.progress.issues.length,w.progress.issues[0]?.id,w.progress.issues[0]?.run,w.progress.issues[0]?.state]:[])].join('|'),plan:w,label,issue,
      stage,attention:!blocked&&!stage&&(w.state!=='done'||!!w.draft.length||!!issue)})
  }
  return signals
}
function LateResults58({sid,data,index}){
  const storage='agentteams.updates.62.'+scope43(sid,data)
  const previous=useRef(null),[alerts,set]=useState([])
  const save=(events,unread)=>{
    previous.current={events,unread}
    try{localStorage.setItem(storage,JSON.stringify({events:[...events].slice(-300),unread}))}catch{}
    set(unread)
  }
  const current=signals62(index,data)
  useEffect(()=>{
    if(!previous.current)try{
      const state=JSON.parse(localStorage.getItem(storage))
      if(Array.isArray(state?.events)&&Array.isArray(state.unread))previous.current={events:new Map(state.events),unread:state.unread}
    }catch{}
    const prev=previous.current,events=new Map(),unread=new Set(),saved=new Set(prev?.unread)
    const latest=[...index.rounds.keys()].at(-1)
    if(!latest&&!data.workflows?.length)return
    for(const w of data.workflows||[]){
      const k='plan:'+w.id,signal=current.get(k)
      events.set(k,signal?.id||'')
      if(signal&&(saved.has(k)||(prev?.events.has(k)?prev.events.get(k)!==signal.id:signal.attention)))unread.add(k)
    }
    for(const r of index.rounds.values())if(r.dispatch58)events.set(r.anchor,'')
    for(const [k,signal] of current){
      if(signal.plan)continue
      const r=index.rounds.get(signal.anchor)
      events.set(k,signal.id)
      const known=prev?.events.has(k)||prev?.events.has(signal.anchor)
      const changed=known&&prev.events.get(k)!==signal.id
      if(saved.has(k)||signal.attention&&(!known||changed)||
        changed&&(signal.anchor!==latest||!!r.extras62?.length))unread.add(k)
    }
    const next=[...unread].sort((a,b)=>Number(current.get(b).attention)-Number(current.get(a).attention))
    if(prev&&prev.events.size===events.size&&[...events].every(([k,v])=>prev.events.get(k)===v)&&
      next.length===alerts.length&&next.every((k,i)=>alerts[i]===k))return
    save(events,next)
  },[index,data.workflows])
  const visible=alerts.filter(k=>current.has(k))
  if(!visible.length)return null
  return h('div',{className:'at86-unread',role:'status','aria-label':'未读提醒'},
    ...visible.map((k,i)=>{
      const entry=current.get(k),r=index.rounds.get(entry.anchor)
      const dismiss=()=>save(previous.current.events,previous.current.unread.filter(key=>key!==k))
      const view=()=>{
        dismiss()
        if(entry.issue?.status==='approval')openRun(sid,entry.issue)
        else if(entry.plan&&entry.attention)requestAction143(sid,data,{workflow:entry.plan.id})
        else if(entry.stage)locate43(sid,data,entry.plan.anchor)
        else if(entry.plan)openPanel(sid,{workflow:entry.plan.id})
        else if(entry.issue)openRun(sid,entry.issue)
        else locate43(sid,data,entry.key||entry.anchor)
      }
      return h('div',{key:k,className:'at9 at62-notice','data-attention':entry.attention,'data-at86-unread':k,
        'data-decision':entry.issue?.status==='approval'?'approval':entry.attention&&entry.plan?'plan':undefined},
        h('strong',null,entry.label+(i===0&&visible.length>1?'（共 '+visible.length+' 条）':'')),
        span('at9-ell',entry.plan?roundExcerpt37(entry.plan.goal||''):roundTitle86(r)),
        btn(entry.issue?.status==='approval'?'处理审批':entry.stage?'查看小结':entry.plan?'查看计划':entry.issue?'查看分工':'查看结果',view,'at9-link'),
        btn('已读',dismiss,'at9-link'))
    }))
}
