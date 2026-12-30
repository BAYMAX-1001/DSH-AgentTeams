import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {installPolicy} from '../plugin/policy.js'

function setup(t,{enabled=false,approval=false,freshMain=false}={}){
  const f=fixture(t,{approval,freshMain})
  installPolicy(f.ctx,f.db,f.flow.health)
  f.modify=patch=>f.db.save({...f.db.profiles().find(a=>a.id===f.leader),...patch},f.models)
  if(!freshMain)f.modify({policy:'read',allowDelegate:enabled})
  f.user('one','安排甲检查订单')
  f.prompts=[]
  f.ctx.get=name=>name==='userQuestions'?{ask:async req=>{
    f.prompts.push(req)
    const q=req.questions[0]
    return f.reply?f.reply(req):{answers:[{id:q.id,selected:[f.choice||'仅允许本次']}]}
  }}:undefined
  f.feed=()=>f.room.sessionInfo('main')
  f.invoke=async(args={tasks:[item('检查订单')]},tool='group_mention',gate='allow')=>{
    const exec={name:tool,agent:f.main,callId:'call-'+f.events.length,token:{},arguments:args,signal:AbortSignal.timeout(8000)}
    f.log('tool/call',{name:tool,callId:exec.callId,arguments:JSON.stringify(args)})
    const decision=await f.hooks['tools/pre-execute'](exec,async()=>({kind:gate,reason:gate==='deny'?'host rejection':undefined}))
    try{
      const denial=decision.kind==='allow'?f.hooks.guard(exec):decision.reason||'blocked'
      if(denial)throw Error(denial)
      const result=await f.tools.get(tool).execute(args,exec)
      f.log('tool/result',{message:{toolCallId:exec.callId,isError:false,content:[{type:'text',text:result}]}})
      return JSON.parse(result)
    }catch(e){
      f.log('tool/result',{message:{toolCallId:exec.callId,isError:true,content:[{type:'text',text:'Error: '+e.message}]}})
      throw e
    }
  }
  f.proof=async()=>{await f.end('已处理。');return (await f.feed()).group.filter(m=>m.key.startsWith('a:')).at(-1)?.dispatchCheck}
  return f
}

test('new chat permits a single ordinary dispatch, preserves final approval and never grants tool access',async t=>{
  const f=setup(t,{approval:true,freshMain:true})
  assert.equal((await f.feed()).sessionGrant,true)
  assert.equal((await f.room.sessionInfo('other')).sessionGrant,false)
  await assert.rejects(f.invoke({tasks:[item('检查订单')]},'group_mention','deny'),/host rejection/)
  assert.equal(f.calls.length,0)
  const [job]=await f.invoke()
  await f.pending(1)
  assert.equal(f.prompts.length,0)
  assert.equal((await f.deliver(job,'已核对')).waiting.slot,'final')
  assert.equal(f.calls.length,1)
})

for(const choice of ['仅允许本次','本会话默认允许'])test('ask the DSH owner before delegation, '+choice,async t=>{
  const f=setup(t,{approval:true})
  f.choice=choice
  const [job]=await f.invoke()
  assert.equal(f.prompts.length,1)
  const q=f.prompts[0].questions[0]
  assert.deepEqual(q.options.map(o=>o.label),['仅允许本次','本会话默认允许','拒绝本次'])
  assert.match(q.detail,/甲.*检查订单/s)
  await f.pending(1)
  assert.equal((await f.feed()).sessionGrant,choice==='本会话默认允许')
  assert.equal((await f.room.sessionInfo('other')).sessionGrant,false)
  assert.equal(f.db.profiles().find(a=>a.id===f.leader).allowDelegate,false)
  assert.equal((await f.deliver(job,'已核对')).waiting.slot,'final')
  await f.end('已派单。')
  f.user('two','再让乙检查库存')
  await f.invoke({tasks:[item('检查库存','乙')]})
  await f.pending(2)
  assert.equal(f.prompts.length,choice==='本会话默认允许'?1:2)
})

test('a user refusal cannot start work, trigger a second prompt or look like a missing permission',async t=>{
  const f=setup(t)
  f.choice='拒绝本次'
  await assert.rejects(f.invoke(),/拒绝/)
  await assert.rejects(f.invoke(),/拒绝/)
  assert.equal(f.prompts.length,1)
  const p=await f.proof()
  assert.match(p.detail,/拒绝/)
  assert.equal(f.calls.length,0)
  assert.equal((await f.feed()).sessionGrant,false)
  assert.equal((await f.feed()).dispatchAlerts?.length||0,0)
})
test('the actual error reaches the main conversation even with delegation enabled',async t=>{
  const f=setup(t,{enabled:true})
  await assert.rejects(f.invoke({tasks:[item('核查','不在团队')]}))
  assert.equal(f.prompts.length,0)
  const p=await f.proof()
  assert.match(p.detail,/固定成员/)
  assert.doesNotMatch(p.detail,/核对派单提示和权限/)
  assert.equal(f.calls.length,0)
})
test('old or absent user intent is never mistaken for a new delegation permission',async t=>{
  const f=setup(t,{enabled:true})
  await f.end('收到')
  f.log('turn/start')
  await assert.rejects(f.invoke(),/明确请求/)
  const a=(await f.feed()).dispatchAlerts?.[0]
  assert.match(a.reason,/本轮.*用户|本轮.*任务/)
  assert.equal(a.confirmation,true)
  assert.equal(f.prompts.length,0)
  assert.equal(f.calls.length,0)
})

import {mergeHost,hostOptions} from './merge-host-fixture.mjs'

