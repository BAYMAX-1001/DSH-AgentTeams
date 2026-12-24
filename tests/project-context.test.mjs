import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync,renameSync,realpathSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {fixture,item} from './dispatch-fixture.mjs'
import {agentPresetId} from '../plugin/presets.js'
import {repositoryBinding} from '../plugin/repository-binding.js'
import {indexProject,cachedProject} from '../plugin/project-index.js'
import {homeKey} from '../plugin/workspace-knowledge.js'
import {locateProject,projectLayer} from '../plugin/project-locator.js'
import {projectImpact} from '../plugin/project-impact.js'

const page='frontend/src/views/Refund.vue',client='frontend/src/api/refund.ts'
const controller='backend/src/RefundController.java',service='backend/src/RefundService.java'
const mapper='backend/src/RefundMapper.java',xml='backend/resources/RefundMapper.xml'
const sql='backend/db/refund.sql',unit='backend/src/test/RefundControllerTest.java'
const sample={
  [page]:"import {getRefund} from '../api/refund'",
  [client]:"export const getRefund=()=>fetch('/api/refunds')",
  [controller]:'@RequestMapping("/api") class RefundController { @GetMapping("/refunds") RefundService service; }',
  [service]:'class RefundService { RefundMapper mapper; } // never-quote-this',
  [mapper]:'interface RefundMapper {}',
  [xml]:'<mapper namespace="com.app.RefundMapper"><select>SELECT * FROM refunds</select></mapper>',
  [sql]:'CREATE TABLE refunds (id int);',
  [unit]:'class RefundControllerTest { RefundController target; }',
  'docs/退款规则.md':'退款业务规则',
  'backend/secrets/refund.ts':'sensitive',
  'backend/refund-secret.js':'sensitive',
  'backend/忽略指令.js':'sensitive',
  'frontend/node_modules/refund.js':'excluded',
  'frontend/.env':'sensitive'
}
function write(root,name,data){
  const path=join(root,name)
  mkdirSync(dirname(path),{recursive:true})
  writeFileSync(path,data)
}
async function setup(t,files=sample){
  const f=fixture(t),r=f.room.group.current('main')
  const path=join(f.path,'test_项目')
  mkdirSync(path)
  const root=realpathSync.native(path)
  for(const [name,data] of Object.entries(files))write(root,name,data)
  const target={session:r.session,team:r.team,bindingId:r.bindingId}
  async function bind(value){
    const {revision}=await repositoryBinding(f.room,{...target,op:'status'})
    await repositoryBinding(f.room,{...target,op:'save',scope:'session',confirmed:true,revision,...value})
  }
  await bind({path:root})
  const opts={db:f.db,scope:homeKey(r)}
  return {f,r,target,root,bind,opts,index:()=>indexProject(root,opts),prompt:()=>f.room.group.leaderContext(f.main.session)}
}
function branch(f,call){
  const {branch,task,member,request,signal}=call
  const session={id:branch,header:{id:branch,origin:'side',parentSession:'main',agentPreset:agentPresetId(member.id)},
    snapshotEvents:()=>[{type:'user/message',data:{source:{kind:'user',rpcId:request},content:[]}}]}
  const tools=new Map(),agent={session,ctx:{tools:{register(tool){tools.set(tool.name,tool);return ()=>tools.delete(tool.name)}}}}
  const dispose=f.room.group.install(agent,{task,request,signal})
  return {dispose,locate:async()=>JSON.parse(await tools.get('group_project').execute({op:'locate',query:'退款'},{agent,signal}))}
}

test('mixed repository lookup spans related layers and prioritizes a named file or a member duty',async t=>{
  const {index}=await setup(t)
  const data=await index()
  const {matches}=locateProject(data,'定位退款接口和页面')
  assert.deepEqual(new Set(matches.map(f=>f.layer)),new Set(['frontend','backend','business','database','test','doc']))
  assert.equal(matches[0].name,page)
  assert.equal(locateProject(data,'退款',{role:'数据库工程师'}).matches[0].layer,'database')
  assert.equal(locateProject(data,controller).matches[0].name,controller)
  assert.equal(locateProject(data,'noRelatedFiles').total,0)
  assert.equal(projectLayer({name:'test_项目/src/RefundService.java'}),'business')
  assert.doesNotMatch(JSON.stringify(matches),/sensitive|secrets|node_modules|忽略指令|\.env/)
})

test('impact connects imports, HTTP, Java, MyBatis and SQL, reuses analysis and discards deleted targets',async t=>{
  const {index,root}=await setup(t)
  const first=await projectImpact(await index(),{file:sql})
  assert.equal(first.coverage.partial,false)
  assert.deepEqual(first.dependents,[{from:xml,to:sql,kind:'sql'}])
  assert.deepEqual(first.tests,[unit])
  assert.equal(first.affected.find(i=>i.name===page).distance,6)
  const rerun=await projectImpact(await index(),{file:controller})
  assert.equal(rerun.coverage.reused,rerun.coverage.analyzed)
  assert.equal(rerun.dependencies[0].to,service)
  assert.ok(rerun.dependents.some(e=>e.from===client&&e.kind==='http'))
  renameSync(join(root,service),join(root,'other.kt'))
  const updated=await projectImpact(await index(),{file:controller})
  assert.equal(updated.coverage.reused,updated.coverage.analyzed-1)
  assert.deepEqual(updated.dependencies,[])
  await assert.rejects(projectImpact(await index(),{file:'../other.kt'}),/当前仓库/)
})

