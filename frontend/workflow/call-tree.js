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
  if(branches.some(p=>p.status==='queued')||work.some(t=>currentRun(t.status)||t.receipt?.state==='paused'))return ''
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
// Reuse the index for local UI changes. The room stream supplies an immutable
// snapshot, while switching modes changes only the ordering and QA projections.
const progressIndexes=new WeakMap()
function progressIndex(data,mode){
  let cache=progressIndexes.get(data.group)
  if(!cache||cache.session!==data.sessionId||cache.team!==data.team||cache.binding!==data.bindingId||
    cache.members!==data.members||cache.peopleCount!==data.members.length||cache.leader!==data.leader||
    cache.delegate!==data.groupDelegate||cache.contexts!==data.taskContexts||cache.count!==data.taskContexts?.length||
    cache.size!==data.group.length||cache.projects!==data.projects||
    cache.jobs!==data.projects.length||cache.workflows!==data.workflows||cache.plans!==data.workflows?.length||
    cache.calls!==data.callChains||cache.records!==data.callChains?.length||cache.archive!==data.archivedPlans||
    cache.controls!==data.workControls||cache.controlCount!==data.workControls?.length||cache.archivedCount!==data.archivedPlans?.length){
    const projects=new Map(data.projects.map(p=>[p.run,p]))
    const people=new Map(data.members.map(a=>[a.id,a]))
    const messages=new Map(),requests=new Map()
    for(const m of data.group){
      messages.set(m.key,m)
      if(m.kind==='user')requests.set(m.run,m)
    }
    const controls=new Map((data.workControls||[]).map(row=>[row.anchor,row.mode]))
    cache={session:data.sessionId,team:data.team,binding:data.bindingId,leader:data.leader,
      members:data.members,peopleCount:data.members.length,contexts:data.taskContexts,count:data.taskContexts?.length,
      delegate:data.groupDelegate,controlCount:data.workControls?.length,archivedCount:data.archivedPlans?.length,
      size:data.group.length,projects:data.projects,jobs:data.projects.length,
      workflows:data.workflows,plans:data.workflows?.length,calls:data.callChains,records:data.callChains?.length,
      archive:data.archivedPlans,controls:data.workControls,views:new Map(),index:{projects,people,messages,requests,controls}}
    progressIndexes.set(data.group,cache)
  }
  if(cache.views.has(mode))return cache.views.get(mode)
  const {projects,messages,controls}=cache.index
  const home=mode==='overview'
  // The overview has no question history, archived plans or conversion sources.
  const anchors=home&&new Set((data.workflows||[]).map(w=>w.anchor))
  const chains=home?planChains({...data,archivedPlans:[],groupDelegate:false,
    callChains:(data.callChains||[]).filter(c=>anchors.has(c.key))},projects,'plan'):planChains(data,projects,mode)
  const active=[],past=[],outcome=new Map()
  const openJob=p=>p&&!p.receipt?.nextRun&&(currentRun(p.status)||p.status==='queued'||p.receipt?.state==='paused')
  for(const c of chains){
    const w=c.workflow,delivery=!w&&messages.get(c.source)?.delivery80
    const ended=delivery?.closed?(delivery.automatic?'已完成':'已归档'):chainOutcome(c,projects,controls)
    outcome.set(c,ended)
    const ongoing=!ended&&(w?.focus?.following||w?.draft.length||w?.state==='active'||w?.held||
      controls.get(c.key)==='hold'||c.nodes.some(n=>openJob(projects.get(n.run))))
    if(home){
      if(!ongoing||w.held||controls.get(c.key)==='hold')continue
      if(!w.tasks.some(t=>!t.supersededBy&&['running','recovering'].includes(t.status)&&
        !['paused','stopping'].includes(projects.get(t.run)?.receipt?.state)))continue
    }
    if(ongoing)active.push(c)
    else past.push(c)
  }
  const result={...cache.index,chains,active,past,outcome}
  cache.views.set(mode,result)
  return result
}
// The policy version consists of team.session.workspace revisions. A
// poll may be between two quick writes and resolve after the newest ack.
// Only the local revision of the same binding is comparable.
function progressPolicy142(confirmed,base,data){
  if(!confirmed||!base||confirmed.sessionId!==data.sessionId||confirmed.team!==data.team||
    confirmed.bindingId!==data.bindingId)return base
  const {policy,before}=confirmed
  if(base.version===policy.version)return base
  const parse=v=>/^(\d+)\.(\d+)\.(\d+)$/.exec(v)
  const previous=parse(base.version),next=parse(policy.version)
  if(previous&&next)return previous[1]===next[1]&&previous[3]===next[3]&&
    Number(previous[2])<Number(next[2])?policy:base
  return before.has(base.version)?policy:base
}

