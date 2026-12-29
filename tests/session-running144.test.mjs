import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {fixture} from './dispatch-fixture.mjs'
import {listActivity,sessionActivity} from '../plugin/session-activity.js'
import {toolEvents} from '../plugin/task-evidence.js'

async function parallel(f){
  const w=f.room.group.workflow
  const act=(op,p)=>w.act({session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,
    confirmed:true,op,...p})
  const draft=await act('draft',{goal:'核对样本',tasks:[
    {id:'A',member:f.a,phase:'one',task:'核对甲组'},
    {id:'B',member:f.b,phase:'one',task:'核对乙组'},
    {id:'C',member:f.a,phase:'two',task:'汇总',after:['A','B']}]})
  await act('confirm',{...draft,stepwise:true})
  return w.runs(draft.id)
}

// Feed branch events through the same receipt, stream and tool handlers as DSH.
function branch(f,{run,thread}){
  const {branch:id,request,member}=f.calls.find(c=>c.task.run===run)
  const monitor=f.room.group.monitor,trace=toolEvents(f.db)
  const session={id,header:{id,origin:'side',parentSession:'main'}}
  let seq=0,attemptId=0
  const emit=(type,data={})=>monitor.observe(session,{type,data,seq:++seq})
  const frame=event=>monitor.stream({agent:{session},frame:{attemptId,...event}})
  emit('user/message',{source:{rpcId:request}})
  return {
    emit,
    start(){emit('step/start');emit('request/header');attemptId++;frame({type:'start'})},
    stream(){frame({type:'chunk',index:0,chunk:{type:'text-delta',text:'PRIVATE'}})},
    read(){
      emit('assistant/message')
      const op={name:'read',arguments:{file_path:'PRIVATE'}}
      trace.begin(op,{project:{kind:'team'},thread,agent:member.id})
      return ()=>trace.end(op,false)
    }
  }
}

// The cache is room-scoped. A separate view of the same DB always exercises
// the cold projection without restarting or interrupting the running members.
const cold=f=>sessionActivity(Object.create(f.room),['main']).entries[0]
const badge=async f=>(await listActivity(f.room,['main'])).entries[0]
async function check(f,state){
  assert.equal(cold(f).state,state)
  await f.room.sessionInfo('main')
  const row=await badge(f)
  assert.equal(row.state,state)
  return row
}

for(const legacy of [false,true])test((legacy?'multi-mention relay':'stepwise plan')+
  ' keeps the sidebar stable across overlapping requests, streams and tools',async t=>{
  const f=fixture(t,{extras:['丙']})
  const [first,second,last]=legacy?(await f.room.sessionPost('main',{text:'@甲 @乙 各自核对，然后 @丙 汇总'})).steps:
    await parallel(f)
  await f.pending(2)
  const a=branch(f,first),b=branch(f,second)
  const source=readFileSync(new URL('../frontend/sessions/activity.js',import.meta.url),'utf8')
  const ui=runInNewContext(source+';({watchActivity56,pollActivity56,mountedActivity144,badge56})',{
    document:Object.assign(new EventTarget(),{hidden:true}),setTimeout,clearTimeout,AbortController,iconPaths:{},
    h:(_,props,...children)=>children.at(-1),api:(_,body)=>listActivity(f.room,body.sessions,body.includeIdle)
  })
  let row,refreshes=0
  t.after(ui.watchActivity56('main',value=>{row=value}))
  ui.mountedActivity144.add(()=>refreshes++)
  const poll=async waits=>{
    await ui.pollActivity56()
    assert.equal(row.state,'running')
    assert.equal(row.count,2)
    assert.equal(ui.badge56(row),legacy?'运行中 2':'运行中 1/2')
    assert.equal(row.items.filter(i=>i.detail==='等待模型响应').length,waits)
    assert.deepEqual(cold(f),row)
    assert.doesNotMatch(JSON.stringify(row),/PRIVATE|side-|核对甲组/)
  }
  for(let i=0;i<32;i++){
    if(i%4===0)await f.room.sessionInfo('main')
    const [left,right]=i%2?[a,b]:[b,a]
    left.start();right.start()
    await poll(2)
    left.stream()
    await poll(1)
    const finish=left.read()
    right.stream()
    await poll(0)
    finish()
    await poll(0)
  }
  assert.equal(refreshes,0,'detail updates must not trigger a full room refresh')
  assert.deepEqual(f.restores,[])
  await f.deliver(second,'乙组已完成')
  a.start()
  assert.equal((await check(f,'running')).count,1)
  await f.deliver(first,'甲组已完成')
  if(!legacy){
    assert.equal((await check(f,'review')).step,'1/2')
    assert.equal(f.calls.length,2)
    return
  }
  await f.pending(3)
  branch(f,last).start()
  assert.equal((await check(f,'running')).done,2)
  await f.deliver(last,'汇总已完成')
  assert.equal((await check(f,'done')).done,3)
  const single=await f.room.sessionPost('main',{text:'@甲 单独核对'})
  await f.pending(4)
  branch(f,single).start()
  assert.equal((await check(f,'waiting')).items[0].detail,'等待模型响应')
})

test('unaccepted work, individual pauses and retry backoff remain visible during parallel inference',async t=>{
  const f=fixture(t)
  const receipt=t.mock.method(f.room.group.control,'received',()=>{})
  const [first,second]=await parallel(f)
  await f.pending(2)
  receipt.mock.restore()
  assert.ok((await check(f,'waiting')).items.every(item=>item.detail==='等待接单'))
  const a=branch(f,first)
  a.start()
  assert.equal((await check(f,'running')).count,1)
  branch(f,second).start()
  a.emit('llm/retry',{retry:1})
  assert.equal((await check(f,'alert')).items[0].detail,'等待重试')
  a.emit('llm/retry-started',{retry:1})
  assert.equal((await check(f,'running')).count,2)
  a.start()
  await f.act(second,'pause')
  assert.equal((await check(f,'running')).count,1)
  await f.act(first,'pause')
  await check(f,'paused')
  await f.act(first,'continue')
  assert.equal((await check(f,'running')).count,1)
})

test('plan and final approvals outrank active siblings until the phase reaches review',async t=>{
  const f=fixture(t,{approval:true})
  const [first,second]=await parallel(f)
  for(const r of [first,second])await f.wait(r)
  const approve=(r,slot)=>f.flow.approve(r.thread,r.run,slot,true)
  await check(f,'approval')
  for(const [i,r] of [first,second].entries()){
    approve(r,'plan')
    await f.pending(i+1)
    branch(f,r).start()
    assert.equal((await check(f,i?'running':'approval')).pending||0,i?0:1)
  }
  for(const [i,r] of [first,second].entries()){
    await f.deliver(r,'核对完成')
    assert.equal((await check(f,'approval')).pending,1)
    approve(r,'final')
    await f.wait(r)
    await check(f,i?'review':'running')
  }
})
