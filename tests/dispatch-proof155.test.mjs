import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {dispatchClaims} from '../plugin/dispatch-claims.js'

const answers=async f=>(await f.room.sessionInfo('main')).group.filter(m=>m.key.startsWith('a:'))
const state=async f=>(await answers(f)).at(-1)?.dispatchCheck?.state
const pair='请让甲和乙分别核对订单并修改'

test('155 independent actions before a question and failure in a work item still require receipts',async t=>{
  const f=fixture(t)
  const claims=[
    '已派给甲，是否继续？','已经按照用户的要求派发下去修改，是否还需要同步更新测试？',
    '已把未完成的订单派给甲。','已派给甲并让他处理未完成的订单。','已安排甲负责。',
    '已让甲负责订单导出。','订单导出已经交由甲处理。','甲已接单，是否需要我跟进？',
    '甲已完成修改，可以验收了吗？','甲已经修复了文件读取失败的问题。','甲在处理了。'
  ]
  const controls=[
    '已派给甲了吗？','已派给甲，对吗？','已派给甲，是否属实？','甲已完成，请问是否准确？',
    '甲尚未完成。','甲还没完成任务，是否需要帮助？','已派给甲，但实际未派单。',
    '如果已派给甲，是否继续？','甲已完成的说法不准确。','这次派单失败，是否继续？',
    '我已让你确认修改范围。','我已经把资料交由甲供参考。','我正准备让甲负责。',
    '引用：甲完成了修改，是否继续？','我正在核实是否已派给甲，是否继续？'
  ]
  for(const [i,text] of [...claims,...controls].entries()){
    f.user('u'+i,'请让甲修复订单导出')
    await f.end(text)
  }
  const replies=await answers(f)
  assert.equal(replies.length,claims.length+controls.length)
  for(const [i,m] of replies.entries())assert.equal(!!m.dispatchCheck,i<claims.length,m.text)
  assert.equal(f.calls.length,0)
  assert.equal(f.db.get('SELECT count(*) n FROM group_dispatches').n,0)
})

for(const text of [
  '我已经把这项任务交由乙负责。','已派给甲，乙两人。','两个任务都已经派发了，甲负责核对，乙负责修改。',
  '两位成员都已接单。','已派给两位成员。','已派给所有成员。','团队已完成修改。'
])test('155 a single recipient cannot stand in for two · '+text,async t=>{
  const f=fixture(t)
  f.user('u',pair)
  const [job]=await f.send([item('修改订单')])
  await f.pending(1)
  await f.deliver(job,'已修复订单')
  await f.end(text)
  assert.equal(await state(f),'partial')
  assert.equal(f.calls.length,1)
})

for(const text of [
  '团队已完成修改。','两位成员都已完成修改。','所有成员均已完成修改。','甲乙都已完成修改。',
  '全体成员已完成修改。','甲、乙均已完成修改。'
])test('155 delivery of just one named participant does not prove the whole team · '+text,async t=>{
  const f=fixture(t)
  f.user('u',pair)
  const [a,b]=await f.send([item('修改订单'),item('核对订单','乙')])
  await f.pending(2)
  await f.deliver(a,'已修复订单')
  await f.end(text)
  assert.equal(await state(f),'delivery')
  await f.deliver(b,'已核实订单')
  await f.restart()
  assert.equal((await answers(f))[0].dispatchCheck.state,'delivery')
  assert.equal(f.calls.length,2)
})

for(const [text,same,warning] of [
  ['两个任务都已经派发了。',true,undefined],
  ['两位成员都已接单。',true,'partial'],
  ['所有成员均已完成修改。',false,undefined],
  ['两位成员已通过验收。',false,'acceptance'],
  ['甲乙都已交付。',false,undefined]
])test('155 receipts are scoped to this request and distinguish people, jobs and acceptance · '+text,async t=>{
  const f=fixture(t,{extras:['丙']})
  f.user('u',same?'请让甲核对两笔订单':pair)
  const [a,b]=await f.send([item('修改订单'),item('核对订单',same?'甲':'乙')])
  await f.pending(2)
  await f.deliver(a,'已修复订单')
  await f.deliver(b,'已核实订单')
  await f.end(text)
  assert.equal(await state(f),warning)
  assert.equal(f.calls.length,2)
})

test('155 adjacent names with a common prefix still prefer the longest literal member name',()=>{
  const roster=[{id:'literal',name:'甲乙'},{id:'a',name:'甲'},{id:'b',name:'乙'}]
  assert.deepEqual(dispatchClaims('甲乙都已完成修改。',roster)[0].members,['literal'])
  assert.deepEqual(dispatchClaims('甲乙都已完成修改。',roster.slice(1))[0].members,['a','b'])
})
