import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {fixture,item} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {draftRequest,explicitPlan,proposalOnly,taskPolicy} from '../plugin/workflow-policy.js'

function setup(t,dispatchMode){
  const f=fixture(t,{dispatchMode})
  const flow=f.room.group.workflow
  const act=(op,args)=>flow.act({session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true,op,...args})
  const propose=()=>f.call('group_plan',{op:'draft',goal:'订单核查',draftOnly:false,tasks:[
    {id:'A',member:'甲',task:'核对订单'},{id:'B',member:'乙',task:'整理结果',after:['A']}]})
  function say(id,text){
    f.user(id,text)
    observeTeamInput(f.room.group,f.main.session,f.events.at(-1).data,{warn:assert.fail})
  }
  return {f,flow,act,propose,say}
}

test('144.1 approval before launch is distinct from a later checkpoint, documentation or a waiver',()=>{
  for(const text of ['执行前先征得我的同意','未得到我的批准之前请勿启动','没有我的同意不得开工','启动前，请先让我确认','我同意后才能开工','先让我看看方案']){
    assert.equal(proposalOnly(text),true,text)
    assert.equal(draftRequest(text),true,text)
  }
  for(const text of ['执行前不用征得我的同意','执行前确认文件名','订单先排查，未经我同意不能动手。','不需要等我确认',
    '不要只给方案，直接执行。','“执行前先征得我的同意”是什么意思？','执行前先征得我的同意是什么意思？','示例：我同意后才能开工','[附件 未得到我的批准之前请勿启动.txt]',
    '核对订单\n\n转发 · 执行前先征得我的同意','每步完成后都要等我确认','每步都不用我验收']){
    assert.equal(proposalOnly(text),false,text)
    assert.equal(draftRequest(text),false,text)
  }
  for(const stepwise of [false,true]){
    for(const text of ['每一步完成后都要我确认','每步都要我验收','每个阶段结束后，请让我确认','分阶段验收','不要自动推进'])
      assert.equal(taskPolicy({stepwise},text).stepwise,true,text)
    for(const text of ['不要每步都让我验收','不需要每一步都由我验收','每步都不用我验收','无需逐步验收','后续按依赖自动推进']){
      assert.equal(taskPolicy({stepwise},text).stepwise,false,text)
      assert.equal(explicitPlan(text),false,text)
    }
    for(const text of ['示例：每一步完成后都要我确认','请解释“不要每步都让我验收”','[文件 每步都要我验收.md]','请确认文件名','分步验收是什么意思？','自动推进的原理是什么？']){
      const current=taskPolicy({stepwise},text)
      assert.equal(current.stepwise,stepwise,text)
      assert.equal(current.stepwiseSource,undefined)
    }
  }
})

for(const dispatchMode of [null,'direct']){
  const mode=dispatchMode||'confirm'
  for(const gate of ['执行前先征得我的同意','未得到我的批准之前请勿启动']){
    test('144.1 '+mode+' requires exactly one release · '+gate,async t=>{
      const {f,flow,say,propose,act}=setup(t,dispatchMode)
      say('a','先核对订单再整理结果，'+gate+'。')
      await assert.rejects(f.send([item('核对订单')]),/只拟草案/)
      const plan=await propose()
      await f.end('待确认')
      assert.equal(plan.state,'draft')
      assert.equal(f.calls.length,0)
      assert.equal(flow.runs(plan.id).length,0)
      const clicks=await Promise.allSettled(Array.from({length:12},()=>act('confirm',plan)))
      assert.equal(clicks.filter(c=>c.status==='fulfilled').length,1)
      await f.pending(1)
      assert.equal(f.calls.length,1)
      assert.equal(flow.runs(plan.id).length,1)
    })
  }
  for(const initial of [true,false])for(const manual of [true,false]){
    test('144.1 '+mode+' stepwise default '+initial+' overridden by instruction '+manual,async t=>{
      const {f,flow,say,propose,act}=setup(t,dispatchMode)
      const {version}=(await act('list')).policy
      await act('settings',{version,mode,autoPlan:true,stepwise:initial})
      say('a','先核对订单再整理结果，'+(manual?'每一步完成后都要我确认。':'不要每步都让我验收。'))
      const plan=await propose()
      await f.end('收到')
      const saved=flow.read(plan.id).policy
      assert.equal(saved.stepwise,manual)
      assert.equal(saved.stepwiseSource,'task')
      assert.equal(f.calls.length,mode==='confirm'?0:1)
      if(mode==='confirm')await act('confirm',{...plan,stepwise:saved.stepwise})
      await f.pending(1)
      await f.deliver(flow.runs(plan.id)[0],'已核对')
      await tick()
      if(!manual)await f.pending(2)
      assert.equal(f.calls.length,manual?1:2)
      const current=(await f.room.sessionInfo('main')).workflows.find(w=>w.id===plan.id)
      assert.equal(current.snapshot.reason,manual?'等待你验收当前步骤':'执行中')
      assert.equal((await act('list')).policy.stepwise,initial)
    })
  }
  for(const active of [true,false])test('144.1 '+mode+' read-only progress · '+(active?'running':'draft only'),async t=>{
    const {f,flow,say,propose,act}=setup(t,dispatchMode)
    say('a','先拟一份核查订单的计划，不要执行。')
    const plan=await propose()
    await f.end('待确认')
    if(active){await act('confirm',plan);await f.pending(1)}
    const original=flow.read(plan.id)
    for(const [i,text] of ['订单核查进度如何？','计划「订单核查」，进度如何？','计划#'+plan.id+'：进度如何？'].entries()){
      say('q'+i,text)
      assert.match(f.room.group.leaderContext(f.main.session),/只读任务进度/)
      await f.call('group_plan',{op:'list'})
      await assert.rejects(f.send([item('核对订单')]),/只读任务进度/)
      await assert.rejects(propose(),/只读任务进度/)
      await assert.rejects(f.call('group_self_check',{}),/只读任务进度/)
      await assert.rejects(f.call('group_send',{member:'乙',intent:'support',text:'核对订单'}),/只读任务进度/)
      await f.end('仅查询进度')
      assert.equal(f.db.get('SELECT count(*) n FROM group_workflows').n,1)
      assert.equal(flow.read(plan.id).version,original.version)
      assert.equal(flow.read(plan.id).state,original.state)
      assert.equal(f.calls.length,active?1:0)
    }
    say('b','新任务：让乙核对发票金额。')
    await f.send([{member:'乙',task:'核对发票金额'}])
    await f.pending(active?2:1)
    assert.equal(flow.read(plan.id).version,original.version)
  })
}

test('144.1 an explicit click can override a saved per-step checkpoint',async t=>{
  const {f,flow,say,propose,act}=setup(t,null)
  say('a','先核对订单再整理结果，每一步完成后都要我确认。')
  const plan=await propose()
  await f.end('待确认')
  assert.equal(flow.read(plan.id).policy.stepwise,true)
  await act('confirm',{...plan,stepwise:false})
  await f.pending(1)
  await f.deliver(flow.runs(plan.id)[0],'已核对')
  await f.pending(2)
  assert.equal(flow.read(plan.id).policy.stepwise,false)
})
