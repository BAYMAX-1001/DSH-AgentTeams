import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {pendingActivity} from '../plugin/session-activity.js'
import {completionDecision} from '../plugin/completion-policy.js'
import {receiptMeasures,measurementMismatch,inquiryAnswered} from '../plugin/summary-measures.js'

const cause='订单漏导的原因是什么',stats='统计导出数据',results='说明导出测试结果'
const uncertain='可能是分页问题，缺日志，不能确认。',guess='可能与分页有关，尚未确认。'
const confirmed='已确认是分页问题。'
const shops='南门店漏了 42 笔，滨河店漏了 7 笔。'
const table='| 门店 | 成功（笔） | 失败（笔） |\n| --- | --- | --- |\n| 甲店 | 98 | 2 |\n| 乙店 | 91 | 9 |'
const partition='共 200 笔，成功 198 笔，失败 2 笔。'
const rate='成功率 99%，失败率 1%。'
const reports=(...rows)=>rows.map((result,i)=>({status:'done',source:'m:'+i,run:'r'+i,memberId:'a'+i,result}))
const prompt=info=>info.group.find(m=>m.key==='u:A')

async function dispatch(t,request,...rows){
  const f=fixture(t)
  f.user('A',request)
  const jobs=await f.send(rows.map((_,i)=>item('核对订单数据','甲乙'[i])))
  await f.pending(jobs.length)
  await f.end('已派发')
  for(const [i,r] of rows.entries())await f.deliver(jobs[i],r)
  return f
}

async function checkClosed(f,n=1){
  await f.restart()
  const info=await f.room.sessionInfo('main'),p=prompt(info)
  assert.equal(p.delivery80?.automatic,true,p.delivery80?.reason||p.leaderTasks.reason)
  assert.equal(p.delivery80.closedAt,null)
  assert.equal(pendingActivity(info).pending,0)
  assert.equal(f.db.all('SELECT * FROM group_user_acceptance').length,0)
  assert.equal(f.notices.length,n)
  return p
}

for(const [q,report,wrong,right] of [
  [cause,uncertain,confirmed,guess],
  ['分析披露延迟原因','初步怀疑是归档窗口错位，还没复现。','已确认是归档窗口错位。','可能是归档窗口错位，仍需验证。'],
  [stats,partition,'成功率 1%，失败率 99%。',rate],
  [stats,table,'甲店成功 98 笔，失败 9 笔；乙店成功 91 笔，失败 2 笔。','乙店成功 91 笔，失败 9 笔；甲店成功 98 笔，失败 2 笔。'],
  [stats,'本周导出 20 笔，上周 50 笔。','本周导出 20 笔，上周 20 笔。','上周 50 笔，本周导出 20 笔。'],
  [results,'导出请求已提交，文件尚未生成。','导出文件已生成。','请求已提交，仍在等文件生成。'],
  [results,'接口返回 200，但文件内容为空。','接口返回 500，但文件内容为空。','接口返回 200，但文件内容为空。'],
  [results,'Chrome 已通过，Edge 测试失败。','Edge 已通过，Chrome 测试失败。','Edge 测试失败，Chrome 已通过。']
])test('136 one read-only correction linked to the original receipt: '+wrong,async t=>{
  const f=await dispatch(t,q,report)
  await f.end(wrong)
  assert.equal(f.notices[1]?.source.summaryOnly,true)
  const notice=parse(f.notices[1]),source=notice.results[0].source
  assert.equal(notice.mismatchedMeasures[0].source,source)
  assert.deepEqual(notice.results[0].actions,[])
  assert.ok(f.guard('write'))
  assert.ok(f.guard('group_review'))
  assert.ok(f.guard('group_mention'))
  await f.end(right)
  const p=await checkClosed(f,2)
  assert.equal(p.requirementEvidence.requirements[0].links[0].source,source)
  assert.equal(f.calls.length,1)
})

test('136 repeated overstatement remains a leader correction after restart, without another execution or user approval',async t=>{
  const f=await dispatch(t,cause,uncertain)
  await f.end(confirmed)
  await f.end('负责人独立判断：根据刚才的描述，已确认是分页问题。')
  await f.restart()
  const info=await f.room.sessionInfo('main'),p=prompt(info)
  assert.ok(!p.delivery80?.closed)
  assert.ok(p.leaderTasks.items.at(-1).summaryReview)
  assert.equal(pendingActivity(info).pending,0)
  assert.equal(f.calls.length,1)
  assert.equal(f.notices.length,2)
})

