// DSH_BIN=/path/to/@deepseek-ai/dsh/lib/bin.js node --test tests/workflow-refresh35.mjs
// Native PTC and file tools, isolated SQLite and simulated model answers.
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import test from 'node:test'
import {setImmediate as tick,setTimeout as sleep} from 'node:timers/promises'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {nativePlanRunner} from '../plugin/native-workflow.js'
import {providerName} from '../plugin/native-workflow-provider.js'
import {host} from './compaction-host.mjs'
import {mergeHost} from './merge-host-fixture.mjs'

const load=createRequire(resolve(process.env.DSH_BIN))
const file='src/orders.txt'
const original='title=old\norders=0\nprice=0\nstock=0\n保留用户备注 🐟\n'
const first=original.replace('orders=0','orders=1')
const both=first.replace('stock=0','stock=2')
const title=s=>s.replace('title=old','title=new')
const change=(old_string,new_string)=>({old_string,new_string})

async function exercise(t,{cross=true,partial=false,nativePolicy=true},check){
  const f=await mergeHost(t,{base:original,file,nativePolicy})
  const session=cross?'other':'main'
  const route=f.room.group.current(session)
  if(cross)f.db.tx(()=>saveBinding(f.room,route,{path:f.repo,confirmed:true,scope:'session',
    locationVersion:locations(f.room,route).locationVersion}))
  const ctx=new (load('@deepseek-ai/cordis').Context)()
  const children=[],batches=[]
  ctx.provide('profileContext',{installAnchor:load.resolve('@deepseek-ai/dsh/package.json')})
  ctx.provide('workingDirectory',{ensure:async()=>f.repo})
  ctx.provide('sandboxPolicy',{defaultMode:'read-only',resolve:({session})=>({
    mode:'read-only',workspaceRoot:f.repo,sessionId:session.id
  })})
  ctx.provide('sessionProjections',{register:async()=>({stateOf:()=>({})})})
  ctx.provide('agents',f.ctx.agents)
  for(const name of ['fs-local','subprocess-local','sandbox-local','ptc-runtime-node','subagent'])
    await ctx.plugin(load('@deepseek-ai/dsh-'+name).default,{})
  ctx.on('workflow/end',({meta},result)=>batches.push([meta.name,result.stopReason]))
  ctx.on('subagent/start',({id,provider,parentSessionId})=>children.push({id,provider,parentSessionId}),{global:true})
  const runner=f.flow.runtime.nativeWorkflow=nativePlanRunner(ctx,f.db)
  await tick()
  try{
    const flow=f.room.group.workflow
    const act=p=>flow.act({session,team:f.team,bindingId:route.bindingId,confirmed:true,...p})
    const plan=await act({op:'draft',goal:'更新订单、库存并保留标题',tasks:[f.a,f.b].map((member,i)=>({
      id:'W'+i,member,task:'必须修改 '+file+' 的'+(i?'库存':'订单')+'字段',writeScopes:[file]
    }))})
    await act({...plan,op:'confirm',stepwise:false})
    const wait=async condition=>{
      for(const until=Date.now()+15000;Date.now()<until;){
        assert.equal(runner.stats().fallback,0)
        if(condition())return
        await sleep(10)
      }
      assert.fail(JSON.stringify(runner.stats()))
    }
    await wait(()=>f.calls.length===2)
    const [a,b]=[f.a,f.b].map(id=>{
      const agent=f.agent(f.calls.find(c=>c.member.id===id).task)
      agent.session.header.parentSession=session
      return agent
    })
    const lead=f.main
    await Promise.all([lead,a,b].map(actor=>f.ok(actor,'read')))
    await f.ok(a,'edit',change('orders=0','orders=1'))
    const read=await f.ok(lead,'read',partial?{limit:2}:{})
    assert.equal(read.meta.lines[1].text,'orders=1')
    await f.ok(b,'edit',change('stock=0','stock=2'))
    assert.equal(f.text(),both)
    await check({f,a,b,lead})
    for(const {task} of f.calls){
      const result=await f.deliver({thread:task.id,run:task.run},'已修改并核对指定字段。')
      assert.equal(result.status,'done')
    }
    await wait(()=>!runner.stats().active&&flow.read(plan.id).state==='done')
    assert.deepEqual(batches,[['agent-teams-batch','completed']])
    assert.equal(f.calls.length,2)
    assert.equal(children.length,2)
    assert.equal(new Set(children.map(c=>c.id)).size,2)
    assert.ok(children.every(c=>c.provider===providerName&&c.parentSessionId===session))
    assert.equal(f.db.get("SELECT count(*) n FROM events WHERE action='原生工作流回执'").n,2)
    for(const table of ['group_writer_queue','group_main_writes','group_writer_checks','group_merge_conflicts'])
      assert.equal(f.db.get('SELECT count(*) n FROM '+table).n,0,table)
    return f
  }finally{
    await runner.close()
    await ctx.fiber.dispose()
  }
}

