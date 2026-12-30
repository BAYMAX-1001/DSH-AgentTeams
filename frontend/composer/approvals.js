// Keep manual actions on the active room stream. Store identifiers only.
// Always render against the latest room and use the server's version checks.
function requestAction143(sid,data,request){
  change43(sid,data,{action143:request})
}
// The native command catalog is shared. Only a mounted, writable main
// conversation can contribute a plan. Never hold a room snapshot here.
const planHosts144=new Map()
const hasQuestion144=data=>data.group?.some(row=>row.mine&&!row.deleted&&!row.automation&&/^u:/.test(row.key))
function planRoom144(sid){
  const data=streams.get(sid)?.view.data
  if(data&&planHosts144.has(sid)&&planHosts144.get(sid).scope===scope43(sid,data)&&hasQuestion144(data))return data
}
function rawRequests144(data){
  const items=[],index=teamRounds37(data),held=new Set(),approvals=new Set(),summaries=new Set()
  const add=(key,title,values)=>items.push({id:JSON.stringify(key),title,...values})
  const archived=anchor=>data.inboxArchive?.[anchor]?.archived
  const askPlans=new Map()
  const scope=(anchor,plan=index.plans.get(anchor)?.id||askPlans.get(anchor))=>plan?'plan:'+plan:'anchor:'+anchor
  for(const work of data.workControls||[]){
    if(work.mode!=='hold'||!work.confirmation||!work.version)continue
    held.add(work.anchor)
    add(['hold',work.anchor,work.version],'本次操作需要你确认',{work,
      task:index.messages.get(work.anchor)?.text,label:work.message||'已按你的要求暂停后续操作'})
  }
  for(const p of data.projects){
    if(p.status!=='approval'||!p.run||!p.thread||!p.waiting?.slot||p.receipt?.nextRun||
        index.runs.get(p.run)!==p||held.has(p.anchor))continue
    const {slot}=p.waiting
    approvals.add(p.run)
    add(['run',p.run,slot],slot.startsWith('final')?'是否接受成员交付？':'是否允许负责人委派？',
      {project:p,approval:true,label:p.name||'执行成员',task:p.execution?.task||p.title})
  }
  for(const a of data.dispatchAlerts||[]){
    if(!a.ts||Date.now()-a.ts>600000)continue
    const names={group_plan:'安排多步计划',group_review:'复核并安排后续',group_self_check:'检测成员响应',group_send:'向成员求助'}
    add(['denial',a.tool,a.ts],a.canGrant?'允许负责人在本会话委派？':a.code==='direct'?'请补充本轮任务':a.confirmation?'需要你确认执行范围':'负责人未能派单',{alert:true,denial:a,label:names[a.tool]||'委派成员',task:a.reason})
  }
  for(const a of data.summaryAlerts||[])if(a.run&&!archived(a.anchor)){
    summaries.add(a.run)
    add(['summary',a.run],'核对负责人汇总',{summaryKey:a.run})
  }
  for(const a of data.mainDelivery?.items||[])if(a.key&&!a.older&&!archived('u:'+a.id))
    add(['sending',a.key],'核对发送结果',{deliveryKey:a.key})
  for(const q of data.requirementChoices||[])if(q.source&&q.targets?.length)
    add(['change',q.source,q.version],'确认变更归属',{choice:q})
  for(const n of data.workNotices||[])if(n.choices?.length||n.failed&&n.version)
    add(['notice',n.source,n.version],'处理分工指令',{notice:n.source})
  for(const w of data.workflows||[]){
    const f=w.focus
    if(w.archived||(!w.draft.length&&f?.notice==='已归档')||w.held==='本次工作已停止'||held.has(w.anchor)||archived(w.anchor))continue
    const check=w.tasks.find(t=>recoverableQuality(t)||failedExecution(t))
    const reason=inboxPlan81(w)?.reason
    const todo=w.snapshot?.todos?.find(t=>!t.choice&&!(t.kind==='approval'&&approvals.has(t.run)))
    if(w.snapshot&&!todo&&!w.policy?.unknown)continue
    const title=w.policy?.unknown?'确认推进方式':w.draft.length?'确认计划':w.held?'计划已暂停':
      check?(failedExecution(check)?'处理失败步骤':'处理计划验收'):
      todo?.reason||reason||w.progress?.blocked&&w.progress.owner!=='member'&&'核对计划交付'
    if(title)add(['plan',w.id,w.version,todo?.id,title,f?.phase,f?.revision,check?.run,check?.quality?.version],
      title,{plan:w,task:w.goal,archiveOnly:todo?.kind==='archive'&&todo.actions?.includes('finishStep')&&
        w.snapshot.todos.length===1&&!check&&!w.policy?.unknown&&!w.progress?.blocked})
  }
  for(const p of data.projects){
    if(!['warning','danger'].includes(p.execution?.monitor?.level)||archived(p.anchor))continue
    const target=deadlineTarget(data.sessionId,data,p)
    if(target)add(['deadline',p.run,target.request,target.revision],'执行即将超时',{project:p,label:p.name,task:p.execution.task})
  }
  const pending=leaderInbox80(data,index,currentRun).pending,asked=new Set()
  for(const card of pending){
    const {anchor,round}=card
    if(held.has(anchor))continue
    for(const m of card.follow){
      const f=m.followup
      if(f.state==='choose'||f.restorable||f.blockedReason)
        add(['follow',m.key,f.state,f.nextRun],'处理追加要求',{follow:m,task:m.text})
    }
    for(const {p,label,reason,attention} of card.rows){
      if(!attention||p.status==='approval'||p.receipt?.nextRun)continue
      const review=p.execution?.leaderReview
      const ask=review?.action==='ask'&&!review.answered
      if(ask&&(review.replyKey144||round&&contract93(data,round.prompt)?.clarify)){
        if(p.workflow)askPlans.set(anchor,askPlans.has(anchor)&&askPlans.get(anchor)!==p.workflow?null:p.workflow)
        if(asked.has(review.replyKey144))continue
        if(review.replyKey144)asked.add(review.replyKey144)
        add(['ask',p.run,review.replyKey144||reason],'负责人需要补充信息',
          {clarify:round?.prompt,ask:review,askRun:p.run,task:reason,replyScope:scope(anchor,p.workflow)})
        continue
      }
      if(summaries.has(p.run)||p.workflow||p.status==='rejected')continue
      if(['blocked','interrupted','failed'].includes(p.status)||p.receipt?.state==='unconfirmed'||p.receipt?.paused||
          ask||p.summaryGap&&!p.summaryReview||p.dispatchState==='failed')
        add(['intervene',p.run,p.status,label,...p.summaryChoice?[p.summaryChoice.version]:[]],label,{project:p,label:p.name,task:reason})
    }
    if(card.ready&&round){
      const mark=data.inboxArchive?.[anchor],delivery=round.prompt.delivery80
      const silent=!!mark?.readReply&&mark.readReply===delivery.readReply&&!mark.restored
      add(['delivery',anchor,delivery.version,delivery.revision],'确认交付或提出修改',{delivery:round,task:round.prompt.text,silent})
    }
  }
  // A generated plan has its own versioned confirmation. Do not queue a
  // second clarification prompt for that same source message.
  const drafts=new Set((data.workflows||[]).filter(w=>!w.archived&&w.draft?.length).map(w=>w.anchor))
  for(const m of data.group){
    if(m.mine&&!m.deleted&&!m.edited&&m.instruction?.scope==='choose'&&!archived(m.key)){
      add(['member',m.key,m.version],'请明确执行成员',{label:m.instruction.message,member:m})
      continue
    }
    if(drafts.has(m.key)||asked.has(m.replyKey144)||!(m.intent?.requiresConfirmation||m.intent?.state==='confirm'||m.scheduler?.state==='blocked')||archived(m.key))continue
    const action=contract93(data,m)
    if(action?.clarify)add(['clarify',m.key,m.replyKey144||m.intent?.updatedAt],'请补充任务范围',{clarify:m,task:action.reason,replyScope:scope(m.key)})
  }
  return items
}

