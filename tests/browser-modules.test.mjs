import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync,renameSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {fixture} from './dispatch-fixture.mjs'
import {BrowserChecks,executeSuite} from '../plugin/browser-check.js'
import {scanApproved} from '../plugin/browser-generation.js'
import {moduleSettings} from '../plugin/browser-modules.js'
import {indexProject} from '../plugin/project-index.js'

function setup(t){
  const f=fixture(t),r=f.room.group.current('main')
  const calls=[],checks=new BrowserChecks(f.room)
  const call=(op,p={})=>checks.handle({session:r.session,bindingId:r.bindingId,team:r.team,repo:'work',op,...p})
  const put=(name,text)=>{
    const path=join(f.path,name)
    mkdirSync(dirname(path),{recursive:true});writeFileSync(path,text)
  }
  const generate=async(p={})=>{
    const job=await call('generate',p)
    await Promise.all([...checks.generations.jobs.values()].map(j=>j.done))
    return call('generation',job)
  }
  f.ctx.llm={async *stream(input){
    const data=JSON.parse(input.messages[0].content[0].text.split('\n').at(-1))
    calls.push(data)
    const cases=data.candidates.map(c=>({id:c.id,title:c.label,steps:['检查页面或接口']}))
    const manual=cases.length?[]:[{title:'核对业务功能',steps:['查看需求'],expected:'内容符合需求'}]
    yield {type:'text-delta',text:JSON.stringify({cases,manual})}
    yield {type:'finish',reason:{kind:'stop'}}
  }}
  t.after(()=>checks.close())
  return {f,r,call,put,generate,calls}
}
const url='http://localhost:4179/'

test('a parent with docs, frontend and backend supports independent persistent module scopes and invalidates approval',async t=>{
  const {f,r,call,put,generate,calls}=setup(t)
  put('文档/设计说明.md','需求分析 订单列表')
  put('前端/src/Orders.vue','<template>前端标记</template>')
  put('后端/src/server.js','app.get("/api/orders",fn)')
  const {project,count,choices}=await call('sources')
  assert.equal(count,2)
  assert.equal(choices.find(c=>c.name==='文档/设计说明.md').suggested,true)
  assert.ok(project.modules.some(m=>m.path==='后端'&&m.type==='backend'))
  const revision=project.revision
  await assert.rejects(call('saveModules',{paths:['../'],confirmed:true,revision}),/所选模块/)
  const saved=await call('saveModules',{paths:['后端'],confirmed:true,revision})
  await assert.rejects(call('saveModules',{paths:[],confirmed:true,revision}),/已变化/)
  assert.deepEqual((await call('sources')).project.paths,['后端'])
  assert.equal(moduleSettings(f.room,{...r,workspaceId:'second'},await indexProject(f.path)).paths,null)
  const {plan,error}=await generate({revision:saved.revision})
  assert.ok(plan,error)
  assert.equal(plan.ai.mode,'source')
  assert.deepEqual(plan.ai.paths,['后端'])
  assert.deepEqual(calls[0].code.map(c=>c.path),['后端/src/server.js'])
  assert.equal(calls[0].documents.length,0)
  assert.deepEqual(plan.design.resources.map(r=>r.list),['/api/orders'])
  const approved={approved:plan,config:{requirement:'',url}}
  assert.equal((await scanApproved(f.room,r,approved)).plan.review,false)
  await call('saveModules',{paths:null,confirmed:true,revision:saved.revision})
  assert.equal((await scanApproved(f.room,r,approved)).plan.review,true)
  assert.equal((await call('projectIndex')).paths,null)
})

test('explicit directory classification, local search and impact use real paths inside the same project',async t=>{
  const {call,put}=setup(t)
  put('modulesA/src/orders.js','export function orders(){return 1}')
  put('modulesA/src/index.js','import {orders} from "./orders.js"')
  const {revision}=await call('projectIndex')
  for(const path of ['../outside','missing','modulesA/src/orders.js'])
    await assert.rejects(call('classifyModule',{path,type:'frontend',revision,confirmed:true}))
  const changed=await call('classifyModule',{path:'modulesA',type:'backend',revision,confirmed:true})
  assert.equal(changed.modules.find(m=>m.path==='modulesA').type,'backend')
  assert.equal((await call('projectIndex')).overrides[0].path,'modulesA')
  const {matches}=await call('locate',{query:'orders'})
  const file='modulesA/src/orders.js'
  assert.ok(matches.some(x=>x.name===file))
  await assert.rejects(call('impact',{file,query:'orders'}))
  await assert.rejects(call('impact',{file:'../orders.js',query:'orders',confirmed:true}))
  const graph=await call('impact',{file,query:'orders',confirmed:true})
  assert.ok(graph.affected.some(x=>x.name==='modulesA/src/index.js'))
  const reset=await call('classifyModule',{path:'modulesA',type:'auto',revision:changed.revision,confirmed:true})
  assert.deepEqual(reset.overrides,[])
})

