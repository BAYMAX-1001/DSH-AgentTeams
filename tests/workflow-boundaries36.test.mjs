// Each case begins with an admitted DSH workflow. No user projects are used.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {lifecycle,entry,start,invoke,begin,until,childRows} from './workflow-recover36-host.mjs'
import {access} from '../plugin/policy.js'

const job=(i,member='甲')=>({id:'n'+i,member,task:'核对记录编号 '+i})
const trial=(name,exercise)=>test('36 workflow boundaries · '+name,{...hostOptions,timeout:75000},async t=>{
  const f=await mergeHost(t,{file:'src/orders.txt',base:'原文=保留\n'})
  const env=await lifecycle(f)
  try{
    const p=await start(f,env)
    await exercise(f,p)
    if(!p.signal.aborted)await f.deliver(entry(p),'完成核对。')
    await until(()=>!f.flow.active.size&&!env.runner.stats().active)
    assert.equal(env.runner.stats().fallback,0)
    assert.equal(env.children.length,1)
    assert.equal(f.text(),'原文=保留\n')
    assert.equal(f.db.get('SELECT count(*) n FROM group_writer_queue').n,0)
  }finally{await env.close()}
})

trial('validate the complete wave before first dispatch',async(f,p)=>{
  for(const bad of [
    job(2,'外来成员'),{...job(3),task:'直接发布到生产环境'},job(4,p.task.snap.agents.find(a=>a.id===p.task.snap.leader).name)
  ])await assert.rejects(invoke(f,p,[job(1),bad]),/固定成员|单独授权|负责人/)
  await assert.rejects(invoke(f,p,Array.from({length:17},(_,i)=>job(i))),/16/)
  assert.equal(childRows(f,p).length,0)
  const plan=begin(f,p,[job(1),{...job(1),id:'copy'}])
  const [c]=await plan.received(1)
  await assert.rejects(invoke(f,c,[job(7)]),/最多两级/)
  await f.deliver(entry(c),'核对完成。')
  assert.deepEqual((await plan.result).map(r=>r.result),['核对完成。','核对完成。'])
  assert.equal(childRows(f,p).length,1)
  const row=f.room.group.control.row('main',c.task.run)
  assert.deepEqual(f.room.group.control.receipt(row,f.db.snapshot(f.team)).actions,[])
})

trial('revoke a target while three copies hold slots',async(f,p)=>{
  const calls=begin(f,p,[job(1),job(2),job(3),job(4,'乙')])
  const children=await calls.received(3)
  const target=f.db.profiles().find(m=>m.id===f.b)
  f.db.save({...target,enabled:false},f.models)
  const refused=assert.rejects(calls.result,/授权已变化/)
  await Promise.all(children.map(c=>f.deliver(entry(c),'核对完成。')))
  await refused
  assert.equal(childRows(f,p).length,3)
  assert.equal(f.calls.length,4)
})

trial('revoke the parent during execution and forbid stale receipts',async(f,p)=>{
  const work=begin(f,p,[job(8,'乙')])
  const [child]=await work.received(1)
  const actor=f.agent(child.task)
  const before=access(f.ctx,f.db,actor.session)
  assert.ok(before.leaf&&!before.denied)
  const original=f.db.profiles().find(m=>m.id===f.a)
  f.db.save({...original,allowDelegate:false},f.models)
  assert.ok(access(f.ctx,f.db,actor.session).denied)
  const refusal=assert.rejects(work.result,/委派|授权|已变化|已变更/)
  await f.deliver(entry(child),'核对完成。')
  await refusal
  await assert.rejects(invoke(f,p,[job(8,'乙')]))
  assert.equal(childRows(f,p).length,1)
})

trial('deduplication still works at the durable per-parent limit',async(f,p)=>{
  for(let n=0;n<16;n++){
    const pending=invoke(f,p,[job(n)])
    await until(()=>f.calls.length===n+2)
    const c=f.calls.at(-1)
    await f.deliver(entry(c),'记录 '+n+' 完成。')
    assert.equal((await pending)[0].result,'记录 '+n+' 完成。')
  }
  await assert.rejects(invoke(f,p,[job(20)]),/16/)
  const ordered=await invoke(f,p,Array.from({length:16},(_,i)=>job(15-i)))
  assert.deepEqual(ordered.map(r=>r.result),Array.from({length:16},(_,i)=>'记录 '+(15-i)+' 完成。'))
  assert.equal(childRows(f,p).length,16)
  assert.equal(f.calls.length,17)
})
