import test from 'node:test'
import assert from 'node:assert/strict'
import {getEventListeners} from 'node:events'
import {setImmediate as tick} from 'node:timers/promises'
import {item} from './dispatch-fixture.mjs'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {askDispatch,dispatchChoice,forgetChoice,hasDispatchChoice} from '../plugin/dispatch-confirm.js'

const once='仅允许本次',session='本会话默认允许'
const answer=(q,label)=>({answers:[{id:q.id,selected:[label]}]})
const range=n=>Array.from({length:n},(_,i)=>i)
const burstOptions={...hostOptions,timeout:90000}
async function host(t){
  const f=await mergeHost(t)
  f.db.save({...f.db.profiles().find(a=>a.id===f.leader),policy:'read',allowDelegate:false},f.models)
  const get=f.ctx.get
  f.ctx.get=name=>name==='userQuestions'?{ask:req=>f.ask(req)}:get(name)
  f.submit=async(agent,i,signal=AbortSignal.timeout(60000))=>{
    const call={id:'call-'+i,name:'group_mention',
      arguments:JSON.stringify({tasks:[item('核查第 '+i+' 列',['甲','乙','丙','丁'][i%4])]})}
    const batch=await f.ctx.tools.execute({agent,signal,calls:[call]})
    return batch.results[0].result
  }
  return f
}

test('128 separate DSH batches preserve order across mass cancellation and a provider failure',burstOptions,async t=>{
  const f=await host(t)
  f.ctx.tools.register(f.tools.get('group_mention'))
  const waiting=Promise.withResolvers(),late=Promise.withResolvers()
  const questions=[],signals=[]
  f.ask=({questions:[q],signal})=>{
    questions.push(q)
    signals.push(signal)
    if(questions.length===1){
      waiting.resolve()
      return late.promise
    }
    if(questions.length===2)throw Error('PRIVATE')
    return answer(q,once)
  }
  const controllers=range(128).map(()=>new AbortController())
  const jobs=controllers.map((c,i)=>f.submit(f.main,i,c.signal))
  await waiting.promise
  await tick()
  assert.equal(f.audit.filter(e=>e.phase==='tools/pre-execute').length,128)
  for(let i=1;i<128;i++)if(i%8)controllers[i].abort()
  const cancelled=await Promise.all(jobs.filter((_,i)=>i%8))
  assert.equal(cancelled.filter(r=>r.isError).length,112)
  assert.equal(questions.length,1)
  controllers[0].abort()
  const results=await Promise.all(jobs)
  late.reject(Error('late provider error'))
  await tick()
  assert.equal(signals[0].aborted,true)
  assert.equal(questions.length,16)
  assert.equal(new Set(questions.map(q=>q.id)).size,16)
  assert.ok(signals.every(s=>getEventListeners(s,'abort').length===0))
  assert.match(results[8].error.message,/无法打开派单确认/)
  assert.deepEqual(results.flatMap((r,i)=>r.isError?[]:[i]),range(14).map(i=>16+i*8))
  questions.forEach((q,i)=>assert.ok(q.detail.includes('核查第 '+i*8+' 列')))
  assert.equal((await f.submit(f.main,0)).isError,false)
  await f.pending(15)
  assert.equal(f.db.get('SELECT count(*) n FROM group_dispatches').n,15)
  assert.equal((await f.room.sessionInfo('main')).sessionGrant,false)
})

test('two DSH sessions with one leader, identical IDs and tasks can decide independently',burstOptions,async t=>{
  const f=await host(t)
  const other=f.ctx.agents.get('other')
  const input=f.events.find(e=>e.type==='user/message')
  const events=[f.events[0],input]
  other.session.snapshotEvents=()=>events
  other.status='running'
  const tools=new Map()
  other.ctx={tools:{register(tool){tools.set(tool.name,tool);return ()=>tools.delete(tool.name)}}}
  const dispose=f.room.group.install(other)
  t.after(dispose)
  const mainTool=f.tools.get('group_mention')
  f.ctx.tools.register({...mainTool,execute:(args,exec)=>
    (exec.agent===f.main?mainTool:tools.get('group_mention')).execute(args,exec)})
  const waiting=Promise.withResolvers(),permit=Promise.withResolvers()
  const seen={main:[],other:[]}
  f.ask=async({agent,questions:[q]})=>{
    seen[agent.id].push(q.id)
    if(agent===other)return answer(q,once)
    waiting.resolve()
    return answer(q,await permit.promise)
  }
  const first=Promise.all(range(8).map(i=>f.submit(f.main,i)))
  await waiting.promise
  const second=await Promise.all(range(8).map(i=>f.submit(other,i)))
  assert.ok(second.every(r=>!r.isError),second.find(r=>r.isError)?.error.message)
  assert.equal(seen.other.length,8)
  assert.equal(seen.main.length,1)
  assert.equal(f.db.get('SELECT count(*) n FROM group_dispatches WHERE session=?','main').n,0)
  permit.resolve(session)
  assert.ok((await first).every(r=>!r.isError))
  assert.equal(seen.main.length,1)
  assert.equal(new Set([...seen.main,...seen.other]).size,9)
  assert.equal((await f.room.sessionInfo('main')).sessionGrant,true)
  assert.equal(f.room.group.scope(other).actor.sessionGrant,undefined)
  await f.pending(16)
  for(const sid of ['main','other']){
    assert.equal(f.calls.filter(c=>c.task.parentSession===sid).length,8)
    const grants=f.db.all('SELECT leader FROM group_receipt_grants JOIN group_dispatches USING(run) WHERE session=?',sid)
    assert.equal(grants.filter(g=>JSON.parse(g.leader).once).length,sid==='other'?8:0)
  }
})

