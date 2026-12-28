function workRow(p,m){
  const removed=m?.deleted||p.execution?.task===null
  const task=removed?'原要求已移除':m?.edited?m.text:p.todo||m?.text||p.execution?.task||'原要求不可用'
  const status=p.execution?.label||p.receipt.label||statusName(p.status)
  const available=!removed&&p.receipt.version&&p.receipt.actions?.includes('supplement')
  return {p,task,status,available}
}
function replacementMembers(data,p){
  const assigned=new Set(p.plan?data.projects.filter(x=>x.plan===p.plan&&!x.receipt?.nextRun).map(x=>x.member):[])
  return data.members.filter(a=>a.enabled&&a.id!==p.member&&!a.isLeader&&a.id!==data.leader&&!assigned.has(a.id))
}
// The choice lives in the native command chip, not in the changing
// order of the session feed. Replacing that single editor node keeps
// typed text, references, undo history and the host's submit controls.
function MemberWork({sid,data,input,member}){
  const [,run,version]=input.claim.name.split(':')
  const messages=new Map((data.group||[]).filter(m=>m.kind==='user'&&m.run).map(m=>[m.run,m]))
  const rows=data.projects.filter(p=>p.member===member.id&&p.receipt&&p.run&&p.thread)
    .map(p=>workRow(p,messages.get(p.run))).reverse()
  const active=rows.filter(r=>r.available),past=rows.filter(r=>!r.available)
  const selected=rows.find(r=>r.p.run===run),expired=!!run&&(!selected?.available||selected.p.receipt.version!==version)
  const [expanded,show]=useState(null)
  const list=expanded??(!run&&active.length>0)
  const staleHint=run==='expired'?'草稿已恢复，请重新选择要补充的任务。':
    selected&&!selected.available?'所选任务已结束或暂时无法补充，请重新选择。':'任务状态已更新，请核对后重新选择。'
  const [issue,report]=useState('')
  const bind=row=>{
    const field=facade(sid),state=field?.state.getSnapshot()
    if(!field||state!==input||state.phase!=='claimed'||field.editor?.isComposing?.())
      return report('草稿已变更，请再选一次。')
    if(row&&(!validTopicMedia79(state)||state.occurrences?.some(o=>!isPicture(o))||state.quotes?.length||field.draftSnapshot?.quotes?.length))
      return report('请检查附件是否有效，移除其他引用后再补充。')
    const next=row?supplementClaim(sid,data,member,row.p):claim(sid,data.team,member)
    if((row||run)&&!field.beginCommand(next,{start:0,end:1,draftRev:state.draftRev}))
      return report('未能切换任务，请核对输入内容后重试。')
    show(false);report('');field.focus()
  }
  const order=row=>{
    const {p,status,task,available}=row
    const label=[p.node&&'步骤 '+p.node,p.stage&&'第 '+p.stage+' 步',p.created&&format(p.created),'#'+p.run.slice(0,8)].filter(Boolean).join(' · ')
    return h('div',{key:p.run,className:'at42-order','data-work-run':p.run},
      h('button',{type:'button',className:'at9-taskTitle',title:task,disabled:!available,
        'aria-pressed':p.run===run&&!expired,onClick:()=>bind(row)},
        span('at9-row',span('at9-state '+p.status,status),span('at9-subtle at9-ell',label)),
        span('at9-plain',task)),
      btn(p.receipt.actions?.includes('rework')?'查看与返工':'查看任务',()=>openRun(sid,p),'at9-link'))
  }
  return h('div',{className:'at42-work',role:'group','aria-label':member.name+' 的任务选择'},
    box('at9-row',h('strong',{className:'at9-ell'},'@'+member.name),
      h('button',{type:'button',className:'at9-action','aria-pressed':!!run,'aria-expanded':list,disabled:!rows.length,
        onClick:()=>{report('');show(!list)}},'继续原任务',active.length?' · '+active.length:'',list?' ▴':' ▾'),
      h('button',{type:'button',className:'at9-action','aria-pressed':!run,onClick:()=>bind(null)},
        member.isLeader?'直接发给负责人':'另开一单'),
      !run&&span('at9-subtle',list&&active.length?'点选下方任务后再补充。':member.isLeader?'发到当前会话。':'发送会新建分工。')),
    run&&selected&&box('at42-target',h('b',null,'已选'),span('at9-ell at9-fill',selected.task),
      span('at9-state '+selected.p.status,selected.status),btn('查看任务',()=>openRun(sid,selected.p),'at9-link')),
    run&&!expired&&box('at9-subtle','仅补充所选分工。附件交给该成员，文字和文件名保留在团队记录中。最多 8 张图片（合计 6 MB）和 1 个文件（6 MB）。'),
    (issue||expired)&&h('div',{className:'at9-error',role:'alert'},issue||staleHint,' 不会自动改投。'),
    list&&box('at42-list',...active.map(order),
      past.length>0&&h('details',{open:!active.length||undefined},h('summary',null,'已结束或暂不可补充 · '+past.length),...past.map(order)),
      !rows.length&&box('at9-subtle','暂无可补充的任务。')))
}
const priorities43b={high:'高',normal:'普通',low:'低'}
const ongoing43b=p=>p.run&&p.thread&&p.member&&p.receipt?.version&&!p.receipt.nextRun&&
  (currentRun(p.status)||p.status==='queued')
