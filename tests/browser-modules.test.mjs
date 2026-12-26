import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync,renameSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {fixture} from './dispatch-fixture.mjs'
import {projectLookup} from '../plugin/report-archive.js'
import {moduleSettings} from '../plugin/browser-modules.js'
import {indexProject} from '../plugin/project-index.js'

function setup(t){
  const f=fixture(t),r=f.room.group.current('main')
  const call=(op,p={})=>projectLookup(f.room,{session:r.session,bindingId:r.bindingId,team:r.team,repo:'work',op,...p})
  const put=(name,text)=>{
    const path=join(f.path,name)
    mkdirSync(dirname(path),{recursive:true});writeFileSync(path,text)
  }
  return {f,r,call,put}
}
test('a parent with docs, frontend and backend supports persistent module scopes',async t=>{
  const {f,r,call,put}=setup(t)
  put('文档/设计说明.md','需求分析 订单列表')
  put('前端/src/Orders.vue','<template>前端标记</template>')
  put('后端/src/server.js','app.get("/api/orders",fn)')
  const project=await call('projectIndex')
  assert.ok(project.modules.some(m=>m.path==='后端'&&m.type==='backend'))
  const revision=project.revision
  await assert.rejects(call('saveModules',{paths:['../'],confirmed:true,revision}),/所选模块/)
  const saved=await call('saveModules',{paths:['后端'],confirmed:true,revision})
  await assert.rejects(call('saveModules',{paths:[],confirmed:true,revision}),/已变化/)
  assert.deepEqual((await call('projectIndex')).paths,['后端'])
  assert.equal(moduleSettings(f.room,{...r,workspaceId:'second'},await indexProject(f.path)).paths,null)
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
