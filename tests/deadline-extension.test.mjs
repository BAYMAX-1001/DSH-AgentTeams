import test from 'node:test'
import assert from 'node:assert/strict'
import {currentDeadline,extendDeadline,workerDeadline} from '../plugin/deadline.js'
import {dispatch} from '../plugin/index.js'
import {Notice} from '../plugin/store.js'
import {fixture,item} from './dispatch-fixture.mjs'

const start=1700000000000
function attempt(t,limits={}){
  t.mock.timers.enable({apis:['Date','setTimeout'],now:start})
  const events=[],controller=new AbortController()
  const clock=workerDeadline({run:'job',request:'rpc',slot:'worker',attempt:1,started:start,attemptStarted:start,
    limits:{timeout:20,idleTimeout:0,totalTimeout:0,...limits},signal:controller.signal,observe:e=>events.push(e)})
  t.after(()=>clock.stop())
  return {clock,controller,events,tick:ms=>t.mock.timers.tick(ms),current:()=>currentDeadline('job','rpc'),
    extend:(revision,minutes)=>extendDeadline('job','rpc',revision,minutes)}
}

for(const [reason,limits,minutes] of [
  ['step',{},15],
  ['idle',{timeout:40,idleTimeout:20,totalTimeout:60},30],
  ['total',{timeout:40,idleTimeout:30,totalTimeout:20},60]
])test('manual extension adds time to the effective '+reason+' deadline and disarms the old cutoff',t=>{
  const {clock,events,tick,current,extend}=attempt(t,limits)
  tick(15000)
  tick(3000)
  assert.deepEqual(events.map(e=>e.kind),['start','warning75','warning90'])
  const original=current()
  assert.equal(original.reason,reason)
  assert.equal(original.revision,0)
  const extra=minutes*60000,deadlineAt=original.deadline+extra,grantedAt=Date.now()
  assert.deepEqual(extend(0,minutes),{deadlineAt,minutes,revision:1})
  assert.equal(current().deadline,deadlineAt)
  assert.equal(current().lastProgress,original.lastProgress,'a user decision is not worker progress')
  assert.equal(extend(0,minutes),null)
  assert.equal(events.filter(e=>e.kind==='manualExtension').length,1)
  tick(2000)
  clock.check()
  assert.equal(clock.signal.aborted,false)
  assert.ok(clock.remaining()>=extra)
  tick(grantedAt+(deadlineAt-grantedAt)*.75-Date.now())
  assert.equal(events.at(-1).kind,'warning75')
  assert.equal(events.at(-1).deadline,deadlineAt)
  tick(deadlineAt-Date.now()-1)
  assert.equal(clock.signal.aborted,false)
  tick(1)
  assert.equal(clock.signal.reason.name,'TimeoutError')
  assert.equal(current(),undefined)
  assert.equal(extend(1,minutes),null)
  assert.equal(events.filter(e=>e.kind==='expired').length,1)
})

test('only a valid extension for the live attempt and latest revision can move a deadline',t=>{
  const {current,clock,controller,extend,events,tick}=attempt(t)
  const original=current().deadline
  for(const minutes of [0,-15,1,15.5,61,'15',NaN,Infinity,undefined])assert.equal(extend(0,minutes),null)
  assert.equal(extendDeadline('different','rpc',0,15),null)
  assert.equal(extendDeadline('job','old',0,15),null)
  assert.equal(extend(1,15),null)
  assert.equal(current().deadline,original)
  tick(15000)
  assert.equal(extend(0,15).deadlineAt,original+900000)
  assert.deepEqual(extend(1,30),{deadlineAt:original+2700000,minutes:30,revision:2})
  controller.abort()
  assert.equal(extend(2,60),null)
  assert.equal(current(),undefined)
  tick(3600000)
  assert.equal(clock.signal.aborted,false)
  assert.equal(events.filter(e=>e.kind==='expired').length,0)
})

test('a delayed timer callback cannot let an owner revive an already expired attempt',t=>{
  const {clock,current,extend,events}=attempt(t)
  t.mock.timers.setTime(current().deadline)
  assert.equal(extend(0,15),null)
  clock.check()
  assert.equal(clock.reason,'step')
  assert.ok(!events.some(e=>e.kind==='manualExtension'))
})

