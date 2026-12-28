import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {sessionPacket} from '../plugin/group-snapshot.js'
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

test('refresh shares plan reads only within a single view and preserves fresh receipt checks',async t=>{
  const f=fixture(t),flow=f.room.group.workflow,ctrl=f.room.group.control
  const count=Number(process.env.REFRESH_PLANS||16)
  assert.ok(Number.isInteger(count)&&count>=2&&count<=128)
  for(let i=0;i<count;i++){
    f.user('loop'+i,'核对订单'+i)
    const draft=await f.call('group_plan',{op:'draft',goal:'核对第'+i+'份订单',tasks:[
      {id:'a',member:'甲',task:'核对订单',after:[]},{id:'b',member:'乙',task:'检查金额',after:['a']}]})
    await f.end('已安排')
    for(let j=0;j<2;j++){
      await flow.wake('main')
      await f.pending(2*i+j+1)
      await f.deliver(job(f.calls[2*i+j]),'核对成功。'.repeat(32))
    }
    await flow.wake('main')
    await tick()
    assert.equal(flow.read(draft.id).state,'done')
    if(f.main.status==='running')await f.end('金额无误')
  }
  const times=[],queries=[]
  let data
  for(let i=0;i<6;i++){
    let calls=0
    const saved={}
    for(const key of ['sql','get','all']){
      saved[key]=f.db[key]
      f.db[key]=function(...args){calls++;return saved[key].apply(this,args)}
    }
    const start=performance.now()
    try{data=await f.room.sessionInfo('main')}finally{Object.assign(f.db,saved)}
    if(i)times.push(performance.now()-start)
    queries.push(calls)
    assert.equal(data.workflows.length,count)
    assert.equal(flow.projection,undefined)
    assert.ok(calls<400+55*count,'excessive reads '+calls)
  }
  t.diagnostic(JSON.stringify({count,queries,ms:summary(times)}))
  const snap=f.db.snapshot(data.team)
  const run=f.calls.at(-1).task.run
  const receipt=d=>d.projects.find(p=>p.run===run).receipt
  assert.equal(receipt(data).version,ctrl.receipt(ctrl.row('main',run),snap).version)
  assert.throws(()=>flow.project(data,()=>{throw Error('cancelled view')}),/cancelled view/)
  assert.equal(flow.projection,undefined)
  f.db.sql('INSERT OR REPLACE INTO group_priorities VALUES(?,?)',run,'high')
  const updated=receipt(await f.room.sessionInfo('main'))
  assert.notEqual(updated.version,receipt(data).version)
  assert.equal(updated.version,ctrl.receipt(ctrl.row('main',run),snap).version)
})

