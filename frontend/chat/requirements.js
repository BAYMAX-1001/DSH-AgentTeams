// Deep history is already in the authorized group snapshot. Mount just one
// page and keep the host transcript, its scroll position and draft intact.
function HistoryContext142({data,record,content}){
  const size=24,body=React.useRef(null)
  const [first,choose]=useState(null)
  const {items,positions}=React.useMemo(()=>{
    const index=teamRounds37(data),items=[],positions=new Map()
    for(const item of data.group){
      if(!item.key||item.deleted||index.messages.get(item.key)!==item)continue
      positions.set(item.key,items.length)
      items.push(item)
    }
    return {items,positions}
  },[data])
  const target=positions.get(record.key)??0
  const start=positions.get(first)??target
  const page=Math.floor(start/size),pages=Math.ceil(items.length/size)
  const go=n=>choose(items[n*size]?.key??null)
  onLayout(()=>{
    const el=body.current,mark=el?.querySelector('[data-history-target]')
    if(el)el.scrollTop=mark?mark.getBoundingClientRect().top-el.getBoundingClientRect().top+el.scrollTop:0
  },[page,record.key,first,target])
  return h(React.Fragment,null,
    box('at9-row',
      h('button',{type:'button',className:'at9-link at142-prev',disabled:page===0,onClick:()=>go(page-1)},'上一页'),
      h('select',{'aria-label':'历史消息页码',value:page,onChange:e=>go(Number(e.target.value))},
        Array.from({length:pages},(_,n)=>h('option',{key:n,value:n},(n+1)+' / '+pages))),
      h('button',{type:'button',className:'at9-link at142-next',disabled:page+1>=pages,onClick:()=>go(page+1)},'下一页'),
      btn('回到定位消息',()=>{choose(null);if(first===null&&body.current)body.current.scrollTop=body.current.querySelector('[data-history-target]')?.offsetTop||0},'at9-link at142-target')),
    h('div',{className:'at142-body',ref:body},items.slice(page*size,page*size+size).map(item=>
      h('div',{key:item.key,'data-history-target':item===record?'':undefined},content(item)))))
}
function FlowRecord75({sid,data,record,preview,actions}){
  const [marked,mark]=useState(true)
  useEffect(()=>{
    mark(true)
    const timer=setTimeout(()=>mark(false),1900)
    return ()=>clearTimeout(timer)
  },[preview])
  const message=messageText(record)
  if(preview.windowed||preview.loading){
    const index=teamRounds37(data),round=index.owners.get(record.key)
    const related=round?[round.prompt,...(round.answers58||[]),...(index.feeds.get(round.anchor)?.items||[])]:[]
    const seen=new Set([record.key]),others=[]
    for(const m of related){
      if(!m||m.deleted||seen.has(m.key)||index.messages.get(m.key)!==m||index.owners.get(m.key)!==round)continue
      seen.add(m.key)
      others.push(m)
    }
    others.sort((a,b)=>a.time-b.time)
    const content=m=>h('div',{className:'at142-text',key:m.key},
      box('at9-subtle',m.name|| (m.mine?'我':'团队成员'),m.time?' · '+format(m.time):''),
      box('at9-plain',messageText(m)),m.media?.length?h(DeliveryFiles,{sid,data,item:m}):null)
    if(preview.context)return h('section',{className:'at75-linked at142-history','data-history-key':record.key,
      'data-history-state':'context'},box('at9-row',h('strong',null,'历史原文 · 完整上下文'),
        h(GroupMenu,{sid,data,native:true,item:record}),actions),
      h(HistoryContext142,{key:record.key,data,record,content}))
    return h('section',{className:'at75-linked at142-history','data-history-key':record.key,
      'data-history-state':preview.loading?'loading':'window'},
      box('at9-row',h('strong',null,preview.loading?'正在定位原位置 · 历史原文':'历史原文 · 单轮查看'),
        !preview.loading&&h(GroupMenu,{sid,data,native:true,item:record}),actions),
      h('div',{className:'at142-body'},content(record),
        !preview.loading&&others.length>0&&h('details',null,h('summary',null,'本轮其他消息 · '+others.length),others.map(content))))
  }
  return h('section',{className:'at75-linked',
    'data-group-message':record.key,'data-at43c-focus':marked?'':undefined},
    box('at9-row',h('strong',null,preview.sidebar?'侧栏计划记录':'原消息未加载 · 群聊记录'),
      span('at9-ell',record.name),h(GroupMenu,{sid,data,native:true,item:record}),actions),
    h('details',{style:{maxHeight:'22vh',overflow:'auto'}},
      h('summary',null,roundExcerpt37(message)),
      box('at9-plain',message),h(DeliveryFiles,{sid,data,item:record})))
}
const followingStep=w=>w.focus?.following&&!w.archived&&w.focus.notice!=='已归档'&&w.held!=='本次工作已停止'
function advanceHint(w,brief=false){
  const next=w.focus.next||[]
  if(!next.length)return w.state==='done'?'在主会话说「进行归档」。':'暂无可推进的步骤，请核对计划依赖。'
  // A stage name or action kind may identify more than one branch.
  // In that case show the exact commands accepted by the scheduler.
  const commands=next.map(n=>{
    if(next.length===1){
      const kinds=w.tasks.filter(t=>phaseOf(t)===n.id).map(t=>t.kind)
      const action=['开发','测试','归档','修复','验收','需求确认'].find(s=>n.name?.includes(s))||
        ({develop:'开发',verify:'测试',fix:'修复',review:'验收'})[kinds[0]]
      if(action)return (action==='归档'?'进行':'开始')+action
    }
    return '进入步骤 '+n.id
  })
  if(brief&&next.length>1)return '有 '+next.length+' 个可选步骤，请查看步骤并选择下一项。'
  return '在主会话说「'+commands.join('」或「')+'」。'
}
const followHint='补充要求时请指明任务。询问进度不会重新执行。'
// Only the last real answer to this exact question owns the action. Never
// choose the nearest question when a late receipt arrives on another turn.
function questionAction(sid,data,item,origin){
  if(!origin||origin.deleted||origin.edited||origin.followup||item.deleted||item.edited||
    item.originKey!==origin.key||item.replyTo||teamRounds37(data).tails.get(item.key)?.tail!==item.key)return null
  const source=origin.key
  const matches=data.workflows?.filter(w=>followingStep(w)&&(
    w.focus.feedback?.source===source||
    w.focus.changes?.some(c=>c.from===w.focus.phase&&c.sourceKey===source)||
    w.turns?.some(q=>q.phase===w.focus.phase&&q.source===source&&q.proposal)))
  if(matches?.length!==1||!data.canPost||!data.bindingId||data.sessionId!==sid)return null
  const [w]=matches,f=w.focus
  const included=f.changes?.find(c=>c.from===f.phase&&c.sourceKey===source)
  const feedback=f.feedback?.source===source?f.feedback:null
  const active=!w.held&&!w.draft?.length
  const choice=active&&stepDecision(w,feedback?null:source)
  if(choice)return h(IncludeStepQuestion,{sid,data,w,source:choice.source,decision:true,chat:true,
    key:JSON.stringify([sid,data.bindingId,w.id,f.phase,f.revision,choice.source])})
  if(included||feedback){
    if(included&&!feedback&&data.requirementChoices?.some(q=>q.source===source))return null
    const target=active&&feedback?.target&&f.accepted&&f.next?.find(n=>n.id===feedback.target)
    const impact=included?.impact?.filter(id=>id!==f.phase).map(id=>f.next?.find(n=>n.id===id)?.name||id)
    const record=included&&w.requirements?.changes?.find(c=>c.seq===included.seq&&c.sourceKey===source)
    const revised=record?.items?.some(x=>x.state&&x.state!=='current')&&typeof changeReceipt139==='function'&&changeReceipt139(record,w)
    if(revised)return box('at9 at62-follow at130-step-receipt',revised.label+' · '+f.stage,revised.follow&&span('',revised.follow))
    return box('at9 at62-follow at130-step-receipt',included?'已纳入本步 · '+f.stage+(f.accepted?' · 已验收':' · 请核对最新交付'):feedback.notice,
      included?.items?.length>1&&span('',included.items.length+' 项要求'),
      included?.before&&included?.after&&span('',included.before+' → '+included.after),
      included?.edits&&span('',included.edits.map(e=>e.before+' → '+e.after).join('、')),
      !!impact?.length&&span('','影响后续步骤 · '+impact.join('、')),
      (target||included&&w.canLinkTurns&&!w.archived)&&h(StepReceiptAction,{sid,data,w,source,target,
        key:JSON.stringify([sid,data.bindingId,w.id,f.phase,source,w.version,f.stamp,target?.id])}))
  }
  if(w.held||w.draft?.length||!w.turns?.some(q=>q.proposal&&q.phase===f.phase&&q.source===source))return null
  return h(IncludeStepQuestion,{sid,data,w,source,key:JSON.stringify([sid,data.bindingId,w.id,f.phase,source])})
}
function StepReceiptAction({sid,data,w,source,target}){
  const [confirm,ask]=useState(false),[busy,wait]=useState(false),[error,report]=useState('')
  const lock=useRef(false)
  const {phase,revision,stamp}=w.focus
  const submit=async()=>{
    if(lock.current)return
    lock.current=true;wait(true);report('')
    try{
      await api('groupWorkflow',{session:sid,team:data.team,bindingId:data.bindingId,id:w.id,version:w.version,
        phase,revision,stamp,confirmed:true,...(target?{op:'advanceStep',target:target.id,source}:{op:'unlinkTurn',source})})
      await refresh(sid,true)
    }catch(e){report(e.message||'步骤已变化，请刷新后核对。');refresh(sid,true)}
    finally{lock.current=false;wait(false);ask(false)}
  }
  return box('at9-links',
    target?btn('进入'+target.name,submit,'at9-link',busy):
      confirm?box('at9-links',span('','保留原消息与已执行的操作，重新核对变更影响。'),
        btn('取消',()=>ask(false),'at9-link',busy),btn('确认移出',submit,'at9-action',busy)):
        btn('移出本步',()=>ask(true),'at9-link',busy),
    error&&span('at9-error',error))
}
function stepDecision(w,source){
  return w.turns?.find(q=>q.decision&&q.proposal&&q.phase===w.focus.phase&&(!source||q.source===source))
}
function IncludeStepQuestion({sid,data,w,source,decision=false,chat=false,offer=node=>node}){
  const [busy,wait]=useState(false),[error,report]=useState('')
  const {phase,revision,stamp,stage}=w.focus
  const lock=useRef(false)
  const include=async choice=>{
    if(lock.current)return
    lock.current=true
    wait(true);report('')
    try{
      await api('groupWorkflow',{session:sid,team:data.team,bindingId:data.bindingId,op:'includeStepQuestion',
        id:w.id,version:w.version,phase,revision,stamp,source,confirmed:true,...decision&&{decision:choice}})
      await refresh(sid,true)
    }catch(e){report(e.message||'步骤已变化，请刷新后核对。');refresh(sid,true)}
    finally{lock.current=false;wait(false)}
  }
  if(decision){
    const text=data.group.find(m=>m.key===source&&m.mine&&!m.deleted&&!m.edited)?.text
    const next=w.focus.next||[]
    const name=next.length===1&&next[0].name.includes('开发')?'按新要求开发':'按新要求调整'
    return h('div',{className:'at9 at62-follow'+(chat?' at134-decision':''),role:'status'},
      h('strong',null,'「'+stage+'」改动对象待确认'),text&&span('at9-plain',text),
      span('','选择新要求后需重新验收，暂不派发。'),
      offer(btn(name,()=>include('new'),'at9-action',busy)),
      offer(btn('沿用已验收版本',()=>include('keep'),'at9-link',busy)),error&&span('at9-error',error))
  }
  return h('div',{className:'at9 at62-follow',role:'status'},
    h('strong',null,'当前计划保持原范围'),span('','纳入后需重新验收「'+stage+'」。'),
    btn('纳入本步',include,'at9-link',busy),error&&span('at9-error',error))
}
function stepReminder(sid,data,only){
  const plans=data.workflows?.filter(w=>followingStep(w)&&(!only||w.anchor===only))||[]
  if(!plans.length)return null
  if(plans.length===1)return singleReminder144(sid,data,plans[0])
  return h('details',{className:'at144-tracking'},
    h('summary',null,'正在跟进的计划 · '+plans.length),
    ...plans.map(w=>h('button',{type:'button',className:'at9-link at9-row',key:w.id,
      onClick:()=>requestAction143(sid,data,{workflow:w.id})},
      span('at9-fill at9-ell',roundExcerpt37(w.goal)),span('at9-ell',w.focus.stage),span('at9-role',w.snapshot?.label))))
}
function singleReminder144(sid,data,w){
  const f=w.focus,states=w.tasks.filter(t=>phaseOf(t)===f.phase).map(t=>workflowState(t))
  const state=['error','hold','running','wait'].map(key=>states.find(s=>s[0]===key)).find(Boolean)
  const choice=stepDecision(w)
  // The composer already names the plan and exposes Finish, or Reopen
  // after a deferral. Keep the separate reminder for any other gate.
  if(!choice&&!f.notice&&!w.held&&f.accepted&&w.snapshot?.todos?.length===1&&
    w.snapshot.todos[0].kind==='archive'&&w.snapshot.todos[0].actions?.includes('finishStep'))return null
  const label=w.held||(choice?'变更待确认':f.accepted?'已验收':f.ready?'待验收':w.draft.length?'草案待确认':state?.[1]||'等待交付')
  const title='正在跟进 · '+f.phase+' · '+f.stage
  return h('div',{className:'at9 at-step-focus notranslate',role:'status','data-step-focus':f.phase},
    box('at9-fill',box('at9-row',h('strong',{className:'at9-ell',title},title),span('at9-role',label)),
      f.notice&&box('at9-error',f.notice),
      !f.ready&&!w.held&&!choice&&w.state==='active'&&!w.snapshot?.running&&w.snapshot?.reason?
        box('at9-small',w.snapshot.reason):
      choice&&!w.held?box('at9-small','请先选择是否采用新要求。'):
        (f.accepted||!f.notice)&&box('at9-small',f.accepted?advanceHint(w,true):followHint)),
    btn(f.ready&&!f.accepted?'查看验收':'处理步骤',()=>requestAction143(sid,data,{workflow:w.id}),'at9-link'))
}
