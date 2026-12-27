import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {evidenceReview} from '../plugin/requirement-evidence.js'
import {measurementMismatch,receiptMeasures} from '../plugin/summary-measures.js'

const requests=['说明订单导出缺失数量','说明一下订单导出缺失数量','订单导出漏了多少笔？','帮我分析一下订单导出缺失数量']
const actual='导出漏掉 42 笔订单。',correct='漏了 42 笔订单。'
const original=async f=>(await f.room.sessionInfo('main')).group.find(m=>m.key==='u:A')
async function start(t,request,reply,task='核对订单数据'){
  const f=fixture(t)
  f.user('A',request)
  const [job]=await f.send([item(task)])
  await f.pending(1)
  await f.end('已派发')
  await f.deliver(job,reply)
  return f
}

for(const request of requests)for(const [report,summary,expected] of [
  [actual,correct,'correct'],
  [actual,'漏了 420 笔订单。','rewrite'],
  [actual,'导出时少算了四百二十笔。','rewrite'],
  ['已处理。',correct,'missing'],
  ['未能查到缺失数量。',correct,'missing']
])test('122.2 '+request+' / '+report+' / '+summary,async t=>{
  const f=await start(t,request,report)
  const {results:[result],evidence}=parse(f.notices[0])
  const gap=evidence.issues.find(i=>i.missingEvidence)
  assert.equal(!!gap,expected==='missing')
  if(gap){
    assert.equal(gap.run,result.run)
    assert.equal(gap.source,result.source)
    assert.equal(gap.memberId,f.a)
    assert.ok(!result.actions.includes('accept')&&!result.actions.includes('relay'))
    await f.end(summary)
    assert.ok(!(await original(f)).delivery80?.closed)
    return
  }
  await f.end(summary)
  if(expected==='rewrite'){
    assert.equal(f.notices.length,2)
    assert.equal(f.notices[1].source.summaryOnly,true)
    const correction=parse(f.notices[1])
    assert.deepEqual(correction.results[0].actions,[])
    assert.deepEqual(correction.mismatchedMeasures,[{n:1,metric:'缺失',unit:'笔',source:result.source}])
    assert.ok(f.guard('write'))
    assert.ok(!(await original(f)).delivery80?.closed)
    await f.end('导出时少算了四十二笔。')
  }
  await f.restart()
  assert.equal(f.notices.length,expected==='rewrite'?2:1)
  assert.equal(f.calls.length,1)
  assert.equal((await original(f)).delivery80?.automatic,true)
})

const row=(result,id=1,task='核对订单数据')=>({run:'r'+id,source:'m:'+id,memberId:'a'+id,status:'done',task,result})
test('122.2 only a uniquely linked owner can supply missing facts',()=>{
  const request='1. 说明订单导出缺失数量\n2. 给出建议'
  const cause=row('建议逐页处理。',2,'核对 R2')
  const one=evidenceReview(request,[row('已处理。',1,'核对 R1'),cause])
  assert.deepEqual(one.issues.map(i=>[i.run,i.missingEvidence]),[['r1',true]])
  const ambiguous=evidenceReview(request,[row('已处理。'),row('已记录。',2)])
  assert.equal(ambiguous.issues.length,1)
  assert.equal(ambiguous.issues[0].run,undefined)
  assert.equal(ambiguous.issues[0].missingEvidence,undefined)
  assert.deepEqual(evidenceReview(request,[row(actual),cause]).issues,[])
  for(const reply of ['未能确认是不是 42 笔。','示例：漏了 42 笔。','> 漏了 42 笔','昨日漏了 42 笔。','已导出 42 笔。','漏了 42 笔退款。'])
    assert.equal(evidenceReview(requests[0],[row(reply)]).issues[0]?.missingEvidence,true,reply)
  for(const reply of ['没有漏单。','缺失数量为零。','漏了 0 笔。','少计了四十二笔。'])
    assert.deepEqual(evidenceReview(requests[0],[row(reply)]).issues,[],reply)
})

test('122.2 quantities in creative writing, opinions and explanations need no factual handoff',async t=>{
  for(const [request,report,answer] of [
    ['写一篇关于订单的故事','那天，小店漏了 42 笔订单。','那天，小店漏了四百二十笔订单。'],
    ['比较两种导出方案的优缺点','分页较节省内存。','小批量分页节省内存，整批导出实现简单。'],
    ['解释订单数量是怎么统计的','按订单号去重。','同一订单号只统计一次。']
  ]){
    const f=await start(t,request,report,'整理回复')
    assert.ok(!parse(f.notices[0]).evidence?.issues.length)
    await f.end(answer)
    assert.equal(f.calls.length,1)
    assert.equal(f.notices.length,1,request)
    assert.equal((await original(f)).delivery80?.automatic,true,request)
  }
})

test('122.2 a test ratio and a file version are observations, a bare acknowledgement is not',()=>{
  for(const [request,reply,wrong,right] of [
    ['分析本次版本的测试情况','回归结果是 76/80。','80/80 全部通过。','76/80，未全部通过。'],
    ['说明交付文件的版本号','文件版本 v3.4。','文件版本 v3.5。','交付文件是 v3.4。']
  ]){
    assert.ok(evidenceReview(request,[row('已处理。')]).issues[0]?.missingEvidence)
    assert.deepEqual(evidenceReview(request,[row(reply)]).issues,[])
    const facts=receiptMeasures([row(reply)],request)
    assert.equal(measurementMismatch(facts,wrong,request)?.source,'m:1')
    assert.equal(measurementMismatch(facts,right,request),undefined)
  }
})
