import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {prepare} from '../plugin/files.js'
import {agentPresetId} from '../plugin/presets.js'
import {checkedPoints,pointTitles,requirementPoints} from '../plugin/summary-check.js'
import {documentGap} from '../plugin/leader-tasks.js'

const anchor='u:A'
const ask='分析导出问题 1. 缺失订单的根因 2. 涉及的订单数量 3. 修复建议'
const original='请生成设计文档和接口清单两个 Markdown 文件'
const now=f=>parse(f.notices.at(-1))
const current=async f=>(await f.room.sessionInfo('main')).group.find(m=>m.key===anchor)
const points=request=>requirementPoints({request,anchor})
const check=answer=>checkedPoints(points(ask),answer).map(i=>i.found)
async function begin(t,request,task){
  const f=fixture(t)
  f.user('A',request)
  const [job]=await f.send([item(task)])
  await f.pending(1)
  await f.end('已委派')
  return {f,job}
}

test('inline and sequence requirements preserve source offsets and ignore code and incidental numbers',()=>{
  const extra='先排查订单导出，再修改分页，最后补回归。'
  const list=requirementPoints({request:ask,anchor,followups:[{source:'u:B',text:extra,kind:'note'}]})
  assert.deepEqual(list.map(i=>i.part),[0,1,2,0,1,2])
  assert.deepEqual(list.map(i=>i.title),['缺失订单的根因','涉及的订单数量','修复建议','排查订单导出','修改分页','补回归。'])
  const refs=list.map(({source,part})=>({source,part}))
  assert.deepEqual(pointTitles(refs,new Map([[anchor,ask],['u:B',extra]])).map(p=>p.title),list.map(p=>p.title))
  assert.deepEqual(points('请核对：（1）数量（示例） （2）耗时').map(r=>r.title),['数量（示例）','耗时'])
  assert.deepEqual(points('先看 1.25，再看 2.10'),[])
  for(const text of ['价格 1.25 和 2.50','版本 1.0.0，时间 2:01','\x601. 示例 2. 测试\x60','~~~\n'+ask+'\n~~~','1. 提示 3. 示例'])
    assert.deepEqual(points(text),[])
})

test('repeated statements including matching headings cannot cover other points',()=>{
  assert.deepEqual(check('1. 导出只读取了第一页。\n2. **导出只读取了第一页**\n3. 导出只读取了第一页！'),[true,false,false])
  assert.deepEqual(check('1. 根因：导出只读取了第一页。\n2. 数量：导出只读取了第一页。\n3. 修复建议：导出只读取了第一页。'),[true,false,false])
  assert.deepEqual(check('1. 漏了第二页。\n2. 订单数量有影响。\n3. 按游标翻页。'),[true,false,true])
  assert.deepEqual(check('1. 漏了第二页。\n2. 共二百笔。\n3. 按游标翻页。'),[true,true,true])
  assert.deepEqual(check('1. 数据被分页截断。 2. 共影响 42 笔。 3. 建议逐页取完。'),[true,true,true])
  assert.deepEqual(check('一、原分页中断\n二、共 42 笔\n三、按游标翻页'),[true,true,true])
})

test('a duplicate summary triggers exactly one read-only correction and cannot silently close the original',async t=>{
  const {f,job}=await begin(t,ask,'分析订单')
  await f.deliver(job,'只读取了第一页，漏掉了 42 笔，应遍历所有分页。')
  const repeated='1. 只读取了第一页。\n2. 只读取了第一页。\n3. 只读取了第一页。'
  await f.end(repeated)
  assert.deepEqual(now(f).missingPoints,[2,3])
  assert.equal(f.notices[1].source.summaryOnly,true)
  assert.deepEqual(now(f).results[0].actions,[])
  assert.ok(f.guard('write'))
  await f.end(repeated)
  await f.restart()
  assert.equal((await current(f)).leaderTasks.state,'blocked')
  assert.equal((await current(f)).delivery80,undefined)
  assert.equal(f.notices.length,2)
  assert.equal(f.calls.length,1)
})

