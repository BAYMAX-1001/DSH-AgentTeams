// Keep only event IDs locally. A remount must neither drop an unread
// result nor replay the entire room as new on the first visit.
function signals62(index,data){
  const signals=new Map()
  for(const r of index.rounds.values()){
    if(!r.dispatch58||r.prompt.deleted)continue
    const active=r.projects.filter(p=>!p.receipt?.nextRun&&!p.execution?.leaderReview?.nextRun)
    const issue=active.find(p=>p.status==='approval'||p.execution?.leaderReview?.action==='ask'||
      p.dispatchState==='failed'||['blocked','interrupted','failed','rejected'].includes(p.status))
    const last=active.findLast(p=>p.receipt?.replySeq!=null)
    const member=last&&index.messages.get('m:'+last.receipt.replySeq)
    const valid=member&&!member.deleted&&member.kind==='reply'&&member.run===last.run&&member.agent===last.member&&
      index.owners.get(member.key)===r
    const missed=r.extras62?.some(m=>m.followup.kind==='repair'&&m.followup.state==='pending')&&
      active.every(p=>!['pending','sent'].includes(p.dispatchState))
    const waiting=last&&['pending','sent'].includes(last.dispatchState)
    const key=waiting&&valid?member.key:r.summary||(valid?member.key:null)
    if(!issue&&!key&&!missed)continue
    const label=issue?.status==='approval'?'待审批':issue?.execution?.leaderReview?.action==='ask'?'需要你确认':
      issue?'执行异常':missed?'修复尚未启动':key===r.summary?'有新结果':(last.name||'成员')+'已交付'
    signals.set(r.anchor,{id:[issue?.run,label,key].join('|'),label,key,issue,attention:!!issue||!!missed})
  }
  for(const w of data.workflows||[]){
    if(!w.id||index.messages.get(w.anchor)?.deleted||w.focus?.notice==='已归档')continue
    const issue=w.tasks.find(t=>t.status==='approval')||w.tasks.find(t=>!t.supersededBy&&
      (['failed','blocked','interrupted','rejected'].includes(t.status)||t.quality&&t.quality.status!=='passed'))
    const label=issue?.status==='approval'?'计划待审批':issue||w.basis?.error?'计划需处理':
      w.draft.length?'计划待确认':w.state==='done'&&!w.focus?'计划已完成':''
    if(label)signals.set('plan:'+w.id,{id:[w.id,w.version,issue?.run,label].join('|'),plan:w,label,issue,
      attention:w.state!=='done'||!!w.draft.length||!!issue})
  }
  return signals
}
function LateResults58({sid,data,index}){
  const storage='agentteams.updates.62.'+scope43(sid,data)
  const previous=useRef(null),[alerts,set]=useState([])
  const save=(events,unread)=>{
    previous.current={events,unread}
    try{localStorage.setItem(storage,JSON.stringify({events:[...events].slice(-300),unread:unread.slice(-100)}))}catch{}
    set(unread)
  }
  const current=signals62(index,data)
  useEffect(()=>{
    if(!previous.current)try{
      const state=JSON.parse(localStorage.getItem(storage))
      if(Array.isArray(state?.events)&&Array.isArray(state.unread))previous.current={events:new Map(state.events),unread:state.unread}
    }catch{}
    const prev=previous.current,events=new Map(),unread=new Set()
    const latest=[...index.rounds.keys()].at(-1)
    if(!latest&&!data.workflows?.length)return
    for(const w of data.workflows||[]){
      const k='plan:'+w.id,signal=current.get(k)
      events.set(k,signal?.id||'')
      if(signal&&(prev?.unread.includes(k)||(prev?.events.has(k)?prev.events.get(k)!==signal.id:signal.attention)))unread.add(k)
    }
    for(const r of index.rounds.values()){
      if(!r.dispatch58)continue
      const k=r.anchor,signal=current.get(k)
      events.set(k,signal?.id||'')
      if(!signal)continue
      if(prev?.unread.includes(k)||(!prev?.events.has(k)&&signal.attention&&!r.old)||(prev?.events.has(k)&&prev.events.get(k)!==signal.id&&
        (k!==latest||!!r.extras62?.length||signal.attention)))unread.add(k)
    }
    const next=[...unread].sort((a,b)=>Number(current.get(b).attention)-Number(current.get(a).attention))
    if(prev&&prev.events.size===events.size&&[...events].every(([k,v])=>prev.events.get(k)===v)&&
      next.length===alerts.length&&next.every((k,i)=>alerts[i]===k))return
    save(events,next)
  },[index,data.workflows])
  const anchor=alerts[0],r=index.rounds.get(anchor)
  const entry=current.get(anchor)
  if(!entry)return null
  const dismiss=()=>save(previous.current.events,alerts.slice(1))
  const view=()=>{
    dismiss()
    if(entry.issue?.status==='approval')openRun(sid,entry.issue)
    else if(entry.plan)openPanel(sid,{workflow:entry.plan.id})
    else locate43(sid,data,entry.key||anchor)
  }
  return h('div',{className:'at9 at62-notice',role:'status','data-attention':entry.attention},
    h('strong',null,entry.label+(alerts.length>1?'（'+alerts.length+' 条）':'')),
    span('at9-ell',roundExcerpt37(entry.plan?.goal||r?.prompt.text||'')),
    btn(entry.issue?.status==='approval'?'处理审批':entry.plan?'查看计划':'查看结果',view,'at9-link'),
    btn('已读',dismiss,'at9-link'))
}
