import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {toolEvents} from '../plugin/task-evidence.js'

const answers=async f=>(await f.room.sessionInfo('main')).group.filter(m=>m.key.startsWith('a:'))
const last=async f=>(await answers(f)).at(-1)?.dispatchCheck?.state

test('154 missing assignments, execution and deliveries stay visible with no tool call',async t=>{
  const f=fixture(t)
  const lines=[
    '刚把任务分给甲了。','甲正在修改订单。','我已把订单转给甲。','甲已经开始修改订单。',
    '本次由甲接手，正在执行。','甲接到了我发出的任务。','甲已经把两个文件改完并交付。',
    '甲已完成修改，文件已交付。','订单已由甲处理完毕，测试全部通过。','甲提交了最终成果，已通过验收。',
    '甲已修复订单导出。','甲已接单并完成修改。','已派给甲，甲已完成。','甲已经把订单修改完了。',
    '- **@甲** 已完成修改。','本轮任务已由甲完成。','甲已交付，乙暂未完成。'
  ]
  for(const [i,line] of lines.entries()){
    f.user('q'+i,'让甲修改订单')
    await f.end(line)
  }
  const replies=await answers(f)
  assert.equal(replies.length,lines.length)
  for(const m of replies)assert.ok(m.dispatchCheck,m.text)
  assert.equal(f.calls.length,0)
  assert.equal(f.db.get('SELECT count(*) n FROM group_dispatches').n,0)
})

test('154 quotes, conditions, corrections, intent and non-team replies are not progress assertions',async t=>{
  const f=fixture(t)
  const lines=[
    '甲并未完成。','甲还没开始修改订单。','不代表甲已完成修改。','我不会派单给甲。','我不建议派单给甲。',
    '我想让甲修改订单。','如果甲完成任务，我会通知你。','假设已派给甲，甲已完成修改。','甲已完成修改后，再上传。',
    '甲已经完成了吗？','甲正在修改订单？','甲已经接单，实际上尚未派单。','甲已完成，实际未交付。',
    '甲已完成的说法不准确。','上轮甲已经开始修改订单。','曾经派发给甲。','你说甲已经完成。',
    '引用：甲已完成。乙已经接单。','原文是“甲已修复订单导出”。','示例中的「乙已接单」只是一种措辞。',
    '"甲已完成修改。"','> 甲已完成修改。已派给乙。','```txt\n甲已开始执行。\n甲已交付。\n```',
    '订单已接单，商户正在备货。','我已完成分析。','文件已交付。','甲方已完成合同约定。',
    '我已检查派单记录。','我已完成派单功能的开发。','我已把资料交给甲供参考。','已授权派单给甲。'
  ]
  for(const [i,line] of lines.entries()){
    f.user('q'+i,'普通咨询')
    await f.end(line)
  }
  const replies=await answers(f)
  assert.equal(replies.length,lines.length)
  for(const m of replies)assert.equal(m.dispatchCheck,undefined,m.text)
  assert.equal(f.calls.length,0)
})

test('154 long replies retain quote and code context across the old scan boundary',async t=>{
  const f=fixture(t)
  const long='普通说明。'.repeat(2000)
  const cases=[
    [long+'\n甲已经开始修改订单。','missing'],
    [long+'甲已交付文件。','delivery'],
    ['说明“'+long+'甲已完成修改。”',undefined],
    ['```text\n'+long+'\n已派给甲。甲已完成修改。\n```',undefined],
    ['```text\n'+long+'\n甲已完成修改。\n```\n我已经把任务交给甲。','missing'],
    ['“'+long.repeat(7)+'甲已交付。”',undefined],
    ['文'.repeat(65529)+'。甲已经完成了吗？',undefined]
  ]
  for(const [i,[line]] of cases.entries()){
    f.user('q'+i,'核对订单')
    await f.end(line)
  }
  assert.deepEqual((await answers(f)).map(m=>m.dispatchCheck?.state),cases.map(([,state])=>state))
  assert.equal(f.calls.length,0)
})

