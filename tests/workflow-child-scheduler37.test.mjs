// DSH_BIN=/path/to/@deepseek-ai/dsh/lib/bin.js node --test tests/workflow-child-scheduler37.test.mjs
// Each case starts a native workflow. Only model replies and routing are local fixtures.
import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {submitChildBatch} from '../plugin/child-workflow.js'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {lifecycle,checkpoint,until,childRows,entry,start} from './workflow-recover36-host.mjs'

const task=(n,id='order'+n)=>({id,member:'丁',task:'核对订单批次 '+n})
function batch(f,p,requests,signal){
  const {task,request,signal:parent}=p
  return submitChildBatch(f.room.group,f.agent(task),{task,request,signal:parent},requests,signal)
}
function scenario(title,exercise){
  test('37 workflow · '+title,{...hostOptions,timeout:60000},async t=>{
    const f=await mergeHost(t),env=await lifecycle(f),hosts=[]
    const compact=async p=>{
      const h=await checkpoint(t,f,p)
      h.actor.session.header.parentSession=p.task.parentSession
      hosts.push(h)
      await h.compact(3)
    }
    try{
      await exercise(f,env,compact)
      await until(()=>!f.flow.active.size&&!env.runner.stats().active)
      assert.ok(env.children.length>0)
      assert.equal(env.runner.stats().fallback,0)
      assert.equal(f.db.get('PRAGMA integrity_check').integrity_check,'ok')
    }finally{
      for(const h of hosts)await h.close()
      await env.close()
    }
  })
}

scenario('count new launches once across aliases, concurrent callers and replay',async(f,env,compact)=>{
  const p=await start(f,env)
  const first=batch(f,p,[task(1),task(1,'same')])
  await until(()=>f.calls.length===2)
  const joined=batch(f,p,[task(1,'again')])
  await tick()
  assert.equal(f.calls.length,2)
  await f.deliver(entry(f.calls[1]),'核对完成一。')
  assert.deepEqual(await first,{agentsStarted:1,receipts:[task(1),task(1,'same')].map(r=>({...r,result:'核对完成一。'}))})
  assert.deepEqual(await joined,{agentsStarted:0,receipts:[{...task(1,'again'),result:'核对完成一。'}]})
  await compact(p)
  const mixed=batch(f,p,[task(2),task(1,'old'),task(2,'alias')])
  await until(()=>f.calls.length===3)
  await f.deliver(entry(f.calls[2]),'核对完成二。')
  const result=await mixed
  assert.equal(result.agentsStarted,1)
  assert.deepEqual(result.receipts.map(r=>r.result),['核对完成二。','核对完成一。','核对完成二。'])
  assert.equal((await batch(f,p,[task(2),task(1)])).agentsStarted,0)
  assert.equal(childRows(f,p).length,2)
  assert.equal(f.calls.length,3)
  await f.deliver(entry(p),'两批均已核对。')
})

scenario('completed receipts do not wait behind a full caller or scheduler',async(f,env,compact)=>{
  await f.end('已核对订单。')
  const w=f.room.group.workflow
  const parents=[]
  for(const session of ['main','other']){
    const act=p=>w.act({session,team:f.team,bindingId:f.room.workspace.route(session).bindingId,confirmed:true,...p})
    const tasks=[f.a,f.b].map((member,i)=>({id:'order'+i,member,task:'请用工作流核对订单与库存第 '+i+' 列。'}))
    const draft=await act({op:'draft',goal:'核对不同序列',tasks})
    await act({...draft,op:'confirm',stepwise:false})
    const calls=()=>f.calls.filter(c=>c.task.planId===draft.id)
    await until(()=>calls().length===2)
    parents.push(...calls())
  }
  for(const p of parents)await compact(p)
  const goal=parents[0]
  const old=batch(f,goal,[task(0)])
  await until(()=>f.calls.length===5)
  await f.deliver(entry(f.calls[4]),'原交付。')
  assert.equal((await old).agentsStarted,1)
  const busy=parents.map(p=>batch(f,p,[task(1),task(2),task(3)]))
  await until(()=>f.calls.length===17)
  const held=f.calls.slice(5)
  assert.equal(held.length,12)
  // Bound the wait so a regression can release the remaining jobs and fail cleanly.
  const replay=await batch(f,goal,[task(0,'duplicate')],AbortSignal.timeout(2000)).catch(error=>({error}))
  assert.equal(f.calls.length,17)
  await Promise.all(held.map(c=>f.deliver(entry(c),'已核对。')))
  for(const b of await Promise.all(busy))assert.equal(b.agentsStarted,3)
  for(const p of parents)await f.deliver(entry(p),'本批核对完成。')
  assert.deepEqual(replay,{agentsStarted:0,receipts:[{...task(0,'duplicate'),result:'原交付。'}]})
  assert.equal(f.calls.length,17)
})

scenario('recorded work remains protected after cancellation and revocation',async(f,env,compact)=>{
  const p=await start(f,env)
  const done=batch(f,p,[task(1)])
  await until(()=>f.calls.length===2)
  await f.deliver(entry(f.calls[1]),'原交付。')
  assert.equal((await done).agentsStarted,1)
  const control=new AbortController()
  const cancelled=batch(f,p,[task(2)],control.signal)
  await until(()=>f.calls.length===3)
  control.abort()
  await assert.rejects(cancelled)
  await compact(p)
  await assert.rejects(batch(f,p,[task(2)]),/不会自动重派/)
  const target=f.db.profiles().find(m=>m.name==='丁')
  f.db.save({...target,enabled:false},f.models)
  await assert.rejects(batch(f,p,[task(1)]),/授权已变化/)
  assert.equal(f.calls.length,3)
  assert.equal(childRows(f,p).length,2)
  await f.deliver(entry(p),'已核对原记录。')
})
