// DSH_BIN=/path/to/@deepseek-ai/dsh/lib/bin.js node --test tests/native-pressure32.mjs
// Standalone Cordis context with temporary parent workspaces, simulated member
// callbacks and an in-memory audit sink. No DSH server, profile or model.
import assert from 'node:assert/strict'
import {getEventListeners} from 'node:events'
import {mkdirSync,mkdtempSync,realpathSync,rmSync} from 'node:fs'
import {createRequire} from 'node:module'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import test from 'node:test'
import {setImmediate as nextTurn,setTimeout as delay} from 'node:timers/promises'
import {NativePlanRunner} from '../plugin/native-workflow.js'
import {attachWorkflowEngine} from '../plugin/native-workflow-engine.js'
import {installNativeProvider,providerName} from '../plugin/native-workflow-provider.js'

const limit=3, members=8
const rounds=Number(process.env.NATIVE_ROUNDS||8)
const options={skip:!process.env.DSH_BIN&&'Set DSH_BIN to the local DSH entry point',timeout:300000}
const list=(n,make)=>Array.from({length:n},(_,i)=>make(i))
const mib=bytes=>Math.round(bytes/1048576*10)/10

async function fixture(t){
  const host=createRequire(resolve(process.env.DSH_BIN))
  const {Context}=host('@deepseek-ai/cordis')
  const root=realpathSync.native(mkdtempSync(join(tmpdir(),'native-pressure32-')))
  const ctx=new Context()
  let provider,runner
  t.after(async()=>{
    try{
      await runner?.close()
      await provider?.close()
      await ctx.fiber.dispose()
    }finally{rmSync(root,{recursive:true,force:true,maxRetries:5})}
  })
  const parents=list(12,i=>{
    const id='parent-'+i
    mkdirSync(join(root,id))
    return {id,session:{id,header:{origin:'root'}}}
  })
  const agents=new Map(parents.map(p=>[p.id,p]))
  ctx.provide('agents',agents)
  ctx.provide('profileContext',{installAnchor:host.resolve('@deepseek-ai/dsh/package.json')})
  ctx.provide('workingDirectory',{async ensure(agent){
    assert.equal(agent,agents.get(agent.id))
    return join(root,agent.id)
  }})
  ctx.provide('sandboxPolicy',{defaultMode:'read-only',resolve({session}){
    assert.equal(session,agents.get(session.id).session)
    return {mode:'read-only',workspaceRoot:join(root,session.id),sessionId:session.id}
  }})
  ctx.provide('sessionProjections',{register:async()=>({stateOf:()=>({})})})
  for(const name of ['fs-local','subprocess-local','sandbox-local','ptc-runtime-node','subagent']){
    await ctx.plugin(host('@deepseek-ai/dsh-'+name).default,{})
  }
  provider=installNativeProvider(ctx)
  const engine=attachWorkflowEngine(ctx)
  await nextTurn()
  assert.ok(engine.get(),'PTC workflow engine unavailable')

  const audit=new Map(),children=[],ends=[],progress=[],workflows=[]
  const db={sql(_sql,_ts,id,_actor,action,detail){
    if(!audit.has(id))audit.set(id,[])
    audit.get(id).push([action,detail])
    return {changes:1}
  }}
  ctx.on('subagent/start',info=>children.push(info))
  ctx.on('subagent/end',info=>ends.push(info))
  ctx.on('workflow/agent-start',({id},info)=>progress.push({id,...info}))
  ctx.on('workflow/end',({id},result)=>workflows.push({id,...result}))
  runner=new NativePlanRunner(ctx,db,{engine,provider:()=>provider,limit})
  return {ctx,runner,parents,audit,children,ends,progress,workflows,provider,engine}
}

