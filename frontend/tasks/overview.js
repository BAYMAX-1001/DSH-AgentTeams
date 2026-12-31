function GroupOverview({sid,data,select,close,active=true,initial,scroll}){
  const [history,showHistory]=useState(!!initial?.history),[offset,page]=useState(initial?.offset||0)
  const [picked,mark]=useState(initial?.run),restore=useRef(initial?.top)
  const [rows,setRows]=useState(null),[version,reload]=useState(0),[issue,report]=useState('')
  const [busy,wait]=useState(false),generation=useRef(0)
  onLayout(()=>{
    if(rows&&active&&restore.current!=null&&scroll?.current){
      scroll.current.scrollTop=restore.current
      restore.current=null
    }
  },[rows,active])
  useEffect(()=>{wait(false);return ()=>{generation.current++}},[active,sid,data.team,data.bindingId,history,offset,version])
  useEffect(()=>{
    if(!active)return
    let disposed=false,timer
    const read=async()=>{
      try{
        if(document.hidden)return
        const value=await api('groupOverview',{session:sid,bindingId:data.bindingId,team:data.team,offset,history})
        if(!disposed){setRows(value);report('')}
      }catch(e){if(!disposed){setRows(null);report(e.message)}}
      finally{if(!disposed&&!history)timer=setTimeout(read,7000)}
    }
    read()
    return ()=>{disposed=true;clearTimeout(timer)}
  },[sid,data.bindingId,data.team,offset,history,version,active])
  const change=(i,old=history)=>{page(i);showHistory(old);setRows(null);report('');reload(v=>v+1)}
  const jump=async (row,progress=false)=>{
    const id=++generation.current
    wait(true);report('')
    try{
      const {session,team,bindingId,run,thread}=row
      const value=await api('groupLocate',{session,team,bindingId,run,thread})
      if(id!==generation.current)return
      if(value.sessionId!==session||value.thread!==thread||value.run!==run)throw Error('原任务已变化，请刷新。')
      mark(run)
      const ref={session,team,bindingId,run,thread}
      if(session!==sid){
        const taskList={history,offset,run,top:scroll?.current?.scrollTop||0}
        await navigate(session,progress?{run,thread,fromList:taskList}:{locateTask97:ref,taskList})
      }else if(progress){select(run);close(run)}
      else{
        if(!latest(sid)?.projects?.some(p=>p.run===run))await refresh(sid,true)
        if(id===generation.current&&!locateTask97(sid,data,ref))throw Error('该任务在当前会话中已不可用，请刷新后重试。')
      }
    }catch(e){if(id===generation.current)report(e.message)}
    finally{if(id===generation.current)wait(false)}
  }
  return h('section',{className:'at18-board at26-fields','aria-label':'全部团队任务'},
    toolHeading('grid','全部团队任务',true,()=>close(),'at35-close'),
    box('at26-fields',
      box('at9-subtle','仅所有者可见。点击任务定位主会话原问题，查看进度可打开协作图。'),
      box('at9-links',btn('进行中',()=>change(0,false),history?'at9-link':'at9-action',busy),
        btn('历史回看',()=>change(0,true),'at35-history '+(history?'at9-action':'at9-link'),busy),
        btn('刷新',()=>change(offset),'at9-link',busy)),
      issue&&box('at9-error',issue),
      !rows&&!issue&&box('at9-subtle','正在读取…'),
      rows&&!rows.items.length&&box('at9-subtle',history?'本页没有可回看的记录。':'本页没有进行中的分支。'),
      ...(rows?.items||[]).map(row=>h('div',{key:row.run,className:'at97-task-row','data-picked':picked===row.run},
        h('button',{type:'button',className:'at35-entry',onClick:()=>jump(row)},
          span('at9-subtle',[row.workspace,row.teamName,format(row.updated)].filter(Boolean).join(' · ')),
          h('strong',null,(row.name||'原成员')+' · '+row.label),
          row.parent&&span('at9-subtle',(row.replica?'执行副本':'子任务')+' · 来自 '+(row.parentName||'原成员')+' #'+row.parent.slice(0,8)),
          span('at9-ell',row.title),row.reason&&span('at9-subtle',row.reason),
          span('at9-link',row.title==='此消息已移除'?'查找关联记录 ↖':'定位原问题 ↖')),
        btn('查看进度 ›',()=>jump(row,true),'at9-link at97-view-progress'))),
      rows&&box('at9-links',offset>0&&btn('上一页',()=>change(Math.max(0,offset-20)),'at9-link',busy),
        rows.nextOffset!=null&&btn('下一页',()=>change(rows.nextOffset),'at9-link',busy))))
}
function TaskView({sid,data,project:p,approvalOnly=false,offer=node=>node}){
  const [value,setValue]=useState(null),[issue,setIssue]=useState(''),[version,reload]=useState(0)
  const [busy,setBusy]=useState(false),[memo,setMemo]=useState('')
  const [extra,updateExtra]=useState(''),[stopping,confirmStop]=useState(false)
  const controlVersion=data.workControls?.find(c=>c.runs?.includes(p.run))?.version
  useEffect(()=>{
    let disposed=false,timer
    const load=async()=>{
      try{
        const d=await api('detail',{id:p.thread,...(isWorkspace(data)?{session:sid}:{})})
        if(disposed)return
        if(d.run!==p.run||d.id!==p.thread||d.owner!==data.team){
          setIssue('本项目已进入后续轮次。当前仅展示该次任务的原始记录。');setValue(null);return
        }
        setValue(d);setIssue('')
        if(currentRun(d.status))timer=setTimeout(load,2100)
        else if(d.status!==p.status)refresh(sid,true)
      }catch(e){if(!disposed)setIssue(e.message)}
    }
    if(!busy)load()
    return ()=>{disposed=true;clearTimeout(timer)}
  },[sid,p.thread,p.run,p.status,version,busy,controlVersion])
  useEffect(()=>{setMemo('')},[value?.waiting?.slot])
  const d=value?.run===p.run?value:null
  const all=d?.stages||[],assignments=all.filter(n=>n.phase==='执行任务'||n.native)
  const stages=assignments.length?assignments:all
  const done=stages.filter(n=>n.state==='done').length
  const mismatch=approvalOnly&&p.waiting?.slot&&d?.waiting&&p.waiting.slot!==d.waiting.slot
  const waiting=mismatch?null:d?.waiting
  const sending=useRef(false)
  const [note,showNote]=useState(false)
  // The host's generic "remember" checkbox also applies to rejection.
  // Only this explicit, versioned plan action may grant future delegations.
  const grantVersion=approvalOnly&&waiting?.slot==='plan'&&!waiting.controlHeld&&waiting.sessionGrantVersion
  const post=async(yes,remember=false)=>{
    if(remember&&(!yes||!grantVersion))return false
    if(!waiting||busy||sending.current||!data.canPost||yes&&waiting.controlHeld)return false
    if(approvalOnly){
      const live=activeFlow75(sid,data)
      const now=live?.projects.find(job=>job.run===p.run&&job.thread===p.thread)
      if(!live?.canPost||nativeComposer144(sid)||!now||now.status!=='approval'||now.waiting?.slot!==waiting.slot||
        remember&&(live.leader!==data.leader||live.workspaceId!==data.workspaceId||live.sessionGrant)){
        setIssue('审批已变化，请核对最新任务。');refresh(sid,true);return false
      }
    }
    sending.current=true
    setBusy(true);setIssue('')
    try{
      await api('approve',{...(isWorkspace(data)?{session:sid}:{}),id:d.id,run:p.run,slot:waiting.slot,
        controlRevision:waiting.controlRevision,revision:d.collab?.revision,round:d.collab?.round,yes,note:memo,
        ...remember&&{bindingId:data.bindingId,team:data.team,sessionGrant:true,sessionGrantVersion:grantVersion}})
      setMemo('');setValue(null);refresh(sid,true)
    }catch(e){setIssue(e.message);return false}
    finally{sending.current=false;setBusy(false)}
  }
  const consent=()=>{
    const final=waiting.slot.startsWith('final')
    const allowLabel=final?'确认接受交付':grantVersion?'仅允许本次':'批准本次'
    const fallback=box('at143-choices',
      btn(allowLabel,()=>post(true),'at9-primary at143-option',busy||waiting.controlHeld),
      btn('拒绝本次',()=>post(false),'at9-action at143-option',busy))
    const card=!waiting.controlHeld&&offer.approval?.({
      key:[waiting.slot,waiting.controlRevision,d.collab?.revision,d.collab?.round,grantVersion],
      title:final?'是否接受成员交付？':'是否允许负责人委派？',allowLabel,
      description:(p.name||'执行成员')+' · '+String(p.execution?.task||p.title||waiting.title).slice(0,40),
      ready:()=>!sending.current&&!busy,
      allow:()=>post(true),reject:()=>post(false)
    },fallback)
    return offer(box('at9-approval at143-consent',
      box('at9-links at145-extra',
        grantVersion&&h(TeamButton146,{type:'button',variant:'outline',size:'sm',className:TeamButton146==='button'?'at9-link at143-session':'at143-session',
          title:'允许本次及本会话后续同类委派，交付和单独要求的审批保持不变',
          disabled:busy||waiting.controlHeld,onClick:()=>post(true,true)},'本会话默认允许'),
        note?h(TeamInput146,{type:'text',value:memo,disabled:busy,maxLength:3000,'aria-label':'审批备注',placeholder:'审批备注（可选）',onChange:e=>setMemo(e.target.value)}):
          btn('添加备注',()=>showNote(true),'at9-link at143-note',busy)),
      card||fallback))
  }
  const manage=async action=>{
    if(busy||!data.group||!data.canPost)return
    setBusy(true);setIssue('')
    try{
      await api(action,{session:sid,id:p.thread,run:p.run,text:extra.trim()})
      updateExtra('');confirmStop(false);reload(v=>v+1);refresh(sid,true)
    }catch(e){setIssue(e.message)}finally{setBusy(false)}
  }
  const reply=!approvalOnly&&data.messages.findLast(m=>m.run===p.run&&m.thread===p.thread&&m.kind==='reply')
  const parent=p.parent&&data.projects?.find(t=>t.run===p.parent)
  const children=!approvalOnly&&data.projects?.filter(t=>t.parent===p.run)
  return box('at9-taskBody',
    !approvalOnly&&parent&&box('at9-subtle',(parent.member===p.member?'执行副本':'子任务')+' · 父任务 '+(parent.name||'原成员')+' #'+parent.run.slice(0,8)),
    children?.length>0&&box('at9-subtle','子任务 '+children.filter(t=>t.status==='done').length+' / '+children.length+' 已完成'),
    mismatch&&box('at9-error','审批阶段已更新。',btn('刷新审批',()=>refresh(sid,true),'at9-link')),
    issue&&box('at9-error',issue,btn('重新读取',()=>reload(v=>v+1),'at9-link')),
    !d&&!issue&&box('at9-subtle','正在读取任务…'),
    d&&!approvalOnly&&box('at9-progress',
      stages.length>0&&box('at9-row',span('at9-fill',d.collab?.paused?'已请求暂停':assignments.length?'成员分工':'执行步骤'),
        h('strong',null,done+' / '+stages.length)),
      stages.length>0&&h('progress',{value:done,max:stages.length,'aria-label':'已完成分工'}),
      ...stages.map(n=>h('div',{key:n.slot,className:'at9-step'},
        box('at9-row',span('at9-dot '+n.state),h('b',{className:'at9-fill'},n.claimed===false?'待认领':n.name),span('at9-subtle',stepState(n))),
        n.todo&&box('at9-small',n.todo),
        metrics(n)&&box('at9-subtle',metrics(n)),failureOf(n)&&box('at9-error',failureOf(n)))),
      !stages.length&&box('at9-subtle',statusName(d.status))),
    approvalOnly&&d&&!waiting&&!mismatch&&box('at9-subtle','审批状态已变化，请刷新后核对。'),
    approvalOnly&&(mismatch||issue||d&&!waiting)&&offer(btn('刷新审批',()=>{reload(v=>v+1);refresh(sid,true)},'at9-action')),
    waiting&&approvalOnly&&box('at9-approval at143-consent',
      box('at143-summary',h('strong',null,waiting.title),approvalDetails(waiting)),
      waiting.controlHeld&&box('at9-subtle','分工已暂停或停止，请先核对任务进度'),
      data.canPost&&consent()),
    waiting&&!approvalOnly&&box('at9-approval',
      h('strong',null,waiting.title),waiting.controlHeld&&box('at9-subtle','分工已暂停或停止，请先核对任务进度'),approvalDetails(waiting),
      data.canPost&&box('',h('input',{type:'text',value:memo,disabled:busy,maxLength:3000,'aria-label':'审批备注',placeholder:'审批备注（可选）',onChange:e=>setMemo(e.target.value)}),
        box('at9-row',btn('批准',()=>post(true),'at9-primary',busy||waiting.controlHeld),btn('拒绝',()=>post(false),'at9-action',busy)))),
    data.group&&!p.receipt&&d?.status==='running'&&data.canPost&&box('at9-approval',
      h('input',{type:'text',value:extra,onChange:e=>updateExtra(e.target.value),maxLength:4000,disabled:busy,
        placeholder:'补充给 '+p.name+' 的要求','aria-label':'补充要求'}),
      box('at9-links',btn('补充要求',()=>manage('intervene'),'at9-primary',busy||!extra.trim()),
        btn(stopping?'确认停止':'停止执行',()=>stopping?manage('stop'):confirmStop(true),'at9-link',busy),
        stopping&&btn('取消',()=>confirmStop(false),'at9-link',busy))),
    reply?.text&&p.kind!=='mention'&&h('details',{className:'at9-result'},
      h('summary',null,reply.name+' · '+(reply.phase||'回复')),box('at9-plain',reply.text)),
    box('at9-links',
      !approvalOnly&&p.sessionId&&btn('原始会话',()=>viewRun(sid,p),'at9-link')))
}
