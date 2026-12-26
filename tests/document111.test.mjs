import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture,item} from './dispatch-fixture.mjs'
import {prepare} from '../plugin/files.js'
import {agentPresetId} from '../plugin/presets.js'
import {documentCheck} from '../plugin/delivery-check.js'
import {informational} from '../plugin/completion-policy.js'
import {pendingActivity} from '../plugin/session-activity.js'

const file=name=>({name,bytes:15})
const request='请生成设计文档和接口清单两个 Markdown 文件'
const cases='请生成设计文档和测试用例两个 Markdown 文件'
const inspect=async f=>{
  const data=await f.room.sessionInfo('main')
  const ack=data.group.find(m=>m.key==='u:root').delivery80
  assert.equal(pendingActivity(data).pending,ack.closed?0:1)
  return ack
}
async function dispatch(t,text,files,{task=text,body,summary}={}){
  const f=fixture(t)
  f.user('root',text)
  const [job]=await f.send([item(task)])
  await f.pending(1)
  await f.end('已委派')
  const {task:work,member,branch,signal}=f.calls[0]
  const cwd=prepare(f.db,work)
  const session={id:branch,header:{id:branch,cwd,origin:'side',parentSession:'main',agentPreset:agentPresetId(member.id)}}
  f.ctx.workingDirectory={get:()=>cwd}
  for(const [name,content] of files){
    const path='deliverables/'+name
    const exec={name:'write',arguments:{file_path:path},agent:{session},signal}
    assert.equal(f.hooks.guard(exec),undefined)
    writeFileSync(join(cwd,path),content)
    f.hooks['tools/result'](exec,{isError:false,text:'saved'})
  }
  await f.deliver(job,body||files.map(([n])=>'文档见 deliverables/'+n).join('\n'))
  await f.end(summary||'已整理所需资料，详见本次附件。')
  return f
}

test('111 checks every named or typed deliverable once and ignores references, revisions and empty files',()=>{
  const names=['design.md','design_v2.md','design_final.md','design_第3版.md','debug.md'].map(file)
  const check=documentCheck(request,[...names,{name:'api.md',bytes:0},file('api.png')])
  assert.deepEqual(check.missing,['接口清单'])
  assert.equal(check.matched,1)
  assert.deepEqual(documentCheck(request,[file('api.md'),file('design.md')]).missing,[])
  assert.deepEqual(documentCheck('请生成接口清单文件',[file('design.md')]).missing,['接口清单'])
  assert.deepEqual(documentCheck('生成两个文件 A.md 和 B.md',[file('a.md'),file('c.md')]).missing,['b.md'])
  assert.deepEqual(documentCheck('生成需求设计文档、接口设计文档、数据库设计文档',
    [file('需求设计_v2.md'),file('接口设计.docx')]).missing,['数据库设计文档'])
  assert.equal(documentCheck('请生成两个独立的 Markdown 文件',names.slice(0,4)).matched,1)
  assert.equal(documentCheck('分析接口文档和测试用例的差异',[]),undefined)
  assert.equal(documentCheck('查一下订单，暂时不用生成文件',[]),undefined)
})

test('111 a missing or renamed duplicate file holds the inbox open across a restart',async t=>{
  for(const files of [[['design.md','a']],[['design.md','a'],['api.md','a']],[['design_v1.md','a'],['design_v2.md','b']]]){
    const f=await dispatch(t,request,files)
    for(const ack of [await inspect(f),await f.restart().then(()=>inspect(f))]){
      assert.equal(ack.state,'review')
      assert.equal(ack.kind,'document')
      assert.deepEqual(ack.documents.missing,['接口清单'])
      assert.match(ack.reason,/接口清单/u)
      assert.equal(ack.documents.matched,1)
      assert.equal(ack.documents.expected,2)
    }
  }
})

test('111 producing test cases does not require running them, while a real test instruction stays open',async t=>{
  const files=[['design.md','设计方案'],['cases.md','测试用例']]
  const partial=await dispatch(t,cases,files.slice(0,1))
  const ack=await inspect(partial)
  assert.equal(ack.kind,'document')
  assert.deepEqual(ack.documents.missing,['测试用例'])
  const complete=await inspect(await dispatch(t,cases,files))
  assert.equal(complete.state,'automatic')
  assert.deepEqual(complete.documents.missing,[])
  assert.equal((await inspect(await dispatch(t,cases+'，然后执行测试用例',files))).closed,false)
  for(const text of ['写测试用例并执行','编写测试用例，然后运行','生成测试用例，等我审核','整理测试用例并发布'])
    assert.equal(informational(text),false,text)
})

test('111 a question about a previous release can close, an action or an approval cannot',async t=>{
  const text='解释一下为什么发布后看不到按钮'
  const f=await dispatch(t,text,[],{body:'未打开按钮权限。',summary:'按钮依赖权限开关，需要检查开关。'})
  assert.equal((await inspect(f)).state,'automatic')
  for(const r of [text+'，然后帮我发布','先发布后解释为什么看不到按钮','写一篇介绍并发布','分析发布问题并部署','为什么发布后看不到按钮，等我确认'])
    assert.equal(informational(r),false,r)
})
