import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {fixture} from './dispatch-fixture.mjs'
import {discoverProject} from '../plugin/acceptance-discovery.js'
import {BrowserChecks} from '../plugin/browser-check.js'
import {scanApproved} from '../plugin/browser-generation.js'
import {workspaceResources,resourcesFor} from '../plugin/workspace-resources.js'
import {homeKey} from '../plugin/workspace-knowledge.js'

const url='http://localhost:4179/'
function setup(t){
  const f=fixture(t),r=f.room.group.current('main')
  const base={session:r.session,bindingId:r.bindingId,team:r.team}
  const root=mkdtempSync(join(tmpdir(),'resources68-'))
  const checks=new BrowserChecks(f.room),requests=[]
  t.after(()=>{checks.close();rmSync(root,{recursive:true,force:true})})
  const api=(op,p={})=>workspaceResources(f.room,{...base,op,...p})
  const call=(op,p={})=>checks.handle({...base,repo:'work',op,...p})
  const put=(name,text)=>{const path=join(root,name);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,text)}
  const register=async(name,role)=>{
    const {locationVersion}=await api('catalog')
    const {repo}=await api('register',{confirmed:true,path:join(root,name),locationVersion})
    return {id:repo,role}
  }
  const save=async value=>api('save',{...await api('status'),...value,confirmed:true})
  f.ctx.llm={async *stream(input){
    const data=JSON.parse(input.messages[0].content[0].text.split('\n').at(-1))
    requests.push(data)
    const cases=data.candidates.map(c=>({id:c.id,title:c.label,steps:['核对接口和页面']}))
    yield {type:'text-delta',text:JSON.stringify({cases})}
    yield {type:'finish',reason:{kind:'stop'}}
  }}
  const generate=async(data={})=>{
    const id=await call('generate',data)
    await Promise.all([...checks.generations.jobs.values()].map(j=>j.done))
    const result=await call('generation',id)
    assert.ok(result.plan,JSON.stringify(result.error))
    return {approved:result.plan,config:{requirement:'',url}}
  }
  return {f,r,root,api,call,put,save,register,generate,requests,checks}
}
test('selected frontend/backend and case files contribute to real AI requests and changes require review',async t=>{
  const {f,r,api,call,put,register,save,generate,requests}=setup(t)
  put('前端/view.vue','<template>订单列表</template>')
  put('后端/server.js','app.get("/api/orders",fn)')
  put('后端/ignore.js','app.get("/api/ignore",fn)')
  put('用例/manual.feature','Scenario: 订单列表测试\nThen GET /api/orders 响应包含字段 count')
  put('用例/fake.js','app.post("/api/test-only",fn)')
  const repos=[await register('前端','frontend'),await register('后端','backend'),await register('用例','test')]
  const files=async({id,role})=>(await api('files',{repo:id,role})).files
  const selected=(await files(repos[2])).find(c=>c.name==='manual.feature')
  const excluded=(await files(repos[1])).find(c=>c.name==='ignore.js')
  assert.ok(selected&&excluded)
  const state=await save({repos,environments:[{id:'local',url}],include:[selected],exclude:[excluded]})
  assert.equal(state.repo,'work')
  assert.equal((await api('status')).environments[0].url,url)
  const {resourceSummary}=await call('sources')
  assert.equal(resourceSummary.code,2)
  assert.equal(resourceSummary.materials,1)
  const project=await generate(),plan=project.approved
  assert.deepEqual(plan.design.resources.map(x=>x.list),['/api/orders'])
  assert.equal(plan.ai.resourceRevision,state.version)
  assert.equal(plan.ai.repos.length,4)
  assert.ok(requests.some(x=>x.documents.some(d=>d.excerpt.includes('订单列表测试'))))
  assert.ok(requests.some(x=>x.code.some(s=>s.path.endsWith('/view.vue'))))
  assert.ok(requests.some(x=>x.code.some(s=>s.path.endsWith('/server.js'))))
  assert.ok(!JSON.stringify(requests).includes('/api/ignore'))
  assert.equal((await scanApproved(f.room,r,project)).plan.review,false)
  assert.ok(plan.design.resources[0].keys.includes('count'))
  put('用例/manual.feature','Scenario: 新的流程')
  assert.equal((await scanApproved(f.room,r,project)).plan.review,true)
  await assert.rejects(save({repos,include:[selected]}),/版本/)
  await save({repos,include:[]})
  assert.equal((await call('sources')).resourceSummary.materials,2)
  assert.equal((await scanApproved(f.room,r,project)).plan.review,true)
})
test('全栈 combines independently identified modules without trusting excluded paths or nested test code',async t=>{
  const {f,r,api,put,register,save,generate,requests}=setup(t)
  put('商城/前端/view.vue','<template>订单列表</template>')
  put('商城/前端/vite.config.ts','export default { server: { port: 5179 } }')
  put('商城/接口服务/main.js','app.get("/api/orders",fn); app.listen(4179)')
  put('商城/接口服务/skip.js','app.get("/api/ignored",fn)')
  put('商城/文档/订单设计.md','订单列表设计依据')
  put('商城/回归/server.js','app.get("/api/fake",fn); app.listen(4001)')
  const site=await register('商城','fullstack'),cases=await register('商城/回归','test')
  const {files}=await api('files',{repo:site.id,role:site.role})
  const include=files.filter(f=>f.name==='文档/订单设计.md')
  const exclude=files.filter(f=>f.name.endsWith('/skip.js'))
  assert.equal(include.length,1)
  assert.equal(exclude.length,1)
  const state=await save({repos:[site,cases],include,exclude})
  assert.equal((await api('catalog')).repos[0].role,'fullstack')
  const discovery=await discoverProject(f.room,r,state,{requirement:'订单列表'})
  assert.ok(discovery.options.some(x=>x.name==='文档/订单设计.md'&&x.group==='全栈仓 · 商城'&&x.pinned))
  assert.deepEqual(discovery.services.map(x=>[x.url,x.backend]),[['http://127.0.0.1:5179/',false],['http://127.0.0.1:4179/',true]])
  const project=await generate(),plan=project.approved
  assert.deepEqual(plan.design.resources.map(x=>x.list),['/api/orders'])
  assert.ok(plan.front.some(x=>x.startsWith('全栈-')&&x.endsWith('前端/view.vue')))
  assert.ok(plan.back.some(x=>x.startsWith('全栈-')&&x.endsWith('接口服务/main.js')))
  assert.ok(!plan.back.some(x=>x.endsWith('前端/view.vue')))
  assert.ok(!plan.front.some(x=>x.endsWith('接口服务/main.js')))
  assert.ok(!JSON.stringify(requests).includes('/api/ignored'))
  assert.equal((await scanApproved(f.room,r,project)).plan.review,false)
  await assert.rejects(save({repos:[{...site,role:'unknown'}]}),/仓库类型无效/)
  await save({repos:[{...site,role:'backend'},cases]})
  assert.equal((await scanApproved(f.room,r,project)).plan.review,true)
})
test('a full-stack primary is scanned once and keeps its original repository identity',async t=>{
  const {f,r,api,save,generate}=setup(t)
  mkdirSync(join(f.path,'前端'))
  mkdirSync(join(f.path,'后端'))
  writeFileSync(join(f.path,'前端','entry.ts'),'const orders = 1')
  writeFileSync(join(f.path,'后端','server.js'),'app.get("/api/orders",fn)')
  writeFileSync(join(f.path,'后端','private.js'),'app.get("/api/private",fn)')
  const {files}=await api('files',{repo:'work',role:'fullstack'})
  const exclude=files.filter(x=>x.name==='后端/private.js')
  const state=await save({repos:[{id:'work',role:'fullstack'}],exclude})
  assert.equal(state.repo,'work')
  assert.equal(state.exclude.length,1)
  const discovery=await discoverProject(f.room,r,state)
  assert.equal(discovery.summary.sources,2)
  const plan=(await generate()).approved
  assert.deepEqual(plan.front,['前端/entry.ts'])
  assert.deepEqual(plan.back,['后端/server.js'])
  assert.equal(plan.ai.repos.length,1)
  assert.deepEqual(plan.design.resources.map(x=>x.list),['/api/orders'])
})
test('only selected workspace/public knowledge and the selected delivery version are provided',async t=>{
  const {f,r,api,save,generate,requests}=setup(t)
  writeFileSync(join(f.path,'server.js'),'app.get("/api/orders",fn)')
  for(const [id,home,shared] of [['private',homeKey(r),0],['global','elsewhere',1],['secret','elsewhere',0]]){
    f.db.sql('INSERT INTO group_memory VALUES(?,?,?,?,?,?,?,1,?)',id,r.team,'main','team',null,id,'接口说明 '+id,Date.now())
    f.db.sql("INSERT INTO group_memory_home VALUES(?,?,?,'notes')",id,home,shared)
  }
  f.room.group.feed=async()=>[1,2].map(n=>({kind:'reply',key:'a:'+n,version:n,run:'run'+n,
    fileVersions:{0:n},media:[{name:'设计文档.md',index:0,bytes:12}]}))
  f.room.group.media.download=async req=>({name:'设计文档.md',data:Buffer.from('接口设计第 '+req.ordinal+' 版').toString('base64')})
  const {knowledge,deliveries}=await api('catalog')
  assert.deepEqual(knowledge.map(k=>k.id).sort(),['global','private'])
  assert.equal(deliveries[0].category,'设计文档')
  await assert.rejects(save({include:[{kind:'knowledge',id:'secret',version:1}]}),/选择重复|版本/)
  await save({include:[...knowledge,deliveries[1]],exclude:[deliveries[0]]})
  assert.equal(resourcesFor(f.room,{...r,session:'other'}).include.length,2)
  assert.equal(resourcesFor(f.room,{...r,workspaceId:'different'}).include.length,0)
  const project=await generate()
  assert.match(JSON.stringify(requests),/接口设计第 1 版/)
  assert.doesNotMatch(JSON.stringify(requests),/接口设计第 2 版|接口说明 secret/)
  assert.match(JSON.stringify(requests),/接口说明 global/)
  assert.equal((await scanApproved(f.room,r,project)).plan.review,false)
  f.db.sql("UPDATE group_memory_home SET public=0 WHERE id='global'")
  assert.equal((await scanApproved(f.room,r,project)).plan.review,true)
})
test('invalid grants and stale configuration cannot change the stored resource binding',async t=>{
  const {api,put,save,register}=setup(t)
  const before=await api('status')
  await assert.rejects(api('register',{confirmed:true,path:'../',locationVersion:before.locationVersion}),/绝对路径/)
  await assert.rejects(api('catalog',{bindingId:'other'}),/变化/)
  put('src/a.js','1')
  const repo=await register('src','backend')
  await assert.rejects(save({repos:[repo,repo]}),/重复/)
  await assert.rejects(save({repos:[{id:'other',role:'test'}]}),/不可用/)
  await assert.rejects(save({environments:[{id:'test',url:'https://test@domain.invalid'}]}),/地址/)
  const current=await api('status')
  await save({repos:[repo]})
  await assert.rejects(api('save',{...current,confirmed:true}),/已变化/)
  assert.equal((await api('status')).repos[0].id,repo.id)
})

