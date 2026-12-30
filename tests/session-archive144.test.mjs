import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {archiveInbox} from '../plugin/inbox-archive.js'
import {listActivity,setSessionProgress} from '../plugin/session-activity.js'

const scope=f=>({session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId})
const info=f=>f.room.sessionInfo('main')
const badge=async(f,idle=true)=>(await listActivity(f.room,['main'],idle)).entries[0]
async function mark(f,anchor,op='archive'){
  const data=await info(f),entry={anchor,...data.inboxArchive[anchor]}
  return archiveInbox(f.room.group,{...scope(f),op,...op==='read'?{items:[entry]}:entry})
}
async function failed(f){
  const count=f.calls.length
  const run=await f.room.sessionPost('main',{text:'核对记录',target:f.a})
  await f.pending(count+1)
  await f.deliver(run,new Error('failed'))
  const anchor='r:'+run.run
  await mark(f,anchor)
  return {anchor,run}
}
async function turn(f,kind='completed',text='独立回答'){
  f.user('new'+f.events.length,'新的独立问题')
  assert.equal((await badge(f)).state,'running')
  await f.end(text,{kind})
  return badge(f)
}
const outcomes=[['completed','done'],['error','failed'],['blocked','failed'],['aborted','stopped']]

test('archive removes only the old failed mention, including after a later direct answer and restore',async t=>{
  const f=fixture(t)
  assert.equal((await turn(f)).state,'done')
  const {anchor,run}=await failed(f)
  assert.equal((await badge(f)).state,'idle')
  assert.equal(await badge(f,false),undefined)
  await setSessionProgress(f.room,{...scope(f),progress:'ongoing'})
  for(const [kind,state] of [...outcomes,...outcomes.slice().reverse()]){
    const row=await turn(f,kind)
    assert.equal(row.state,state)
    assert.equal(row.pending,undefined)
    assert.equal(row.items[0].name,'负责人')
    assert.equal(row.manualProgress,'ongoing')
    assert.doesNotMatch(JSON.stringify(row),/新的独立问题|独立回答|核对记录|side-/)
  }
  await mark(f,anchor,'restore')
  assert.equal((await badge(f)).state,'failed')
  assert.equal((await badge(f)).pending,1)
  await mark(f,anchor)
  assert.equal((await badge(f)).state,'done')
  assert.equal(f.db.detail(run.thread).status,'blocked')
  assert.equal(f.calls.length,1)
})

test('old or unrelated events cannot promote a hidden assignment to a leader result',async t=>{
  const f=fixture(t)
  const {run}=await failed(f)
  const cutoff=f.db.get('SELECT updated FROM threads WHERE id=?',run.thread).updated
  for(const [kind] of outcomes){
    for(const time of [cutoff-1,cutoff,undefined]){
      f.user('same','归档前的问题')
      f.events.at(-1).time=time
      await f.end('旧回复',{kind})
      assert.equal((await badge(f)).state,'idle')
    }
    f.log('turn/start')
    f.log('user/message',{source:{kind:'agentteams-group-result'}})
    await f.end('旧分工的汇总',{kind})
    assert.equal((await badge(f)).state,'idle')
  }
  for(const payload of [{content:[{type:'tool-call'},{type:'text',text:'工具'}]},
    {content:[{type:'text',text:'   '}]},{content:[]},{content:[{type:'text',text:'半条'}],interrupted:true}]){
    f.user('user','独立问题')
    f.log('assistant/message',{interrupted:payload.interrupted,message:{content:payload.content}})
    await f.end('')
    assert.equal((await badge(f)).state,'idle')
  }
  assert.equal((await turn(f)).state,'done')
  assert.equal((await turn(f,'completed','')).state,'idle')
})

test('multiple archived failures and a newly paused, resumed or stopped member keep the correct priority',async t=>{
  const f=fixture(t)
  for(let i=0;i<3;i++){
    await failed(f)
    assert.equal((await badge(f)).state,'idle')
    assert.equal((await turn(f)).state,'done')
  }
  const job=await f.room.sessionPost('main',{text:'新分工',target:f.b})
  await f.pending(4)
  assert.equal((await badge(f)).state,'running')
  await f.act(job,'pause')
  assert.equal((await badge(f)).state,'paused')
  await f.act(job,'continue')
  assert.equal((await badge(f)).state,'running')
  await f.act(job,'stop')
  await f.wait(job)
  assert.equal((await badge(f)).state,'stopped')
  assert.equal(f.calls.length,4)
})