test('136 only a firm observation of the same diagnosis can strengthen a hypothesis',async t=>{
  const f=await dispatch(t,cause,uncertain,'日志第 42 行确认是分页问题。')
  const receipts=parse(f.notices[0]).results
  await f.end(confirmed)
  const p=await checkClosed(f)
  assert.deepEqual(p.requirementEvidence.requirements[0].links.map(l=>l.source),[receipts[1].source])
  const facts=receiptMeasures(reports(uncertain,'实测发现缓存错误。'),cause)
  for(const s of ['分页问题。','是分页问题。','已确定是分页问题。','问题出在分页。','原因是分页和缓存异常。','我判断是分页问题。'])
    assert.equal(measurementMismatch(facts,s,cause)?.source,'m:0',s)
  assert.equal(measurementMismatch(facts,'已确认是缓存问题。',cause),undefined)
  const mixed=receiptMeasures(reports(uncertain,confirmed),cause)
  assert.equal(measurementMismatch(mixed,'大家一致认为是分页问题。',cause)?.kind,'disagreement')
})

test('136 a bounded answer can finish the question even when the cause remains uncertain',async t=>{
  for(const [report,summary] of [[uncertain,guess],[confirmed,guess],[uncertain,'原因待验证。'],
    ['缺日志，无法确认原因。','缺日志，原因尚未证实。'],['未复现。','尚未复现。']]){
    const f=await dispatch(t,cause,report)
    await f.end(summary)
    const p=await checkClosed(f)
    assert.match(p.delivery80.reason,/已答复，原因待验证/u)
    assert.equal(f.calls.length,1)
  }
})

test('136 a report and a correct statistical summary agree across wordings and order',async t=>{
  for(const q of [stats,'帮我统计订单导出缺失数量','请分别统计两家店各漏了几笔订单，只给数字。']){
    const f=await dispatch(t,q,shops)
    await f.end('滨河店漏了 7 笔，南门店漏了 42 笔。')
    await checkClosed(f)
    assert.equal(f.calls.length,1)
  }
})

test('136 rates need an actual nonzero total, a complete partition and a shared source, version, unit and scope',()=>{
  const check=(rows,answer=rate)=>inquiryAnswered('statistics',reports(...rows),stats,answer)
  assert.equal(check([partition]),true)
  assert.equal(check([shops],'合计漏了 49 笔。'),true)
  assert.equal(check([shops],'南门店漏了 42 笔。'),false)
  assert.equal(check([partition],'成功率 99%。'),false)
  for(const rows of [['成功 198 笔，失败 2 笔。'],['共 200 笔，成功 198 笔，失败 3 笔。'],
    ['共 200 笔。','成功 198 笔，失败 2 笔。'],['共 0 笔，成功 0 笔，失败 0 笔。'],
    ['共 200 笔，成功 198 笔，失败 2 行。'],['共 200 笔，成功 198 笔，昨日失败 2 笔。'],
    ['v1 共 200 笔，成功 198 笔，v2 失败 2 笔。'],['共 200 笔，成功 198 笔，甲店失败 2 笔。']])
    assert.equal(check(rows),false,rows.join('/'))
})

test('136 actual work, required files, approvals, user questions and incomplete evidence stay open',()=>{
  function auto({request=stats,task='核对订单数据',reply=partition,answer=rate,op,edit=false,review}){
    const live=[{run:'r',execution:{task,run:'r',leaderReview:review}}]
    return completionDecision({text:request},{text:answer},live,
      new Map([['r',{input:{text:task},reply:{text:reply,edited:edit}}]]),[],new Map([['r',op]])).automatic
  }
  assert.equal(auto({}),true)
  for(const request of ['统计导出数据，等我验收','统计导出数据后提交','统计导出数据并修复','统计导出数据后运行测试',
    '统计导出数据并提供 Excel 文件','统计导出数据，先经我批准','统计并发布导出数据','统计导出数据并写入文件'])
    assert.equal(auto({request}),false,request)
  for(const row of [{task:'运行测试后汇总'},{op:{unknown:true}},{op:{tested:1}},{op:{written:1}},{edit:true},
    {reply:'已完成。'},{answer:rate+'请确认。'},{review:{action:'ask',reason:'需要确认统计口径'}}])
    assert.equal(auto(row),false,JSON.stringify(row))
  for(const extra of ['请确认范围。','需要你提供日志。','缺少访问权限。','仍需授权。','等待用户审批。','尚未完成修复。'])
    assert.equal(auto({request:cause,reply:uncertain,answer:guess+extra}),false,extra)
})
