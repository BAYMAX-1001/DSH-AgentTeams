const stageOps={stop:'停止此步骤',retry:'重试此步骤',assign:'改派',claim:'认领',scopes:'修改写入范围',rework:'局部返工'}
function useStageControls({data,base,busy,act,allow},entry,layout){
  const [form,edit]=useState(null),[feedback,report]=useState(null),live=useRef(null)
  const s=entry?.s,t=data.currentTask,d=data.detail,c=d.collab||{}
  const editable=!!(s&&!s.archived&&s.phase==='执行任务'&&s.agent&&allow&&!t.queued&&c.enabled&&
    c.round!=null&&c.revision!=null&&base.windowRevision!=null&&t.status!=='recovering')
  const stopped=s?.state==='stopped',pending=s?.state==='pending'&&s.canAssign&&!s.attempt
  const ids=stopped&&s.canReassign?s.workerCandidates:pending?s.candidates:null
  const candidates=data.members.filter(a=>a.enabled&&!a.isLeader&&a.id!==data.leader&&ids?.includes(a.id))
  const identity=JSON.stringify([base.session,base.thread,base.run,s?.slot])
  const signature=JSON.stringify([identity,base.windowRevision,c.round,c.revision,s?.agent,s?.stageSlot,s?.revision,
    s?.version,s?.held,s?.claimed,s?.state,editable,s?.canAssign,s?.canStop,s?.canRetry,s?.canReassign,c.canPause,c.canRework,
    t.status,s?.attempt,candidates.map(a=>[a.id,a.name])])
  onLayout(()=>{
    live.current={signature,form}
    return ()=>{live.current=null}
  },[signature,form])
  useEffect(()=>{edit(null);report(null)},[identity,editable])
  if(!s)return null
  const active=s.state==='running',held=s.held
  const claim=s.claimed===false,assign=claim?'claim':'assign'
  const canHold=c.canPause&&!claim&&(active||s.state==='pending'||held&&s.state==='done')
  const canRework=c.canRework&&!claim&&s.state==='done'&&t.status==='done'&&!layout.missing
  const possible={hold:canHold,stop:active&&s.canStop,retry:stopped&&s.canRetry,assign:!claim&&candidates.length>0,
    claim:claim&&pending&&candidates.length>0,scopes:pending,rework:canRework}
  const opened=form?.identity===identity&&editable?form:null
  const op=opened?.op,target=opened?.target,reason=opened?.text.trim()
  const stale=opened&&(opened.signature!==signature||!possible[op])
  const assigning=op==='assign'||op==='claim'
  const valid=!!opened&&!stale&&(!assigning||candidates.some(a=>a.id===target))&&(op!=='rework'||!!reason)
  const submit=action=>act(async()=>{
    if(!editable||!possible[action]||busy||live.current?.signature!==signature||live.current.form!==form||
      action!=='hold'&&(!valid||action!==op))return
    const params={...base,slot:s.slot,agent:s.agent}
    let name='worker'
    if(action==='hold'){name='hold';params.paused=!held}
    else if(action==='rework'){name='rework';params.text=reason}
    else{
      if(pending)name='control'
      params.op=action
      if(assigning)params.target=target
      if(action==='scopes')params.writeScopes=cleanRows(reason)
    }
    try{
      await api(name,params)
      edit(null);report({identity,text:action==='hold'?(held?'已解除此步骤的暂停。':'已请求暂停，当前调用会先完成。'):
        action==='stop'?'已请求停止，正在核对执行状态。':stageOps[action]+'已提交。'})
    }catch(e){report({identity,error:true,text:e.message||'操作未完成，请刷新后重试。'})}
  })
  const open=key=>{
    report(null)
    edit({identity,signature,op:key,target:'',text:key==='scopes'?(s.writeScopes||[]).join('\n'):''})
  }
  const action=(key,icon,title=stageOps[key])=>possible[key]&&btn(span('at9-row',glyph(icon),title),
    key==='hold'?()=>submit('hold'):()=>open(key),'at9-action at14-'+(key==='hold'?'pause':key==='scopes'?'edit-scope':key),busy)
  const downstream=new Set([entry])
  for(const e of downstream)for(const child of e.children)if(!child.s.archived)downstream.add(child)
  const exchange=op==='assign'&&pending&&layout.nodes.find(e=>!e.s.archived&&e.s.claimed!==false&&e.s.agent===target)
  return h(React.Fragment,null,
    editable&&Object.values(possible).some(Boolean)&&!opened&&box('at14-actions',
      action('hold',held?'play':'pause',held?'继续此步骤':'暂停此步骤'),
      action('stop','stop'),action('retry','reset'),action(assign,'team'),action('rework','reset'),action('scopes','folder')),
    opened&&box('at9-form at10-compose at14-form',
      h('strong',null,stageOps[op],' · ',stageName(s)),
      stale?box('at9-error','任务状态或分工已变化，请取消后重新核对。'):h(React.Fragment,null,
        op==='stop'&&box('at9-small','将中止当前请求，取消尚未处理的成员往来。已写入的文件保留，其他独立步骤继续。原请求退出后可重试或改派。'),
        (op==='retry'||op==='assign'&&stopped)&&box('at9-small','此步骤会重新执行，保留已写入的文件。请先核对是否存在重复写入风险。'),
        assigning&&h('label',null,'接手成员',opts([['','请选择成员'],...candidates.map(a=>[a.id,a.name])],target,
          id=>edit({...opened,target:id}),'接手成员')),
        exchange&&box('at9-small','两位成员将互换尚未开始的任务。'),
        op==='rework'&&box('at9-small','将重新执行 '+[...downstream].map(e=>stageName(e.s)).join('、')+' 的分工并重新验收，产生新的模型调用。'),
        op==='rework'&&t.code&&box('at9-subtle','如已合入工作区，请先撤销合入或新建代码任务。'),
        (op==='rework'||op==='scopes')&&h('label',null,op==='rework'?'返工要求':'计划写入的相对路径',
          h('textarea',{rows:3,maxLength:op==='rework'?4000:4816,'aria-label':op==='rework'?'返工要求':'写入范围',disabled:busy,
            value:opened.text,onChange:e=>edit({...opened,text:e.target.value}),
            placeholder:op==='rework'?'说明需要修改的内容和验收要求…':'每行一个文件或目录，最多 16 项'}))),
      box('at9-links',!stale&&btn('确认'+stageOps[op],()=>submit(op),'at9-primary at14-confirm',busy||!valid),
        btn('取消',()=>{edit(null);report(null)},'at9-action at14-cancel',busy))),
    feedback?.identity===identity&&h('div',{className:feedback.error?'at9-error':'at9-subtle',
      role:feedback.error?'alert':'status'},feedback.text))
}
function useTaskBoard(props){
  const {data,stages,plan,letters}=props,t=data.currentTask,d=data.detail,c=d.collab||{}
  const [width,size]=useState(320),[selected,pick]=useState(null),[full,expand]=useState(false)
  const surface=useRef(null),heading=useRef(null),focus=useRef(null)
  const [clipped,clip]=useState(true)
  const rows=plan.length?plan:stages,visible=rows.length>0
  const context=JSON.stringify([props.sid,t.thread,t.run])
  const layout=taskLayout(rows,width),entry=selected?.context===context?layout.slots.get(selected.slot):null
  const controls=useStageControls(props,entry,layout)
  onLayout(()=>{
    const el=surface.current
    if(!el)return
    const resize=()=>{
      if(el.clientWidth>0)size(el.clientWidth)
      if(!full&&el.clientHeight>0)clip(el.scrollHeight>el.clientHeight+1)
    }
    resize()
    if(typeof ResizeObserver==='undefined')return
    const observer=new ResizeObserver(resize)
    observer.observe(el)
    return ()=>observer.disconnect()
  },[visible,layout.height,full])
  onLayout(()=>{
    if(!entry)return
    focus.current?.scrollIntoView?.({block:'nearest',inline:'nearest'})
    heading.current?.scrollIntoView?.({block:'nearest',inline:'nearest'})
  },[selected?.slot,context])
  if(!visible)return null
  const select=e=>pick(e&&{context,slot:e.s.slot})
  const done=rows.filter(s=>s.state==='done').length,running=rows.filter(s=>s.state==='running').length
  const extra=(d.stageHistory||stages).filter(s=>taskRecord(t,s)&&plan.length&&s.phase!=='执行任务').reverse()
  const peers=letters.filter(m=>m.kind==='peer')
  const nodes=layout.nodes.map(e=>{
    const {s}=e,chosen=e===entry,related=entry&&(e.parents.includes(entry)||e.children.includes(entry))
    const title=[stageName(s),s.todo||s.phase,metrics(s),failureOf(s)].filter(Boolean).join(' · ')
    return h('button',{key:s.slot,type:'button',className:'at14-node'+(related?' related':''),title,
      'aria-expanded':chosen,'data-level':e.level,'data-slot':s.slot,'data-state':s.state,
      style:{left:100*(e.x-e.w/2)/width+'%',top:e.y,width:100*e.w/width+'%',height:e.h},
      ref:chosen?focus:null,onClick:()=>select(chosen?null:e)},
      span('at9-row',h('b',{className:'at9-fill at9-ell'},stageName(s)),stageStatus(s,c.paused)),
      span('at9-ell at14-todo',s.todo||s.phase))
  })
  const lines=layout.edges.map(({from,to,d})=>{
    const selected=entry&&(entry===from||entry===to)
    return h('path',{className:'at14-edge'+(selected?' active':''),key:JSON.stringify([from.s.slot,to.s.slot]),
      'data-from':from.s.slot,'data-to':to.s.slot,d})
  })
  const problems=rows.filter(s=>!s.archived&&['stopped','stopping','failed','invalid','blocked'].includes(s.state))
  return h('section',{className:'at9-progress at14-board','aria-label':'任务进度与依赖'},
    h('h3',null,glyph('branch'),plan.length?'任务拓扑':'执行步骤',c.round&&span('at9-subtle','第 '+c.round+' 轮'),
      span('at9-count','完成 '+done+' / '+rows.length)),
    h('progress',{value:done,max:rows.length,'aria-label':'已完成分工'}),
    box('at14-caption at9-subtle',
      span('',[layout.depth>1?layout.depth+' 层依赖':layout.missing?'依赖待核对':rows.length>1?'无前置依赖':'',
        running?running+' 项执行中':'',c.limit&&'并行上限 '+c.limit].filter(Boolean).join(' · ')),
      layout.height>205&&(full||clipped)&&btn(full?'收起全图':'展开全图',()=>expand(!full),'at9-link at14-expand')),
    h('div',{className:'at14-graph',ref:surface,tabIndex:0,role:'group','aria-label':'选择步骤查看详情，箭头指向下游',
      style:full?{maxHeight:'none'}:undefined},
      h('div',{className:'at14-map',style:{height:layout.height}},
        h('svg',{className:'at14-lines','aria-hidden':true,viewBox:'0 0 '+width+' '+layout.height,preserveAspectRatio:'none'},...lines),
        ...nodes)),
    layout.missing>0&&box('at9-error','有 '+layout.missing+' 条依赖无法核对，已隐藏相关连线。'),
    problems.length>0&&box('at14-route',span('at9-subtle','需关注'),
      ...problems.map(s=>h('button',{type:'button',className:'at9-link',key:s.slot,onClick:()=>select(layout.slots.get(s.slot))},
        stageName(s),stageStatus(s)))),
    entry?stageDetails(props,entry,select,controls,heading):box('at14-caption at9-subtle',
      layout.edges.length?'箭头指向下游，点击节点查看执行记录。':'点击节点查看执行记录。'),
    peers.length>0&&fold('dialogs','成员沟通',peers.length,...taskDialogues(peers)),
    extra.length>0&&fold('timeline','规划、答疑与验收',extra.length,...extra.map(s=>stageRecord(t,d,s))))
}