test('archiving a mixed parallel question suppresses both member rows, not a newer direct answer',async t=>{
  const f=fixture(t)
  f.user('pair','同时执行')
  const [a,b]=await f.send([item('第一项'),item('第二项','乙')])
  await f.pending(2)
  await f.end('已委派')
  await f.deliver(a,'完成')
  assert.equal((await badge(f)).state,'running')
  await f.deliver(b,new Error('failed'))
  await f.end('有一项失败')
  await mark(f,'u:pair')
  assert.equal((await badge(f)).state,'idle')
  const row=await turn(f)
  assert.equal(row.state,'done')
  assert.deepEqual(row.items.map(x=>x.name),['负责人'])
  assert.equal(f.calls.length,2)
  // The archived failure is still in SQLite. While the native question
  // is loading after restart it must not become a new failure badge.
  const events=f.events.slice()
  await f.restart({dormant:true})
  f.ctx.sessionQuery.observeSession=async()=>({header:f.main.session.header,
    cursor:events.length-1,revision:'one',data:{readEvents:(a,b)=>events.slice(a,b)},[Symbol.dispose](){}})
  const sidebar=async()=>(await listActivity(f.room,['main'],true,true)).entries[0]
  const initial=await sidebar()
  assert.equal(initial.state,'checking')
  assert.deepEqual(initial.items,[])
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal((await sidebar()).state,'done')
  assert.equal(f.calls.length,2)
  assert.deepEqual(f.restores,[])
})

for(const op of ['archive','read'])test('a successful '+op+' keeps the delivery result until the next human turn',async t=>{
  const f=fixture(t)
  const text='珠穆朗玛峰在哪？',answer='珠穆朗玛峰位于中尼边境。'
  f.user('qa',text)
  const [job]=await f.send([item(text)])
  await f.pending(1)
  await f.end('已委派')
  await f.deliver(job,answer)
  assert.equal((await badge(f)).state,'summary')
  await f.end(answer)
  assert.equal((await badge(f)).state,'review')
  const res=await mark(f,'u:qa',op)
  if(op==='read')assert.deepEqual(res.updated,['u:qa'])
  assert.equal((await badge(f)).state,'done')
  assert.equal((await turn(f,'error','')).state,'failed')
  assert.equal((await turn(f,'aborted','')).state,'stopped')
  assert.equal((await turn(f)).state,'done')
  assert.equal(f.calls.length,1)
})

test('a new approval and a plan gate outrank archived history without granting anything',async t=>{
  const f=fixture(t)
  await failed(f)
  const job=await f.room.sessionPost('main',{text:'需要审批',target:f.b,approval:true})
  await f.wait(job)
  assert.equal((await badge(f)).state,'approval')
  assert.equal(f.calls.length,1)
  assert.equal(f.db.detail(job.thread).status,'approval')
  const g=fixture(t)
  await failed(g)
  const act=(op,p)=>g.room.group.workflow.act({...scope(g),op,confirmed:true,...p})
  const draft=await act('draft',{goal:'验收测试',tasks:[{id:'A',task:'核对记录',member:g.a}]})
  await act('confirm',{...draft,stepwise:true})
  await g.pending(2)
  const task=(await info(g)).workflows[0].tasks[0]
  await g.deliver(task,'核对完毕')
  await info(g)
  g.user('other','另一个问题')
  await g.end('单独答复')
  const state=await badge(g)
  assert.equal(state.state,'review')
  assert.equal(state.step,'1/1')
  assert.equal(g.calls.length,2)
})

for(const [kind,expected] of outcomes)test('cold archive + '+kind+' survives reload, paging and concurrent polling without waking the leader',async t=>{
  const f=fixture(t)
  await failed(f)
  f.user('fresh','核对数量')
  for(let i=0;i<1100;i++)f.log('step/start')
  await f.end('已处理',{kind})
  const events=f.events.slice()
  await f.restart({dormant:true})
  let reads=0,disposed=0,opens=0
  f.ctx.sessionQuery.observeSession=async id=>{
    opens++
    return {header:f.main.session.header,cursor:events.length-1,data:{readEvents:(a,b)=>{
      assert.ok(b-a<=512)
      reads++
      return events.slice(a,b)
    }},[Symbol.dispose](){disposed++}}
  }
  const now=Date.now()
  t.mock.method(Date,'now',()=>now)
  const result=await Promise.all(Array.from({length:16},()=>badge(f)))
  assert.ok(result.every(r=>r.state===expected))
  assert.equal(reads,3)
  for(let i=0;i<20;i++)assert.equal((await badge(f)).state,expected)
  assert.equal(reads,3)
  Date.now.mock.mockImplementation(()=>now+65000)
  assert.equal((await badge(f)).state,expected)
  assert.equal(reads,6)
  assert.equal(opens,disposed)
  assert.equal(f.calls.length,1)
  assert.deepEqual(f.restores,[])
})

test('a changed binding or incoming work defeats a late archived sidebar read',async t=>{
  const f=fixture(t)
  await failed(f)
  await turn(f)
  f.ctx.agents.delete('main')
  const started=Promise.withResolvers(),gate=Promise.withResolvers()
  const events=f.events.slice()
  f.ctx.sessionQuery.observeSession=async()=>({header:f.main.session.header,cursor:events.length-1,
    data:{readEvents:async()=>{started.resolve();await gate.promise;return events}},[Symbol.dispose](){}})
  const now=Date.now()
  t.mock.method(Date,'now',()=>now+65000)
  const read=badge(f)
  await started.promise
  f.ctx.agents.set('main',f.main)
  f.user('current','新的问题')
  gate.resolve()
  assert.equal((await read).state,'running')
  await f.end('',{kind:'error'})
  assert.equal((await badge(f)).state,'failed')
  f.db.sql('UPDATE workspace_bindings SET active=0')
  assert.equal(await badge(f),undefined)
  assert.deepEqual(f.restores,[])
})
