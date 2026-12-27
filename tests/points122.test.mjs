import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {checkedPoints,pointRef,pointTitles,requirementPoints,summaryPoints,trackedPoints} from '../plugin/summary-check.js'
import {receiptMeasures} from '../plugin/summary-measures.js'

const anchor='u:A'
const ask=request=>requirementPoints({anchor,request})
const verdict=(points,answer,facts)=>checkedPoints(points,answer,facts).map(p=>p.found)
const questions='为什么只导出了部分订单？漏了多少笔？怎么解决？'
const answer='R1. 导出只查了第一页。\nR2. 漏了 42 笔。\nR3. 建议逐页读取。'

test('122 stable references locate the original UTF-16 ranges and retain no request or report text',()=>{
  const first='📎 订单核对\r\n~~~\r\n1. 给出根因 2. 提供修复文件\r\n~~~\r\n1. 给出根因\r\n2. 提供修复文件\r\n3. 写清回归结果（可选）'
  const extra='补充要求：\n- 说明缺失数量\n- 收集三方意见'
  const inputs=new Map([[anchor,'@总监 '+first],['u:B','【追加 #0123456789】 '+extra]])
  const points=requirementPoints({anchor,request:inputs.get(anchor),followups:[
    {source:'u:B',kind:'question',text:inputs.get('u:B')},{source:'u:C',kind:'hold',text:'其他事项'}]})
  assert.deepEqual(points.map(p=>p.id),['R1','R2','R3','R4','R5'])
  assert.deepEqual(points.map(p=>p.part),[0,1,2,0,1])
  assert.deepEqual(points.map(p=>p.evidence),['answer','file','test','count','opinion'])
  assert.deepEqual(points.map(p=>p.required),[true,true,false,true,true])
  assert.ok(points.every(p=>p.condition))
  assert.equal(points[0].range[0],first.lastIndexOf('给出根因'))
  for(const p of points)assert.equal((p.source===anchor?first:extra).slice(...p.range),p.title)
  const refs=points.map(pointRef)
  assert.doesNotMatch(JSON.stringify(refs),/给出根因|提供修复文件|写清回归结果|说明缺失数量|收集三方意见|title/u)
  assert.deepEqual(pointTitles(refs,inputs),points)
  assert.deepEqual(pointTitles(refs.map(({source,part})=>({source,part})),inputs),points)
  const summaryCheck=checkedPoints(points,'1. 分页出错。\n2. 见 private.patch\n4. 缺少 42 笔。')
  assert.doesNotMatch(JSON.stringify(summaryCheck),/分页出错|private|42|给出根因|title/u)
  const byKey=new Map([...inputs].map(([key,text])=>[key,{key,text,mine:true,followup:{anchor,state:'pending'}}]))
  const tracked=()=>trackedPoints({key:anchor},{summaryCheck},byKey)
  assert.deepEqual(tracked().map(p=>p.id),points.map(p=>p.id))
  byKey.get('u:B').edited=true
  assert.deepEqual(tracked().map(p=>p.id),['R1','R2','R3'])
})

test('122 explicit outcomes and independent questions are separated without turning prose or examples into assignments',()=>{
  for(const question of ['请给出根因、提供修复文件、写清回归结果。','分别给出根因、修复文件和回归结果',
    'R1 给出根因、R2 提供修复文件、R3 写清回归结果','R1：给出根因，R2：提供修复文件，R3：写清回归结果'])
    assert.deepEqual(ask(question).map(p=>p.evidence),['answer','file','test'],question)
  for(const question of [questions,'告诉我为什么漏单、少了多少笔、以后怎么避免','解释漏单原因，少了多少笔，怎么解决？']){
    const points=ask(question)
    assert.deepEqual(points.map(p=>p.evidence),['answer','count','answer'],question)
    assert.deepEqual(verdict(points,answer),[true,true,true])
  }
  for(const request of ['介绍自动化测试的优缺点','说明数量是如何计算的','写一篇文章，介绍软件测试结果',
    '举例说明：1. 给出根因 2. 执行测试','比较 R1 与 R2 的区别','请生成一份说明文档并提供 Markdown 文件',
    '写一篇文章；语言简洁；主题是回归测试',
    '例如，为什么漏单？漏了多少笔？','> 1. 给出根因\n> 2. 执行测试','核对发票数量'])
    assert.deepEqual(summaryPoints({anchor,request,results:[]}),[],request)
  assert.equal(ask('1. 如何估计数量？\n2. 怎样设计测试？').every(p=>p.evidence==='answer'),true)
})

