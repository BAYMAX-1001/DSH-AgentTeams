import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {dispatch} from '../plugin/index.js'
import {charge,installPolicy,pricing} from '../plugin/policy.js'
import {Notice} from '../plugin/store.js'
import {fixture,item,parse} from './dispatch-fixture.mjs'

function setup(t,options){
  const f=fixture(t,options)
  const view=()=>f.room.sessionInfo('main')
  const api=(action,p)=>dispatch(f.db,f.flow,f.room.runtime,{action,...p},{team:f.room})
  const act=(run,patch)=>api('groupSummaryWake',{session:'main',bindingId:f.room.workspace.route('main').bindingId,
    leader:f.db.snapshot(f.team).leader,team:f.team,run,...patch})
  const change=leader=>f.db.save({...f.db.profiles().find(a=>a.id===f.team),leader},f.models)
  const send=async(id,n=1)=>{
    const count=f.calls.length
    f.user(id,'PRIVATE-INPUT')
    const jobs=await f.send(Array.from({length:n},(_,i)=>item('PRIVATE-WORK-'+i)))
    if(options?.approval)await Promise.all(jobs.map(f.wait))
    else await f.pending(count+n)
    await f.end('已分工')
    return jobs
  }
  const chargeMain=seq=>charge(f.db,'main',{seq,data:{usage:{totalTokens:5},message:{source:f.models[0]}}},
    {thread:'',agent:f.leader,owner:f.team})
  return Object.assign(f,{view,api,actSummary:act,change,submit:send,chargeMain})
}

test('unavailable model keeps one exact pending batch through restart, then concurrent wakes send once',async t=>{
  const f=setup(t)
  const batch=await f.submit('source',2)
  f.room.runtime.catalog=async()=>[]
  await f.deliver(batch[0],'一')
  assert.equal((await f.view()).summaryAlerts,undefined)
  await f.deliver(batch[1],'二')
  assert.equal(f.notices.length,0)
  for(const r of batch)assert.equal(f.state(r).attempts,0)
  const data=await f.view(),[alert]=data.summaryAlerts
  assert.equal(data.summaryAlerts.length,1)
  assert.equal(alert.code,'model')
  assert.equal(alert.count,2)
  assert.equal(alert.retryable,true)
  assert.equal(alert.anchor,'u:source')
  assert.doesNotMatch(JSON.stringify(alert),/PRIVATE-/)
  assert.ok(data.projects.every(p=>p.dispatchIssue.code==='model'&&p.dispatchState==='pending'))
  assert.equal((await f.room.sessionInfo('other')).summaryAlerts,undefined)
  for(const patch of [{session:'other'},{bindingId:'wrong'},{team:'wrong'},{leader:f.a},{op:'dismiss'}])
    await assert.rejects(f.actSummary(alert.run,patch),Notice)
  await f.restart({dormant:true})
  assert.deepEqual((await f.view()).summaryAlerts,[alert])
  assert.deepEqual((await f.actSummary(alert.run)).summaryAlerts,[alert])
  f.room.runtime.catalog=async()=>f.models
  const actions=await Promise.allSettled([f.actSummary(alert.run),f.actSummary(alert.run)])
  assert.ok(actions.some(a=>a.status==='fulfilled'&&a.value.ok))
  assert.equal(f.notices.length,1)
  assert.deepEqual(parse(f.notices[0]).results.map(r=>r.result),['一','二'])
  assert.equal((await f.view()).summaryAlerts,undefined)
  await assert.rejects(f.actSummary(alert.run),Notice)
  await f.end('已完成')
  await f.dispatch.recover()
  assert.equal(f.notices.length,1)
  assert.equal(f.calls.length,2)
  for(const r of batch)assert.equal(f.state(r).state,'done')
})

test('a budget edit wakes eligible receipts and a final billed summary is settled even at its limit',async t=>{
  const f=setup(t)
  const [r]=await f.submit('price')
  pricing(f.db,{...f.models[0],budget:5})
  f.chargeMain(1)
  await f.deliver(r,'已就绪')
  const [alert]=(await f.view()).summaryAlerts
  assert.equal(alert.code,'budget')
  assert.match(alert.reason,/Token/)
  await f.actSummary(r.run)
  assert.equal(f.notices.length,0)
  await f.api('price',{...f.models[0],budget:10})
  await tick()
  assert.equal(f.notices.length,1)
  f.chargeMain(2)
  await f.end('已汇总')
  assert.equal(f.state(r).state,'done')
  assert.equal((await f.view()).summaryAlerts,undefined)
  assert.equal(f.calls.length,1)
})

