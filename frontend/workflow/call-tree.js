// A plan can stay "active" in SQLite so that a retry can resume it.
// Derive visibility on every refresh, including pre-upgrade workflows.
function chainOutcome(chain,projects,controls){
  const w=chain.workflow,mode=controls.get(chain.key)
  if(w?.archived)return '未执行'
  if(w?.focus?.notice==='已归档')return '已归档'
  if(mode==='halt'||w?.held==='本次工作已停止')return '已停止'
  if(mode==='hold'||w?.held||w?.draft.length)return ''
  const branches=chain.nodes.map(n=>projects.get(n.run)).filter(p=>p&&!p.receipt?.nextRun&&(!w||p.workflow!==w.id))
  const tasks=w?.tasks||[]
  const work=[...branches,...tasks.filter(t=>!t.supersededBy)]
  if(work.some(t=>currentRun(t.status)||t.receipt?.state==='paused'))return ''
  const failed=t=>['failed','cancelled','rejected','interrupted','stopped','blocked'].includes(t.status)||
    t.receipt?.state==='stopped'||t.quality?.status==='failed'
  const failures=work.filter(failed)
  if(!failures.length)return ''
  // Do not hide a queued independent branch or an available repair.
  const blocked=new Set(tasks.filter(t=>!t.supersededBy&&failed(t)).map(t=>t.id))
  for(let n=0;n<tasks.length;n++){
    const size=blocked.size
    for(const t of tasks)if(!t.run&&t.after?.some(id=>blocked.has(id)))blocked.add(t.id)
    if(size===blocked.size)break
  }
  if(tasks.some(t=>['queued','pending'].includes(t.status)&&!blocked.has(t.id)))return ''
  if(failures.some(t=>t.quality?.status==='failed'))return '验收未通过'
  return failures.every(t=>['stopped','cancelled'].includes(t.status)||t.receipt?.state==='stopped')?'已停止':
    failures.some(t=>t.status==='rejected')?'审批未通过':'执行未通过'
}
function CallTree({sid,data,selected,select,nav,open,toggleSection,focus,qa,qaPlan,focusFlow}){
  const [history,showHistory]=useState(false),[fold,setFold]=useState(()=>new Map())
  const [saved,onSaved]=useState(null)
  const [originals,setOriginals]=useState(()=>new Set()),[command,setCommand]=useState(null)
  const destination=useRef(null)
  const showOriginal=(key,value)=>setOriginals(before=>{
    const next=new Set(before)
    if(value)next.add(key);else next.delete(key)
    return next
  })
  const manage=(run,op,version)=>{
    setCommand(op?{run,op,version}:null)
    select(op||selected!==run?run:null)
  }
  // Inspecting a graph node must not open the intervention form or scroll the sidebar.
  const [inspected,inspect]=useState(null),[pinned,pin]=useState(null)
  const [boundary,showBoundary]=useState(null)
  useEffect(()=>{if(selected)inspect(selected)},[selected,nav])
  const target=useRef(null)
  const projects=new Map(data.projects.map(p=>[p.run,p]))
  const people=new Map(data.members.map(a=>[a.id,a]))
  const messages=new Map(),requests=new Map()
  for(const m of data.group){
    messages.set(m.key,m)
    if(m.kind==='user')requests.set(m.run,m)
  }
  const chains=planChains(data,projects)
  const byQuestion=data.dispatchPolicy?.progress==='qa'
  const byPlan=data.dispatchPolicy?.progress==='plan'
  const progress=data.qaProgress?.history?.find(p=>p.id===qaPlan)||data.qaProgress
  const qaChain=progress&&chains.find(c=>!c.workflow&&c.nodes.length===1&&c.nodes[0].run===(progress.run||progress.preparation))
  const inFocus=qaPlan&&progress?.id===qaPlan
  const progressPlan=open&&progress&&data.canPost&&h(QaProgressPlan,{sid,data,key:progress.id,progress,focus:inFocus,nav})
  const controls=new Map((data.workControls||[]).map(row=>[row.anchor,row.mode]))
  const outcome=new Map(chains.map(c=>[c,!c.workflow&&messages.get(c.source)?.delivery80?.closed?(messages.get(c.source).delivery80.automatic?'已完成':'已归档'):chainOutcome(c,projects,controls)]))
  const active=chains.filter(c=>!outcome.get(c)&&(c.workflow?.focus?.following||c.workflow?.draft.length||c.workflow?.state==='active'||c.nodes.some(n=>currentRun(projects.get(n.run)?.status))))
  const match=selected&&chains.find(c=>c.nodes.some(n=>n.run===selected))
  const retained=chains.find(c=>c.key===pinned)
  useEffect(()=>{
    if(match){pin(match.key);showBoundary(null)}
  },[match?.key,selected])
  const focused=chains.find(c=>c.workflow&&!c.workflow.archived&&c.workflow.id===(saved||focus)&&(!outcome.get(c)||c.workflow.id===focus))
  const linked=focusFlow&&chains.find(c=>focusFlow.workflow?c.workflow?.id===focusFlow.workflow:
    c.key===focusFlow.anchor&&c.nodes.some(n=>n.run===focusFlow.run))
  const visible=new Set([...active,...(byQuestion?chains.filter(c=>c.turn):[]),!outcome.get(chains[0])&&chains[0],match,retained,focused,linked,
    (inFocus||!outcome.get(qaChain))&&qaChain].filter(Boolean))
  useEffect(()=>{
    if(!inFocus||!qaChain)return
    setFold(prev=>{const next=new Map(prev);next.delete(qaChain.key);return next})
    showOriginal(qaChain.key,false)
  },[inFocus,qaChain?.key,nav])
  useEffect(()=>{
    if(!linked)return
    onSaved(null)
    showBoundary(null)
    pin(null)
    inspect(focusFlow.run||null)
    setFold(prev=>{const next=new Map(prev);next.delete(linked.key);return next})
    showOriginal(linked.key,!focusFlow.workflow&&!!linked.workflow)
  },[focusFlow?.nonce,linked?.key])
  useEffect(()=>{
    if(!linked||!open)return
    let frame,tries=0
    const reveal=()=>{
      const root=destination.current
      if(!root?.isConnected)return
      const node=root.querySelector('.at50-node[aria-pressed=true]')
      const diagram=root.querySelector('.at50-wrap')
      const review=focusFlow.view==='step'&&root.querySelector('.at-step-review')
      if(!review&&(!diagram||focusFlow.view==='node'&&!node)&&++tries<70){frame=requestAnimationFrame(reveal);return}
      const item=review||diagram||root
      item.scrollIntoView({block:'nearest',behavior:'instant'})
    }
    frame=requestAnimationFrame(reveal)
    return ()=>cancelAnimationFrame(frame)
  },[focusFlow?.nonce,linked?.key,open])
  useEffect(()=>{if(!selected||selected!==command?.run)setCommand(null)},[selected])
  useEffect(()=>{if(focus){onSaved(null);setFold(prev=>{
    const next=new Map(prev)
    for(const c of chains)if(c.workflow?.id===focus)next.delete(c.key)
    return next
  })}},[focus,nav])
  useEffect(()=>{
    if(!open||!match)return
    const id=requestAnimationFrame(()=>target.current?.scrollIntoView?.({block:'nearest',inline:'nearest'}))
    return ()=>cancelAnimationFrame(id)
  },[selected,match?.key,nav,open,command])
  const leader=people.get(data.leader)
  const action={hand:'我交接',forward:'我转发',reply:'我回复',relay:'我接力',parallel:'并行',retry:'重试',verify:'只读核对',reassign:'改派',takeover:'接管',rework:'返工',detached:'上级未记录'}
  const state=p=>p.status==='running'?
    (p.stats?.attempt>1?'重试中':p.accepted||p.stats?.state==='running'?'执行中':'等待接单'):
    ({blocked:'受阻',interrupted:'已中断',failed:'失败',history:'历史记录'}[p.status]||statusName(p.status))
  const brief=text=>{
    const summary=String(text||'').trim().split(/\r?\n|(?<=[。！？!?])\s*/u,1)[0].replace(/\s+/g,' ')
    return summary.length>88?summary.slice(0,87)+'…':summary
  }
  const [openIssue,report]=useState('')
  const original=async p=>{
    report('')
    try{await ctx.uiWorkspace.openSession(p.sessionId)}
    catch{report('无法打开 '+p.name+' 的原始会话，请刷新团队后重试。')}
  }
  const renderChain=c=>{
    const origin=messages.get(c.source)
    const plan=c.workflow
    const children=new Map()
    let done=0,busy=0,problem=0,approval=0,queued=0
    for(const n of c.nodes){
      const p=projects.get(n.run)
      if(!p)continue
      if(plan&&p.workflow===plan.id)continue
      const parent=n.parent||(n.via==='dispatch'?'captain':'root')
      if(!children.has(parent))children.set(parent,[])
      children.get(parent).push(n)
      if(p.receipt?.nextRun)continue
      if(p.status==='queued')queued++
      else if(p.status==='done')done++
      else if(p.status==='approval')approval++
      else if(currentRun(p.status))busy++
      else if(p.status!=='history')problem++
    }
    const waitingForReply=run=>projects.get(run)?.status==='running'&&children.get(run)?.some(child=>
      child.via==='delegate'&&projects.get(child.run)?.status==='running')
    const waitingCount=c.nodes.filter(n=>waitingForReply(n.run)).length
    const callState=p=>p.execution?.label||(waitingForReply(p.run)?'等待回复':p.receipt?.label||state(p))
    const chosen=c===match&&projects.get(selected)
    const review=chosen?.execution?.leaderReview,prior=chosen?.execution?.followupOf
    const reviewLabels={accept:'验收通过',ask:'等待你确认',review:'交叉复核',relay:'接力处理',rework:'退回修订',retry:'重新尝试',reassign:'改派成员'}
    const reviewLink=(run,label)=>{
      const other=run&&run!==chosen?.run&&projects.get(run)
      if(!other||!c.nodes.some(n=>n.run===run))return null
      return h('button',{type:'button',className:'at9-link at44-review-link',onClick:()=>select(run)},
        label+' · '+(people.get(other.member)?.name||other.name||'原成员')+' ↗')
    }
    const folded=fold.get(c.key)
    const revision=[c.nodes.length,plan?.id,plan?.version].join('/')
    const expanded=!!chosen||(folded?.size===revision?!folded.closed:visible.has(c)&&(!c.turn||c===chains[0]||active.includes(c)||linked===c||retained===c))
    const toggle=()=>{
      if(chosen)select(null)
      if(c.nodes.some(n=>n.run===inspected))inspect(null)
      setFold(prev=>new Map(prev).set(c.key,{size:revision,closed:expanded}))
    }
    const states=plan?planGraphs(plan.tasks,plan,id=>people.get(id)?.name,(_,run)=>projects.get(run)).totals.map(t=>t.displayState[0]):[]
    const passed=states.filter(s=>s==='done'||s==='review').length
    const stepsDone=passed+' / '+states.length
    const planStatus=!plan?null:plan.held?[plan.held,'approval']:plan.basis?.error?['交付待核对','blocked']:
      plan.focus?.following&&plan.focus.ready?[!plan.focus.accepted?'待验收':plan.state==='done'&&!plan.focus.returning&&!plan.focus.next?.length?'待归档':'待推进','approval']:
      plan.tasks.some(t=>t.status==='approval')?['待审批','approval']:
      plan.draft.length?[new Set(plan.draft.map(phaseOf)).size+' 步待确认','approval']:
      plan.focus&&!plan.focus.following?['已暂停归入','waiting']:
      states.includes('error')?['需处理 · '+stepsDone,'blocked']:
      states.includes('hold')?['已暂停 · '+stepsDone,'waiting']:
      states.includes('running')?['执行中 · '+stepsDone,'running']:
      plan.state==='done'?['已完成 · '+stepsDone,'done']:['等待中 · '+stepsDone,'waiting']
    const qaOwner=c===qaChain
    const summary=qaOwner?progress.label:c.turn&&!c.nodes.length?(c.answer?'已回复':'暂无回复'):planStatus?planStatus[0]:approval?approval+' 项待审批':waitingCount?(busy-waitingCount)+' 执行 · '+waitingCount+' 等待':
      busy?busy+' 项执行中'+(queued?' · '+queued+' 等待':''):problem?problem+' 项需处理':queued?queued+' 等待接力':done+' / '+done+' 完成'
    const tone=c.turn&&c.answer&&!c.nodes.length?'done':qaOwner?({error:'blocked',hold:'approval'}[progress.tone]||progress.tone):planStatus?planStatus[1]:approval?'approval':busy||queued?'running':problem?'blocked':done?'done':'history'
    const label=origin?.deleted?'此消息已移除':brief(qaOwner&&progress.requirement||(!plan?.anchor?.startsWith('w:')&&origin?.text)||plan?.goal||projects.get(c.nodes[0]?.run)?.title||'群内协作')
    const visibleRuns=c.nodes.filter(n=>{
      const p=projects.get(n.run)
      return p&&(!plan||p.workflow!==plan.id)
    })
    const ordinary=()=>{
      if(!visibleRuns.length)return null
      const admitted=new Set(visibleRuns.map(n=>n.run))
      const rootId=':request',leadId=':leader'
      const branches=visibleRuns.map((n,i)=>{
        const p=projects.get(n.run),req=requests.get(n.run)
        const hidden=!!(req?.deleted||origin?.deleted||p.execution?.task===null)
        const after=(n.parents?.length?n.parents:n.parent?[n.parent]:[]).filter(id=>admitted.has(id))
        if(!after.length)after.push(n.via==='dispatch'&&leader?leadId:rootId)
        const name=p.name||people.get(p.member)?.name||'原成员'
        const task=hidden?'此消息已移除':p.execution?.task||p.todo||req?.text||p.title||'等待分工'
        const tone=workflowState({status:p.status,quality:p.quality},p,false)[0]
        const stats=p.execution||{},fallback=p.receipt||p.stats||{}
        return {id:n.run,run:n.run,after,member:p.member,name,task,hidden,status:p.status,
          model:hidden?'':stats.actualModel||p.model||people.get(p.member)?.model,
          metrics:hidden?'':[elapsed(stats.elapsedMs??fallback.elapsedMs),memberTokens(stats.tokens??fallback.tokens)].filter(Boolean).join(' · '),
          displayState:[tone,callState(p)],caption:n.stage?'第 '+n.stage+' 步':action[n.via]||'分工 '+(i+1)}
      })
      const fromLead=branches.filter(t=>t.after.includes(leadId))
      const roots=[]
      if(branches.some(t=>t.after.includes(rootId)))roots.push({id:rootId,caption:'来源',boundary:true,after:[],
        self:!origin?.automation&&!source,name:origin?.automation?'团队自动化':origin?.name||'我',task:label,displayState:['done','已发送']})
      if(fromLead.length)roots.push({id:leadId,caption:'负责人',boundary:true,member:leader.id,name:leader.name,
        after:[],task:label,displayState:['done','已派发']})
      const tasks=[...roots,...branches]
      for(const root of roots){
        root.sources=branches.filter(t=>!t.hidden&&t.after.includes(root.id)).map(t=>t.run)
        root.description=origin&&!origin.deleted&&origin.text||label
      }
      const activeRun=chosen?.run||(boundary?.key===c.key?boundary.id:inspected)
      const pick=run=>{
        if(chosen){pin(c.key);select(null)}
        const next=run===activeRun?null:run
        const isSource=roots.some(t=>t.id===next)
        showBoundary(isSource?{key:c.key,id:next}:null)
        inspect(isSource?null:next)
      }
      const log=(t,close,actions)=>{
        const job=projects.get(t.run)
        return !t.hidden&&job.execution?.monitor&&h(WorkerLog,{key:t.run,sid,data,p:job,actions,
          locate:origin&&scope43(sid,data)?()=>{close?.();locate43(sid,data,origin.key)}:null})
      }
      const alert=t=>['warning','danger'].includes(projects.get(t.run).execution?.monitor?.level)
      const dispatchTools=(t,close,links)=>{
        const managing=chosen?.run===t.run
        const actions=h(React.Fragment,null,links,
          data.canPost&&runMenu(projects.get(t.run),managing,()=>{close?.();manage(t.run)}))
        return h(React.Fragment,null,log(t,close,actions)||box('at66-actions',actions),
          !t.hidden&&h(ProjectReferences,{key:t.run,sid,data,run:t.run}))
      }
      return box('at65-ordinary',
        h(WorkflowGraph,{tasks,mode:'dispatch',label:plan?'原始委派':'委派流程图',members:data.members,
          flowContext:{sid,data,anchor:c.key,manage},
          plan:{goal:label,version:revision,draft:[]},relations:workflowRelations(tasks,activeRun),
          pick,dispatchTools,who:id=>people.get(id)?.name||'原成员',
          projectOf:(t,run)=>t.hidden?null:projects.get(run),openSource:original}),
        ...branches.filter(t=>!t.hidden&&t.run!==activeRun&&alert(t))
          .map(t=>h('div',{key:t.run,className:'at65-alert'},h('strong',null,t.name+' · '+t.caption),log(t))))
    }
    const source=origin&&!origin.mine&&origin.agent?people.get(origin.agent):null
    const runs=new Set(c.nodes.map(n=>n.run))
    const letters=expanded&&(data.groupMail||[]).filter(m=>runs.has(m.srcRun)||runs.has(m.dstRun)||
      (!m.srcRun&&!m.dstRun&&m.anchor===c.key))
    const showBasis=!!((plan||qaOwner)&&visibleRuns.length&&(originals.has(c.key)||qaOwner&&(chosen||linked===c)))
    const ended=outcome.get(c)
    return h('section',{className:'at19-chain'+(!ended&&(busy||approval||plan&&plan.state!=='done')?' live':''),key:c.key,
      ref:linked===c?destination:undefined},
      box(!origin?.automation&&!source?'at19-personal':'',
        !origin?.automation&&!source&&h(SelfAvatar,{place:'chain'}),
        h('button',{type:'button',className:'at19-root','aria-expanded':expanded,onClick:toggle,title:label},
        origin?.automation?h(Icon,{size:26}):source?face(source,26):null,
        span('at19-body',span('at19-line',h('strong',{className:'at9-ell'},origin?.automation?'团队自动化':source?.name||'我'),
          c.turn?span('at9-role','第 '+c.turn+' 轮'):plan?span('at9-role','计划'):h('time',{className:'at19-stamp',title:format(c.created)},stamp(c.created)===stamp(Date.now())?tick(c.created):format(c.created)),
          span('at19-status '+(ended?'blocked':tone),ended||summary),glyph(expanded?'down':'chev')),
        span('at19-message',label)))),
      plan&&h('div',{hidden:!expanded},
        h(WorkflowPanel,{key:plan.id,sid,data,chain:c,nav,focus:saved||focus,onSaved,openSource:original,selectedRun:chosen?.run,
          manage,inactive:showBasis,focusFlow:linked===c?focusFlow:null})),
      expanded&&c.turn>0&&box('at97-round',
        c.answer&&box('at9-plain',roundExcerpt37(c.answer.text)),
        box('at9-links',btn('定位提问',()=>locate43(sid,data,c.source),'at9-link'),
          c.answer&&btn('查看回复',()=>locate43(sid,data,c.answer.key),'at9-link'))),
      expanded&&qaOwner&&!showBasis&&progressPlan,
      expanded&&(!plan&&!qaOwner||showBasis)&&ordinary(),
      expanded&&(plan||qaOwner)&&visibleRuns.length>0&&btn(showBasis?(qaOwner?'返回验收进度':'返回分步计划'):'查看原始委派',()=>{
        if(chosen)select(null)
        showOriginal(c.key,!showBasis)
      },'at9-link at75-origin'),
      expanded&&c.key&&h(ProjectReferences,{key:c.key,sid,data,anchor:c.key}),
      expanded&&letters.length>0&&box('at26-toolbox',h(GroupMailbox,{sid,data,letters})),
      expanded&&!plan&&data.canPost&&data.workControls?.filter(w=>!w.workflow&&c.nodes.some(n=>w.allRuns.includes(n.run))).map(w=>
        h(WorkControls,{key:w.anchor,sid,data,anchor:w.anchor})),
      chosen&&data.canPost&&h('div',{className:'at19-info',ref:target},
        box('at9-row at19-detailHead',h('strong',{className:'at9-fill'},chosen.name+' · 分工操作'),
          h('button',{type:'button',className:'at9-icon','aria-label':'关闭分工操作',onClick:()=>select(null)},glyph('x'))),
        (review||prior)&&box('at26-fields at44-review',
          reviewLink(prior,'上一次交付'),
          review&&h('strong',null,'负责人 · '+(reviewLabels[review.action]||'已核对')),
          review?.reason&&box('at9-plain',review.reason),
          reviewLink(review?.nextRun,'后续分工')),
        chosen.status==='approval'&&h(TaskView,{key:selected,sid,data,project:chosen,approvalOnly:true}),
        chosen.quality&&h(QualityReview,{key:'quality-'+chosen.run,sid,data,p:chosen}),
        chosen.receipt&&h(GroupControls,{key:chosen.run,sid,data,p:chosen,command}),
        chosen.compact?.allowed&&h(ExecutionDetails,{key:'compact-'+chosen.run,sid,data,p:chosen})))
  }
  const earlier=chains.length-visible.size
  const awaiting=!open&&active.filter(c=>c.nodes.some(n=>projects.get(n.run)?.status==='approval')).length
  const drafts=active.filter(c=>c.workflow?.draft.length).length
  const notice=progress?.active?span('at19-status running',progress.label):
    progress?.tone==='hold'&&progress.phase!=='cancel'?span('at19-status approval',progress.label):
    drafts?span('at19-status approval',drafts+' 份计划待确认'):awaiting?span('at19-status approval',awaiting+' 条待审批'):
    active.length?span('at19-status running',active.length+' 条进行中'):null
  return h('section',{className:'at18-board at19-tree','aria-label':'任务进度'},
    sectionHeading(h('svg',{viewBox:'0 0 24 24','aria-hidden':true},h('path',{d:'M6 8v8c0 1.1.9 2 2 2h6M6 8v1c0 1.1.9 2 2 2h6'}),
      h('circle',{cx:6,cy:5,r:3}),h('rect',{x:14,y:8,width:7,height:5,rx:1.4}),h('rect',{x:14,y:16,width:7,height:5,rx:1.4})),
      '任务进度',chains.length+(progress&&!qaChain?1:0),open,toggleSection,
      earlier>0&&btn(history?'仅看当前':'全部会话 · '+chains.length,()=>{if(history)pin(null);showHistory(!history)},'at9-link at19-history'),notice),
    // Keep in-progress intervention drafts mounted when the whole tree folds.
    h('div',{className:'at19-chains',hidden:!open},
      data.canPost&&data.dispatchPolicy&&h(SessionProgress97,{sid,data}),
      !byQuestion&&data.canPost&&data.dispatchPolicy&&h(DispatchOptions,{key:'policy',sid,data}),
      !qaChain&&progressPlan,
      open&&qa&&qa.id!==progress?.trace?.id&&data.canPost&&h(QaTrace,{key:qa.id,sid,data,row:qa}),
      !byQuestion&&!(byPlan&&chains.some(c=>c.workflow?.focus?.following||c.workflow?.draft.length))&&data.canPost&&data.groupDelegate&&h(WorkflowPanel,{key:'creator',sid,data,onSaved,sources:chains.flatMap(c=>c.sources||[])}),
      !history&&earlier>0&&!visible.size&&box('at9-empty','暂无进行中的分工，点击「全部会话」查看历史计划和已停止的任务。'),
      !chains.length&&!qa&&!progress&&box('at9-empty',byQuestion?'每次提问和对应回复会在这里显示。':byPlan?'还没有整体计划。请说明目标，或点击「新建计划」。':data.dispatchPolicy?.autoPlan===false?'委派后可在这里跟进成员进度。':'可以直接说「先排查，再修复并验证」。在这里查看分工和进度。'),
      openIssue&&box('at9-error',openIssue),...chains.filter(c=>history||visible.has(c)).map(renderChain)))
}
