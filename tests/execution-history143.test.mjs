import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {dispatch,handler} from '../plugin/index.js'
import {Notice} from '../plugin/store.js'
import {toolEvents} from '../plugin/task-evidence.js'
import {fixture,item} from './dispatch-fixture.mjs'

function read(f,{run,thread},extra={}){
  return dispatch(f.db,f.flow,f.flow.runtime,{action:'groupExecutionLog',session:'main',team:f.team,
    bindingId:f.room.workspace.route('main')?.bindingId,run,thread,...extra},{team:f.room})
}
async function start(t){
  const f=fixture(t)
  f.db.save({...f.db.profiles().find(p=>p.id===f.a),retries:1},f.models)
  const job=await f.room.sessionPost('main',{text:'PRIVATE-QUESTION',target:f.a})
  await f.pending(1)
  const log=f.room.group.monitor.log,active={run:job.run,request:f.calls[0].request}
  return {f,job,log,active}
}
async function collect(f,job,page){
  const events=page.events.slice()
  while(page.before!=null){
    const before=page.before
    page=await read(f,job,{before})
    assert.ok(page.events.length<=50&&page.events.length>0)
    assert.ok(!page.before||page.before<before)
    events.push(...page.events)
  }
  return events
}
function burst(log,active,n){
  for(let i=0;i<n;i++)log.event(active,i%2?'assistant/message':'step/start',1700000000000+Math.floor(i/2))
}

test('2,400 events page by insertion order across overflow, live arrivals and restart without growing snapshots',async t=>{
  const {f,job,active,log}=await start(t)
  const initial=await read(f,job)
  assert.equal(initial.events[0].label,'开始计时')
  burst(log,active,60)
  const inline=await read(f,job)
  assert.equal(inline.events.length,50)
  assert.equal(f.db.get('SELECT count(*) n FROM group_execution_events').n,0)
  burst(log,active,2340)
  const prior=await collect(f,job,inline)
  assert.equal(prior.length,inline.total)
  assert.deepEqual(prior.slice(60),initial.events)
  const page=await read(f,job)
  assert.equal(page.total,initial.total+2400)
  assert.equal(page.truncated,false)
  assert.equal(page.events.length,50)
  burst(log,active,20)
  const events=await collect(f,job,page)
  assert.equal(events.length,page.total)
  assert.deepEqual(events.slice(-prior.length),prior)
  for(const [i,e] of events.slice(0,2340).reverse().entries()){
    assert.equal(e.at,1700000000000+Math.floor(i/2))
    assert.equal(e.label,i%2?'模型已响应':'准备下一步')
  }
  await f.deliver(job,'PRIVATE-REPLY')
  const snapshot=(await f.room.sessionInfo('main')).projects[0].execution.monitor
  assert.equal(snapshot.events.length,64)
  assert.equal(snapshot.truncated,true)
  assert.equal(snapshot.history,undefined)
  const completed=await read(f,job)
  assert.equal(completed.total,page.total+21)
  assert.equal(completed.events[0].label,'收到交付')
  await f.restart()
  assert.deepEqual(await read(f,job),completed)
  assert.equal(f.calls.length,1)
  f.db.sql('DELETE FROM group_execution_logs WHERE run=?',job.run)
  assert.equal(f.db.get('SELECT count(*) n FROM group_execution_events').n,0)
  assert.deepEqual(await read(f,job),{events:[],before:null,total:0,truncated:false})
})

test('old clipped logs report missing events before and after migration and rollback atomically inside outer transactions',async t=>{
  const {f,job,active,log}=await start(t)
  burst(log,active,63)
  const legacy=log.read(job.run)
  assert.equal(legacy.events.length,64)
  legacy.truncated=true
  legacy.events[0].arguments='PRIVATE-ARG'
  f.db.sql('UPDATE group_execution_logs SET data=? WHERE run=?',JSON.stringify(legacy),job.run)
  const before=await read(f,job)
  assert.equal(before.truncated,true)
  const original=await collect(f,job,before)
  assert.doesNotMatch(JSON.stringify(original),/PRIVATE/)
  f.db.tx(()=>{
    f.db.db.exec("CREATE TEMP TRIGGER abort_archive BEFORE INSERT ON group_execution_events BEGIN SELECT RAISE(ABORT,'abort test'); END")
    assert.throws(()=>log.event(active,'turn/end',Date.now()),/abort test/)
    f.db.db.exec('DROP TRIGGER abort_archive')
  })
  assert.deepEqual(await read(f,job),before)
  assert.equal(f.db.get('SELECT count(*) n FROM group_execution_events').n,0)
  await f.deliver(job,'PRIVATE-REPLY')
  const after=await read(f,job)
  assert.equal(after.truncated,true)
  assert.equal(after.total,65)
  assert.deepEqual((await collect(f,job,after)).slice(1),original)
  assert.doesNotMatch(JSON.stringify(f.db.all('SELECT * FROM group_execution_events')),/PRIVATE/)
})

