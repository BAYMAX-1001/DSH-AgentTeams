import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {fixture,item} from './dispatch-fixture.mjs'
import {wakeWriters,writePaths} from '../plugin/group-writers.js'
import {messageControl} from '../plugin/group-followups.js'

test('a distributive adverb is not a stop, explicit limits still veto the assignment',async t=>{
  const check=text=>messageControl({id:'x',role:'user',source:{kind:'user'},content:[{type:'text',text}]})
  for(const text of ['请分别修改订单文件','分别修复订单','让甲和乙分别修改 src/a.js','你们分别处理两项需求'])
    assert.equal(check(text),undefined,text)
  for(const text of ['这部分别修改','评分 别改','先别改','不要分别修改文件','请分别修改订单，先别改代码','分别修复，等我确认'])
    assert.equal(check(text)?.kind,'hold',text)
  assert.deepEqual(writePaths('请分别修改 src/a.js 和 src/b.js'),['src/a.js','src/b.js'])
  const f=fixture(t)
  f.user('one','请分别修改订单文件')
  const [a,b]=await f.send([item('修改 src/a.js'),item('修改 src/b.js','乙')])
  await f.pending(2)
  await Promise.all([f.deliver(a,'完成'),f.deliver(b,'完成')])
})

function setup(t){
  const f=fixture(t)
  f.user('a','请修改订单')
  f.post=(i,path='src/job'+i+'.js')=>f.room.sessionPost('main',{text:'@甲 修改 '+path,requestId:'post-'+i})
  f.status=j=>f.db.get('SELECT status FROM threads WHERE run=?',j.run).status
  f.signal=async()=>{
    for(let i=0;i<16;i++)wakeWriters(f.db)
    await Promise.all(Array.from({length:8},()=>f.flow.recover()))
    await tick()
  }
  return f
}
test('direct and named requests use the original tickets across repeated recovery',async t=>{
  const f=setup(t)
  const jobs=[]
  for(let i=0;i<12;i++){
    if(i%2){
      const send=()=>f.send([item('修改 src/job'+i+'.js')],'direct-'+i)
      const [r]=await send()
      assert.equal(r.waitingForMember,true)
      assert.equal((await send())[0].run,r.run)
      jobs.push(r)
    }else{
      const copies=await Promise.all(Array.from({length:5},()=>f.post(i)))
      assert.equal(new Set(copies.map(r=>r.run)).size,1)
      jobs.push(copies[0])
    }
  }
  await f.pending(1)
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_queue').n,jobs.length-1)
  for(const [i,j] of jobs.entries()){
    await f.signal()
    await f.pending(i+1)
    assert.equal(f.calls[i].task.run,j.run)
    assert.equal(f.db.get('SELECT count(*) n FROM group_deliveries WHERE run=?',j.run).n,1)
    if(i%3===0){
      await f.restart()
      assert.equal(f.status(j),'interrupted')
    }else assert.equal((await f.deliver(j,'完成')).status,'done')
  }
  await f.signal()
  assert.deepEqual(f.calls.map(c=>c.task.run),jobs.map(j=>j.run))
  for(const table of ['group_writer_queue','group_dispatch_pending'])
    assert.equal(f.db.get('SELECT count(*) n FROM '+table).n,0)
})

test('paused, stopped and read-only tasks do not steal or release a live write',async t=>{
  const f=setup(t)
  const a=await f.post(1),b=await f.post(2),c=await f.post(3)
  const [read]=await f.send([item('只读核对订单')])
  await f.pending(2)
  assert.equal(f.calls[1].task.run,read.run)
  await f.act(b,'pause')
  await f.act(c,'stop')
  await f.deliver(read,'已核对')
  await f.deliver(a,'已修改')
  await f.signal()
  assert.equal(f.calls.length,2)
  assert.equal(f.status(c),'interrupted')
  await f.act(b,'continue')
  await f.pending(3)
  assert.equal(f.calls[2].task.run,b.run)
  await f.deliver(b,'完成')
  assert.equal(f.calls.length,3)
})

for(const first of ['plan','mention'])test('member order across direct, named and plan work · '+first,async t=>{
  const f=setup(t)
  const [a]=await f.send([item('修改 src/first.js')])
  await f.pending(1)
  await f.end('开始')
  f.user('next','请另建计划让甲修改计划文件')
  const wf=f.room.group.workflow
  let b,p
  for(const type of first==='plan'?['plan','mention']:['mention','plan']){
    if(type==='mention')b=await f.post(2)
    else p=await f.call('group_plan',{op:'draft',goal:'更新配置',tasks:[{id:'P',member:'甲',task:'修改 src/plan.js'}]})
  }
  await f.end('计划已登记')
  f.user('last','另一项独立需求')
  const [c]=await f.send([item('修改 src/last.js')])
  const settle=async j=>{
    await f.deliver(j,'完成')
    await Promise.all(Array.from({length:16},()=>wf.wake('main')))
    await f.signal()
  }
  await settle(a)
  for(let i=1;i<3;i++){
    await f.pending(i+1)
    const j=(i===1)===(first==='plan')?wf.runs(p.id)[0]:b
    assert.equal(f.calls[i].task.run,j?.run)
    await settle(j)
  }
  await f.pending(4)
  assert.equal(f.calls[3].task.run,c.run)
  await settle(c)
  assert.equal(f.calls.length,4)
  assert.equal(f.db.get('SELECT COUNT(*) n FROM group_member_turns').n,0)
})

for(const evidence of ['delivery','stage','tool','binding','overlap','ready'])
test('restart at admission boundary · '+evidence,async t=>{
  const f=setup(t)
  const a=await f.post(1),b=await f.post(2,evidence==='overlap'?'src/job1.js':undefined)
  await f.pending(1)
  assert.ok(f.db.get('SELECT 1 FROM group_dispatch_pending WHERE run=?',b.run))
  if(evidence==='delivery')f.db.sql('INSERT INTO group_deliveries VALUES(?,?,?,?,NULL)',b.run,'other','branch',Date.now())
  if(evidence==='stage')f.db.sql("INSERT INTO stages VALUES(?,?,?,1,'running','lost',1,?,'{}',NULL)",b.run,'work',f.a,Date.now())
  if(evidence==='tool')f.db.sql("INSERT INTO workspace_tool_events VALUES(NULL,?,?,'s','r','file.js','write','pending',?,NULL)",b.run,f.a,Date.now())
  if(evidence==='binding')f.db.sql("UPDATE group_dispatch_pending SET binding='lost' WHERE run=?",b.run)
  if(evidence==='ready'){
    f.db.sql("UPDATE group_dispatch_pending SET reason='ready' WHERE run=?",b.run)
    f.db.sql('DELETE FROM group_writer_queue WHERE run=?',b.run)
  }
  await f.restart()
  await f.signal()
  assert.equal(f.status(a),'interrupted')
  if(evidence==='ready'){
    await f.pending(2)
    assert.equal(f.calls[1].task.run,b.run)
    await f.deliver(b,'完成')
  }else{
    assert.equal(f.calls.length,1)
    assert.ok(['interrupted','blocked'].includes(f.status(b)),f.status(b))
  }
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_queue').n,0)
  assert.equal(f.db.get('SELECT count(*) n FROM group_dispatch_pending').n,0)
})