// Only compatible, versioned questions share a send. Approvals, delivery
// decisions and unversioned legacy items keep their own confirmation.
const replyKeyOf144=item=>(item.ask||item.clarify)?.replyKey144
function groupReplies144(requests,answered){
  const groups=new Map(),ordered=[]
  for(const item of requests){
    const key=replyKeyOf144(item)
    if(!key||!item.replyScope){ordered.push(item);continue}
    if(answered?.has(key))continue
    let group=groups.get(item.replyScope)
    if(!group||group.length===256){
      group=[]
      groups.set(item.replyScope,group)
      ordered.push(group)
    }
    group.push(item)
  }
  return ordered.map(batch=>!Array.isArray(batch)?batch:batch.length===1?batch[0]:
    {...batch[0],id:JSON.stringify(['answers',...batch.map(replyKeyOf144)]),questions:batch})
}
function dispatchRequests(data){
  return groupReplies144(rawRequests144(data),confirmedAnswers144.get(data))
}
function selectedAction143(data,action,items){
  if(!action)return
  if(action.resumeToken&&!planContinuations144(data).some(t=>t.token===action.resumeToken))return
  if(action.fileReview){
    const plan=fileReviewPlan(data,action)
    if(plan)return {id:'file-review:'+action.fileReview.token,title:action.fileReview.blocked?'检查文件占用':'核对历史文件占用',plan,fileReview:action}
    return
  }
  if(action.hold){
    const work=data.workControls?.find(h=>h.anchor===action.hold&&h.mode!=='release')
    if(work)return items.find(i=>i.work===work)||{id:'hold:'+work.version,title:work.mode==='halt'?'计划已停止':'计划已暂停',work,label:work.message}
  }
  if(action.id)return items.find(it=>it.id===action.id||it.questions?.some(q=>q.id===action.id))
  if(action.create){
    if(!hasQuestion144(data))return
    if(!action.anchor)return {id:'create',title:'制定计划',create:true}
    const index=teamRounds37(data),origin=index.messages.get(action.anchor)
    if(!origin?.mine||origin.deleted||origin.version!==action.version||
      index.owners.get(origin.key)?.prompt!==origin)return
    const plan=data.workflows?.find(w=>w.anchor===origin.key)
    if(plan)return selectedAction143(data,{workflow:plan.id},items)
    return {id:'create:'+origin.key,title:'转为计划',create:true,origin}
  }
  if(action.workflow){
    const plan=data.workflows?.find(w=>w.id===action.workflow)
    if(plan){
      const item=items.find(i=>i.plan===plan)||{id:'plan:'+plan.id,title:'处理计划',plan,task:plan.goal}
      return action.adjust?{...item,adjust:true}:item
    }
  }
  if(action.run){
    const queued=items.find(a=>a.approval&&a.project.run===action.run)
    if(queued&&!action.command)return queued
    const p=data.projects.find(row=>row.run===action.run)
    if(action.summaryVersion)return p?.summaryChoice?.version===action.summaryVersion?
      {id:'summary:'+action.summaryVersion,title:'核对汇总',project:p,label:p.name,task:p.summaryGap}:undefined
    if(p)return {id:(action.check?'check:':'manage:')+p.run,check:action.check,title:action.check?'先核对操作回执':'处理分工',project:p,label:p.name,
      task:p.execution?.task||p.title,command:action.command}
  }
}
// A native success can precede the new room projection. Only bridge that
// exact snapshot and reply key. The next feed decides what is still pending.
const confirmedAnswers144=new WeakMap()
function answered143(sid,data,item){
  const live=streams.get(sid)?.view.data,scope=scope43(sid,data)
  if(!scope||scope!==scope43(sid,live))return
  for(const question of item.questions||[item]){
    const key=replyKeyOf144(question)
    if(!key)continue
    if(!confirmedAnswers144.has(live))confirmedAnswers144.set(live,new Set())
    confirmedAnswers144.get(live).add(key)
  }
}

