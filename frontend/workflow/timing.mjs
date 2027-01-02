// One interpretation of the existing room snapshot for both progress views.
// No history reads, commands, wall-clock guesses about inactivity or shared state.
function signal40(t,p,plan,draft=false,control){
  const r=p?.receipt||{},e=p?.execution||{},a=e.monitor?.activity||{}
  const status=p?.status||t.status,review=e.leaderReview,quality=t.quality||e.quality||p?.quality
  const result=(tone,label,reason='',advice='')=>({tone,label,reason:typeof reason==='string'?reason:'',
    advice:typeof advice==='string'?advice:'',live:!r.ended&&['running','recovering'].includes(status)&&
      !r.nextRun&&!t.supersededBy&&!['paused','replaced','stopped','done'].includes(r.state)&&!draft})
  if(t.hidden||e.task===null)return {tone:'idle',label:'已移除',reason:'',advice:'',live:false}
  if(draft)return result('idle','待确认','计划草案，确认后才能开始。')
  if(t.supersededBy||r.nextRun||r.state==='replaced')return result('idle',t.supersededBy?'已转复审':'已转交')
  if(['cancelled','stopped','history'].includes(status)||r.state==='stopped')return result('idle',status==='history'?'历史记录':'已停止')
  if(['failed','blocked','rejected','interrupted'].includes(status)||r.state==='unconfirmed')
    return result('error',r.state==='unconfirmed'?'交付待核对':({failed:'失败',blocked:'受阻',rejected:'未获批准',interrupted:'已中断'})[status],
      t.reason||p?.workStatus?.blocker||e.reason||r.detail||a.notice,r.advice||a.advice)
  const todo=plan?.snapshot?.todos?.find(item=>item.node===t.id&&item.run===t.run)
  if(todo?.kind==='attention'||todo?.kind==='input')return result(todo.kind==='input'?'wait':'error',
    todo.kind==='input'?'待补充':'需核对',todo.reason||todo.text||t.reason||plan.snapshot.reason)
  if(status==='done'){
    if(review?.action==='ask'&&!review.answered&&!review.nextRun)return result('wait','等待你确认',review.reason)
    if(quality&&quality.status!=='passed')return result('error',quality.status==='failed'?'验收失败':'待复验',quality.issue||quality.issues?.[0]||t.reason)
    return t.reason?result('error','待核对',t.reason):result('done','已完成')
  }
  if(status==='approval'||e.label==='待工具授权')return result('wait',e.approval||e.label||'待审批',e.reason||t.reason||r.detail,r.advice)
  if(['paused','stopping'].includes(r.state))return result('wait',r.label||'已暂停',r.detail,r.advice)
  const blocker=status==='running'&&(p?.progress?.at(-1)?.blocker||!e.waitingFor?.length&&p?.workStatus?.blocker)
  const waiting=(label,reason,advice)=>result('wait',label,
    blocker?'遇到阻塞 · '+blocker+(reason&&reason!==blocker?' · '+reason:''):reason,advice)
  if(t.fileTicket||['writer_wait','member_wait'].includes(r.code))return waiting(r.code==='member_wait'?'等待成员':'等待文件',
    t.reason||r.detail||e.reason||'等待写入范围可用。',r.advice||a.next)
  if(status==='recovering')return result('run','恢复中',r.detail||t.reason,r.advice)
  if(status==='running'){
    if(e.llmRetry?.current?.phase==='waiting')return waiting('等待请求重试',e.llmRetry.current.reason||e.reason,a.next)
    if(e.waitingFor?.length)return waiting('等待回复','等待 '+e.waitingFor.length+' 项子任务回复',a.next)
    if(e.waiting)return waiting(e.label||'等待中',e.label==='等待模型响应'?a.action||e.label:e.reason||a.action,a.next)
    if(a.blocked||blocker)return result('wait','受阻',blocker||a.notice||a.action,a.advice||a.next)
    const accepted=(r.accepted||e.accepted)&&a.action==='等待成员接单'
    return result('run',accepted?'执行中':a.phase||'执行中',!accepted&&a.action||e.progress||r.label,!accepted&&(a.notice||a.next))
  }
  if(plan?.held||control==='hold'||control==='halt')return result('wait',control==='halt'?'已停止':'已暂停',plan?.held||t.reason)
  if(t.reason?.includes('成员空闲'))return result('wait','等待成员',t.reason)
  if(t.reason?.includes('并行名额'))return result('wait','等待名额',t.reason)
  if(t.reason?.includes('前置'))return result('wait','等待前置',t.reason)
  if(status==='queued'||status==='pending'||!status)return result('wait',e.label||'待调度',t.reason||e.reason||r.detail,r.advice)
  return result('idle',r.label||'暂无记录',t.reason)
}
function laneIndex40(data,existing){
  const projects=existing?.projects||new Map(),children=new Map()
  if(!existing)for(const p of data.projects||[])projects.set(p.run,projects.has(p.run)?null:p)
  for(const p of projects.values())if(p?.parent){
    if(!children.has(p.parent))children.set(p.parent,[])
    children.get(p.parent).push(p.run)
  }
  return {projects,children,people:existing?.people||new Map((data.members||[]).map(m=>[m.id,m])),
    messages:existing?.messages||new Map((data.group||[]).map(m=>[m.key,m])),
    requests:existing?.requests||new Map((data.group||[]).filter(m=>m.kind==='user'&&m.run).map(m=>[m.run,m])),
    controls:existing?.controls||new Map((data.workControls||[]).map(c=>[c.anchor,c.mode]))}
}
function laneTime40(value){
  return Number.isFinite(value)&&value>0&&value<8640000000000000?value:null
}
function laneModel40(chain,data,index=laneIndex40(data)){
  const {projects,people,messages,requests,controls,children}=index
  const plan=chain.workflow,removed=messages.get(chain.source)?.deleted
  const tasks=plan?.tasks||[],draft=plan?.draft||[],rows=[],byRun=new Map(),seen=new Set()
  const nodes=new Map((chain.nodes||[]).map(n=>[n.run,n]))
  const actions={retry:'重试',reassign:'改派',takeover:'接管',rework:'返工',verify:'复核',remaining:'续作'}
  const append=(t,isDraft=false)=>{
    const run=isDraft?'':t.run||'',id=run||JSON.stringify([isDraft?'draft':'step',t.id])
    if(seen.has(id))return
    seen.add(id)
    const p=run?projects.get(run):null
    if((run&&projects.has(run)&&!p)||(p?.workflow&&plan&&p.workflow!==plan.id)||
      (p&&t.id&&(t.thread&&t.thread!==p.thread||p.node&&t.id!==p.node)))return
    const e=p?.execution||{},m=e.monitor||{},r=p?.receipt||{},req=requests.get(run)
    const hidden=!!(removed||req?.deleted||t.hidden||e.task===null)
    const member=p?.member||t.member
    const name=p?.name||people.get(member)?.name||(member?'原成员':'待分配')
    const signal=signal40(hidden?{hidden}:t,p,plan,isDraft,controls.get(chain.key))
    const started=!hidden&&(laneTime40(r.started)||laneTime40(m.startedAt)||laneTime40(r.acceptedAt))||null
    // A registered child may queue before its first stage. Keep the real
    // start on the receipt and include only observed queue time in its lane.
    const declared=!hidden&&(m.declarationWaits||e.declarationWaits)
    const queuedAt=laneTime40(declared?.[0]?.from)
    const start=queuedAt&&(!started||queuedAt<started)?queuedAt:started
    const ended=hidden?null:laneTime40(r.ended)
    const end=ended&&ended>=start?ended:null
    const events=hidden?[]:(m.events||[]).filter(item=>laneTime40(item.at))
      .sort((a,b)=>a.at-b.at)
    // Call chains also link replacements to earlier attempts. Only a real
    // delegation supplies a parent for the lane's depth and replica number.
    const call=nodes.get(run),op=r.op||call?.via
    const previousRun=r.previousRun||(Object.hasOwn(actions,call?.via)&&call.parent)||''
    const successor=previousRun?(Object.hasOwn(actions,op)?actions[op]:'续作'):''
    const parent=p?.parent||(call?.via==='delegate'&&call.parent)||''
    const row={id,run,member,name,hidden,...signal,task:hidden?'此消息已移除':e.task||t.task||p?.todo||req?.text||p?.title||'等待分工',
      node:t.id||p?.node,parent:parent===previousRun?'':parent,previousRun,successor,status:isDraft?'draft':p?.status||t.status,
      start,end,events,partial:!hidden&&!!(m.truncated||e.historyMissing||m.waitsClipped||!start&&(end||events.length)||start&&!end&&!signal.live),
      since:hidden||r.code==='writer_wait'||e.waitingFor?.length?null:laneTime40(m.activity?.since),after:t.after||[],project:hidden?null:p}
    if(declared?.length){
      for(const w of declared){
        const from=laneTime40(w.from),to=laneTime40(w.to)
        if(from&&(to>=from||w.to==null&&signal.live&&r.code===w.code))
          (row.waits??=[]).push({from,to,label:w.code==='writer_wait'?'等待文件':'等待成员'})
      }
    }
    if(!hidden&&m.fileWaits?.length){
      for(const wait of m.fileWaits){
        const from=laneTime40(wait.from),to=laneTime40(wait.to)
        const open=wait.to==null&&signal.live&&r.code==='writer_wait'
        if(from&&(to>=from||open))(row.waits??=[]).push({from,to,label:'等待文件'})
        else row.partial=true
      }
    }
    if(run)byRun.set(run,row)
    rows.push(row)
  }
  for(const t of tasks)append(t)
  for(const t of draft)append(t,true)
  for(const run of nodes.keys())if(projects.get(run))append({run})
  // Older snapshots may omit indirect descendants from the chain. Follow only
  // explicit parent links in this room, once per run, even for cyclic records.
  for(let i=0;i<rows.length;i++){
    const {run,previousRun,node}=rows[i]
    if(previousRun&&!seen.has(previousRun)&&plan?.id&&node){
      const prior=projects.get(previousRun)
      if(prior?.workflow===plan.id&&prior.node===node&&prior.receipt?.nextRun===run)append({run:previousRun})
    }
    if(run)for(const child of children.get(run)||[])append({run:child})
  }
  const branches=new Map()
  for(const row of rows){
    const parent=byRun.get(row.parent)
    if(!parent)continue
    // A synchronous delegate starts blocking at registration, including
    // the time before a worker gets a slot. Both receipts already belong to
    // this room. Never infer a wait from a retry or an unrelated plan edge.
    if(!row.hidden&&!parent.hidden&&!row.successor&&row!==parent&&
       (nodes.get(row.run)?.via==='delegate'||row.project?.parent===parent.run)){
      const from=laneTime40(row.project?.created)||row.start
      const open=parent.live&&parent.project?.execution?.waitingFor?.includes(row.run)
      if(from&&(row.end>from||open))
        (parent.waits??=[]).push({from,to:row.end,label:'等待回复'})
    }
    if(!branches.has(parent))branches.set(parent,[])
    branches.get(parent).push(row)
    row.replica=!row.successor&&!!row.member&&parent.member===row.member
  }
  const ordered=[],placed=new Set(),counts=new Map(),expanded=new Set()
  const visit=root=>{
    const stack=[[root,0]]
    while(stack.length){
      const [row,depth]=stack.pop()
      if(placed.has(row))continue
      // The current step is listed first by the plan. Visit earlier attempts
      // with their original delegates before showing this replacement.
      const prior=byRun.get(row.previousRun)
      if(prior&&prior.parent===row.parent&&!placed.has(prior)&&!expanded.has(row)){
        expanded.add(row)
        stack.push([row,depth],[prior,depth])
        continue
      }
      placed.add(row)
      row.depth=depth
      row.index=row.member&&!row.successor?(counts.get(row.member)||0)+1:0
      if(row.index)counts.set(row.member,row.index)
      ordered.push(row)
      const subs=branches.get(row)||[]
      for(let i=subs.length-1;i>=0;i--)stack.push([subs[i],depth+1])
    }
  }
  for(const row of rows)if(!byRun.has(row.parent))visit(row)
  for(const row of rows)if(!placed.has(row))visit(row)
  return {rows:ordered,byRun}
}