for(const [line,expected] of [
  ['已派给甲，甲正在修改订单。',undefined],
  ['已派给甲和乙。','partial'],
  ['我已向乙派单。','partial'],
  ['甲已经接单。乙正在执行。','execution'],
  ['甲已接单并完成修改。','delivery'],
  ['已派给甲，已完成修改。','delivery'],
  ['甲已经把订单修改完了。','delivery']
])test('154 one real recipient cannot prove additional work or delivery · '+line,async t=>{
  const f=fixture(t)
  f.user('q','核对订单')
  await f.send([item('核对清单')])
  await f.pending(1)
  await f.end(line)
  assert.equal(await last(f),expected)
  assert.equal(f.calls.length,1)
})

test('154 overlapping literal names identify the right recipient, including after reload',async t=>{
  const f=fixture(t,{extras:['甲(二)']})
  f.user('q','核对订单')
  const [a]=await f.send([item('核对清单')])
  await f.pending(1)
  await f.deliver(a,'清单已核对')
  await f.end('甲(二)已完成核对。')
  assert.equal(await last(f),'delivery')
  await f.restart()
  assert.equal(await last(f),'delivery')
})

test('154 successful tools and a later delivery cannot backdate a completion claim',async t=>{
  const f=fixture(t)
  f.user('q','核对订单')
  const [a]=await f.send([item('核对清单')])
  await f.pending(1)
  const trace=toolEvents(f.db),event={name:'read',arguments:{file_path:'PRIVATE'}}
  const link={project:{kind:'team'},thread:a.thread,agent:f.a,run:a.run}
  trace.begin(event,link)
  trace.end(event,false,link)
  await f.end('甲已完成订单核对。')
  assert.equal(await last(f),'delivery')
  await f.deliver(a,'已核对清单。')
  await f.end('甲已完成订单核对。')
  await f.restart()
  const messages=await answers(f)
  assert.deepEqual(messages.map(m=>m.dispatchCheck?.state),['delivery',undefined])
  assert.doesNotMatch(JSON.stringify(messages[0].dispatchCheck),/PRIVATE/)
  f.user('new','继续核对另一批订单')
  await f.end('甲已完成订单核对。')
  assert.equal(await last(f),'delivery')
  assert.equal(f.calls.length,1)
})

for(const accept of [false,true])test('154 receipt summary distinguishes delivery from acceptance · '+accept,async t=>{
  const f=fixture(t)
  f.user('q','核对订单')
  const [a]=await f.send([item('核对清单')])
  await f.pending(1)
  await f.end('甲已经接单。')
  await f.deliver(a,'清单数量为三项。')
  if(accept)await f.call('group_review',{decisions:[{run:a.run,action:'accept',reason:'已按明细核对。'}]})
  await f.end('甲提交了最终成果，已通过验收。')
  assert.equal(await last(f),accept?undefined:'acceptance')
  const source=(await f.room.sessionInfo('main')).projects[0].workStatus.evidence.source
  f.db.sql('INSERT INTO group_marks VALUES(?,?,?,?)','main',source,1,JSON.stringify({deleted:true}))
  assert.equal(await last(f),'delivery')
})

test('154 the author can be credited in a review, a reviewer still needs their own delivery',async t=>{
  const f=fixture(t)
  f.user('q','甲核对清单，乙复核')
  const [a]=await f.send([item('核对清单')])
  await f.pending(1)
  await f.end('甲正在核对。')
  await f.deliver(a,'三笔订单。')
  await f.call('group_review',{decisions:[{run:a.run,action:'review',member:'乙',reason:'复核订单数量'}]})
  await f.pending(2)
  await f.end('甲已完成。已派给乙复核。乙已完成复核。')
  assert.deepEqual((await answers(f)).map(m=>m.dispatchCheck?.state),[undefined,'delivery'])
  assert.equal(f.calls.length,2)
})