// DSH overlays its composer without unmounting the dock. Only the winner
// for this session owns the seat. Losing the seat is not a user decision.
function nativeComposer144(sid){
  const pending=typeof pendingActions55!=='undefined'&&pendingActions55?.getSnapshot?.()?.get(sid)
  return ['question','plan-review','approval'].includes(pending?.kind)
}
function useNativeComposer144(sid,context){
  const seat=React.useMemo(()=>{
    let blocked=nativeComposer144(sid)
    const snapshot=()=>blocked||nativeComposer144(sid)||
      (typeof pendingActions55!=='undefined'&&pendingActions55?.getSnapshot?.())||false
    const subscribe=publish=>{
      if(!context)return ()=>{}
      let open=blocked,serial=0,off
      const sync=async()=>{
        const next=nativeComposer144(sid)
        if(open===next){if(!open)publish();return}
        open=next
        const ticket=++serial
        blocked=true;publish()
        if(open)return
        // The host can withdraw and republish synchronously. Keep the seat
        // reserved until an up-to-date read supersedes any earlier poll.
        await Promise.resolve()
        if(ticket!==serial)return
        await refresh(sid,true)
        if(ticket===serial){blocked=false;publish()}
      }
      const bind=()=>{
        off?.()
        off=pendingActions55?.subscribe?.(sync)
        sync()
      }
      changes.addEventListener('teamPendingSource144',bind)
      bind()
      return ()=>{serial++;off?.();changes.removeEventListener('teamPendingSource144',bind)}
    }
    return {subscribe,snapshot}
  },[sid,context])
  // DSH consumes this same external store. Subscribe synchronously so a
  // host takeover cannot paint before a lower-priority dock state update.
  if(React.useSyncExternalStore)return React.useSyncExternalStore(seat.subscribe,seat.snapshot)
  const [blocked,wait]=useState(seat.snapshot())
  onLayout(()=>seat.subscribe(()=>wait(seat.snapshot())),[sid,context])
  return blocked===true||seat.snapshot()
}

// Keep a single compact entry next to the main composer, even after “later”.
// Fetch a fresh projection on click; a changed ticket never changes the
// meaning of the user's click (especially after switching rooms).
function ContinuePlan144({sid,data,plans,inline,reopen,paused}){
  const [chosen,select]=useState(''),[busy,wait]=useState(false),[issue,report]=useState(null)
  const lock=useRef(false)
  const target=plans.find(t=>t.w.id===chosen)||plans[0]
  const {w,reason,token}=target
  const proceed=async()=>{
    if(lock.current)return
    const context=display43(sid,data)
    const current=()=>{
      const live=activeFlow75(sid,data)
      if(live&&context&&planHosts144.get(sid)===context&&live.leader===data.leader)return live
    }
    lock.current=true;wait(true);report(null)
    try{
      if(!current())return
      await refresh(sid,true)
      const live=current()
      if(!live)return
      const next=planContinuations144(live).find(t=>t.w.id===w.id)
      if(next?.token!==token){
        facade(sid)?.notify?.('info','计划状态已变化，请按最新进度处理。')
        return
      }
      const action=continueAction144(next,['pending','advance','release','branch'].includes(next.kind)?[]:dispatchRequests(live))
      if(!action.api){
        requestAction143(sid,live,{...action,resumeToken:token})
        return
      }
      const result=await api(action.api,{session:sid,team:live.team,bindingId:live.bindingId,confirmed:true,...action.body,...(action.body?.fileTicket||action.body?.fileWaits)&&{fileRecovery:true}})
      await refresh(sid,true)
      const fresh=current(),updated=fresh?.workflows?.find(row=>row.id===w.id)
      if(!updated)return
      if(result?.fileReview||result?.fileBlock){
        openFileReview(sid,fresh,result)
        return
      }
      const snapshot=updated.snapshot
      if(planContinuations144(fresh).some(t=>t.token===token))
        report({token,text:snapshot?.reason||'仍在等待，请核对当前步骤。'})
      else if(!snapshot?.pending)facade(sid)?.notify?.('info',snapshot?.reason||'计划状态已更新')
    }catch(e){
      report({token,text:e.message||'未确认恢复结果，请核对最新进度。'})
      await refresh(sid,true)
    }finally{lock.current=false;wait(false)}
  }
  const label=t=>[t.w.snapshot.step,t.w.goal].filter(Boolean).join(' · ')
  const note=issue?.token===token?issue.text:reason
  if(inline)return h(React.Fragment,null,
    issue?.token===token&&h('span',{className:'at9-error',role:'alert'},note),
    h(TeamButton146,{type:'button',className:'at9-primary at144-continue',disabled:busy,
      'data-step-next':target.kind==='advance'?w.focus.next[0].id:undefined,
      title:reason,onClick:proceed},busy?'检查中…':'继续计划'))
  return h('div',{className:'at143-controls at144-resume',role:'group','aria-label':'中断计划',
    ...paused&&{hidden:true,style:{display:'none'}}},
    plans.length>1?h('select',{value:w.id,disabled:busy,'aria-label':'选择要继续的计划',onChange:e=>select(e.target.value)},
      ...plans.map(t=>h('option',{key:t.w.id,value:t.w.id},label(t)+' · '+t.reason))):
      h('span',{className:'at144-goal',title:w.goal},label(target)),
    h('span',{className:issue?.token===token?'at9-error':'at9-subtle',role:'status',title:note},note),
    decisionButton146(busy?'检查中…':'继续计划',proceed,'at9-action at144-continue'+(reopen?' at143-reopen':''),busy))
}

function archiveTarget25(item){
  if(item.adjust||item.fileReview||item.silent)return
  if(item.delivery){
    const {version,revision}=item.delivery.prompt.delivery80
    return {kind:'delivery',anchor:item.delivery.anchor,version,revision}
  }
  const w=item.plan,f=w?.focus
  if(item.archiveOnly&&w.state==='done'&&f?.following&&f.accepted&&!f.returning&&!f.next?.length&&
    !w.draft.length&&!w.held&&!f.notice)return {kind:'plan',id:w.id,version:w.version,
      phase:f.phase,revision:f.revision,stamp:f.stamp}
}

// A new completion may offer one native question. Revisiting a conversation
// or dismissing the question leaves a small, optional entry in the dock.
function ArchiveAdvice25({sid,data,item,target,automatic,paused,inspect,next}){
  const request=useRef(null),[waiting,wait]=useState(false),[issue,report]=useState(null)
  const ask=async(manual=false)=>{
    if(request.current||paused||nativeComposer144(sid)||!activeFlow75(sid,data))return
    const ctrl=request.current=new AbortController()
    wait(true);report(null)
    try{
      const result=await api('archiveAdvice',{session:sid,bindingId:data.bindingId,team:data.team,
        leader:data.leader,...target},ctrl.signal)
      if(ctrl.signal.aborted)return
      if(result.choice==='details')inspect()
      if(result.choice==='busy'&&manual)report({message:'负责人正在处理其他请求，请稍后再试。'})
      if(result.choice==='changed')report({message:'交付已变化，请重新核对。'})
      if(result.choice==='unavailable')report({message:'当前无法打开原生提问，可查看详情或直接回复负责人。'})
      if(result.choice==='unsent')report({message:'未确认发送，请核对主会话。',text:result.text})
      await refresh(sid,true)
    }catch(e){
      if(!ctrl.signal.aborted)report({message:e.message||'请核对最新进度。'})
    }finally{if(request.current===ctrl){request.current=null;wait(false)}}
  }
  useEffect(()=>{
    const timer=automatic&&setTimeout(()=>{
      const input=facade(sid),draft=input?.state.getSnapshot()
      if(!document.hidden&&document.hasFocus()&&draft?.phase==='plain'&&!draft.draft&&
        !draft.attachmentIds?.length&&!draft.occurrences?.length&&!input.draftSnapshot?.quotes?.length&&
        !input.editor?.isComposing?.())ask()
    },300)
    return ()=>{clearTimeout(timer);request.current?.abort();request.current=null}
  },[])
  return h('div',{className:'at9-links at143-controls',...paused&&{hidden:true,style:{display:'none'}}},
    decisionButton146('归档建议',()=>ask(true),'at9-link at25-advice',waiting),
    decisionButton146('查看详情',inspect,'at9-link at25-details',waiting),
    next&&decisionButton146('下一项',next,'at9-link at143-next',waiting),
    issue&&h('span',{role:'status'},issue.message),
    issue?.text&&h('textarea',{readOnly:true,value:issue.text,'aria-label':'我的回复'}))
}

