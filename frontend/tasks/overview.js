function GroupOverview({sid,data,select,close}){
  const [history,showHistory]=useState(false),[offset,page]=useState(0)
  const [rows,setRows]=useState(null),[version,reload]=useState(0),[issue,report]=useState('')
  const [busy,wait]=useState(false),lock=useRef(false)
  useEffect(()=>{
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
  },[sid,data.bindingId,data.team,offset,history,version])
  const change=(i,old=history)=>{page(i);showHistory(old);setRows(null);report('');reload(v=>v+1)}
  const jump=async row=>{
    if(lock.current)return
    lock.current=true;wait(true);report('')
    try{
      const {session,team,bindingId,run,thread}=row
      const value=await api('groupLocate',{session,team,bindingId,run,thread})
      if(value.sessionId!==session||value.thread!==thread||value.run!==run)throw Error('原任务已变化，请刷新。')
      if(session===sid){select(run);close()}
      else await navigate(session,{run,thread})
    }catch(e){report(e.message)}
    finally{lock.current=false;wait(false)}
  }
  return h('section',{className:'at18-board at26-fields','aria-label':'全部团队任务'},
    toolHeading('grid','全部团队任务',true,close,'at35-close'),
    box('at26-fields',
      box('at9-subtle','仅所有者可见。查看各团队会话的分工，点击任务回到原会话。'),
      box('at9-links',btn('进行中',()=>change(0,false),history?'at9-link':'at9-action',busy),
        btn('历史回看',()=>change(0,true),'at35-history '+(history?'at9-action':'at9-link'),busy),
        btn('刷新',()=>change(offset),'at9-link',busy)),
      issue&&box('at9-error',issue),
      !rows&&!issue&&box('at9-subtle','正在读取…'),
      rows&&!rows.items.length&&box('at9-subtle',history?'本页没有可回看的记录。':'本页没有进行中的分支。'),
      ...(rows?.items||[]).map(row=>h('button',{key:row.run,type:'button',className:'at35-entry',disabled:busy,
        onClick:()=>jump(row)},span('at9-subtle',[row.workspace,row.teamName,format(row.updated)].filter(Boolean).join(' · ')),
        h('strong',null,(row.name||'原成员')+' · '+row.label),
        span('at9-ell',row.title),row.reason&&span('at9-subtle',row.reason))),
      rows&&box('at9-links',offset>0&&btn('上一页',()=>change(Math.max(0,offset-20)),'at9-link',busy),
        rows.nextOffset!=null&&btn('下一页',()=>change(rows.nextOffset),'at9-link',busy))))
}
function TaskView({sid,data,project:p,approvalOnly=false}){
  const [value,setValue]=useState(null),[issue,setIssue]=useState(''),[version,reload]=useState(0)
  const [busy,setBusy]=useState(false),[memo,setMemo]=useState('')
  const [extra,updateExtra]=useState(''),[stopping,confirmStop]=useState(false)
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
  },[sid,p.thread,p.run,p.status,version,busy])
  useEffect(()=>{setMemo('')},[value?.waiting?.slot])
  const d=value?.run===p.run?value:null
  const all=d?.stages||[],assignments=all.filter(n=>n.phase==='执行任务'||n.native)
  const stages=assignments.length?assignments:all
  const done=stages.filter(n=>n.state==='done').length
  const waiting=d?.waiting
  const post=async yes=>{
    if(!waiting||busy||!data.canPost)return
    setBusy(true);setIssue('')
    try{
      await api('approve',{...(isWorkspace(data)?{session:sid}:{}),id:d.id,run:p.run,slot:waiting.slot,revision:d.collab?.revision,round:d.collab?.round,yes,note:memo})
      setMemo('');setValue(null);refresh(sid,true)
    }catch(e){setIssue(e.message)}
    finally{setBusy(false)}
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
  return box('at9-taskBody',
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
    waiting&&box('at9-approval',
      h('strong',null,waiting.title),box('at9-plain',waiting.details),
      data.canPost&&box('',h('input',{type:'text',value:memo,disabled:busy,maxLength:3000,'aria-label':'审批备注',placeholder:'审批备注（可选）',onChange:e=>setMemo(e.target.value)}),
        box('at9-row',btn('批准',()=>post(true),'at9-primary',busy),btn('拒绝',()=>post(false),'at9-action',busy)))),
    data.group&&!p.receipt&&d?.status==='running'&&data.canPost&&box('at9-approval',
      h('input',{type:'text',value:extra,onChange:e=>updateExtra(e.target.value),maxLength:4000,disabled:busy,
        placeholder:'补充给 '+p.name+' 的要求','aria-label':'补充要求'}),
      box('at9-links',btn('补充要求',()=>manage('intervene'),'at9-primary',busy||!extra.trim()),
        btn(stopping?'确认停止':'停止执行',()=>stopping?manage('stop'):confirmStop(true),'at9-link',busy),
        stopping&&btn('取消',()=>confirmStop(false),'at9-link',busy))),
    reply?.text&&p.kind!=='mention'&&h('details',{className:'at9-result'},
      h('summary',null,reply.name+' · '+(reply.phase||'回复')),box('at9-plain',reply.text)),
    box('at9-links',
      !approvalOnly&&p.sessionId&&btn('原始会话',()=>ctx.uiWorkspace.openSession(p.sessionId),'at9-link')))
}