test('a default team worker with recent progress gets at most two extra steps while an idle sibling times out',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:start})
  const f=fixture(t)
  f.user('work','并行检查')
  const [active,idle]=await f.send([item('持续检查'),item('另一项检查','乙')])
  await f.pending(2)
  const {request,signal,branch}=f.calls.find(c=>c.task.run===active.run)
  const clock=()=>currentDeadline(active.run,request)
  const monitor=f.room.group.monitor
  const session={id:branch,header:{origin:'side',parentSession:'main'}}
  monitor.observe(session,{seq:1,type:'user/message',data:{source:{rpcId:request}}})
  const stream=frame=>monitor.stream({agent:{session},frame})
  stream({type:'start',attemptId:1})
  for(let step=1;step<=3;step++){
    assert.equal(clock().deadline,start+step*900000)
    t.mock.timers.tick(810000)
    stream({type:'chunk',attemptId:1,index:step,chunk:{type:'text-delta',text:'检查中'}})
    assert.equal(clock().lastProgress,Date.now())
    t.mock.timers.tick(90000)
    if(step===1){
      assert.equal((await f.wait(idle)).status,'blocked')
      assert.equal(f.db.get('SELECT error FROM work_times WHERE run=?',idle.run).error,'团队单步超时（900 秒）')
    }
    assert.equal(signal.aborted,step===3)
  }
  assert.equal(clock(),undefined)
  assert.equal((await f.wait(active)).status,'blocked')
  assert.equal(f.calls.length,2)
})

test('the owner can extend one warned worker once while its sibling expires on schedule',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:start})
  const f=fixture(t)
  f.db.save({...f.db.profiles().find(p=>p.id===f.team),timeout:20},f.models)
  f.user('work','分别检查前后端')
  const [first,second]=await f.send([item('检查前端'),item('检查后端','乙')])
  await f.pending(2)
  const call=f.calls.find(c=>c.task.run===first.run)
  const monitor=async job=>(await f.room.sessionInfo('main')).projects.find(p=>p.run===job.run).execution.monitor
  const extend=p=>dispatch(f.db,f.flow,f.room.runtime,{action:'groupExtendDeadline',...p},{team:f.room})
  t.mock.timers.tick(15000)
  const warned=await monitor(first),ticket=warned.extension
  assert.equal(warned.level,'warning')
  assert.deepEqual(ticket,{session:'main',bindingId:f.room.workspace.route('main').bindingId,team:f.team,
    run:first.run,request:call.request,revision:0})
  const status=await f.room.group.monitor.status('main',{run:first.run})
  const visible=status.flatMap(m=>m.executions).find(e=>e.run===first.run)
  assert.equal(visible.monitor.level,'warning')
  assert.equal(visible.monitor.extension,undefined,'the model must not receive an owner control')
  const args={...ticket,minutes:15}
  for(const patch of [
    {session:'other',bindingId:f.room.workspace.route('other').bindingId},
    {bindingId:'old'},{team:'another'},{run:second.run},{request:'old'},{revision:1},{minutes:16},{minutes:'15'}
  ])await assert.rejects(extend({...args,...patch}),Notice)
  assert.equal((await monitor(first)).deadlineAt,warned.deadlineAt)
  const results=await Promise.allSettled([extend(args),extend(args)])
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  const renewed=await monitor(first)
  assert.deepEqual(results.find(r=>r.status==='fulfilled').value,{minutes:15,deadlineAt:warned.deadlineAt+900000,revision:1})
  assert.equal(renewed.deadlineAt,warned.deadlineAt+900000)
  assert.equal(renewed.level,'info')
  assert.equal(renewed.extension.revision,1)
  assert.equal(renewed.events.filter(e=>e.label==='用户延长时限').length,1)
  assert.equal((await monitor(second)).deadlineAt,warned.deadlineAt)
  t.mock.timers.tick(5000)
  assert.equal((await f.wait(second)).status,'blocked')
  assert.equal((await monitor(second)).extension,undefined)
  assert.equal(call.signal.aborted,false)
  assert.equal((await f.deliver(first,'完成检查')).status,'done')
  assert.equal((await monitor(first)).extension,undefined)
  await assert.rejects(extend({...renewed.extension,minutes:15}),Notice)
  assert.equal(f.db.snapshot(f.team).timeout,20)
  assert.equal(f.calls.length,2)
})
