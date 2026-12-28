import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'
import {planContinuations144 as options,continueAction144 as resolve} from '../frontend/composer/continue-plan.mjs'
import {taskSnapshot} from '../plugin/task-snapshot.js'

function room(t,opts){
  const f=fixture(t,opts)
  const scope={session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true}
  const view=()=>f.room.sessionInfo('main')
  const run=({api,body})=>{
    const {workflow,control}=f.room.group
    const owner={groupWorkflow:workflow,groupControl:control,groupWork:control.work}[api]
    return owner.act({...scope,...body})
  }
  const flow=(op,p)=>run({api:'groupWorkflow',body:{op,...p}})
  const start=async (goal,stepwise=false)=>{
    const draft=await flow('draft',{goal,tasks:[{id:'A',member:f.a,task:'核对记录'},{id:'B',member:f.b,task:'整理结果',after:['A']}]})
    await flow('confirm',{...draft,stepwise})
    return draft.id
  }
  const choice=async id=>options(await view()).find(x=>x.w.id===id)
  const plan=async id=>(await view()).workflows.find(w=>w.id===id)
  const hold=async(id,op='hold')=>{
    const w=await plan(id),work=(await view()).workControls.find(x=>x.anchor===w.anchor)
    return run({api:'groupWork',body:{anchor:w.anchor,version:work.version,op}})
  }
  return {f,view,start,choice,plan,run,flow,hold,scope}
}
const stamp=({id,version,focus:f})=>({id,version,phase:f.phase,revision:f.revision,stamp:f.stamp})
const repeat=(n,fn)=>Promise.allSettled(Array.from({length:n},fn))
const wins=results=>results.filter(x=>x.status==='fulfilled').length

test('main chat resumes only the selected plan after a lost catalog, including concurrent callers and stale phase tickets',async t=>{
  const {f,start,plan,flow,choice,run}=room(t)
  const id=await start('一',true)
  await f.pending(1)
  const a=(await plan(id)).tasks[0]
  await f.deliver(a,'第一个结果')
  const done=await plan(id)
  assert.equal((await choice(id)).kind,'review')
  const runtime=f.room.runtime,catalog=runtime.catalog
  const offline=async()=>{throw Error('offline')}
  runtime.catalog=offline
  await flow('acceptStep',{...stamp(done),afterAccept:'advance',target:'B'})
  const target=await choice(id)
  assert.equal(target.kind,'pending')
  assert.match(target.reason,/模型列表/)
  const action=resolve(target,[])
  await run(action)
  assert.equal(f.calls.length,1)
  runtime.catalog=catalog
  // Confirm a second plan while suppressing only its automatic wake.
  const wf=f.room.group.workflow,wake=wf.wake
  wf.wake=async()=>{}
  const other=await start('二')
  wf.wake=wake
  assert.equal((await choice(other)).kind,'pending')
  await assert.rejects(run({...action,body:{...action.body,revision:0}}))
  await assert.rejects(run({...action,body:{...action.body,bindingId:'obsolete'}}))
  const result=await repeat(128,()=>run(action))
  assert.ok(wins(result)>0)
  await f.pending(2)
  assert.deepEqual(wf.runs(id).map(x=>x.node),['A','B'])
  assert.equal(wf.runs(other).length,0)
  assert.equal((await plan(id)).tasks[0].run,a.run)
  assert.equal(await choice(id),undefined)
  assert.equal(wf.pendingContinue.size,0)
  await assert.rejects(run(action))
  assert.equal(f.calls.length,2)
})

test('a hold while the catalog is in flight invalidates the pending pass, and only one of 64 releases wins',async t=>{
  const {f,start,choice,run,hold,plan}=room(t)
  const wf=f.room.group.workflow,wake=wf.wake
  wf.wake=async()=>{}
  const id=await start('暂停检查')
  wf.wake=wake
  const pending=resolve(await choice(id),[])
  const arrived=Promise.withResolvers(),blocked=Promise.withResolvers()
  const runtime=f.room.runtime,catalog=runtime.catalog
  runtime.catalog=async()=>{arrived.resolve();return blocked.promise}
  const attempt=run(pending)
  await arrived.promise
  runtime.catalog=catalog
  await hold(id)
  blocked.resolve(f.models)
  await assert.rejects(attempt)
  await assert.rejects(run(pending))
  assert.equal(f.calls.length,0)
  const resume=await choice(id)
  assert.equal(resume.kind,'release')
  const release=resolve(resume,[])
  await assert.rejects(run({...release,body:{...release.body,resumePlanId:'wrong'}}))
  assert.ok((await plan(id)).held)
  assert.equal(wins(await repeat(64,()=>run(release))),1)
  await f.pending(1)
  assert.equal((await plan(id)).tasks[0].status,'running')
  assert.equal(wf.runs(id).length,1)
})

test('a single accepted successor advances once, no implicit acceptance or archive',async t=>{
  const {f,start,choice,run,plan,flow}=room(t)
  const id=await start('按步检查',true)
  await f.pending(1)
  const a=(await plan(id)).tasks[0]
  await f.deliver(a,'原文')
  const review=await choice(id)
  assert.equal(resolve(review,[]).api,undefined)
  await flow('acceptStep',stamp(review.w))
  const advance=await choice(id)
  assert.equal(advance.kind,'advance')
  const action=resolve(advance,[])
  assert.equal(wins(await repeat(64,()=>run(action))),1)
  await f.pending(2)
  const b=(await plan(id)).tasks[1]
  await f.deliver(b,'已整理')
  const end=await plan(id)
  assert.equal(end.focus.accepted,false)
  assert.equal(resolve(await choice(id),[]).api,undefined)
  await flow('acceptStep',stamp(end))
  const archive=await choice(id)
  assert.equal(archive.todo.kind,'archive')
  assert.equal(resolve(archive,[]).api,undefined)
  await flow('finishStep',stamp(archive.w))
  assert.equal(await choice(id),undefined)
  assert.deepEqual((await plan(id)).tasks.map(x=>x.versions.length),[1,1])
  await assert.rejects(run(action))
  assert.equal(f.calls.length,2)
})

