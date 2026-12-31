import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import test from 'node:test'
import {setImmediate as nextTurn} from 'node:timers/promises'
import {runInNewContext} from 'node:vm'
import {attachWorkflowEngine,startNativeBatch} from '../plugin/native-workflow-engine.js'
import {installNativeProvider,providerName} from '../plugin/native-workflow-provider.js'

test('a fixed parallel script maps only exact ok receipts to success, in ticket order',async()=>{
  const receipts=['ok',null,'OK','ok ',false,{},'ok']
  const tickets=receipts.map((_,i)=>"ticket "+i+"'); throw Error('not script') //")
  const parent={session:{}},signal=new AbortController().signal
  const run={id:'native'}
  let request
  assert.equal(startNativeBatch({start(input){request=input;return run}},parent,providerName,tickets,signal),run)
  assert.equal(request.parent,parent)
  assert.equal(request.signal,signal)
  assert.equal(request.subagentProvider,providerName)
  assert.equal(request.maxTotalAgents,tickets.length)
  assert.deepEqual(request.args,{tickets,width:tickets.length})
  assert.ok(!request.script.includes('not script'))
  const events=[],calls=[]
  const flags=await runInNewContext('(async()=>{\n'+request.script+'\n})()',{
    args:request.args,
    phase:title=>events.push(title),
    parallel:tasks=>Promise.all(tasks.map(task=>task())),
    async agent(ticket,options){
      calls.push(ticket)
      events.push({...options})
      if(ticket===tickets[0])await nextTurn()
      return receipts[tickets.indexOf(ticket)]
    },
  })
  assert.deepEqual(calls,tickets)
  assert.deepEqual(events,[request.meta.phases[0].title,...tickets.map((_,i)=>({label:'成员 '+(i+1)}))])
  assert.deepEqual([...flags],[true,false,false,false,false,false,true])
})

test('bad tickets and other provider routes never reach the engine',()=>{
  const engine={start(){assert.fail('unexpected start')}}
  for(const tickets of [undefined,[],[' '],['one','one'],[{}],new Array(1)]){
    assert.throws(()=>startNativeBatch(engine,{},providerName,tickets),/票据/)
  }
  for(const name of [undefined,'spawn','fork','other']){
    assert.throws(()=>startNativeBatch(engine,{},name,['one']),/执行通道/)
  }
})

test('incompatible hosts never borrow an existing global workflow service',async()=>{
  for(const ctx of [undefined,{}, {workflowEngine:{start(){}}}, {
    get:()=>({installAnchor:'invalid-anchor'}),effect(){},isolate(){assert.fail('unexpected isolation')},
  }]){
    const handle=attachWorkflowEngine(ctx)
    assert.equal(handle.get(),undefined)
    await handle.close()
  }
})

const requireHost=createRequire(process.env.DSH_BIN?resolve(process.env.DSH_BIN):import.meta.url)
let anchor
try{anchor=requireHost.resolve('@deepseek-ai/dsh/package.json')}catch(error){
  if(process.env.DSH_BIN)throw error
}

