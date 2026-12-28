import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {Notice} from '../plugin/store.js'

const info=(f,id='main')=>f.room.sessionInfo(id)
const cmd=(f,op,args={},session='main')=>f.room.group.workflow.act({session,team:f.team,
  bindingId:f.room.workspace.route(session).bindingId,op,...args})
async function change(f,mode,autoPlan,session='main'){
  const {version}=(await info(f,session)).dispatchPolicy
  return cmd(f,'settings',{mode,autoPlan,version},session)
}
const plan={op:'draft',goal:'检查分页',tasks:[
  {id:'A',member:'甲',task:'查明原因'},{id:'B',member:'乙',task:'验证边界',after:['A']}]}
const policy=f=>f.room.group.leaderPrompt(f.team,'main',f.room.workspace.route('main').bindingId)

test('a collaborative plan waits for both independent deliveries, then passes both to the next step once',async t=>{
  const f=fixture(t)
  f.user('joint','并行排查后汇总')
  const w=await f.call('group_plan',{op:'draft',goal:'排查并汇总',tasks:[
    {id:'A',task:'定位问题',members:['甲','乙'],duties:['查看页面','查看服务']},
    {id:'B',task:'汇总交付',member:'甲',after:['A']}]})
  assert.equal(w.automatic,true)
  await f.pending(2)
  const wf=f.room.group.workflow
  const [a,b]=wf.runs(w.id)
  assert.notEqual(a.thread,b.thread)
  assert.equal(wf.step(a.run).stageId,'A')
  assert.equal(wf.step(b.run).stageId,'A')
  assert.match(wf.prompt(a.run),/查看页面/)
  assert.doesNotMatch(wf.prompt(a.run),/查看服务/)
  assert.match(wf.prompt(b.run),/查看服务/)
  await f.deliver(a,'甲的独立结论')
  await wf.wake('main')
  assert.equal(wf.runs(w.id).length,2)
  await f.deliver(b,'乙的独立结论')
  await f.pending(3)
  const join=wf.runs(w.id)[2]
  assert.deepEqual(wf.step(join.run).afterRuns,[a.run,b.run])
  assert.match(wf.prompt(join.run),/甲的独立结论/)
  assert.match(wf.prompt(join.run),/乙的独立结论/)
  await f.deliver(join,'汇总完成')
  await wf.wake('main')
  assert.equal(wf.runs(w.id).length,3)
  assert.equal((await info(f)).workflows[0].state,'done')
})

test('team defaults follow team edits, per-session choices persist and can be reset without cross-session changes',async t=>{
  const f=fixture(t)
  const team=()=>f.db.profiles().find(a=>a.id===f.team)
  const before=(await info(f)).dispatchPolicy
  assert.equal(before.mode,'direct')
  assert.equal(before.autoPlan,true)
  f.db.save({...team(),dispatchMode:'confirm',autoPlan:false},f.models)
  assert.equal((await info(f)).dispatchPolicy.autoPlan,false)
  assert.match(policy(f),/关闭了自动多步计划/)
  await assert.rejects(cmd(f,'settings',{version:before.version,mode:'direct',autoPlan:true}),Notice)
  const local=await change(f,'confirm',true)
  assert.equal(local.local,true)
  assert.equal((await info(f,'other')).dispatchPolicy.autoPlan,false)
  assert.match(policy(f),/草案须由用户在主会话确认/)
  assert.doesNotMatch(policy(f),/在任务进度确认/)
  await f.restart()
  assert.deepEqual((await info(f)).dispatchPolicy,local)
  f.db.save({...team(),dispatchMode:'direct',autoPlan:true},f.models)
  assert.equal((await info(f)).dispatchPolicy.mode,'confirm')
  assert.equal((await info(f,'other')).dispatchPolicy.mode,'direct')
  const reset=await change(f,'inherit')
  assert.equal(reset.local,false)
  assert.equal(reset.mode,'direct')
  await assert.rejects(change(f,'bad',true),Notice)
  await assert.rejects(change(f,'confirm',1),Notice)
  await assert.rejects(cmd(f,'settings',{bindingId:'old',mode:'direct',version:reset.version,autoPlan:true}),Notice)
})

test('default direct mode schedules new plans once in dependency order and survives a later preference change',async t=>{
  const f=fixture(t)
  f.user('request','请排查后验证')
  const w=await f.call('group_plan',plan)
  assert.equal(w.state,'active')
  assert.equal(w.automatic,true)
  await f.pending(1)
  const wf=f.room.group.workflow
  assert.equal(f.calls[0].member.id,f.a)
  const [one]=wf.runs(w.id)
  assert.match(wf.prompt(one.run),/按委派设置自动启动/)
  await assert.rejects(f.call('group_plan',plan),Notice)
  await assert.rejects(f.send([item('不能再次委派')]),Notice)
  await change(f,'confirm',false)
  await f.deliver(one,'检查完成')
  await f.pending(2)
  const two=wf.runs(w.id)[1]
  assert.equal(f.calls[1].member.id,f.b)
  assert.match(wf.prompt(two.run),/检查完成/)
  await f.deliver(two,'已验证')
  assert.equal(wf.read(w.id).state,'done')
})