function write(f,index,filename,body='content for '+filename){
  const {task,member,branch,signal}=f.calls[index]
  const cwd=prepare(f.db,task)
  const session={id:branch,header:{id:branch,cwd,origin:'side',parentSession:'main',agentPreset:agentPresetId(member.id)}}
  f.ctx.workingDirectory={get:()=>cwd}
  const path='deliverables/'+filename
  const exec={name:'write',arguments:{file_path:path},agent:{session},signal}
  assert.equal(f.hooks.guard(exec),undefined)
  writeFileSync(join(cwd,path),body)
  f.hooks['tools/result'](exec,{isError:false,text:'ok'})
  return path
}

test('a single file under two names stays a gap in the receipt without exposing internal digests',async t=>{
  const {f,job}=await begin(t,original,original)
  const first=write(f,0,'design.md','one copy'),other=write(f,0,'api.md','one copy')
  await f.deliver(job,'已提供 '+first+'\n另见 '+other)
  assert.equal(now(f).documentGap.matched,1)
  assert.equal(now(f).documentGap.expected,2)
  assert.doesNotMatch(JSON.stringify(now(f)),/digest|one copy/)
})

test('unambiguous missing files have one authorized owner, a hold or no grant cannot create one',()=>{
  const a={run:'a',task:'请生成设计文档文件',status:'done',actions:['rework'],attachments:[{name:'design.md',bytes:6}]}
  const b={run:'b',task:'请生成接口清单文件',status:'done',actions:['rework']}
  const receipt={request:original,results:[a,b]}
  assert.equal(documentGap(receipt).run,'b')
  assert.equal(documentGap({...receipt,held:true}),undefined)
  assert.equal(documentGap({...receipt,results:[a,b,{...b,run:'c'}]}).run,undefined)
  assert.equal(documentGap({...receipt,results:[a,{...b,actions:['ask']}]}).run,undefined)
})

for(const mode of ['supplement','withdraw','replace'])test('missing document handoff respects original versions and authorized revision · '+mode,async t=>{
  const {f,job}=await begin(t,original,original)
  await f.deliver(job,'已提供 '+write(f,0,'design.md')+'。')
  const old=now(f)
  assert.deepEqual(old.documentGap.missing,['接口清单'])
  assert.equal(old.documentGap.run,job.run)
  assert.match(old.leaderTasks.next,/补交/)
  const reason=mode==='replace'?'重做接口清单，原件作废':'仅补交接口清单，保留设计文档'
  const [more]=(await f.call('group_review',{decisions:[{action:'rework',run:job.run,reason}]})).receipts
  await f.pending(2)
  await f.end('请补齐文件')
  await f.deliver(more,'已补交 '+write(f,1,'api.md')+'。')
  const before=now(f)
  const source=old.results[0].source
  if(mode==='replace'){
    assert.ok(!before.priorResults?.length)
    assert.ok(before.documentGap)
  }else{
    assert.equal(before.documentGap,undefined)
    assert.equal(before.priorResults[0].filesOnly,true)
    assert.equal(before.priorResults[0].result,undefined)
    assert.equal(before.priorResults[0].source,source)
    assert.deepEqual(before.priorResults[0].attachments.map(a=>a.name),['design.md'])
  }
  await f.end('文档已整理完成。')
  if(mode==='withdraw')f.db.sql('INSERT INTO group_marks VALUES(?,?,?,?)','main',source,1,JSON.stringify({deleted:true}))
  await f.restart()
  assert.equal(f.calls.length,2)
  assert.equal(f.notices.length,2)
  const settled=await current(f)
  if(mode==='supplement')assert.equal(settled.delivery80?.state,'automatic',JSON.stringify(settled.delivery80||settled.leaderTasks))
  else assert.ok(!settled.delivery80?.closed)
})