test('a nested case directory cannot add executable routes or bypass a parent exclusion',async t=>{
  const {f,r,api,put,register,save,generate,requests}=setup(t)
  put('parent/service.js','app.get("/api/trusted",fn)')
  put('parent/legacy/mock.js','app.post("/api/untrusted",fn)')
  put('parent/legacy/special.feature','Scenario: 此用例已排除')
  put('parent/legacy/new.feature','Scenario: 自动识别的旧用例')
  put('parent/legacy/empty.js','')
  const src=await register('parent','backend'),cases=await register('parent/legacy','test')
  const {files}=await api('files',{repo:src.id,role:src.role})
  const exclude=files.filter(f=>f.name==='legacy/special.feature')
  assert.equal(exclude.length,1)
  await save({repos:[src,cases],exclude})
  const project=await generate()
  assert.deepEqual(project.approved.design.resources.map(x=>x.list),['/api/trusted'])
  assert.doesNotMatch(JSON.stringify(requests),/此用例已排除/)
  assert.match(JSON.stringify(requests),/自动识别的旧用例/)
  assert.match(project.approved.design.notes.join(' '),/未发送/)
  assert.equal((await scanApproved(f.room,r,project)).plan.review,false)
  put('parent/service.js','app.get("/api/other",fn)')
  assert.equal((await scanApproved(f.room,r,project)).plan.review,true)
})
test('a large library retains late assertions without flooding the selected testing agent',async t=>{
  const {f,r,put,register,save,generate,requests}=setup(t)
  const agent=f.db.profiles().find(p=>p.id===f.a)
  f.db.save({...agent,acceptance:true,policy:'read'},f.models)
  put('api/server.js','app.get("/api/reports",fn)')
  for(let i=0;i<80;i++)put('cases/sample'+i+'.feature','Scenario: ordinary'+i)
  put('cases/z.feature','Scenario: 支持大文件\n'+'abc\n'.repeat(32000)+'Then GET /api/reports 响应包含字段 total\n')
  await save({repos:[await register('api','backend'),await register('cases','test')]})
  const project=await generate({tester:f.a})
  const {ai,design}=project.approved
  assert.equal(ai.meta.length,81)
  assert.equal(ai.tester,f.a)
  assert.equal(ai.testerRevision,f.db.profiles().find(p=>p.id===f.a).revision)
  assert.equal(ai.repos.length,3)
  assert.ok(requests.every(x=>x.documents.length<=75))
  assert.ok(design.resources[0].keys.includes('total'))
  assert.equal((await scanApproved(f.room,r,project)).plan.review,false)
})
test('legacy scan honours workspace scope and cannot inherit an older approval',async t=>{
  const {f,r,call,put,save,register,checks}=setup(t)
  writeFileSync(join(f.path,'server.js'),'app.get("/api/first",fn)')
  const config={...(await call('status')).config,url,auto:false}
  const before=await call('scan')
  const old=await call('save',{hash:before.plan.hash,config,version:'',confirmed:true})
  put('another/service.js','app.get("/api/second",fn)')
  put('cases/archive.js','app.post("/api/unsafe",fn)')
  put('cases/check.feature','Then GET /api/second 响应包含字段 total')
  const state=await save({repos:[await register('another','backend'),await register('cases','test')]})
  await assert.rejects(call('run',{version:old.version}),/资源设置/)
  await assert.rejects(call('save',{hash:before.plan.hash,config,version:old.version,confirmed:true}),/变化/)
  const {plan}=await call('scan')
  assert.deepEqual(plan.design.resources.map(x=>x.list).sort(),['/api/first','/api/second'])
  assert.ok(plan.design.resources.find(x=>x.list==='/api/second').keys.includes('total'))
  await call('save',{hash:plan.hash,config,version:old.version,confirmed:true})
  const project=checks.project(JSON.stringify([r.workspaceId,r.workspace,r.team]))
  assert.equal(project.resourceRevision,state.version)
  assert.ok(!(await scanApproved(f.room,r,project)).plan.review)
  put('cases/check.feature','Then GET /api/second 响应包含字段 count')
  assert.equal((await scanApproved(f.room,r,project)).plan.review,true)
})
