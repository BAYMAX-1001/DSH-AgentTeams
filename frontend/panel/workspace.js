function WorkspacePane({sid,data,options,nav,hide}){
  const window=data.kind==='task'
  const pref=useOverviewPins60(data.workspaceId)
  const available=!!data.workspaceId&&!!scope43(sid,data)
  const context=available?overviewContext88(data):{}
  // The host can remount a tab during a session refresh. An explicit
  // selection belongs to that room stream and navigation, never to disk.
  const panelStream=available&&typeof streams!=='undefined'&&streams.get(sid)
  const tabKey=available&&JSON.stringify([sid,data.team,data.bindingId,data.workspaceId,nav])
  const retained=()=>panelStream?.selection138?.key===tabKey&&
    !options?.taskList&&!options?.fromList&&!options?.message&&!options?.thread&&panelStream.selection138.view
  const [view,setView]=useState(()=>retained()||'home'),[manual,keep]=useState({})
  const hasUsage=data.mainUsage?.missing||Number.isFinite(data.mainUsage?.tokens)&&data.mainUsage.tokens>=0||data.projects.some(p=>p.run&&p.receipt)
  const active=!available?'home':view==='usage'&&!hasUsage?'tools':view
  const home=active==='home'
  const inTools=!['home','overview','calls','files'].includes(active)
  const show=k=>!available||pref.pins.includes(k)||!!context[k]||!!manual[k]
  // Keep filters, unsaved editors and disclosure state mounted. Only the
  // overview uses pins and suggestions. An explicit tab always wins.
  const tool=(k,node,required=false)=>h('div',{key:k,className:'at60-part','data-at88-tool':k,
    hidden:!home&&active!==k,'data-hidden':home&&!show(k==='resources'?'repo':k)&&!required},node)
  const t=data.currentTask,allowed=!data.denied&&!data.pending&&data.active!==false
  const canManage=data.kind==='team'&&allowed&&data.canPost
  const {tasks=[],receipts=[]}=data
  const [probe,setProbe]=useState(false),[probing,checking]=useState(false)
  const scroll=useRef(null),taskScroll=useRef(0)
  const [returnList,enableReturn]=useState(false)
  const [busy,setBusy]=useState(false),[issue,report]=useState(''),[selected,setSelected]=useState(options?.run)
  const [listLink,showLink]=useState(null)
  const link=listLink||options?.focusFlow
  const focusFlow=link?.team===data.team&&link?.bindingId===data.bindingId?link:null
  const [callsOpen,toggleCalls,revealCalls]=usePanelSection(sid,data,'calls',options?.run||options?.workflow||focusFlow)
  const [membersOpen,toggleMembers,revealMembers]=usePanelSection(sid,data,'members')
  const select=run=>{
    setSelected(run)
    if(run&&data.group)revealCalls()
  }
  const [showArchive,expand]=useState(false),[all,more]=useState(false)
  const [fallbackTools,showFallbackTools]=useState(false)
  const [fullTeam,showTeam]=useState(false),[completed,showDone]=useState(false)
  const [overview,showOverview]=useState(false)
  const overviewVisible=available?active==='overview':overview
  const [center,showCenter]=useState(null)
  const [scripts,showScripts]=useState(null)
  const centerKey=available&&JSON.stringify([sid,data.team,data.bindingId,data.workspaceId])
  const quickButton=useRef(null),listTitle=useRef(null)
  const lock=useRef(false),mounted=useRef(true)
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false}},[])
  useEffect(()=>{showCenter(null);showScripts(null);showFallbackTools(false)},[centerKey])
  useEffect(()=>{
    showFallbackTools(false)
    setView(options?.remember||options?.summarize?'notes':
      options?.run||options?.workflow||focusFlow?'calls':retained()||'home')
    showOverview(!!options?.taskList)
    enableReturn(!!options?.fromList)
    if(options?.fromList)showOverview(true)
    taskScroll.current=options?.taskList?.top||options?.fromList?.top||0
    if(options?.taskList)setView('overview')
    showLink(null)
    if(options?.run&&!options?.fromList)select(options.run)
    if(options?.fromList&&options.run)inspectProgress(options.run)
    if(options?.workflow)revealCalls()
    if(focusFlow){setSelected(null);revealCalls()}
  },[nav,options?.run,options?.workflow,options?.remember,options?.summarize,options?.focusFlow?.nonce,sid,data.bindingId])
  onLayout(()=>{
    if(scroll.current)scroll.current.scrollTop=active==='overview'?taskScroll.current:0
  },[active])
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
    membersOpen&&probe&&canManage&&box('at9-approval','用固定短消息测试已启用成员的模型，可能产生费用。',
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
    home&&linked&&box('at18-board',h('b',null,linked.name+' · 引用的消息'),box('at18-anchor',messageText(linked)),h(GroupMenu,{sid,data,item:linked})),
    home&&pinned.length>0&&box('at18-board',h('strong',null,'置顶消息'),
      ...pinned.map(m=>h('div',{key:m.key,className:'at9-row'},h('button',{type:'button',className:'at9-link at9-fill at9-ell',
        onClick:()=>openPanel(sid,{message:m.key})},m.name+' · '+messageText(m).slice(0,80)),h(GroupMenu,{sid,data,item:m})))),
    home&&!data.groupDelegate&&box('at9-subtle',data.canGrant?'默认委派已关闭。负责人派单时会在主会话请求确认。':'负责人委派未开启。请在智能体设置中核对负责人权限。'),
    h('div',{'data-at88-tool':'calls',className:'at88-calls',
      hidden:!home&&active!=='calls','data-hidden':home&&!show('calls')&&!data.workflows?.some(w=>w.state==='active')&&!selected&&!options?.workflow&&!focusFlow,
      onClickCapture:e=>{if(home&&!e.target.closest('.at26-fold'))keep(v=>v.calls?v:{...v,calls:true})}},
      h(CallTree,{key:JSON.stringify([sid,data.team,data.bindingId]),sid,data,overviewOnly:available&&home,dedicated:active==='calls',selected,select,nav,focusFlow,focus:options?.workflow,open:callsOpen,
        toggleSection:()=>{toggleCalls();if(home)keep(v=>({...v,calls:!callsOpen}))}})))
  const groupTools=data.group&&data.canPost
  const workerAlerts=canManage&&data.group?data.projects.filter(p=>p.execution?.task!==null&&
    ['warning','danger'].includes(p.execution?.monitor?.level)&&!p.receipt?.nextRun&&
    !['stopped','replaced'].includes(p.receipt?.state)):[]
  const directory=directoryName(data)
  const subtitle=directory===data.name?routeLabel(data):directory+' · '+routeLabel(data)
  const extra=(icon,label,fn,cls='',disabled=false)=>h('button',{type:'button',className:'at9-link '+cls,
    onClick:()=>{if(!available)showFallbackTools(false);return fn()},disabled},glyph(icon),label)
  const inspectProgress=run=>{
    const index=flowIndex75(data),node=index.tasks.get(run),chain=index.chains.get(run)
    if(!chain&&!node){select(run);return}
    setSelected(null)
    showLink({...node,run,view:'node',anchor:chain?.key||index.runs.get(run)?.anchor,
      team:data.team,bindingId:data.bindingId,nonce:newMessageId()})
    revealCalls()
  }
  const openView=key=>{
    if(active==='overview'&&scroll.current)taskScroll.current=scroll.current.scrollTop
    if(key!=='calls')enableReturn(false)
    if(available){
      if(panelStream)panelStream.selection138=['home','overview','calls','files','tools'].includes(key)?{key:tabKey,view:key}:null
      setView(key)
    }
    if(available&&key==='tools')refresh(sid,true)
    if(key==='overview'){
      showOverview(true)
      if(!available&&scroll.current)scroll.current.scrollTop=0
    }else if(key==='calls'){if(!available)revealCalls()}
    else if(key==='members')revealMembers()
    else if(key!=='home'&&key!=='tools'){
      // Each existing tool owns its editor, data loading and disclosure.
      const section=scroll.current?.querySelector('[data-at88-tool="'+key+'"]')
      const heading=section?.querySelector(':scope > section > button.at26-tool, :scope > section > button.at16-head')
      if(heading?.getAttribute('aria-expanded')==='false')heading.click()
      if(!available)heading?.scrollIntoView({block:'start'})
    }
  }
  const quickAction=(key,icon,label)=>h('button',{type:'button',className:key==='tools'?'at9-link at97-open-tools':'at9-link','data-action':key,
    'aria-pressed':key==='tools'?inTools:active===key,ref:key==='tools'?quickButton:null,
    onClick:()=>openView(key)},glyph(icon),label)
  const leaveCenter=target=>{
    showCenter(null)
    if(target==='team')return openRecord(sid,{settings:true})
    const selector=target==='context'?'.at60-lean':target==='answer'?'.at55-answers button[aria-pressed=true]':'.at90-open'
    const control=scroll.current?.querySelector(selector)
    if(control&&!control.disabled)control.focus()
    else quickButton.current?.focus()
  }
  const quickTools=available&&h('nav',{className:'at88-quick','aria-label':'团队视图'},
    quickAction('home','panel','概览'),quickAction('overview','grid','全部任务'),
    quickAction('calls','branch','任务进度'),quickAction('files','folder','交付'),quickAction('tools','settings','工具'))
  // Legacy and standalone task panes have no tab bar. Expose only the
  // management actions and preferences already available for that pane.
  const toolsOpen=available?active==='tools':fallbackTools
  const section=(label,cls,...children)=>h('section',{'aria-label':label},
    h('h3',null,label),box(cls,...children))
  const directoryTools=toolsOpen&&h('div',{className:'at26-tools'},
    available&&section('常用工具','at88-tools',
      quickAction('members','team','固定成员'),quickAction('notes','book','知识库'),
      quickAction('repo','folder','代码仓库'),quickAction('resources','file','项目资源'),
      canManage&&quickAction('attention','clock','提醒与自动化'),
      hasUsage?quickAction('usage','chart','成员用量'):null,
      extra('branch','配置中心',()=>showCenter(centerKey),'at90-open'),
      canManage&&extra('play','工作流',()=>showScripts(centerKey),'at33-open')),
    !available&&groupTools&&extra('grid','全部团队任务',()=>openView('overview'),'at35-open'),
    window&&allowed&&extra('team','团队会话',()=>go('team'),'at10-team',busy),
    (groupTools||available)&&section('会话偏好','at97-preferences',
      groupTools&&data.workspaceId&&h(ReviewOption59,{key:data.workspaceId,data}),
      groupTools&&data.workspaceId&&h(ContextMode60,{key:'context-'+data.workspaceId,sid,data}),
      available&&h('details',{className:'at60-options'},h('summary',null,'固定到概览'),
        box('at60-pins',...Object.entries(shortcuts60).map(([k,label])=>h('label',{key:k},
          h('input',{type:'checkbox',checked:pref.pins.includes(k),onChange:e=>pref.change(e.target.checked?[...pref.pins,k]:pref.pins.filter(x=>x!==k))}),label)))),
      groupTools&&h(AnswerMode55,{key:sid,sid,data})))
  return h('aside',{className:'at9 at9-side at10-space notranslate',lang:'zh-CN',translate:'no','aria-label':'团队工作区',
    onKeyDown:e=>{
      if(toolsOpen&&e.key==='Escape'&&!e.defaultPrevented){
        e.preventDefault();e.stopPropagation()
        if(available)openView('home')
        else showFallbackTools(false)
        quickButton.current?.focus()
      }
    }},
    box('at9-sideTop',
      box('at9-row at26-headline',span('at26-emblem',h(Icon,{size:20})),
        box('at9-fill',h('h2',{className:'at9-ell',title:data.name},data.name),
          h('div',{className:'at9-subtle at9-ell',title:data.workspace},subtitle)),
        !available&&h('button',{type:'button',className:'at9-link at97-open-tools',ref:quickButton,
          'data-action':'tools','aria-expanded':fallbackTools,onClick:()=>showFallbackTools(!fallbackTools)},glyph('settings'),'工具'),
        hide&&h('button',{type:'button',title:'收起团队面板','aria-label':'收起团队面板',className:'at9-icon',onClick:hide},glyph('right'))),
      quickTools,
      window&&!data.sourceRetired&&t?.sourceSession&&extra('history','返回任务列表',()=>act(()=>navigate(t.sourceSession,{list:true})),'at10-back',busy),
      !available&&directoryTools),
    center&&center===centerKey&&h(SettingsCenter90,{key:center,sid,data,close:leaveCenter}),
    scripts&&scripts===centerKey&&h(ExternalWorkflows33,{key:scripts,sid,data,close:()=>showScripts(null)}),
    h('div',{className:'at9-scroll',ref:scroll,'data-at97-view':active},
      available&&directoryTools,
      inTools&&active!=='tools'&&h('button',{type:'button',className:'at9-link at97-back-tools',
        onClick:()=>openView('tools')},glyph('chev'),'全部工具'),
      active==='calls'&&returnList&&btn('‹ 返回任务列表',()=>openView('overview'),'at9-link at97-back-list'),
      overview&&groupTools&&h('div',{className:'at26-toolbox at97-overview',hidden:!overviewVisible},
        h(GroupOverview,{key:sid+data.bindingId,sid,data,active:overviewVisible,select:available?inspectProgress:select,initial:options?.taskList||options?.fromList,scroll,
          close:run=>{
            if(!available||!run)showOverview(false)
            if(available){
              if(run)enableReturn(true)
              openView(run?'calls':'home')
              if(!run)taskScroll.current=0
            }
          }})),
      home&&pref.temporary&&box('at9-subtle','概览固定项仅在本次打开面板期间有效。'),
      groupTools&&h(OverviewInbox60,{sid,data,last:context.last,hidden:!home}),
      canManage&&box('at26-toolbox at88-attention',
        tool('attention',h(AttentionCenter,{key:sid,native:true,
          workerAction:p=>btn('在主会话处理',()=>requestAction143(sid,data,{run:p.run}),'at9-link'),workerAlerts,
          automation:data.group&&{session:sid,bindingId:data.bindingId,team:data.team,group:data.group,inspect:p=>openRun(sid,p)},
          sources:[{session:sid,bindingId:data.bindingId,unread:data.unread}],changed:()=>refresh(sid,true),open:res=>openResult(sid,data,res)}),workerAlerts.length>0)),
      board,
      data.group&&(active==='members'||home&&(show('members')||probe||probing||fullTeam))&&roster,
      groupTools&&box('at26-toolbox at88-modules',
        data.workspaceId&&tool('repo',h(RepositoryPanel,{key:sid+data.bindingId+'-repo',sid,data})),
        data.workspaceId&&tool('resources',h(WorkspaceResources,{key:sid+data.bindingId+'-resources',sid,data,onSaved:()=>changes.dispatchEvent(new CustomEvent('resources68',{detail:{workspaceId:data.workspaceId}}))})),
        tool('files',h(DeliveryCenter,{key:'files-'+scope43(sid,data),sid,data,dedicated:active==='files'})),
        tool('notes',h(Knowledge,{key:sid+data.bindingId,sid,data,remember:options?.remember,summarize:options?.summarize,nav}),options?.remember||options?.summarize),
        tool('usage',h(Usage49,{key:'usage-'+sid+data.bindingId,data}))),
      issue&&box('at9-error',issue),
      data.denied&&box('at9-error',data.denied),
      window&&t&&h(WindowContent,{key:t.thread,sid,data,options,nav,busy,act,archive}),
      home&&!window&&(!data.group||tasks.length>0||options?.list)&&h('section',{className:'at26-tasks'},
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
