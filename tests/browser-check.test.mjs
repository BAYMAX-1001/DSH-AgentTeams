import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,mkdir,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {validateTarget,mayWrite} from '../plugin/browser-journey.js'
import {scanProject} from '../plugin/browser-project.js'
import {designMarkdown,casesMarkdown,contracts} from '../plugin/browser-design.js'

test('source contracts include distinct action paths, linked menus and requirements from local scenarios',async()=>{
  const {plan}=await scanProject('examples/browser-portal')
  assert.equal(plan.design.resources.length,2)
  const issues=plan.design.resources.find(r=>r.root==='/api/issues')
  assert.deepEqual([issues.list,issues.create,issues.edit,issues.delete],['/api/issues/list','/api/issues/add','/api/issues/update/:id','/api/issues/remove/:id'])
  assert.deepEqual(issues.navigation,['工作台','事项管理'])
  assert.deepEqual(issues.keys,['items'])
  assert.deepEqual(issues.texts,['事项管理'])
  assert.match(designMarkdown(plan),/工作台 → 事项管理/)
  assert.match(casesMarkdown(plan),/响应|业务状态/)
  assert.match(casesMarkdown(plan),/项目首页/)
})

test('test artifacts affect cases but cannot grant writes or authorize extra routes',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'at-browser-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  await writeFile(join(dir,'app.js'),"app.get('/api/orders',index)")
  const a=await scanProject(dir,'创建')
  assert.equal(a.plan.design.tests.length,0)
  assert.ok(a.plan.design.uncovered.length)
  await writeFile(join(dir,'routes.test.js'),"test('分页查询',()=>app.post('/api/other',write))")
  await writeFile(join(dir,'design.md'),"# 修改详情\n app.delete('/api/orders/:id',erase)")
  const b=await scanProject(dir,'创建',a.files)
  assert.deepEqual(contracts(a.plan.design),contracts(b.plan.design))
  assert.ok(b.plan.steps.includes('page'))
  assert.ok(b.plan.steps.includes('detail'))
  assert.ok(!b.plan.design.resources[0].write)
  assert.notEqual(b.plan.hash,a.plan.hash)
})

test('only the configured local or HTTPS test page and a collection route are accepted',()=>{
  for(const u of ['http://127.0.0.1:9999/','http://[::1]/tasks','https://test.example.org/list'])
    assert.ok(validateTarget(u,'/api/v1/tasks'))
  for(const u of ['http://public.example.org/','https://user@host/','https://test/?token=test','file:///a','https://host/#a'])
    assert.throws(()=>validateTarget(u,'/api/tasks'))
  for(const api of ['//malformed','/api/admin/users','/api/../login','/tokens','/api/test?x','/'])
    assert.throws(()=>validateTarget('http://localhost/',api))
})

test('writes use an exact single-field payload or a confirmed id from this run',()=>{
  const api='/api/tasks',owned=new Set(['11']),title='AT-112233445566-test'
  const can=(method,id,path,body,action=method)=>mayWrite({intent:{method:action,id,title},method,path,body,api,owned})
  assert.ok(can('POST',undefined,api,{title}))
  assert.ok(can('PATCH','11',api+'/11',{name:title},'PUT'))
  assert.ok(can('DELETE','11',api+'/11'))
  assert.ok(!can('DELETE','12',api+'/12'))
  assert.ok(!can('DELETE','11',api+'/12'))
  assert.ok(!can('DELETE','11',api+'/11',{all:true}))
  assert.ok(!can('DELETE','11',api+'/11',null))
  assert.ok(!can('PUT','11',api+'/11',{title,enabled:true}))
  assert.ok(!can('POST',undefined,api,{title:'old'}))
  assert.ok(!can('POST',undefined,api+'/11',{title}))
  assert.ok(!can('POST',undefined,api,[title]))
  assert.ok(!can('POST',undefined,api,{title},'PUT'))
  assert.ok(!mayWrite({method:'POST',path:api,body:{title},api,owned}))
})

test('case generation combines requirements and changes to either side, ignoring hidden and vendor files',async t=>{
  const root=await mkdtemp(join(tmpdir(),'dsh-scan-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  await mkdir(join(root,'node_modules'))
  await writeFile(join(root,'node_modules','server.js'),'app.post("/api/ignored")')
  await writeFile(join(root,'.private.js'),'app.get("/api/hidden")')
  await writeFile(join(root,'index.vue'),'<button data-testid="edit">修改</button>')
  await writeFile(join(root,'service.js'),'app.get("/api/tasks")')
  const a=await scanProject(root,'查看详情')
  assert.equal(a.plan.count,2)
  assert.equal(a.plan.api,'/api/tasks')
  assert.deepEqual(a.plan.steps,['create','detail'])
  await writeFile(join(root,'service.js'),'app.get("/api/tasks")\napp.delete("/api/tasks")')
  const b=await scanProject(root,'查看详情',a.files)
  assert.deepEqual(b.plan.changed,['service.js'])
  assert.deepEqual(b.plan.steps,['create','detail','delete'])
  assert.notEqual(a.plan.hash,b.plan.hash)
  await writeFile(join(root,'index.vue'),'<button data-testid="edit">修改</button>\n<button data-testid="next">下一页</button>')
  const c=await scanProject(root,'查看详情',b.files)
  assert.deepEqual(c.plan.steps,['create','detail','page'])
  assert.deepEqual(c.plan.markers,['edit','next'])
})