function DispatchApprovals({sid,data,useAccess,renderFactorySlot}){
  const [settings,configure]=useState(false)
  const context=useDisplay43(sid,data)
  const plans=React.useMemo(()=>data.workflows?.length?planContinuations144(data):[],[data])
  const requests=React.useMemo(()=>rawRequests144(data),[data])
  const answered=confirmedAnswers144.get(data)
  const {open,items,active}=React.useMemo(()=>{
    const open=groupReplies144(requests,answered)
    // Ordinary Q&A remains reachable through its explicit delivery link, but
    // contributes neither a pending count nor an entry to the action switcher.
    const items=open.filter(it=>!it.silent)
    return {open,items,active:new Set(items.map(it=>it.id))}
  },[requests,answered?.size])
  const review=data.nativePlanReview
  const previous=useRef()
  const prior=previous.current
  onLayout(()=>{previous.current=active},[active])
  const draft=review?.id&&review.version!=null&&items.find(it=>it.plan?.draft?.length&&
    it.plan.id===review.id&&it.plan.version===review.version)
  const registry=useNativeComposer144(sid,context)
  const matches=streams.get(sid)?.view.data===data
  const queue=matches&&registry?.size?memberApprovals16(sid,data,registry):[]
  const permission=queue.length?h(MemberApproval16,{sid,data,queue,renderFactorySlot}):null
  const paused=registry===true||!!permission||!matches||review?.state==='asking'&&
    data.workflows?.some(w=>w.id===review.id&&w.version===review.version&&w.draft.length)
  onLayout(()=>{
    if(!context||paused)return
    planHosts144.set(sid,context)
    return ()=>{if(planHosts144.get(sid)===context)planHosts144.delete(sid)}
  },[sid,context,paused])
  if(!context)return null
  const pick=action=>requestAction143(sid,data,action)
  const seen=context.deferredApprovals??=new Set()
  for(const key of seen)if(!active.has(key))seen.delete(key)
  let selected=selectedAction143(data,context.action143,open)
  // Treat an explicit native deferral like “later” once for this ticket.
  // Manual reopening still takes precedence over the automatic queue.
  if(draft&&review.state==='deferred'&&!seen.has(draft.id)){
    seen.add(draft.id)
    if(selected?.plan===draft.plan){selected=undefined;context.action143=null}
  }
  const item=selected||items.find(it=>it.id===context.auto143&&!seen.has(it.id))||
    items.find(it=>!seen.has(it.id))
  // Keep an existing editor mounted under the same key so text, image
  // selections and plan edits survive. Do not open a new card underneath.
  if(paused&&!settings&&(!item||item.id!==context.auto143))return permission
  context.auto143=item?.id
  const later=()=>{
    if(item&&active.has(item.id))seen.add(item.id)
    pick(null)
  }
  const editor=settings&&h(SettingsCenter90,{sid,data,initialScope:item?.create?'session':'team',close:()=>configure(false)})
  if(settings&&!item?.create)return permission?h(React.Fragment,null,editor,permission):editor
  // Reuse the existing decision row when it already shows this plan.
  const one=plans.length===1?plans[0]:null
  const related=one&&item&&(item.plan===one.w||item.project&&item.project===one.p||item.work&&item.work===one.work)
  const inline=related&&item.plan&&(one.kind==='advance'||one.kind==='pending'&&one.todo?.node)&&!item.adjust
  const reopen=one&&!item&&items.length===1&&(items[0].plan===one.w||items[0].project&&items[0].project===one.p)
  const visible=plans.length&&!item?.create&&!item?.fileReview&&(inline||!related||item.plan&&['check','failed','branch','pending'].includes(one.kind))
  const resume=visible?h(ContinuePlan144,{sid,data,plans,inline,reopen,paused}):null
  if(!item){
    if(!items.length||reopen)return resume
    const controls=h('div',{className:'at9-links at143-controls',...paused&&{hidden:true,style:{display:'none'}}},
      decisionButton146('待你处理 · '+items.length,()=>pick({id:items[0].id}),'at9-link at143-reopen'))
    return resume?h(React.Fragment,null,resume,controls):controls
  }
  const position=items.findIndex(entry=>entry.id===item.id)
  const target=archiveTarget25(item)
  if(target&&context.action143?.inspectArchive!==item.id){
    const question=h(ArchiveAdvice25,{key:item.id,sid,data,item,target,paused,
      automatic:!!prior&&!prior.has(item.id)&&!paused&&!selected&&items.length===1,
      inspect:()=>pick({id:item.id,inspectArchive:item.id}),
      next:items.length>1?()=>pick({id:items[(position+1)%items.length].id}):null})
    return h(React.Fragment,null,permission,resume,question)
  }
  const dialog=h(DispatchDialog,{key:item.id,renderFactorySlot,sid,data,item,later,pick,useAccess,items,paused,continuation:inline&&resume,explicit:!!context.action143,resumeAction:context.action143?.resumeToken&&context.action143,
    next:items.length>(position<0?0:1)?()=>pick({id:items[(position+1)%items.length].id}):null,
    count:items.length,index:position+1,configure:()=>configure(true)})
  const decision=item.create?h(React.Fragment,null,dialog,editor):resume&&!inline?h(React.Fragment,null,resume,dialog):dialog
  return permission?h(React.Fragment,null,decision,permission):decision
}

