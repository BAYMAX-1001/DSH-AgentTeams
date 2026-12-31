import {createHash} from 'node:crypto'

// One read-only projection for the room, inbox and session list. It does not
// advance a plan or grant access. Every mutation still validates its own token.
const labels={draft:'草案',running:'执行中',pending:'待处理',paused:'已暂停',done:'已完成',stopped:'已终止'}
const phaseOf=t=>t.phase||t.stageId||t.id
const live=t=>['running','recovering'].includes(t.status)
const order=['approval','decision','input','failed','attention','review','advance','archive','draft']
const ordinaryWait=/^(?:等待调度|等待前置步骤 |前置步骤 \S+ (?:尚未通过验收|缺少可用的公开交付|已暂停或停止)|等待并行名额|等待指定成员空闲|等待符合条件的空闲成员领取|同一文件已有并行修改|原分工已中断，文件待核对|等待用户确认当前步骤交付|等待用户在原消息下确认变更|等待变更 #)/u
const failed={blocked:'执行受阻',failed:'执行失败',interrupted:'执行中断',rejected:'审批被拒绝',cancelled:'执行已取消',stopped:'执行已停止'}
const idFor=parts=>createHash('sha256').update(JSON.stringify(parts)).digest('hex')

function problem(t,p){
  const receipt=p?.receipt,review=p?.execution?.leaderReview
  const quality=t.quality||p?.quality
  if(!t.run){
    if(t.reason&&(!ordinaryWait.test(t.reason)||t.reason.includes('原分工已中断')))return ['attention',t.reason,['resumePending']]
    return
  }
  if(t.status==='approval'){
    const slot=p?.waiting?.slot
    return ['approval',slot?.startsWith('final')?'等待你确认交付':'等待你的审批',
      slot&&p.thread?[...p.waiting.controlHeld?[]:['approve'],'reject']:[]]
  }
  if(review?.action==='ask'&&!review.answered&&!review.nextRun)return ['input','等待你补充信息',[]]
  if(t.status==='blocked'&&p?.workStatus?.run===t.run&&p.workStatus.leaderAction==='retry'&&
      ['pending','sent'].includes(p.dispatchState))return
  const actions=receipt?.actions||[]
  if(failed[t.status]||receipt?.state==='unconfirmed'){
    if(receipt?.operationOutcome?.state==='unknown'){
      const detail=receipt.code==='writer_required'?'必改文件待核对':receipt.code==='merge_business'?'合并业务待核对':''
      return ['attention',detail?detail+'，请先核对写入回执':'操作结果未知，请先核对回执',
        receipt.mayRecheckWrites?['recheckWrites']:[]]
    }
    return ['failed',receipt?.label||failed[t.status]||'交付待核对',actions]
  }
  if(t.status==='done'){
    if(t.reason)return ['attention',t.reason,actions]
    if(quality&&quality.status!=='passed'){
      const retry=quality.version>0&&['failed','pending'].includes(quality.status)
      return ['attention',quality.label||'交付需要核验',
        retry?['recheck',quality.status==='failed'?'acceptFailed':'evidence']:actions]
    }
    if(p?.dispatchState==='failed'||p?.summaryGap&&!p.summaryReview)return ['attention','负责人汇总待核对',[]]
  }
}

export function taskSnapshot(plan,{projects,choices=[],hold,delegate=true,canPost=true}={}){
  const f=plan.focus,draft=plan.draft||[],todos=[]
  const tasks=(plan.tasks||[]).filter(t=>!t.supersededBy&&!(t.status==='cancelled'&&!t.run))
  const archived=!!plan.archived||f?.notice==='已归档'&&!draft.length
  const stopped=plan.state==='discarded'||plan.held==='本次工作已停止'||hold?.mode==='halt'
  // Pausing message collection keeps the phase gate and current work live.
  const paused=!!plan.held||hold?.mode==='hold'
  const resumeFocus=f&&!f.following&&f.notice!=='已归档'
  const changes=plan.progress?.blocked?new Set(plan.progress.issues?.map(i=>i.run)) : new Set()
  const phases=[...new Set([...tasks,...draft].map(phaseOf))]
  const active=[]
  let done=0,waiting='',current,pausedRun=false
  const add=(kind,reason,actions,extra={})=>{
    if(archived||stopped)return
    const target={workflow:plan.id,anchor:plan.anchor,version:plan.version,phase:f?.phase||'',
      ...f&&{revision:f.revision,stamp:f.stamp},...extra}
    // Message text, evidence, telemetry and time never affect an action ID.
    const id=idFor([kind,target,actions])
    todos.push({id,kind,reason,...target,actions:canPost?actions:[]})
  }
  if(hold?.confirmation&&hold.mode==='hold')add('approval','本次操作需要你确认',['release'],{holdVersion:hold.version})
  if(plan.policy?.unknown&&!paused)add('decision',plan.policy.reason||'请确认计划推进方式',['resumePending'])
  else if(plan.policy?.stepwise&&plan.state==='active'&&!f&&!paused)
    add('attention','缺少当前验收步骤，请核对计划后继续。',['followStep'])
  for(const {source,target} of choices)
    add('decision','等待确认补充要求',['resolveRequirement'],{source,phase:target.phase,stamp:target.stamp,choice:true})
  if(f?.following&&!paused)for(const turn of plan.turns||[]){
    if(turn.decision&&turn.phase===f.phase)add('decision','等待你确认本步变更',['includeStepQuestion'],{source:turn.source})
  }
  if(draft.length&&!paused){
    const blocked=plan.basis?.error||draft.find(t=>t.reason)?.reason||(!delegate&&'负责人没有委派权限')
    add('draft',blocked||'等待你确认计划',[...blocked?[]:['confirm'],'edit','discard'],{phase:phaseOf(draft[0])})
  }else if(plan.basis?.error&&!paused)add('attention',plan.basis.error,[])
  for(const t of tasks){
    const project=projects?.get(t.run)
    const p=project&&project.workflow===plan.id&&t.thread===project.thread&&project.anchor===plan.anchor?project:null
    const issue=problem(t,p)
    const valid=t.status==='done'&&!!t.run&&!issue&&!changes.has(t.run)&&
      (!t.acceptance?.length||!!(t.quality||p?.quality))
    if(valid){done++;continue}
    current??=t
    if(!stopped&&(p?.receipt?.paused||p?.receipt?.state==='paused')){pausedRun=true;continue}
    if(live(t))active.push(t)
    if(paused||draft.length&&t.status!=='approval')continue
    if(!issue){
      if(!t.run&&!waiting)waiting=t.reason
      continue
    }
    const [kind,reason,actions]=issue
    const quality=t.quality||p?.quality
    add(kind,reason,actions,{node:t.id,phase:phaseOf(t),...t.run&&{run:t.run,thread:t.thread},
      ...quality&&{qualityVersion:quality.version},...p?.receipt&&{receiptVersion:p.receipt.version},
      ...p?.waiting&&{slot:p.waiting.slot,controlRevision:p.waiting.controlRevision}})
  }
  if(!todos.length&&f?.ready&&!paused&&!pausedRun){
    // While collection is off, surface the actual gate but offer only the
    // operation the server accepts. Resuming issues a new review revision.
    const gate=(kind,reason,action,extra)=>resumeFocus?
      add(kind,reason+'，请先继续归入',['followStep']):add(kind,reason,[action],extra)
    if(!f.accepted)gate('review','等待你验收当前步骤','acceptStep',{
      ...f.next?.length?{afterAccept:'advance',targets:f.next.map(n=>n.id)}:
        plan.state==='done'&&!f.returning?{afterAccept:'finish'}:{}})
    else if(plan.state==='done'&&!f.returning&&!f.next?.length)gate('archive','等待你归档计划','finishStep')
    else if(f.next?.length)gate('advance','等待你推进下一步','advanceStep')
  }
  todos.sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind))
  const first=todos[0]
  const phase=first?.kind==='draft'?first.phase:f?.phase||first?.phase||phaseOf(active[0]||current||draft[0]||tasks.at(-1)||{})||''
  const step=phases.includes(phase)?(phases.indexOf(phase)+1)+'/'+phases.length:''
  const complete=plan.state==='done'&&done===tasks.length&&!plan.progress?.blocked&&!draft.length
  const state=stopped?(active.length?'running':'stopped'):archived?'done':
    first?(first.kind==='draft'&&!active.length?'draft':'pending'):paused||pausedRun&&!active.length?'paused':
    complete&&!f?'done':'running'
  const reason=first?.reason||(stopped&&active.length?'正在停止':state==='paused'?plan.holdMessage||'已暂停':
    state==='running'?(plan.progress?.blocked?plan.progress.message:active.length?'执行中':waiting)||'等待核对交付':labels[state])
  const actions=canPost&&!archived&&!stopped?[...new Set([
    ...todos.filter(t=>!t.run&&!t.node&&!t.choice).flatMap(t=>t.actions),
    ...resumeFocus&&!paused&&!draft.length?['followStep']:[],
    ...f?.following&&!paused?['pauseStep']:[],
    ...f?.following&&f.canBack&&!paused&&!todos.some(t=>t.kind==='decision')?['backStep']:[]
  ])]:[]
  return {state,label:labels[state],reason,phase,step,done,total:tasks.length+draft.length,
    running:active.length,pending:todos.length,todos,actions}
}

export function attachTaskSnapshots(data){
  if(!data.workflows?.length)return
  const projects=new Map(),holds=new Map(),choices=new Map()
  for(const p of data.projects||[])if(p.run&&p.workflow)
    projects.set(p.run,projects.has(p.run)?null:p)
  for(const h of data.workControls||[])holds.set(h.anchor,h)
  for(const q of data.requirementChoices||[])for(const target of q.targets){
    if(!choices.has(target.id))choices.set(target.id,new Map())
    choices.get(target.id).set(q.source,{source:q.source,target})
  }
  for(const plan of data.workflows)
    plan.snapshot=taskSnapshot(plan,{projects,hold:holds.get(plan.anchor),delegate:data.groupDelegate,
      canPost:data.canPost,choices:choices.get(plan.id)?.values()})
}
