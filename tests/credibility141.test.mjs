import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {pendingActivity} from '../plugin/session-activity.js'
import {completionDecision} from '../plugin/completion-policy.js'
import {receiptMeasures,measurementMismatch,inquiryAnswered} from '../plugin/summary-measures.js'

const cause='订单漏导的原因是什么',tests='订单导出验证结果如何',result='订单导出结果如何'
const probable='目前看像是分页参数，缺日志。',bounded='大概率与分页有关，缺日志待核对。'
const mixed='测试环境通过，生产环境尚未验证。',id='首行订单号应为 00123，实际变成了 123。'
const reports=(...texts)=>texts.map((result,i)=>({result,status:'done',source:'m:'+i,memberId:'a'+i,run:'r'+i}))
const question=data=>data.group.find(m=>m.key==='u:A')

async function dispatch(t,request,...reports){
  const f=fixture(t)
  f.user('A',request)
  const jobs=await f.send(reports.map((_,i)=>item('核对订单数据','甲乙'[i])))
  await f.pending(jobs.length)
  await f.end('已派发')
  for(const [i,report] of reports.entries())await f.deliver(jobs[i],report)
  return f
}

async function automatic(f,notices=1){
  await f.restart()
  const data=await f.room.sessionInfo('main'),p=question(data)
  assert.equal(p.delivery80?.automatic,true,p.delivery80?.reason||p.leaderTasks.reason)
  assert.equal(p.delivery80.closedAt,null)
  assert.equal(pendingActivity(data).pending,0)
  assert.equal(f.db.all('SELECT * FROM group_user_acceptance').length,0)
  assert.equal(f.notices.length,notices)
  return p
}

for(const [request,report,wrong,right] of [
  [cause,probable,'问题出在分页参数。',bounded],
  [cause,'暂时怀疑是分页参数有问题，还没有复现。','问题已经定位，分页参数写错了。','可能是分页问题，还未复现。'],
  [tests,mixed,'生产环境已验证通过，测试环境未验证。','线上尚未验证，测试环境通过。'],
  [result,id,'首行是 00123，前导零保留正常。','首行订单号应为 00123，实际为 123，前导零丢失。']
])test('141 one read-only correction references the original receipt for '+wrong,async t=>{
  const f=await dispatch(t,request,report)
  await f.end(wrong)
  assert.equal(f.notices[1]?.source.summaryOnly,true)
  const correction=parse(f.notices[1]),source=correction.results[0].source
  assert.equal(correction.mismatchedMeasures[0].source,source)
  assert.doesNotMatch(JSON.stringify(correction.mismatchedMeasures),/00123|123/u)
  assert.deepEqual(correction.results[0].actions,[])
  assert.ok(f.guard('write'))
  assert.ok(f.guard('group_review'))
  await f.end(right)
  const p=await automatic(f,2)
  assert.deepEqual(p.requirementEvidence.requirements[0].links.map(l=>l.source),[source])
  assert.equal(f.calls.length,1)
})

test('141 unchanged scope and a disclosed uncertainty can close ordinary questions without approval',async t=>{
  const normal='首行订单号是 00123，前导零保留正常。'
  for(const [request,report,answer] of [[cause,'可能是分页问题，缺日志，不能确认。',bounded],
    [tests,mixed,mixed],[result,normal,normal]]){
    const f=await dispatch(t,request,report)
    await f.end(answer)
    await automatic(f)
  }
})

test('141 a persistent identifier reversal remains a leader issue with its own receipt after restart',async t=>{
  const f=await dispatch(t,result,'第二行订单号为 00123。',id)
  const original=parse(f.notices[0]).results[1].source
  await f.end('首行订单号是 00123。')
  assert.equal(parse(f.notices[1]).mismatchedMeasures[0].source,original)
  await f.end('首行订单号是 00123。')
  await f.restart()
  const data=await f.room.sessionInfo('main'),p=question(data)
  assert.ok(!p.delivery80?.closed)
  assert.match(p.leaderTasks.reason,/首行订单号实际值/u)
  assert.deepEqual(p.requirementEvidence.requirements[0].links.map(l=>l.source),[original])
  assert.equal(pendingActivity(data).pending,0)
  assert.equal(f.notices.length,2)
  assert.equal(f.calls.length,2)
})

test('141 identifiers keep the raw digits, row, field, environment and expected versus actual role',()=>{
  const cases=[
    [id,'首行订单号预期 123，实际 00123。','首行订单号是 123。'],
    [id,'前导零保留正常。','前导零丢失。'],
    ['订单号为 “0009007199254740993”。','订单号为 0009007199254740992。','订单号为 0009007199254740993。'],
    ['首行订单号是 Ab-0008，第二行订单号是 Ab-008。','首行订单号为 Ab-008。','第二行订单号为 Ab-008，第一行订单号为 Ab-0008。'],
    ['订单号为 00123，流水号为 123。','流水号为 00123。','流水号为 123。'],
    ['测试环境订单号为 00123，生产环境订单号为 123。','线上订单号为 00123。','生产环境订单号为 123。']
  ]
  for(const [report,wrong,right] of cases){
    const rows=reports(report),facts=receiptMeasures(rows,result)
    assert.equal(measurementMismatch(facts,wrong,result)?.source,'m:0',wrong)
    assert.equal(inquiryAnswered('identifier',rows,result,right),true,right)
  }
  for(const report of ['示例：订单号是 00123。','> 订单号是 00123。','订单号预期为 00123。','订单号可能是 00123。'])
    assert.equal(inquiryAnswered('identifier',reports(report),result,'订单号是 00123。'),false,report)
})

test('141 a diagnosis or reproduction needs a matching claim and source in the same environment',()=>{
  for(const [report,claim] of [[probable,'已复现，大概率与分页有关。'],[probable,'大概率与缓存有关。'],
    ['测试环境已确认是分页问题。','生产环境已确认是分页问题。'],['目前还没复现。','已复现。']])
    assert.equal(inquiryAnswered('diagnostic',reports(report),cause,claim),false,claim)
  const rows=reports('生产环境尚未验证。','测试环境通过。')
  const trace={sources:new Set()}
  assert.equal(measurementMismatch(receiptMeasures(rows,tests),'测试环境通过。','说明测试环境验证结果',trace),undefined)
  assert.deepEqual([...trace.sources],['m:1'])
})

test('141 named checks, execution, user acceptance and missing results remain open',()=>{
  function close(request,reply=mixed,answer=reply,task='核对订单数据'){
    const p={run:'r',execution:{task,run:'r'}}
    const records=new Map([['r',{input:{text:task},reply:{text:reply}}]])
    return completionDecision({text:request},{text:answer},[p],records).automatic
  }
  for(const request of [tests,'请问订单导出验证结果怎么样？','查询订单导出验证结果'])assert.equal(close(request),true,request)
  assert.equal(close('生产环境验证结果如何','生产环境尚未验证。'),true)
  for(const request of [tests+'，等我确认',tests+'，逐步验收','完成生产环境验证后再汇报结果',
    '请在生产环境执行验证','必须验证订单导出结果','请验证订单导出并说明结果','查询验证结果后发布'])
    assert.equal(close(request),false,request)
  for(const example of [[tests,'只查到了历史记录。',mixed],[tests,'测试环境通过。','生产环境通过。'],
    [tests,mixed,'两个环境均已通过。'],[tests,mixed,'测试环境通过。'],[tests,mixed,mixed,'立即执行验证'],
    [tests,mixed,mixed+'请确认范围。'],[cause,'请看明细。','分页问题。'],[result,'已核对。','订单号是 00123。']])
    assert.equal(close(...example),false,example.join('/'))
})
