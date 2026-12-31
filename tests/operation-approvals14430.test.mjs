import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {installPolicy,workToolDenial} from '../plugin/policy.js'
import {AGENT_PRESET_PREFIX} from '../plugin/state.js'
import {setImmediate as tick} from 'node:timers/promises'

const labels=['本次允许','本会话默认允许，之后不再提醒','本团队默认允许，之后不再提醒','拒绝']
const batch='提交代码并推送，发布到生产环境，外发给客户'
const release='发布到生产环境'
const input=(f,id='a',text='修复订单')=>{
  f.user(id,text)
  observeTeamInput(f.room.group,f.main.session,f.events.at(-1).data,{warn:assert.fail})
}
const answer=(questions,choice,env=0)=>({answers:questions.map((q,i)=>({id:q.id,selected:[q.options[i?env:choice].label]}))})
function setup(t,choice=0){
  const f=fixture(t)
  f.asks=[]
  f.ctx.get=name=>name==='userQuestions'?{ask:async({agent,questions,signal})=>{
    assert.equal(agent,f.ctx.agents.get(agent.id))
    assert(!agent.session.header.origin)
    assert(!signal.aborted)
    assert.deepEqual(questions[0].options.map(o=>o.label),labels)
    f.asks.push(questions)
    return typeof choice==='function'?choice(questions,signal):answer(questions,choice)
  }}:undefined
  return f
}
const guard=(f,name,args={},call=f.calls[0],consume=false)=>{
  const {branch:id,member}=call
  const agent={session:{id,header:{id,parentSession:'main',origin:'side',agentPreset:AGENT_PRESET_PREFIX+member.id}}}
  let issue
  return workToolDenial(f.room.group.control,{run:call.task.run,agent:member.id,project:{kind:'team'}},
    {name,agent,arguments:args},record=>{issue=record})||consume&&issue?.()||undefined
}
const plan=async f=>{
  const draft=await f.call('group_plan',{op:'draft',goal:'处理订单',tasks:[
    {id:'one',member:'甲',task:'提交代码并推送',after:[]},
    {id:'two',member:'乙',task:'发布到生产环境，外发给客户',after:['one']}
  ]})
  assert.equal(draft.state,'active')
  await f.end('已安排')
  await tick()
}
test('144.30 one native choice for a parallel batch, single use, actual environment enforced',async t=>{
  const f=setup(t)
  input(f)
  const result=await f.send([item('提交代码并推送'),item('发布到生产环境，外发给客户','乙')])
  assert.equal(f.asks.length,1,JSON.stringify(result))
  assert.equal(f.asks[0].length,1)
  assert.equal(f.asks[0][0].question,'该操作涉及“提交、推送、发布、外发”，是否允许？')
  await f.pending(2)
  assert.equal(guard(f,'git_commit',{},f.calls[0],true),undefined)
  assert.match(guard(f,'git_commit',{},f.calls[0],true),/重复/)
  assert.match(guard(f,'deploy',{env:'test'},f.calls[1]),/不符/)
  assert.equal(guard(f,'deploy',{env:'prod'},f.calls[1],true),undefined)
  assert.match(guard(f,'deploy',{env:'prod'},f.calls[1],true),/重复/)
})
test('144.30 a single question set collects a missing environment',async t=>{
  const f=setup(t)
  input(f)
  await f.send([item('发布订单')])
  assert.equal(f.asks[0].length,2)
  await f.pending(1)
  assert.equal(guard(f,'deploy',{env:'test'}),undefined)
  assert.match(guard(f,'deploy',{env:'production'}),/不符/)
})
test('144.30 plan steps with dependencies share one approval and are not dispatched twice',async t=>{
  const f=setup(t)
  input(f)
  await plan(f)
  assert.equal(f.asks.length,1)
  assert.match(f.asks[0][0].question,/提交、推送、发布、外发/)
  await f.pending(1)
  const {task}=f.calls[0]
  await f.deliver({thread:task.id,run:task.run},'代码提交推送已完成')
  await Promise.all(Array.from({length:20},()=>f.room.group.workflow.recover()))
  await f.pending(2)
  assert.equal(f.asks.length,1)
  assert.equal(guard(f,'deploy',{env:'production'},f.calls[1]),undefined)
})
test('144.30 native refusal blocks every item and cannot be replayed',async t=>{
  const f=setup(t,3)
  input(f)
  for(let n=0;n<2;n++)await assert.rejects(f.send([item(batch)]),/拒绝/)
  assert.equal(f.asks.length,1)
  assert.equal(f.calls.length,0)
})
test('144.30 leader tool uses the real guard, probes never approve, approval cannot be spent twice',async t=>{
  const f=setup(t)
  installPolicy(f.ctx,f.db,f.flow.health)
  input(f)
  const exec={agent:f.main,name:'deploy',arguments:{env:'production'},callId:'deploy1',signal:new AbortController().signal}
  assert.ok(f.hooks.guard(exec))
  assert.equal(f.asks.length,0)
  const decision=await f.hooks['tools/pre-execute'](exec,async()=>({kind:'allow'}))
  assert.equal(decision.kind,'allow',decision.reason)
  assert.equal(f.asks.length,1)
  assert.equal(f.hooks.guard(exec),undefined)
  assert.match(f.hooks.guard(exec),/重复/)
})