test('native plan pressure across isolated parents, overflow, failed and cancelled assignments',options,async t=>{
  assert.ok(Number.isInteger(rounds)&&rounds>=1&&rounds<=64)
  const {ctx,runner,parents,audit,children,ends,progress,workflows,provider,engine}=await fixture(t)
  const started=performance.now(),initialRSS=process.memoryUsage.rss()
  const calls=new Map()
  let running=0,peak=0,peakBatches=0
  function submit(parent,planId,index,execute){
    const id=[parent.id,planId,index].join('/')
    const controller=new AbortController()
    const task={id,parentSession:parent.id,planId}
    const result=runner.submit(task,controller,async()=>{
      calls.set(id,(calls.get(id)||0)+1)
      peak=Math.max(peak,++running)
      peakBatches=Math.max(peakBatches,runner.stats().active)
      try{await execute(controller)}finally{running--}
    })
    return {task,controller,result,index}
  }
  async function drain(jobs){
    const outcomes=await Promise.allSettled(jobs.map(job=>job.result))
    // submit resolves before PTC has drained child progress and receipts.
    await nextTurn()
    while(runner.stats().active)await delay(5,undefined,{signal:t.signal})
    for(const parent of parents)assert.equal(ctx.subagents.capacityOf(parent).running,0,parent.id)
    assert.equal(runner.pending.size,0)
    assert.equal(runner.waiting.size,0)
    assert.equal(runner.retry,undefined)
    assert.equal(running,0)
    for(const {controller} of jobs)assert.equal(getEventListeners(controller.signal,'abort').length,0)
    assert.equal(children.length,ends.length)
    return outcomes
  }
  function checkNative({task,index},ok=true){
    const events=audit.get(task.id)
    assert.deepEqual(events?.map(e=>e[0]),['原生工作流启动','原生工作流回执'],task.id)
    const id=events[0][1].slice((task.planId+' · ').length)
    assert.equal(events[1][1],task.planId+' · '+id+(ok?' · 已返回':' · 请以分工状态为准'))
    // Follow the engine's sequence number to the actual DSH child, independent
    // of the parent captured by our callback and of the order of completion.
    const matching=progress.filter(p=>p.id===id&&p.seq===index+1)
    assert.equal(matching.length,1,task.id)
    const child=children.find(c=>c.id===matching[0].childId)
    assert.equal(child?.parentSessionId,task.parentSession,task.id)
    assert.equal(child.provider,providerName)
    assert.equal(ends.find(e=>e.id===child.id)?.stopReason==='completed',ok,task.id)
    return id
  }
  async function wave(planId,roots){
    const gate=Promise.withResolvers(),arrivals=new Set()
    const jobs=[]
    // Deliberately share plan ids between sessions and interleave submissions.
    for(let n=0;n<members;n++)for(const parent of roots){
      jobs.push(submit(parent,planId,n,async controller=>{
        if(roots.indexOf(parent)<limit)arrivals.add(parent)
        if(arrivals.size===limit)gate.resolve()
        await gate.promise
        await delay(members-n,undefined,{signal:controller.signal})
      }))
    }
    // Unblock surviving members on a broken dispatch path as well, so the
    // assertion can report a missing assignment rather than a stalled test.
    const timeout=setTimeout(gate.resolve,5000)
    const outcomes=await drain(jobs).finally(()=>clearTimeout(timeout))
    assert.equal(arrivals.size,limit)
    assert.deepEqual(workflows.filter(w=>w.stopReason==='error'),[])
    const groups=new Map()
    for(const [i,job] of jobs.entries()){
      if(outcomes[i].status==='rejected')throw outcomes[i].reason
      const {parentSession}=job.task
      const run=checkNative(job)
      if(!groups.has(parentSession))groups.set(parentSession,run)
      assert.equal(groups.get(parentSession),run)
    }
    assert.equal(new Set(groups.values()).size,roots.length)
  }
  for(let r=0;r<rounds;r++){
    await wave('normal-'+r,list(limit,i=>parents[(r*limit+i)%parents.length]))
  }
  const normal=rounds*limit*members
  assert.deepEqual(runner.stats(),{batches:rounds*limit,admitted:normal,started:normal,
    completed:normal,failed:0,fallback:0,active:0})
  assert.equal(workflows.length,rounds*limit)
  assert.equal(progress.length,normal)
  assert.equal(children.length,normal)
  assert.ok(peak>=limit)
  t.diagnostic(JSON.stringify({normal:runner.stats(),peakMembers:peak,elapsedMs:Math.round(performance.now()-started)}))

  await wave('burst',parents)
  const overflow=(parents.length-limit)*members
  assert.equal(runner.stats().fallback,0)
  assert.equal(peakBatches,limit)
  t.diagnostic(JSON.stringify({burst:parents.length*members,overflow,peakBatches}))

  const failure=Error('simulated member failure')
  const mixed=parents.slice(0,limit).flatMap(parent=>list(members,n=>submit(parent,'mixed',n,async controller=>{
    if(n===1)throw failure
    if(n===3)controller.abort()
    await delay(members-n,undefined,{signal:controller.signal})
  })))
  const outcomes=await drain(mixed)
  for(const [i,job] of mixed.entries()){
    const outcome=outcomes[i]
    if(job.index===1)assert.equal(outcome.reason,failure)
    else if(job.index===3)assert.equal(outcome.reason?.name,'AbortError')
    else assert.equal(outcome.status,'fulfilled')
    checkNative(job,outcome.status==='fulfilled')
  }
  assert.equal(runner.stats().failed,2*limit)
  assert.equal(runner.stats().fallback,0)

  const cancelled=parents.slice(0,limit).flatMap(parent=>list(members,n=>submit(parent,'cancel',n,assert.fail)))
  for(const job of cancelled)job.controller.abort()
  assert.ok((await drain(cancelled)).every(outcome=>outcome.status==='rejected'))
  for(const job of cancelled)assert.ok(!calls.has(job.task.id))
  await wave('recovery',parents.slice(0,limit))

  const live=parents.slice(0,limit).map(parent=>submit(parent,'shutdown',0,controller=>
    delay(30000,undefined,{signal:controller.signal})))
  const stopped=drain(live)
  while(running<limit)await delay(5,undefined,{signal:t.signal})
  await runner.close()
  assert.ok((await stopped).every(o=>o.reason?.name==='AbortError'))
  assert.ok(live.every(j=>j.controller.signal.aborted))
  assert.equal(engine.get(),undefined)
  await provider.close()
  assert.equal(ctx.subagents.getProvider(providerName),undefined)
  assert.equal(runner.stats().fallback,0)
  assert.equal(runner.stats().started,runner.stats().completed+runner.stats().failed)
  assert.equal(runner.stats().failed,3*limit)
  assert.equal(workflows.length,runner.stats().batches)
  assert.equal(workflows.filter(w=>w.stopReason==='cancelled').length,limit)
  assert.equal(workflows.filter(w=>w.stopReason==='error').length,0)
  assert.equal(new Set(children.map(c=>c.id)).size,children.length)
  assert.deepEqual(children.map(c=>c.runId).sort(),ends.map(c=>c.runId).sort())
  assert.equal(calls.size,runner.stats().started)
  for(const [id,count] of calls)assert.equal(count,1,id)
  t.diagnostic(JSON.stringify({final:runner.stats(),uniqueCallbacks:calls.size,cancelledBeforeDispatch:cancelled.length,
    activeMembers:running,hostInitialRSSMiB:mib(initialRSS),hostPeakRSSMiB:mib(process.resourceUsage().maxRSS*1024),
    hostFinalRSSMiB:mib(process.memoryUsage.rss()),elapsedMs:Math.round(performance.now()-started)}))
})

