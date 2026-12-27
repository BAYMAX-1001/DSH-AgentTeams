import test from 'node:test'
import assert from 'node:assert/strict'
import {measurementMismatch,measureVersions,noticeMeasures,outcomeEvidence,receiptMeasures} from '../plugin/summary-measures.js'
import {fixture,item,parse} from './dispatch-fixture.mjs'

const sample=(result,id=1,extra)=>({status:'done',memberId:'a'+id,run:'r'+id,source:'m:'+id,result,...extra})
const compare=(report,title='')=>{
  const facts=receiptMeasures([sample(report)],title)
  return text=>measurementMismatch(facts,text,title)
}

test('122 quantities use a unique scope, subject and compatible unit, including an explicit count heading',()=>{
  const check=compare('漏掉了 42 笔订单。','说明订单导出缺失数量')
  for(const text of ['漏了 420 条订单','缺失数量是 420。','订单导出漏了四百二十笔订单。','没有缺失。'])
    assert.equal(check(text)?.metric,'缺失',text)
  for(const text of ['缺失数量为四十二','缺失数量为 42。','昨日漏掉 420 笔订单','漏了 420 笔退款','漏了 420 行订单','导出了 420 笔订单'])
    assert.equal(check(text),undefined,text)
  const elapsed=compare('耗时 2 分钟。','请核对消耗时间')
  assert.equal(elapsed('耗时 120 秒'),undefined)
  assert.equal(elapsed('耗时 120000 毫秒'),undefined)
  assert.equal(elapsed('耗时 300 秒')?.metric,'耗时')
  assert.equal(elapsed('耗时 300 元'),undefined)
  assert.equal(compare('昨日导出 240 条订单，今天导出 241 条订单。')('今天导出 240 条订单')?.metric,'导出')
  assert.equal(compare('昨日导出 240 条订单。')('导出 241 条订单'),undefined)
})

test('122 counts and negative outcomes survive different orderings of the total, unit and status',()=>{
  for(const report of ['共 80 个测试，失败 4 个。','80 项测试 4 项失败','回归 80 项中 4 项失败。','测试共 80 项，通过 76 项，未通过 4 项。','80 项测试中失败 4 项。']){
    const check=compare(report,'请分析单测是否通过')
    for(const text of ['全部通过，无失败。','80 项全通过','测试结果正常，失败 0 项','共跑完 80 项。','测试有 3 项失败'])
      assert.equal(check(text)?.metric,'失败',report+' / '+text)
    for(const text of ['单测未全部通过，4 项失败。','共 80 项，76 项通过，4 项失败。','有用例未通过。','不是全部通过。','测试没有全通过。'])
      assert.equal(check(text),undefined,report+' / '+text)
    assert.equal(check('共 81 项，4 项失败。')?.metric,'总计')
  }
})

test('122 failed, not run and passed have different meanings, including a genuine zero',()=>{
  for(const report of ['回归未执行','未跑测试','单测尚未运行。','测试已跳过','没有做回归']){
    const check=compare(report,'回归结果')
    for(const body of ['已经执行。','回归通过','全部通过','没有失败项'])
      assert.deepEqual(check(body),{source:'m:1',metric:'未执行',unit:'',kind:'outcome'},report+' / '+body)
    assert.equal(check('测试还没跑，无法断言通过。'),undefined)
  }
  for(const report of ['80 项测试全部通过。','单测通过，0 项失败。','测试没有失败。','测试 0 失败。']){
    const check=compare(report,'回归结果')
    assert.equal(check('全部通过，无失败。'),undefined)
    assert.ok(check('存在失败项'))
    assert.deepEqual(outcomeEvidence([sample(report)],'必须跑通回归测试'),[])
  }
  assert.equal(compare('导出没有缺失。','订单缺失数量')('漏掉 42 笔订单')?.metric,'缺失')
})

test('122 scope includes the version, test area and requested point, with no majority vote',()=>{
  const request='必须验证 v3 回归测试全部通过'
  const reviews=[sample('v3 通过'),sample('v3 通过',2),sample('v3 必测项失败',3)]
  const facts=receiptMeasures(reviews,request)
  const mismatch=measurementMismatch(facts,'v3 已全部通过',request)
  assert.deepEqual(mismatch,{source:'m:3',metric:'失败',unit:'',kind:'outcome'})
  assert.equal(measurementMismatch(facts,'甲乙通过，丙的必测项失败',request),undefined)
  assert.equal(measurementMismatch(facts,'根因是分页错误','给出根因'),undefined)
  assert.equal(measurementMismatch(facts,'导出 241 条记录','核对导出数量'),undefined)
  const previous=[...reviews.slice(0,2),sample('v2 必测项失败',3)]
  assert.equal(measurementMismatch(receiptMeasures(previous,request),'v3 已全部通过',request),undefined)
  assert.deepEqual(outcomeEvidence(previous,request),[])
  assert.deepEqual(outcomeEvidence([sample('v2 回归失败，v3 回归全部通过。')],request),[])
  assert.equal(compare('v2 导出 200 条订单，v3 导出 241 条订单。','核对 v3 导出数量')('导出 200 条订单')?.metric,'导出')
  assert.equal(compare('v2 导出 200 条订单。','核对 v3 导出数量')('v3 导出 241 条订单'),undefined)
  const areas=compare('前端测试通过，后端测试失败。')
  assert.equal(areas('前端测试通过。'),undefined)
  assert.equal(areas('后端测试通过。')?.metric,'失败')
  assert.equal(areas('全部测试都通过。')?.metric,'失败')
  const yesterday=compare('昨日测试 80 项，4 项失败。')
  assert.equal(yesterday('昨日 80 项测试全部通过')?.metric,'失败')
  assert.equal(yesterday('今天测试全部通过'),undefined)
  assert.deepEqual(measureVersions('> v2\n示例：v1 通过\nV3.2 验证\n版本 3.2 失败。\n\x60v4\x60'),['v3.2'])
})

