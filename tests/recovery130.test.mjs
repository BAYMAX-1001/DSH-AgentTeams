import assert from 'node:assert/strict'
import test from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {Notice} from '../plugin/store.js'
import {toolEvents} from '../plugin/task-evidence.js'
import {resumeBlocker} from '../plugin/group-resume.js'
import {permissionView} from '../plugin/policy.js'
import {agentPresetId} from '../plugin/presets.js'

const day=86400000
const job=call=>({run:call.task.run,thread:call.task.id})
const proof=call=>({sessionId:call.branch,requestId:call.request,endSeq:16,reason:'NETWORK',steps:0,tools:0})
const collect=call=>({text:'已核实订单导出',provider:call.member.provider,model:call.member.model,sessionId:call.branch})
async function workflow(t,action='核对订单导出记录'){
  const f=fixture(t)
  f.user('A','核实订单导出，复核后提交结论')
  const d=await f.call('group_plan',{op:'draft',goal:'核对订单导出',tasks:[
    {id:'a',member:'甲',task:action},
    {id:'b',member:'乙',task:'复核排查结论',after:['a']}
  ]})
  await f.end('已安排')
  if(d.state==='draft')await f.room.group.workflow.act({...d,session:'main',team:f.team,
    bindingId:f.room.workspace.route('main').bindingId,op:'confirm',confirmed:true})
  await f.pending(1)
  return f
}
async function untilCalls(f,count){
  for(let n=0;n<200&&f.calls.length<count;n++)await delay(20)
  assert.equal(f.calls.length,count)
}
function logTool(f,call,name,complete){
  const recorder=toolEvents(f.db),exec={name,arguments:{command:'PRIVATE-COMMAND'}}
  recorder.begin(exec,{project:{kind:'team'},thread:call.task.id,agent:call.member.id})
  if(complete)recorder.end(exec,false)
}

test('130 across a day boundary collect a verified read-only plan step once, then release one successor',async t=>{
  const f=await workflow(t),first=f.calls[0]
  let inspected=0
  f.db.sql('UPDATE work_times SET started=started-? WHERE run=?',day,first.task.run)
  f.flow.runtime.inspectRequest=async(task,actor,signal,request)=>{
    assert.equal(request,first.request)
    assert.equal(task.run,first.task.run)
    inspected++
    return collect(first)
  }
  await f.restart()
  assert.equal((await f.wait(job(first))).status,'done')
  await Promise.all([f.room.group.workflow.recover(),f.room.group.workflow.recover()])
  await untilCalls(f,2)
  assert.equal(inspected,1)
  assert.equal(f.calls[1].member.id,f.b)
  assert.match(f.calls[1].prompt,/已核实订单导出/)
  await f.deliver(job(f.calls[1]),'复核完成')
  await f.restart()
  const plan=(await f.room.sessionInfo('main')).workflows[0]
  assert.equal(plan.state,'done')
  assert.equal(f.calls.length,2)
  assert.equal(inspected,1)
})

test('130 an interrupted read-only plan step continues on its existing run and branch, never rerunning the earlier call',async t=>{
  const f=await workflow(t),first=f.calls[0]
  logTool(f,first,'grep',true)
  first.output.resolve(Object.assign(new Notice('网络中断'),{resume:{...proof(first),tools:1,steps:1}}))
  await untilCalls(f,2)
  const second=f.calls[1]
  assert.equal(second.branch,first.branch)
  assert.equal(second.task.run,first.task.run)
  assert.notEqual(second.request,first.request)
  const agent={session:{id:second.branch,header:{origin:'side',parentSession:'main',agentPreset:agentPresetId(f.a)}}}
  const check=tool=>permissionView(f.ctx,f.db,agent,{tool}).checks[0]
  assert.equal(check('group_history').permitted,true)
  for(const tool of ['pwsh','write','web_fetch','group_send'])
    assert.match(check(tool).reason,/只读检查点/)
  second.output.resolve('仅第一页。')
  await f.wait(job(first))
  await untilCalls(f,3)
  assert.equal(f.calls[2].member.id,f.b)
  assert.equal(f.db.get('SELECT count(*) n FROM workspace_tool_events WHERE run=?',first.task.run).n,1)
  assert.equal(f.db.get("SELECT count(*) n FROM group_workflow_runs WHERE node='a'").n,1)
})

test('130 neither uncertain commands nor mutating plan stages can be automatically replayed',async t=>{
  for(const kind of ['unknown','done','write','changed']){
    const f=await workflow(t,kind==='write'?'修改订单导出逻辑':'检查订单记录')
    const first=f.calls[0]
    if(kind==='changed')f.db.save({...f.db.profiles().find(p=>p.id===f.a),model:'乙'},f.models)
    if(['done','unknown'].includes(kind))logTool(f,first,'pwsh',kind==='done')
    const blocked=resumeBlocker(f.room.group.control,first.task,first.member,
      {attempt:1,request:first.request},proof(first))
    assert.equal(blocked,{unknown:'unconfirmed',done:'sideEffects',write:'scope',changed:'identity'}[kind])
    let inspected=0
    f.flow.runtime.inspectRequest=async()=>{inspected++;return collect(first)}
    await f.restart()
    await f.room.group.workflow.recover()
    assert.equal(inspected,0)
    assert.equal((await f.wait(job(first))).status,'interrupted')
    assert.equal(f.calls.length,1)
    assert.doesNotMatch(JSON.stringify(await f.room.sessionInfo('main')),/PRIVATE-COMMAND/)
  }
})

