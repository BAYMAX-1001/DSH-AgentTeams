import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {setImmediate as tick} from 'node:timers/promises'
import {fixture} from './dispatch-fixture.mjs'
import {NativePlanRunner} from '../plugin/native-workflow.js'
import {installNativeProvider} from '../plugin/native-workflow-provider.js'
import {toolEvents} from '../plugin/task-evidence.js'

// Hold the VM between engine.start and its first agent() call. The real
// provider consumes the ticket and Flow still owns the SQLite checkpoint.
function setup(t,options){
  let runner,tickets
  async function shutdown(){
    await f.flow.close()
    await runner?.close()
    await tickets?.close()
  }
  t.after(shutdown)
  const f=fixture(t,options),batches=[]
  // dispatch-fixture reuses runtime but opens a new Store on every restart.
  function native(){
    if(runner?.db===f.db)return runner
    let provider
    tickets=installNativeProvider({subagents:{
      registerProvider(p){provider=p;return ()=>{}}
    }})
    const engine={start({parent,args,signal}){
      const result=Promise.withResolvers()
      const cancel=()=>result.resolve({stopReason:'cancelled'})
      signal.addEventListener('abort',cancel,{once:true})
      const claim=()=>provider.start({parent,signal,prompt:[{type:'text',text:args.tickets[0]}]})
      const batch={claim,signal,async start(){
        assert.equal(args.tickets.length,1)
        const child=await claim()
        child.result.then(r=>result.resolve({stopReason:'completed',value:[r.stopReason==='completed']}),result.reject)
        return child
      }}
      batches.push(batch)
      return {id:'wave-'+batches.length,result:result.promise,dispose(){signal.removeEventListener('abort',cancel)}}
    }}
    runner=new NativePlanRunner(f.ctx,f.db,{engine:{get:()=>engine,async close(){}},provider:()=>tickets})
    return runner
  }
  Object.defineProperty(f.room.runtime,'nativeWorkflow',{get:native})
  const workflow=()=>f.room.group.workflow
  const reopen=async options=>{
    await shutdown()
    await f.restart(options)
    await workflow().recover()
  }
  const act=body=>workflow().act({session:'main',team:f.team,
    bindingId:f.room.workspace.route('main').bindingId,confirmed:true,...body})
  const begin=async({next=false,...first}={})=>{
    const tasks=[{id:'A',member:f.a,task:'核对订单记录',...first}]
    if(next)tasks.push({id:'B',member:f.b,task:'复核记录',after:['A']})
    const draft=await act({op:'draft',goal:'核对订单',tasks})
    await act({...draft,op:'confirm',stepwise:false})
    return draft.id
  }
  const pending=({run})=>JSON.parse(f.db.get('SELECT payload FROM jobs WHERE run=?',run).payload).nativePending
  const runs=id=>workflow().runs(id)
  return {f,batches,native,workflow,begin,act,pending,runs,reopen}
}

test('a crash after the committed claim but before launch recovers the same member exactly once',async t=>{
  const {f,batches,begin,runs,pending,reopen,workflow}=setup(t)
  const launch=t.mock.method(f.flow,'launch',()=>{})
  const id=await begin({next:true})
  launch.mock.restore()
  const [a]=runs(id)
  assert.equal(a.status,'running')
  assert.equal(pending(a),id)
  assert.equal(f.flow.active.size,0)
  assert.equal(batches.length,0)
  await reopen()
  await Promise.all(Array.from({length:16},()=>Promise.all([f.flow.recover(),workflow().recover()])))
  assert.equal(batches.length,1)
  assert.equal(pending(a),id)
  assert.equal(f.calls.length,0)
  await batches[0].start()
  await f.pending(1)
  assert.equal(pending(a),undefined)
  assert.equal(f.calls[0].task.run,a.run)
  assert.equal(f.calls[0].task.id,a.thread)
  assert.equal(f.calls[0].member.id,f.a)
  await f.deliver(a,'核实共 15 单')
  const [,b]=runs(id)
  assert.deepEqual(workflow().step(b.run).afterRuns,[a.run])
  await batches[1].start()
  await f.pending(2)
  assert.match(f.calls[1].prompt,/核实共 15 单/)
  await f.deliver(b,'复核完成')
  await reopen()
  assert.equal(workflow().read(id).state,'done')
  assert.deepEqual(runs(id).map(r=>r.run),[a.run,b.run])
  assert.equal(batches.length,2)
  assert.equal(f.calls.length,2)
})

test('a dormant parent on restart uses the fixed member once without creating or waking a parent',async t=>{
  const {f,batches,native,begin,runs,reopen}=setup(t)
  const id=await begin(),[a]=runs(id)
  assert.equal(batches.length,1)
  await reopen({dormant:true})
  await f.pending(1)
  assert.ok(batches[0].signal.aborted)
  await assert.rejects(batches[0].claim())
  assert.equal(native().stats().fallback,1)
  assert.equal(batches.length,1)
  assert.equal(f.calls[0].task.parentSession,'main')
  assert.equal(f.calls[0].task.run,a.run)
  assert.equal(f.calls[0].member.id,f.a)
  assert.equal((await f.deliver(a,'核对完成')).status,'done')
  assert.deepEqual(f.restores,[])
  assert.equal(f.ctx.agents.has('main'),false)
})