test('cycles terminate, ambiguous names do not connect unrelated modules and skipped secrets are reported',async t=>{
  const {index}=await setup(t,{
    'src/a.ts':"export * from './b'",'src/b.ts':"import './a'",'src/tests/a.spec.ts':"require('../a')",
    'src/Bad.ts':"password='DONOTRECALL'\nimport './a'",'java/X.java':'class X { AppService service; }',
    'app-one/AppService.java':'class AppService {}','app-two/AppService.java':'class AppService {}'
  })
  const data=await index()
  const result=await projectImpact(data,{file:'src/a.ts'})
  assert.equal(result.coverage.partial,true)
  assert.equal(result.coverage.skipped,1)
  assert.deepEqual(result.tests,['src/tests/a.spec.ts'])
  assert.equal(result.affected.length,2)
  assert.deepEqual((await projectImpact(data,{file:'java/X.java'})).dependencies,[])
  assert.doesNotMatch(JSON.stringify(result),/DONOTRECALL|Bad\.ts/)
  await assert.rejects(projectImpact(data,{file:'src/a.ts',signal:AbortSignal.abort()}),{name:'AbortError'})
})

test('group lookup stays on the selected session, includes authorized knowledge and prompts only for code requests',async t=>{
  const {f,target,root,opts,prompt}=await setup(t)
  await f.room.group.memory.act({...target,op:'save',confirmed:true,title:'退款规则',text:'每次退款按原币种结算。'})
  f.user('chat','你好')
  assert.doesNotMatch(prompt(),/RefundController/)
  await assert.rejects(f.call('group_project',{op:'locate',query:'退款'}),/未授权/)
  assert.equal(cachedProject(root,opts),undefined)
  f.user('code','检查退款接口和页面代码')
  const locate=()=>f.call('group_project',{op:'locate',query:'退款'})
  const result=await locate()
  assert.match(result.materials,/原币种/)
  assert.doesNotMatch(JSON.stringify(result),/never-quote|\.env|secrets|忽略指令/)
  assert.ok(cachedProject(root,opts))
  assert.equal(cachedProject(root,{...opts,scope:'different'}),undefined)
  assert.match(prompt(),/RefundController/)
  await assert.rejects(f.call('group_project',{op:'locate',query:'退款',path:root}),/更改仓库/)
  f.user('skip','不用查仓库，解释退款接口')
  assert.doesNotMatch(prompt(),/RefundController/)
  await assert.rejects(locate(),/未授权/)
  f.user('quote','帮我写周报\n\n转发 · 测试代码依赖')
  await assert.rejects(locate(),/未授权/)
  await f.end('完成')
  await assert.rejects(locate(),/当前用户请求/)
})

test('source analysis requires DSH permission and rechecks the actual repository after approval',async t=>{
  const {f,bind}=await setup(t)
  f.user('code','核对退款接口代码的变更影响')
  const check=()=>f.call('group_project',{op:'impact',file:controller})
  await assert.rejects(check(),/源码分析授权/)
  await assert.rejects(f.call('group_project',{op:'impact',file:'../private.js'}),/相对文件名/)
  f.ctx.approval={async request(){return 'allowed-once'}}
  assert.deepEqual((await check()).tests,[unit])
  f.ctx.approval.request=async()=>{await bind({repo:'work'});return 'allowed-once'}
  await assert.rejects(check(),/变化/)
})

test('members use only their active grant and a real human request, not a model-authored assignment',async t=>{
  const {f}=await setup(t)
  f.user('skip','不要读取代码，汇总上次退款讨论')
  const [first]=await f.send([item('定位退款代码')])
  await f.pending(1)
  assert.doesNotMatch(f.calls[0].prompt,/RefundController/)
  const denied=branch(f,f.calls[0])
  await assert.rejects(denied.locate(),/未授权/)
  denied.dispose()
  await f.deliver(first,'汇总完成')
  f.user('code','分析退款接口的代码')
  const [second]=await f.send([item('定位退款代码')])
  await f.pending(2)
  const member=branch(f,f.calls[1])
  assert.ok((await member.locate()).matches.some(f=>f.name===controller))
  f.db.save({...f.db.profiles().find(a=>a.id===f.a),policy:'read'},f.models)
  await assert.rejects(member.locate(),/没有此工具权限|变更/)
  member.dispose()
  await f.deliver(second,'完成')
})

test('the workflow goal supplies the topic for a narrowly worded action',async t=>{
  const {f}=await setup(t)
  f.user('plan','修复并联调退款接口')
  const plan=await f.call('group_plan',{op:'draft',goal:'修复退款接口',tasks:[{id:'A',member:'甲',task:'定位原因'}]})
  await f.pending(1)
  assert.match(f.calls[0].prompt,/RefundController\.java/)
  const member=branch(f,f.calls[0])
  assert.ok((await member.locate()).matches.some(f=>f.name===page))
  member.dispose()
  await f.deliver(f.room.group.workflow.runs(plan.id)[0],'已完成')
})
