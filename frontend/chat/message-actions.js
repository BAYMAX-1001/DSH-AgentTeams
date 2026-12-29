function NativeGroupActions({sid,messageId,mine}){
  // Historical pages mount many action slots at once. Reuse a live
  // team stream for the same session, without warming unrelated chats.
  const [group,enable]=useState(()=>{
    const known=streams.get(sid)?.view.data
    return scope43(sid,known)?sid:false
  }),[row,setRow]=useState(null),slot=useRef(null)
  const {data}=useRoom(group===sid?sid:null)
  const [opened,open]=useState(null)
  useEffect(()=>{
    // Existing team slots already subscribe to the session stream. Avoid
    // asking for the same identity once for each prepended history row.
    if(group===sid&&scope43(sid,streams.get(sid)?.view.data))return
    let live=true
    read(sid).then(identity=>{if(live&&identity?.kind==='team'&&identity.canPost)enable(sid)}).catch(()=>{})
    return ()=>{live=false}
  },[sid])
  useStyles(group===sid)
  const key=(mine?'u:':'a:')+messageId
  const timeline=data?.projects&&data.members&&data.group?teamRounds37(data):null
  const index=group===sid&&scope43(sid,data)?timeline:null
  const item=timeline?timeline.messages.get(key):data?.group?.find(m=>m.key===key)
  const origin=index?.owners.get(key)?.prompt
  const showFeed=!index||index.feeds.has(key)||index.plans.has(key)||item?.followup||index.rounds.get(key)?.dispatch58
  // Avoid a second React commit and a portal (including its delegated event
  // listeners) per ordinary historical row. Any later edit, attachment,
  // notice, assignment or menu interaction opts that slot back into the full path.
  const lazy=item&&index&&!item.edited&&!item.deleted&&!item.run&&!item.pin&&!item.emoji&&!item.solved&&
    data.group.length>=500&&opened!==key
  const own=mine&&item&&!item.edited&&!item.deleted
  const notice=own&&requirementNotices(sid,data,item)
  const contract=own&&origin===item&&!!(item.intent||item.scheduler||item.leaderPlan||item.leaderTasks||index.rounds.get(key)?.context93)
  const action=!mine&&item&&questionAction(sid,data,item,origin)
  const summary=!mine&&item?.originKey&&!item.deleted&&summaryByKey142(data.reviewRows,item.originKey)
  const simple=!!(lazy&&!item.formerLeader&&(mine?!showFeed&&!contract&&!data.workNotices?.length&&!notice:
    !item.deliveries?.length&&!item.dispatchCheck&&!action&&!summary))
  onLayout(()=>{
    if(group!==sid||!slot.current)return
    const container=slot.current.closest('[data-chat-flow-kind]')
    if(!container||container.closest('[data-conversation-content]')?.dataset.conversationSession!==sid)return
    if(!simple)setRow(container)
  },[sid,group,messageId,simple])
  onLayout(()=>{
    if(group!==sid||slot.current?.closest('[data-conversation-content]')?.dataset.conversationSession!==sid)return
    // An action slot may mount before the host has committed the turn.
    const st=streamFor(sid)
    // A historical slot isn't a new send. Keep normal polling, but don't
    // re-fetch the complete session just because loadThrough mounted it.
    const snapshot=st.view.data
    if(snapshot===data&&item&&scope43(sid,snapshot)&&st.display43?.jump?.pending)return
    if(mine)st.warm=Date.now()+30000
    else if(st.warm>Date.now())st.warm=Math.min(st.warm,Date.now()+5000)
    // At most one pending refresh per session even when a page inserts
    // hundreds of rows. A detached stream must not refresh a new binding.
    if(!st.nativeTimer)st.nativeTimer=setTimeout(()=>{
      st.nativeTimer=null
      if(streams.get(sid)===st)refresh(sid,true)
    },125)
  },[sid,group,messageId])
  const ready=simple||group===sid&&row?.isConnected&&row.closest('[data-conversation-content]')?.dataset.conversationSession===sid&&!!item&&data.sessionId===sid
  onLayout(()=>{
    if(!ready||mine||!item.formerLeader||!row.dataset.chatTurn)return
    const sender={id:item.agent,name:item.name,isLeader:true,avatar:data.members.find(a=>a.id===item.agent)?.avatar}
    const steps=[...row.closest('[data-conversation-content]').querySelectorAll('[data-chat-flow-kind="assistant-step"]')]
      .filter(step=>step.dataset.chatTurn===row.dataset.chatTurn&&step.dataset.chatGroupPart!=='reasoning')
    for(const step of steps){
      pastLeaders.set(step,sender)
      step.dispatchEvent(new Event('at-leader',{bubbles:true}))
    }
    return ()=>{for(const step of steps)if(pastLeaders.get(step)===sender){
      pastLeaders.delete(step)
      step.dispatchEvent(new Event('at-leader',{bubbles:true}))
    }}
  },[row,ready,mine,item?.formerLeader,item?.agent,item?.name])
  onLayout(()=>{
    if(!ready||!item.deleted&&!item.edited)return
    let target=row
    if(!mine){
      const turn=row.dataset.chatTurn
      target=[...row.closest('[data-conversation-content]')?.querySelectorAll('[data-chat-flow-kind="assistant-step"]')||[]]
        .filter(e=>e.dataset.chatTurn===turn&&e.dataset.chatGroupPart!=='reasoning').at(-1)
    }
    if(!target)return
    target.setAttribute('data-at18-hidden','')
    return ()=>target.removeAttribute('data-at18-hidden')
  },[row,key,ready,item?.version])
  if(group!==sid)return null
  return h('span',{ref:slot,className:'at9 at18-native','data-group-message':key},
    ready&&!mine&&origin&&!origin.deleted&&!item.deleted&&!item.replyTo&&h('button',{type:'button',className:'at9-link at43c-ref',
      title:roundExcerpt37(origin.text),onClick:()=>locate43(sid,data,origin.key)},'定位原问题'),
    ready&&!item.edited&&!item.deleted&&(lazy?h('span',{className:'at9 at18-tools'},
      h('button',{type:'button',className:'at18-more',title:'更多操作','aria-label':(item.mine?'我':item.name)+' 的消息操作',
        'aria-haspopup':'menu','aria-expanded':false,onClick:()=>open(key)},'•••')):
      h(GroupMenu,{sid,data,item,native:true,initialMenu:opened===key})),
    ready&&!simple&&createPortal(h(React.Fragment,null,
      item.deleted?box('at9 at9-subtle at18-removed','此消息已移除'):
        item.edited&&box('at9 at9-question at18-own',h(GroupMenu,{sid,data,item,native:true}),span('at9-prompt',item.text)),
      notice,
      !mine&&item.dispatchCheck&&h('div',{className:'at9 at144-dispatch-check',role:'status','data-dispatch-check':item.dispatchCheck.state},
        h('strong',null,item.dispatchCheck.title),h('span',null,item.dispatchCheck.detail)),
      own&&!!data.workNotices?.length&&h(WorkNotice1201,{sid,data,source:key,key}),
      contract&&h(TaskContract93,{key:JSON.stringify([sid,data.team,data.bindingId,key]),sid,data,item}),
      mine?showFeed&&h(GroupFeed,{sid,data,anchor:key}):h(TeamRound37,{sid,data,item,row},
        h(DeliveryFiles,{sid,data,item,row}),
        action,
        summary&&box('at9',h(ExecutionSummary59,{sid,data,anchor:item.originKey,answer:key})))),row))
}
for(const [role,mine] of [['user',true],['assistant',false]]){
  const name='conversation.chat.'+role+'-actions'
  hostSlot(ctx,role,{name,id:'dsh-group-'+role,order:25,inject:sid=>({sid,mine})},NativeGroupActions)
}