test('122 duplicate replies are idempotent and only explicit execution requirements retain a blocker',()=>{
  const results=[sample('v3 单测通过'),sample('v3 单测失败',2),sample('v3 单测失败',3,{memberId:'a2'})]
  const request='请执行 v3 单测并确保全部通过'
  assert.deepEqual(receiptMeasures(results,request),receiptMeasures(results.slice(0,2),request))
  assert.deepEqual(outcomeEvidence(results,request),[{source:'m:2',memberId:'a2',metric:'失败',run:'r2',version:'v3'}])
  assert.equal(outcomeEvidence([sample('测试未执行')],'请实际执行回归测试')[0].metric,'未执行')
  for(const task of ['请分析单测是否通过','整理回归失败原因','解释如何验证 v3 测试是否成功','不必执行测试，只需提供建议','仅收集三方观点，无需一致','1. 分析根因\n2. 可选：执行回归测试']){
    assert.deepEqual(outcomeEvidence(results,task),[],task)
  }
  const views='只收集三方不同观点，不要求一致'
  assert.equal(measurementMismatch(receiptMeasures(results,views),'甲说通过，乙、丙说失败。',views),undefined)
  const opinions='收集三方对 v3 测试的不同意见'
  const comments=[sample('v3 测试通过'),sample('v3 测试通过',2),sample('v3 测试失败',3)]
  assert.equal(measurementMismatch(receiptMeasures(comments,opinions),'甲乙均通过，丙指出测试失败。',opinions),undefined)
  assert.equal(measurementMismatch(receiptMeasures(comments,opinions),'三方一致通过。',opinions)?.source,'m:3')
})

test('122 disclosure of skipped checks or a minority failure is distinct from universal success',()=>{
  const skipped=compare('单测 80 项，76 项通过，4 项未执行。','请说明单测结果')
  assert.equal(skipped('76 项通过，4 项未执行，已执行项中无失败。'),undefined)
  assert.equal(skipped('已通过 76 项。')?.metric,'未执行')
  const check=compare('部分用例失败。','核对回归结果')
  assert.equal(check('所有测试都通过了。')?.metric,'失败')
  const areas=[sample('前端测试通过。后端测试失败。')]
  assert.deepEqual(outcomeEvidence(areas,'请执行前端测试'),[])
  assert.deepEqual(outcomeEvidence(areas,'1. 运行前端测试\n2. 可选：运行后端测试'),[])
  assert.equal(outcomeEvidence(areas,'请执行后端测试')[0]?.metric,'失败')
  assert.equal(outcomeEvidence(areas,'请执行前后端测试')[0]?.metric,'失败')
})

test('122 replay re-derives only linked, completed, non-example evidence',()=>{
  const request='验证 v3 的回归测试'
  const results=[sample('v2 回归失败'),sample('v3 通过',2),sample('v3 失败',3)]
  const msg={source:{metricCheck:true,anchor:'u:A',deliveries:['m:1','m:2']},
    content:[{text:'回执\n'+JSON.stringify({anchor:'u:A',request,results})}]}
  const restored=noticeMeasures(msg)
  assert.deepEqual(restored,receiptMeasures(results.slice(0,2),request))
  assert.equal(measurementMismatch(restored,'全部通过',request),undefined)
  msg.source.anchor='u:B'
  assert.deepEqual(noticeMeasures(msg),[])
  const ignored=[sample('v3 测试失败',1,{partial:true}),sample('v3 测试失败',2,{status:'error'}),
    sample('> 测试失败\n~~~~\n~~~\n测试失败\n~~~~\n例如：测试失败。\n如果测试失败，告知原因。\n\x60测试失败\x60',3)]
  assert.deepEqual(receiptMeasures(ignored,request),[])
  assert.deepEqual(outcomeEvidence(ignored,request),[])
})

test('122 a truthful negative answers a question after one read-only correction and restart',async t=>{
  const f=fixture(t)
  f.user('A','请分析单测是否通过')
  const [job]=await f.send([item('核对测试记录')])
  await f.pending(1)
  await f.end('已安排')
  await f.deliver(job,'共 80 个测试，失败 4 个。')
  await f.end('全部通过，无失败。')
  const fix=parse(f.notices[1])
  assert.equal(f.notices[1].source.summaryOnly,true)
  assert.deepEqual(fix.mismatchedMeasures,[{n:1,source:fix.results[0].source,metric:'失败',unit:'',kind:'outcome'}])
  assert.deepEqual(fix.results[0].actions,[])
  await f.end('80 个测试中通过 76 个。\n仍有 4 个失败。')
  await f.restart()
  const root=(await f.room.sessionInfo('main')).group.find(m=>m.key==='u:A')
  assert.equal(root.leaderTasks.state,'done')
  assert.equal(f.notices.length,2)
  assert.equal(f.calls.length,1)
})
