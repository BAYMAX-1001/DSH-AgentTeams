import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {item} from './dispatch-fixture.mjs'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'

const once='仅允许本次',session='本会话默认允许'
const answer=(q,pick)=>({answers:[{id:q.id,selected:[pick]}]})
const members=['甲','乙','丙','丁']
async function setup(t){
  const f=await mergeHost(t)
  f.editLeader=patch=>f.db.save({...f.db.profiles().find(a=>a.id===f.leader),...patch},f.models)
  f.editLeader({policy:'read',allowDelegate:false})
  f.grant=()=>f.db.get('SELECT enabled FROM group_session_grants WHERE session=?','main')?.enabled===1
  f.setGrant=on=>{
    const {sid,binding,snap}=f.room.group.scope(f.main)
    f.db.tx(()=>f.db.setSessionGrant(sid,binding,snap,on))
  }
  const get=f.ctx.get
  f.questions=[]
  f.ctx.get=name=>name==='userQuestions'?{ask:async({questions:[q],signal})=>{
    f.questions.push(q)
    return f.reply?f.reply(q,signal):answer(q,once)
  }}:get(name)
  for(const tool of ['group_mention','group_plan'])f.ctx.tools.register(f.tools.get(tool))
  // Each call enters a separate instance of the real DSH batch scheduler.
  f.submit=async(i,{id='call-'+i,signal=AbortSignal.timeout(12000),tasks=[item('检查第 '+i+' 列',members[i])],plan}={})=>{
    const call={id,name:plan?'group_plan':'group_mention',arguments:JSON.stringify(plan||{tasks})}
    const batch=await f.ctx.tools.execute({agent:f.main,signal,calls:[call]})
    return batch.results[0].result
  }
  f.check=async expected=>{
    await f.pending(expected.length)
    assert.deepEqual(f.calls.map(c=>c.member.name),expected)
    assert.equal(f.db.get('SELECT count(*) n FROM group_dispatches').n,expected.length)
    assert.equal(new Set(f.questions.map(q=>q.id)).size,f.questions.length)
  }
  return f
}
const errors=results=>results.map(r=>r.isError)
function holdFirst(f){
  const entered=Promise.withResolvers(),reply=Promise.withResolvers()
  f.reply=async(q,signal)=>{
    if(f.questions.length>1)return answer(q,once)
    entered.resolve(signal)
    return answer(q,await reply.promise)
  }
  return {entered:entered.promise,respond:reply.resolve}
}

for(const pattern of [[once,once,once,once],[session],[once,session]])
  test('independent batches honor FIFO and each decision: '+pattern.join(' / '),hostOptions,async t=>{
    const f=await setup(t)
    let open=0,peak=0
    f.reply=async q=>{
      peak=Math.max(peak,++open)
      await tick()
      open--
      return answer(q,pattern[f.questions.length-1])
    }
    const results=await Promise.all(members.map((_,i)=>f.submit(i)))
    assert.deepEqual(errors(results),[false,false,false,false])
    assert.equal(peak,1)
    assert.equal(f.questions.length,pattern.length)
    f.questions.forEach((q,i)=>assert.ok(q.detail.includes('检查第 '+i+' 列')))
    await f.check(members)
    assert.equal(f.grant(),pattern.includes(session))
    assert.equal((await f.room.sessionInfo('other')).sessionGrant,false)
    assert.equal(f.db.get('SELECT revision FROM group_session_grants WHERE session=?','main')?.revision,
      pattern.includes(session)?1:undefined)
    const single=f.db.all('SELECT leader FROM group_receipt_grants').filter(r=>JSON.parse(r.leader).once)
    assert.equal(single.length,pattern.filter(p=>p===once).length)
  })

for(const action of ['拒绝本次','ASK_CANCELLED','wrong ID'])
  test('a pending '+action+' stops further questions for this request only',hostOptions,async t=>{
    const f=await setup(t)
    f.reply=async q=>{
      await tick()
      if(action==='ASK_CANCELLED')throw Object.assign(Error(),{code:action})
      return action==='wrong ID'?answer({id:'other'},session):answer(q,action)
    }
    const results=await Promise.all([f.submit(0),f.submit(1),f.submit(2)])
    assert.deepEqual(errors(results),[true,true,true])
    for(const r of results)assert.match(r.error.message,action==='拒绝本次'?/拒绝/:/取消/)
    assert.equal(f.questions.length,1)
    assert.equal(f.grant(),false)
    await f.check([])
    f.user('second','重新检查第 3 列')
    f.reply=null
    assert.equal((await f.submit(3)).isError,false)
    await f.check(['丁'])
    assert.equal(f.questions.length,2)
  })

