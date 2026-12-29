function Dock({sid,input,session,useAccess,renderFactorySlot}){
  const {header,bar}=useSeats(sid),anchor=useRef(null)
  const root=useRef(null),dialog=useRef(null)
  const [info,update]=useState(null),[opened,show]=useState(null),[inline,setInline]=useState(null)
  const [issue,report]=useState(''),[menu,toggle]=useState(false)
  const [fileReturn,rememberReturn]=useState(null)
  const active=info?.sid===sid?info:null
  useStyles(!!active?.speaker)
  const team=teamRoot(active)?active.team:null
  const {data,error}=useRoom(team?sid:null)
  useEffect(()=>{
    if(team&&ctx.uiConversation?.binding&&ctx.uiConversation?.views?.register)
      ctx.uiConversation.binding(sid).activate(activity)
  },[team,sid])
  const people=data?.members||active?.members||[]
  const route=isWorkspace(data)?data:isWorkspace(active)?active:null
  const isTask=route?.kind==='task',task=data?.currentTask
  const canPost=mayPost(isWorkspace(data)?data:active)&&(data?.canPost??true)&&(!isTask||canFollow(data))
  const candidates=people.filter(a=>taskMember(data,a))
  useEffect(()=>{
    if(canPost&&route?.kind==='team'&&input.phase==='claimed'&&input.claim?.name?.startsWith('agentteams-')&&
      !input.claim.name.includes(':'))refresh(sid,true)
  },[sid,canPost,route?.kind,input.claim?.name])
  useEffect(()=>{
    const entry=team&&intents.get(sid)
    if(!entry)return
    const ref=entry.options.locateTask97
    if(ref&&!data)return
    intents.delete(sid)
    if(entry.until>Date.now()&&entry.options.fileReturn?.team===team)
      rememberReturn({...entry.options.fileReturn,source:sid})
    if(entry.until>Date.now())requestAnimationFrame(()=>{
      if(ref){
        if(!activeFlow75(sid,data))return
        openPanel(sid,{taskList:entry.options.taskList})
        if(!locateTask97(sid,data,ref))change43(sid,data,{flowPreview:{key:null},jump:null})
      }else openPanel(sid,entry.options)
    })
  },[team,sid,!!data])
  const projects=data?.projects||[]
  const ongoing=route?[...(data?.tasks||[]),...(route.kind==='team'?projects:[])]:projects
  const busyCount=ongoing.filter(p=>currentRun(p.status)||p.queued).length
  const awaiting=ongoing.filter(p=>p.status==='approval').length
  useEffect(()=>{
    let dead=false,stamp=0
    const load=async()=>{
      const token=++stamp
      const next=await read(sid).catch(()=>null)
      if(!dead&&token===stamp&&next)update({...next,sid})
    }
    const display=e=>{if(e.detail.session===sid)show(e.detail)}
    const fallback=e=>{if(e.detail.session===sid)setInline(prev=>e.detail.toggle&&prev?null:e.detail)}
    report('');toggle(false);show(null);setInline(null)
    load()
    // Selecting a preset does not remount the composer for a blank tab.
    const summaries=ctx.sessions.list
    const preset=()=>summaries?.getSnapshot?.()?.byId?.[sid]?.projectionValues?.agentPreset
    let selected=preset()
    const off=summaries?.subscribe?.(()=>{
      const next=preset()
      if(selected===next)return
      selected=next
      generation++;cache.delete(sid);pending.delete(sid)
      toggle(false);show(null);setInline(null);update(null)
      refresh(sid,true)
      void load()
    })
    const timer=setTimeout(load,1900)
    changes.addEventListener('profiles',load)
    changes.addEventListener('team-record',display)
    changes.addEventListener('inline',fallback)
    return ()=>{
      dead=true;clearTimeout(timer);off?.()
      changes.removeEventListener('profiles',load)
      changes.removeEventListener('team-record',display)
      changes.removeEventListener('inline',fallback)
    }
  },[sid])
  const pick=(member,mode)=>{
    try{toggle(false);if(isTask&&!taskMember(data,member))throw Error('该成员目前无法接收补充。');mention(sid,team,member,mode);report('')}catch(e){report(e.message)}
  }
  // Identity refreshes return a new object even for the same sender. A
  // changed draft or history page must not remount every old sender badge.
  const speaker=active?.speaker
  const author=speaker&&active.members?.find(a=>a.id===speaker.id)
  const canMention=!!(canPost&&author?.enabled)
  const onMention=useRef(null)
  onLayout(()=>{onMention.current=canMention?()=>pick(author):null})
  onLayout(()=>{
    if(!speaker)return
    const host=root.current?.closest('[data-conversation-content]')
    if(!host||host.dataset.conversationSession!==sid)return
    return decorate(host,speaker,canMention?()=>onMention.current?.():null,team)
  },[sid,team,speaker?.id,speaker?.name,speaker?.avatar,speaker?.channel,speaker?.isLeader,canMention])
  useEffect(()=>{
    if(opened?.session===sid&&dialog.current&&!dialog.current.open)dialog.current.showModal()
  },[opened,sid,team])
  // Pasted and full-width mentions still use the native command chip.
  useEffect(()=>{
    if(!canPost||input.phase!=='plain'||input.occurrences?.some(o=>!isPicture(o)))return
    const draft=input.draft.trimStart()
    if(supplementTag.test(draft)){
      const recovered=restoreSupplement({members:people},draft)
      const start=input.draft.length-draft.length
      facade(sid)?.beginCommand(recovered,{start,end:start+recovered.token.trimEnd().length,draftRev:input.draftRev})
      return
    }
    const member=addressed(draft,candidates)
    if(!member?.enabled)return
    const end=member.name.length+1
    if(draft.length===end||people.some(a=>a.name!==member.name&&a.name.startsWith(draft.slice(1))))return
    facade(sid)?.beginCommand(claim(sid,team,member),{start:input.draft.length-draft.length,end:input.draft.length-draft.length+end,draftRev:input.draftRev})
  },[active,canPost,input.draftRev,input.phase])
  if(!active?.speaker)return null
  const close=()=>{show(null);if(team)refresh(sid,true)}
  const launch=fn=>id=>{close();return fn(id)}
  const toSide=options=>{
    try{toggle(false);report('');openPanel(sid,options)}catch(e){report(e.message)}
  }
  const isClaim=input.claim?.name?.startsWith('agentteams-')
  const selected=isClaim?input.claim.name.slice('agentteams-'.length).split(':')[0]:null
  const allowed=route&&!route.denied&&!route.pending&&route.active!==false
  const who=route?[...new Set([directoryName(route),active.name,routeLabel(route)])].join(' · '):active.name
  const panelName=isTask?'任务进度':'团队面板'
  const summary=awaiting?awaiting+' 项待审批':data?.unread?data.unread+' 条提醒':busyCount?busyCount+' 项进行中':''
  const actionName=currentRun(task?.status)?'补充要求':'继续任务'
  const panelButton=team&&h('button',{type:'button',className:'at-tool at9-toggle',
    title:[who,panelName,summary].filter(Boolean).join(' · '),'aria-label':panelName,onClick:()=>toSide({toggle:true})},
    h(Icon,{size:17}),header&&span('at-label',panelName),header&&summary&&span('at-busy',summary))
  const controls=team&&h('div',{className:'at9 at-tools notranslate',role:'group','aria-label':'团队操作'},
    !header&&panelButton,
    fileReturn?.source===sid&&fileReturn.team===team&&btn('返回等待中的计划',async()=>{
      try{await navigate(fileReturn.sid);rememberReturn(null)}
      catch{report('无法返回，请从会话列表打开原计划。')}
    },'at9-link at149-back'),
    canPost&&h('button',{type:'button',ref:anchor,className:'at-tool at9-mention'+(isClaim?' at-targeted':''),
      'aria-label':'@ 成员','aria-haspopup':'menu','aria-expanded':!!menu,title:isClaim?(route?.kind==='team'?'并行、接力或更换成员':'更换接收成员'):'@ 成员',
      disabled:!candidates.length||isClaim&&input.claim.name.includes(':')||!(input.phase==='plain'||input.phase==='claimed'&&isClaim),
      onClick:()=>{
        if(!menu)facade(sid)?.dismissPopup?.()
        report('');toggle(!menu)
      }},toolIcon('mention'),span('at-label','成员')),
    isTask&&allowed&&canPost&&h('button',{type:'button',className:'at-tool at9-launch at10-supplement',
      title:actionName,'aria-label':actionName,onClick:()=>toSide({supplement:true})},
      toolIcon('follow'),span('at-label',actionName)))
  const notice=route?.denied||(isTask&&task?.archived?'本任务已归档，可在任务进度中恢复。':
    team&&!route&&!canPost?'此团队会话只供查阅。请从左侧重新打开团队。':'')
  const picker=team&&canPost&&menu&&candidates.length>0&&h(MemberPicker,{
    key:sid,anchor,people:candidates,selected,pick,multi:isClaim&&route?.kind==='team',
    close:focus=>{toggle(false);if(focus)anchor.current?.focus({preventScroll:true})}
  })
  const canInput=session?.sessionId===sid&&!session.removed&&!session.subagent&&canPost&&allowed&&data?.kind==='team'&&data.team===team
  const showBar=canInput&&data.bindingId&&active.bindingId===data.bindingId&&data.sessionId===sid
  return h('div',{ref:root,'data-at37-team':route?.kind==='team'&&canPost?'':undefined,className:'at9 at-native-dock notranslate',lang:'zh-CN',translate:'no','aria-label':who},
    header&&panelButton&&createPortal(h('div',{className:'at9 at-head notranslate'},panelButton),header),
    bar&&controls?createPortal(controls,bar):controls,
    picker&&createPortal(picker,anchor.current?.ownerDocument.body||document.body),
    data?.kind==='team'&&data.team===team&&canPost&&allowed&&h(GroupRows,{key:sid,sid,root,data}),
    showBar&&h(MainDelivery96,{key:'delivery:'+JSON.stringify([sid,team,data.bindingId,data.leader]),sid,data,input,useAccess}),
    showBar&&h(TaskBar,{key:JSON.stringify([sid,team,data.bindingId]),sid,data,input,useAccess}),
    showBar&&h(TopicDock79,{key:'topic:'+JSON.stringify([sid,team,data.bindingId]),sid,data,input,useAccess,bar}),
    canInput&&h(BusyTeamInput,{sid,data,input,useAccess,running:session.running,hasBar:showBar&&projects.some(ongoing43b)}),
    showBar&&active.isTeamRoot===true&&active.kind==='team'&&scope43(sid,data)&&
      h(DispatchApprovals,{key:'approve:'+scope43(sid,data),sid,data,useAccess,renderFactorySlot}),
    notice&&box('at9-subtle',notice),
    (issue||error)&&box('at9-error',issue||error,btn('关闭',()=>{report('');if(error)refresh(sid,true)},'at9-link')),
    team&&inline?.session===sid&&box('at9-inline',h(TeamPane,{sid,options:inline,hide:()=>setInline(null)})),
    team&&opened?.session===sid&&h('dialog',{ref:dialog,className:'at-native-room','aria-label':active.name+(opened.settings?'团队设置':'历史任务'),
      onCancel:e=>{e.preventDefault();close()},onClick:e=>{if(e.target===dialog.current)close()}},
      h(Panel,{close,routeSession:opened.routeSession,initialProject:opened.thread,initialTeam:opened.settings?team:undefined,enterNative,
        open:launch(id=>ctx.uiWorkspace.openSession(id)),openWorkspace:launch(id=>ctx.uiWorkspace.openWorkspace(id))})))
}
hostSlot(ctx,'dock',{
  name:'conversation.input.dock',id:'local-agent-teams',order:-20,inject:sid=>({sid})
},Dock)