test('verified automatic retry preserves both attempts, elapsed time and failure boundary without raw inputs',async t=>{
  const {f,job,log,active}=await start(t)
  burst(log,active,100)
  const {branch,request,output}=f.calls[0]
  const op={name:'grep',arguments:{query:'PRIVATE-QUERY'}}
  const trace=toolEvents(f.db)
  trace.begin(op,{project:{kind:'team'},thread:job.thread,agent:f.a})
  trace.end(op,false)
  output.resolve(Object.assign(new Notice('PRIVATE-ERROR'),{resume:{sessionId:branch,requestId:request,
    endSeq:10,reason:'STREAM_CLOSED',steps:1,tools:1}}))
  const end=Date.now()+5000
  while(f.calls.length<2&&Date.now()<end)await delay(20)
  assert.equal(f.calls.length,2)
  const current={run:job.run,request:f.calls[1].request}
  log.stream(current,{type:'start',attemptId:1})
  log.stream(current,{type:'chunk',attemptId:1,index:0,chunk:{type:'reasoning-delta',text:'PRIVATE-REASONING'}})
  const mid=await read(f,job)
  log.event(active,'turn/end',Date.now())
  assert.deepEqual(await read(f,job),mid)
  burst(log,current,82)
  f.calls[1].output.resolve(new Notice('PRIVATE-FAILURE'))
  await f.wait(job)
  const page=await read(f,job)
  assert.equal(page.truncated,false)
  const events=await collect(f,job,page)
  assert.deepEqual(events.filter(e=>e.label==='开始计时').map(e=>e.attempt),[2,1])
  assert.equal(events[0].label,'执行结束，未完成')
  assert.equal(events[0].level,'danger')
  assert.equal(events.find(e=>e.label==='已核对检查点').attempt,1)
  assert.ok(events.find(e=>e.label==='操作完成'&&e.detail==='检索内容').elapsedMs>=0)
  assert.doesNotMatch(JSON.stringify([events,f.db.all('SELECT * FROM group_execution_events')]),/PRIVATE|side-|requestId/)
})

test('each page rechecks owner, current binding, team, job, thread and deleted message without opening a snapshot',async t=>{
  const {f,job,log,active}=await start(t)
  burst(log,active,90)
  await f.deliver(job,'交付')
  const other=await f.room.sessionPost('other',{target:f.b,text:'其他会话'})
  await f.pending(2)
  await f.deliver(other,'已交付')
  t.mock.method(f.room,'sessionInfo',assert.fail)
  const {before}=await read(f,job)
  for(const extra of [{bindingId:'unknown'},{team:f.a},{thread:other.thread},{run:other.run,thread:other.thread},
    {session:'other',bindingId:f.room.workspace.route('other').bindingId},{run:'missing'},{thread:undefined},
    {before:-1},{before:1.1},{before:99999},{before:'5'}])
    await assert.rejects(read(f,job,{before,...extra}),Notice)
  let status
  await handler(assert.fail)({}, {writeHead:code=>status=code,end(){}},{principal:{kind:'member'}})
  assert.equal(status,403)
  f.db.sql('UPDATE threads SET owner=? WHERE id=?',f.a,job.thread)
  await assert.rejects(read(f,job,{before}),Notice)
  f.db.sql('UPDATE threads SET owner=? WHERE id=?',f.team,job.thread)
  assert.ok((await read(f,job,{before})).events.length)
  f.db.sql(`INSERT INTO group_marks SELECT 'main','m:'||seq,1,'{"deleted":true}' FROM messages
    WHERE thread=? AND json_extract(data,'$.kind')='user'`,job.thread)
  await assert.rejects(read(f,job,{before}),Notice)
})

test('withdrawal of the native dispatch source also hides its child log',async t=>{
  const f=fixture(t)
  f.user('original','检查资料')
  const [job]=await f.send([item('查资料')])
  await f.pending(1)
  assert.ok((await read(f,job)).total)
  f.db.sql('INSERT INTO group_marks VALUES(?,?,?,?)','main','u:original',1,JSON.stringify({deleted:true}))
  await assert.rejects(read(f,job),Notice)
})

test('failed acceptance shows the delivery log only within its original plan while the reply remains visible',async t=>{
  const f=fixture(t)
  f.user('check','核对文档')
  const plan=await f.call('group_plan',{op:'draft',goal:'核对文档',tasks:[
    {id:'a',task:'核对文档',member:'甲',kind:'verify',acceptance:['文档可读']} ]})
  const [job]=f.room.group.workflow.runs(plan.id)
  await f.pending(1)
  await f.deliver(job,'验收1：未通过 | PRIVATE-REASON')
  assert.equal(f.room.group.quality.result(job.run).status,'failed')
  const page=await read(f,job)
  assert.equal(page.events[0].label,'收到交付')
  assert.doesNotMatch(JSON.stringify(page),/PRIVATE/)
  f.db.sql('UPDATE group_workflows SET binding=? WHERE id=?','other',plan.id)
  await assert.rejects(read(f,job),Notice)
  f.db.sql('UPDATE group_workflows SET binding=? WHERE id=?',f.room.workspace.route('main').bindingId,plan.id)
  assert.deepEqual(await read(f,job),page)
  const reply=f.room.group.quality.reply(job.run,'main')
  await f.room.group.mark({session:'main',bindingId:f.room.workspace.route('main').bindingId,
    team:f.team,key:'m:'+reply.seq,version:0,op:'delete',confirmed:true})
  await assert.rejects(read(f,job),Notice)
  assert.equal(f.calls.length,1)
})