test('122 generic acknowledgements, unresolved headings, copied conclusions and versions cannot fill missing answers',()=>{
  const points=ask(questions)
  for(const body of [
    '1. 已查。\n2. 已查。\n3. 已查。',
    '1. 原因待确认。\n2. 缺失数量待确认。\n3. 建议待确认。',
    '1. **原因**：已确认。\n2. v3。\n3. 已给出建议。',
    '1. 已完成。\n2. 第三页。\n3. 已交付。',
    '> 1. 只查了首页。\n> 2. 少了 42 笔。\n> 3. 按游标翻页。'
  ])assert.deepEqual(verdict(points,body),[false,false,false],body)
  assert.deepEqual(verdict(points,'1. 原因：在首页中断。\n2. 共四十二笔。\n3. 方案：在首页中断！'),[true,true,false])
  assert.deepEqual(verdict(points,'R1：已查，稍后补充。\nR2：42 笔。\nR3：按游标翻页。'),[false,true,true])
  const optional=ask('1. 可选：说明原因\n2. 必需：给出根因')
  assert.deepEqual(verdict(optional,'1. 首页之后停止查询。\n2. 首页之后停止查询。'),[false,true])
  const counts=ask('1. 昨日总数\n2. 今日总数')
  assert.deepEqual(verdict(counts,'1. 昨日：42笔\n2. 今日：42笔'),[true,true])
  const count=summaryPoints({request:'说明订单导出缺失数量',anchor,results:[]})
  assert.equal(count[0].unlisted,true)
  assert.deepEqual(verdict(count,'数量还没查到。'),[false])
  assert.deepEqual(verdict(count,'共 0 笔。'),[true])
  const check=summaryPoints({request:'请核对消耗时间',anchor,results:[{source:'m:1',status:'done',result:'耗时 2 分钟。'}]})
  assert.deepEqual(verdict(check,'1. 已查。'),[false])
})

test('122 compare whole items including a failure on the next line and keep the conflicting source',()=>{
  const points=ask('给出根因、提供修复文件、写清回归结果')
  const facts=receiptMeasures([{source:'m:7',status:'done',result:'回归 80 项，4 项失败。'}])
  const prefix='1. 查询在第一页结束。\n2. 修复见 orders.patch。\n3. 共 80 项。\n'
  assert.deepEqual(verdict(points,prefix+'其中 4 项失败。',facts),[true,true,true])
  const result=checkedPoints(points,prefix+'全部通过。',facts)
  assert.deepEqual(result.map(p=>p.found),[true,true,false])
  assert.equal(result[2].mismatch.source,'m:7')
  assert.equal(result[2].mismatch.metric,'失败')
  assert.deepEqual(verdict(points,'1. 漏查分页。\n2. 已交付。\n3. 已查。'),[true,false,false])
})

async function start(t,request){
  const f=fixture(t)
  f.user('A',request)
  const [job]=await f.send([item('核对导出')])
  await f.pending(1)
  await f.end('已委派')
  await f.deliver(job,'导出只读取了第一页，漏了 42 笔订单。建议逐页读取。')
  return f
}
const root=async f=>(await f.room.sessionInfo('main')).group.find(m=>m.key===anchor)

test('122 an optional omission does not renumber later items, trigger correction or block closure after restart',async t=>{
  const f=await start(t,'给出根因；可选：给出优化建议；说明缺失数量')
  const refs=f.notices[0].source.checkRefs
  assert.deepEqual(refs.map(p=>[p.id,p.required]),[['R1',true],['R2',false],['R3',true]])
  assert.doesNotMatch(JSON.stringify(refs),/给出根因|优化建议|缺失数量|逐页读取|title/u)
  await f.end('R1. 只读取了第一页。\nR3. 漏了 42 笔。')
  await f.restart()
  assert.equal(f.notices.length,1)
  const prompt=await root(f)
  assert.equal(prompt.leaderTasks.state,'done')
  assert.deepEqual(prompt.requirementEvidence.requirements.map(p=>p.found),[true,false,true])
})

test('122 repeated questions receive one read-only correction for substantive omissions, never another dispatch',async t=>{
  const f=await start(t,questions)
  await f.end('1. 已查。\n2. 已确认。\n3. 建议待确认。')
  assert.deepEqual(parse(f.notices[1]).missingPoints,[1,2,3])
  assert.deepEqual(f.notices[1].source.checkRefs,f.notices[0].source.checkRefs)
  assert.equal(f.notices[1].source.summaryOnly,true)
  await f.end(answer)
  await f.restart()
  assert.equal(f.notices.length,2)
  assert.equal(f.calls.length,1)
  assert.equal((await root(f)).leaderTasks.state,'done')
})