test('missing modules cannot silently expand generation to unrelated code and document changes stop reuse',async t=>{
  const {call,put,generate,f,r}=setup(t)
  put('前端/index.html','<div>订单</div>')
  put('后端/main.js','app.get("/api/private",fn)')
  put('文档/需求.md','验收标准 页面设计')
  const {project,choices}=await call('sources')
  await call('saveModules',{paths:['前端'],confirmed:true,revision:project.revision})
  const design=[choices.find(f=>f.name==='文档/需求.md')]
  const {plan,error}=await generate({design})
  assert.ok(plan,error)
  const p={approved:plan,config:{url,requirement:''}}
  assert.equal((await scanApproved(f.room,r,p)).plan.review,false)
  put('文档/需求.md','验收标准已变化')
  assert.equal((await scanApproved(f.room,r,p)).plan.review,true)
  renameSync(join(f.path,'前端'),join(f.path,'前端二'))
  assert.match((await generate({design})).error,/所选模块已变更/)
})

test('only documents or requirements yield manual cases; homepage checks bind exactly to the reviewed URL',async t=>{
  const {call,generate,f,r,put,calls}=setup(t)
  put('文档/需求.md','GET /api/fake 需求设计')
  const {choices,project}=await call('sources')
  await call('saveModules',{paths:[],confirmed:true,revision:project.revision})
  const design=[choices.find(f=>f.name==='文档/需求.md')]
  assert.match((await generate()).error,/至少选择/)
  assert.equal(calls.length,0)
  for(const input of [{design},{requirement:'搜索列表'}]){
    const result=await generate(input)
    assert.ok(result.plan,result.error)
    assert.equal(result.plan.ai.mode,'manual')
    assert.equal(result.plan.design.cases.length,0)
    assert.equal(result.plan.design.resources.length,0)
    assert.ok(result.plan.design.manual.length)
  }
  const {plan,id,error}=await generate({url})
  assert.ok(plan,error)
  assert.equal(plan.ai.mode,'homepage')
  assert.deepEqual(plan.design.cases.map(c=>c.key),['home'])
  assert.equal(plan.design.resources.length,0)
  assert.equal((await scanApproved(f.room,r,{approved:plan,config:{url:url+'changed',requirement:''}})).plan.review,true)
  const config={...(await call('status')).config,url,auto:false}
  const saved=await call('save',{config,hash:plan.hash,version:'',id,confirmed:true})
  assert.ok(saved.hasPlan)
})

test('more than 8 MiB of selected repository notes do not suppress code or late assertions',async t=>{
  const {put,generate,call,calls}=setup(t)
  put('后端/app.js','app.get("/api/orders",fn)')
  for(let i=0;i<5;i++)put('文档/设计'+i+'.md','# 设计\n'+'订单规则\n'.repeat(138000)+'\nGET /api/orders 响应包含字段 total')
  const {choices}=await call('sources')
  const {plan,error}=await generate({design:choices.filter(c=>c.suggested)})
  assert.ok(plan,error)
  assert.ok(plan.design.resources[0].keys.includes('total'))
  assert.equal(calls[0].documents.length,5)
  assert.equal(calls[0].code[0].path,'后端/app.js')
})

test('execution pages large suites without losing a resource or proceeding past a missing cleanup receipt',async()=>{
  const suite=Array.from({length:130},(_,i)=>({root:'/api/r'+i,list:'/api/r'+i}))
  const batches=[],items=[],config={suite,url,tag:'AT-123456789012'}
  let stop=false
  const run=()=>executeSuite(async(part,record)=>{
    assert.ok(part.suite.length<=96)
    for(const r of part.suite)record({root:r.root,ok:true})
    return {failure:'',uncertain:stop&&batches.length===2,remaining:[]}
  },config,new AbortController().signal,tag=>batches.push(tag),row=>items.push(row))
  await run()
  assert.deepEqual(items.map(x=>x.root),suite.map(x=>x.root))
  assert.ok(items.every(x=>batches.includes(x.batchTag)))
  assert.equal(new Set(batches).size,batches.length)
  batches.length=0;stop=true
  assert.ok((await run()).uncertain)
  assert.equal(batches.length,2)
  batches.length=0;suite.at(-1).list='/admin'
  await assert.rejects(run())
  assert.equal(batches.length,0)
})
