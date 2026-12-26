// Only a live attempt can renew its own progress. A replayed event, late
// result, timer heartbeat or status read must never extend another attempt.
const active=new Map()
export function markDeadlineProgress(run,request,ts=Date.now()){
  const clock=active.get(request)
  return !!clock&&clock.run===run&&clock.progress(ts)
}
export function currentDeadline(run,request){
  const clock=active.get(request)
  if(clock&&clock.run===run)return clock.current()
}
// A button press belongs to a particular RPC and version. Two tabs viewing
// the same warning must not accidentally add the same allowance twice.
export function extendDeadline(run,request,revision,minutes){
  const clock=active.get(request)
  if(!clock||clock.run!==run||![15,30,60].includes(minutes))return null
  return clock.extend(revision,minutes)
}

export function deadlineLimits(member,team,acceptance){
  const bound=(a,b)=>Math.min(a||Infinity,b||Infinity)
  const optional=key=>{
    const limit=bound(member[key],team[key])
    return Number.isFinite(limit)?limit:0
  }
  const limits={timeout:Math.min(member.timeout||900,team.timeout||900),
    idleTimeout:optional('idleTimeout'),totalTimeout:optional('totalTimeout')}
  if(acceptance&&member.acceptance){
    // Only a submitted, approved suite can supply the counts. Renew the
    // normal step on real progress, respecting explicit idle / hard limits.
    const seconds=900+30*acceptance.cases+60*acceptance.resources
    const budget=Math.min(14400,Math.max(1800,seconds*acceptance.rounds))
    if(!limits.totalTimeout)limits.totalTimeout=Math.max(limits.timeout,budget)
    if(!limits.idleTimeout)limits.idleTimeout=Math.min(900,limits.timeout)
  }
  return limits
}

export function deadlineText({timeout,idleTimeout,totalTimeout},reason){
  if(reason==='total')return '团队分工总超时（'+totalTimeout+' 秒）'
  if(reason==='idle')return '团队无进展超时（'+idleTimeout+' 秒）'
  return '团队单步超时（'+timeout+' 秒）'
}

// 'started' belongs to the whole assignment, including backoff, follow-up
// steps and recovery. Only 'attemptStarted' resets on a fresh RPC.
export function workerDeadline({run,request,slot,attempt,started,attemptStarted,limits,signal,observe,slow,
  autoSteps=0,hardUntil=0}){
  const {timeout,idleTimeout,totalTimeout}=limits
  const step=timeout*1000
  let hard=totalTimeout?Math.max(started+totalTimeout*1000,hardUntil):Infinity
  let stepEnd=attemptStarted+step,lastProgress=attemptStarted,revision=0,extensions=0
  let grantedAt=0,grantedUntil=0
  const controller=new AbortController()
  let handle,expired,closed=false,notified=false
  const warnings=new Set()
  const next=()=>{
    const idle=idleTimeout?Math.max(grantedUntil,lastProgress+idleTimeout*1000):Infinity
    if(hard<=stepEnd&&hard<=idle)return {deadline:hard,reason:'total',base:Math.max(started,grantedAt)}
    if(idle<stepEnd)return {deadline:idle,reason:'idle',base:Math.max(lastProgress,grantedAt)}
    return {deadline:stepEnd,reason:'step',base:stepEnd===grantedUntil?grantedAt:stepEnd-step}
  }
  function extend(version,minutes){
    const now=Date.now(),previous=next()
    if(closed||signal.aborted||expired||version!==revision||now>=previous.deadline)return null
    // Give the owner the full increment even when two or three limits are
    // close together. Never count a human click as a worker progress event.
    grantedAt=now
    grantedUntil=previous.deadline+minutes*60000
    stepEnd=Math.max(stepEnd,grantedUntil)
    hard=Math.max(hard,grantedUntil)
    revision++
    warnings.clear()
    clearTimeout(handle)
    emit('manualExtension',{minutes,revision,hardUntil:Number.isFinite(hard)?hard:0})
    tick()
    return {deadlineAt:grantedUntil,revision,minutes}
  }
  function emit(kind,extra={}){
    if(!observe)return
    const {deadline,reason}=next()
    // Monitoring must not be able to interrupt or authorize an operation.
    try{
      observe({run,request,slot,attempt,kind,reason,started,attemptStarted,lastProgress,
        deadline,...limits,ts:Date.now(),...extra})
    }catch{}
  }
  function progress(ts){
    if(closed||signal.aborted||expired||!Number.isFinite(ts))return false
    const now=Date.now()
    const previous=next()
    if(ts>now||ts<=lastProgress||now>=previous.deadline)return false
    lastProgress=ts
    // A later idle cutoff can uncover a step/total warning that is due
    // sooner. Re-evaluate only on a boundary change or a prior warning.
    if(previous.reason==='idle'&&(warnings.size||next().reason!=='idle')){
      if(warnings.size){
        warnings.clear()
        emit('renewed')
      }
      clearTimeout(handle)
      tick()
    }
    // Normal renewals only move the next wake-up later. No timer per chunk.
    return true
  }
  function stop(){
    closed=true
    clearTimeout(handle)
    signal.removeEventListener('abort',stop)
    if(active.get(request)===clock)active.delete(request)
  }
  function expire(reason){
    if(expired===reason||signal.aborted)return
    expired=reason
    stop()
    emit('expired',{reason,...(reason==='total'?{deadline:hard}:{})})
    controller.abort(new DOMException('Worker '+reason+' timeout','TimeoutError'))
  }
  // Check at admission and on return as well as in timer callbacks. A delayed
  // event loop must not accept a late result or renew an already idle attempt.
  function check(){
    if(closed||signal.aborted)return
    const now=Date.now(),{deadline,reason}=next()
    if(now<deadline)return
    if(reason==='step'&&(hard<Infinity||extensions<autoSteps)&&now<hard&&lastProgress>=stepEnd-step*.25&&
        now<stepEnd+step&&(!idleTimeout||now<lastProgress+idleTimeout*1000)){
      stepEnd+=step
      extensions++
      warnings.clear()
      emit('extended')
      return
    }
    expire(now>=hard?'total':reason)
  }
  function tick(){
    check()
    if(closed)return
    const {deadline,base}=next()
    let due=deadline
    for(const percent of [75,90]){
      if(warnings.has(percent))continue
      const at=base+(deadline-base)*percent/100
      if(Date.now()<at){due=at;break}
      warnings.add(percent)
      emit('warning'+percent)
      if(!notified){
        notified=true
        try{slow?.()}catch{}
      }
    }
    if(!closed)handle=setTimeout(tick,Math.max(1,Math.ceil(due-Date.now())))
  }
  const clock={run,progress,extend,current:()=>{
    const {deadline,reason}=next()
    return {deadline,reason,lastProgress,revision}
  }}
  if(signal.aborted)stop()
  else{
    signal.addEventListener('abort',stop,{once:true})
    if(observe||idleTimeout||totalTimeout)active.set(request,clock)
    emit('start')
    tick()
  }
  return {
    signal:controller.signal,stop,check,emit,
    get reason(){return expired},
    get timeoutMessage(){
      return deadlineText({timeout:Math.ceil((stepEnd-attemptStarted)/1000),
        idleTimeout:Math.max(idleTimeout,Math.ceil((grantedUntil-lastProgress)/1000)),
        totalTimeout:Math.ceil((hard-started)/1000)},expired)
    },
    // A first failure may already have stopped the attempt clock. The hard
    // limit still runs while a safe retry is being considered.
    remaining(){
      const left=hard-Date.now()
      if(left<=0)expire('total')
      return Math.max(0,left)
    }
  }
}