// A branch and the work containing it can each be stopped. While the host
// shows one confirmation, keep sibling editors mounted but remove their
// actions. Unmount also releases the seat after an external status change.
function RunApproval146({owner,select,children}){
  onLayout(()=>{
    select(owner)
    return ()=>select(current=>current===owner?null:current)
  },[owner,select])
  return children
}
function runOffer146(offer,owner,current,select){
  if(!offer.approval)return offer
  const show=node=>current&&current!==owner?null:offer(node)
  show.dialog=true
  show.operation=show.approval=(args,fallback)=>h(RunApproval146,{owner,select},offer.approval(args,fallback))
  return show
}
function fileReviewPlan(data,action){
  if(!data?.canPost||data.leader!==action.leader||data.bindingId!==action.bindingId||data.team!==action.team)return
  const target=planContinuations144(data).find(t=>t.w.id===action.workflow&&t.w.version===action.version)
  if(target?.fileWaits?.some(q=>q.fileNode===action.fileReview.node&&q.fileTicket===action.fileReview.fileTicket))return target.w
}
function openFileReview(sid,data,result){
  if(!data)return
  const block=result.fileBlock
  // A blocked check has no approval token. Its UI identity must never be
  // submitted as a decision, even if another click made the file reviewable.
  const fileReview=block?{...block,blocked:true,token:JSON.stringify(['wait',result.id,block.node,block.fileTicket,block.code,block.inspectToken])}:result.fileReview
  const action={workflow:result.id,version:result.version,fileReview,
    leader:data.leader,bindingId:data.bindingId,team:data.team}
  if(fileReviewPlan(data,action))requestAction143(sid,data,action)
  else facade(sid)?.notify?.('info','计划状态已变化，请重新检查文件占用。')
}
function FileReview({sid,data,action,offer,pick}){
  const lock=useRef(false),[busy,wait]=useState(false),[error,report]=useState('')
  const [attempt,retry]=useState(0)
  const [log,showLog]=useState('')
  const r=action.fileReview
  const ids=new Set(r.owners),owners=data.projects.filter(p=>ids.has(p.run)&&p.thread)
  const sources=[...new Map((r.sources||[]).map(source=>[source.run,source])).values()],inspect=!!(r.blocked&&r.canInspect&&r.inspectToken)
  const uncertain=sources.some(s=>s.uncertain?.length)
  const origin=async source=>{
    if(!current()||lock.current)return
    try{
      await navigate(source.session,{run:source.run,fileReturn:{sid,team:data.team}})
    }catch{report('无法打开原团队会话，请确认它仍可访问。')}
  }
  const current=()=>{
    const live=activeFlow75(sid,data)
    if(live&&display43(sid,live)?.action143?.fileReview?.token===r.token)return fileReviewPlan(live,action)
  }
  const cancel=()=>{if(!lock.current&&current())pick({workflow:action.workflow})}
  const allow=async()=>{
    if(lock.current||!current())return false
    lock.current=true;wait(true);report('')
    try{
      await refresh(sid,true)
      const w=current()
      if(!w)throw Error('计划或文件等待已变化，请重新检查。')
      const result=await api('groupWorkflow',{session:sid,team:data.team,bindingId:data.bindingId,id:w.id,version:w.version,
        op:'resumePending',pendingOnly:true,confirmed:true,phase:w.focus?.phase,revision:w.focus?.revision,
        fileRecovery:true,fileNode:r.node,fileTicket:r.fileTicket,
        ...(inspect||!r.blocked)&&r.inspectToken&&{fileInspect:r.inspectToken},
        ...!r.blocked&&{fileApproval:r.token}})
      await refresh(sid,true)
      const live=activeFlow75(sid,data)
      const next=live&&display43(sid,live)?.action143
      if((result?.fileReview||result?.fileBlock)&&live?.leader===action.leader&&
         (!next||next.fileReview?.token===r.token)){
        openFileReview(sid,live,result)
        if(result.fileBlock&&current()){
          report('仍需完成上面的核对，未重新派单。')
          // DSH considers a resolved request consumed. Re-arm the check,
          // never an approval, if the same blocker is still present.
          retry(n=>n+1)
        }
        else if(!r.blocked)facade(sid)?.notify?.('info','文件或分工记录已变化，请重新核对。')
      }else if(current())report('仍在等待文件或调度条件，请重新检查。')
    }catch(e){report(e.message||'未能继续计划，请重新核对。');return false}
    finally{lock.current=false;wait(false)}
  }
  const title=inspect?'只读核对步骤 '+r.node+' 的文件？':r.blocked?'重新检查步骤 '+r.node+' 的文件占用？':
    uncertain?'确认原操作已停止，继续步骤 '+r.node+'？':'已核对文件，继续步骤 '+r.node+'？'
  const description=inspect?'只检查当前文件和旧分工记录，核对后仍需确认。':r.blocked?'核对后重新检查。满足条件时继续未开始的步骤，仍需确认时会先询问。':
    uncertain?'请确认旧工具已停止，且文件现状符合预期。仅解除所列文件的占用，不会重发旧任务。':
    '解除旧分工的文件占用，只派发未开始的步骤。保留原始记录和审批要求。'
  const label=inspect?'核对当前文件':r.blocked?'重新检查':'已核对，继续计划'
  const fallback=box('at9-links',decisionButton146('取消',cancel,'at9-link',busy),
    decisionButton146(label,allow,'at9-primary',busy))
  const decision=offer.approval?.({key:['file',r.token,attempt],title,description,allowLabel:label,
    ready:()=>!lock.current&&!!current(),allow,reject:cancel},fallback)
  return box('at26-fields',
    r.paths.length>0&&box('at9-plain','步骤 '+r.node+(r.blocked?' · ':' · 仅解除占用 · ')+r.paths.map(p=>p==='.'?'整个工作区':p).join('、')),
    r.blocked?box('at9-plain at-file-block',r.reason):
      r.inspectToken?box('at9-plain','已核对文件现状。请对照原分工确认已保留需要的改动。继续仅解除所列文件占用，不会重跑原分工。'):
      box('at9-plain',r.count+' 项旧分工已中断。'+r.actions+' 次工具调用已结束，实际修改仍需核对。请先查看原执行记录和当前文件。'),
    !sources.length&&!r.blocked&&owners.length<r.count&&box('at9-subtle','部分旧分工在其他会话中，请先核对相关记录。'),
    ...sources.map(source=>h('div',{key:'source:'+source.run,className:'at149-source'},
      box('at9-links',h('strong',null,source.session===sid?'本会话':source.title||'原团队会话'),
        source.name&&span('at9-subtle',source.name),
        source.run&&span('at9-subtle','分工 #'+source.run.slice(0,8)),
        source.updated&&span('at9-subtle',new Date(source.updated).toLocaleString()),
        source.session!==sid&&btn('查看原会话',()=>origin(source),'at9-link at149-origin',busy)),
      !!source.uncertain?.length&&box('at9-plain at-file-operation',
        box('at9-subtle','原分工已中断。'+(source.paths?.includes('.')?'曾申请整个工作区。':'')+'无法从记录确认这些工具改过哪些文件。'),
        ...source.uncertain.map(op=>h('div',{key:op.id},
          op.name+' · '+op.state+(op.started?' · '+new Date(op.started).toLocaleString():'')+' · #'+op.id)),
        source.uncertainCount>source.uncertain.length&&box('at9-subtle','共 '+source.uncertainCount+' 条异常，显示最后 '+source.uncertain.length+' 条。')),
      ...[['待核对',r.blocked&&source.required],['已读取',!source.versions?.length&&source.checked],['路径不存在',source.missing],['合并冲突',source.conflicts]]
        .filter(([,list])=>list?.length).map(([kind,list])=>h('div',{key:kind,className:'at9-plain'},kind+' · '+list.join('、'))),
      ...(source.versions||[]).map(f=>h('div',{key:'version:'+f.name,className:'at9-plain'},
        '已读取 · '+f.name+' · '+f.size.toLocaleString()+' 字节 · 修改于 '+new Date(f.mtime).toLocaleString())))),
    r.inspectToken&&!r.blocked&&box('at9-subtle','文件可读不代表旧写入成功。若文件缺失或存在冲突，请先确认实际结果。'),
    ...owners.map(p=>h('div',{key:p.run},box('at9-links',
      h('strong',null,p.name||'原分工'),btn(log===p.run?'收起执行日志':'查看执行日志',()=>showLog(log===p.run?'':p.run),'at9-link at-file-log'),
      btn('查看成员会话',async()=>{try{await viewRun(sid,p)}catch{report('无法打开原分工，请核对执行日志。')}},'at9-link')),
      log===p.run&&h(RunLog143,{sid,data,p}))),
    !decision&&box('at9-subtle',description),error&&box('at9-error',error),offer(decision||fallback))
}
function ActionBody143({sid,data,item,later,pick,useAccess,answerRef,offer,done,configure,continuation}){
  const {project:p,plan,work,delivery,choice,notice,clarify,follow}=item
  const [error,report]=useState('')
  const [confirming,select]=useState(null)
  const controls=owner=>item.approval||p?.status==='approval'||p?.workflow?offer:runOffer146(offer,owner,confirming,select)
  const manage=(run,op,version)=>pick({run,command:op?{run,op,version}:null})
  const original=async row=>{
    try{await viewRun(sid,row);later()}catch{report('当前无法打开成员会话，请刷新后再试。')}
  }
  if(item.fileReview)return h(FileReview,{sid,data,action:item.fileReview,offer,pick})
  if(item.create||plan)return box('at26-fields',
    error&&box('at9-error',error),
    h(WorkflowPanel,{key:plan?.id||'create',sid,data,dialog:true,answerRef,offer,done,continuation,chain:plan?{workflow:plan}:undefined,
      origin:item.origin,configure,adjust:item.adjust,sources:item.create?progressIndex(data).chains.flatMap(c=>
        !item.origin||c.key===item.origin.key?c.sources||[]:[]):[],
      onSaved:workflow=>pick({workflow}),manage,openSource:original}))
  if(item.summaryKey||item.deliveryKey)return h(DeliveryDecision143,{sid,data,offer,summaryKey:item.summaryKey,
    deliveryKey:item.deliveryKey,useAccess,onDone:later})
  if(work)return h(WorkControls,{sid,data,offer:controls('work'),anchor:work.anchor,inline:work.confirmation&&work.scope==='writes'})
  if(choice)return h(ResolveRequirement135,{sid,data,offer,q:choice})
  if(notice)return h(WorkNotice1201,{sid,data,offer,source:notice})
  if(clarify)return h(TaskContract93,{sid,data,item:clarify,dialog:true,onDraft:later})
  if(follow)return h(Followup62,{sid,data,offer,index:teamRounds37(data),item:follow})
  if(delivery)return h(DeliveryClose80,{sid,data,offer,round:delivery})
  if(item.member)return offer(btn('定位原问题并补充',()=>{later();locate43(sid,data,item.member.key)},'at9-action'))
  if(item.denial){
    const {tool,ts}=item.denial
    const dismiss=async()=>{
      try{
        await api('dismissDispatchAlert',{session:sid,team:data.team,bindingId:data.bindingId,leader:data.leader,tool,ts})
        await refresh(sid,true)
      }catch(e){report(e.message||'未能关闭提醒，请刷新后重试。')}
    }
    return offer(box('at26-fields',box('at9-plain',item.denial.reason),
      box('at9-links',item.denial.canGrant&&data.canGrant&&!data.sessionGrant&&
      h(SessionGrant143,{sid,data,denial:item.denial}),
      item.denial.code==='interruptedFile'&&btn('查看任务记录',()=>openPanel(sid,{taskList:{}}),'at9-link'),
      btn('关闭提醒',dismiss,'at9-action at143-dismiss'),error&&box('at9-error',error))))
  }
  if(!p)return null
  if(item.check)return box('at26-fields',error&&box('at9-error',error),
    h(RecoveryDetails143,{sid,data,p}),
    h(BlockedOptions143,{sid,data,p,answerRef,offer}),
    p.sessionId&&btn('查看成员会话',()=>original(p),'at9-link'))
  const failure=!item.command&&!item.approval&&(['failed','interrupted','blocked','cancelled','rejected'].includes(p.status)||p.receipt?.state==='unconfirmed')
  const hold=data.workControls?.find(c=>c.anchor===p.anchor||c.allRuns?.includes(p.run))
  return box('at26-fields',error&&box('at9-error',error),
    p.status==='approval'&&h(TaskView,{sid,data,offer,project:p,approvalOnly:true}),
    failure&&h(ExecutionRecovery143,{sid,data,offer:controls('branch'),p,later,answerRef}),
    !failure&&p.quality&&h(QualityReview,{sid,data,offer:controls('quality'),p}),
    !p.receipt&&item.title==='执行即将超时'&&deadlineAction(sid,data,p,true,offer),
    !failure&&(!item.approval||p.receipt?.paused)&&p.receipt&&h(GroupControls,{sid,data,offer:controls('branch'),p,command:item.command}),
    hold&&(!item.approval||hold.mode!=='release')&&h(WorkControls,{sid,data,offer:controls('work'),anchor:hold.anchor}),
    !failure&&item.id==='manage:'+p.run&&p.execution?.monitor&&h(WorkerLog,{sid,data,p}),
    item.id==='manage:'+p.run&&h(ProjectReferences,{sid,data,run:p.run}),
    !item.approval&&p.compact?.allowed&&h(ExecutionDetails,{sid,data,p,offer:controls('compact')}),
    p.sessionId&&btn('查看成员会话',()=>original(p),'at9-link'),
    !item.approval&&p.workflow&&btn('处理所属计划',()=>pick({workflow:p.workflow}),'at9-link'))
}

