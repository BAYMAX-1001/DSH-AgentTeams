import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {dispatchClaims} from '../plugin/dispatch-claims.js'
import {attachDispatchChecks} from '../plugin/dispatch-proof.js'

const roster=[{id:'a',name:'甲'},{id:'b',name:'乙'}]
const answers=async f=>(await f.room.sessionInfo('main')).group.filter(m=>m.key.startsWith('a:'))
const last=async f=>(await answers(f)).at(-1)?.dispatchCheck

test('a question asking for an opinion preserves the preceding dispatch, a verification question does not',async t=>{
  const f=fixture(t)
  const claims=['已派给甲，你看可以吗？','已派给甲，您看这样安排合适吗？','已派给甲，是否继续？',
    '甲已修复导出失败。','甲已完成这两项修改，你觉得怎么样？']
  const controls=['已派给甲了吗？','已派给甲，你看对吗？','已派给甲，是否属实？','已派给甲，你看可以确认一下吗？',
    '已派给甲了吗，你看可以吗？','我是不是已派给甲，你看可以吗？','请确认已派给甲，你看可以吗？',
    '如果已派给甲，你看可以吗？','假设甲完成两项任务，我也已验收。','甲已交付，我已验收通过的说法不准确。',
    '已派给甲，但实际没有派单。','我准备派给甲。','甲还没完成。','甲完成了吗？','我会等甲完成。',
    '“已派给甲，你看可以吗？”','引用：甲完成了两项修改。','甲修复失败。']
  for(const [i,text] of [...claims,...controls].entries()){
    f.user('q'+i,'核对清单')
    await f.end(text)
  }
  const replies=await answers(f)
  assert.equal(replies.length,claims.length+controls.length)
  for(const [i,m] of replies.entries())assert.equal(Boolean(m.dispatchCheck),i<claims.length,m.text)
  assert.equal(f.calls.length,0)
  assert.equal(f.db.get('SELECT count(*) n FROM group_dispatches').n,0)
})

test('a sibling needs its own receipt and a second job cannot borrow another member’s delivery',async t=>{
  const f=fixture(t)
  const cases=[
    ['我已经派给甲，乙也已接单。',false,'execution'],
    ['甲已完成导出，乙还在处理中。',false,'execution'],
    ['已派给甲两项任务。',false,'partial'],
    ['已派给甲两项任务。',true,'partial'],
    ['甲已完成这两项修改。',true,'delivery'],
    ['甲两项都已完成。',true,'delivery'],
    ['已派给甲和乙各两项任务。',true,'partial'],
    ['已派给甲和乙两项任务。',true,undefined],
    ['甲已完成两个文件的修改，我已完成分析。',true,undefined],
    ['甲已交付，我还未验收。',true,undefined]
  ]
  let n=0
  for(const [i,[text,both,expected]] of cases.entries()){
    f.user('q'+i,'核对清单')
    const jobs=await f.send([item('检查导出'),...both?[item('检查对账','乙')]:[]])
    await f.pending(n+=jobs.length)
    for(const job of jobs)await f.deliver(job,'PRIVATE-CONTENT')
    await f.end(text)
    const check=await last(f)
    assert.equal(check?.state,expected,text)
    if(expected==='delivery')assert.match(check.detail,/登记 1 项，已接单 1 项，已交付 1 项，已验收 0 项/)
    if(check)assert.doesNotMatch(check.detail,/PRIVATE|[0-9a-f-]{32}/)
  }
  assert.equal(f.calls.length,n)
})

test('two jobs assigned to one member need two deliveries by the time of the answer',async t=>{
  const f=fixture(t)
  f.user('q','请让甲完成两项任务')
  const [a,b]=await f.send([item('检查导出'),item('检查对账')])
  await f.pending(2)
  await f.deliver(a,'已核对')
  await f.end('已派给甲两项任务，甲已完成这两项修改。')
  const warning=await last(f)
  assert.equal(warning.state,'delivery')
  assert.match(warning.detail,/登记 2 项，已接单 2 项，已交付 1 项，已验收 0 项/)
  await f.deliver(b,'已核对')
  await f.restart()
  assert.deepEqual((await answers(f))[0].dispatchCheck,warning)
})

for(const accepted of [false,true])test('a leader’s acceptance after a member delivery requires a matching review · '+accepted,async t=>{
  const f=fixture(t)
  f.user('q','核对订单')
  const [a]=await f.send([item('核对订单')])
  await f.pending(1)
  await f.end('已派给甲，你看可以吗？')
  assert.equal(await last(f),undefined)
  await f.deliver(a,'已核对订单数量。')
  if(accepted)await f.call('group_review',{decisions:[{run:a.run,action:'accept',reason:'已按明细核对。'}]})
  await f.end('甲已经交付，我已验收通过。')
  const check=await last(f)
  assert.equal(check?.state,accepted?undefined:'acceptance')
  if(check)assert.match(check.detail,/已接单 1 项，已交付 1 项，已验收 0 项/)
})

test('the same run and a replaced attempt never count twice, and acceptance is counted separately',()=>{
  const row=(run,kind='accepted',nextRun)=>({run,member:'a',anchor:'u:q',created:1,receipt:{accepted:true,nextRun},
    workStatus:{run,evidence:{kind,source:'m:'+run}}})
  const check=projects=>{
    const answer={key:'a:reply',agent:'leader',originKey:'u:q',time:3,text:'甲已交付两项任务，我也已验收。'}
    const data={projects,leader:'leader',members:roster,group:[answer,
      ...projects.map(p=>({kind:'reply',key:'m:'+p.run,time:2}))]}
    attachDispatchChecks(data,[{type:'user/message',data:{source:{kind:'user'},id:'q'}},
      {type:'assistant/message',data:{message:{id:'reply'}}},{type:'turn/end',data:{reason:{kind:'completed'}}}])
    return answer.dispatchCheck
  }
  assert.equal(check([row('a'),row('a')]).state,'delivery')
  assert.equal(check([row('a','accepted','b'),row('b')]).state,'delivery')
  const warning=check([row('a'),row('b','delivery')])
  assert.equal(warning.state,'acceptance')
  assert.match(warning.detail,/已接单 2 项，已交付 2 项，已验收 1 项/)
  assert.equal(check([row('a'),row('b')]),undefined)
})

test('bounded scans handle dense near misses, numbered jobs and truncated questions',{timeout:10000},t=>{
  const start=performance.now()
  for(const sample of ['已'.repeat(65536),'甲'.repeat(65520)+'甲完成了吗？','甲两项'+ ' '.repeat(65528)+'吗？',
    '如果已派给甲，你看可以吗？'.repeat(6000),'甲已完成两项修改了吗？'.repeat(6000)])assert.deepEqual(dispatchClaims(sample,roster),[])
  t.diagnostic('Five near-limit replies in '+(performance.now()-start).toFixed(1)+' ms')
  assert.equal(dispatchClaims('甲已经完成了十二项工作。',roster)[0].jobs,12)
  assert.equal(dispatchClaims('已派发 2 项任务给甲。',roster)[0].jobs,2)
  assert.equal(dispatchClaims('甲已经接单并完成验收。',roster)[0].kind,'acceptance')
  assert.equal(dispatchClaims('甲已经交付，我也已验收。',roster)[1].kind,'acceptance')
})
