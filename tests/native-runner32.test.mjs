import assert from 'node:assert/strict'
import test from 'node:test'
import {setImmediate as tick,setTimeout as sleep} from 'node:timers/promises'
import {NativePlanRunner} from '../plugin/native-workflow.js'
import {installNativeProvider,providerName} from '../plugin/native-workflow-provider.js'

function setup(t,mode,opts={}){
  let adapter,count=0,disposed=0
  const agents=new Map(['s1','s2'].map(id=>[id,{id,session:{id}}]))
  const ctx={agents,subagents:{registerProvider(p){adapter=p;return ()=>{adapter=null}}}}
  const provider=installNativeProvider(ctx)
  const events=[],calls=[],waves=[]
  const check=async(parent,prompt,signal)=>{
    const child=await adapter.start({parent,prompt:[{type:'text',text:prompt}],signal})
    try{return (await child.result).stopReason==='completed'}finally{await child.dispose()}
  }
  function start(engine,parent,name,prompts,signal){
    assert.equal(name,providerName)
    const id=String(++count)
    const launch=i=>check(parent,prompts[i],signal)
    const wave={id,parent,launch,prompts,signal}
    waves.push(wave)
    return {id,result:mode(wave),async dispose(){disposed++}}
  }
  const runner=new NativePlanRunner(ctx,{sql:(_stmt,_time,thread,_actor,action,detail)=>events.push({thread,action,detail})},
    {engine:{get:()=>({}),close(){}},provider:()=>provider,start,...opts})
  function job(id,sid='s1',planId='p',execute=()=>{}){
    const controller=new AbortController()
    const promise=runner.submit({id,run:id,parentSession:sid,planId},controller,()=>{
      calls.push(id)
      return execute(controller.signal)
    })
    return {controller,promise}
  }
  t.after(async()=>{await runner.close();await provider.close()})
  return {agents,runner,job,events,calls,waves,disposed:()=>disposed}
}
async function parallel({launch,prompts}){
  return {stopReason:'completed',value:await Promise.all(prompts.map((_,i)=>launch(i)))}
}

test('claim coalescing separates rooms and plans and never reuses one ticket',async t=>{
  const f=setup(t,parallel)
  await Promise.all([f.job('a'),f.job('b'),f.job('c','s2'),f.job('d','s1','q')].map(j=>j.promise))
  await tick()
  assert.deepEqual(f.waves.map(w=>[w.parent.id,w.prompts.length]),[['s1',2],['s2',1],['s1',1]])
  assert.deepEqual(f.calls.sort(),['a','b','c','d'])
  assert.equal(f.disposed(),3)
  await assert.rejects(f.waves[0].launch(0))
  assert.equal(f.runner.stats().completed,4)
})
test('a failed branch never becomes a success even if the script completes',async t=>{
  const f=setup(t,parallel)
  const a=f.job('a','s1','p',()=>{throw new Error('failed member')})
  const b=f.job('b')
  await Promise.all([assert.rejects(a.promise,/failed member/),b.promise])
  await tick()
  assert.equal(f.runner.stats().failed,1)
  assert.equal(f.runner.stats().completed,1)
  assert.equal(f.runner.stats().fallback,0)
})
test('missing activation is not a receipt, including when the script claims all good',async t=>{
  const f=setup(t,async()=>({stopReason:'completed',value:[true]}))
  await assert.rejects(f.job('a').promise,/未返回/)
  assert.equal(f.calls.length,0)
  assert.equal(f.runner.stats().completed,0)
})
test('native crash between children never replays an already fulfilled write',async t=>{
  const f=setup(t,async w=>{await w.launch(0);throw Error('PTC stopped')})
  await Promise.all([f.job('a').promise,f.job('b').promise])
  assert.deepEqual(f.calls,['a','b'])
  assert.equal(f.runner.stats().fallback,1)
  await assert.rejects(f.waves[0].launch(1))
})
test('a cancelled ticket does not abort other members of its batch',async t=>{
  const gate=Promise.withResolvers()
  const f=setup(t,async w=>{await gate.promise;return parallel(w)})
  const a=f.job('a'),b=f.job('b')
  await tick()
  a.controller.abort()
  gate.resolve()
  await Promise.all([assert.rejects(a.promise),b.promise])
  assert.deepEqual(f.calls,['b'])
  assert.equal(f.waves[0].signal.aborted,false)
})
test('an old parent replaced during startup cannot start the claim',async t=>{
  const gate=Promise.withResolvers()
  const f=setup(t,async w=>{await gate.promise;return parallel(w)})
  const a=f.job('a')
  await tick()
  f.agents.set('s1',{id:'s1',session:{id:'s1'}})
  gate.resolve()
  await assert.rejects(a.promise,/已变化/)
  assert.deepEqual(f.calls,[])
})
test('a stale activation after the startup deadline cannot duplicate a fallback',async t=>{
  const f=setup(t,async w=>{await sleep(35);await assert.rejects(w.launch(0));return {stopReason:'error'}},{timeout:5})
  await f.job('a').promise
  await f.runner.close()
  assert.equal(f.runner.stats().fallback,1)
  assert.equal(f.disposed(),1)
  assert.deepEqual(f.calls,['a'])
})
test('a slow started member is never timed out by the startup watchdog',async t=>{
  const f=setup(t,parallel,{timeout:25})
  await f.job('a','s1','p',async signal=>{await sleep(45);signal.throwIfAborted()}).promise
  await tick()
  assert.equal(f.runner.stats().fallback,0)
  assert.equal(f.runner.stats().completed,1)
})
test('shutdown rejects unconsumed tickets without triggering compatibility execution',async t=>{
  const f=setup(t,w=>new Promise(resolve=>w.signal.addEventListener('abort',()=>resolve({stopReason:'cancelled'}))))
  const a=f.job('a')
  await tick()
  await Promise.all([assert.rejects(a.promise),f.runner.close()])
  assert.equal(f.runner.stats().fallback,0)
  assert.equal(f.runner.stats().active,0)
  assert.deepEqual(f.calls,[])
})
