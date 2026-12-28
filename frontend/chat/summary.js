function ReviewOption59({data}){
  const id=data.workspaceId
  const [enabled,set]=useState(()=>enabled59(id))
  const [temporary,warn]=useState(false)
  const change=e=>{
    const value=e.target.checked
    reviewPrefs.set(id,value);set(value)
    try{
      if(value)localStorage.setItem(reviewKey(id),'1')
      else localStorage.removeItem(reviewKey(id))
      warn(false)
    }catch{warn(true)}
    for(const [sid,st] of streams)if(st.view.data?.workspaceId===id)refresh(sid,true)
  }
  return box('at59-switch',
    h('label',{className:'at59-option'},h('input',{type:'checkbox',className:'at59-enable',checked:enabled,onChange:change}),'显示执行摘要 · 本工作区'),
    temporary&&box('at9-subtle','当前浏览器仅本次生效'),
    enabled&&data.review59?.unavailable&&box('at9-subtle','摘要暂时不可用，仍可查看协作过程。'))
}
function NextStep59({sid,data,p}){
  const monitor=p.execution?.monitor
  const receipt=p.receipt
  const delivery=data.group.find(m=>m.run===p.run&&m.kind==='reply'&&!m.deleted&&m.text&&
    (receipt?.replySeq==null||m.key==='m:'+receipt.replySeq))
  const active=currentRun(p.status)&&p.status!=='approval'&&receipt?.state!=='paused'
  const risk=p.execution?.tools?.some(t=>['running','interrupted'].includes(t.state))||receipt?.toolCount>0||p.execution?.toolCount>0
  const alert=monitor?.level==='danger'||monitor?.level==='warning'
  const advice=p.status==='approval'?'正在等你审批，确认前不会继续。':
    receipt?.state==='paused'?'后续步骤已暂停，可在「任务进度」中打开对应分工，核对后继续。':
    p.execution?.leaderReview?.action==='ask'&&!p.execution.leaderReview.answered?'负责人正在等待你补充信息，请查看原问题下的追问。':
    p.dispatchState==='failed'&&p.status==='done'?'成员已交付，负责人汇总未完成。先核对下方原结果，无需再次派单。':
    receipt?.state==='stopped'||p.status==='cancelled'?'已停止。请核对停止前已执行的操作。':
    !active&&(alert||['blocked','interrupted','failed','rejected'].includes(p.status))?
      risk?'已有工具调用，请先核对文件、外发或提交结果。未确认前不要重复执行。':monitor?.advice||'先核对执行日志和原会话，再决定是否继续。':
    alert?monitor.advice||'检查最近一次有效进展。':null
  const last=monitor?.activity?.lastEffectiveAt,deadline=monitor?.deadlineAt
  return box('at59-worker',
    box('at9-row',h('strong',null,p.name||'成员'),p.execution?.label||receipt?.label||statusName(p.status),
      p.status==='approval'&&btn('处理审批',()=>openRun(sid,p),'at9-link'),
      p.sessionId&&btn('原会话 ↗',()=>viewRun(sid,p),'at9-link')),
    box('',[monitor?.lastSuccess?'最后成功 · '+monitor.lastSuccess:null,last?'最近有效操作 '+tick(last):null,
      active&&deadline?(deadline>Date.now()?'剩余 '+elapsed(deadline-Date.now()):'已到预计时限，等待状态更新'):null,
      active&&!last&&!monitor?.lastSuccess?'等待进展，具体原因未知':null].filter(Boolean).join(' · ')),
    receipt?.checkpoint&&box('at9-subtle','上次中断前 · '+receipt.checkpoint.steps+' 步 · '+receipt.checkpoint.reads+' 次工具调用'),
    advice&&box('at59-warn',advice),
    p.dispatchState==='failed'&&delivery&&h('details',null,h('summary',null,'查看已交付结果'),
      box('at9-plain',delivery.text),h(DeliveryFiles,{sid,data,item:delivery})),
    monitor&&h(WorkerLog,{sid,data,p,locate:()=>locate43(sid,data,p.anchor||'r:'+p.run)}))
}
const reviewKeys142=new WeakMap()
function summaryByKey142(rows,key){
  if(!rows)return
  if(!reviewKeys142.has(rows)){
    const idx=new Map()
    for(const row of rows)if(!idx.has(row.key))idx.set(row.key,row)
    reviewKeys142.set(rows,idx)
  }
  return reviewKeys142.get(rows).get(key)
}
function ExecutionSummary59({sid,data,anchor,projects=[],answer}){
  const record=summaryByKey142(data.reviewRows,anchor)
  const [expanded,expand]=useState(false)
  const [,pulse]=useState(0)
  const live=['running','summary'].includes(record?.state)
  useEffect(()=>{
    if(!live||!expanded)return
    const id=setInterval(()=>pulse(n=>n+1),5000)
    return ()=>clearInterval(id)
  },[live,expanded])
  if(!record||!enabled59(data.workspaceId)||answer&&record.answer!==answer)return null
  const r=record
  return h('details',{className:'at59-summary',onToggle:e=>expand(e.currentTarget.open)},
    h('summary',{className:r.alerts||['attention','summaryFailed','approval'].includes(r.state)?'at59-warn':''},
      ['执行摘要',closure110[r.closure]||reviewStates[r.state],r.alerts?r.alerts+' 项告警':null,r.elapsedMs!=null?elapsed(r.elapsedMs):null,
      reviewTokens(r.tokens)+(r.partial?'（不完整）':'')].filter(Boolean).join(' · ')),
    expanded&&h(React.Fragment,null,
      box('',reviewTotals(r)),
      r.hints&&box('at9-subtle',repeatHint60(r.hints)),
      box('','首次结果 '+reviewTime(r.firstMs),r.workers>0&&' · 成员交付 '+reviewTime(r.workerMs),
        r.kind==='dispatch'&&' · 交付至汇总 '+reviewTime(r.summaryMs)),
      ...projects.map(p=>h(NextStep59,{sid,data,p,key:p.run}))))
}