function useChatSeat143(sid,card,summary,explicit){
  const [seat]=useState(()=>document.createElement('div'))
  const locate=()=>seat.scrollIntoView({block:'start',behavior:'instant'})
  // Mount the reading surface in this room's transcript only. A native
  // history refresh may replace the flow without remounting the composer.
  onLayout(()=>{
    const host=card.current?.closest('[data-conversation-content]')
    const port=card.current?.closest('[data-conversation-scroll]')||host?.querySelector('[data-conversation-scroll]')
    if(!host||!port)return
    let column
    const attach=()=>{
      if(host.dataset.conversationSession!==sid){seat.remove();return}
      const flow=port.querySelector('[data-chat-flow]')
      const composer=card.current?.closest('[data-composer-seat]')
      if(flow&&flow.closest('[data-conversation-content]')===host){
        if(column!==flow){
          observer.disconnect()
          observer.observe(port,{childList:true})
          observer.observe(flow,{childList:true})
          column=flow
        }
        // Normal messages can be appended while a decision is pending.
        // Preserve a stable order without monitoring message text changes.
        const before=summary?flow.querySelector(':scope > .at143-transcript'):null
        if(seat.parentNode!==flow||seat.nextElementSibling!==before)flow.insertBefore(seat,before)
      }else if(composer?.parentNode===port){
        const before=summary&&composer.previousElementSibling?.classList.contains('at143-transcript')?composer.previousElementSibling:composer
        if(seat.nextSibling!==before)port.insertBefore(seat,before)
      }
    }
    seat.className=summary?'at9 at143-plan-summary notranslate':'at143-transcript'
    const observer=new MutationObserver(attach)
    observer.observe(port,{childList:true})
    attach()
    // DSH overlays its sticky composer on the scroll area. Account for
    // the actual covered height on narrow windows and with pasted images.
    const footer=card.current?.closest('[data-composer-seat]')
    const resize=footer&&typeof ResizeObserver!=='undefined'?new ResizeObserver(()=>{
      const height=Math.max(0,port.getBoundingClientRect().bottom-footer.getBoundingClientRect().top)
      seat.style.setProperty('--at143-covered',Math.ceil(height)+'px')
    }):null
    resize?.observe(footer)
    const frame=explicit?requestAnimationFrame(locate):0
    return ()=>{cancelAnimationFrame(frame);resize?.disconnect();observer.disconnect();seat.remove()}
  },[sid,seat,summary])
  return {seat,locate}
}