const binding=(f,id='main')=>f.room.workspace.route(id)
function defaults(f,id='main'){
  const r=binding(f,id)
  return f.room.group.instructions.approvals.defaults(r,f.db.snapshot(f.team,id,r.bindingId))
}
function revoke(f,list,entry){
  const r=binding(f)
  return f.room.group.instructions.approvals.revoke({session:r.session,bindingId:r.bindingId,team:f.team,
    version:list.version,id:entry.id,confirmed:true})
}
for(const choice of [0,1,2])test('144.30 default scope and restart · '+labels[choice],async t=>{
  const f=setup(t,choice)
  input(f)
  await f.send([item(release)])
  await f.pending(1)
  const {task}=f.calls[0]
  await f.deliver({run:task.run,thread:task.id},'已完成。')
  await f.end('完成')
  await f.restart()
  assert.equal(defaults(f).entries.length,choice?1:0)
  assert.equal(defaults(f,'other').entries.length,choice===2?1:0)
  input(f,'b','修复另一个问题')
  await f.send([item(release,'乙')])
  await f.pending(2)
  assert.equal(f.asks.length,choice?1:2)
  assert.equal(guard(f,'deploy',{env:'production'},f.calls[1]),undefined)
  if(choice){
    const list=defaults(f)
    revoke(f,list,list.entries[0])
    assert.throws(()=>revoke(f,list,list.entries[0]))
    assert.match(guard(f,'deploy',{env:'production'},f.calls[1]),/尚未获准/)
    assert.equal(defaults(f,'other').entries.length,0)
  }
})
test('144.30 defaults do not silently expand across environments or override explicit confirmation',async t=>{
  const f=setup(t,2)
  for(const [n,text,task] of [[1,'修复订单','发布到测试环境'],[2,'修复价格',release]]){
    input(f,String(n),text)
    assert.equal(f.room.group.control.work.reserved('main','u:'+n),false,text)
    await f.send([item(task)])
    await f.pending(n)
    assert.equal(f.asks.length,n)
    const call=f.calls[n-1]
    await f.deliver({run:call.task.run,thread:call.task.id},'已完成。')
    await f.end('完成')
  }
  assert.equal(defaults(f).entries.length,2)
  // A new root of this team inherits both defaults, but an explicit
  // confirmation requirement is still a fresh human decision.
  const session=f.ctx.agents.get('other').session
  const message={id:'new',role:'user',source:{kind:'user'},content:[{type:'text',text:'修复库存，发布到生产环境前先让我确认。'}]}
  session.snapshotEvents=()=>[{type:'turn/start'},{type:'user/message',data:message}]
  f.room.group.instructions.capture(session,message)
  const request={sid:'other',binding:binding(f,'other').bindingId,anchor:'u:new',nodes:[{task:release,member:f.a}]}
  await f.room.group.instructions.approvals.request(request)
  assert.equal(f.asks.length,3)
  assert.equal(defaults(f,'other').entries.length,2)
})
for(const text of ['修复订单，不要发布','修复订单，只允许发布到预发环境','修复订单，测试通过后再发布到生产环境','只分析不修改','修复订单，发布先缓缓'])
test('144.30 no native grant for '+text,async t=>{
  const f=setup(t,2)
  input(f,'a',text)
  await assert.rejects(f.send([item(release)]))
  assert.equal(f.asks.length,0)
  assert.equal(f.calls.length,0)
})
for(const kind of ['custom','cancel','changed','abort','duplicate'])test('144.30 no implicit permission · '+kind,async t=>{
  const controller=new AbortController()
  const f=setup(t,questions=>{
    const result=answer(questions,2)
    if(kind==='custom')result.answers[0].custom='允许'
    if(kind==='cancel')throw Error('skip')
    if(kind==='changed')input(f,'b','改成处理价格')
    if(kind==='abort')controller.abort()
    if(kind==='duplicate')result.answers.push(result.answers[0])
    return result
  })
  input(f)
  await assert.rejects(f.send([item(batch)],'one',controller.signal))
  assert.equal(defaults(f).entries.length,0)
  assert.equal(f.calls.length,0)
})
test('144.30 cancel then manual retry, 64 concurrent wakeups cause just one prompt and one dispatch',async t=>{
  const f=setup(t,q=>{
    if(f.asks.length===1)throw Error('skip')
    return answer(q,0)
  })
  input(f)
  await plan(f)
  await Promise.all(Array.from({length:64},()=>f.room.group.workflow.recover()))
  assert.equal(f.asks.length,1)
  assert.equal(f.calls.length,0)
  const w=(await f.room.sessionInfo('main')).workflows[0]
  assert.equal(w.tasks[0].operationApproval,true)
  const body={session:'main',team:f.team,bindingId:binding(f).bindingId,id:w.id,version:w.version}
  const approvals=f.room.group.instructions.approvals
  await assert.rejects(approvals.retry({...body,version:-1}))
  await Promise.all(Array.from({length:64},()=>approvals.retry(body)))
  await f.pending(1)
  assert.equal(f.asks.length,2)
  assert.equal(f.db.all('SELECT * FROM group_operation_answers').length,2)
})
test('144.30 no extra prompt for an explicit action with its destination',async t=>{
  const f=setup(t)
  input(f,'a','修复订单，发布到生产环境')
  await f.send([item(release)])
  await f.pending(1)
  assert.equal(f.asks.length,0)
})
test('144.30 unqualified publish requires native target validation',async t=>{
  const f=setup(t)
  input(f,'a','发布')
  await f.send([item(release)])
  await f.pending(1)
  assert.equal(f.asks.length,1)
  assert.match(f.asks[0][0].detail,/生产环境/)
})
test('144.30 explicit mention asks the root before worker execution, once per request',async t=>{
  const f=setup(t)
  const payload={text:'@甲 提交代码并推送，发布到生产环境，外发给客户',requestId:'direct-ops'}
  const a=await f.room.sessionPost('main',payload)
  const b=await f.room.sessionPost('main',payload)
  assert.equal(a.run,b.run)
  await tick()
  if(!f.calls.length)await tick()
  assert.equal(f.asks.length,1,JSON.stringify(f.db.detail(a.thread).messages.slice(-2)))
  await f.pending(1)
  assert.equal(guard(f,'deploy',{env:'production'}),undefined)
  assert.match(guard(f,'deploy',{env:'staging'}),/不符/)
})
test('144.30 no environment is inferred from an empty tool call, the next call must name the choice',async t=>{
  const f=setup(t)
  installPolicy(f.ctx,f.db,f.flow.health)
  input(f)
  const invoke=async(args,id)=>{
    const exec={name:'deploy',agent:f.main,arguments:args,callId:id,signal:new AbortController().signal}
    const decision=await f.hooks['tools/pre-execute'](exec,async()=>({kind:'allow'}))
    assert.equal(decision.kind,'allow',decision.reason)
    return f.hooks.guard(exec)
  }
  assert.match(await invoke({},'empty'),/已选测试环境/)
  assert.match(await invoke({env:'prod'},'wrong'),/不符/)
  assert.equal(await invoke({env:'test'},'right'),undefined)
  assert.match(await invoke({env:'test'},'retry'),/重复/)
  assert.equal(f.asks.length,1)
})
test('144.30 simultaneous direct tool calls share one card, downstream DSH denials stay in force',async t=>{
  const f=setup(t)
  installPolicy(f.ctx,f.db,f.flow.health)
  input(f)
  const calls=['git_commit','git_push','deploy','send_email'].map((name,i)=>({
    agent:f.main,callId:'tool'+i,signal:new AbortController().signal,name,arguments:i===2?{env:'test'}:{}
  }))
  const enter=(exec,kind='allow')=>f.hooks['tools/pre-execute'](exec,async()=>({kind}))
  assert.equal((await enter(calls[0],'deny')).kind,'deny')
  assert.equal(f.asks.length,0)
  const decisions=await Promise.all(calls.map(call=>enter(call)))
  assert.deepEqual(decisions.map(r=>r.kind),calls.map(()=>'allow'))
  assert.equal(f.asks.length,1)
  assert.equal(f.asks[0][0].question,'该操作涉及“提交、推送、发布、外发”，是否允许？')
  for(const exec of calls)assert.equal(f.hooks.guard(exec),undefined)
})
test('144.30 interrupted native question releases the caller, a late reply cannot write to a restarted store',async t=>{
  const waiting=Promise.withResolvers(),late=Promise.withResolvers()
  const f=setup(t,(questions,signal)=>{
    waiting.resolve({questions,signal})
    return late.promise
  })
  input(f)
  const attempt=assert.rejects(f.send([item(release)]),/取消|失效|变化/)
  const {questions,signal}=await waiting.promise
  await f.restart()
  assert.equal(signal.aborted,true)
  late.resolve(answer(questions,2))
  await attempt
  await tick()
  assert.equal(f.calls.length,0)
  assert.equal(defaults(f).entries.length,0)
  assert.equal(f.db.all('SELECT * FROM group_operation_answers').length,0)
})
test('144.30 named task with testing prerequisites cannot get a native release grant without evidence',async t=>{
  const f=setup(t,2)
  const job=await f.room.sessionPost('main',{text:'@甲 测试通过后再发布到生产环境',requestId:'named-tests'})
  await f.wait(job)
  assert.equal(f.asks.length,0)
  assert.equal(f.calls.length,0)
})