for(const plans of [1,2,3])test('shared DSH slot pressure with '+plans+' simultaneous plan(s)',options,async t=>{
  const {ctx,runner,parents,audit,workflows}=await fixture(t)
  const parent=parents[0],slots=ctx.subagents.capacityOf(parent).limit
  const count=slots+4,calls=[]
  let peakSlots=0
  const outcomes=await Promise.allSettled(list(count,i=>{
    const controller=new AbortController()
    // Same-tick plans all see zero running children before PTC starts.
    // One plan can reuse eight slots. Two plans share 6+2 slots. With three
    // plans of four members the last one has no free slot at admission.
    const task={id:'overflow-'+i,parentSession:parent.id,planId:'wide-'+(i%plans)}
    return runner.submit(task,controller,async()=>{
      calls.push(i)
      peakSlots=Math.max(peakSlots,ctx.subagents.capacityOf(parent).running)
      await delay(250,undefined,{signal:controller.signal})
    })
  }))
  while(runner.stats().active)await delay(5,undefined,{signal:t.signal})
  const errors=outcomes.filter(o=>o.status==='rejected').map(o=>o.reason.name)
  t.diagnostic(JSON.stringify({plans,slots,peakSlots,count,errors,stats:runner.stats(),
    workflowResults:workflows.map(w=>w.errorCode??w.stopReason)}))
  assert.equal(ctx.subagents.capacityOf(parent).running,0)
  assert.deepEqual(calls.sort((a,b)=>a-b),list(count,i=>i))
  assert.deepEqual(errors,[])
  assert.ok(peakSlots>0&&peakSlots<=slots)
  assert.equal(runner.stats().completed,count)
  assert.equal(runner.stats().fallback,0)
  assert.equal(workflows.length,plans)
  assert.ok(workflows.every(w=>w.stopReason==='completed'))
  for(let i=0;i<count;i++)
    assert.deepEqual(audit.get('overflow-'+i).map(([action])=>action),['原生工作流启动','原生工作流回执'])
  const probe={id:'after-pressure',parentSession:parent.id,planId:'recovery'}
  await runner.submit(probe,new AbortController(),async()=>{})
  while(runner.stats().active)await delay(5,undefined,{signal:t.signal})
  assert.equal(runner.stats().completed,count+1)
  assert.equal(runner.stats().fallback,0)
})

