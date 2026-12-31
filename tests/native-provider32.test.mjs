import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import {installNativeProvider,providerName} from '../plugin/native-workflow-provider.js'

const agent=id=>({id,session:{id}})
const completed={stopReason:'completed',output:[{type:'text',text:'ok'}]}
const aborted={stopReason:'aborted',output:[]}
const failed={stopReason:'error',output:[]}

function fixture(t){
  const parent=agent('root')
  let provider,removed=0
  const api=installNativeProvider({subagents:{
    registerProvider(value){
      assert.equal(provider,undefined)
      provider=value
      return ()=>{removed++}
    }
  }})
  t.after(async()=>{
    await api.close()
    assert.equal(removed,1)
  })
  // RC2 strips delivery, name, provider and childId before calling start.
  const start=(ticket,overrides={})=>provider.start({
    parent,cwd:process.cwd(),label:'batch child',signal:new AbortController().signal,
    prompt:[{type:'text',text:ticket.prompt}],...overrides
  })
  return {...api,parent,provider,start}
}

test('one approved callback, one redemption even under concurrent starts',async t=>{
  const {issue,start,parent,provider}=fixture(t)
  assert.equal(provider.name,providerName)
  assert.equal(provider.continuable,undefined)
  assert.equal(provider.inheritsParentContext,false)
  assert.deepEqual(provider.capabilities,{agentOptions:false,agentPreset:false,outputSchema:false,depthLimit:false})
  const calls=[]
  const ticket=issue(parent,async(...args)=>{calls.push(args);return true})
  const attempts=await Promise.allSettled([start(ticket),start(ticket)])
  assert.deepEqual(attempts.map(x=>x.status),['fulfilled','rejected'])
  const run=attempts[0].value
  assert.ok(run.id&&run.id!==parent.id&&!ticket.prompt.includes(run.id))
  assert.deepEqual(await run.result,completed)
  await Promise.all([run.dispose(),run.dispose()])
  assert.equal(calls.length,1)
  assert.equal(calls[0].length,1)
  assert.ok(calls[0][0] instanceof AbortSignal)
  assert.equal(calls[0][0].aborted,false)
  await assert.rejects(start(ticket))
})

test('only an exact text block with no route, preset or schema override is accepted',async t=>{
  const {issue,start,parent}=fixture(t)
  let calls=0
  const ticket=issue(parent,async()=>{calls++;return true})
  const block={type:'text',text:ticket.prompt}
  for(const prompt of ['arbitrary task',[],[block,block],[{...block,type:'image'}],
    [{...block,text:ticket.prompt+' extra'}],[{...block,model:'other'}]]){
    await assert.rejects(start(ticket,{prompt}))
  }
  for(const override of [{agentOptions:{model:'other'}},{agentOptions:{}},{agentPreset:'other'},
    {provider:'other'},{model:'other'},{outputSchema:{}},{maxDepth:2},{delivery:'parent'}]){
    await assert.rejects(start(ticket,override))
  }
  assert.equal(calls,0)
  assert.deepEqual(await (await start(ticket)).result,completed)
  assert.equal(calls,1)
})

test('tickets belong to the issuing registry, parent object, session object and original id',async t=>{
  const {issue,start,parent}=fixture(t)
  const other=fixture(t)
  let calls=0
  const execute=async()=>{calls++;return true}
  for(const invalid of [undefined,{id:'root'},{id:'root',session:{id:'wrong'}},agent('')]){
    assert.throws(()=>issue(invalid,execute))
  }
  assert.throws(()=>issue(parent,'arbitrary task'))
  const ticket=issue(parent,execute)
  await assert.rejects(other.start(ticket,{parent}))
  await assert.rejects(start(ticket,{parent:agent('other')}))
  await assert.rejects(start(ticket,{parent:{...parent}}))
  const session=parent.session
  parent.session={...session}
  await assert.rejects(start(ticket))
  parent.session=session
  parent.id=session.id='changed'
  await assert.rejects(start(ticket))
  parent.id=session.id='root'
  const run=await start(ticket)
  parent.session=agent('other').session
  assert.deepEqual(await run.result,failed)
  assert.equal(calls,0)
  parent.session=session
  const changed=await start(issue(parent,async()=>{
    parent.session={...session}
    return true
  }))
  assert.deepEqual(await changed.result,failed)
})

test('revocation and startup cancellation both prevent reuse',async t=>{
  const {issue,start,parent}=fixture(t)
  let calls=0
  const execute=async()=>{calls++;return true}
  const first=issue(parent,execute),second=issue(parent,execute)
  assert.notEqual(first.prompt,second.prompt)
  first.revoke()
  first.revoke()
  await assert.rejects(start(first))
  await assert.rejects(start(second,{signal:AbortSignal.abort()}),{name:'AbortError'})
  await assert.rejects(start(second))
  const rolledBack=await start(issue(parent,execute))
  await rolledBack.dispose()
  assert.deepEqual(await rolledBack.result,aborted)
  assert.equal(calls,0)
})