for(const autoPlan of [false,true])test('ordinary assignments have no plan confirmation, autoPlan='+autoPlan,async t=>{
  const f=fixture(t)
  await change(f,'confirm',autoPlan)
  f.user('first','仅查一下分页')
  await assert.rejects(f.call('group_plan',{op:'settings',mode:'direct',autoPlan:true}),Notice)
  if(!autoPlan){
    assert.deepEqual((await f.call('group_plan',{op:'list'})).policy,{autoPlan:false})
    await assert.rejects(f.call('group_plan',plan),/已关闭自动多步计划/)
    assert.equal((await info(f)).workflows.length,0)
  }
  const [r]=await f.send([item('普通分工')])
  await f.pending(1)
  await f.deliver(r,'核对完成')
  assert.equal(f.db.detail(r.thread).status,'done')
  assert.equal(f.db.get('SELECT COUNT(*) n FROM decisions').n,0)
  if(!autoPlan){
    const manual=await cmd(f,'draft',{goal:'手动计划',tasks:[{id:'A',task:'手动测试',member:f.a}]})
    assert.equal(manual.state,'draft')
  }
})

test('request for a draft never starts work by switching settings or editing, and skip is a single normal assignment',async t=>{
  const f=fixture(t)
  await change(f,'confirm',true)
  f.user('check','排查后验证')
  const w=await f.call('group_plan',plan)
  assert.equal(w.state,'draft')
  assert.match(w.notice,/主会话核对草案/)
  assert.equal(f.calls.length,0)
  await change(f,'direct',false)
  await assert.rejects(f.call('group_plan',{...plan,op:'edit',id:w.id,version:w.version}),Notice)
  assert.equal(f.calls.length,0)
  const member=(await info(f)).members.find(m=>m.id===f.b)
  const args={id:w.id,version:w.version,member:f.b,memberRevision:member.revision,text:'查明原因并验证边界',confirmed:true}
  for(const extra of [{confirmed:false},{memberRevision:-1},{member:f.leader},{version:3}])
    await assert.rejects(cmd(f,'skip',{...args,...extra}),Notice)
  await assert.rejects(f.call('group_plan',{op:'skip',...args}),Notice)
  assert.equal(f.calls.length,0)
  const attempts=await Promise.allSettled([cmd(f,'skip',args),cmd(f,'skip',args)])
  const wins=attempts.filter(r=>r.status==='fulfilled')
  assert.equal(wins.length,1)
  const r=wins[0].value
  await f.pending(1)
  assert.equal(r.anchor,'u:check')
  assert.equal(f.calls[0].member.id,f.b)
  const data=await info(f)
  assert.equal(data.workflows.length,0)
  assert.equal(data.dispatchPolicy.autoPlan,false)
  assert.equal(data.callChains[0].nodes.length,1)
  assert.equal(data.callChains[0].key,'u:check')
  assert.equal(f.room.group.workflow.step(r.run),undefined)
  await f.deliver(r,'复核成功')
  await f.end('已委派一次')
  assert.equal(f.notices.length,1)
})

test('direct plans still respect draft-only intent and team approval gates',async t=>{
  const f=fixture(t,{approval:true})
  f.user('only','仅起草，等我确认')
  assert.equal((await f.call('group_plan',plan)).state,'draft')
  f.user('manual','给我看看')
  assert.equal((await f.call('group_plan',{...plan,draftOnly:true})).state,'draft')
  f.user('gate','排查后验证')
  const w=await f.call('group_plan',plan)
  const [one]=f.room.group.workflow.runs(w.id)
  assert.equal((await f.wait(one)).status,'approval')
  assert.equal(f.calls.length,0)
  f.flow.approve(one.thread,one.run,'plan',true)
  await f.pending(1)
  assert.equal((await f.deliver(one,'核对成功')).status,'approval')
  assert.equal(f.calls.length,1)
})

test('skipping a draft never bypasses team approval or changes the next plan',async t=>{
  const f=fixture(t,{approval:true})
  await change(f,'confirm',true)
  f.user('approval','检查分页并验证')
  const draft=await f.call('group_plan',{...plan,mode:'direct',confirmed:true})
  assert.equal(draft.state,'draft')
  const member=(await info(f)).members.find(a=>a.id===f.a)
  const r=await cmd(f,'skip',{id:draft.id,version:draft.version,member:f.a,memberRevision:member.revision,
    text:'独立核对原因和验证结果',confirmed:true})
  assert.equal((await f.wait(r)).waiting.slot,'plan')
  assert.equal(f.calls.length,0)
  f.flow.approve(r.thread,r.run,'plan',true)
  await f.pending(1)
  assert.equal((await f.deliver(r,'已验证')).waiting.slot,'final')
  f.flow.approve(r.thread,r.run,'final',true)
  await f.wait(r)
  f.user('second','再验证导出数量')
  assert.equal((await f.call('group_plan',plan)).state,'draft')
  assert.equal(f.calls.length,1)
})

test('disabling automatic plans preserves existing drafts, reset does not release them, and stale edits cannot skip',async t=>{
  const f=fixture(t)
  f.user('old','只生成计划')
  const draft=await f.call('group_plan',plan)
  await change(f,'confirm',false)
  await change(f,'inherit')
  await f.restart()
  const data=await info(f)
  assert.equal(data.workflows[0].state,'draft')
  assert.equal(data.dispatchPolicy.local,false)
  assert.equal(f.calls.length,0)
  const member=data.members.find(a=>a.id===f.a)
  f.db.sql('INSERT INTO group_marks(session,item,data) VALUES(?,?,?)','main','u:old',JSON.stringify({edited:true}))
  await assert.rejects(cmd(f,'skip',{id:draft.id,version:draft.version,member:f.a,memberRevision:member.revision,
    text:'请执行先前要求',confirmed:true}),Notice)
  assert.equal((await info(f)).workflows[0].draft.length,2)
  assert.equal(f.calls.length,0)
})
