// Replay reproducibly with STRESS_REPEAT=10 node --test tests/stress-collaboration.test.mjs
// The fixtures use a real local Store, Flow, policies and workspace. No online model calls.
import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {fixture,item,parse} from './dispatch-fixture.mjs'
const names=['甲','乙','丙','丁','戊','己','庚','辛']
const options={extras:names.slice(2)}
const repeat=Number(process.env.STRESS_REPEAT||1)
assert.ok(Number.isInteger(repeat)&&repeat>=1&&repeat<=100)
const replayPressure=Number(process.env.REPLAY_PRESSURE||8)
assert.ok(Number.isInteger(replayPressure)&&replayPressure>=1&&replayPressure<=128)
const orderings=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]]
const job=c=>({run:c.task.run,thread:c.task.id})
const flowArgs=tasks=>({op:'draft',goal:'依次核对订单交付',tasks})
for(let seq=0;seq<repeat;seq++){
 for(const [n,order] of orderings.entries()){
  test('stress dispatch '+seq+'-'+n+' · retries under concurrent delivery '+order.join('→'),async t=>{
    const f=fixture(t,options)
    const pool=n%2?names:[names[seq%names.length]]
    const tasks=Array.from({length:3},(_,i)=>item('第'+i+'组核对 '+['中文，换行\n附注','🚀 á','用例-123'][i],pool[(seq+i)%pool.length]))
    f.user('one','分别核对三组资料')
    const results=await Promise.all(Array.from({length:replayPressure},()=>f.send(tasks,'same')))
    const first=results[0]
    for(const copy of results)assert.deepEqual(copy,first)
    await f.pending(3)
    assert.equal(new Set(f.calls.map(c=>c.branch)).size,3)
    assert.equal(new Set(f.calls.map(c=>c.member.id)).size,n%2?3:1)
    await assert.rejects(f.send([...tasks].reverse(),'same'))
    f.user('two','另外再核对一份数据')
    const [other]=await f.send([item('独立的库存报表','戊')],'same')
    await f.pending(4)
    const delivers=order.map(i=>()=>f.deliver(first[i],'证据编号E'+i))
    delivers.splice((seq+n)%4,0,()=>f.deliver(other,'库存编号K'))
    if(n<3)await Promise.all(delivers.map(fn=>fn()))
    else for(const fn of delivers)await fn()
    assert.equal(f.notices.length,0)
    await f.end('已安排')
    for(let i=0;i<2;i++){
      assert.equal(f.notices.length,i+1)
      const r=parse(f.notices[i])
      if(r.request==='分别核对三组资料'){
        assert.deepEqual(r.results.map(it=>[it.run,it.result]),first.map((x,j)=>[x.run,'证据编号E'+j]))
        assert.doesNotMatch(JSON.stringify(r),/库存编号K/)
      }else{
        assert.equal(r.request,'另外再核对一份数据')
        assert.deepEqual(r.results.map(it=>it.run),[other.run])
        assert.doesNotMatch(JSON.stringify(r),/证据编号E/)
      }
      await f.end('已完成核对')
    }
    assert.equal(new Set(f.notices.map(m=>parse(m).request)).size,2)
    await Promise.all([f.dispatch.wake('main'),f.dispatch.recover(),f.dispatch.wake('main')])
    await f.restart()
    assert.equal(f.notices.length,2)
    assert.equal(f.calls.length,4)
    assert.equal(f.db.all('SELECT * FROM group_dispatches').length,4)
    assert.deepEqual(await f.room.group.feed('other'),[])
    for(const r of [...first,other])assert.equal(f.state(r).state,'done')
  })
 }
 for(const shape of ['fan-in','pipeline','diamonds','same-worker','mixed']){
  test('stress workflow '+seq+' · 16 jobs '+shape+' · recovery and concurrent wakes',async t=>{
    const f=fixture(t,options),workers=[...names.slice(seq%8),...names.slice(0,seq%8)]
    f.user('anchor','核对订单各组资料并归纳')
    const tasks=Array.from({length:16},(_,i)=>{
      const parents=shape==='fan-in'?i===15?Array.from({length:15},(_,k)=>k):[]:
        shape==='pipeline'?i?[i-1]:[]:
        shape==='diamonds'?i%4===3?[i-1,i-2]:i?[i-i%4-(i%4===0?1:0)]:[]:
        shape==='mixed'?[...new Set([i-1,i-3,i-5].filter(k=>k>=0&&(i+k*3+seq)%5))]:[]
      return {id:'N'+i,phase:'P'+(shape==='mixed'?i:Math.floor(i/4)),member:workers[shape==='same-worker'?0:i%8],task:'核对订单分区 G'+i,after:parents.map(k=>'N'+k)}
    })
    const draft=await f.call('group_plan',flowArgs(tasks))
    await f.end('已安排')
    const w=f.room.group.workflow,done=new Set(),issued=new Set()
    let peak=0
    for(let k=0;k<16;k++){
      await Promise.all([w.wake('main'),w.wake('main'),w.wake('main')])
      await tick()
      const rows=w.runs(draft.id)
      assert.equal(rows.length,new Set(rows.map(r=>r.node)).size)
      const batch=f.calls.filter(c=>!issued.has(c.task.run))
      assert.ok(batch.length>0&&batch.length<=3,'ready capacity '+batch.length+' at '+k)
      assert.equal(new Set(batch.map(c=>c.member.id)).size,batch.length)
      peak=Math.max(peak,batch.length)
      for(const c of batch){
        const {node}=rows.find(r=>r.run===c.task.run)
        const task=tasks.find(x=>x.id===node)
        assert.equal(c.member.name,task.member)
        for(const id of task.after){
          assert.ok(done.has(id),'dependency '+id+' missing before '+node)
          assert.ok(c.prompt.includes('evidence-'+id+'!'),'upstream evidence absent '+id+' → '+node+' '+JSON.stringify(c.prompt.slice(-780)))
        }
      }
      const c=batch[(seq+k)%batch.length]
      issued.add(c.task.run)
      const id=rows.find(r=>r.run===c.task.run).node
      done.add(id)
      await f.deliver(job(c),'已核对 evidence-'+id+'!')
    }
    if(shape==='mixed')assert.ok(peak>=1&&peak<=3)
    else assert.equal(peak,shape==='fan-in'?3:shape==='diamonds'?2:1)
    assert.equal(done.size,16)
    assert.equal(f.calls.length,16)
    assert.equal(w.read(draft.id).state,'done')
    await f.restart()
    await f.room.group.workflow.recover()
    const current=f.room.group.workflow
    assert.equal(current.runs(draft.id).length,16)
    assert.equal(current.read(draft.id).state,'done')
    assert.equal(f.calls.length,16)
  })
 }
}
test('stress planning · invalid batches do not partially dispatch, same-step members and reserved suffixes',async t=>{
 const f=fixture(t,options)
 f.user('a','请核对明细')
 const shared={id:'U',task:'检查字段',members:names,duties:names.map((_,i)=>'第'+i+'项')}
 const join={id:'U__2',after:['U'],member:'甲',task:'整理结果'}
 for(const bad of [[],[shared,shared],[{...shared,members:['甲','甲']}],[{...shared,after:['U']}],
   [shared,{...join,after:['X']}],[{...shared,duties:['单人']}],[{...shared,task:'字'.repeat(4001)}],
   [...Array.from({length:16},(_,i)=>({...shared,id:'V'+i})),{...join,after:['V0']}],[shared,{...join,after:['U','U']}]]){
   await assert.rejects(f.call('group_plan',flowArgs(bad)))
   assert.equal(f.db.all('select * from group_workflows').length,0)
   assert.equal(f.calls.length,0)
 }
 const d=await f.call('group_plan',flowArgs([shared,join]))
 await f.end('收到')
 const flow=f.room.group.workflow
 const nodes=flow.read(d.id).tasks
 assert.equal(nodes.length,9)
 assert.equal(new Set(nodes.map(n=>n.id)).size,9)
 assert.deepEqual(nodes.at(-1).after,nodes.slice(0,8).map(n=>n.id))
 const seen=new Set()
 for(let i=0;i<9;i++){
   await flow.wake('main')
   const call=f.calls.find(c=>!seen.has(c.task.run))
   assert.ok(call)
   if(i<8)assert.ok(!flow.runs(d.id).some(r=>r.node==='U__2'))
   seen.add(call.task.run)
   await f.deliver(job(call),'核对完成 '+i)
 }
 assert.equal(flow.read(d.id).state,'done')
})