function DispatchDialog({renderFactorySlot,sid,data,item,later,pick,useAccess,items,next,index,count,configure,explicit,resumeAction,continuation,paused}){
  // This slot lives immediately above the native composer. Do not take
  // focus, trap the keyboard or block a user who is still writing.
  const answerRef=useRef(null),card=useRef(null),answering=useRef(false)
  const [details,showDetails]=useState(false)
  const {seat,locate}=useChatSeat143(sid,card,false,explicit)
  const hidden=paused?{hidden:true,style:{display:'none'}}:null
  onLayout(()=>{
    if(!resumeAction)return
    const frame=requestAnimationFrame(locate)
    return ()=>cancelAnimationFrame(frame)
  },[resumeAction])
  const [slot]=useState(()=>{
    const element=document.createElement('div')
    element.className='at143-options'
    return element
  })
  // The same versioned handlers own both surfaces. Only actual decisions
  // are portalled back into the composer, never a report or an editor.
  const offer=node=>node?createPortal(decisionContent146(node),slot):null
  offer.dialog=true
  // The host owns button layout, keyboard handling and in-flight submission.
  // Only binary decisions use its approval factory. Never publish a second
  // request through the model's question channel or grant a remembered denial.
  if(typeof renderFactorySlot==='function'){
    offer.approval=({key,allow,reject,ready,inline,...copy},fallback)=>{
      const canAnswer=()=>!answering.current&&!paused&&card.current?.isConnected&&!card.current.hidden&&
        !nativeComposer144(sid)&&!!activeFlow75(sid,data)?.canPost&&ready()
      // A reversible inbox dismissal uses the same active-seat guard and
      // sibling exclusion, without creating a host permission request.
      if(inline)return decisionContent146(inline(()=>canAnswer()&&allow()))
      const answer=async fn=>{
        if(!canAnswer())throw Error('审批已变化，请核对最新状态。')
        answering.current=true
        try{
          if(await fn()===false)throw Error('审批未完成，请核对最新状态。')
        }finally{answering.current=false}
      }
      const alternate=decisionContent146(fallback)
      const props={requestKey:JSON.stringify(['team',sid,item.id,key]),...copy,canAnswer,
        onAllow:()=>answer(allow),onReject:()=>answer(reject||later)}
      // Older hosts may lack this factory even when they expose other slots.
      if(paused)return alternate
      try{return renderFactorySlot('conversation.approval.card',props,{fallback:alternate})??alternate}
      catch{return alternate}
    }
  }
  const done=()=>pick(null)
  const focus=item.plan?.focus
  const step=focus?.following&&!item.plan.draft.length&&!item.plan.held
  const archive=item.archiveOnly&&step&&focus.accepted&&!focus.next?.length&&!focus.returning&&
    item.plan.state==='done'&&!item.adjust&&!item.fileReview
  const inspect=()=>{
    if(!archive)return locate()
    showDetails(!details)
    if(!details)requestAnimationFrame(locate)
  }
  const title=item.create||item.fileReview?item.title:item.choice?'请选择归属':!item.plan?item.title:
    item.plan.draft.length?'确认分工':step&&focus.accepted?(focus.next?.length?'推进步骤':'完成计划'):
    step&&focus.ready?'验收交付':'处理步骤'
  const grant=data.workspaceId&&(item.alert||item.approval||item.work||item.plan&&!data.groupDelegate)
  if(item.create){
    const author=h('article',{...hidden,className:'at9 at143-chat-review at144-author at26-fields notranslate',
      lang:'zh-CN',translate:'no','aria-label':title},
      box('at9-row at144-title',h('strong',{className:'at9-fill'},title),
        btn('取消',done,'at9-link at144-close')),
      h(ActionBody143,{sid,data,item,later,pick,useAccess,answerRef,offer:node=>node,done,configure}))
    return h(React.Fragment,null,h('span',{ref:card,hidden:true}),createPortal(author,seat))
  }
  return h(React.Fragment,null,
    createPortal(h('article',{...hidden,className:'at9 at143-chat-review at26-fields notranslate',lang:'zh-CN',translate:'no','aria-label':item.title,
      'data-archive-folded':archive&&!details||undefined},
      box('at9-row',h('strong',{className:'at9-fill'},item.title),item.label&&span('at9-subtle',item.label)),
      item.questions?h('ol',null,...item.questions.map(q=>h('li',{key:q.id},q.ask?.reason||q.clarify?.intent?.question||q.task))):
        !item.plan&&item.task&&!['blocked','failed','interrupted'].includes(item.project?.status)&&box('at9-plain',item.ask?.reason||item.task),
      h(ActionBody143,{sid,data,item,later,pick,useAccess,answerRef,offer,done,continuation}),
      item.alert&&box('at9-subtle','未派发的请求不会自动重放。处理后请让负责人继续原任务。')),seat),
    h('section',{...hidden,ref:card,className:'at143-approval','aria-label':title,
    'data-team-controls':TeamButton146!=='button'?'dsh':undefined,
    'data-archive':archive||undefined,
    onClickCapture:archive?e=>{if(e.target.closest('.at143-step-back'))showDetails(true)}:undefined,
    'data-warning':!!(item.alert||item.denial||item.summaryKey||item.deliveryKey||item.title==='执行即将超时'),
    'data-step-choice':step||undefined,'data-topic':item.approval?'approval':item.plan?'plan':item.work?'hold':'other',
    onKeyDown:e=>{
      if(e.key==='Escape'&&!e.defaultPrevented&&!e.isComposing&&e.target.tagName!=='SELECT'&&!e.target.closest('dialog')){
        e.stopPropagation();e.preventDefault();later()
      }
    }},
    box('at143-head',
      h('strong',{className:'at9-fill','aria-live':'polite'},
        archive?h('span',{className:'at143-title',title:item.plan.goal},'待归档 · '+item.plan.goal):span('at143-title',title),
        step&&span('at143-back-title','回退到上一步？')),
      h(TeamButton146,{type:'button',className:'at9-link at143-locate',onClick:inspect,
        'aria-expanded':archive?details:undefined},archive&&details?'收起详情':'查看详情'),
      next&&decisionButton146((index?index+' / '+count+' · 下一项':'待处理 · '+count),next,'at9-link at143-next'),
      grant&&decisionButton146('团队设置',configure,'at9-link at143-settings'),
      decisionButton146('稍后处理',later,'at9-link at143-later')),
    h('div',{className:'at143-body',tabIndex:0,role:'group','aria-label':'处理选项'},
      count>1&&h('select',{'aria-label':'选择待处理事项',className:'at143-choose',value:index?item.id:'',
        onChange:e=>e.target.value&&pick({id:e.target.value})},
        !index&&h('option',{value:''},'选择待处理事项'),
        ...items.map((entry,i)=>h('option',{key:entry.id,value:entry.id},
          [i+1,entry.plan?entry.title+' · '+entry.plan.goal.slice(0,30):entry.title,
            entry.ask?.reason?.slice(0,30)||entry.clarify?.text?.slice(0,30)||entry.project?.name].filter(Boolean).join(' · ')))),
      h('div',{ref:node=>{if(node&&slot.parentNode!==node)node.appendChild(slot)}})),
    data.canPost&&!item.fileReview&&!item.command&&!item.approval&&(item.plan||item.project||item.clarify||item.ask)&&
      h(RecoveryFooter143,{sid,data,item,later,answerRef,offer,useAccess,renderFactorySlot,paused})))
}

