// Mix three dispatch routes before the first delivery. Neither a summary
// nor a replay of the request is a new order.
import assert from 'node:assert/strict'
import test from 'node:test'
import {setTimeout as wait} from 'node:timers/promises'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {workerHost,host} from './compaction-host.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {wakeWriters} from '../plugin/group-writers.js'

const count=Number(process.env.QUEUE_SIZE||30)
const file='src/order.txt',content=n=>'uncommitted=keep\nrevision=['+n+']\n'
test('interleaved direct, named and workflow requests with repeated compaction and simultaneous wakes',
  {...hostOptions,timeout:240000},async t=>{
  assert.ok(count>=6&&count<=90)
  const f=await mergeHost(t,{file,base:content(0)})
  const wf=f.room.group.workflow,jobs=[]
  let compactions=0,duplicates=0
  for(let i=0;i<count;i++){
    await f.end('已记录')
    const plan=i%3===1,task='修改 '+file+' 的第 '+i+' 次版本'
    f.user('req'+i,(plan?'另建一个独立计划':'另一项独立需求')+'，让甲'+task)
    const message=f.events.at(-1).data
    observeTeamInput(f.room.group,f.main.session,message,{warn:assert.fail})
    if(plan){
      const p=await f.call('group_plan',{op:'draft',goal:'更新订单 '+i,tasks:[{id:'P',member:'甲',task,writeScopes:[file]}]})
      assert.equal(p.state,'active')
      jobs.push(()=>wf.runs(p.id)[0])
    }else{
      const send=i%3===0?async()=>(await f.send([{member:'甲',task,writeScopes:[file]}],'call'+i))[0]:
        ()=>f.room.sessionPost('main',{text:'@甲 '+task,requestId:'post'+i,writeScopes:[file]})
      const first=await send()
      jobs.push(()=>first)
      for(let k=0;k<4;k++){
        assert.equal((await send()).run,first.run)
        duplicates++
      }
    }
    if(i%5===2){
      const h=await host(t,{initial:message})
      for(let k=0;k<4;k++){
        if(k)h.chunks()
        assert.ok(await h.compact())
        compactions++
      }
      f.events.push(...h.session.snapshotEvents().slice(2))
    }
    await f.pending(1)
  }
  await f.end('完成登记')
  const runs=new Set()
  for(let i=0;i<count;i++){
    for(let j=0;j<32;j++)wakeWriters(f.db)
    await Promise.all(Array.from({length:32},()=>wf.wake('main')))
    for(let j=0;j<100&&f.calls.length<i+1;j++)await wait(10)
    assert.equal(f.calls.length,i+1,'concurrency at '+i)
    const call=f.calls[i],job=jobs[i]()
    assert.equal(call.task.run,job?.run,'dispatch order at '+i)
    assert.ok(!runs.has(job.run))
    runs.add(job.run)
    const a=f.agent(job),h=await workerHost(t,f,call)
    a.session.snapshotEvents=()=>h.session.snapshotEvents()
    await f.ok(a,'read')
    assert.equal(f.text(),content(i))
    for(let j=0;j<3;j++){
      if(j)h.chunks()
      assert.ok(await h.compact())
      compactions++
    }
    await f.ok(a,'edit',{old_string:'revision=['+i+']',new_string:'revision=['+(i+1)+']'})
    assert.equal(f.text(),content(i+1))
    assert.equal((await f.deliver(job,'版本已更新')).status,'done')
  }
  for(const table of ['group_writer_queue','group_member_turns','group_dispatch_pending','group_writer_checks'])
    assert.equal(f.db.get('SELECT count(*) n FROM '+table).n,0,table)
  for(const table of ['group_deliveries','team_session_runs','stages'])
    assert.equal(f.db.get('SELECT count(*) n FROM '+table).n,count,table)
  assert.equal(f.calls.length,count)
  assert.equal(f.db.get("SELECT count(*) n FROM workspace_tool_events WHERE name='edit'").n,count)
  assert.equal(f.text(),content(count))
  t.diagnostic(JSON.stringify({count,duplicates,compactions,wakeups:count*64,unique:runs.size}))
})
