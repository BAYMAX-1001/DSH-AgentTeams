function QuestionFilter142({sid,data,index,round,only}){
  const options=React.useMemo(()=>[...index.rounds.values()].reverse().filter(r=>!r.prompt.deleted&&!r.parent62).map(r=>
    h('option',{key:r.anchor,value:r.anchor},roundTitle86(r)+' · '+tick(r.prompt.time))),[index])
  return h('div',{className:'at9 at43c-tools notranslate'},
    h('select',{'aria-label':'筛选问题',title:only?roundTitle86(round):'筛选问题',
      value:only||'',onChange:e=>filter43(sid,data,e.target.value)},
      h('option',{value:''},'全部问题'),options))
}
function PlanSummary143({sid,root,children}){
  const {seat}=useChatSeat143(sid,root,true,false)
  return createPortal(children,seat)
}
function GroupRows({sid,root,data}){
  const [targets,render]=useState([])
  const {header}=useSeats(sid),view=useDisplay43(sid,data)
  const index=view&&teamRounds37(data),round=index?.rounds.get(view.only)
  const only=round&&!round.prompt.deleted?round.anchor:null
  const original=view?.jump?.original?view.jump.key:null
  const preview=view?.flowPreview,record=preview&&index.messages.get(preview.key)
  const loading=preview?.loading
  const navigation=(view?.flowBack||preview)&&(!view.jump?.pending||loading)&&h(React.Fragment,null,
    record&&!record.deleted&&preview.windowed&&btn(preview.context?'返回单轮':'查看完整上下文',()=>change43(sid,data,{flowPreview:{...preview,context:!preview.context}}),'at9-link at142-full'),
    record&&!record.deleted&&!preview.loading&&!preview.sidebar&&!preview.windowed&&btn('重试定位',()=>locate43(sid,data,record.key,true,view.jump),'at9-link'),
    view?.flowBack&&btn(loading?'取消定位':'返回刚才位置',()=>returnFlow75(sid,data),'at9-link at75-return'),
    h('button',{type:'button',className:'at9-link','aria-label':'关闭定位提示',
      onClick:()=>loading&&view.flowBack?returnFlow75(sid,data):change43(sid,data,{flowBack:null,flowNote:null,flowPreview:null,jump:null})},'×'))
  onLayout(()=>{
    const host=root.current?.closest('[data-conversation-content]')
    if(!view||host?.dataset.conversationSession!==sid)return
    view.flowHost=host
    return ()=>{
      if(view.flowHost!==host)return
      hoverFlowMessage(sid,data,view.hoverRun,false)
      view.flowHost=null;view.flowBack=null;view.flowPreview=null;view.flowNote=null
    }
  },[sid,root,view])
  onLayout(()=>{
    const host=root.current?.closest('[data-conversation-content]')
    // Slot registration and the first room snapshot race on reload. Watch
    // even an empty timeline so later native action slots are reconciled.
    if(view&&parts.timeline!==false&&host?.dataset.conversationSession===sid){
      try{
        const stop=watchFilter43(host,sid,data,only,original,ctx.uiConversation?.binding?.(sid)?.target?.('chat'))
        view.filterWatch=stop
        return ()=>{stop();if(view.filterWatch===stop)view.filterWatch=null}
      }
      catch{parts.timeline=false}
    }
  },[sid,root,view])
  onLayout(()=>{view?.filterWatch?.update(data,only,original)},[view,data,only,original])
  onLayout(()=>{
    const host=root.current?.closest('[data-conversation-content]')
    if(view?.jump&&host?.dataset.conversationSession===sid)return jump43(host,sid,data,view.jump)
  },[sid,root,view?.jump])
  useEffect(()=>()=>{
    if(view){view.only=null;view.jump=null;view.reveal=null;view.folds.clear();view.openRuns?.clear()}
  },[view])
  useEffect(()=>{
    const host=root.current?.closest('[data-conversation-content]')
    if(!host||host.dataset.conversationSession!==sid||!ctx.sessions.binding(sid))return
    const chat=ctx.uiConversation?.binding?.(sid)?.target?.('chat')
    if(chat)return watchGroupRows(host,sid,chat,render)
  },[sid,root])
  // A new conversation has no header. Never fall back to a separate row above the composer.
  const selected=preview?.windowed&&record&&!record.deleted&&index.rounds.get(preview.filter)
  const controls=header&&index?.rounds.size>0&&h(QuestionFilter142,{sid,data,index,round:selected||round,only:selected?.anchor||only})
  return h(React.Fragment,null,
    controls&&createPortal(controls,header),
    view&&data.workflows?.length>0&&h(PlanSummary143,{sid,root},
      stepReminder(sid,data,only),!only&&standaloneStages101(sid,data,index)),
    navigation&&h('div',{className:'at9 at43c-only at75-back',role:'status'},
      record&&!record.deleted&&(!preview.loading||index.rounds.size>400)?h(FlowRecord75,{sid,data,record,preview,key:record.key,actions:navigation}):
        h(React.Fragment,null,span('at9-ell',loading?'正在查找历史消息…'+
          (record&&!record.deleted&&record.text?'「'+roundExcerpt37(record.text)+'」':''):
          preview?'原消息已移除或不可用':view.flowNote||'已定位主会话消息'),navigation)),
    view&&h(LateResults58,{key:'late:'+view.scope,sid,data,index}),
    view&&parallel86(sid,data,index,only),
    view&&h(LeaderRows55,{key:view.scope,sid,root,data,only}),
    only&&h('div',{className:'at43c-only',role:'status'},span('at9-ell','只看「'+roundTitle86(round)+'」'),
      btn('显示全部',()=>filter43(sid,data,null),'at9-link at43c-clear')),
    targets.map(([id,{seat,anchor}])=>createPortal(anchor?
      h(GroupReceipt,{sid,data,anchor}):h(NativeGroupActions,{sid,messageId:id,mine:true}),seat,id)))
}
// When a user is reading one question, another one may still need input.
// Jump to its real prompt without implicitly expanding or filtering it.
function parallel86(sid,data,index,only){
  const active=[]
  for(const r of index.rounds.values()){
    if(!r.projects.length&&!index.plans.has(r.anchor))continue
    if(r.parent62||r.prompt.deleted||index.owners.get(r.prompt.key)!==r)continue
    const jobs=r.projects.filter(p=>index.runs.get(p.run)===p&&!p.receipt?.nextRun&&!p.execution?.leaderReview?.nextRun&&
      !['replaced','stopped'].includes(p.receipt?.state))
    const plan=index.plans.get(r.anchor)
    const pending=jobs.filter(p=>['queued','running','recovering','approval'].includes(p.status))
    const waiting=jobs.some(p=>['pending','sent'].includes(p.dispatchState))
    const approval=jobs.some(p=>p.status==='approval')
    const held=pending.some(p=>p.receipt?.paused||p.receipt?.state==='paused')
    const issue=jobs.some(runIssue86)
    const planning=plan?.state==='active'||plan?.draft?.length
    if(!(pending.length||waiting||planning||only&&issue&&r.anchor!==only))continue
    const status=approval?'待审批':issue?'需处理':held?'已暂停':plan?.draft?.length?'待确认':
      pending.length&&pending.every(p=>p.status==='queued')?'排队中':pending.length||planning?'进行中':'待汇总'
    active.push({r,issue,status})
  }
  if(active.length<2&&(!only||!active.length||active[0].r.anchor===only))return null
  return h('div',{className:'at86-parallel',role:'navigation','aria-label':'并行问题'},
    h('strong',null,active.length+' 项任务'),
    ...active.map(({r,issue,status})=>h('button',{key:r.anchor,type:'button',className:'at9-link',
      'data-at86-anchor':r.anchor,'data-attention':issue,'aria-current':r.anchor===only?'true':undefined,
      title:'定位原问题 · '+roundTitle86(r),onClick:()=>locate43(sid,data,r.prompt.key)},
      span('',status),span('at9-ell',roundTitle86(r)))))
}