test('130 an independent host call marker prevents a leader retry when the tool log is missing',async t=>{
  const f=fixture(t)
  f.user('A','核实记录。')
  const [r]=await f.send([item('核对订单记录')])
  await f.pending(1)
  await f.end('已派发')
  await f.deliver(r,Object.assign(new Notice('TIMEOUT'),{calledTools:true}))
  const result=parse(f.notices.at(-1)).results[0]
  assert.deepEqual(result.actions,['ask'])
  await assert.rejects(f.call('group_review',{decisions:[{action:'retry',run:r.run,reason:'连接超时'}]}))
  assert.equal(f.calls.length,1)
})

test('130 a successful read cannot conceal a later unrecorded command in the same attempt',async t=>{
  const f=fixture(t)
  const r=await f.room.sessionPost('main',{text:'核对订单',target:f.a})
  await f.pending(1)
  logTool(f,f.calls[0],'grep',true)
  await f.deliver(r,Object.assign(new Notice('NETWORK'),{calledTools:true,unconfirmedTools:true}))
  await f.restart()
  const p=(await f.room.sessionInfo('main')).projects.find(p=>p.run===r.run)
  assert.equal(p.execution.monitor.checkpoint.blocked,'unconfirmed')
  assert.equal(p.receipt.recovery.allowed,false)
  assert.ok(!p.receipt.actions.includes('remaining'))
  assert.equal(f.calls.length,1)
})

test('130 a model change during a continuation cannot publish a stale result to the next node',async t=>{
  const f=await workflow(t),first=f.calls[0]
  first.output.resolve(Object.assign(new Notice('NETWORK'),{resume:proof(first)}))
  await untilCalls(f,2)
  f.db.save({...f.db.profiles().find(p=>p.id===f.a),model:'乙'},f.models)
  f.calls[1].output.resolve('不应沿用的结果。')
  const d=await f.wait(job(first))
  assert.equal(d.status,'blocked')
  assert.equal(d.messages.filter(m=>m.kind==='reply').length,0)
  await f.room.group.workflow.recover()
  assert.equal(f.calls.length,2)
})

test('130 reverse-order parallel replies across restart produce one correctly attributed receipt',async t=>{
  const f=fixture(t)
  f.user('A','核对两个区的订单')
  const [a,b]=await f.send([item('核对北区订单','甲'),item('核对南区订单','乙')])
  await f.pending(2)
  await f.end('已派发')
  await f.deliver(b,'南区共 25 单。')
  assert.equal(f.notices.length,0)
  let inspections=0
  f.flow.runtime.inspectRequest=async task=>{
    inspections++
    assert.equal(task.run,a.run)
    return {...collect(f.calls.find(c=>c.task.run===a.run)),text:'北区共 38 单。'}
  }
  await f.restart()
  await f.wait(a)
  assert.equal(inspections,1)
  assert.equal(f.notices.length,1)
  const results=parse(f.notices[0]).results
  assert.equal(results.length,2)
  assert.match(JSON.stringify(results.find(r=>r.run===a.run)),/北区共 38 单/)
  assert.match(JSON.stringify(results.find(r=>r.run===b.run)),/南区共 25 单/)
  await f.end('核对完成。')
  await f.restart()
  assert.equal(f.calls.length,2)
  assert.equal(inspections,1)
  assert.equal(f.notices.length,1)
})

test('130 a crash after committing a reply reuses the original slot and preserves final approval',async t=>{
  for(const scenario of ['same','approval','different','unconfirmed']){
    const f=fixture(t,{approval:scenario==='approval'})
    const r=await f.room.sessionPost('main',{text:'核对原记录',target:f.a})
    if(scenario==='approval'){
      await f.wait(r)
      f.flow.approve(r.thread,r.run,'plan',true)
    }
    await f.pending(1)
    const {payload}=f.db.get('SELECT payload FROM jobs WHERE run=?',r.run)
    await f.deliver(r,'结果已核对。')
    // Reconstruct the commit window between Flow.ask and the thread close.
    f.db.sql("UPDATE threads SET status='recovering' WHERE id=?",r.thread)
    f.db.sql('UPDATE jobs SET payload=?,auto=1,waiting=NULL WHERE run=?',payload,r.run)
    if(scenario==='different')f.db.sql("UPDATE stages SET result='其他内容' WHERE run=?",r.run)
    if(scenario==='unconfirmed')f.db.sql('UPDATE group_deliveries SET accepted=NULL WHERE run=?',r.run)
    await f.flow.recover()
    const d=await f.wait(r)
    assert.equal(d.status,{same:'done',approval:'approval',different:'interrupted',unconfirmed:'interrupted'}[scenario])
    if(scenario==='approval')assert.equal(d.waiting.slot,'final')
    assert.equal(d.messages.filter(m=>m.kind==='reply').length,1)
    assert.equal(f.calls.length,1)
  }
})
