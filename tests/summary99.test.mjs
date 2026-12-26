import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {checkedPoints,summaryPoints} from '../plugin/summary-check.js'
import {pendingActivity} from '../plugin/session-activity.js'

const request='帮我分析两个方案\n1. 看导出速度\n2. 对比资源用量'
const result='分页耗时 2 秒，峰值内存 50 MB。'
const complete='1. 分页耗时 2 秒。\n2. 峰值内存 50 MB。'
const snapshot=async f=>f.room.sessionInfo('main')
const root=data=>data.group.find(m=>m.key==='u:A')
async function setup(t,text=request){
  const f=fixture(t)
  f.user('A',text)
  const [job]=await f.send([item('给出结论与依据')])
  await f.pending(1)
  await f.end('已委派')
  f.job=job
  return f
}

test('bullet lists, decimal values, code and empty headings do not invent confirmations',()=>{
  const points=summaryPoints({request:'需求\n- 导出速度\n- 资源用量',anchor:'u:A',results:[]})
  assert.deepEqual(points.map(p=>p.title),['导出速度','资源用量'])
  assert.deepEqual(checkedPoints(points,'**1.** 两秒。\n2. 待补充').map(p=>p.found),[true,false])
  assert.deepEqual(checkedPoints(points,'1.5\n~~~\n2. code\n~~~').map(p=>p.found),[false,false])
  assert.deepEqual(summaryPoints({request:'版本 1.2.3',anchor:'u:A',results:[]}),[])
})

test('one missing requirement retries only the summary, keeps the first reply and never runs an assignment twice',async t=>{
  const f=await setup(t)
  await f.deliver(f.job,result)
  assert.equal(parse(f.notices[0]).points.length,2)
  await f.end('1. 导出耗时 2 秒。')
  assert.equal(f.notices.length,2)
  assert.deepEqual(parse(f.notices[1]).missingPoints,[2])
  assert.equal(f.notices[1].source.summaryOnly,true)
  assert.deepEqual(parse(f.notices[1]).results[0].actions,[])
  await assert.rejects(f.call('group_review',{decisions:[{run:f.job.run,action:'rework',reason:'不应重新派发'}]}))
  assert.ok(f.guard('write'))
  await f.end(complete)
  await f.restart()
  const d=await snapshot(f)
  assert.equal(d.group.filter(m=>m.replyTo==='u:A').length,2)
  assert.equal(f.calls.length,1)
  assert.equal(root(d).leaderTasks.state,'done')
  assert.equal(root(d).delivery80.automatic,true)
  assert.equal(pendingActivity(d).pending,0)
})

test('a second incomplete summary stays visible under the original question after restart and stops retrying',async t=>{
  const f=await setup(t)
  await f.deliver(f.job,result)
  await f.end('1. 导出耗时 2 秒。')
  await f.end('1. 用时两秒。')
  await f.restart()
  await f.dispatch.wake('main')
  const d=await snapshot(f)
  assert.equal(f.notices.length,2)
  assert.equal(f.calls.length,1)
  assert.equal(root(d).leaderTasks.state,'blocked')
  assert.match(root(d).leaderTasks.items.at(-1).title,/资源用量/)
  assert.match(d.projects[0].summaryGap,/第 2 项/)
  assert.equal(root(d).delivery80,undefined)
  assert.equal(pendingActivity(d).pending,1)
})

test('linked addenda belong to the correct user request even after unrelated input',async t=>{
  const f=await setup(t,'分析导出耗时')
  f.user('B','顺便告诉我，峰值内存是多少？')
  f.room.group.followups.observe(f.main.session,f.events.at(-1).data)
  await f.end('已记录')
  f.user('C','介绍无关项目')
  await f.end('另一个回答')
  await f.deliver(f.job,result)
  const payload=parse(f.notices[0])
  assert.deepEqual(payload.points.map(p=>p.source),['u:A','u:B'])
  assert.doesNotMatch(JSON.stringify(payload),/无关项目/)
  await f.end(complete)
  assert.equal(f.notices.length,1)
  const d=await snapshot(f)
  assert.equal(root(d).leaderTasks.items.filter(i=>i.source==='u:B'&&i.state==='done').length,1)
  assert.equal(root(d).delivery80.automatic,true)
})

test('asking the user or stopping the turn cannot trigger a summary retry',async t=>{
  for(const reason of ['ask','abort']){
    const f=await setup(t)
    await f.deliver(f.job,result)
    if(reason==='ask')await f.call('group_review',{decisions:[{run:f.job.run,action:'ask',reason:'缺少环境信息'}]})
    await f.end('请补充环境',reason==='abort'?{kind:'aborted',reason:{kind:'user'}}:undefined)
    assert.equal(f.notices.length,1)
    assert.equal(root(await snapshot(f)).delivery80,undefined)
  }
})

test('steering the correction preserves the missing item and cannot open a new review turn',async t=>{
  const f=await setup(t)
  await f.deliver(f.job,result)
  await f.end('1. 分页用时两秒。')
  assert.equal(f.notices[1].source.summaryOnly,true)
  f.user('other','另一个问题，介绍一下这个项目')
  await f.end('1. 项目说明。\n2. 主要功能。')
  await f.dispatch.wake('main')
  await f.restart()
  assert.equal(f.notices.length,2)
  assert.equal(f.calls.length,1)
  const d=await snapshot(f)
  assert.match(d.projects[0].summaryGap,/第 2 项/)
  assert.equal(root(d).delivery80,undefined)
})

test('failed admission of a correction cannot fall back to a new ordinary review',async t=>{
  const f=await setup(t)
  await f.deliver(f.job,result)
  f.main.followup=()=>{throw Error('inbox unavailable')}
  await f.end('1. 结果为两秒。')
  await f.dispatch.wake('main')
  assert.equal(f.state(f.job).state,'failed')
  assert.equal(f.calls.length,1)
  assert.equal(f.notices.length,1)
  assert.equal(root(await snapshot(f)).delivery80,undefined)
})