test('an already busy root reuses two free slots and skips a cancelled queued member',options,async t=>{
  const {ctx,runner,parents,provider}=await fixture(t)
  const parent=parents[0],pool=()=>ctx.subagents.capacityOf(parent)
  const occupied=pool().limit-2,gate=Promise.withResolvers(),holders=[]
  try{
    // Start real DSH activations independently of the plan runner so these
    // slots are visible only via capacityOf(), not its local reservations.
    for(let i=0;i<occupied;i++){
      const ticket=provider.issue(parent,()=>gate.promise)
      holders.push(await ctx.subagents.startActivation({
        parent,provider:providerName,label:'held-'+i,delivery:'caller',
        prompt:[{type:'text',text:ticket.prompt}],signal:t.signal
      }))
    }
    assert.equal(pool().running,occupied)
    const controllers=list(12,()=>new AbortController()),calls=[]
    const outcomes=await Promise.allSettled(controllers.map((controller,i)=>{
      const task={id:'busy-'+i,parentSession:parent.id,planId:'busy'}
      return runner.submit(task,controller,async()=>{
        calls.push(i)
        if(i===0)controllers.at(-1).abort()
        await delay(10,undefined,{signal:controller.signal})
      })
    }))
    while(runner.stats().active)await delay(5,undefined,{signal:t.signal})
    assert.equal(outcomes.at(-1).status,'rejected')
    assert.ok(outcomes.slice(0,-1).every(o=>o.status==='fulfilled'))
    assert.deepEqual(calls.sort((a,b)=>a-b),list(11,i=>i))
    assert.equal(runner.stats().completed,11)
    assert.equal(runner.stats().fallback,0)
    assert.equal(pool().running,occupied)
  }finally{
    gate.resolve(true)
    await Promise.all(holders.map(async run=>{
      try{assert.equal((await run.result).stopReason,'completed')}finally{await run.dispose()}
    }))
  }
  assert.equal(pool().running,0)
})

test('an unrelated activation can fill the root between VM admission and the first workflow child',options,async t=>{
  const {ctx,runner,parents,provider,workflows,engine}=await fixture(t)
  const parent=parents[0],pool=()=>ctx.subagents.capacityOf(parent)
  const holders=[],gate=Promise.withResolvers(),calls=[]
  const start=runner.start
  // DSH can admit other callers after capacityOf but before PTC has
  // reached agent(). Force this window with real DSH activation slots.
  runner.start=(...args)=>{
    for(let i=0,count=pool().limit;i<count;i++){
      const ticket=provider.issue(parent,()=>gate.promise)
      holders.push(ctx.subagents.startActivation({
        parent,provider:providerName,label:'late-'+i,delivery:'caller',
        prompt:[{type:'text',text:ticket.prompt}],signal:t.signal
      }))
    }
    return start(...args)
  }
  runner.timeout=800
  const results=Promise.allSettled([0,1].map(i=>runner.submit({
    id:'late-'+i,parentSession:parent.id,planId:'late',
  },new AbortController(),async()=>{calls.push(i)})))
  try{
    await nextTurn()
    await Promise.all(holders)
    assert.equal(pool().running,pool().limit)
    await delay(1100,undefined,{signal:t.signal})
    assert.deepEqual(calls,[])
    assert.equal(runner.stats().fallback,0)
    assert.ok(engine.get())
  }finally{
    gate.resolve(true)
    await Promise.all(holders.map(async pending=>{
      const run=await pending
      try{await run.result}finally{await run.dispose()}
    }))
  }
  for(const r of await results)assert.equal(r.status,'fulfilled')
  while(runner.stats().active)await delay(10,undefined,{signal:t.signal})
  assert.deepEqual(calls.sort(),[0,1])
  assert.equal(runner.stats().completed,2)
  assert.equal(runner.stats().fallback,0)
  assert.deepEqual(workflows.map(w=>w.stopReason),['completed'])
})