test('failure, exceptions and truthy non-booleans cannot produce an ok receipt',async t=>{
  const {issue,start,parent}=fixture(t)
  for(const execute of [async()=>false,async()=>undefined,async()=>1,async()=>'ok',async()=>({ok:true}),
    ()=>{throw Error('private member data')},async()=>{throw Error('private member data')}]){
    const run=await start(issue(parent,execute))
    assert.deepEqual(await run.result,failed)
    await run.dispose()
  }
  const stopped=await start(issue(parent,async()=>{throw new DOMException('stop','AbortError')}))
  assert.deepEqual(await stopped.result,aborted)
})

test('cancellation wins over a late success, cleanup drains without cancelling siblings',async t=>{
  const {issue,start,parent}=fixture(t)
  const entered=Promise.withResolvers(),ready=Promise.withResolvers(),finish=Promise.withResolvers()
  const controller=new AbortController()
  const first=await start(issue(parent,async signal=>{
    entered.resolve(signal)
    await finish.promise
    return true
  }),{signal:controller.signal})
  const second=await start(issue(parent,async signal=>{
    ready.resolve(signal)
    await finish.promise
    return true
  }))
  assert.notEqual(first.id,second.id)
  const signals=await Promise.all([entered.promise,ready.promise])
  controller.abort()
  assert.deepEqual(signals.map(s=>s.aborted),[true,false])
  let disposed=false
  const disposal=first.dispose().then(()=>{disposed=true})
  await Promise.resolve()
  assert.equal(disposed,false)
  finish.resolve()
  await disposal
  assert.deepEqual(await first.result,aborted)
  assert.deepEqual(await second.result,completed)
})

test('unload synchronously closes admission and awaits active work exactly once',async t=>{
  const {issue,start,parent,close}=fixture(t)
  const entered=Promise.withResolvers(),finish=Promise.withResolvers()
  const pending=issue(parent,async()=>true)
  const run=await start(issue(parent,async signal=>{
    entered.resolve(signal)
    await finish.promise
    throw Error('cleanup ended')
  }))
  const signal=await entered.promise
  const closing=Promise.all([close(),close()])
  assert.equal(signal.aborted,true)
  assert.throws(()=>issue(parent,async()=>true))
  await assert.rejects(start(pending))
  finish.resolve()
  await closing
  assert.deepEqual(await run.result,aborted)
})

test('DSH caller delivery publishes external lifecycle events and releases capacity',async t=>{
  const req=createRequire(process.env.DSH_BIN||import.meta.url)
  try{req.resolve('@deepseek-ai/dsh-subagent')}catch(error){
    if(process.env.DSH_BIN||error.code!=='MODULE_NOT_FOUND')throw error
    return t.skip('Set DSH_BIN to the local DSH entry point')
  }
  const load=name=>import(pathToFileURL(req.resolve('@deepseek-ai/'+name)))
  const {Context}=await load('cordis')
  const {default:SubagentRuntime}=await load('dsh-subagent')
  const ctx=new Context(),parent=agent('root'),events=[]
  parent.session.header={origin:'side'}
  ctx.provide('agents',{get(id){if(id===parent.id)return parent}})
  ctx.provide('sessionProjections',{async register(){return {stateOf:()=>({})}}})
  ctx.provide('workingDirectory',{async ensure(){return process.cwd()}})
  ctx.on('subagent/start',info=>events.push(['start',info.local]))
  ctx.on('subagent/end',info=>events.push(['end',info.stopReason]))
  const runtime=ctx.plugin(SubagentRuntime)
  await runtime.await()
  let api
  const plugin=ctx.plugin(function teamPlugin(scope){api=installNativeProvider(scope)})
  t.after(async()=>{
    await api?.close()
    await plugin.dispose()
    await runtime.dispose()
  })
  await plugin.await()
  const start=(ticket,extra={})=>ctx.subagents.startActivation({
    parent,provider:providerName,label:'fixed',delivery:'caller',
    prompt:[{type:'text',text:ticket.prompt}],signal:new AbortController().signal,...extra
  })
  const running=()=>ctx.subagents.capacityOf(parent).running
  const ticket=api.issue(parent,async()=>true)
  await assert.rejects(start(ticket,{agentOptions:{model:'other'}}),{code:'UNSUPPORTED_CAPABILITY'})
  const run=await start(ticket)
  assert.equal(running(),1)
  assert.deepEqual(await run.result,completed)
  assert.equal(running(),0)
  await run.dispose()
  await assert.rejects(start(ticket))
  const failure=await start(api.issue(parent,async()=>false))
  assert.deepEqual(await failure.result,failed)
  const entered=Promise.withResolvers()
  const stopped=await start(api.issue(parent,async signal=>{
    entered.resolve()
    await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))
    return true
  }))
  await entered.promise
  await stopped.dispose()
  assert.deepEqual(await stopped.result,aborted)
  assert.equal(running(),0)
  assert.deepEqual(events,[
    ['start',false],['end','completed'],['start',false],['end','error'],['start',false],['end','aborted']
  ])
  await api.close()
  assert.equal(ctx.subagents.getProvider(providerName),undefined)
})
