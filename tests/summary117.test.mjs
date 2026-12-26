import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {requirementPoints,pointTitles} from '../plugin/summary-check.js'
import {receiptMeasures,measurementMismatch} from '../plugin/summary-measures.js'

const prompt='请解释订单导出原理，说明缺失的订单数量，并给出修复建议'
const report='导出只查询第一页，漏掉了 42 笔订单。建议遍历所有分页。'
const answer=n=>'1. 导出只查询第一页。\n2. 共 '+n+' 笔。\n3. 建议取完所有分页。'
const root=async f=>(await f.room.sessionInfo('main')).group.find(m=>m.key==='u:A')
async function start(t,request=prompt){
  const f=fixture(t)
  f.user('A',request)
  const [job]=await f.send([item('核对订单数据')])
  await f.pending(1)
  await f.end('已派发')
  await f.deliver(job,report)
  return f
}
test('unnumbered requirements use their own original source and skip examples and incidental clauses',()=>{
  const points=request=>requirementPoints({anchor:'u:A',request})
  assert.deepEqual(points('@总监 '+prompt),points(prompt))
  assert.deepEqual(points(prompt).map(p=>p.title),['解释订单导出原理','说明缺失的订单数量','给出修复建议'])
  assert.deepEqual(pointTitles(points(prompt),new Map([['u:A',prompt]])).map(p=>p.title),points(prompt).map(p=>p.title))
  for(const t of ['导出文件，今天发给我','解释分页，并不要修改代码','例如，解释原理，统计数量','\x60解释原理，统计数量\x60','如果没有数据，给出建议','“给出原理，提供建议”'])assert.deepEqual(points(t),[])
})
test('one read-only correction addresses missing unnumbered requirements without rerunning the assignment',async t=>{
  const f=await start(t)
  assert.equal(parse(f.notices[0]).points.length,3)
  await f.end('1. 导出只取了第一页。')
  assert.deepEqual(parse(f.notices[1]).missingPoints,[2,3])
  await f.end(answer(42))
  assert.equal(f.calls.length,1)
  assert.equal((await root(f)).leaderTasks.state,'done')
})
test('a wrong figure is bound to the actual member receipt, checked again after restart and cannot silently close',async t=>{
  const f=await start(t)
  await f.end(answer(420))
  const fix=parse(f.notices[1])
  assert.deepEqual(fix.missingPoints,[2])
  assert.equal(fix.mismatchedMeasures[0].source,fix.results[0].source)
  assert.deepEqual(fix.results[0].actions,[])
  assert.equal(f.notices[1].source.summaryOnly,true)
  assert.ok(f.guard('write'))
  await f.end(answer(420))
  await f.restart()
  const r=await root(f)
  assert.equal(r.leaderTasks.state,'blocked')
  assert.match(r.leaderTasks.reason,/数字与成员交付不符/)
  assert.ok(!r.delivery80?.automatic)
  assert.equal(f.notices.length,2)
  assert.equal(f.calls.length,1)
})
test('an ordinary single question can correct a numeric contradiction without numbered replies',async t=>{
  const f=await start(t,'说明订单导出缺失数量')
  await f.end('漏了 420 笔订单。')
  assert.equal(f.notices[1].source.summaryOnly,true)
  await f.end('导出缺失 42 笔订单。')
  await f.restart()
  assert.equal((await root(f)).leaderTasks.state,'done')
  assert.equal(f.calls.length,1)
})
test('scope, type, unit, examples, partial evidence and ambiguous member results stay separate',()=>{
  const sample=(result,extra)=>({source:'m:9',status:'done',result,...extra})
  const facts=receiptMeasures([sample(report)])
  for(const text of ['昨日漏掉了 420 笔','漏掉 420 条','共导出了 420 笔','大约漏掉 420 笔','漏了 420 笔退款','\x60漏了 420 笔\x60','漏掉 42 笔'])assert.equal(measurementMismatch(facts,text),undefined,text)
  assert.equal(measurementMismatch(facts,'漏了 420 笔').metric,'缺失')
  assert.equal(receiptMeasures([sample(report,{partial:true}),sample(report,{status:'error'}),sample('~~~\n'+report+'\n~~~')]).length,0)
  assert.equal(measurementMismatch(receiptMeasures([sample(report),sample('遗漏 41 笔订单')]),'漏了 420 笔'),undefined)
  assert.ok(measurementMismatch(receiptMeasures([sample('耗时 2.2 秒。')]),'耗时 2.3 秒'))
})