test('Cordis keeps the engine local through deferred injection, hot replacement and teardown',
  {skip:!anchor&&'Requires a local DSH installation'},async t=>{
  const {Context}=requireHost('@deepseek-ai/cordis')
  const Engine=requireHost('@deepseek-ai/dsh-workflow-ptc').default
  const ctx=new Context()
  t.after(()=>ctx.fiber.dispose())
  const globalEngine={},webEngine={},web=ctx.isolate('workflowEngine')
  ctx.provide('workflowEngine',globalEngine)
  web.provide('workflowEngine',webEngine)
  ctx.provide('profileContext',{installAnchor:anchor})
  ctx.provide('subagents',{getProvider(){},startActivation(){}})
  ctx.provide('sandboxPolicy',{resolve(){}})
  ctx.provide('workingDirectory',{ensure(){}})
  let host,handle
  const owner=await ctx.plugin(child=>{host=child;handle=attachWorkflowEngine(child)})
  assert.equal(handle.get(),undefined)
  const incompatible=ctx.provide('ptcRuntime',{language:'other'})
  await nextTurn()
  assert.equal(handle.get(),undefined)
  await incompatible()
  const runtime={language:'typescript',resolve(){},run(){}}
  const remove=ctx.provide('ptcRuntime',runtime)
  await nextTurn()
  assert.equal(attachWorkflowEngine(host),handle)
  assert.ok(handle.get() instanceof Engine)
  assert.equal(ctx.registry.get(Engine).fibers.length,1)
  assert.equal(ctx.get('workflowEngine'),globalEngine)
  assert.equal(web.get('workflowEngine'),webEngine)
  assert.equal(ctx.get('ptcRuntime'),runtime)
  await remove()
  await nextTurn()
  assert.equal(handle.get(),undefined)
  ctx.provide('ptcRuntime',runtime)
  await nextTurn()
  assert.ok(handle.get() instanceof Engine)
  await Promise.all([handle.close(),handle.close()])
  assert.equal(handle.get(),undefined)
  assert.equal(ctx.registry.has(Engine),false)
  const reopened=attachWorkflowEngine(host)
  await nextTurn()
  assert.ok(reopened.get() instanceof Engine)
  await owner.dispose()
  assert.equal(reopened.get(),undefined)
  assert.equal(ctx.registry.has(Engine),false)
  assert.equal(ctx.get('workflowEngine'),globalEngine)
  assert.equal(web.get('workflowEngine'),webEngine)
  assert.equal(ctx.get('ptcRuntime'),runtime)
})

// Explicit DSH_BIN opts into the real read-only PTC worker. No model, user
// profile or existing DSH server participates in this isolated composition.
test('native PTC and DSH subagents deliver ticket flags, progress and cancellation',
  {skip:!process.env.DSH_BIN&&'Set DSH_BIN to the local DSH entry point',timeout:30000},async t=>{
  const {Context}=requireHost('@deepseek-ai/cordis')
  const ctx=new Context(),parent={id:'parent',session:{id:'parent',header:{origin:'root'}}}
  t.after(()=>ctx.fiber.dispose())
  ctx.provide('profileContext',{installAnchor:anchor})
  ctx.provide('workingDirectory',{ensure:async agent=>{assert.equal(agent,parent);return process.cwd()}})
  ctx.provide('sandboxPolicy',{defaultMode:'read-only',resolve({session}){
    assert.equal(session,parent.session)
    return {mode:'read-only',workspaceRoot:process.cwd(),sessionId:session.id}
  }})
  ctx.provide('sessionProjections',{register:async()=>({stateOf:()=>({})})})
  ctx.provide('agents',new Map([[parent.id,parent]]))
  for(const name of ['fs-local','subprocess-local','sandbox-local','ptc-runtime-node','subagent']){
    await ctx.plugin(requireHost('@deepseek-ai/dsh-'+name).default,{})
  }
  const provider=installNativeProvider(ctx),handle=attachWorkflowEngine(ctx)
  const labels=[]
  ctx.on('workflow/agent-start',(_info,item)=>labels.push([item.seq,item.label,item.phase]))
  await nextTurn()
  const execute=async(jobs,signal)=>{
    const tickets=jobs.map(job=>provider.issue(parent,job))
    const run=startNativeBatch(handle.get(),parent,providerName,tickets.map(item=>item.prompt),signal)
    try{return await run.result}finally{await run.dispose()}
  }
  const result=await execute([async()=>true,async()=>false,async()=>true],AbortSignal.timeout(10000))
  assert.deepEqual(result,{value:[true,false,true],stopReason:'completed',agentsStarted:3})
  assert.deepEqual(labels.sort(([a],[b])=>a-b),[1,2,3].map(i=>[i,'成员 '+i,'执行团队分工']))
  const controller=new AbortController()
  let cancelled=false
  const stopped=await execute([signal=>new Promise(resolve=>{
    signal.addEventListener('abort',()=>{cancelled=true;resolve(true)},{once:true})
    controller.abort()
  })],AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]))
  assert.equal(stopped.stopReason,'cancelled')
  assert.equal(stopped.value,null)
  assert.equal(cancelled,true)
  await provider.close()
  await handle.close()
})