function CallTree({sid,data,selected,select,nav,open,toggleSection,focus,focusFlow,overviewOnly=false}){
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
  const [confirmed,applyPolicy]=useState(null)
  const base=data.dispatchPolicy
  const policy=progressPolicy142(confirmed,base,data)
  const applied=next=>applyPolicy({sessionId:sid,bindingId:data.bindingId,team:data.team,
    before:new Set([...(policy===base?[]:confirmed.before),policy.version]),policy:next})
  useEffect(()=>{
    if(!confirmed||policy===base)return
    // Coalesce rapid changes. Never clear a newer confirmation from an
    // effect scheduled for an older snapshot of this same conversation.
    // An acknowledged mode switch already carries its version. Let a
    // burst of successive changes settle before reconciling the full room.
    const timer=setTimeout(()=>refresh(sid,true),1200)
    return ()=>clearTimeout(timer)
  },[confirmed,sid,base?.version,policy===base])
  const byQuestion=policy?.progress==='qa'
  const byPlan=policy?.progress==='plan'
  const {projects,people,messages,requests,chains,active,past,outcome}=progressIndex(data,overviewOnly?'overview':policy?.progress)
  const [liveOpen,showLive]=useState(true),[page,setPage]=useState(0)
  const pageSize=20
  const pages=Math.max(1,Math.ceil(past.length/pageSize))
  const currentPage=Math.min(page,pages-1)
  const mountedPlans=useRef(new Set())
  const match=selected&&chains.find(c=>c.nodes.some(n=>n.run===selected))
  const retained=pinned&&chains.find(c=>c.key===pinned)
  useEffect(()=>{
    if(match){pin(match.key);showBoundary(null)}
  },[match?.key,selected])
  const focused=(saved||focus)&&chains.find(c=>c.workflow&&c.workflow.id===(saved||focus)&&(!outcome.get(c)||c.workflow.id===focus))
  const linked=focusFlow&&chains.find(c=>focusFlow.workflow?c.workflow?.id===focusFlow.workflow:
    c.key===focusFlow.anchor&&c.nodes.some(n=>n.run===focusFlow.run))
  // Explicit navigation reveals the correct group and page, even for a
  // task older than the first page. An ordinary fold remains user-controlled.
  const jump=match||linked||focused
  const jumpPage=jump?Math.floor(past.indexOf(jump)/pageSize):-1
  useEffect(()=>{
    if(overviewOnly||!jump)return
    if(jumpPage>=0){showHistory(true);setPage(jumpPage)}
    else showLive(true)
  },[jump?.key,jumpPage,nav,focusFlow?.nonce,overviewOnly])
  const jumpVisible=!!jump&&!overviewOnly&&(jumpPage<0?liveOpen:history&&currentPage===jumpPage)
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
    if(!linked||!open||!jumpVisible)return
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
  },[focusFlow?.nonce,linked?.key,open,jumpVisible])
  useEffect(()=>{if(!selected||selected!==command?.run)setCommand(null)},[selected])
  useEffect(()=>{if(focus){onSaved(null);setFold(prev=>{
    const next=new Map(prev)
    for(const c of chains)if(c.workflow?.id===focus)next.delete(c.key)
    return next
  })}},[focus,nav])
  useEffect(()=>{
    if(!open||!match||!jumpVisible)return
    const id=requestAnimationFrame(()=>target.current?.scrollIntoView?.({block:'nearest',inline:'nearest'}))
    return ()=>cancelAnimationFrame(id)
  },[selected,match?.key,nav,open,command,jumpVisible])
  const leader=people.get(data.leader)
  const action={hand:'我交接',forward:'我转发',reply:'我回复',relay:'我接力',parallel:'并行',remaining:'继续剩余工作',retry:'重试',verify:'只读核对',reassign:'改派',takeover:'接管',rework:'返工',detached:'上级未记录'}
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
  const renderChain=(c,live)=>{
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
      if(p.receipt?.state==='unconfirmed'||p.execution?.leaderReview?.action==='ask'&&!p.execution.leaderReview.nextRun)problem++
      else if(p.status==='queued')queued++
      else if(p.status==='done')done++
      else if(p.status==='approval')approval++
      else if(currentRun(p.status))busy++
      else if(p.status!=='history')problem++
    }
    const waitingForReply=run=>projects.get(run)?.status==='running'&&children.get(run)?.some(child=>
      child.via==='delegate'&&projects.get(child.run)?.status==='running')
    const waitingCount=c.nodes.filter(n=>{
      const p=projects.get(n.run)
      return p?.status==='running'&&!p.receipt?.nextRun&&(!plan||p.workflow!==plan.id)&&
        (p.execution?.waiting||waitingForReply(p.run))
    }).length
    const callState=p=>p.execution?.leaderReview?.action==='ask'&&!p.execution.leaderReview.nextRun?'等待你确认':
      p.execution?.label||(waitingForReply(p.run)?'等待回复':p.receipt?.label||state(p))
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
    const expanded=!!chosen||(folded?.size===revision?!folded.closed:live||linked===c||focused===c||retained===c)
    const toggle=()=>{
      if(expanded&&plan)mountedPlans.current.add(plan.id)
      if(chosen)select(null)
      if(c.nodes.some(n=>n.run===inspected))inspect(null)
      setFold(prev=>new Map(prev).set(c.key,{size:revision,closed:expanded}))
    }
    const states=plan?progressStates(plan,projects):[]
    const passed=states.filter(s=>s==='done'||s==='review').length
    const stepsDone=passed+' / '+states.length
    const planStatus=!plan?null:plan.held?[plan.held,'approval']:plan.basis?.error?['交付待核对','blocked']:
      plan.focus?.following&&plan.turns?.some(t=>t.decision&&t.phase===plan.focus.phase)?['变更待确认','approval']:
      plan.progress?.blocked&&!plan.tasks.some(t=>t.status==='approval')&&!plan.draft.length?
        [plan.progress.owner==='member'?'成员核对中':'负责人待核对','waiting']:
      plan.focus?.following&&plan.focus.ready?[!plan.focus.accepted?'待验收':plan.state==='done'&&!plan.focus.returning&&!plan.focus.next?.length?'待归档':'待推进','approval']:
      plan.tasks.some(t=>t.status==='approval')?['待审批','approval']:
      plan.draft.length?[new Set(plan.draft.map(phaseOf)).size+' 步待确认','approval']:
      plan.focus&&!plan.focus.following?['已暂停归入','waiting']:
      states.includes('error')?['需处理 · '+stepsDone,'blocked']:
      states.includes('hold')?['已暂停 · '+stepsDone,'waiting']:
      states.includes('running')?['执行中 · '+stepsDone,'running']:
      plan.state==='done'?['已完成 · '+stepsDone,'done']:['等待中 · '+stepsDone,'waiting']
    const summary=c.turn&&!c.nodes.length?(c.answer?'已回复':'暂无回复'):planStatus?planStatus[0]:approval?approval+' 项待审批':waitingCount?
      (busy>waitingCount?(busy-waitingCount)+' 执行 · ':'')+(waitingCount+queued)+' 等待':
      busy?busy+' 项执行中'+(queued?' · '+queued+' 等待':''):problem?problem+' 项需处理':queued?queued+' 等待接力':done+' / '+done+' 完成'
    const tone=c.turn&&c.answer&&!c.nodes.length?'done':planStatus?planStatus[1]:approval?'approval':busy||queued?'running':problem?'blocked':done?'done':'history'
    const label=origin?.deleted?'此消息已移除':brief((!plan?.anchor?.startsWith('w:')&&origin?.text)||plan?.goal||projects.get(c.nodes[0]?.run)?.title||'群内协作')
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
    const showBasis=!!(plan&&visibleRuns.length&&originals.has(c.key))
    const ended=outcome.get(c)
    return h('section',{className:'at19-chain'+(!ended&&(busy||approval||plan&&plan.state!=='done')?' live':''),key:c.key,
      ref:linked===c?destination:undefined},
      box(!origin?.automation&&!source?'at19-personal':'',
        !origin?.automation&&!source&&h(SelfAvatar,{place:'chain'}),
        h('button',{type:'button',className:'at19-root','aria-expanded':expanded,onClick:toggle,title:label},
        origin?.automation?h(Icon,{size:26}):source?face(source,26):null,
        span('at19-body',span('at19-line',h('strong',{className:'at9-ell'},origin?.automation?'团队自动化':source?.name||'我'),
          c.turn?span('at9-role','第 '+c.turn+' 轮'):plan?span('at9-role','计划'):h('time',{className:'at19-stamp',title:format(c.created)},stamp(c.created)===stamp(Date.now())?tick(c.created):format(c.created)),
          span('at19-status '+(ended?['已完成','已归档'].includes(ended)?'done':'blocked':tone),ended||summary),glyph(expanded?'down':'chev')),
        span('at19-message',label)))),
      plan&&(expanded||mountedPlans.current.has(plan.id))&&h('div',{hidden:!expanded},
        h(WorkflowPanel,{key:plan.id,sid,data,chain:c,nav,focus:saved||focus,onSaved,openSource:original,selectedRun:chosen?.run,
          manage,inactive:showBasis,focusFlow:linked===c?focusFlow:null})),
      expanded&&c.turn>0&&box('at97-round',
        c.answer&&box('at9-plain',roundExcerpt37(c.answer.text)),
        box('at9-links',btn('定位提问',()=>locate43(sid,data,c.source),'at9-link'),
          c.answer&&btn('查看回复',()=>locate43(sid,data,c.answer.key),'at9-link'))),
      expanded&&(!plan||showBasis)&&ordinary(),
      expanded&&plan&&visibleRuns.length>0&&btn(showBasis?'返回分步计划':'查看原始委派',()=>{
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
  if(overviewOnly&&!active.length)return null
  const group=(key,title,count,shown,toggle)=>h('button',{type:'button',className:'at9-link at19-group at19-'+key,
    'data-progress-group':key,'aria-expanded':shown,onClick:toggle},
    glyph(shown?'down':'chev'),h('strong',null,title),span('at9-count',count))
  const awaiting=!open&&active.filter(c=>c.nodes.some(n=>projects.get(n.run)?.status==='approval')).length
  const drafts=active.filter(c=>c.workflow?.draft.length).length
  const notice=
    drafts?span('at19-status approval',drafts+' 份计划待确认'):awaiting?span('at19-status approval',awaiting+' 条待审批'):
    active.length?span('at19-status running',active.length+' 条进行中'):null
  return h('section',{className:'at18-board at19-tree','aria-label':'任务进度'},
    sectionHeading(h('svg',{viewBox:'0 0 24 24','aria-hidden':true},h('path',{d:'M6 8v8c0 1.1.9 2 2 2h6M6 8v1c0 1.1.9 2 2 2h6'}),
      h('circle',{cx:6,cy:5,r:3}),h('rect',{x:14,y:8,width:7,height:5,rx:1.4}),h('rect',{x:14,y:16,width:7,height:5,rx:1.4})),
      overviewOnly?'正在运行的计划':'任务进度',overviewOnly?active.length:chains.length,open,toggleSection,null,notice),
    // Keep in-progress intervention drafts mounted when the whole tree folds.
    h('div',{className:'at19-chains',hidden:!open},
      !overviewOnly&&data.canPost&&policy&&h(SessionProgress97,{sid,data,policy,applied}),
      !overviewOnly&&!byQuestion&&data.canPost&&policy&&h(DispatchOptions,{key:'policy',sid,data,policy}),
      !overviewOnly&&!byQuestion&&!(byPlan&&chains.some(c=>c.workflow?.focus?.following||c.workflow?.draft.length))&&data.canPost&&data.groupDelegate&&h(WorkflowPanel,{key:'creator',sid,data,onSaved,sources:chains.flatMap(c=>c.sources||[])}),
      openIssue&&box('at9-error',openIssue),
      !overviewOnly&&group('active','正在执行的任务',active.length,liveOpen,()=>showLive(!liveOpen)),
      h('div',{className:'at19-live-list',hidden:!overviewOnly&&!liveOpen},
        !active.length&&box('at9-empty',!chains.length&&byPlan?'还没有整体计划。请说明目标，或点击「新建计划」。':'暂无正在执行的任务。'),
        ...active.map(c=>renderChain(c,true))),
      !overviewOnly&&group('history','历史任务',past.length,history,()=>showHistory(!history)),
      !overviewOnly&&history&&h('div',{className:'at19-history-list'},
        !past.length&&box('at9-empty','暂无历史任务。'),
        pages>1&&box('at9-row at19-pages',
          btn('上一页',()=>setPage(currentPage-1),'at9-link at19-prev',!currentPage),
          span('at9-subtle',(currentPage+1)+' / '+pages),
          btn('下一页',()=>setPage(currentPage+1),'at9-link at19-next',currentPage+1===pages)),
        ...past.slice(currentPage*pageSize,(currentPage+1)*pageSize).map(c=>renderChain(c,false)))))
}