for(const cross of [false,true])for(const method of ['edit','write'])
test('35 leader refresh between workflow commits '+[cross,method],t=>exercise(t,{cross},async({f,lead})=>{
  const result=await f.ok(lead,method,method==='edit'?change('title=old','title=new'):{content:title(first)})
  assert.match(JSON.stringify(result.content),/已自动合并/)
  assert.equal(f.text(),title(both))
}))

test('35 refreshed pages survive repeated compaction and forbid rollback',t=>
  exercise(t,{nativePolicy:false},async({f,lead,a})=>{
    const h=await host(t,{f})
    const compact=async()=>{
      if(h.requests.length)h.chunks()
      assert.ok(await h.compact())
      h.sync()
    }
    try{
      await f.ok(lead,'read',{offset:3})
      await compact()
      await f.ok(lead,'read',{limit:2})
      await compact()
      await f.ok(a,'read')
      await f.ok(a,'edit',change('price=0','price=3'))
      await compact()
    }finally{await h.ctx.fiber.dispose()}
    const expected=both.replace('price=0','price=3')
    for(const content of [original,title(both.replace('orders=1','orders=9')),title(both.replace('price=0','price=7'))]){
      assert.equal((await f.run(lead,'write',{content})).isError,true)
      assert.equal(f.text(),expected)
    }
    await f.ok(lead,'write',{content:title(original)})
    assert.equal(f.text(),title(expected))
  }))

test('35 incomplete refresh cannot reuse a previous complete proof',t=>
  exercise(t,{partial:true},async({f,lead})=>{
    for(const content of [title(original),title(first)]){
      assert.equal((await f.run(lead,'write',{content})).isError,true)
      assert.equal(f.text(),both)
    }
    await f.ok(lead,'read')
    await f.ok(lead,'write',{content:title(both)})
    assert.equal(f.text(),title(both))
  }))

test('35 rebase still requires permission for the combined write',t=>
  exercise(t,{},async({f,lead})=>{
    const submitted=[]
    f.gate=async(exec,next)=>{
      if(exec.name!=='write')return next()
      submitted.push(exec.arguments.content)
      return {kind:'ask',reason:'确认合并内容'}
    }
    f.approve=async()=>submitted.length===1?'allowed-once':'rejected'
    assert.equal((await f.run(lead,'write',{content:title(first)})).isError,true)
    assert.deepEqual(submitted,[title(first),title(both)])
    assert.equal(f.text(),both)
  }))

test('35 an external save after workflow delivery breaks the version chain',async t=>{
  const f=await exercise(t,{},async()=>{})
  const expected=both+'来自编辑器的改动\n'
  writeFileSync(f.pathname,expected)
  for(const [method,args] of [['edit',change('title=old','title=new')],['write',{content:title(first)}]]){
    assert.equal((await f.run(f.main,method,args)).isError,true)
    assert.equal(f.text(),expected)
  }
})
