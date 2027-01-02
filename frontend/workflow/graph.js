// One menu for both the inline canvas and the fullscreen dialog. Resolve
// the row by identity on every render so a refreshed graph cannot redirect a click.
function FlowMenu({menu,row,flow,mode,dismiss,details,openSource,leaveWide}){
  const {sid,data,workflow,anchor,manage,past}=flow
  const {t,project:p}=row
  const history=mode==='plan'&&!(t.phaseRound>1)?null:flow.history
  const root=useRef(null),sub=useRef(null),trigger=useRef(null),detach=useRef(null),closed=useRef(false)
  const [nested,nest]=useState(false),[record,view]=useState(null)
  const doc=menu.target.ownerDocument,win=doc.defaultView
  // Switching sessions can suspend the old sidebar before React commits
  // pop(null). Detach our own portal host synchronously, never React's children.
  const [layer]=useState(()=>doc.createElement('div'))
  const mounted=right?.mounted
  const current=()=>!closed.current&&menu.target.isConnected&&!doc.hidden&&
    (!mounted||mounted.getSnapshot()===sid)
  const targets=t.boundary?sourceTargets97(sid,data,t.sources,anchor):
    flowMessageTargets(sid,data,{run:t.run,anchor,workflow,node:t.sourceNode||t.id})
  const files=t.run?(data.group||[]).filter(m=>m.run===t.run&&!m.deleted&&deliveryEntries(m)?.length):[]
  const ops=(!past&&manage&&data.canPost&&t.run&&p?.run===t.run&&p.receipt?.version===menu.version&&p.receipt?.actions||[])
    .filter(op=>Object.hasOwn(groupOps,op)&&(op!=='reassign'||replacementMembers(data,p).length))
  const hide=()=>{
    if(closed.current)return
    closed.current=true
    detach.current?.()
    dismiss()
  }
  const exit=()=>{
    const restore=current()
    hide()
    if(restore)menu.target.focus({preventScroll:true})
  }
  onLayout(()=>{
    if(!current()){hide();return}
    const modal=menu.target.closest('dialog[open]')
    layer.dataset.at75Layer=''
    layer.style.display='contents'
    ;(modal||doc.body).append(layer)
    const validate=()=>{if(!current())hide()}
    const off=mounted?.subscribe?.(validate)
    const away=e=>{if(!layer.contains(e.target))hide()}
    const escape=e=>{
      if(e.key!=='Escape')return
      e.preventDefault();e.stopPropagation()
      if(sub.current){nest(false);trigger.current?.focus({preventScroll:true})}else exit()
    }
    doc.addEventListener('pointerdown',away,true)
    doc.addEventListener('keydown',escape,true)
    doc.addEventListener('visibilitychange',validate)
    modal?.addEventListener('close',hide)
    win.addEventListener('resize',hide)
    win.addEventListener('pagehide',hide)
    win.addEventListener('blur',hide)
    const cleanup=()=>{
      if(detach.current!==cleanup)return
      detach.current=null
      layer.remove()
      off?.()
      doc.removeEventListener('pointerdown',away,true)
      doc.removeEventListener('keydown',escape,true)
      doc.removeEventListener('visibilitychange',validate)
      modal?.removeEventListener('close',hide)
      win.removeEventListener('resize',hide)
      win.removeEventListener('pagehide',hide)
      win.removeEventListener('blur',hide)
    }
    detach.current=cleanup
    return cleanup
  },[layer,mounted,sid])
  onLayout(()=>{
    if(!current()){hide();return}
    const el=root.current
    const clamp=(n,b)=>Math.max(8,Math.min(n,b-8))
    el.style.left=clamp(menu.x,win.innerWidth-el.offsetWidth)+'px'
    el.style.top=clamp(menu.y,win.innerHeight-el.offsetHeight)+'px'
    if(sub.current&&trigger.current){
      const b=el.getBoundingClientRect(),v=sub.current
      const left=b.right+v.offsetWidth+6>win.innerWidth?b.left-v.offsetWidth+2:b.right-2
      v.style.left=clamp(left,win.innerWidth-v.offsetWidth)+'px'
      v.style.top=clamp(trigger.current.getBoundingClientRect().top-6,win.innerHeight-v.offsetHeight)+'px'
    }
  })
  onLayout(()=>{if(current())root.current?.querySelector('button')?.focus({preventScroll:true})},[record])
  const keys=e=>{
    if(e.key==='ArrowLeft'&&nested){e.preventDefault();nest(false);trigger.current?.focus();return}
    if(e.key==='ArrowRight'&&e.target===trigger.current){
      e.preventDefault();nest(true);win.requestAnimationFrame(()=>{if(current())sub.current?.querySelector('button')?.focus()});return
    }
    if(e.key==='Tab'){hide();return}
    if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return
    e.preventDefault();e.stopPropagation()
    const items=Array.from(e.currentTarget.querySelectorAll('[role=menuitem]'))
    const i=e.key==='Home'?0:e.key==='End'?items.length-1:items.indexOf(e.target)+(e.key==='ArrowUp'?-1:1)
    items[(i+items.length)%items.length]?.focus()
  }
  const run=(fn,leave=true)=>()=>{
    if(!current()||!detach.current){hide();return}
    hide()
    if(leave)leaveWide()
    return fn()
  }
  const show=type=>()=>{nest(false);view(type)}
  const choice=(label,icon,onClick,extra={})=>h('button',{type:'button',key:label,className:'at75-choice',role:'menuitem',
    onMouseEnter:()=>nest(false),onClick,...extra},glyph(icon),label,extra.ref&&glyph('chev','at75-next'))
  const sep=()=>h('div',{role:'separator',className:'at75-sep'})
  const attrs={className:'at9 at18-menu at75-popup notranslate',role:'menu',onKeyDown:keys,onContextMenu:e=>e.preventDefault()}
  const popup=h('div',{...attrs,ref:root,'aria-label':'节点操作',onScroll:()=>nest(false)},
    choice(mode==='plan'?'查看步骤与轮次':'查看任务详情','info',run(details,false)),
    h('button',{type:'button',role:'menuitem',className:'at9-icon at75-close','aria-label':'关闭节点操作',
      title:'关闭菜单（Esc）',onClick:exit},glyph('x')),
    p?.execution?.monitor&&p.execution.task!==null&&choice('查看执行日志','pulse',show('log')),
    p?.sessionId&&openSource&&choice('打开成员会话','chat',run(()=>openSource(p))),
    (targets.length>0||files.length>0||history&&mode!=='plan')&&sep(),
    targets.length>0&&choice('定位主会话','search',()=>nest(true),{ref:trigger,'aria-haspopup':'menu','aria-expanded':nested,onMouseEnter:()=>nest(true)}),
    files.length>0&&choice('查看交付文件','folder',show('files')),
    history&&mode!=='plan'&&choice('查看历史轮次','history',run(()=>history(t))),
    ops.length>0&&sep(),
    ...ops.map(op=>choice(({supplement:'追加指令',retry:'重新执行'})[op]||groupOps[op],
      ({stop:'stop',pause:'pause',continue:'play',retry:'reset',supplement:'plus'})[op]||'branch',
      run(()=>manage(t.run,op,menu.version)),{'data-danger':op==='stop'||undefined})))
  const extra=nested&&targets.length>0&&h('div',{...attrs,ref:sub,'aria-label':'定位主会话'},
    ...targets.map(({label,action})=>choice(label,'chat',run(action),{onMouseEnter:undefined})))
  const panel=record&&h('section',{ref:root,className:attrs.className+' at75-record',role:'region','aria-label':'分工记录'},
    box('at9-row',h('strong',{className:'at9-fill at9-ell'},(p?.name||t.caption||t.id)+' · '+(record==='log'?'执行日志':'交付文件')),
      btn('关闭',exit,'at9-link')),
    record==='log'?p?.execution?.monitor&&h(WorkerLog,{sid,data,p,initialOpen:true,brief:flow.brief}):
      files.map(item=>h(DeliveryFiles,{key:item.key,item,sid,data})))
  return createPortal(panel||h(React.Fragment,null,popup,extra),layer)
}
// Resolve a sidebar click against the latest room. An old graph can keep
// its own highlight, but must never jump to another attempt by the member.
function locatePlanNode144(flow,t){
  if(!flow?.brief||t.hidden||t.boundary)return false
  const {sid,data,anchor,workflow}=flow
  const live=activeFlow75(sid,data)
  if(!live)return false
  // A phase can cover several runs or be waiting for its first assignment.
  // Only its original question is unambiguous in that case.
  if(!t.run){
    const plan=workflow&&live.workflows?.find(w=>w.id===workflow&&w.anchor===anchor)
    if(!plan||![...plan.tasks||[],...plan.draft||[]].some(n=>phaseOf(n)===t.id||n.id===t.id))return false
    const index=teamRounds37(live),prompt=index.rounds.get(anchor)?.prompt
    if(!prompt||prompt.deleted||index.messages.get(prompt.key)!==prompt)return false
    locate43(sid,live,prompt.key,true)
    return true
  }
  const p=flowIndex75(live).runs.get(t.run)
  if(!p||t.thread&&t.thread!==p.thread||workflow&&p.anchor!==anchor||p.execution?.task===null)return false
  const entries=flowMessages75(live,{run:t.run,anchor,workflow,node:t.sourceNode||t.id})
  const target=entries.findLast(({m})=>m.run===t.run&&m.kind==='reply')||
    entries.find(({m})=>m.run===t.run&&m.kind==='user')||entries[0]
  if(!target)return false
  locate43(sid,live,target.m.key,true)
  return true
}
function WorkflowGraph({tasks,relations,pick,who,plan,projectOf,members,label='计划总图',mode='plan',openSource,dispatchTools,openStep,flowContext}){
  const short=v=>flowContext?.brief&&v?roundExcerpt37(v):v
  const [width,size]=useState(320),surface=useRef(null),dialog=useRef(null),viewport=useRef(null)
  const [wide,expand]=useState(false),[space,measure]=useState([1100,530]),[zoom,magnify]=useState(null)
  const [at,seek]=useState(null),[playing,play]=useState(false)
  const [popup,pop]=useState(null),[hover,over]=useState(null)
  const drag=useRef(null),pinch=useRef(null),menuSerial=useRef(0)
  const draft=new Set(plan.draft)
  const signalFor=(t,project)=>{
    if(t.boundary)return null
    if(!t.aggregate?.steps)return signal40(t,project,plan,draft.has(t)||t.displayState?.[0]==='draft')
    const blockers=t.aggregate.steps.map(step=>signal40(step,projectOf(step,step.run),plan,draft.has(step)))
      .filter(s=>s.tone==='error'||s.tone==='wait')
    const first=blockers.find(s=>s.tone==='error')||blockers[0]
    return first&&{...first,reason:[blockers.length+' 项等待或异常',first.reason||first.label].join(' · ')}
  }
  const rows=tasks.map(t=>{
    const project=t.aggregate||(t.run?projectOf(t.sourceNode?{...t,id:t.sourceNode}:t,t.run):null)
    const state=workflowState(t,project,draft.has(t))
    const live=state[0]==='running'
    const monitor=project?.execution?.monitor
    const report=state[0]==='wait'&&project?.execution?.waiting&&project.execution.task!==null&&project.progress?.at(-1)
    const waitingFocus=report&&!report.blocker&&report.steps?.length&&progressFocus101(report)
    const accepted=(project?.receipt?.accepted||project?.execution?.accepted)&&monitor?.activity?.action==='等待成员接单'
    const activity=t.activity||waitingFocus||live&&project?.execution?.task!==null&&
      (!accepted&&monitor?.activity?.action||project?.progress?.at(-1)?.text||!accepted&&monitor?.detail)
    const signal=signalFor(t,project)
    const issue=signal&&['wait','error'].includes(signal.tone)&&signal
    const reason=(!waitingFocus||project?.workStatus?.blocker)&&issue?.reason
    const waiting=live&&issue?.tone==='wait'&&!t.aggregate&&project?.status==='running'
    return {t,project,state:waiting?['wait',issue.label]:state,issue,activity:reason||activity||t.reason||''}
  })
  const times=mode==='step'?[]:workflowTimes(rows)
  const frame=wide?times.indexOf(at):-1,replaying=frame>=0
  const rewind=()=>{play(false);seek(null)}
  const close=()=>{pinch.current=null;pop(null);dialog.current?.close();expand(false);rewind();magnify(null)}
  const slide=i=>{play(false);seek(times[i]??null)}
  useEffect(()=>{rewind()},[plan.version])
  useEffect(()=>{
    if(!playing)return
    if(frame<0||frame>=times.length-1){play(false);return}
    const timer=setTimeout(()=>seek(times[frame+1]),1100)
    return ()=>clearTimeout(timer)
  },[playing,frame,times[frame+1]])
  if(replaying)for(const row of rows){
    if(!row.start)row.state=row.t.run?['wait','无时间记录']:['wait','未开始']
    else if(at<row.start)row.state=['wait','未开始']
    else if(!row.end||at<row.end)row.state=row.end?['running','执行中']:['running','已启动']
    else if(row.t.status==='done')row.state=['done','已结束']
  }
  const byId=new Map(rows.map(r=>[r.t.id,r]))
  const selected=rows.find(r=>relations.get(r.t.id)?.side==='selected')
  const hovering=hover&&byId.get(hover)
  const lines=hovering?workflowRelations(tasks,hover):relations
  const liveMenu=popup&&byId.get(popup.id)
  const menu=liveMenu&&liveMenu.t.run===popup.run&&!liveMenu.t.hidden&&!replaying&&flowContext&&
    popup.sid===flowContext.sid&&popup.binding===flowContext.data.bindingId&&popup.team===flowContext.data.team&&
    popup.wide===wide&&popup.thread===liveMenu.project?.thread&&popup.target.isConnected&&
    h(FlowMenu,{key:popup.serial,menu:popup,row:liveMenu,flow:flowContext,mode,openSource,
      dismiss:()=>pop(null),details:()=>{if(selected?.t.id!==popup.id)pick(popup.id,wide)},leaveWide:()=>{if(wide)close()}})
  useEffect(()=>{
    if(popup&&!menu)pop(null)
  },[!!menu,!!popup])
  useEffect(()=>{
    const run=hovering?.t.run
    if(!run||hovering?.t.hidden||!flowContext||replaying)return
    const {sid,data}=flowContext
    hoverFlowMessage(sid,data,run,true)
    return ()=>hoverFlowMessage(sid,data,run,false)
  },[hovering?.t.run,hovering?.t.hidden,flowContext?.data,replaying])
  const dispatch=mode==='dispatch'
  // Only repeat text in the inspector when the actual node clipped it.
  const [clipped,setClipped]=useState('')
  onLayout(()=>{
    if(!dispatch||!selected||replaying)return
    const node=(wide?viewport:surface).current?.querySelector('.at50-node[aria-pressed=true]')
    if(!node)return
    const measure=()=>setClipped(['at50-title','at65-action','at65-metrics'].filter(cls=>{
      const el=node.querySelector('.'+cls)
      return el&&(el.scrollHeight>el.clientHeight+1||el.scrollWidth>el.clientWidth+1)
    }).join(' '))
    measure()
    if(typeof ResizeObserver==='undefined')return
    const observer=new ResizeObserver(measure)
    observer.observe(node)
    return ()=>observer.disconnect()
  },[dispatch,selected?.t.id,selected?.t.task,selected?.activity,selected?.t.metrics,wide,replaying,width])
  const count=side=>rows.filter(r=>!r.t.boundary&&relations.get(r.t.id)?.side===side).length
  const jobs=rows.filter(r=>!r.t.boundary)
  const stat=s=>jobs.filter(r=>r.state[0]===s).length
  const layout=workflowLayout(tasks,width,wide)
  // On narrow screens start at a readable size. Only fit the entire
  // plan at a smaller scale when requested explicitly.
  const fit=Math.max(.05,Math.min(1.2,(space[0]-12)/layout.width,(space[1]-12)/layout.height))
  const scale=wide?(zoom===null?Math.max(.85,fit):zoom||fit):1
  const minZoom=Math.min(.4,fit)
  // Inline graphs always use the native node size. Leave the wheel to
  // the panel and anchor zoom under the cursor only in the open dialog.
  onLayout(()=>{
    if(!wide)return
    const el=viewport.current
    if(!el)return
    const wheel=e=>{
      if(e.ctrlKey||e.metaKey||!e.deltaY||popup)return
      const next=Math.min(2,Math.max(minZoom,scale*Math.exp(-Math.sign(e.deltaY)*.13)))
      if(next===scale)return
      const area=el.querySelector('.at50-area')?.getBoundingClientRect()
      if(!area)return
      e.preventDefault()
      pinch.current={x:e.clientX,y:e.clientY,dx:(e.clientX-area.left)/scale,dy:(e.clientY-area.top)/scale}
      magnify(next)
    }
    el.addEventListener('wheel',wheel,{passive:false})
    return ()=>el.removeEventListener('wheel',wheel)
  },[wide,scale,minZoom,popup])
  const release=e=>{
    if(drag.current?.id!==e.pointerId)return
    drag.current=null
    const el=e.currentTarget
    delete el.dataset.panning
    if(el.hasPointerCapture(e.pointerId))el.releasePointerCapture(e.pointerId)
  }
  const canvas={
    onPointerDown:e=>{
      if(e.button!==0||e.pointerType==='touch'||e.target.closest('button'))return
      const el=e.currentTarget
      drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,left:el.scrollLeft,top:el.scrollTop}
      el.setPointerCapture(e.pointerId)
    },
    onPointerMove:e=>{
      const d=drag.current,el=e.currentTarget
      if(!d||d.id!==e.pointerId)return
      const dx=e.clientX-d.x,dy=e.clientY-d.y
      if(!d.moved&&Math.hypot(dx,dy)<4)return
      d.moved=true;el.dataset.panning=''
      el.scrollLeft=d.left-dx;el.scrollTop=d.top-dy
    },
    onPointerUp:e=>{
      if(drag.current?.id===e.pointerId&&!drag.current.moved&&selected)pick(null,wide)
      release(e)
    },
    onPointerCancel:release,onLostPointerCapture:release
  }
  onLayout(()=>{
    const el=surface.current
    if(!el)return
    const resize=()=>{if(el.clientWidth>0)size(el.clientWidth)}
    resize()
    if(typeof ResizeObserver==='undefined')return
    const observer=new ResizeObserver(resize)
    observer.observe(el)
    return ()=>observer.disconnect()
  },[])
  onLayout(()=>{
    if(!wide)return
    const el=viewport.current,modal=dialog.current
    if(!el||!modal)return
    if(!modal.open)modal.showModal()
    const resize=()=>measure([el.clientWidth,el.clientHeight])
    resize()
    if(typeof ResizeObserver==='undefined')return
    const observer=new ResizeObserver(resize)
    observer.observe(el)
    return ()=>observer.disconnect()
  },[wide])
  onLayout(()=>{
    const el=(wide?viewport:surface).current
    if(!el)return
    if(pinch.current){
      const {x,y,dx,dy}=pinch.current
      pinch.current=null
      const area=el.querySelector('.at50-area')?.getBoundingClientRect()
      if(area){el.scrollLeft+=area.left+dx*scale-x;el.scrollTop+=area.top+dy*scale-y}
      return
    }
    if(!selected)return
    const entry=layout.nodes.find(e=>e.s.id===selected.t.id)
    if(!el||!entry)return
    if(el.scrollWidth>el.clientWidth)el.scrollLeft=(entry.x+layout.w/2)*scale-el.clientWidth/2
    if(el.scrollHeight>el.clientHeight)el.scrollTop=(entry.y+layout.h/2)*scale-el.clientHeight/2
  },[wide,scale,selected?.t.id,space[0],space[1]])
  const control=(icon,label,fn,disabled=false,text='')=>h('button',{type:'button',className:'at50-control',
    title:label,'aria-label':label,onClick:fn,disabled},glyph(icon),text)
  const status=([tone,label])=>span('at50-label',glyph(({done:'check',running:'pulse',error:'info',draft:'panel',hold:'pause'})[tone]||'clock'),span('at9-ell',label))
  const edge=({from,to,d,arrow})=>{
    const a=lines.get(from.s.id)?.side,b=lines.get(to.s.id)?.side
    const side=!selected&&!hovering?undefined:a==='upstream'&&['upstream','selected'].includes(b)?'upstream':
      b==='downstream'&&['downstream','selected'].includes(a)?'downstream':'other'
    const done=byId.get(from.s.id).state[0]==='done',active=byId.get(to.s.id).state[0]==='running'
    return h('g',{key:JSON.stringify([from.s.id,to.s.id]),className:'at50-trace',
      'data-obstacle':!replaying&&!done&&byId.get(to.s.id).issue?.tone||undefined,
      'data-tone':active?'running':done?'done':'wait','data-relation':side,'data-from':from.s.id,'data-to':to.s.id},
      h('path',{d}),active&&h('path',{d,className:'at50-stream'}),
      h('path',{className:'at50-arrow',d:arrow}))
  }
  const member=row=>row.t.name||row.project?.name||who(row.t.member)
  const card=e=>{
    const t=e.s,r=lines.get(t.id),row=byId.get(t.id),name=member(row),agent=members.find(m=>m.id===t.member)
    const code=t.caption||t.stageId||t.id
    const activity=!replaying&&row.activity
    const job=dispatch&&!t.boundary,expanded=selected?.t.id===t.id
    const source=dispatch&&t.boundary&&!!t.sources
    const interactive=flowContext&&(!t.boundary||source)&&!t.hidden&&!replaying
    const display=event=>{
      event.preventDefault();event.stopPropagation()
      const target=event.currentTarget,b=target.getBoundingClientRect()
      const pointer=event.type==='contextmenu'&&(event.clientX||event.clientY)
      pop({target,x:pointer?event.clientX:b.right-16,y:pointer?event.clientY:b.bottom,id:t.id,run:t.run,version:row.project?.receipt?.version,
        serial:++menuSerial.current,sid:flowContext.sid,team:flowContext.data.team,binding:flowContext.data.bindingId,wide,thread:row.project?.thread})
    }
    const metrics=job&&!replaying&&!activity&&t.metrics
    const title=[code,name,row.state[1],short(t.task),short(t.duty),short(activity),metrics,job&&(expanded?'收起详情':'查看详情')].filter(Boolean).join(' · ')
    return h('div',{key:t.id,className:'at75-anchor',style:{left:e.x,top:e.y,width:layout.w,height:layout.h},
      onMouseEnter:()=>{if(!t.boundary&&!popup)over(t.id)},onMouseLeave:()=>over(null)},
      h(t.boundary&&!source?'div':'button',{type:t.boundary&&!source?undefined:'button',className:'at50-node',title,'aria-label':title,'data-tone':row.state[0],
      'data-obstacle':!replaying&&row.issue?.tone||undefined,
      'data-workflow-pick':t.boundary?undefined:t.id,'data-relation':r?.side,'data-distance':r?.depth,
      'data-current':mode==='plan'&&!replaying&&(t.current||row.state[0]==='running')||undefined,
      ...job?{'data-call-run':t.run,'data-call-state':t.status,'aria-expanded':expanded}:{},
      ...t.boundary?{'data-boundary':t.id}:{},
      ...!t.boundary||source?{'aria-pressed':expanded,onClick:()=>{
        pick(t.id,wide)
        if(!replaying&&(mode==='step'||mode==='plan'&&!wide)){
          const located=locatePlanNode144(flowContext,t)
          if(wide&&located)close()
        }
      }}:{},
      ...interactive?{onContextMenu:display,onKeyDown:e=>{if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10')display(e)}}:{}},
      span('at50-id',span('at9-ell',code),status(row.state)),
      span('at50-title',short(t.duty||t.task)),
      activity&&span('at65-action at9-ell',activity),
      metrics&&span('at65-metrics at9-ell',metrics),
      span('at50-person',t.self?h(SelfAvatar,{size:18}):agent?face(agent,18):glyph('team'),span('at9-ell',name),
        job?span('at50-tag at65-peek',expanded?'收起':r&&r.side!=='other'?r.label:'详情',glyph('down')):
          r&&r.side!=='other'&&span('at50-tag',r.side==='selected'&&!expanded?'':r.label))),
      interactive&&h('button',{type:'button',className:'at75-more',title:'更多操作','aria-label':code+' · 更多操作',
        'aria-haspopup':'menu','aria-expanded':popup?.id===t.id,onClick:display,onContextMenu:display},glyph('more')))
  }
  const map=()=>h('div',{className:'at50-area',style:{width:Math.ceil(layout.width*scale),height:Math.ceil(layout.height*scale)}},
    h('div',{style:{width:layout.width,height:layout.height,transform:'scale('+scale+')',transformOrigin:'0 0'}},
      h('svg',{className:'at50-wires',style:{width:layout.width,height:layout.height},'aria-hidden':true},...layout.edges.map(edge)),
      ...layout.nodes.map(card)))
  const inspector=()=>{
    if(!selected)return wide?box('at50-hint',glyph('info'),mode==='plan'?'选择步骤查看协作流程':'选择节点查看详情'):null
    if(!wide&&!dispatch)return null
    const {t,project:p,state}=selected,r=p?.receipt
    const jump=(id,side)=>{
      const row=byId.get(id)
      return h('button',{type:'button',key:id,title:row.t.task,
        className:'at50-control at50-jump at50-'+side,onClick:()=>pick(id)},
        row.t.caption||row.t.stageId?(row.t.caption||row.t.stageId)+' · '+member(row):id)
    }
    const parents=t.after.filter(id=>byId.has(id)&&!byId.get(id).t.boundary),children=tasks.filter(s=>!s.boundary&&s.after.includes(t.id))
    const adjacent=wide&&(parents.length>0||children.length>0)&&box('at50-row',
      parents.length>0&&span('at50-up','直接上游'),...parents.map(id=>jump(id,'up')),
      children.length>0&&span('at50-down','直接下游'),...children.map(s=>jump(s.id,'down')))
    if(dispatch&&!replaying){
      if(t.boundary)return h('div',{className:'at50-info at65-detail at97-source',key:t.id},
        h('strong',null,t.caption+' · '+t.name),box('at50-text',short(t.description||t.task)),adjacent)
      const closeDialog=wide?close:null
      const stats=[jobs.length>1&&member(selected),t.model?'模型 '+t.model:'未知模型',
        (selected.activity||clipped.includes('at65-metrics'))&&t.metrics].filter(Boolean)
      return h('div',{key:t.id,className:'at50-info at65-detail','data-tone':state[0]},
        clipped.includes('at50-title')&&box('at50-text',short(t.task)),
        clipped.includes('at65-action')&&box('at50-reason',short(selected.activity)),
        adjacent,
        t.hidden?box('at50-muted','此消息已移除'):box('at65-summary',
          span('at50-muted',stats.join(' · ')),
          dispatchTools(t,closeDialog,p?.sessionId&&btn('成员会话 ↗',()=>{closeDialog?.();openSource(p)},'at9-link at37-original'))))
    }
    const stats=[member(selected),!replaying&&(p?.execution?.actualModel||p?.model||t.model),
      !replaying&&elapsed(p?.execution?.elapsedMs??r?.elapsedMs),!replaying&&memberTokens(p?.execution?.tokens??r?.tokens)].filter(Boolean)
    return h('div',{className:'at50-info','data-tone':state[0]},
      box('at50-row',h('strong',{className:'at9-ell'},t.caption||t.stageId||t.id),status(state),
        mode==='step'?span('at50-muted','本步共 '+jobs.length+' 项分工'):span('at50-up','上游 '+count('upstream')),
        mode!=='step'&&span('at50-down','下游 '+count('downstream')),control('x','清除高亮',()=>pick(null))),
      box('at50-text',short(t.task)),
      t.duty&&box('at50-text','个人分工 · '+short(t.duty)),
      adjacent,
      !replaying&&selected.activity&&box('at50-reason',short(selected.activity)),
      box('at50-row',span('at9-fill',stats.join(' · ')),
        !replaying&&openStep&&control('expand','展开本步协作图',()=>{close();openStep()},false,'展开本步协作图'),
        !replaying&&!openStep&&openSource&&p?.sessionId&&btn('成员会话 ↗',()=>{if(wide)close();openSource(p)},'at9-link at37-original')))
  }
  const done=stat('done'),running=stat('running')
  const meter=()=>box('at50-meter',...jobs.map(row=>h('i',{key:row.t.id,'data-tone':row.state[0],title:row.t.id+' · '+row.state[1]})))
  const transport=()=>times.length>1&&box('at50-player',
    control('backStep','上一个时间点',()=>slide(replaying?frame-1:times.length-1),frame===0),
    control(playing?'pause':'play',playing?'暂停回放':'播放回执',()=>{
      if(!replaying||frame===times.length-1)seek(times[0])
      play(!playing)
    }),
    control('step','下一个时间点',()=>slide(frame+1),!replaying||frame===times.length-1),
    h('input',{type:'range',min:0,max:times.length-1,value:replaying?frame:times.length-1,
      'aria-label':'回放进度',onChange:e=>slide(Number(e.target.value))}),
    replaying&&h('time',{title:recordDate(at)},clockTime(at)),
    replaying?control('reset','返回当前状态',rewind,false,'返回当前'):span('at50-muted','回放执行记录'))
  const obstacles=!replaying&&rows.filter(row=>row.issue)
  const focus=obstacles?.length&&(selected?.issue?selected:obstacles.find(r=>r.issue.tone==='error')||
    obstacles.find(r=>/文件|授权|审批|暂停|核对|补充|确认/.test(r.issue.label))||obstacles[0])
  const explanation=focus&&[focus.issue.label,focus.issue.reason!==focus.issue.label&&focus.issue.reason].filter(Boolean).join(' · ')
  return h('div',{className:'at50-wrap','data-diagram':mode},
    box('at50-row at50-summary',glyph('branch'),h('strong',{className:'at9-ell'},label),
      span('at9-fill',done+' / '+jobs.length+(mode==='plan'?' 步':' 项')),
      h('button',{type:'button',className:'at50-control at50-open',
        'aria-haspopup':'dialog',onClick:()=>expand(true)},glyph('expand'),'展开')),
    !wide&&!!focus&&h('button',{type:'button',className:'at40-hint','data-signal':focus.issue.tone,
      title:member(focus)+' · '+explanation,onClick:()=>pick(focus.t.id,false)},
      glyph(focus.issue.tone==='error'?'info':'clock'),span('at9-ell',member(focus)+' · '+short(explanation)),glyph('chev')),
    menu,
    h('div',{className:'at50-surface',ref:surface,tabIndex:0,role:'group','aria-label':label,...canvas},
      wide?h('div',{style:{height:144}}):map()),
    !wide&&inspector(),
    layout.missing>0&&box('at9-error','部分依赖未能核对，请刷新计划。'),
    wide&&h('dialog',{className:'at50-dialog',ref:dialog,'aria-label':label,
      onCancel:e=>{e.preventDefault();close()},onClick:e=>{if(e.target===dialog.current)close()}},
      box('at50-shell',
        box('at50-head',span('at50-mark',glyph('branch')),
          box('at9-fill',box('at50-eyebrow',label,span('at50-mode',replaying?'执行回放':plan.draft.length?'含草案':'当前进度')),
            h('strong',{className:'at9-ell',title:plan.goal},plan.goal)),
          control('x','关闭调用链',close)),
        box('at50-ribbon',box('at50-progress',span('at50-done',done+' / '+jobs.length+' 完成'),meter()),
          running>0&&span('at50-running',glyph('pulse'),running+' 项执行中'),
          stat('error')>0&&span('at50-reason',stat('error')+' 项需处理'),
          span('at50-muted',layout.edges.length+' 条依赖'),
          box('at50-zoom',control('minus','缩小',()=>magnify(Math.max(minZoom,scale-.15)),scale<=minZoom),
            h('button',{className:'at50-control',type:'button',title:'适应画布','aria-label':'适应画布',onClick:()=>magnify(0)},Math.round(scale*100)+'%'),
            control('plus','放大',()=>magnify(Math.min(2,scale+.15)),scale>=2))),
        h('div',{className:'at50-surface',ref:viewport,tabIndex:0,role:'group','aria-label':'计划依赖画布',...canvas},map()),
        transport(),box('at50-inspect',inspector()))))
}