test('single branch pause preserves the original run and requires no second model request',async t=>{
  const {f,start,choice,run,plan}=room(t)
  const id=await start('单个分工')
  await f.pending(1)
  const a=(await plan(id)).tasks[0]
  await f.act(a,'pause')
  const paused=await choice(id)
  assert.equal(paused.kind,'branch')
  const resume=resolve(paused,[])
  assert.equal(wins(await repeat(32,()=>run(resume))),1)
  assert.equal((await plan(id)).tasks[0].run,a.run)
  assert.equal(await choice(id),undefined)
  assert.equal(f.calls.length,1)
})

test('opening an approval never grants the delegation or starts the worker',async t=>{
  const {f,start,choice,plan}=room(t,{approval:true})
  const id=await start('需批准分工')
  await f.wait((await plan(id)).tasks[0])
  const item=await choice(id)
  assert.equal(item.kind,'approval')
  assert.deepEqual(resolve(item,[{id:'other',project:{run:'different'},approval:true},{id:'right',approval:true,project:item.p}]),{id:'right'})
  assert.equal(f.calls.length,0)
  assert.equal((await plan(id)).tasks[0].status,'approval')
})

function synthetic(overrides={},receipt={},state='interrupted'){
  const p={run:'run',node:'A',thread:'thread',anchor:'anchor',workflow:'plan',status:state,receipt:{version:'r1',actions:['retry'],...receipt}}
  const w={id:'plan',version:2,anchor:'anchor',state:'active',tasks:[{id:'A',thread:p.thread,run:p.run,status:state},{id:'B',status:'queued'}],draft:[],...overrides}
  w.snapshot=taskSnapshot(w,{projects:new Map([[p.run,p]])})
  return {canPost:true,projects:[p],workflows:[w]}
}
test('uncertain writes, missing acknowledgements, stale versions and overlapping interruptions fail closed',()=>{
  for(const receipt of [
    {operationOutcome:{state:'unknown',scopedLocal:true},actions:['reassign']},{recovery:{unknown:1}},
    {mayRecheckWrites:true},{state:'unconfirmed'}]){
    const d=synthetic({},receipt)
    d.workControls=[{anchor:'anchor',mode:'hold',version:'hold',scope:'all'}]
    assert.deepEqual(resolve(options(d)[0],[]),{run:'run',check:true})
    const token=options(d)[0].token
    d.projects[0].receipt.version='r2'
    assert.notEqual(options(d)[0].token,token)
  }
  const d=synthetic()
  d.projects[0].execution={monitor:{checkpoint:{writes:{unconfirmed:1}}}}
  assert.equal(options(d)[0].kind,'check')
  d.projects[0].execution.monitor.checkpoint.writes={verified:true}
  assert.equal(options(d)[0].kind,'failed')
  assert.equal(resolve(options(d)[0],[]).api,undefined)
  d.projects[0].receipt.nextRun='new'
  assert.equal(resolve(options(d)[0],[]).run,undefined)
  for(const h of [{mode:'halt'},{scope:'writes'},{inFlight:1},{confirmation:true}]){
    d.workControls=[{anchor:'anchor',mode:'hold',scope:'all',version:'hold',...h}]
    assert.equal(resolve(options(d)[0],[]).api,undefined)
  }
})
test('never picks an arbitrary next phase, auto-accepts quality, or touches archived and read-only rooms',()=>{
  const focus={ready:true,accepted:true,following:true,phase:'A',stamp:'stamp',next:[{id:'B'},{id:'C'}]}
  for(const f of [focus,{...focus,following:false},{...focus,accepted:false}]){
    const target=options(synthetic({focus:f},{},'done'))[0]
    assert.equal(target.kind,'review')
    assert.equal(resolve(target,[]).api,undefined)
  }
  const d=synthetic({},{},'done')
  d.workflows[0].tasks[0].quality={status:'failed',version:2}
  d.workflows[0].snapshot=taskSnapshot(d.workflows[0])
  assert.equal(options(d)[0].kind,'review')
  assert.equal(options({...d,canPost:false}).length,0)
  assert.equal(options({...d,inboxArchive:{anchor:{archived:true}}}).length,0)
  for(const w of [{archived:true},{state:'discarded'},{focus:{notice:'已归档'}},{tasks:[]}])
    assert.equal(options({...d,workflows:[{...d.workflows[0],...w}]}).length,0)
})
test('large room scanning scales with current rows, no lookup per attempt in the global history',t=>{
  const d={canPost:true,projects:[],workflows:[]}
  for(let i=0;i<2000;i++){
    const w={id:'w'+i,version:1,anchor:'a'+i,state:'active',tasks:[],draft:[],snapshot:{todos:[],state:'running',reason:'等待调度'}}
    for(let j=0;j<10;j++){
      const run=i+'.'+j
      d.projects.push({workflow:w.id,node:j,thread:run,anchor:w.anchor,run,receipt:{state:'done'}})
      w.tasks.push({id:j,run,thread:run,status:'done'})
    }
    w.tasks.push({id:10,status:'queued'})
    d.workflows.push(w)
  }
  const start=performance.now()
  for(let i=0;i<20;i++)assert.equal(options(d).length,2000)
  const mean=(performance.now()-start)/20
  t.diagnostic('2,000 plans / 22,000 steps, 20 runs, mean '+mean.toFixed(2)+' ms')
  assert.ok(mean<500)
})
