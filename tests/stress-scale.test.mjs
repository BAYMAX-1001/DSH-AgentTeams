import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {fixture,item,parse} from './dispatch-fixture.mjs'

const sizes=(process.env.PLAN_PRESSURE||'17').split(',').map(Number)
const load=Number(process.env.DISPATCH_PRESSURE||8)
assert.ok(sizes.every(n=>Number.isSafeInteger(n)&&n>=4&&n<=128))
assert.ok(Number.isSafeInteger(load)&&load>=1&&load<=512)
const names=['甲','乙','丙','丁','戊','己','庚','辛','壬','癸','成员十一','成员十二','成员十三','成员十四','成员十五','成员十六']
const summary=times=>{
  const sorted=times.toSorted((a,b)=>a-b)
  const at=p=>+sorted[Math.ceil(sorted.length*p)-1].toFixed(2)
  return {n:times.length,p50:at(.5),p95:at(.95),max:at(1)}
}
const job=c=>({thread:c.task.id,run:c.task.run})

test('concurrent copies reuse work, out-of-order completions and concurrent recovery keep one notice',async t=>{
  const f=fixture(t,{extras:names.slice(2,8)})
  f.user('start','分别核对订单的状态、编号和总价')
  const tasks=['状态','编号','总价'].map((task,i)=>item('订单'+task,names[i]))
  const start=performance.now()
  const copies=await Promise.all(Array.from({length:load},()=>f.send(tasks,'one-call')))
  const ms=performance.now()-start
  for(const ids of copies)assert.deepEqual(ids,copies[0])
  await f.pending(3)
  await Promise.all([2,0,1].map(i=>f.deliver(copies[0][i],'核对'+i)))
  await f.end('已派出')
  await Promise.all(Array.from({length:load},(_,i)=>i%2?f.dispatch.wake('main'):f.dispatch.recover()))
  assert.equal(f.notices.length,1)
  assert.deepEqual(parse(f.notices[0]).results.map(r=>r.result),['核对0','核对1','核对2'])
  await f.end('已核对')
  await f.restart()
  assert.equal(f.calls.length,3)
  assert.equal(f.notices.length,1)
  console.log('scale '+JSON.stringify({kind:'duplicates',copies:load,concurrentRecovery:load,ms:+ms.toFixed(2),launches:f.calls.length}))
})

// Seeded DAGs include concurrent roots, fan-out, fan-in, a shared
// performer and nonadjacent dependencies. The first three roots always
// belong to different members. Log the seed in the subtest for replay.
const graphs=Number(process.env.DAG_PRESSURE||0)
assert.ok(Number.isSafeInteger(graphs)&&graphs>=0&&graphs<=100)
for(const n of sizes)for(const shape of ['join','chain',...Array.from({length:graphs},(_,i)=>'mixed-'+(i+1))]){
  test('scaling '+n+' tasks · '+shape+' · every node receives its exact inputs once',async t=>{
    const pool=names.slice(0,Math.min(n,16))
    const f=fixture(t,{extras:pool.slice(2)})
    let state=Number(shape.split('-')[1]||1)
    const pick=bound=>{
      state=(Math.imul(state,1664525)+1013904223)>>>0
      return Math.floor(state/2**32*bound)
    }
    const mixed=shape.startsWith('mixed-')
    const tasks=Array.from({length:n},(_,i)=>({
      id:'N'+i,member:pool[mixed&&i>2?pick(pool.length):i%pool.length],task:'核对第 '+i+' 份订单',
      after:mixed?(i<3?[]:[...new Set(Array.from({length:1+pick(6)},()=> 'N'+pick(i)))]):
        shape==='chain'?(i?['N'+(i-1)]:[]):i===n-1?Array.from({length:i},(_,j)=>'N'+j):[]
    }))
    f.user('start','核对分区，最后核对汇总')
    const flow=f.room.group.workflow
    let count=0
    const claim=flow.claim.bind(flow)
    flow.claim=(...args)=>{count++;return claim(...args)}
    const start=performance.now()
    const draft=await f.call('group_plan',{op:'draft',goal:'核对分区',tasks})
    await f.end('已安排')
    const done=new Set(),seen=new Set(),wake=[],settle=[]
    let peak=0
    const burst=Number(process.env.WAKE_PRESSURE||3)
    assert.ok(Number.isSafeInteger(burst)&&burst>=1&&burst<=128)
    while(done.size<n){
      const t0=performance.now()
      await Promise.all(Array.from({length:burst},()=>flow.wake('main')))
      await tick()
      wake.push(performance.now()-t0)
      const rows=flow.runs(draft.id)
      assert.equal(new Set(rows.map(r=>r.node)).size,rows.length)
      const batch=f.calls.filter(c=>!seen.has(c.task.run))
      assert.ok(batch.length>0&&batch.length<=3,'stalled after '+done.size+' nodes or exceeded concurrency')
      assert.equal(batch.length,new Set(batch.map(c=>c.member.id)).size)
      peak=Math.max(peak,batch.length)
      const delivered=new Set(done)
      for(const c of batch){
        const node=rows.find(r=>r.run===c.task.run).node
        const task=tasks.find(t=>t.id===node)
        assert.equal(c.member.name,task.member)
        for(const dep of task.after){
          assert.ok(delivered.has(dep),node+' raced '+dep)
          assert.ok(c.prompt.includes('R-'+dep+'!'),node+' missing '+dep)
        }
        assert.ok(!done.has(node))
        seen.add(c.task.run)
        done.add(node)
      }
      const t1=performance.now()
      if(mixed)for(let i=batch.length-1;i>0;i--){
        const j=pick(i+1)
        ;[batch[i],batch[j]]=[batch[j],batch[i]]
      }
      await Promise.all(batch.reverse().map(c=>f.deliver(job(c),'R-'+rows.find(r=>r.run===c.task.run).node+'!')))
      settle.push(performance.now()-t1)
    }
    const ms=performance.now()-start
    assert.equal(peak,shape==='chain'?1:3)
    assert.equal(done.size,n)
    // No failed prerequisites or approvals here. Each successful launch
    // should be the only transactional claim even under concurrent wakes.
    assert.equal(count,n,'unnecessary transactional claims on '+shape)
    assert.equal(flow.read(draft.id).state,'done')
    assert.equal(f.calls.length,n)
    const view=flow.list('main',f.team).find(w=>w.id===draft.id)
    assert.equal(view.tasks.length,n)
    assert.equal(view.state,'done')
    await f.restart()
    await f.room.group.workflow.recover()
    assert.equal(f.room.group.workflow.runs(draft.id).length,n)
    assert.equal(f.room.group.workflow.read(draft.id).state,'done')
    assert.equal(f.calls.length,n)
    console.log('scale '+JSON.stringify({kind:shape,n,members:pool.length,peak,ms:+ms.toFixed(2),burst,claims:count,wake:summary(wake),settle:summary(settle)}))
  })
}