test('identical calls and equivalent assignments cannot prompt or run twice',hostOptions,async t=>{
  const f=await setup(t)
  const pending=holdFirst(f)
  const first=f.submit(0)
  await pending.entered
  const duplicate=await f.submit(0)
  assert.match(duplicate.error.message,/相同的派单确认/)
  const replay=f.submit(0,{id:'retry'}),different=f.submit(1)
  pending.respond(once)
  assert.deepEqual(errors(await Promise.all([first,replay,different])),[false,true,false])
  assert.match((await replay).error.message,/相同分工/)
  await f.check(['甲','乙'])
  assert.equal(f.questions.length,2)
})

test('aborting a waiter removes only that waiter, never admitting the next before the head',hostOptions,async t=>{
  const f=await setup(t)
  const pending=holdFirst(f)
  const controller=new AbortController()
  const first=f.submit(0),middle=f.submit(1,controller),last=f.submit(2)
  await pending.entered
  controller.abort()
  assert.equal((await middle).isError,true)
  await tick()
  assert.equal(f.questions.length,1)
  pending.respond(once)
  assert.deepEqual(errors(await Promise.all([first,last])),[false,false])
  assert.equal((await f.submit(1)).isError,false)
  await f.check(['甲','丙','乙'])
  assert.equal(f.questions.length,3)
})

test('an aborted active call releases its queue even if the provider never observes cancellation',hostOptions,async t=>{
  const f=await setup(t)
  const pending=holdFirst(f)
  const controller=new AbortController()
  const first=f.submit(0,controller),next=f.submit(1)
  const signal=await pending.entered
  controller.abort()
  assert.equal(signal.aborted,true)
  assert.deepEqual(errors(await Promise.all([first,next])),[true,false])
  pending.respond(session)
  await tick()
  assert.equal(f.grant(),false)
  assert.equal((await f.submit(2)).isError,false)
  await f.check(['乙','丙'])
})

test('a new user turn drops old waiters and makes a late session approval harmless',hostOptions,async t=>{
  const f=await setup(t)
  const pending=holdFirst(f)
  const first=f.submit(0),second=f.submit(1)
  const signal=await pending.entered
  await f.end('已停止。')
  f.hooks['session/event'](f.main.session,f.events.at(-1))
  assert.equal(signal.aborted,true)
  f.user('second','核查订单第 3 列')
  const next=f.submit(2)
  assert.deepEqual(errors(await Promise.all([first,second,next])),[true,true,false])
  pending.respond(session)
  await tick()
  assert.equal(f.grant(),false)
  await f.check(['丙'])
  assert.equal(f.questions.length,2)
})

for(const change of ['leader','revoked','external grant','new request'])
  test('the head and all its waiters expire on '+change,hostOptions,async t=>{
    const f=await setup(t)
    const pending=holdFirst(f)
    const first=f.submit(0),second=f.submit(1)
    await pending.entered
    if(change==='leader')f.editLeader({name:'新负责人'})
    else if(change==='new request')f.user('second','核查库存')
    else{
      f.setGrant(true)
      if(change==='revoked')f.setGrant(false)
    }
    pending.respond(session)
    assert.deepEqual(errors(await Promise.all([first,second])),[true,true])
    assert.equal(f.grant(),change==='external grant')
    assert.equal(f.questions.length,1)
    await f.check([])
  })

test('DSH denial after session consent cannot grant queued work',hostOptions,async t=>{
  const f=await setup(t)
  const ready=Promise.withResolvers(),permission=Promise.withResolvers()
  f.gate=async()=>({kind:'ask'})
  f.approve=async({callId})=>{
    if(callId!=='call-0')return 'allowed-once'
    ready.resolve()
    return permission.promise
  }
  f.reply=q=>answer(q,f.questions.length===1?session:once)
  const first=f.submit(0),second=f.submit(1)
  await ready.promise
  await tick()
  assert.equal(f.questions.length,1)
  assert.equal(f.grant(),false)
  permission.resolve('rejected')
  assert.deepEqual(errors(await Promise.all([first,second])),[true,false])
  assert.equal(f.grant(),false)
  await f.check(['乙'])
  assert.equal(f.questions.length,2)
})

