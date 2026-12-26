function WorkspacePane({sid,data,options,nav,hide}){
  const [latestQa,setQa]=useState(null)
  const qa=latestQa?.sid===sid&&latestQa.binding===data.bindingId?latestQa.row:null
  const window=data.kind==='task'
  const pref=useDaily60(data.workspaceId)
  const available=!!data.workspaceId&&!!scope43(sid,data)
  const daily=pref.daily&&available
  const context=daily?dailyContext88(data,qa):{}
  const [tools,setTools]=useState(false),[manual,keep]=useState({})
  const show=k=>!daily||pref.pins.includes(k)||!!context[k]||!!manual[k]
  const tool=(k,node,required=false)=>h('div',{key:k,className:'at60-part','data-at88-tool':k,
    'data-hidden':!show(k==='resources'?'repo':k)&&!required},node)
  const t=data.currentTask,allowed=!data.denied&&!data.pending&&data.active!==false
  const canManage=data.kind==='team'&&allowed&&data.canPost
  const {tasks=[],receipts=[]}=data
  const [probe,setProbe]=useState(false),[probing,checking]=useState(false)
  const scroll=useRef(null)
  const [busy,setBusy]=useState(false),[issue,report]=useState(''),[selected,setSelected]=useState(options?.run)
  const link=options?.focusFlow
  const focusFlow=link?.team===data.team&&link?.bindingId===data.bindingId?link:null
  const qaPlan=options?.qaCurrent&&options.qaCurrent!==data.qaProgress?.id?null:options?.qaPlan
  const [callsOpen,toggleCalls,revealCalls]=usePanelSection(sid,data,'calls',options?.run||options?.workflow||qaPlan||focusFlow)
  const [membersOpen,toggleMembers,revealMembers]=usePanelSection(sid,data,'members')
  const select=run=>{
    setSelected(run)
    if(run&&data.group)revealCalls()
  }
  const [showArchive,expand]=useState(false),[all,more]=useState(false)
  const [extras,showExtras]=useState(false),[fullTeam,showTeam]=useState(false),[completed,showDone]=useState(false)
  const [overview,showOverview]=useState(false)
  const [center,showCenter]=useState(null)
  const centerKey=available&&JSON.stringify([sid,data.team,data.bindingId,data.workspaceId])
  const toolsButton=useRef(null),quickButton=useRef(null),listTitle=useRef(null)
  const lock=useRef(false),mounted=useRef(true)
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false}},[])
  useEffect(()=>{showCenter(null)},[centerKey])
  useEffect(()=>{
    showExtras(false)
    setTools(false)
    showOverview(false)
    if(options?.run)select(options.run)
    if(options?.workflow)revealCalls()
    if(focusFlow||qaPlan){setSelected(null);revealCalls()}
  },[nav,options?.run,options?.workflow,qaPlan,focusFlow?.nonce,sid,data.bindingId])
  useEffect(()=>{if(scroll.current&&(!data.group||options?.message))scroll.current.scrollTop=0},[data.group?null:selected,options?.message])
  useEffect(()=>{
    if(!options?.list)return
    listTitle.current?.focus({preventScroll:true})
    listTitle.current?.scrollIntoView({block:'start'})
  },[nav,options?.list])
  const act=async fn=>{
    if(lock.current)return
    lock.current=true;setBusy(true);report('')
    try{await fn()}
    catch(e){if(mounted.current)report(e.message||'操作未完成，请刷新后重试。')}
    finally{lock.current=false;if(mounted.current)setBusy(false);refresh(sid,true)}
  }
  const go=kind=>act(()=>swap(data,kind))
  const open=t=>act(async()=>{
    const res=await api('openTask',{session:sid,thread:t.thread})
    if(mounted.current)await openResult(sid,data,res)
  })
  const archive=t=>act(async()=>{
    await api('archiveTask',{session:sid,thread:t.thread,run:t.run,archived:!t.archived,windowRevision:archiveVersion(t)})
    invalidate()
  })
  const card=rec=>{
    const receipt=receipts.find(r=>r.thread===rec.thread&&r.run===rec.run)
    return h('section',{className:'at9-task at10-task',key:rec.thread},
      h('button',{className:'at9-taskTitle at10-open',type:'button',disabled:busy,onClick:()=>open(rec),title:'打开任务 · '+rec.title},
        span('at9-row',span('at9-state '+rec.status,!rec.archived&&rec.status==='running'&&!rec.queued&&!rec.paused&&runBars(),taskState(rec)),
          span('at9-fill at9-ell at9-subtle',rec.updated&&format(rec.updated)),glyph('right')),
        span('at9-title',rec.code&&span('at9-role','代码'),rec.title)),
      box('at10-taskFoot',
        receipt?.text&&h('details',{className:'at10-receipt'},h('summary',null,'查看回执'),box('at9-plain',receipt.text)),
        !currentRun(rec.status)&&!rec.queued&&btn(rec.archived?'恢复':'归档',()=>archive(rec),'at9-link at10-archive',busy)))
  }
  const items=tasks.filter(p=>!p.archived),history=tasks.filter(p=>p.archived)
  // Validation, recovery and paused work must remain visible, even if
  // the original model run completed successfully.
  const finished=p=>data.group&&p.status==='done'&&!p.paused&&!p.queued&&!p.resumable&&
    (!p.validation?.current||p.validation.state==='passed')
  const liveItems=items.filter(p=>!finished(p)),doneItems=items.filter(finished)
  const checkInfo=(a,state)=>{
    if(!state)return ''
    const reply=state.leader&&data.group?.findLast(m=>m.agent===a.id&&m.key?.startsWith('a:')&&!m.deleted)
    if(reply?.time&&(!state.checked||reply.time>state.checked))return '本群已回复 · '+format(reply.time)
    return (state.result||'未检测')+(state.checked?' · '+format(state.checked)+' · '+state.elapsed+' ms':'')
  }
  const checkTeam=()=>act(async()=>{
    if(!probe||data.kind!=='team'||!canManage)return
    setProbe(false);checking(true)
    try{await api('checkMembers',{session:sid,bindingId:data.bindingId,confirmed:true})}
    finally{checking(false)}
  })
  const person=a=>{
    const health=data.health?.find(m=>m.id===a.id)
    const state=health?.state||(!a.enabled&&!data.denied?'已停用':'')
    const details=[a.model,checkInfo(a,health)].filter(Boolean).join(' · ')
    return h('div',{key:a.id,className:'at9-person','data-leader':a.id===data.leader,'data-disabled':!a.enabled},face(a,32),
      box('at9-fill',box('at9-row',h('strong',{className:'at9-ell',title:a.name},a.name),span('at9-role at9-ell',dutyOf(a))),
        h('div',{className:'at9-ell at9-subtle at17-member',title:details},details)),
      state&&h('span',{className:'at26-presence','data-state':state},state),
      mayPost(data)&&taskMember(data,a)&&h('button',{type:'button',className:'at9-at','aria-label':'点名 '+a.name,title:'点名 '+a.name,
        onClick:()=>act(()=>{mention(sid,data.team,a);if(right?.isFullscreen())hide?.()})},glyph('at')))
  }
  const priority=a=>a.id===data.leader?0:currentRun(a.state)?1:a.enabled?2:3
  const members=data.group?data.members.slice().sort((a,b)=>priority(a)-priority(b)):data.members
  const previewCount=data.group?Math.max(4,members.filter(a=>priority(a)<2).length):members.length
  const roster=h('section',{className:'at26-members','aria-label':'团队成员','data-at88-tool':'members'},
    sectionHeading(glyph('team'),data.group?'固定成员':'团队成员',members.length,membersOpen,
      ()=>{setProbe(false);toggleMembers();if(membersOpen)keep(v=>({...v,members:false}))},
      canManage&&data.health&&h('button',{type:'button',className:'at9-link at17-probe',disabled:busy,'aria-expanded':probe,
        onClick:()=>setProbe(!probe)},glyph('pulse'),probing?'检测中…':'测试响应')),
    membersOpen&&probe&&canManage&&box('at9-approval','用固定短消息测试已启用成员的模型，可能产生费用。1 分钟内复用结果，不会发送群消息或联系 QQ。',
      box('at9-links',btn('确认检测',checkTeam,'at9-primary at17-test',busy),btn('取消',()=>setProbe(false),'at9-link',busy))),
    membersOpen&&(fullTeam?members:members.slice(0,previewCount)).map(person),
    membersOpen&&members.length>previewCount&&h('button',{type:'button',className:'at9-link at26-secondary at26-allMembers',
      'aria-expanded':fullTeam,onClick:()=>showTeam(!fullTeam)},glyph('down'),fullTeam?'仅显示前 '+previewCount+' 名':'另有 '+(members.length-previewCount)+' 名成员'))
  const quick=window?[]:data.projects.filter(p=>!tasks.some(t=>t.thread===p.thread)).slice().reverse()
  const quickRows=all?quick:quick.slice(0,5)
  const chosen=quick.find(p=>p.run===selected)
  if(chosen&&!quickRows.includes(chosen))quickRows.unshift(chosen)
  const pinned=data.group?.filter(m=>m.pin&&!m.deleted)||[]
  const linked=options?.message&&data.group?.find(m=>m.key===options.message&&!m.deleted)
  const board=data.group&&h(React.Fragment,null,
    linked&&box('at18-board',h('b',null,linked.name+' · 引用的消息'),box('at18-anchor',messageText(linked)),h(GroupMenu,{sid,data,item:linked})),
    pinned.length>0&&box('at18-board',h('strong',null,'置顶消息'),
      ...pinned.map(m=>h('div',{key:m.key,className:'at9-row'},h('button',{type:'button',className:'at9-link at9-fill at9-ell',
        onClick:()=>openPanel(sid,{message:m.key})},m.name+' · '+messageText(m).slice(0,80)),h(GroupMenu,{sid,data,item:m})))),
    !data.groupDelegate&&box('at9-subtle','负责人委派未开启。可在智能体设置中启用「担任负责人时允许委派成员」。'),
    h('div',{'data-at88-tool':'calls',className:'at88-calls',
      'data-hidden':!show('calls')&&!selected&&!options?.workflow&&!focusFlow&&!qaPlan,
      onClickCapture:e=>{if(!e.target.closest('.at26-fold'))keep(v=>v.calls?v:{...v,calls:true})}},
      h(CallTree,{key:sid,sid,data,selected,select,nav,qa,qaPlan,focusFlow,focus:options?.workflow,open:callsOpen,
        toggleSection:()=>{toggleCalls();keep(v=>({...v,calls:!callsOpen}))}})))
  const groupTools=data.group&&data.canPost
  const workerAlerts=canManage&&data.group?data.projects.filter(p=>p.execution?.task!==null&&
    ['warning','danger'].includes(p.execution?.monitor?.level)&&!p.receipt?.nextRun&&
    !['stopped','replaced'].includes(p.receipt?.state)):[]
  const directory=directoryName(data)
  const subtitle=directory===data.name?routeLabel(data):directory+' · '+routeLabel(data)
  const extra=(icon,label,fn,cls='',disabled=false)=>h('button',{type:'button',className:'at9-link '+cls,
    onClick:()=>{showExtras(false);return fn()},disabled},glyph(icon),label)
  const openOverview=()=>{showOverview(true);if(scroll.current)scroll.current.scrollTop=0}
  const jump=key=>{
    setTools(false)
    if(key==='overview')return openOverview()
    if(key==='calls'||key==='members'){
      keep(v=>({...v,[key]:true}))
      if(key==='calls')revealCalls()
      else revealMembers()
    }else{
      // Use the existing, scoped disclosure button. Its own component
      // remains the sole owner of loading, filters and unsaved edits.
      const section=scroll.current?.querySelector('[data-at88-tool="'+key+'"]')
      const heading=section?.querySelector(':scope > section > button.at26-tool, :scope > section > button.at16-head')
      if(heading?.getAttribute('aria-expanded')==='false')heading.click()
    }
    requestAnimationFrame(()=>{
      const section=scroll.current?.querySelector('[data-at88-tool="'+key+'"]')
      const heading=section?.querySelector('.at26-fold,.at26-tool,.at16-head')
      heading?.focus({preventScroll:true})
      heading?.scrollIntoView({block:'start',inline:'nearest'})
    })
  }
  const quickAction=(key,icon,label)=>h('button',{type:'button',className:'at9-link','data-action':key,
    onClick:()=>jump(key)},glyph(icon),label)
  const leaveCenter=target=>{
    showCenter(null)
    if(target==='team')return openRecord(sid,{settings:true})
    if(target==='browser')return jump('browser')
    if(target==='context'||target==='answer'){
      showExtras(true)
      const selector=target==='context'?'.at60-lean':'.at55-answers button[aria-pressed=true]'
      requestAnimationFrame(()=>toolsButton.current?.closest('.at9-sideTop')?.querySelector(selector)?.focus())
    }else toolsButton.current?.focus()
  }
  const quickTools=daily&&!extras&&h(React.Fragment,null,
    h('nav',{className:'at88-quick','aria-label':'常用操作'},
      quickAction('overview','grid','全部任务'),quickAction('calls','branch','调用链'),
      quickAction('files','folder','交付'),
      h('button',{type:'button',className:'at9-link',ref:quickButton,'data-action':'tools','aria-expanded':tools,
        onClick:()=>setTools(!tools)},glyph('down'),'工具')),
    tools&&h('nav',{className:'at88-tools','aria-label':'团队工具'},
      quickAction('members','team','固定成员'),quickAction('notes','book','知识库'),
      quickAction('repo','folder','代码仓库'),quickAction('resources','file','项目资源'),
      quickAction('browser','panel','测试与验收'),
      canManage&&quickAction('attention','clock','提醒与自动化'),
      (data.mainUsage?.missing||Number.isFinite(data.mainUsage?.tokens)&&data.mainUsage.tokens>=0||data.projects.some(p=>p.run&&p.receipt))?
        quickAction('usage','chart','成员用量'):null))
  return h('aside',{className:'at9 at9-side at10-space notranslate',lang:'zh-CN',translate:'no','aria-label':'团队工作区',
    'data-at88-view':daily?'daily':'full',
    onKeyDown:e=>{
      if(extras&&e.key==='Escape'){e.preventDefault();e.stopPropagation();showExtras(false);toolsButton.current?.focus()}
      else if(tools&&e.key==='Escape'){e.preventDefault();e.stopPropagation();setTools(false);quickButton.current?.focus()}
    }},
    box('at9-sideTop',
      box('at9-row at26-headline',span('at26-emblem',h(Icon,{size:20})),
        box('at9-fill',h('h2',{className:'at9-ell',title:data.name},data.name),
          h('div',{className:'at9-subtle at9-ell',title:data.workspace},subtitle)),
        h('nav',{className:'at26-nav','aria-label':'会话与任务'},
          available&&box('at60-mode',...[['日常',true],['完整',false]].map(([label,value])=>
            h('button',{type:'button',key:label,'aria-pressed':daily===value,onClick:()=>{setTools(false);pref.change({daily:value})}},label))),
          h('button',{type:'button',className:'at9-link at26-toggle',ref:toolsButton,'aria-expanded':extras,
            title:window?'更多操作':'更多操作、团队设置与工作区管理',
            onClick:()=>{setTools(false);showExtras(!extras)}},'更多',glyph('down'))),
        hide&&h('button',{type:'button',title:'收起团队面板','aria-label':'收起团队面板',className:'at9-icon',onClick:hide},glyph('right'))),
      quickTools,
      window&&!data.sourceRetired&&t?.sourceSession&&extra('history','返回任务列表',()=>act(()=>navigate(t.sourceSession,{list:true})),'at10-back',busy),
      extras&&h('nav',{className:'at26-tools','aria-label':'更多操作'},
        box('at88-manage',
          available&&extra('branch','配置中心',()=>showCenter(centerKey),'at90-open'),
          !window&&extra('settings','团队设置',()=>openRecord(sid,{settings:true}),'at26-settings'),
          !window&&extra('folder','工作区管理',()=>ctx.layout.selectPanel(panel+'-workspaces'),'at10-manageWorkspaces'),
          groupTools&&extra('grid','全部团队任务',openOverview,'at35-open'),
          window&&allowed&&extra('team','团队会话',()=>go('team'),'at10-team',busy),
          extra('reset','刷新团队',()=>refresh(sid,true),'at26-refresh',busy)),
        h(SelfAvatar,{place:'tools',size:19}),
        groupTools&&h(ReadingMode,{sid,data}),
        groupTools&&data.workspaceId&&h(ReviewOption59,{key:data.workspaceId,data}),
        groupTools&&data.workspaceId&&h(ContextMode60,{key:'context-'+data.workspaceId,sid,data}),
        available&&h('details',{className:'at60-options'},h('summary',null,'固定到日常视图'),
          box('at60-pins',...Object.entries(shortcuts60).map(([k,label])=>h('label',{key:k},
            h('input',{type:'checkbox',checked:pref.pins.includes(k),onChange:e=>pref.change({pins:e.target.checked?[...pref.pins,k]:pref.pins.filter(x=>x!==k)})}),label)))),
        groupTools&&h(AnswerMode55,{key:sid,sid,data}))),
    center&&center===centerKey&&h(SettingsCenter90,{key:center,sid,data,close:leaveCenter}),
    h('div',{className:'at9-scroll',ref:scroll},
      overview&&groupTools&&box('at26-toolbox',h(GroupOverview,{key:sid+data.bindingId,sid,data,select,close:()=>showOverview(false)})),
      pref.temporary&&box('at9-subtle','当前浏览器仅本次记住视图。'),
      groupTools&&h(Daily60,{sid,data,daily,last:context.last}),
      canManage&&box('at26-toolbox at88-attention',
        tool('attention',h(AttentionCenter,{key:sid,native:true,
          workerAction:p=>deadlineAction(sid,data,p),workerAlerts,
          automation:data.group&&{session:sid,bindingId:data.bindingId,team:data.team,group:data.group,inspect:p=>openRun(sid,p)},
          sources:[{session:sid,bindingId:data.bindingId,unread:data.unread}],changed:()=>refresh(sid,true),open:res=>openResult(sid,data,res)}),workerAlerts.length>0)),
      board,
      data.group&&(show('members')||probe||probing||fullTeam)&&roster,
      groupTools&&box('at26-toolbox at88-modules',
        data.workspaceId&&tool('repo',h(RepositoryPanel,{key:sid+data.bindingId+'-repo',sid,data})),
        data.workspaceId&&tool('resources',h(WorkspaceResources,{key:sid+data.bindingId+'-resources',sid,data,onSaved:()=>changes.dispatchEvent(new CustomEvent('resources68',{detail:{workspaceId:data.workspaceId}}))})),
        data.workspaceId&&tool('browser',h(BrowserPanel,{key:sid+data.bindingId+'-browser',sid,data,setQa})),
        tool('files',h(DeliveryCenter,{key:'files-'+scope43(sid,data),sid,data})),
        tool('notes',h(Knowledge,{key:sid+data.bindingId,sid,data,remember:options?.remember,summarize:options?.summarize,nav}),options?.remember||options?.summarize),
        tool('usage',h(Usage49,{key:'usage-'+sid+data.bindingId,data}))),
      issue&&box('at9-error',issue),
      data.denied&&box('at9-error',data.denied),
      window&&t&&h(WindowContent,{key:t.thread,sid,data,options,nav,busy,act,archive}),
      !window&&(!data.group||tasks.length>0||options?.list)&&h('section',{className:'at26-tasks'},
        h('h3',{tabIndex:-1,ref:listTitle},glyph('panel'),data.group?'独立任务':'本会话的任务',span('at9-count',items.length)),
        !items.length&&box('at9-empty','暂无历史任务。需要分开处理时，请在 DSH 新建会话并选择团队。'),
        ...liveItems.map(card),
        doneItems.length>0&&h('button',{type:'button',className:'at9-link at26-secondary at26-completed',
          'aria-expanded':completed,onClick:()=>showDone(!completed)},glyph('down'),(completed?'收起已完成':'已完成')+' · '+doneItems.length),
        completed&&doneItems.map(card),
        history.length>0&&btn((showArchive?'收起':'已归档')+' · '+history.length,()=>expand(!showArchive),'at9-link at10-history'),
        showArchive&&history.map(card)),
      !data.group&&roster,
      !data.group&&quick.length>0&&h('h3',null,'本会话的点名与委派',span('at9-count',quick.length)),
      ...(data.group?[]:quickRows).map(p=>h('div',{key:p.run,className:'at9-task'+(selected===p.run?' selected':'')},
        h('button',{type:'button',className:'at9-taskTitle','aria-expanded':selected===p.run,onClick:()=>select(selected===p.run?null:p.run)},
          span('at9-row',span('at9-state '+p.status,statusName(p.status)),span('at9-subtle at9-ell at9-fill',threadKind(p)+' · '+p.name),glyph('chev')),
          span('at9-title',p.title)),
        selected===p.run&&h(TaskView,{key:p.run,sid,data,project:p}))),
      !data.group&&quick.length>5&&btn(all?'收起历史':'全部 '+quick.length+' 项',()=>more(!all),'at9-link')))
}
