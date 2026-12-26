function WindowContent({sid,data,options,nav,busy,act,archive}){
  const t=data.currentTask,d=data.detail,c=d.collab||{},waiting=d.waiting
  const [adding,show]=useState(!!options?.supplement),[draft,write]=useState(''),[target,pick]=useState('')
  const [note,memo]=useState(''),[confirm,ask]=useState(''),[feedback,tell]=useState('')
  const input=useRef(null),pending=useRef(null),locked=useRef(null)
  const stamp=windowStamp(data),running=currentRun(t.status)
  const allow=!!stamp&&!t.archived&&mayPost(data)&&!data.pending&&data.active!==false&&
    d.id===t.thread&&d.run===t.run&&d.owner===data.team&&t.bindingId===data.bindingId&&(!t.session||t.session===sid)
  const base={session:sid,id:t.thread,...stamp}
  const toggle=value=>{
    show(value);tell('')
    if(value)requestAnimationFrame(()=>input.current?.focus())
  }
  useEffect(()=>{if(options?.supplement)toggle(true)},[nav,options?.supplement])
  useEffect(()=>{memo('');ask('')},[t.run,waiting?.slot,archiveVersion(t)])
  const post=(name,params)=>act(async()=>{
    await api(name,{...base,...params})
    ask('');memo('');tell(name==='hold'&&params.paused?'已请求暂停，执行中的调用会先完成。':'')
  })
  const follow=()=>act(async()=>{
    const text=draft.trim()
    if(!canFollow(data)||!text)return
    if(locked.current&&locked.current!==JSON.stringify(stamp))
      throw Error('任务或分工已变化。请核对要求后点击「沿用草稿」。')
    const body={...base,text,target:target||undefined}
    const signature=JSON.stringify(body)
    if(pending.current?.signature!==signature)pending.current={signature,id:newMessageId()}
    const res=await api('followTask',{...body,requestId:pending.current.id})
    if(res.thread!==t.thread)throw Error('未能核对本次补充，请刷新查看进度。')
    pending.current=null;locked.current=null;show(false);write('');pick('')
    tell(res.run!==t.run?'已提交新一轮任务。':'补充要求'+(res.delivery||'已提交')+'。')
  })
  const stages=(d.stages||[]).filter(s=>taskRecord(t,s)),plan=stages.filter(n=>n.phase==='执行任务')
  const targets=data.members.filter(a=>taskMember(data,a))
  const stale=locked.current&&locked.current!==JSON.stringify(stamp)
  const records=(d.messages||[]).filter(m=>taskRecord(t,m)&&m.run===t.run&&['reply','peer','notice','user','intervention'].includes(m.kind))
  const files=(d.files||[]).filter(f=>taskRecord(t,f)&&safeLocalPath(f.path))
  const download=f=>h('button',{className:'at9-link at9-row',key:f.path,type:'button',title:f.path+' · '+bytes(f.size),
    disabled:busy||f.size>16777216,onClick:()=>act(async()=>{
      const file=await api('download',{id:t.thread,path:f.path,session:sid})
      const el=document.createElement('a')
      const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(file.data),c=>c.charCodeAt(0))],{type:'application/octet-stream'}))
      el.href=url;el.download=file.name;el.click();setTimeout(()=>URL.revokeObjectURL(url),30000)
    })},glyph('clip'),span('at9-ell',f.path),f.size>16777216?'超过 16 MB':'下载')
  const board=useTaskBoard({sid,data,base,allow,busy,act,stages,plan,files,letters:records,download})
  const letters=records.filter(m=>!stages.length||m.kind!=='peer').reverse()
  const latestReply=letters.find(m=>m.kind==='reply')
  const delivery=m=>h('details',{key:m.seq||m.time,className:'at9-result at10-letter'},
    h('summary',null,(m.kind==='notice'?'进度':m.kind==='user'||m.kind==='intervention'?'我':m.name||'成员')+
      (m.to?' → '+m.to:'')+' · '+(m.delivery||m.phase||tick(m.time))),
    box('at9-plain',m.text),m.deliveryReason&&box('at9-subtle',m.deliveryReason))
  return h('section',{className:'at10-window'},
    box('at9-row at10-summaryRow',span('at9-state '+t.status,taskState(t)),span('at9-subtle at9-ell',t.updated&&format(t.updated))),
    h('h2',null,t.title),
    t.queued&&box('at9-empty','等待前面的任务释放名额。当前并行上限 '+t.limit+' 项。'),
    t.archived?btn('恢复此任务',()=>archive(t),'at9-action at9-wide at10-archive',busy):
    allow&&box('at10-actions',
      canFollow(data)&&btn(adding?'收起补充':running?'补充要求':'继续任务',()=>toggle(!adding),'at9-primary at10-supplement',busy),
      c.canPause&&btn(c.paused?'解除暂停':'暂停任务',()=>post('hold',{paused:!c.paused}),'at9-action at10-hold',busy),
      running&&t.status!=='recovering'&&btn('停止',()=>ask('stop'),'at9-link at10-stop',busy),
      !running&&d.resumable&&btn('恢复执行',()=>ask('resume'),'at9-action at10-resume',busy),
      !running&&!t.queued&&btn('归档',()=>archive(t),'at9-link at10-archive',busy)),
    confirm&&allow&&box('at9-approval',
      confirm==='stop'?'确认停止这一项任务？已经写入的内容会保留。':'请先确认上一步没有重复写入的风险，再恢复未完成的步骤。',
      box('at9-links',btn(confirm==='stop'?'确认停止':'确认恢复',()=>post(confirm,{}),'at9-primary at10-execute',busy),
        btn('取消',()=>ask(''),'at9-action',busy))),
    feedback&&box('at9-subtle',feedback),
    adding&&canFollow(data)&&box('at9-form at10-compose',
      h('label',null,'交给谁',opts([['','本任务负责人'],...targets.filter(a=>a.id!==data.leader).map(a=>[a.id,'@'+a.name])],target,id=>{
        if(!locked.current)locked.current=JSON.stringify(stamp)
        pick(id)
      },'接收成员')),
      h('label',null,running?'补充要求':'继续本任务',h('textarea',{rows:4,ref:input,maxLength:running?4000:16000,
        value:draft,disabled:busy,'aria-label':'补充要求',placeholder:running?'补充本次执行的具体要求…':'输入下一轮的具体要求…',
        onChange:e=>{if(!locked.current)locked.current=JSON.stringify(stamp);write(e.target.value)}})),
      stale&&box('at9-error','分工或轮次已变，请重新核对。',
        btn('沿用草稿',()=>{locked.current=JSON.stringify(stamp);pick('');tell('已按当前轮次更新，请核对收件人。')},'at9-link')),
      btn(running?'发送补充':'开始下一轮',follow,'at9-primary at10-follow',busy||stale||!draft.trim()||!!target&&!targets.some(a=>a.id===target))),
    waiting&&box('at9-approval',h('strong',null,waiting.title),box('at9-plain',waiting.details),
      allow&&box('',h('input',{type:'text',value:note,disabled:busy,maxLength:3000,'aria-label':'审批备注',placeholder:'审批备注（可选）',
        onChange:e=>memo(e.target.value)}),
        box('at9-row',btn('批准',()=>post('approve',{slot:waiting.slot,yes:true,note}),'at9-primary at10-approve',busy),
          btn('拒绝',()=>post('approve',{slot:waiting.slot,yes:false,note}),'at9-action at10-reject',busy)))),
    t.code===true&&h(SourceReview,{key:[sid,t.thread,t.run,t.status,archiveVersion(t)].join('/'),sid,data,busy,act}),
    board,
    latestReply?.text&&box('at10-output',h('h3',null,t.status==='done'?'任务交付':'最新回复'),
      box('at9-subtle',latestReply.name,' · ',latestReply.phase||tick(latestReply.time)),
      box('at9-plain',latestReply.text)),
    files.length>0&&box('at10-files',h('h3',null,'任务文件',span('at9-count',files.length)),...files.map(download)),
    letters.some(m=>m!==latestReply)&&h('h3',null,'本轮消息'),
    ...letters.filter(m=>m!==latestReply).map(delivery))
}