test('a revoked and replaced session grant cannot revive waiters, including a call at the DSH guard',hostOptions,async t=>{
  const f=await setup(t)
  f.reply=q=>answer(q,session)
  f.gate=async exec=>({kind:exec.callId==='call-1'?'ask':'allow'})
  f.approve=async()=>{
    f.setGrant(false)
    f.setGrant(true)
    return 'allowed-once'
  }
  const results=await Promise.all([f.submit(0),f.submit(1),f.submit(2)])
  assert.deepEqual(errors(results),[false,true,true])
  for(const r of results.slice(1))assert.match(r.error.message,/授权确认已失效/)
  assert.equal(f.questions.length,1)
  assert.equal(f.grant(),true)
  await f.check(['甲'])
})

test('a plan queued after a one-time dispatch still requires session consent',hostOptions,async t=>{
  const f=await setup(t)
  const plan={op:'draft',goal:'核查仓库',tasks:[{id:'A',member:'乙',task:'检查库存'}]}
  const results=await Promise.all([f.submit(0),f.submit(1,{plan})])
  assert.deepEqual(errors(results),[false,true])
  assert.equal(f.questions.length,2)
  assert.deepEqual(f.questions[1].options.map(o=>o.label),[session,'拒绝本次'])
  assert.equal(f.grant(),false)
  await f.check(['甲'])
})

test('a newly approved plan is visible before the next ordinary assignment is checked',hostOptions,async t=>{
  const f=await setup(t)
  const plan={op:'draft',goal:'核对订单',tasks:[
    {id:'A',member:'甲',task:'分析订单'},{id:'B',member:'乙',task:'核对明细',after:['A']}]}
  f.reply=q=>answer(q,session)
  const results=await Promise.all([f.submit(0,{plan}),f.submit(2)])
  assert.deepEqual(errors(results),[false,true])
  assert.match(results[1].error.message,/已有计划/)
  assert.equal(f.questions.length,1)
  assert.equal(f.grant(),true)
  await f.pending(1)
  assert.equal(f.calls[0].member.name,'甲')
})

test('plugin shutdown drains active and waiting confirmations without waiting for a provider',hostOptions,async t=>{
  const f=await setup(t)
  const pending=holdFirst(f)
  const first=f.submit(0),second=f.submit(1)
  const signal=await pending.entered
  await f.flow.health.close()
  assert.equal(signal.aborted,true)
  assert.deepEqual(errors(await Promise.all([first,second])),[true,true])
  pending.respond(session)
  await tick()
  assert.equal(f.questions.length,1)
  assert.equal(f.grant(),false)
  await f.check([])
})

test('failure in the reservation rolls back consent before the next question',hostOptions,async t=>{
  const f=await setup(t)
  f.db.db.exec("CREATE TRIGGER fail_first BEFORE INSERT ON group_jobs BEGIN SELECT RAISE(ABORT,'test'); END")
  f.reply=q=>{
    if(f.questions.length===1)return answer(q,session)
    f.db.db.exec('DROP TRIGGER fail_first')
    return answer(q,once)
  }
  assert.deepEqual(errors(await Promise.all([f.submit(0),f.submit(1)])),[true,false])
  assert.equal(f.questions.length,2)
  assert.equal(f.grant(),false)
  await f.check(['乙'])
})

test('invalid previews and unavailable questions release the queue without granting anything',hostOptions,async t=>{
  const f=await setup(t)
  f.reply=q=>{
    if(f.questions.length===1)throw Error('PRIVATE')
    return answer(q,once)
  }
  const invalid=f.submit(0,{tasks:[item('核查','已移除')]}),failed=f.submit(1),ok=f.submit(2)
  assert.deepEqual(errors(await Promise.all([invalid,failed,ok])),[true,true,false])
  assert.match((await failed).error.message,/无法打开派单确认/)
  assert.equal(f.questions.length,2)
  assert.equal(f.grant(),false)
  await f.check(['丙'])
})
