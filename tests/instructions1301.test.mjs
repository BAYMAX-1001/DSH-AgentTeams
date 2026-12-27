import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {controlIntent} from '../plugin/group-followups.js'
import {delegation} from '../plugin/delegation-scope.js'
import {workToolDenial} from '../plugin/policy.js'

const say=(f,id,text)=>{
  f.user(id,text)
  return observeTeamInput(f.room.group,f.main.session,f.events.at(-1).data)
}
const info=f=>f.room.sessionInfo('main')
const work=f=>f.room.group.control.work
const scope=f=>({session:'main',bindingId:f.room.workspace.route('main').bindingId,team:f.team,confirmed:true})
const check=(f,i,name,host=false)=>workToolDenial(f.room.group.control,
  {run:f.calls[i].task.run,agent:f.calls[i].member.id,project:{kind:'team'}},
  {name,host,agent:{session:{header:{parentSession:'main'}}}})
async function plan(f,text='核对并修正订单导出',extra=[]){
  say(f,'a',text)
  const draft=await f.call('group_plan',{op:'draft',goal:'核对并修正订单导出',tasks:[
    {id:'a',member:'甲',task:'核查订单导出故障'},
    {id:'b',member:'乙',task:'修正订单导出逻辑',after:['a']},...extra]})
  await f.end('已安排')
  if(draft.state==='draft')await f.room.group.workflow.act({...scope(f),...draft,op:'confirm'})
  await f.pending(1)
}
async function deliver(f){
  await f.deliver({run:f.calls[0].task.run,thread:f.calls[0].task.id},'订单缺少分页。')
  await f.room.group.workflow.recover()
}

test('130.1 explicit named exclusions do not turn into a leader-only instruction',async t=>{
  for(const [s,member] of [['这次排查订单只找乙，不要让其他人参与。','乙'],['订单漏导的原因由乙一人排查。','乙'],
    ['这个订单问题除了乙以外都不要参与。','乙'],['这次的订单排查不要派给乙，交给甲。','甲']]){
    const f=fixture(t)
    say(f,'a',s)
    await assert.rejects(f.send([item('排查订单',member==='甲'?'乙':'甲')]),/仅|指定/)
    await f.send([item('排查订单',member)])
    await f.pending(1)
    assert.equal(f.calls[0].member.name,member)
  }
  const roster=[{name:'甲',id:'1'},{name:'乙',id:'2'},{name:'乙',id:'3'}]
  assert.equal(delegation('订单仅找乙',roster).scope,'choose')
  assert.equal(delegation('不要派给其他人',roster).scope,'solo')
  assert.deepEqual(delegation('不要派给乙',roster).members,[roster[0]])
  assert.equal(delegation('只让甲排查，甲不要参与',roster).scope,'choose')
})

test('130.1 approval language controls the original dispatch and active plan without interpreting reports',async t=>{
  for(const s of ['可以继续定位，没收到我明确同意之前不许动代码。','修复这步卡一下，我看完排查结果再决定。',
    '接下来的代码修改都要我授权。','修改代码要先征得我的同意。']){
    assert.equal(controlIntent(s).confirmation,true)
    const f=fixture(t)
    say(f,'a',s)
    await assert.rejects(f.send([item('修改订单逻辑','乙')]),/暂停|批准/)
    assert.equal(f.calls.length,0)
  }
  for(const s of ['不用等我批准，排查完成直接修复。','修复不需要经我同意','修改代码要先征得我的同意吗？',
    '同事说：修改代码要先征得我的同意。','“我同意修复，但不要发布。”','我不同意修复，但不要发布。'])
    assert.equal(controlIntent(s),undefined,s)
})

test('130.1 no-change first instruction allows the investigation and blocks modification without inventing an approval',async t=>{
  const f=fixture(t)
  await plan(f,'只排查订单，不要修改代码。')
  assert.ok(check(f,0,'edit'))
  await deliver(f)
  const entry=(await info(f)).workControls[0]
  assert.equal(entry.mode,'hold')
  assert.equal(entry.confirmation,undefined)
  assert.equal(f.calls.length,1)
})

test('a standalone inspection keeps the read-only tool limit without a spurious repair approval',async t=>{
  const f=fixture(t)
  say(f,'inspect','只读检查 src/orders.js')
  await assert.rejects(f.send([item('修改 src/orders.js','乙')]),/分析/)
  await f.send([item('只读检查 src/orders.js','乙')])
  await f.pending(1)
  assert.equal(work(f).state('main','u:inspect'),undefined)
  assert.match(check(f,0,'edit'),/只读/)
})

test('130.1 a named read-only instruction applies only to its active subject',async t=>{
  const f=fixture(t)
  await plan(f)
  assert.equal(say(f,'other','本轮只允许乙查询库存漏导原因。'),undefined)
  await f.end('收到')
  assert.equal(work(f).state('main','u:a'),undefined)
  assert.equal(say(f,'gate','本轮只允许乙查询订单漏导原因。').mode,'hold')
  await f.end('收到')
  await deliver(f)
  assert.equal(f.calls.length,1)
  assert.equal(f.room.group.instructions.allowed(f.room.group.instructions.list('main','u:a'),f.a),false)
})

test('130.1 a generic continue cannot release an approval, a scoped approval starts one local repair',async t=>{
  const f=fixture(t)
  await plan(f)
  assert.equal(say(f,'gate','修改代码要先征得我的同意。').mode,'hold')
  await f.end('已暂停写入')
  await deliver(f)
  await f.restart()
  const entry=(await info(f)).workControls[0]
  assert.equal(entry.confirmation,true)
  const denied=say(f,'again','继续')
  assert.match(denied.message,/批准/)
  await f.end('批准修复')
  assert.equal(f.calls.length,1)
  assert.equal(work(f).state('main','u:a').mode,'hold')
  const yes=say(f,'go','我同意修复，但不要发布。')
  assert.equal(yes.mode,'release')
  await f.pending(2)
  assert.equal(check(f,1,'edit'),undefined)
  assert.match(check(f,1,'bash'),/禁止发布/)
  assert.match(check(f,1,'write',true),/禁止发布/)
  await assert.rejects(work(f).act({...scope(f),...entry,op:'release'}))
  const rules=f.room.group.instructions.list('main','u:a')
  assert.throws(()=>f.room.group.instructions.assert(rules,f.b,{task:'推送并上线'}),/禁止发布/)
  assert.equal(f.calls.length,2)
})

test('130.1 panel approval validates the original gate revision, a single-run wake cannot bypass it',async t=>{
  const f=fixture(t)
  await plan(f,'先排查订单，修复必须经我批准。')
  const original=(await info(f)).workControls[0]
  await assert.rejects(work(f).act({...scope(f),...original,run:f.calls[0].task.run,op:'wake'}))
  await deliver(f)
  const latest=(await info(f)).workControls[0]
  await work(f).act({...scope(f),...latest,op:'release'})
  await f.pending(2)
  assert.equal(f.calls.length,2)
  await assert.rejects(work(f).act({...scope(f),...latest,op:'release'}))
})