test('an interrupted write without a tool or member result cannot be replayed or release a successor',async t=>{
  const {f,batches,begin,runs,pending,reopen}=setup(t,{separateWorkspace:true})
  const file='orders.txt',path=join(f.ctx.workspaceRegistry.get().path,file)
  const id=await begin({task:'修改 orders.txt 中的订单记录',writeScopes:[file],next:true})
  const [a]=runs(id)
  await batches[0].start()
  await f.pending(1)
  const {request}=f.calls[0]
  assert.equal(pending(a),undefined)
  toolEvents(f.db).begin({name:'write',arguments:{file_path:file}},
    {project:{kind:'team'},run:a.run,thread:a.thread,agent:f.a},null,file)
  writeFileSync(path,'仅写入一次')
  const inspect=t.mock.fn()
  f.room.runtime.inspectRequest=inspect
  for(let i=0;i<2;i++){
    await reopen()
    assert.deepEqual(runs(id).map(r=>[r.run,r.status]),[[a.run,'interrupted']])
    assert.equal(f.db.get('SELECT request FROM workspace_tool_events WHERE run=?',a.run).request,request)
    assert.equal(f.db.get('SELECT count(*) n FROM group_deliveries WHERE run=?',a.run).n,1)
    assert.equal(readFileSync(path,'utf8'),'仅写入一次')
    assert.equal(inspect.mock.callCount(),0)
    assert.equal(f.calls.length,1)
    assert.equal(batches.length,1)
  }
})

test('a stale pending marker cannot override even a lone tool record from an earlier write',async t=>{
  const {f,batches,begin,runs,pending,reopen}=setup(t)
  const id=await begin(),[a]=runs(id)
  assert.equal(pending(a),id)
  f.db.sql("INSERT INTO workspace_tool_events(run,agent,slot,request,path,name,state,started) VALUES(?,?,'old','old','orders.txt','write','running',?)",
    a.run,a.member,Date.now())
  await reopen()
  assert.equal(runs(id)[0].status,'interrupted')
  assert.equal(batches.length,1)
  assert.equal(f.calls.length,0)
})

test('a failed first stage insert rolls back consumption of the pending marker',async t=>{
  const {f,batches,begin,runs,pending,reopen}=setup(t)
  const id=await begin(),[a]=runs(id)
  f.db.db.exec("CREATE TEMP TRIGGER fail_stage BEFORE INSERT ON stages BEGIN SELECT RAISE(ABORT,'failed stage'); END")
  const child=await batches[0].start()
  assert.equal((await child.result).stopReason,'error')
  const blocked=await f.wait(a)
  assert.equal(blocked.status,'blocked')
  assert.equal(blocked.stages.length,0)
  assert.equal(pending(a),id)
  await reopen()
  assert.equal(runs(id)[0].status,'blocked')
  assert.equal(batches.length,1)
  assert.equal(f.calls.length,0)
})

test('an acknowledged read-only request is collected by inspection without a second native launch',async t=>{
  const {f,batches,begin,runs,reopen}=setup(t)
  const id=await begin({next:true}),[a]=runs(id)
  await batches[0].start()
  await f.pending(1)
  const {request,branch,member}=f.calls[0]
  const inspected=[]
  f.room.runtime.inspectRequest=async(task,actor,signal,rpc)=>{
    inspected.push([task.run,actor.id,rpc,task.inspectOnly])
    return {text:'原会话记录有 27 单',model:member.model,provider:member.provider,sessionId:branch}
  }
  await reopen()
  assert.equal((await f.wait(a)).status,'done')
  assert.deepEqual(inspected,[[a.run,f.a,request,true]])
  assert.equal(f.calls.length,1)
  assert.equal(batches.length,2)
  const [,b]=runs(id)
  assert.equal(b.node,'B')
  await batches[1].start()
  await f.pending(2)
  assert.equal(f.calls[1].task.run,b.run)
  assert.match(f.calls[1].prompt,/原会话记录有 27 单/)
  await f.deliver(b,'复核完毕')
  await reopen()
  assert.equal(inspected.length,1)
  assert.equal(f.calls.length,2)
  assert.equal(batches.length,2)
})