test('DSH pipeline keeps the live approval bound to one real group_mention',hostOptions,async t=>{
  const f=await mergeHost(t)
  f.db.save({...f.db.profiles().find(a=>a.id===f.leader),policy:'read',allowDelegate:false},f.models)
  const get=f.ctx.get
  let asked=0
  f.ctx.get=name=>name==='userQuestions'?{ask:async({questions})=>{
    asked++
    return {answers:[{id:questions[0].id,selected:['仅允许本次']}]}
  }}:get(name)
  f.ctx.tools.register(f.tools.get('group_mention'))
  const result=await f.invokeNative({agent:f.main,name:'group_mention',callId:'real',arguments:{tasks:[item('检查订单')]},signal:AbortSignal.timeout(10000)})
  assert.equal(result.isError,false,result.error?.message||result.content[0].text)
  assert.equal(asked,1)
  await f.pending(1)
  assert.equal((await f.room.sessionInfo('main')).sessionGrant,false)
})
test('a continuing multi-step plan requires a session decision and uses the normal plan rules',async t=>{
  const f=setup(t)
  f.choice='本会话默认允许'
  const plan=await f.invoke({op:'draft',goal:'核对订单',tasks:[
    {id:'A',member:'甲',task:'分析订单'},{id:'B',member:'乙',task:'整理答案',after:['A']}]},'group_plan')
  assert.ok(plan.id)
  assert.deepEqual(f.prompts[0].questions[0].options.map(o=>o.label),['本会话默认允许','拒绝本次'])
  assert.equal((await f.feed()).sessionGrant,true)
  await f.pending(1)
})
for(const reason of ['host denial','user cancellation','malformed reply','leader change','new question','solo','invalid member','unavailable service'])test('no implicit grant on '+reason,async t=>{
  const f=setup(t)
  f.choice='本会话默认允许'
  const args={tasks:[item('检查订单',reason==='invalid member'?'无此成员':'甲')]}
  if(reason==='solo')f.user('solo','你亲自处理，不要委派给其他成员')
  f.reply=({questions:[q]})=>{
    if(reason==='unavailable service')throw Error('PRIVATE')
    if(reason==='user cancellation')throw Object.assign(Error(),{code:'ASK_CANCELLED'})
    if(reason==='malformed reply')return {answers:[{id:q.id,selected:['本会话默认允许','拒绝本次']}]}
    if(reason==='leader change')f.modify({name:'新负责人'})
    if(reason==='new question')f.user('two','补充材料')
    return {answers:[{id:q.id,selected:[f.choice]}]}
  }
  await assert.rejects(f.invoke(args,'group_mention',reason==='host denial'?'deny':'allow'))
  assert.equal(f.prompts.length,['host denial','solo','invalid member'].includes(reason)?0:1)
  assert.equal((await f.feed()).sessionGrant,false)
  assert.equal(f.calls.length,0)
})

test('a retry of the same task after one-off consent cannot prompt or dispatch again',async t=>{
  const f=setup(t)
  const [job]=await f.invoke()
  await f.pending(1)
  await assert.rejects(f.invoke(),/相同分工/)
  await f.deliver(job,'已核查')
  await assert.rejects(f.invoke(),/相同分工/)
  assert.equal(f.calls.length,1)
  assert.equal(f.prompts.length,1)
  assert.equal((await f.feed()).dispatchAlerts?.length||0,0)
})
test('one choice covers a batch, a new request cannot inherit the one-time approval',async t=>{
  const f=setup(t)
  const jobs=await f.invoke({tasks:[item('检查订单'),item('核对发票','乙')]})
  await f.pending(2)
  assert.equal(f.prompts.length,1)
  assert.match(f.prompts[0].questions[0].detail,/甲.*检查订单.*乙.*核对发票/s)
  for(const job of jobs)await f.deliver(job,'核对完成')
  await f.end('已处理。')
  f.user('two','安排甲检查库存')
  f.choice='拒绝本次'
  await assert.rejects(f.invoke({tasks:[item('检查库存')]}),/拒绝/)
  assert.equal(f.prompts.length,2)
  assert.equal(f.calls.length,2)
})
test('a revoked grant while awaiting a response cannot be restored by a stale answer',async t=>{
  const f=setup(t)
  f.reply=({questions:[q]})=>{
    const {sid,binding,snap}=f.room.group.scope(f.main)
    for(const on of [true,false])f.db.tx(()=>f.db.setSessionGrant(sid,binding,snap,on))
    return {answers:[{id:q.id,selected:['本会话默认允许']}]}
  }
  await assert.rejects(f.invoke(),/授权确认已失效/)
  assert.equal((await f.feed()).sessionGrant,false)
  assert.equal(f.calls.length,0)
})
test('a missing question provider keeps a safe, actionable session grant fallback',async t=>{
  const f=setup(t)
  f.ctx.get=()=>undefined
  await assert.rejects(f.invoke(),/未授权/)
  const [a]=(await f.feed()).dispatchAlerts
  assert.equal(a.canGrant,true)
  assert.match(a.reason,/当前会话/)
  assert.equal(f.calls.length,0)
  assert.match((await f.proof()).detail,/委派权限/)
})
test('an explicit draft-only request cannot be made executable by granting permission',async t=>{
  const f=setup(t)
  f.user('draft','只给我一份计划，先不要开始')
  await assert.rejects(f.invoke())
  assert.equal(f.prompts.length,0)
  assert.equal(f.calls.length,0)
})
test('the permission query distinguishes a requestable permission from a grant',async t=>{
  const f=setup(t)
  const v=await f.call('group_permissions',{tool:'group_mention'})
  assert.equal(v.checks[0].permitted,false)
  assert.equal(v.checks[0].canRequest,true)
  assert.equal(f.prompts.length,0)
  assert.equal(f.calls.length,0)
})
