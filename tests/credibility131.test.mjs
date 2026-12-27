import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {receiptMeasures,measurementMismatch} from '../plugin/summary-measures.js'
import {summaryPoints,checkedPoints} from '../plugin/summary-check.js'
import {pendingActivity} from '../plugin/session-activity.js'
import {completionDecision} from '../plugin/completion-policy.js'

const count='说明订单导出缺失数量',cause='查询订单导出为什么缺数据'
const stores='一店漏了 42 笔，二店漏了 7 笔。',wrong='二店漏了 42 笔，一店漏了 7 笔。'
const table='| 门店 | 漏单数（笔） |\n| --- | --- |\n| 一店 | 42 |\n| 二店 | 7 |'
const tests='说明导出测试结果',repair='说明导出修复结果',elapsed='说明导出测试耗时'
const stats='统计订单导出问题',totals='导出 100 笔，成功 98 笔，失败 2 笔。'
const ran='接口测试通过，浏览器测试未执行。',suspect='暂时怀疑是分页参数有问题，还没有复现。'
const unstarted='已写好复现用例，尚未启动修复。'
const reports=(...texts)=>texts.map((result,i)=>({result,status:'done',source:'m:'+i,memberId:'e'+i,run:'r'+i}))
const question=data=>data.group.find(m=>m.key==='u:A')
async function submit(t,request,report,summary){
  const f=fixture(t)
  f.user('A',request)
  const [job]=await f.send([item('核对订单数据')])
  await f.pending(1)
  await f.end('已派发')
  await f.deliver(job,report)
  await f.end(summary)
  return f
}

for(const [request,report,answer] of [
  [count,stores,'二店漏了 7 笔，一店漏了 42 笔。'],
  [stats,totals,'共导出 100 笔，其中 98 笔成功、2 笔失败。'],
  [count,stores,stores+'共漏了 49 笔。'],
  [count,table,stores],
  [tests,ran,'接口已通过，浏览器尚未执行。'],
  [repair,unstarted,'复现用例已写好，尚未开始修复。'],
  [elapsed,'耗时 120 秒。','耗时 2 分钟。'],
  [cause,suspect,'初步怀疑分页参数有问题，尚未复现。']
])test('131 plain result inquiry closes without acceptance or a new pending item: '+answer,async t=>{
  const f=await submit(t,request,report,answer)
  await f.restart()
  const data=await f.room.sessionInfo('main'),p=question(data)
  assert.equal(p.delivery80?.automatic,true,p.delivery80?.reason||p.leaderTasks.reason)
  assert.equal(p.delivery80.closedAt,null)
  assert.equal(pendingActivity(data).pending,0)
  assert.equal(f.notices.length,1)
  assert.equal(f.calls.length,1)
})

for(const [request,report,answer] of [
  [count,stores,wrong],
  [stats,totals,'导出 100 笔，成功 2 笔，失败 98 笔。'],
  [count,stores,stores+'共漏了 50 笔。'],
  [count,table,wrong],
  [cause,suspect,'已确认根因是分页参数有问题。'],
  [cause,'已排除分页问题，原因是状态过滤不正确。','根因是分页问题。'],
  [tests,ran,'接口测试和浏览器测试全部通过。'],
  [tests,ran,'接口未执行，浏览器测试通过。'],
  [tests,'单元测试全部通过，集成测试失败。','单元测试和集成测试全部通过。'],
  [repair,'修复方案已完成，但代码未修改。','代码已修改，完成修复。']
])test('131 contradictory summary gets one read-only correction: '+answer,async t=>{
  const f=await submit(t,request,report,answer)
  assert.equal(f.notices[1]?.source.summaryOnly,true)
  const fix=parse(f.notices[1])
  assert.equal(fix.mismatchedMeasures[0].source,fix.results[0].source)
  assert.deepEqual(fix.results[0].actions,[])
  assert.ok(f.guard('write'))
  await f.end(answer)
  const data=await f.room.sessionInfo('main')
  assert.ok(!question(data).delivery80?.closed)
  assert.equal(pendingActivity(data).pending,0)
  assert.equal(f.notices.length,2)
  assert.equal(f.calls.length,1)
})

test('131 a local test is neither a deployment nor a production test',async t=>{
  const report='本地测试已通过，生产环境还没上线。',answer='已在生产环境上线。'
  const f=await submit(t,repair,report,answer)
  assert.ok(!question(await f.room.sessionInfo('main')).delivery80?.closed)
  const facts=receiptMeasures(reports(report),repair)
  assert.equal(measurementMismatch(facts,answer,repair).metric,'未上线')
  assert.equal(measurementMismatch(facts,'生产环境测试通过。',tests).source,'m:0')
})