// Drive the same approval API without SQLite to stress queue lifetimes and
// failure ordering independently of the 16-assignment per-message limit.
function approvals(t){
  const agent={},actor={id:'leader',enabled:true,policy:'read',revision:1}
  const snap={id:'team',revision:1,leader:actor.id,agents:[actor]}
  const scope={sid:'s',binding:'b',anchor:'u:q',actor,snap,userText:'核对订单',direct:true}
  const group={room:{},ctx:{agents:new Map([['s',agent]])},scope:()=>scope,current:()=>({team:snap.id}),
    workflow:{replay:{unchanged:()=>true}},previewAssignments:async(_,exec)=>[
      {member:{name:'甲'},text:exec.arguments.tasks[0].task,writeScopes:[],spec:{acceptance:[]}}]}
  const inputs=new WeakSet(),fused=[],roots=new Set()
  const create=(i,signal)=>{
    inputs.add(signal)
    return {name:'group_mention',agent,signal,callId:'c'+i,arguments:{tasks:[item('检查 '+i)]}}
  }
  const any=AbortSignal.any.bind(AbortSignal)
  t.mock.method(AbortSignal,'any',signals=>{
    const result=any(signals)
    if(inputs.has(signals[0])){
      roots.add(signals[1])
      fused.push(result)
    }
    return result
  })
  const invoke=async(exec,ask)=>{
    try{
      await askDispatch(group,exec,scope,{ask})
      assert.equal(dispatchChoice(group,exec,scope).remember,false)
      assert.equal(dispatchChoice(group,{...exec},scope),undefined)
      assert.throws(()=>dispatchChoice({...group},exec,scope),/失效/)
      exec.agent={}
      group.ctx.agents.set('s',exec.agent)
      assert.throws(()=>dispatchChoice(group,exec,scope),/失效/)
      exec.agent=agent
      group.ctx.agents.set('s',agent)
      const original=exec.arguments
      exec.arguments={tasks:[item('变更后的任务')]}
      assert.throws(()=>dispatchChoice(group,exec,scope),/失效/)
      exec.arguments=original
      return exec.callId
    }finally{
      forgetChoice(exec)
      assert.equal(hasDispatchChoice(exec),false)
    }
  }
  return {invoke,create,roots,fused}
}

test('1,024 approvals survive synchronous errors, rejected promises and same-stack aborts without sharing a choice',async t=>{
  const {create,invoke,roots,fused}=approvals(t)
  const expected=[],seen=[]
  const calls=range(1024).map(i=>{
    const controller=new AbortController()
    if(i%5===4)expected.push('c'+i)
    return invoke(create(i,controller.signal),({questions:[q]})=>{
      seen.push(i)
      if(i%5===4)return answer(q,once)
      if(i%5<2)controller.abort()
      if(i%2)throw Error('PRIVATE')
      return Promise.reject(Error('PRIVATE'))
    })
  })
  const results=await Promise.allSettled(calls)
  await tick()
  assert.deepEqual(seen,range(1024))
  assert.deepEqual(results.flatMap(r=>r.status==='fulfilled'?[r.value]:[]),expected)
  for(const r of results)if(r.status==='rejected')assert.match(r.reason.message,/取消|无法打开派单确认/)
  assert.equal(roots.size,1)
  assert.equal(fused.length,1024)
  assert.ok(fused.every(s=>getEventListeners(s,'abort').length===0))
})

test('8 waves of 256 cancellations drop all queue entries and late answers before exact retries',async t=>{
  const {create,invoke,roots,fused}=approvals(t)
  for(let wave=0;wave<8;wave++){
    const controller=new AbortController(),entered=Promise.withResolvers(),late=Promise.withResolvers()
    let asked=0
    const pending=range(256).map(i=>invoke(create(i,controller.signal),({questions:[q]})=>{
      asked++
      entered.resolve(q)
      return late.promise
    }))
    const q=await entered.promise
    controller.abort()
    const cancelled=await Promise.allSettled(pending)
    assert.ok(cancelled.every(r=>r.status==='rejected'&&/取消/.test(r.reason.message)))
    assert.equal(asked,1)
    const retry=invoke(create(0,new AbortController().signal),({questions:[fresh]})=>answer(fresh,once))
    late.resolve(answer(q,session))
    assert.equal(await retry,'c0')
    assert.equal(roots.size,(wave+1)*2)
    assert.ok(fused.slice(-257).every(s=>getEventListeners(s,'abort').length===0))
    assert.equal(getEventListeners(controller.signal,'abort').length,0)
  }
  await tick()
  assert.equal(fused.length,8*257)
})