test('a completed member survives losing the outer workflow receipt during shutdown',async t=>{
  const {f,batches,native,begin,runs,reopen}=setup(t)
  const id=await begin(),[a]=runs(id)
  const child=await batches[0].claim() // Deliberately never return the result to the engine.
  await f.pending(1)
  assert.equal((await f.deliver(a,'已完成订单核对')).status,'done')
  assert.equal((await child.result).stopReason,'completed')
  assert.equal(native().stats().active,1)
  await reopen()
  assert.ok(batches[0].signal.aborted)
  assert.deepEqual(runs(id).map(r=>[r.run,r.status]),[[a.run,'done']])
  assert.deepEqual(f.db.detail(a.thread).messages.filter(m=>m.kind==='reply').map(m=>m.text),['已完成订单核对'])
  assert.equal(f.calls.length,1)
  assert.equal(batches.length,1)
})

test('simultaneous continue clicks share one claim and cannot reuse the ticket after dispatch',async t=>{
  const {f,batches,begin,runs,act,workflow}=setup(t)
  const wake=t.mock.method(workflow(),'wake',async()=>{})
  const id=await begin()
  wake.mock.restore()
  assert.equal(runs(id).length,0)
  const action={op:'resumePending',pendingOnly:true,...workflow().continuation(workflow().read(id))}
  const clicks=await Promise.allSettled(Array.from({length:32},()=>act(action)))
  assert.ok(clicks.some(c=>c.status==='fulfilled'))
  assert.equal(batches.length,1)
  assert.equal(runs(id).length,1)
  await assert.rejects(act(action))
  await batches[0].start()
  await assert.rejects(batches[0].claim())
  await f.pending(1)
  await f.deliver(runs(id)[0],'已核对')
  await assert.rejects(act(action))
  assert.equal(f.calls.length,1)
  assert.equal(batches.length,1)
})

test('a paused member stays unsent through restart until one explicit continue wins',async t=>{
  const {f,batches,begin,runs,pending,reopen}=setup(t)
  const id=await begin(),[a]=runs(id)
  await f.act(a,'pause')
  await batches[0].start()
  await tick()
  assert.equal(pending(a),id)
  assert.equal(f.calls.length,0)
  await reopen()
  assert.equal(f.room.group.control.isPaused('main',a.run),true)
  await batches[1].start()
  await tick()
  assert.equal(f.calls.length,0)
  assert.equal(pending(a),id)
  const clicks=await Promise.allSettled(Array.from({length:16},()=>f.act(a,'continue')))
  assert.equal(clicks.filter(c=>c.status==='fulfilled').length,1)
  await f.pending(1)
  assert.equal(f.calls[0].task.run,a.run)
  assert.equal((await f.deliver(a,'已核对')).status,'done')
  assert.equal(batches.length,2)
  assert.equal(runs(id).length,1)
})

test('approval survives restart on either side of dispatch without skipping final acceptance',async t=>{
  const {f,batches,begin,runs,pending,reopen}=setup(t,{approval:true})
  const id=await begin(),[a]=runs(id)
  const approve=slot=>f.flow.approve(a.thread,a.run,slot,true)
  assert.equal((await f.wait(a)).waiting.slot,'plan')
  await reopen()
  assert.equal((await f.wait(a)).waiting.slot,'plan')
  assert.equal(batches.length,0)
  assert.equal(f.calls.length,0)
  approve('plan')
  await tick()
  assert.equal(batches.length,1)
  assert.equal(pending(a),id)
  await reopen()
  assert.equal(batches.length,2)
  await assert.rejects(batches[0].claim())
  assert.throws(()=>approve('plan'))
  await batches[1].start()
  await f.pending(1)
  assert.equal(pending(a),undefined)
  assert.equal((await f.deliver(a,'订单核对结果')).waiting.slot,'final')
  await reopen()
  assert.equal((await f.wait(a)).waiting.slot,'final')
  approve('final')
  const done=await f.wait(a)
  assert.equal(done.status,'done')
  assert.equal(done.messages.filter(m=>m.kind==='reply').length,1)
  assert.equal(f.calls.length,1)
  assert.equal(batches.length,2)
  assert.deepEqual(runs(id).map(r=>r.run),[a.run])
})

for(const restart of [false,true])test('revoking the only delegation grant prevents dispatch '+(restart?'after restart':'during native startup'),async t=>{
  const {f,batches,begin,runs,reopen}=setup(t)
  const leader=f.db.profiles().find(m=>m.id===f.leader)
  f.db.save({...leader,policy:'read',allowDelegate:false},f.models)
  const binding=f.room.workspace.route('main').bindingId
  const grant=on=>f.db.tx(()=>f.db.setSessionGrant('main',binding,f.db.snapshot(f.team),on))
  grant(true)
  const id=await begin({next:true}),[a]=runs(id)
  assert.equal(batches.length,1)
  grant(false)
  if(restart)await reopen()
  const child=await batches.at(-1).start()
  assert.equal((await child.result).stopReason,'error')
  assert.equal((await f.wait(a)).status,'blocked')
  await reopen()
  assert.equal(f.calls.length,0)
  assert.deepEqual(runs(id).map(r=>r.run),[a.run])
  assert.equal(f.db.get('SELECT count(*) n FROM group_deliveries WHERE run=?',a.run).n,0)
})
