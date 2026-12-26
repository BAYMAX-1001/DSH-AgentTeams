function AutomationPanel({session,bindingId,team,changed,inspect,group}){
  const [data,show]=useState(null),[busy,wait]=useState(false),[error,report]=useState('')
  const [draft,edit]=useState(null),[ask,confirm]=useState(null),[notice,tell]=useState('')
  const live=useRef(false),lock=useRef(false),seq=useRef(0),last=useRef('')
  const route={session,bindingId,team}
  const load=async(op='list',values={},quiet=false)=>{
    if(lock.current||quiet&&document.hidden)return
    const current=++seq.current
    if(!quiet){lock.current=true;wait(true);report('');tell('')}
    try{
      const result=await api('groupAutomation',{...route,op,...values})
      if(!live.current||seq.current!==current)return
      if(result.session!==session||result.team!==team||result.bindingId!==bindingId||!Array.isArray(result.rules))
        throw Error('请重新打开原团队会话。')
      const progress=JSON.stringify(result.rules.map(r=>r.history.map(l=>l.jobs.map(j=>[j.run,j.status,j.reply]))))
      if(op==='list'&&last.current&&last.current!==progress)changed?.()
      last.current=progress
      show(result)
      if(op!=='list'){
        edit(null);confirm(null);changed?.()
        if(op==='edit'||op==='create')tell('已保存并停用。确认要求和成员后可启用。')
        if(op==='delete')tell('已删除规则和运行记录。原群交付已保留。')
      }
    }catch(e){
      if(live.current&&seq.current===current){
        report(e.message||'请刷新后核对自动化状态。')
        if(op==='list')show(null)
      }
    }finally{
      if(!quiet){lock.current=false;if(live.current&&seq.current===current)wait(false)}
    }
  }
  useEffect(()=>{
    live.current=true;load()
    return ()=>{live.current=false;seq.current++}
  },[])
  const watching=!ask&&!draft&&data?.rules.some(r=>r.enabled||r.history.some(l=>l.jobs.some(j=>currentRun(j.status))))
  useEffect(()=>{
    if(!watching)return
    const timer=setInterval(()=>load('list',{},true),15000)
    return ()=>clearInterval(timer)
  },[watching])
  const when=ts=>new Date(ts).toLocaleString('zh-CN',{timeZone:data.zone,month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
  const cadence=r=>r.cadence==='interval'?'每 '+r.minutes+' 分钟':(r.cadence==='daily'?'每天 ':'周一至周五 ')+r.time
  const begin=r=>{
    tell('');report('');confirm(null)
    edit({scope:data.scope,id:r?.id,revision:r?.revision,title:r?.title||'',text:r?.text||'',
      members:r&&!r.needsReview?r.targets.map(a=>a.id):[],cadence:r?.cadence||'daily',time:r?.time||'09:00',minutes:r?.minutes||60})
  }
  const change=patch=>edit({...draft,...patch})
  const editor=()=>box('at48-form',
    h('strong',null,draft.id?'编辑自动化':'新建自动化'),
    h('label',null,'规则名称',input(draft.title,title=>change({title}),'如「晨间简报」')),
    h('label',null,'执行要求',input(draft.text,text=>change({text}),'汇总本群昨天的交付，标出未解决的问题和今天的优先事项。',4000,true)),
    h('div',null,'执行成员 · 可并行选择 1–3 人',
      ...data.members.map(a=>h('div',{key:a.id,className:'at48-check'},check(a.name+' · '+a.model,draft.members.includes(a.id),
        on=>change({members:on?[...draft.members,a.id]:draft.members.filter(id=>id!==a.id)}),
        !draft.members.includes(a.id)&&draft.members.length>=3)))),
    h('label',null,'执行频率',opts([['daily','每天'],['weekdays','周一至周五'],['interval','固定间隔']],draft.cadence,
      cadence=>change({cadence}),'执行频率')),
    draft.cadence==='interval'?h('label',null,'执行间隔',opts(data.intervals.map(n=>[n,n+' 分钟']),draft.minutes,
      n=>change({minutes:Number(n)}),'执行间隔')):
      h('label',null,'执行时间 · '+data.zone,h('input',{type:'time',value:draft.time,onChange:e=>change({time:e.target.value})})),
    h('small',null,'保存后保持停用。启用后仅在此会话执行。'),
    box('at16-row',btn('取消',()=>edit(null),'',busy),btn('保存规则',()=>load(draft.id?'edit':'create',draft),'at48-main',
      busy||!draft.title.trim()||!draft.text.trim()||!draft.members.length||draft.cadence!=='interval'&&!draft.time)))
  const replies=new Map(group.filter(m=>m.kind==='reply'&&!m.deleted).map(m=>[m.key,m]))
  const delivery=(j,n)=>{
    if(!j.run)return h('div',{key:n},j.label)
    const reply=j.reply&&replies.get(j.reply)
    const visible=reply&&reply.run===j.run&&reply.thread===j.thread
    return h('div',{key:j.run},
      visible?h('details',null,h('summary',null,j.name+' · 查看交付'),
        box('at48-text',reply.text),btn('查看任务进度 ›',()=>inspect(j),'at48-detail',busy)):
        btn(j.name+' · '+j.label+' ›',()=>inspect(j),'at48-detail',busy),
      (j.status==='blocked'||j.status==='interrupted')&&h('small',null,j.detail,' ',j.advice))
  }
  const entry=(log,i)=>h('div',{key:i,className:'at48-log'},
    h('small',null,when(log.created),' · ',log.planned?'定时':'手动',log.state==='started'?'':log.state==='skipped'?' · 已跳过':' · 未启动'),
    log.reason&&h('div',{className:log.state==='failed'?'at16-error':''},log.reason),
    ...log.jobs.map(delivery))
  const rule=r=>{
    const {id,revision}=r,values={id,revision,scope:data.scope}
    const question=ask?.id===id
    const actions={enable:'启用',run:'立即运行',delete:'删除'}
    const askFor=op=>{tell('');confirm({...values,op})}
    const members=r.targets.map(a=>a.name).join('、')
    return h('section',{key:id,className:'at48-rule'},
      box('at16-row',h('strong',{className:'at16-fill'},r.title),
        r.enabled?span('at48-active','已启用'):h('small',null,'已停用')),
      h('div',null,members,' · ',cadence(r)),
      r.enabled&&h('small',null,'下次执行 · '+when(r.next)),
      r.needsReview&&box('at16-error','成员、权限或时区已变化，请编辑并重新确认。'),
      question?box('at16-note',
        ask.op==='delete'?'删除规则和这份运行记录？已提交的任务和原群交付会保留。':
          '确认'+actions[ask.op]+'？'+members+' 将使用各自的模型在本会话执行，可能产生费用。'+(ask.op==='run'?'手动运行不会启用规则。':''),
        ask.op!=='delete'&&box('at48-text',r.text),
        box('at16-row',btn('取消',()=>confirm(null),'',busy),
          btn('确认'+actions[ask.op],()=>load(ask.op,{...ask,confirmed:true}),ask.op==='delete'?'at48-danger':'at48-main',busy))):
        h(React.Fragment,null,
          h('details',null,h('summary',null,'查看要求'),box('at48-text',r.text)),
          box('at16-row at48-actions',
            r.enabled?btn('停用',()=>load('disable',values),'at48-main',busy):btn('启用',()=>askFor('enable'),'at48-main',busy||r.needsReview),
            btn('立即运行',()=>askFor('run'),'',busy||r.needsReview),
            btn('编辑',()=>begin(r),'',busy),btn('删除',()=>askFor('delete'),'at48-danger',busy))),
      r.history.length?entry(r.history[0],0):h('small',null,'还没有运行记录。'),
      r.history.length>1&&h('details',null,h('summary',null,'更早记录 · '+(r.history.length-1)),...r.history.slice(1).map(entry)))
  }
  return h('section',{className:'at48','aria-label':'团队自动化'},
    box('at16-row',h('strong',{className:'at16-fill'},'团队自动化'),
      !draft&&!ask&&btn(busy?'加载中…':'刷新',()=>load(),'at16-refresh',busy),
      data&&!draft&&!ask&&btn('新建规则',()=>begin(),'at48-main',busy||!data.members.length||data.rules.length>=12)),
    error&&h('div',{className:'at16-error',role:'alert'},error),
    notice&&h('small',{role:'status'},notice),
    data&&h(React.Fragment,null,
      h('small',null,'按 DSH 主机时间执行 · '+data.zone,'。仅限本群授权的记录、附件和知识，交付文字，不外发。',data.approval?'本团队仍需审批。':''),
      !data.members.length&&h('small',null,'请先在团队中启用至少一名负责人以外的成员。'),
      draft?editor():data.rules.length?data.rules.map(rule):h('div',null,'还没有规则。可定时整理进展或检查遗漏。'),
      h('small',null,'需保持 DSH 运行。会话忙碌或延误超过 5 分钟时跳过。本轮失败、中断或被拒绝时停用。停用不终止已提交的分工。')))
}
function AttentionCenter({sources,open,native=false,changed,automation,workerAlerts=[],workerAction}){
  const [expanded,expand]=useState(false),[filter,choose]=useState(''),[tab,view]=useState('alerts')
  const [result,publish]=useState(null),[issue,report]=useState(''),[busy,wait]=useState(false)
  const [day,pickDay]=useState(0),[onlyUnread,unreadOnly]=useState(false)
  const mounted=useRef(false),seq=useRef(0),lock=useRef(false)
  const available=sources.filter(s=>s.session)
  const selected=available.filter(s=>native||!filter||s.session===filter)
  const signature=JSON.stringify(selected.map(s=>[s.session,s.bindingId]))
  const rows=signature===result?.key?result.rows:[]
  const known=selected.reduce((n,s)=>n+(s.unread||0),0)
  const unread=expanded&&rows.length?rows.reduce((n,s)=>n+s.unread,0):known
  const link=(s,extra={})=>({session:s.session,bindingId:s.bindingId,...extra})
  const load=async(quiet=false)=>{
    if(lock.current||!mounted.current||quiet&&document.hidden)return
    const task=++seq.current
    if(!quiet)wait(true)
    try{
      const results=await Promise.allSettled(selected.map(async s=>{
        const r=await api('attention',link(s))
        if(r.session!==s.session||!r.settings||!Array.isArray(r.alerts)||!Array.isArray(r.daily))throw Error('当前会话已改变，请重新打开。')
        return {...r,source:s}
      }))
      if(!mounted.current||task!==seq.current)return
      const problem=results.find(r=>r.status==='rejected')
      report(problem?.reason?.message||'')
      const fresh=results.filter(r=>r.status==='fulfilled').map(r=>r.value)
      publish({key:signature,rows:fresh})
      if(fresh.some(r=>(r.settings.interval?r.unread:0)!==(r.source.unread||0)))changed?.()
    }finally{if(mounted.current&&task===seq.current)wait(false)}
  }
  useEffect(()=>{
    mounted.current=true
    if(expanded)load()
    return ()=>{mounted.current=false;seq.current++}
  },[signature,expanded])
  // Refresh one open panel after the native count changes. Never start
  // background scans for a source where the user switched them off.
  const stamp=JSON.stringify(selected.map(s=>s.unread||0))
  const lastStamp=useRef(stamp)
  useEffect(()=>{
    if(lastStamp.current!==stamp&&expanded&&!busy)load(true)
    lastStamp.current=stamp
  },[stamp])
  const act=async(row,action,extra)=>{
    if(lock.current||busy)return
    const current=++seq.current
    lock.current=true;wait(true);report('')
    try{
      const r=await api(action,link(row.source,extra))
      if(!mounted.current||current!==seq.current)return
      if(action==='attentionOpen'){
        if(r.task?.sourceSession!==row.session||r.task?.bindingId!==row.source.bindingId||
           r.thread!==extra.thread||r.run!==extra.run)throw Error('任务已变化，请刷新。')
        changed?.()
        await open(r)
      }else{
        if(r.session!==row.session)throw Error('工作区已变更，请刷新。')
        changed?.()
        publish({key:signature,rows:rows.map(a=>a.session===row.session?{...r,source:a.source}:a)})
      }
    }catch(e){if(mounted.current&&current===seq.current)report(e.message)}
    finally{lock.current=false;if(mounted.current&&current===seq.current)wait(false)}
  }
  if(!available.length)return null
  const alerts=rows.flatMap(r=>r.alerts.map(a=>({...a,row:r}))).sort((a,b)=>Number(a.seen)-Number(b.seen)||
    Number(['done','code'].includes(a.kind))-Number(['done','code'].includes(b.kind))||b.since-a.since)
  const items=alerts.filter(a=>!onlyUnread||!a.seen)
  const count=name=>rows.reduce((sum,r)=>sum+(r.counts?.[name]||0),0)
  const option=(value,name)=>h('option',{key:value,value},name)
  const tabBtn=(id,label)=>h('button',{type:'button',className:'at16-'+id,'aria-pressed':tab===id,onClick:()=>view(id)},label)
  const line=(a,i)=>{
    const call=action=>act(a.row,action,{token:a.token,thread:a.thread,run:a.run})
    return h('div',{key:a.token,className:'at16-entry'+(a.seen?' at16-seen':''),'data-priority':['blocked','approval','stalled','stopped'].includes(a.kind)?'high':'normal'},
      box('at16-row',h('span',{className:'at16-kind'},a.label),h('small',{className:'at16-fill'},native?'':a.row.source.label),
        h('small',null,format(a.since)),a.seen?h('small',null,'已读'):btn('标为已读',()=>call('attentionRead'),'at16-ack',busy)),
      btn(a.title+' ›',()=>call('attentionOpen'),'at16-title',busy),h('small',null,a.suggestion))
  }
  const setup=r=>{
    const settings=r.settings
    const select=(name,label,choices)=>h('label',null,label,h('select',{'aria-label':label,value:settings[name],disabled:busy,
      onChange:e=>act(r,'watchSettings',{revision:settings.revision,interval:settings.interval,slow:settings.slow,[name]:Number(e.target.value)})},
      ...choices.map(n=>option(n,n?n+' 分钟':'关闭自动巡检'))))
    return h('div',{key:r.session,className:'at16-settings'},!native&&h('strong',null,r.source.label),
      select('interval','巡检间隔',[0,1,5,15,30]),select('slow','执行较久提醒',[1,5,10,15,30,60]),
      h('small',null,'仅检查本会话创建的任务。关闭后可手动刷新。上次检查 '+format(settings.checked)))
  }
  const daily=r=>{
    const d=r.daily[day]
    if(!d)return null
    const status={interrupted:'中断',rejected:'驳回',blocked:'受阻',done:'交付'}
    return h('section',{key:r.session,className:'at16-day'},
      !native&&h('strong',null,r.source.label),
      box('at16-row',h('strong',null,d.deliveries.length+' 次交付'),h('small',null,d.problems.length+' 次中断或异常')),
      ...[...d.deliveries,...d.problems].sort((a,b)=>b.created-a.created).map((a,i)=>h('div',{key:i},
        h('small',null,format(a.created).split(' ').at(-1)+' · '+status[a.status]+' · '),a.title,
        h('small',null,a.round>1?' · 第 '+a.round+' 轮':'',a.archived?' · 已归档':''))),
      !d.deliveries.length&&!d.problems.length&&h('small',null,'当日没有交付或异常记录。'))
  }
  return h('section',{className:'at16','aria-label':'待处理中心'},
    h('style',null,attentionStyle),
    h('button',{type:'button',className:'at16-head','aria-expanded':expanded,disabled:busy,
      onClick:()=>{expand(!expanded);report('')}},
      h('svg',{viewBox:'0 0 24 24','aria-hidden':true},h('path',{d:'M5 16v-6a7 7 0 0 1 14 0v6l2 2H3zM10 21h4'})),
      box('at16-fill','待处理中心'),unread>0&&h('span',{className:'at16-badge'},unread+' 未读'),
      workerAlerts.length>0&&h('span',{className:'at16-badge'},workerAlerts.length+' 项分工需关注'),
      h('small',null,expanded?'收起':automation?'提醒、日报与自动化':'提醒与日报'),
      native&&glyph(expanded?'down':'chev','at26-caret')),
    expanded&&box('at16-body',
      !native&&h('select',{'aria-label':'提醒来源',disabled:busy,value:filter,onChange:e=>{choose(e.target.value);report('')}},
        option('','全部工作区 · 团队会话'),...available.map(s=>option(s.session,s.label))),
      box('at16-row',box('at16-fill at16-tabs',tabBtn('alerts','提醒'),tabBtn('report','日报'),
        automation&&tabBtn('automation','自动化'),tabBtn('settings','巡检设置')),
        tab!=='automation'&&btn(busy?'检查中…':'刷新',()=>load(),'at16-refresh',busy)),
      tab==='automation'&&automation&&h(AutomationPanel,{key:signature,...automation,changed}),
      tab!=='automation'&&issue&&h('div',{className:'at16-error',role:'alert'},issue),
      !selected.length&&h('small',null,'请先选择有效的会话。'),
      rows.length>0&&tab!=='settings'&&tab!=='automation'&&box('at16-row',h('small',{className:'at16-fill'},
        '当前执行 '+count('active')+' · 排队 '+count('queued')+' · 暂停 '+count('paused')+' · 待审批 '+count('approval')),
        tab==='alerts'&&h('label',null,h('input',{type:'checkbox',checked:onlyUnread,onChange:e=>unreadOnly(e.target.checked)}),' 只看未读')),
      tab==='alerts'&&workerAlerts.length>0&&box('at16-list',...workerAlerts.map(p=>
        h('div',{className:'at16-item',key:p.run},
          btn(p.name+' · '+p.execution.monitor.title+' ›',()=>automation.inspect(p),'at16-title',busy),
          h('small',null,p.execution.monitor.detail),workerAction?.(p)))),
      rows.length>0&&tab==='alerts'&&box('at16-list',...items.map(line),!items.length&&!workerAlerts.length&&h('small',null,onlyUnread?'已全部阅读。':'当前没有待处理的提醒。')),
      rows.length>0&&tab==='report'&&h(React.Fragment,null,
        h('select',{'aria-label':'日报日期',value:day,onChange:e=>pickDay(Number(e.target.value))},
          ...rows[0].daily.map((d,i)=>option(i,d.day+(i===0?' · 今天':i===1?' · 昨天':'')))),
        box('at16-list',...rows.map(daily)),box('at16-note','下一步建议 · ',alerts.find(a=>!a.seen)?.suggestion||rows[0].next)),
      tab==='settings'&&box('at16-list',...rows.map(setup),
        h('small',null,'本机自动巡检不调用模型，不发送外部通知。'))))
}