test('idle polls recheck authority, events, pending decisions, binding, protocol and SQLite changes',async t=>{
  const f=fixture(t),env={team:f.room},room=f.room
  for(let i=1;i<=32;i++){
    f.user('poll'+i,'核对导出字段'+i)
    const [task]=await f.send([item('核对字段'+i,'甲')])
    await f.pending(i)
    await f.deliver(task,'结果'+i)
    await f.end('已安排')
    await f.dispatch.wake('main')
    await tick()
    if(f.main.status==='running')await f.end('通过')
  }
  let reads=0,projections=0,revision
  const base=room.sessions.info.bind(room.sessions),decorate=room.decorateInfo.bind(room)
  room.sessions.info=async(...a)=>{reads++;return base(...a)}
  room.decorateInfo=async(...a)=>{projections++;return decorate(...a)}
  const poll=async(options={})=>{
    const packet=await sessionPacket(env,room.flow,'main',undefined,{protocol:1,indexSections:true,messageRows:true,revision,...options})
    revision=packet.revision
    return packet
  }
  const full=await poll()
  assert.equal(full.format,'full')
  for(let i=0;i<8;i++)assert.equal((await poll()).format,'same')
  assert.equal(reads,9)
  assert.equal(projections,1)
  const run=full.data.projects.at(-1).run
  const ctrl=room.group.control
  assert.equal(full.data.projects.at(-1).receipt.version,ctrl.receipt(ctrl.row('main',run),f.db.snapshot(f.team)).version)
  f.db.sql('INSERT OR REPLACE INTO group_priorities VALUES(?,?)',run,'high')
  const delta=await poll()
  assert.equal(delta.format,'delta')
  assert.equal(delta.delta.projects.at(-1).receipt.priority,'high')
  assert.equal(projections,2)
  await poll({messageRows:false})
  assert.equal(projections,3)
  await poll()
  assert.equal(projections,4)
  room.group.control.work.pending.set('main',{op:'hold',choices:[]})
  try{await poll()}finally{room.group.control.work.pending.delete('main')}
  assert.equal(projections,5)
  f.user('next','补一句')
  assert.notEqual((await poll()).format,'same')
  assert.equal(projections,6)
  await f.end('收到')
  await poll()
  const stable=projections
  f.db.sql('INSERT OR REPLACE INTO notes VALUES(?,?,?)','test','note',Date.now())
  f.db.sql('INSERT OR REPLACE INTO group_marks VALUES(?,?,?,?)','other','u:poll1',1,'{}')
  assert.equal((await poll()).format,'same')
  assert.equal(projections,stable)
  f.db.sql('INSERT OR REPLACE INTO group_marks VALUES(?,?,?,?)','main','u:poll1',1,'{}')
  await poll()
  assert.equal(projections,stable+1)
  await poll({reviewWorkspace:'different'})
  assert.equal(projections,stable+2)
  room.sessions.info=async(...a)=>({...await base(...a),canPost:false,denied:true})
  const denied=await poll()
  assert.equal(denied.denied,true)
  assert.equal(denied.format,undefined)
})

test('concurrent polls share only identical pending projections and observe live writes',async t=>{
  const f=fixture(t),env={team:f.room},room=f.room
  let revision,reads=0,projections=0
  const poll=async(extra={})=>sessionPacket(env,room.flow,'main',undefined,
    {protocol:1,indexSections:true,messageRows:true,sparseRows:true,revision,...extra})
  for(let i=0;i<32;i++){
    f.user('job'+i,'核对订单'+i)
    const [job]=await f.send([item('核对订单'+i)])
    await f.pending(i+1)
    await f.deliver(job,'已核对')
    await f.end('已安排')
    await f.dispatch.wake('main');await tick()
    if(f.main.status==='running')await f.end('通过')
  }
  const raw=room.sessions.info.bind(room.sessions),project=room.decorateInfo.bind(room)
  room.sessions.info=async(...args)=>{reads++;return raw(...args)}
  room.decorateInfo=async(...args)=>{projections++;return project(...args)}
  revision=(await poll()).revision
  const accept=sid=>f.db.sql('INSERT OR REPLACE INTO group_user_acceptance(session,binding,team,anchor,version,revision,closedAt) VALUES(?,?,?,?,?,?,?)',
    sid,room.workspace.route(sid).bindingId,f.team,'a','v',1,Date.now())
  accept('other')
  const together=await Promise.all(Array.from({length:20},()=>poll()))
  assert.ok(together.every(p=>p.format==='same'))
  assert.equal(reads,2);assert.equal(projections,1)
  accept('main');await poll()
  assert.equal(projections,2)
  f.user('new','检查最后一笔')
  const [r]=await f.send([item('检查最后一笔')])
  await f.pending(33);await f.end('已派出')
  const busy=await poll()
  revision=busy.revision
  assert.equal(busy.format,'delta')
  const previous=projections
  assert.equal((await poll()).format,'same')
  assert.equal(projections,previous)
  f.db.sql('INSERT OR REPLACE INTO group_priorities VALUES(?,?)',r.run,'high')
  const changed=await poll()
  assert.equal(changed.format,'delta')
  assert.equal(changed.delta.projects.edits.at(-1)[1].receipt.priority,'high')
  await f.deliver(r,'核对完成')
  assert.equal((await poll()).delta.projects.edits.at(-1)[1].status,'done')
})