// Event timestamps can precede the receipt or follow it by a few ms. Keep
// the log intact, clip only what we draw, and never bridge a gap in history.
function laneSpans40(row,until){
  const {start,events}=row,spans=[]
  if(!start||until<=start)return spans
  const boundaries=[]
  const add=(type,from,to,label,priority=1)=>{
    const left=Math.max(start,from),right=Math.min(until,to)
    if(right<=left)return
    const band={type,label,priority}
    boundaries.push({at:left,band,open:true},{at:right,band,open:false})
  }
  const states={'等待模型响应':'wait','等待模型重试':'retry','模型正在生成':'run','正在重试模型请求':'retry',
    '正在整理历史':'compact','开始计时':'wait'}
  for(let i=0;i<events.length;i++){
    const e=events[i],next=events[i+1]
    if(e.elapsedMs>0&&['操作完成','操作未成功'].includes(e.label))
      add(e.label==='操作完成'?'run':'error',e.at-e.elapsedMs,e.at,e.label)
    // Clipping preserves scattered checkpoints. Only consecutive events
    // in this attempt can prove a duration, even if timestamps are equal.
    if(states[e.label]&&next&&e.attempt===next.attempt&&next.label!=='开始计时'&&
       (Number.isSafeInteger(e.seq)?next.seq===e.seq+1:!row.partial))
      add(states[e.label],e.at,next.at,e.label,states[e.label]==='compact'?5:2)
  }
  if(row.live&&row.since)add(row.tone,row.since,until,row.label,2)
  for(const w of row.waits||[])add('wait',w.from,w.to??until,w.label,w.label==='等待文件'?6:4)
  // The outer workflow call contains child waits. Draw their union over
  // the tool duration, retaining the raw tool receipt in the log.
  const active=new Set()
  let last=start
  for(const point of boundaries.sort((a,b)=>a.at-b.at)){
    if(point.at>last&&active.size){
      let top
      for(const band of active)if(!top||band.priority>=top.priority)top=band
      const {type,label}=top,prev=spans.at(-1)
      if(prev&&prev.type===type&&prev.label===label&&prev.to===last)prev.to=point.at
      else spans.push({type,label,from:last,to:point.at})
    }
    if(point.open)active.add(point.band)
    else active.delete(point.band)
    last=point.at
  }
  return spans
}

export { signal40, laneModel40, laneIndex40, laneSpans40 }
