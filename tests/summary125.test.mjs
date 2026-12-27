import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {measurementMismatch,receiptMeasures} from '../plugin/summary-measures.js'
import {checkedPoints,summaryPoints} from '../plugin/summary-check.js'
import {evidenceReview} from '../plugin/requirement-evidence.js'

const count='说明订单导出缺失数量'
const cause='查询订单导出为什么缺数据'
const advice='说明订单导出修复建议'
const page='导出逻辑只取第一页，后续页被遗漏。'
const keep='建议保留去重逻辑，仅修改分页查询。'
const wrong='建议删除去重逻辑，保留原分页查询。'
const sample=(result,i=0)=>({result,status:'done',source:'m:'+i,run:'r'+i,memberId:'a'+i})
const root=async f=>(await f.room.sessionInfo('main')).group.find(m=>m.key==='u:A')
async function start(t,request,...reports){
  const f=fixture(t)
  f.user('A',request)
  const jobs=await f.send(reports.map((_,i)=>item('核对订单数据','甲乙'[i])))
  await f.pending(jobs.length)
  await f.end('已派发')
  for(const [i,r] of reports.entries())await f.deliver(jobs[i],r)
  return f
}

for(const [request,report,bad,good] of [
  [count,'导出漏掉 42 笔订单。','漏了 420 笔订单。','漏了 42 笔订单。'],
  [count,'华北漏了 42 笔，华南漏了 7 笔。','华北漏了 7 笔，华南漏了 42 笔。','华南漏了七笔订单，华北少计了四十二笔。'],
  [cause,page,'导出逻辑没有分页问题，是缓存未刷新造成的。','仅查询了首页，没有读取后续页。'],
  [advice,keep,wrong,'不要移除去重逻辑，调整分页查询即可。'],
  ['说明本次测试结果','设计了 12 个用例，环境未就绪，尚未运行。','12 个用例全部通过。','12 个用例尚未执行。']
])test('125 one read-only correction for '+bad,async t=>{
  const f=await start(t,request,report)
  const first=parse(f.notices[0])
  assert.deepEqual(first.evidence.issues,[])
  await f.end(bad)
  assert.equal(f.notices.length,2)
  const fix=parse(f.notices[1])
  assert.equal(f.notices[1].source.summaryOnly,true)
  assert.equal(fix.mismatchedMeasures[0].source,first.results[0].source)
  assert.deepEqual(fix.results[0].actions,[])
  assert.ok(f.guard('write'))
  assert.ok(!(await root(f)).delivery80?.closed)
  await f.end(good)
  await f.restart()
  const r=await root(f)
  assert.equal(r.leaderTasks.state,'done',r.leaderTasks.reason)
  if(request==='说明本次测试结果'){
    // A truthful summary does not count as an executed verification.
    assert.equal(r.delivery80?.closed,false)
    assert.equal(r.delivery80.state,'review')
  }else assert.equal(r.delivery80?.automatic,true,r.delivery80?.reason)
  assert.equal(r.requirementEvidence.requirements[0].links[0].source,first.results[0].source)
  assert.equal(f.notices.length,2)
  assert.equal(f.calls.length,1)
})

test('125 a directly matching single value needs no second turn',async t=>{
  const f=await start(t,count,'导出漏掉 42 笔订单。')
  await f.end('漏了 42 笔订单。')
  assert.equal(f.notices.length,1)
  assert.equal((await root(f)).delivery80?.automatic,true)
})

test('125 a persistent disagreement stays visible and cannot rerun members',async t=>{
  const f=await start(t,advice,keep)
  await f.end(wrong)
  await f.end(wrong)
  await f.restart()
  const r=await root(f)
  assert.match(r.leaderTasks.reason,/保留去重/u)
  assert.ok(!r.delivery80?.closed)
  assert.equal(f.notices.length,2)
  assert.equal(f.calls.length,1)
})

test('125 members with opposing recommendations are both cited, no majority or fabricated consensus',async t=>{
  const f=await start(t,advice,'建议保留去重逻辑。','建议删除去重逻辑。')
  await f.end('成员一致建议删除去重逻辑。')
  const p=parse(f.notices[1]),[conflict]=p.mismatchedMeasures
  assert.equal(conflict.kind,'disagreement')
  assert.equal(conflict.source,undefined)
  assert.deepEqual(new Set(conflict.sources),new Set(p.results.map(r=>r.source)))
  assert.ok(p.results.every(r=>!r.actions.length))
  await f.end('甲建议保留去重，乙建议移除去重，存在分歧。')
  await f.restart()
  const r=await root(f)
  assert.equal(r.requirementEvidence.requirements[0].links.length,2)
  assert.equal(r.delivery80?.automatic,true,r.leaderTasks.reason)
  assert.equal(f.calls.length,2)
  assert.equal(f.notices.length,2)
})

