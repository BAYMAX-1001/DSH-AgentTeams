import test from 'node:test'
import assert from 'node:assert/strict'
import {workerDeadline,currentDeadline,markDeadlineProgress,deadlineLimits,deadlineText} from '../plugin/deadline.js'
import {settings} from '../plugin/policy.js'

const limits=(a={},b={})=>deadlineLimits(settings(a),settings(b))
const start=1700000000000
function timed(t,config,extra={}){
  t.mock.timers.enable({apis:['Date','setTimeout'],now:start})
  const run='task',request='req',controller=new AbortController(),events=[]
  const clock=workerDeadline({run,request,slot:'slot',attempt:1,started:start,attemptStarted:start,
    limits:limits(config),signal:controller.signal,observe:event=>events.push(event),...extra})
  t.after(()=>clock.stop())
  return {clock,controller,events,kinds:()=>events.map(e=>e.kind),tick:ms=>t.mock.timers.tick(ms),
    current:()=>currentDeadline(run,request),progress:ts=>markDeadlineProgress(run,request,ts)}
}

test('deadline settings retain old defaults and choose the smaller positive member or team limit',()=>{
  assert.deepEqual(limits(),{timeout:900,idleTimeout:0,totalTimeout:0})
  assert.deepEqual(limits({timeout:300,idleTimeout:0,totalTimeout:1900},{idleTimeout:300,totalTimeout:800}),
    {timeout:300,idleTimeout:300,totalTimeout:800})
  assert.deepEqual(limits({timeout:500,idleTimeout:90,totalTimeout:1800},{timeout:40,idleTimeout:100,totalTimeout:0}),
    {timeout:40,idleTimeout:90,totalTimeout:1800})
  assert.deepEqual(limits({idleTimeout:3,totalTimeout:99000}),{timeout:900,idleTimeout:15,totalTimeout:86400})
  assert.deepEqual(limits({idleTimeout:'',totalTimeout:undefined}),limits())
  assert.equal(deadlineText(limits(),'step'),'团队单步超时（900 秒）')
})

test('a default 900 second deadline emits both warnings and stays fixed despite fresh progress',t=>{
  let notices=0
  const f=timed(t,{}, {slow:()=>notices++})
  f.tick(674999)
  assert.deepEqual(f.kinds(),['start'])
  f.tick(1)
  f.tick(135000)
  assert.deepEqual(f.kinds(),['start','warning75','warning90'])
  assert.equal(notices,1)
  assert.equal(f.progress(),true)
  assert.deepEqual(f.current(),{revision:0,reason:'step',deadline:start+900000,lastProgress:start+810000})
  f.tick(90000)
  assert.equal(f.clock.reason,'step')
  assert.equal(f.clock.signal.reason.name,'TimeoutError')
  assert.equal(f.events.at(-1).kind,'expired')
  assert.equal(f.current(),undefined)
  assert.equal(f.progress(),false)
})

test('progress renews an idle warning and never revives a stale request or permits future timestamps',t=>{
  const f=timed(t,{idleTimeout:20})
  f.tick(15000)
  assert.equal(f.events.at(-1).kind,'warning75')
  assert.equal(markDeadlineProgress('wrong-run','req'),false)
  assert.equal(markDeadlineProgress('task','wrong-request'),false)
  assert.equal(f.progress(start-1),false)
  assert.equal(f.progress(Date.now()+1),false)
  assert.equal(f.progress(),true)
  assert.equal(f.progress(),false)
  assert.equal(f.current().deadline,start+35000)
  assert.equal(f.events.at(-1).kind,'renewed')
  f.tick(15000)
  f.tick(3000)
  f.tick(2000)
  assert.equal(f.clock.reason,'idle')
  assert.deepEqual(f.kinds(),['start','warning75','renewed','warning75','warning90','expired'])
})

test('an idle renewal can uncover a step warning that is already due',t=>{
  const f=timed(t,{timeout:60,idleTimeout:15})
  for(let i=0;i<5;i++){
    f.tick(9000)
    f.progress()
  }
  assert.equal(f.current().reason,'step')
  assert.equal(f.events.at(-1).kind,'warning75')
  assert.equal(f.events.at(-1).reason,'step')
  f.tick(9000)
  assert.equal(f.events.at(-1).kind,'warning90')
  f.tick(6000)
  assert.equal(f.clock.reason,'step')
})

test('ongoing work extends only after recent progress and is capped by the whole assignment',t=>{
  const f=timed(t,{timeout:20,totalTimeout:55})
  f.tick(16000)
  f.progress()
  f.tick(4000)
  assert.equal(f.current().deadline,start+40000)
  f.tick(17000)
  f.progress()
  f.tick(3000)
  assert.deepEqual(f.current(),{revision:0,deadline:start+55000,reason:'total',lastProgress:start+37000})
  f.tick(14000)
  assert.equal(f.progress(),true)
  f.tick(1000)
  assert.equal(f.clock.reason,'total')
  assert.equal(f.events.filter(e=>e.kind==='extended').length,2)
  assert.equal(f.clock.remaining(),0)
  assert.equal(f.events.filter(e=>e.kind==='expired').length,1)
})

test('old progress cannot extend a step just because there is a higher total limit',t=>{
  const f=timed(t,{timeout:20,totalTimeout:90})
  f.tick(1000)
  f.progress()
  f.tick(19000)
  assert.equal(f.clock.reason,'step')
  assert.equal(f.clock.remaining(),70000)
})

test('backoff remains subject to the total time limit even after the attempt was stopped',t=>{
  const f=timed(t,{totalTimeout:20})
  f.tick(19990)
  f.clock.stop()
  assert.equal(f.current(),undefined)
  f.tick(10)
  assert.equal(f.clock.remaining(),0)
  assert.equal(f.clock.reason,'total')
  assert.equal(f.events.at(-1).deadline,start+20000)
})

test('cancelling before a deadline releases the registration and suppresses later timeout events',t=>{
  const f=timed(t,{timeout:15,idleTimeout:15,totalTimeout:15})
  f.controller.abort()
  f.tick(60000)
  assert.deepEqual(f.kinds(),['start'])
  assert.equal(f.current(),undefined)
  assert.equal(f.clock.signal.aborted,false)
})

test('monitoring failures cannot suppress a hard timeout or interrupt user work',t=>{
  const f=timed(t,{totalTimeout:15},{observe(){throw Error('database unavailable')},slow(){throw Error('offline')}})
  f.tick(13500)
  assert.equal(f.clock.signal.aborted,false)
  f.tick(1500)
  assert.equal(f.clock.reason,'total')
  assert.equal(f.current(),undefined)
})
