import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {receiptMeasures} from '../plugin/summary-measures.js'
import {checkedPoints,summaryPoints} from '../plugin/summary-check.js'
import {pendingActivity} from '../plugin/session-activity.js'
import {leaderInbox80} from '../plugin/inbox-model.js'
import {teamRounds37} from '../frontend/chat/round-index.mjs'

const count='说明订单导出缺失数量',cause='查询订单导出为什么缺数据',advice='说明订单导出修复建议'
const retain='建议保留退款单独计算。',remove='建议取消退款单独计算。'
const report='导出漏了 42 笔。',extra='总共漏了 42 笔，其中退款有 22 笔。'
const prompt=data=>data.group.find(m=>m.key==='u:A')
function check(request,...reports){
  const results=reports.map((result,n)=>({status:'done',source:'m:'+n,memberId:'a'+n,run:'r'+n,result}))
  const facts=receiptMeasures(results,request)
  const refs=summaryPoints({anchor:'u:A',request,results},facts)
  return text=>checkedPoints(refs,text,facts)?.[0]
}
async function start(t,request,...reports){
  const f=fixture(t)
  f.user('A',request)
  const jobs=await f.send(reports.map((_,i)=>item('核对订单数据','甲乙'[i])))
  await f.pending(jobs.length)
  await f.end('已派发')
  for(const [i,r] of reports.entries())await f.deliver(jobs[i],r)
  return f
}

for(const [request,original,bad,good] of [
  [count,'一店漏了 42 笔，二店漏了 7 笔。','一店漏了 7 笔，二店漏了 42 笔。','二店漏了七笔，一店漏了四十二笔。'],
  [count,'直营店漏了 42 笔，加盟店漏了 7 笔。','直营店漏了 7 笔，加盟店漏了 42 笔。','加盟店遗漏七笔，直营店少计四十二笔。'],
  [count,'普通会员漏了 42 笔，金卡会员漏了 7 笔。','普通会员漏了 7 笔，金卡会员漏了 42 笔。','金卡会员漏了 7 笔，普通会员漏了 42 笔。'],
  [count,report,extra,'导出漏了 42 笔，退款数量未核实。'],
  [advice,retain,remove,'建议不要取消退款单独计算。'],
  [cause,'根因是退款记录被错误排除了。','退款记录没有被排除，是商品名称为空造成的。','退款记录被排除了。']
])test('128 one read-only correction for '+bad,async t=>{
  const f=await start(t,request,original)
  await f.end(bad)
  const correction=parse(f.notices[1])
  assert.equal(f.notices[1].source.summaryOnly,true)
  assert.equal(correction.mismatchedMeasures[0].source,correction.results[0].source)
  assert.deepEqual(correction.results[0].actions,[])
  assert.ok(f.guard('write'))
  assert.ok(!prompt(await f.room.sessionInfo('main')).delivery80?.closed)
  await f.end(good)
  await f.restart()
  const data=await f.room.sessionInfo('main'),p=prompt(data)
  assert.equal(p.delivery80?.automatic,true,p.leaderTasks.reason)
  assert.equal(p.requirementEvidence.requirements[0].links[0].source,correction.results[0].source)
  assert.equal(pendingActivity(data).pending,0)
  assert.equal(f.notices.length,2)
  assert.equal(f.calls.length,1)
})

test('128 arbitrary names remain tied to their figures across releases and unit conversions',()=>{
  for(let n=1;n<=10;n++){
    const a='星河-'+n+'号店',b='星河-'+(n+1)+'号店'
    const verify=check(count,'v2.1 '+a+'漏了42笔，'+b+'漏了7笔。v2.2 '+a+'漏了6笔。')
    assert.equal(verify('v2.2 '+a+'漏了6笔。v2.1 '+b+'遗漏7笔，'+a+'少计42笔。').found,true)
    for(const wrong of ['v2.1 '+a+'漏了7笔，'+b+'漏了42笔。','v2.2 '+a+'漏了42笔。'])
      assert.equal(verify(wrong).mismatch?.source,'m:0',wrong)
    const elapsed=check('说明导出耗时',a+'耗时2分钟，'+b+'耗时7秒。')
    assert.equal(elapsed(b+'耗时7000毫秒，'+a+'耗时120秒。').found,true)
    assert.equal(elapsed(a+'耗时7000毫秒，'+b+'耗时120秒。').mismatch?.source,'m:0')
  }
})