test('capacity queue is FIFO for eligible waves and cancels stale or stopped members independently',options,async t=>{
  const {ctx,runner,parents,workflows}=await fixture(t)
  runner.limit=1
  const reached=Promise.withResolvers(),gate=Promise.withResolvers(),order=[]
  const jobs=[]
  function enqueue(i,planId){
    const controller=new AbortController()
    const result=runner.submit({id:planId+'-'+i,parentSession:parents[i].id,planId},controller,async()=>{
      order.push(planId)
      if(i===0){reached.resolve();await gate.promise}
    })
    jobs.push({controller,result})
  }
  enqueue(0,'first')
  await reached.promise
  enqueue(1,'pair')
  enqueue(1,'pair')
  enqueue(2,'cancel')
  enqueue(3,'replaced')
  enqueue(4,'next')
  const results=Promise.allSettled(jobs.map(j=>j.result))
  try{
    await nextTurn()
    assert.equal(runner.waiting.size,4)
    assert.equal(runner.stats().batches,1)
    jobs[1].controller.abort()
    jobs[3].controller.abort()
    ctx.agents.set(parents[3].id,{...parents[3]})
    assert.equal(runner.waiting.size,3)
    assert.deepEqual(order,['first'])
  }finally{gate.resolve()}
  assert.deepEqual((await results).map(o=>o.status),['fulfilled','rejected','fulfilled','rejected','rejected','fulfilled'])
  while(runner.stats().active)await delay(10,undefined,{signal:t.signal})
  for(const {controller} of jobs)assert.equal(getEventListeners(controller.signal,'abort').length,0)
  assert.deepEqual(order,['first','pair','next'])
  assert.deepEqual(workflows.map(w=>w.agentsStarted),[1,1,1])
  assert.equal(runner.stats().completed,3)
  assert.equal(runner.stats().fallback,0)
  assert.equal(runner.waiting.size,0)
})

// Unlike the audit comparison above, this loop drops all observed events
// between samples so retained test fixtures don't dominate the live heap.
if(process.env.NATIVE_SOAK_ROUNDS)test('long-running workflow host releases each wave',options,async t=>{
  const waves=Number(process.env.NATIVE_SOAK_ROUNDS)
  assert.ok(Number.isInteger(waves)&&waves>=16&&waves<=256)
  assert.ok(global.gc,'run with --expose-gc')
  const {ctx,runner,parents,audit,children,ends,progress,workflows}=await fixture(t)
  const samples=[]
  let visits=0
  for(let wave=1;wave<=waves;wave++){
    const active=list(limit,index=>parents[((wave-1)*limit+index)%parents.length])
    await Promise.all(active.flatMap(parent=>list(members,i=>runner.submit({
      id:parent.id+'/'+wave+'/'+i,planId:'soak-'+wave,parentSession:parent.id,
    },new AbortController(),async()=>{visits++}))))
    while(runner.stats().active)await delay(5,undefined,{signal:t.signal})
    assert.equal(runner.pending.size,0)
    assert.equal(audit.size,limit*members)
    for(const history of [children,ends,progress]){
      assert.equal(history.length,limit*members)
      history.length=0
    }
    assert.equal(workflows.length,limit)
    for(const parent of parents)assert.equal(ctx.subagents.capacityOf(parent).running,0)
    workflows.length=0
    audit.clear()
    if(wave%16===0||wave===waves){
      await nextTurn()
      global.gc()
      await nextTurn()
      global.gc()
      const {rss,heapUsed,external}=process.memoryUsage()
      samples.push({wave,heap:mib(heapUsed),rss:mib(rss),external:mib(external)})
    }
  }
  const count=waves*limit*members
  assert.equal(visits,count)
  assert.deepEqual(runner.stats(),{batches:waves*limit,admitted:count,started:count,completed:count,failed:0,fallback:0,active:0})
  t.diagnostic(JSON.stringify({visits,hostMiB:samples}))
})