test('handover makes old receipts terminal, dismissing one exact batch cannot withdraw another',async t=>{
  const f=setup(t)
  const one=await f.submit('one',2),two=await f.submit('two')
  f.room.runtime.catalog=async()=>[]
  for(const r of [...one,...two])await f.deliver(r,'已交付')
  assert.equal((await f.view()).summaryAlerts.length,2)
  f.room.runtime.catalog=async()=>f.models
  f.change(f.a)
  await tick()
  const issues=(await f.view()).summaryAlerts
  assert.equal(issues.length,2)
  assert.ok(issues.every(a=>a.code==='leader'&&!a.retryable))
  assert.equal(f.notices.length,0)
  await assert.rejects(f.actSummary(one[0].run),Notice)
  await assert.rejects(f.actSummary(one[0].run,{op:'dismiss',leader:f.leader}),Notice)
  const result=await f.actSummary(one[0].run,{op:'dismiss'})
  assert.deepEqual(result.summaryAlerts.map(a=>a.run),[two[0].run])
  await assert.rejects(f.actSummary(one[0].run,{op:'dismiss'}),Notice)
  assert.ok((await f.view()).projects.every(p=>p.dispatchState==='failed'&&p.status==='done'))
  f.change(f.leader)
  await f.restart()
  assert.deepEqual((await f.view()).summaryAlerts.map(a=>a.run),[two[0].run])
  assert.equal(f.notices.length,0)
  assert.equal(f.calls.length,3)
})

test('a stale queued notice cannot enter the next leader’s turn or remove a human input',async t=>{
  const f=setup(t),{main}=f
  installPolicy(f.ctx,f.db,f.flow.health)
  main.followup=m=>main.inbox.nextTurn.push(m)
  main.inbox.remove=id=>{
    const at=main.inbox.nextTurn.findIndex(m=>m.id===id)
    if(at<0)return false
    f.dispatch.discard({agent:main,message:main.inbox.nextTurn.splice(at,1)[0]})
    return true
  }
  const [r]=await f.submit('queued')
  await f.deliver(r,'已交付')
  const [notice]=main.inbox.nextTurn
  main.inbox.nextTurn.push({id:'human',source:{kind:'user'}})
  main.model={select:m=>main.selected=m,current:()=>main.selected}
  f.change(f.a)
  await tick()
  assert.deepEqual(main.inbox.nextTurn.map(m=>m.id),['human'])
  assert.equal(f.state(r).state,'failed')
  const decision=await f.hooks['agent/pre-step']({agent:main,modelSelection:main.selected,messages:[notice]},
    ()=>assert.fail('a stale restored receipt must not enter the model'))
  assert.equal(decision.kind,'reject')
  assert.equal(f.calls.length,1)
})

test('a failed host handoff keeps a retryable diagnostic without exposing provider details',async t=>{
  const f=setup(t)
  const [r]=await f.submit('failure')
  const send=f.main.followup
  f.main.followup=()=>{throw Error('PRIVATE-ERROR')}
  await f.deliver(r,'交付')
  const [alert]=(await f.view()).summaryAlerts
  assert.equal(alert.code,'delivery')
  assert.equal(alert.retryable,true)
  assert.doesNotMatch(JSON.stringify(alert),/PRIVATE/)
  assert.equal(f.state(r).attempts,0)
  f.main.followup=send
  await f.actSummary(r.run)
  assert.equal(f.notices.length,1)
  await f.end('已汇总')
  assert.equal((await f.view()).summaryAlerts,undefined)
})

test('a manual wake cannot grant plan or delivery approval or revive a withdrawn input',async t=>{
  const f=setup(t,{approval:true})
  const [r]=await f.submit('approval')
  await assert.rejects(f.actSummary(r.run),Notice)
  assert.equal(f.calls.length,0)
  f.flow.approve(r.thread,r.run,'plan',true)
  await f.pending(1)
  await f.deliver(r,'需审批')
  await assert.rejects(f.actSummary(r.run),Notice)
  assert.equal(f.notices.length,0)
  f.room.runtime.catalog=async()=>[]
  f.flow.approve(r.thread,r.run,'final',true)
  await f.wait(r)
  assert.equal((await f.view()).summaryAlerts[0].retryable,true)
  f.db.sql('INSERT INTO group_marks VALUES(?,?,?,?)','main','u:approval',1,JSON.stringify({deleted:true}))
  f.room.runtime.catalog=async()=>f.models
  await f.actSummary(r.run)
  assert.equal(f.state(r).state,'cancelled')
  assert.equal(f.notices.length,0)
  assert.equal(f.calls.length,1)
})