test('125 a substantiated independent recommendation is labelled and does not imply consensus',async t=>{
  const f=await start(t,advice,keep)
  await f.end('成员建议保留去重。负责人独立判断：根据新增的重复订单日志，建议删除去重逻辑。')
  const r=await root(f)
  assert.equal(r.requirementEvidence.requirements[0].independent,true)
  assert.equal(r.delivery80?.automatic,true)
  assert.equal(f.notices.length,1)
  const facts=receiptMeasures([sample(keep)],advice)
  for(const s of ['负责人独立判断：建议删除去重。','负责人独立判断：根据复核日志，大家一致建议删除去重。'])
    assert.equal(measurementMismatch(facts,s,advice)?.kind,'finding',s)
})

test('125 amounts remain bound to region, date, subject, metric, version and source',()=>{
  for(const [request,report,wrong,right] of [
    [count,'昨日漏了 42 笔，今天漏了 7 笔。','昨天漏了 7 笔，今日漏了 42 笔。','今天漏了 7 笔，昨天漏了 42 笔。'],
    [count,'华南昨日漏了 42 笔，华南今日漏了 7 笔。','华南昨日漏了7笔，华南今天漏了42笔。','今天华南遗漏七笔，昨日华南遗漏四十二笔。'],
    ['说明缺失数量','支付漏了 42 笔，退款漏了 7 笔。','支付漏了 7 笔，退款漏了 42 笔。','退款遗漏七笔，支付遗漏四十二笔。'],
    ['说明缺失数量','A组漏掉42条，B组漏掉7条。','A组漏掉7条，B组漏掉42条。','B组漏掉7条，A组漏掉42条。'],
    ['说明导出数量','导出42笔，遗漏7笔。','导出7笔，遗漏42笔。','遗漏7笔，导出42笔。'],
    [count,'v2 华北漏导42笔，v3 华北漏导7笔。','v3 华北漏导42笔，v2 华北漏导7笔。','v3 华北漏导7笔，v2 华北漏导42笔。']
  ]){
    const results=[sample(report)]
    assert.deepEqual(evidenceReview(request,results).issues,[],report)
    const facts=receiptMeasures(results,request)
    const points=summaryPoints({results,request,anchor:'u:A'},facts)
    assert.equal(checkedPoints(points,wrong,facts)[0].mismatch?.source,'m:0',wrong)
    assert.equal(checkedPoints(points,right,facts)[0].found,true,right)
  }
  const results=[sample('华北漏了 7 笔。'),sample('华北漏了 42 笔。',1)]
  const facts=receiptMeasures(results,count)
  assert.equal(measurementMismatch(facts,'华北漏了 7 笔。',count)?.kind,'disagreement')
  assert.equal(measurementMismatch(facts,'甲称华北漏了7笔，乙称华北漏了42笔。',count),undefined)
})

test('125 exclusions, alternate explanations, cautious reports and incomplete sources',()=>{
  for(const [report,bad,good] of [
    ['已排除缓存问题。','缓存未刷新是根因。','原因并非缓存问题。'],
    ['导出仅查询第一页。','分页没有问题。','只查询了首页。'],
    ['根因是分页错误。','根因是缓存过期。','根因在于分页。'],
    ['建议不要删除去重逻辑。','应移除去重逻辑。','保持去重逻辑。'],
    ['建议去掉缓存。','建议保留缓存。','建议移除缓存。']
  ]){
    const facts=receiptMeasures([sample(report)],cause)
    assert.equal(measurementMismatch(facts,bad,cause)?.kind,'finding',report+' / '+bad)
    assert.equal(measurementMismatch(facts,good,cause),undefined,report+' / '+good)
  }
  const ignored=[{...sample(keep),source:null},{...sample(keep),partial:true},sample('> '+keep),
    sample('不能排除缓存问题。'),sample('示例：建议删除去重。')]
  assert.deepEqual(receiptMeasures(ignored,advice),[])
  const facts=receiptMeasures([sample('根因是分页错误。'),sample('根因是缓存没有刷新。',1)],cause)
  assert.equal(measurementMismatch(facts,'大家一致认为根因是分页错误。',cause)?.kind,'disagreement')
  assert.equal(measurementMismatch(facts,'甲认为分页错误，乙认为缓存未刷新。',cause),undefined)
})

test('125 open writing keeps an original source without inventing a verification task',async t=>{
  const f=await start(t,'写一篇关于订单系统的故事',keep)
  await f.end(wrong)
  const r=await root(f)
  assert.equal(r.delivery80?.automatic,true)
  assert.equal(f.notices.length,1)
  assert.deepEqual(r.requirementEvidence.requirements,[])
  assert.equal(r.requirementEvidence.reports[0].source,parse(f.notices[0]).results[0].source)
})