const same43b=(p,t)=>p.run===t.run&&p.thread===t.thread&&p.member===t.member
// Use the same room snapshot and receipt as the side pane. The full
// identity stays on each button even when a priority change moves it.
function TaskBar({sid,data,input,useAccess}){
  const allowed=useAccess?.('session/prompt')
  const [expanded,expand]=useState(false),[selected,select]=useState(null)
  const [form,edit]=useState(null),[issue,report]=useState(''),[busy,working]=useState(false)
  const lock=useRef(false),mounted=useRef(false)
  onLayout(()=>{mounted.current=!!allowed;return ()=>{mounted.current=false}},[allowed])
  const {team,bindingId}=data,origin=ctx.sessions.binding(sid)?.ctx
  const rank=p=>p.receipt.priority==='high'?0:p.receipt.priority==='low'?2:1
  const items=data.projects.filter(ongoing43b).sort((a,b)=>rank(a)-rank(b))
  // Keep only the explicitly selected branch during a stop and review.
  // A successful delivery, replacement or navigation closes the controls.
  const chosen=selected&&data.projects.find(p=>same43b(p,selected)&&p.receipt?.version&&!p.receipt.nextRun&&
    (ongoing43b(p)||['cancelled','interrupted','blocked'].includes(p.status)))
  useEffect(()=>{
    if(selected&&!chosen){select(null);edit(null);report('')}
    if(!items.length)expand(false)
  },[!!chosen,items.length])
  const valid=d=>allowed&&d?.sessionId===sid&&d.kind==='team'&&d.team===team&&d.bindingId===bindingId&&
    bindingId&&d.active&&!d.pending&&mayPost(d)
  if(!valid(data)||!items.length&&!chosen)return null
  const requests=new Map((data.group||[]).filter(m=>m.kind==='user'&&m.run).map(m=>[m.run,m]))
  const info=p=>workRow(p,requests.get(p.run))
  const bound=items.find(p=>input.claim?.name==='agentteams-'+p.member+':'+p.run+':'+p.receipt.version)
  const ticket=p=>({session:sid,team,bindingId,thread:p.thread,run:p.run,member:p.member,version:p.receipt.version})
  const stale='任务状态或会话已变更，请核对后重新选择。'
  const current=(t,op)=>{
    const live=latest(sid),binding=ctx.sessions.binding(sid),session=binding?.session?.getSnapshot()
    const p=valid(live)&&live.projects.find(p=>same43b(p,t))
    if(!mounted.current||!origin||binding?.ctx!==origin||session?.sessionId!==sid||session.removed||session.subagent||
      !p||p.receipt?.version!==t.version||op&&!p.receipt.actions?.includes(op)){
      report(stale);return
    }
    return p
  }
  const close=()=>{select(null);edit(null);report('')}
  const bind=t=>{
    const p=current(t,'supplement')
    if(!p)return
    const field=facade(sid),draft=field?.state.getSnapshot()
    const a=data.members.find(m=>m.id===p.member&&m.enabled)
    if(!a||!info(p).available)return report(stale)
    if(!field||draft!==input||field.editor?.isComposing?.())return report('草稿已变更，请再选一次。')
    const claimed=draft.phase==='claimed'&&draft.claim?.name==='agentteams-'+a.id
    if(!claimed&&(draft.phase!=='plain'||/^\s*[/@＠]/.test(draft.draft)))
      return report('请先处理当前命令或点名，再补充这项任务。')
    if(!validTopicMedia79(draft)||draft.occurrences?.some(o=>!isPicture(o))||draft.quotes?.length||field.draftSnapshot?.quotes?.length)
      return report('请检查附件是否有效，移除其他引用后再补充。')
    if(!field.beginCommand(supplementClaim(sid,data,a,p),{start:0,end:claimed?1:0,draftRev:draft.draftRev}))
      return report('未能选中任务，请核对草稿后重试。')
    close();expand(false);field.focus()
  }
  const submit=async values=>{
    if(lock.current)return
    const {op,target,priority}=values,p=current(values,op)
    if(!p)return
    if(op==='reassign'&&!replacementMembers(latest(sid),p).some(a=>a.id===target)||
      op==='priority'&&(!Object.hasOwn(priorities43b,priority)||priority===p.receipt.priority))return report(stale)
    lock.current=true;working(true);report('')
    try{
      const result=await api('groupControl',{...ticket(p),op,confirmed:true,
        ...(op==='reassign'?{target}:op==='priority'?{priority}:{})})
      if(op==='reassign'?result?.previousRun!==p.run||result.target!==target||!result.run||result.run===p.run:
        result?.thread!==p.thread||result.run!==p.run||op==='priority'&&(result.member!==p.member||result.priority!==priority))
        throw Error('操作未确认，请先核对任务进度。')
      if(mounted.current){
        edit(null)
        if(op==='reassign')close()
      }
    }catch(e){if(mounted.current)report(e.message||'操作未确认，请核对任务进度。')}
    finally{await refresh(sid,true);lock.current=false;if(mounted.current)working(false)}
  }
  const progress=t=>{const p=current(t);if(p)openRun(sid,p)}
  const original=(t,branch)=>{
    const p=current(t)
    if(!p||!branch||branch===sid||p.sessionId!==branch)return report(stale)
    viewRun(sid,p)
  }
  const row=p=>{
    const {task,status,available}=info(p),t=ticket(p),r=p.receipt
    const person=data.members.find(a=>a.id===p.member),name=p.name||person?.name||'原成员'
    const time=r.started!=null||p.execution?.elapsedMs!=null?elapsed(p.execution?.elapsedMs??r.elapsedMs):
      p.created&&ongoing43b(p)?'等待 '+elapsed(Math.max(0,Date.now()-p.created)):''
    const level=r.priority&&r.priority!=='normal'&&priorities43b[r.priority]
    const label=name+' · '+task+' · #'+p.run.slice(0,8)
    const warn=p!==chosen&&['warning','danger'].includes(p.execution?.monitor?.level)&&deadlineTarget(sid,data,p)
    const command=p===chosen?'收起操作':warn?'延长时间或管理任务':'管理任务'
    return h('div',{key:p.run,className:'at43b-row','data-at43b-run':p.run,'data-open':p===chosen},
      h('button',{type:'button',className:'at9-taskTitle',title:label,'aria-label':'查看进度 · '+label,
        onClick:()=>progress(t)},
        span('at43b-face',face(person||{name},21)),h('b',{className:'at9-ell'},name),
        span('at43b-task at9-ell at9-fill',task),
        level&&span('at43b-level',level,h('span',null,'优先级')),
        h('span',{className:'at9-state '+p.status,'data-state':r.state},status),
        span('at43b-time',time)),
      p===bound?span('at9-subtle','已选'):available&&person?.enabled&&h('button',{type:'button',className:'at9-link at43b-note',disabled:busy,
        title:'补充要求 · '+label,'aria-label':'补充要求 · '+label,onClick:()=>bind(t)},'补充'),
      h('button',{type:'button',className:warn?'at9-link at43b-more at43b-extend':'at9-icon at43b-more',disabled:busy,'aria-expanded':p===chosen,
        'aria-label':command+' · '+label,title:command,
        onClick:()=>{if(p===chosen)return close();if(current(t)){report('');edit(null);select(t)}}},
        warn&&'延时',glyph(p===chosen?'x':'more')))
  }
  const controls=p=>{
    const r=p.receipt,t=ticket(p),can=op=>r.actions?.includes(op),targets=replacementMembers(data,p),branch=p.sessionId
    const action=(op,label,fn)=>btn(label,fn,'at9-link at43b-'+op,busy)
    const ask=(op,extra)=>{report('');edit({...t,op,...extra})}
    const op=form?.op,outdated=op&&(!same43b(p,form)||form.version!==r.version||!can(op))
    const adjust=op==='priority',handoff=op==='reassign'
    const invalid=outdated||adjust&&form.priority===(r.priority||'normal')||handoff&&!targets.some(a=>a.id===form.target)
    const level=r.priority||'normal'
    return box('at43b-controls',
      box('at43b-actions',
        h('span',{className:'at43b-id',title:p.run},'#'+p.run.slice(0,8)),
        action('progress','查看进度',()=>progress(t)),
        branch&&branch!==sid&&action('original','原始会话',()=>original(t,branch)),
        !op&&can('pause')&&action('pause','暂停后续',()=>submit({...t,op:'pause'})),
        !op&&can('continue')&&action('continue','继续执行',()=>submit({...t,op:'continue'})),
        !op&&can('priority')&&action('priority','优先级 · '+priorities43b[level],()=>ask('priority',{priority:level})),
        !op&&targets.length>0&&(can('reassign')||can('stop'))&&action('reassign','改派',()=>
          can('reassign')?ask('reassign'):ask('stop',{handoff:true})),
        !op&&can('stop')&&action('stop','停止',()=>ask('stop'))),
      !op&&p.execution?.monitor&&h(WorkerLog,{key:p.run,sid,data,p,manageTime:true}),
      !op&&box('at9-subtle',p.execution?.progress||p.execution?.reason||r.detail,
        can('pause')&&' 暂停后，本次调用仍可完成。'),
      op&&box('at9-subtle',adjust?'调整待办顺序，优先处理等待中的回执和后续步骤，不会中断已发出的请求。没有待处理回执或后续步骤时，仅调整此列表。':
        handoff?(r.warning||'请先核对原会话和文件。')+' 确认改派会发起新请求并保留原分支。':
        (form.handoff?'改派前须先停止，等待原请求退出并核对结果后再选择接手人。':'停止此分支。')+'已执行的工具操作和文件修改将保留。'),
      outdated&&box('at9-error',stale),
      op&&box('at43b-actions',
        adjust&&opts(Object.entries(priorities43b),form.priority,priority=>edit({...form,priority}),'调整优先级'),
        handoff&&opts([['','选择接手人'],...targets.map(a=>[a.id,a.name+' · '+a.model])],form.target||'',
          target=>edit({...form,target}),'选择接手人'),
        action('cancel','取消',()=>{edit(null);report('')}),
        btn(adjust?'确认调整':handoff?'确认改派':'确认停止',()=>submit(form),'at9-primary at43b-apply',busy||invalid)))
  }
  const all=expanded&&!chosen
  const toggle=()=>{close();expand(!all)}
  return h('section',{className:'at43b','aria-label':'当前会话任务',
    'data-single-approval':!all&&!chosen&&!bound&&items.length===1&&items[0].status==='approval',onKeyDown:e=>{
    if(e.key==='Escape'&&!busy){e.preventDefault();e.stopPropagation();close();expand(false)}
  }},
    box('at43b-head',h('button',{type:'button',className:'at9-link at43b-toggle',disabled:busy,'aria-expanded':all,
      onClick:toggle},glyph(all?'down':'chev'),chosen&&!items.includes(chosen)?'任务核对':items.length+' 项任务'),
      !all&&row(chosen||bound||items[0]),
      all&&span('at9-subtle at9-fill','按优先级排列'),
      btn(all||!items.length?'团队面板':'查看全部',all||!items.length?()=>openPanel(sid):toggle,'at9-link at43b-all at40-manage',busy)),
    all&&box('at43b-list',...items.map(row)),chosen&&controls(chosen),
    issue&&h('div',{className:'at9-error',role:'alert'},issue,btn('关闭',()=>report(''),'at9-link')))
}
// A running DSH turn still accepts input. The native primary button
// shows Stop over an empty draft, then follows the user's Enter setting.
// Offer an explicit next-step send without changing that setting, taking
// over the keyboard or keeping a second copy of the draft.
function BusyTeamInput({sid,data,input,useAccess,running,hasBar}){
  const allowed=useAccess?.('session/prompt')
  if(!allowed)return null
  const plain=input.phase==='plain',draft=input.draft.trim()
  const claimed=input.phase==='claimed'&&input.claim?.name?.startsWith('agentteams-')
  const member=claimed&&data.members.find(a=>input.claim.name.split(':')[0]==='agentteams-'+a.id)
  if(!member&&(!plain||/^[/@＠]/.test(draft)))return null
  if(member&&(input.claim.name.includes(':')||!member.isLeader&&data.bindingId&&input.claim.token||
    data.projects.some(p=>p.member===member.id&&p.receipt?.version)))
    return h(MemberWork,{key:sid+':'+member.id,sid,data,input,member})
  const workers=data.projects.filter(p=>p.status==='running'&&p.receipt?.actions?.includes('supplement'))
  const single=workers.length===1?workers[0]:null
  const manage=!hasBar&&workers.length>0&&btn('管理任务',()=>single?openRun(sid,single):openPanel(sid),'at9-link at40-manage')
  // A background member can still be working after the leader's turn
  // closed. Without a bound task, normal input creates a new message.
  if(!running){
    if(hasBar||!workers.length)return null
    const names=[...new Set(workers.map(p=>p.name||data.members.find(a=>a.id===p.member)?.name).filter(Boolean))]
    const who=names.slice(0,2).join('、')+(names.length>2?' 等':'')
    const target=who?who+' 正在执行'+(single?'':' '+workers.length+' 项分工')+'。':workers.length+' 项分工正在执行。'
    const hint=member&&!member.isLeader?'已点名 '+member.name+'，发送会新建分工。':'直接发送给负责人，@ 成员会新建分工。'
    return h('div',{className:'at40-busy at41-background',role:'group','aria-label':'后台分工'},
      span('at9-subtle',target,hint,'也可点名后选择「继续原任务」。'),manage)
  }
  const empty=!draft&&!input.attachmentIds.length
  const act=()=>{
    const binding=ctx.sessions.binding(sid),live=binding?.session?.getSnapshot()
    if(!live?.running||live.sessionId!==sid||live.removed||live.subagent)return
    const field=facade(sid)
    // Refuse a stale click, including a second click during admission,
    // rather than submitting a replacement draft or clearing a chip.
    if(!plain||field?.state.getSnapshot()!==input||!field.canInsertReferences()||field.editor?.isComposing?.())return
    if(empty)return field.focus()
    if(input.attachmentIds.length){
      const files=ctx.conversation.resolveDraftAttachments(input.attachmentIds)
      const uploads=ctx.conversation.fileUploads.getSnapshot()
      if(files.length!==input.attachmentIds.length||files.some(a=>
        (a.kind==='file'||uploads[a.id]!==undefined)&&uploads[a.id]?.status!=='ready'))
        return field.notify('error','请等待附件上传完成，或重试上传失败的附件。')
    }
    field.submit('steer','click')
  }
  const hint=member&&!member.isLeader?'已点名 '+member.name+'，发送会新建分工。':
    !member&&empty?(input.queue.length?input.queue.length+' 条消息已排队，':'')+'可继续输入或 @ 成员。':
      '负责人会在下一步查看插话，当前工具会先执行完。'
  return h('div',{className:'at40-busy',role:'group','aria-label':'执行中补充'},
    span('at9-subtle',hint,!hasBar&&workers.length?' @ 成员后可选择「继续原任务」。':''),
    manage,
    plain&&h('button',{type:'button',className:'at9-action '+(empty?'at40-focus':'at40-steer'),
      onMouseDown:e=>e.preventDefault(),onClick:act},empty?'继续输入':'插话给负责人'))
}