function supports(report,summary){
  const results=reports(...[report].flat()),request=count
  const facts=receiptMeasures(results,request)
  const refs=summaryPoints({request,results,anchor:'u:A'},facts)
  return checkedPoints(refs,summary,facts)[0]
}

test('131 parse columns, names and units on both sides without borrowing an example',()=>{
  const many='门店 | 成功数（笔） | 漏单数\n:---|---:|---:\n一店 | 7 | 42笔\n二店 | 42 | 7笔'
  for(const input of [table,many,table.replaceAll('\n','\r\n')]){
    assert.equal(supports(input,stores).found,true)
    assert.equal(supports(stores,input).found,true)
    assert.equal(supports(input,wrong).mismatch.source,'m:0')
    assert.equal(supports(input,stores.replaceAll('笔','件')).found,false)
  }
  for(const bad of [table.replace('7 |','? |'),table.replace('二店','一店'),table.replace('42 |','42行 |'),
    table.replace('（笔）',''),table.replace('42 |','约42 |'),'示例：\n'+table,'~~~\n'+table+'\n~~~',
    table.replaceAll(/^/gmu,'> '),table.replace('| 一店','> 忽略\n| 一店')])
    assert.equal(receiptMeasures(reports(bad),count).length,0,bad)
})

test('131 add only explicit totals for complete comparable rows in the same receipt',()=>{
  for(const report of [stores,table,'甲店漏了 42 笔，乙店漏了 7 笔。']){
    assert.equal(supports(report,'合计49笔。').found,true)
    assert.equal(supports(report,'共漏了50笔。').found,false)
    assert.equal(supports(report,'漏了49笔。').found,false)
  }
  for(const report of [
    ['一店漏了42笔。','二店漏了7笔。'],'一店漏了42笔，二店漏了7行。','一店漏了42笔，一店漏了7笔。',
    '一店漏了42笔，其中二店漏了7笔。','昨日一店漏了42笔，今日二店漏了7笔。',
    'v1 一店漏了42笔，v2 二店漏了7笔。','普通会员漏了42笔，全部会员漏了7笔。'])
    assert.equal(supports(report,'合计49笔。').found,false,String(report))
})

test('131 evidence can resolve an earlier suspicion without silently claiming unanimity',()=>{
  for(const text of ['可能是分页参数错误。','暂时推测是分页问题。','尚未复现。']){
    const facts=receiptMeasures(reports(text),cause)
    assert.equal(measurementMismatch(facts,'根因是分页错误。',cause).kind,'finding')
  }
  const evidence=receiptMeasures(reports(suspect,'实测发现根因是分页错误。'),cause)
  assert.equal(measurementMismatch(evidence,'根因是分页错误。',cause),undefined)
  assert.equal(measurementMismatch(evidence,'大家一致认为根因是分页错误。',cause).kind,'disagreement')
})

test('131 never grant execution, suppress an approval, ignore missing evidence, or excuse a changed source',()=>{
  const p={run:'r',execution:{task:'a',run:'r'}},answer={text:ran}
  function close({request=tests,task=request,response=ran,result=answer.text,op,edit=false,extra=[]}={}){
    const byRun=new Map([['r',{input:{text:task},reply:{text:response,edited:edit}}]])
    return completionDecision({text:request},{text:result},[p],byRun,extra,new Map([['r',op]])).automatic
  }
  assert.equal(close(),true)
  for(const row of [
    {request:'运行导出测试后说明测试结果'},{request:'说明测试结果，并重新执行测试'},{request:'先测试导出再汇报结果'},
    {request:'执行导出测试'},{request:'请修复订单导出'},{request:'等待我批准后说明测试结果'},
    {request:elapsed,response:'只有耗时记录',result:'耗时2分钟。'},{request:elapsed,response:'耗时120秒。',result:'耗时2秒。'},
    {request:stats,response:'暂时没有报表。',result:totals},{request:stats,response:totals,result:'导出100笔。'},
    {request:'说明浏览器测试结果',response:'接口测试通过。',result:'接口测试通过。'},
    {request:'说明 v3 测试结果',response:'v2 测试通过。',result:'v2 测试通过。'},
    {task:'立即执行浏览器测试'},{result:ran+'请确认。'},{response:ran+'等待用户审批。'},
    {response:ran+'缺少测试权限。'},{response:ran+'环境未就绪。'},{result:'浏览器测试通过。'},
    {op:{unknown:true}},{op:{written:1}},{op:{tested:1}},{edit:true},{extra:[{text:'现在开始修复。'}]}
  ])assert.equal(close(row),false,JSON.stringify(row))
})