test('128 a total does not substantiate a new breakdown, independent evidence remains separate',()=>{
  const verify=check(count,report)
  for(const text of [extra,'总共漏了42笔（其中退款22笔）。','漏了42笔，其中退款有22条。','漏了42笔。负责人独立判断：其中退款有22笔。','星城会员漏了42笔。'])
    assert.equal(verify(text)?.mismatch?.kind,'unsupported',text)
  const supported=verify('漏了42笔，负责人独立判断：根据新对账单第六列，其中退款有22笔。')
  assert.equal(supported.found,true)
  assert.equal(supported.independent,true)
  assert.deepEqual(supported.citations,['m:0'])
  assert.equal(check(count,extra)(extra).found,true)
  assert.equal(verify('核对发现导出漏了42笔，建议按每批20笔重试。').found,true)
  assert.equal(check(count,report)('漏了42笔。\n> 其中退款有22笔。\n假设其中退款有22笔。').found,true)
})

test('128 the same object is required for a reversal and an unresolved count stays disputed',()=>{
  assert.equal(check(advice,retain)('建议取消原有的退款单独计算。').mismatch.kind,'finding')
  assert.equal(check(advice,retain)('建议取消优惠单独计算。').found,true)
  const diagnosis=check(cause,'根因是商户分区被误删除了。')
  assert.equal(diagnosis('商户分区没有被删除。').mismatch.kind,'finding')
  assert.equal(diagnosis('商户分区被删除了。').found,true)
  const same=check(count,'星城·北店漏了42笔，星城·北店漏了7笔。')
  assert.equal(same('星城·北店漏了7笔。').mismatch.kind,'disagreement')
})

test('128 conflicting views link both reports and do not prevent independent advice',async t=>{
  const f=await start(t,advice,retain,remove)
  await f.end('大家一致建议取消退款单独计算。')
  const fix=parse(f.notices[1]),conflict=fix.mismatchedMeasures[0]
  assert.equal(conflict.kind,'disagreement')
  assert.deepEqual(new Set(conflict.sources),new Set(fix.results.map(r=>r.source)))
  await f.end('甲建议保留退款单独计算，乙建议取消退款单独计算。负责人独立判断：根据新增的对账清单，建议取消退款单独计算。')
  const p=prompt(await f.room.sessionInfo('main'))
  assert.equal(p.delivery80?.automatic,true)
  assert.equal(p.requirementEvidence.requirements[0].independent,true)
  assert.equal(p.requirementEvidence.requirements[0].links.length,2)
  assert.equal(f.notices.length,2)
  assert.equal(f.calls.length,2)
})

test('128 a persistent unsupported figure stays visible without granting acceptance or asking for a user decision',async t=>{
  const f=await start(t,count,report)
  await f.end(extra)
  await f.end(extra)
  await f.restart()
  const data=await f.room.sessionInfo('main'),p=prompt(data)
  assert.equal(p.delivery80,undefined)
  assert.equal(p.leaderTasks.state,'blocked')
  assert.equal(p.leaderTasks.items.at(-1).summaryReview,true)
  assert.match(p.leaderTasks.reason,/退款.*缺少数字依据/u)
  assert.equal(p.requirementEvidence.requirements[0].links[0].source,parse(f.notices[0]).results[0].source)
  assert.equal(pendingActivity(data).pending,0)
  const inbox=leaderInbox80(data,teamRounds37(data),()=>false)
  assert.equal(inbox.tracking[0].rows[0].label,'结论待核对')
  assert.equal(inbox.tracking[0].done,1)
  const project=data.projects.find(r=>r.summaryReview)
  const withAsk={...project,execution:{...project.execution,leaderReview:{action:'ask',reason:'需要你选择统计口径。'}}}
  assert.deepEqual(pendingActivity({...data,projects:[withAsk]}),{pending:1,kind:'input'})
  assert.equal(f.notices.length,2)
  assert.equal(f.calls.length,1)
})

test('128 reordered groups, accurate causes, independently supported views and creative writing need no correction',async t=>{
  for(const [request,member,answer] of [
    [count,'普通会员漏了42笔，金卡会员漏了7笔。','金卡会员漏了7笔，普通会员漏了42笔。'],
    [cause,'根因是查询超时。','根因是查询超时。'],
    [advice,retain,'成员建议保留退款单独计算。负责人独立判断：根据新增的对账清单，建议取消退款单独计算。'],
    ['写一篇关于订单的故事',retain,remove]
  ]){
    const f=await start(t,request,member)
    await f.end(answer)
    const p=prompt(await f.room.sessionInfo('main'))
    assert.equal(p.delivery80?.automatic,true,request)
    assert.equal(f.notices.length,1)
    assert.equal(f.calls.length,1)
  }
})
