import {test} from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {listActivity,sessionActivity,summarizeActivity} from '../plugin/session-activity.js'

test('idle leader keeps its two parallel members visible, then summary and completion, with no transcript or wake',async t=>{
  const f=fixture(t)
  const list=()=>sessionActivity(f.room,['main','main','ordinary',...f.calls.map(c=>c.branch)]).entries
  assert.deepEqual(list(),[])
  f.user('one','private instruction')
  assert.equal(list()[0].state,'running')
  const [a,b]=await f.send([item('private A'),item('private B','乙')])
  await f.pending(2)
  await f.end('已派单')
  assert.equal(f.main.status,'idle')
  assert.equal(list().length,1)
  assert.equal(list()[0].count,2)
  assert.doesNotMatch(JSON.stringify(list()),/private|side-/)
  await f.deliver(a,'first')
  assert.deepEqual(list()[0].items.map(i=>i.state),['running','done'])
  f.ctx.agents.delete('main')
  assert.equal(list()[0].state,'running')
  assert.deepEqual(f.restores,[])
  f.ctx.agents.set('main',f.main)
  await f.deliver(b,'second')
  assert.equal(list()[0].state,'summary')
  await f.end('已汇总')
  assert.equal(list()[0].state,'done')
  assert.equal(list()[0].done,2)
  f.db.sql("UPDATE workspace_bindings SET active=0")
  assert.deepEqual(list(),[])
})

test('sidebar batch validates IDs and shows only the active turns or most recent finished turn',async t=>{
  const f=fixture(t)
  const info=()=>sessionActivity(f.room,['main']).entries[0]
  for(const input of [null,{},[1],[''],['x'.repeat(129)],Array(81).fill('main')])assert.throws(()=>sessionActivity(f.room,input))
  f.user('first','a')
  const [a]=await f.send([item('first')])
  await f.pending(1)
  await f.end('发出')
  f.user('second','b')
  const [b]=await f.send([item('second','乙')])
  await f.pending(2)
  await f.end('发出')
  await f.deliver(b,'second')
  await f.end('完成2')
  assert.equal(info().state,'running')
  assert.equal(info().items[0].name,'甲')
  f.db.sql("INSERT OR REPLACE INTO group_execution_logs VALUES(?,?,?)",a.run,'test',JSON.stringify({warning:90}))
  assert.equal(info().state,'alert')
  f.db.sql("UPDATE group_execution_logs SET data='{}' WHERE run=?",a.run)
  await f.deliver(a,'first')
  await f.end('完成1')
  assert.equal(info().total,1)
  assert.equal(info().items[0].name,'乙')
})

test('status priority, approvals, paused scope, retry, failed receipt, stopped and plan waits',()=>{
  const state=(r,w=[],leader)=>summarizeActivity(r.map(v=>typeof v==='string'?{status:v}:v),w,leader)?.state
  assert.equal(state([]),undefined)
  assert.equal(state(['queued']),'waiting')
  assert.equal(state(['running','approval']),'approval')
  assert.equal(state(['running','recovering']),'alert')
  assert.equal(state([{status:'running',retry:'waiting'}]),'alert')
  assert.equal(state([{status:'running',paused:true},'queued']),'paused')
  assert.equal(state(['interrupted']),'failed')
  assert.equal(state(['done','blocked']),'failed')
  assert.equal(state(['cancelled','done']),'stopped')
  assert.equal(state([{status:'done',dispatch:'failed'}]),'failed')
  assert.equal(state([{status:'done',dispatch:'pending',held:true}]),'paused')
  assert.equal(state([],[{draft:2}]),'approval')
  assert.equal(state([],[{state:'active',remaining:2}]),'waiting')
  assert.equal(state([],[{state:'active',mode:'hold'}]),'paused')
  assert.equal(state(['running'],[],'summary'),'running')
})

test('leader-only answer survives idle, unloading and cold sidebar read, never promoting a failed or empty turn',async t=>{
  const f=fixture(t)
  const badge=async()=>(await listActivity(f.room,['main'])).entries[0]
  assert.equal(await badge(),undefined)
  f.user('only','只需负责人回答')
  assert.equal((await badge()).state,'running')
  await f.end('已完成回答')
  assert.equal((await badge())?.state,'done')
  const events=f.events.slice()
  await f.restart({dormant:true})
  let disposed=0
  f.ctx.sessionQuery.observeSession=async id=>({header:{id},cursor:events.length-1,
    data:{readEvents:(a,b)=>events.slice(a,b)},[Symbol.dispose](){disposed++}})
  assert.equal((await badge())?.state,'done')
  assert.equal((await badge())?.state,'done')
  assert.equal(disposed,1)
  assert.deepEqual(f.restores,[])
  f.ctx.agents.set('main',f.main)
  for(const [kind,expected] of [['error','failed'],['blocked','failed'],['aborted','stopped'],['completed',undefined]]){
    f.user(kind,'再问一次')
    await f.end('',{kind})
    assert.equal((await badge())?.state,expected)
  }
})

test('cold terminal read retries a short failure and streams past a page without crossing turns',async t=>{
  const f=fixture(t)
  f.user('only','请核对')
  for(let i=0;i<1540;i++)f.log('step/start')
  await f.end('核对完毕')
  const events=f.events.slice()
  await f.restart({dormant:true})
  let calls=0,reads=0,disposed=0
  f.ctx.sessionQuery.observeSession=async id=>{
    if(!calls++)throw Error('transient')
    return {header:{id},cursor:events.length-1,data:{readEvents:(a,b)=>{
      reads++;assert.ok(b-a<=512);return events.slice(a,b)
    }},[Symbol.dispose](){disposed++}}
  }
  const now=Date.now()
  t.mock.method(Date,'now',()=>now)
  const badge=async()=>(await listActivity(f.room,['main'])).entries[0]?.state
  assert.equal(await badge(),undefined)
  Date.now.mock.mockImplementation(()=>now+5050)
  assert.equal(await badge(),'done')
  assert.equal(reads,4)
  events.push({type:'turn/start'},...events.slice(-520))
  Date.now.mock.mockImplementation(()=>now+70000)
  assert.equal(await badge(),undefined)
  assert.equal(disposed,2)
  assert.equal(f.restores.length,0)
})

test('80 cold leader sessions all get a slot, two observers maximum, no recurring starvation',async t=>{
  const f=fixture(t)
  const ids=Array.from({length:80},(_,i)=>'cold'+i)
  const ws=f.ctx.workspaceRegistry.get()
  for(const id of ids){
    ws.sessionIds.push(id)
    f.room.workspace.usePreset({id,header:{...f.main.session.header,id},snapshotEvents:()=>[]},f.team)
  }
  f.user('only','完成答复')
  await f.end('核对完毕')
  const events=f.events.slice()
  let live=0,peak=0,now=Date.now()
  t.mock.method(Date,'now',()=>now)
  f.ctx.sessionQuery.observeSession=async id=>{
    peak=Math.max(peak,++live)
    await Promise.resolve()
    return {header:{id},cursor:events.length-1,data:{readEvents:(a,b)=>events.slice(a,b)},[Symbol.dispose](){live--}}
  }
  for(let i=0;i<49;i++){
    const {entries}=await listActivity(f.room,ids)
    assert.equal(entries.filter(r=>r.state==='done').length,Math.min(80,(i+1)*10))
    assert.equal(live,0)
    now+=5050
  }
  assert.equal(peak,2)
  assert.deepEqual(f.restores,[])
})