// A denied tool call has no approval slot to consume. Save a preference
// for subsequent delegations only. Never replay the failed call.
function SessionGrant143({sid,data,denial}){
  const lock=useRef(false)
  const [busy,wait]=useState(false),[error,report]=useState('')
  const change=async()=>{
    if(lock.current)return
    const params={session:sid,bindingId:data.bindingId,team:data.team,workspaceId:data.workspaceId}
    const stillCurrent=()=>{
      const live=activeFlow75(sid,data)
      return live?.canPost&&!nativeComposer144(sid)&&live.leader===data.leader&&live.workspaceId===data.workspaceId&&
        live.canGrant&&!live.sessionGrant&&live.dispatchAlerts?.some(a=>
          a.canGrant&&a.tool===denial.tool&&a.ts===denial.ts)
    }
    lock.current=true;wait(true);report('')
    try{
      const stale='当前会话或授权已变化，请核对后重试。'
      if(!stillCurrent())throw Error(stale)
      const before=await api('teamSettings',{...params,op:'status'})
      if(!before.version||before.sessionGrant!==false||!stillCurrent())throw Error(stale)
      const input={...params,version:before.version,scope:'session',patch:{sessionGrant:true}}
      const preview=await api('teamSettings',{...input,op:'preview'})
      if(!stillCurrent()||preview.sessionGrant!==true||preview.version!==before.version)throw Error(stale)
      const saved=await api('teamSettings',{...input,op:'save',confirmation:preview.confirmation,confirmed:true})
      if(saved.sessionGrant!==true)throw Error(stale)
    }catch(e){report(e.message||'授权未能保存，请核对后重试。')}
    finally{try{await refresh(sid,true)}finally{lock.current=false;wait(false)}}
  }
  return box('at143-choices',
    h(TeamButton146,{type:'button',variant:'outline',size:'sm',className:'at143-option at143-session',
      title:'只允许本会话后续普通委派，保留交付审批和单独确认。不会重放未派发的请求。',
      disabled:busy,onClick:change},'本会话默认允许'),
    error&&box('at9-error',error))
}
