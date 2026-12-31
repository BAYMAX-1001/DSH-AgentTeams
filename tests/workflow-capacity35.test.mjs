// Real DSH PTC, subagents, file tools, compact checkpoints and SQLite.
// The offline fixture supplies the team and deterministic model answers.
import assert from 'node:assert/strict'
import test from 'node:test'
import {createRequire} from 'node:module'
import {setImmediate as tick,setTimeout as delay} from 'node:timers/promises'
import {NativePlanRunner} from '../plugin/native-workflow.js'
import {attachWorkflowEngine,startNativeBatch} from '../plugin/native-workflow-engine.js'
import {installNativeProvider,providerName} from '../plugin/native-workflow-provider.js'
import {installPolicy} from '../plugin/policy.js'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {workerHost} from './compaction-host.mjs'

async function waitFor(predicate){
  for(let i=0;i<800;i++){
    if(predicate())return
    await delay(10)
  }
  assert.fail('workflow did not advance')
}

// An unrelated native workflow occupies all slots under this parent.
// There is no completion callback on the plan runner for this release.
async function occupy(f){
  const load=createRequire(process.env.DSH_BIN)
  const {Context}=load('@deepseek-ai/cordis')
  const ctx=new Context()
  ctx.provide('profileContext',{installAnchor:load.resolve('@deepseek-ai/dsh/package.json')})
  ctx.provide('workingDirectory',{ensure:async()=>f.repo})
  ctx.provide('sandboxPolicy',{defaultMode:'read-only',resolve:({session})=>({
    mode:'read-only',workspaceRoot:f.repo,sessionId:session.id
  })})
  ctx.provide('sessionProjections',{register:async()=>({stateOf:()=>({})})})
  ctx.provide('agents',f.ctx.agents)
  for(const name of ['fs-local','subprocess-local','sandbox-local','ptc-runtime-node','subagent'])
    await ctx.plugin(load('@deepseek-ai/dsh-'+name).default,{})
  const provider=installNativeProvider(ctx)
  const engine=attachWorkflowEngine(ctx)
  let runner
  Object.defineProperty(f.room.runtime,'nativeWorkflow',{configurable:true,get(){
    return runner??=new NativePlanRunner(ctx,f.db,{engine,provider:()=>provider})
  }})
  await tick()
  const slots=ctx.subagents.capacityOf(f.main).limit
  const gate=Promise.withResolvers()
  let started=0
  const tickets=Array.from({length:slots},()=>provider.issue(f.main,()=>{
    started++
    return gate.promise
  }).prompt)
  const run=startNativeBatch(engine.get(),f.main,providerName,tickets,new AbortController().signal)
  const release=async()=>{
    gate.resolve(true)
    const result=await run.result
    await run.dispose()
    assert.equal(result.stopReason,'completed')
    assert.equal(result.agentsStarted,slots)
  }
  const close=async()=>{
    await f.flow.close()
    await runner?.close()
    await provider.close()
    await ctx.fiber.dispose()
  }
  try{await waitFor(()=>started===slots)}
  catch(error){gate.resolve(true);await close();throw error}
  return {release,close}
}

test('35 an occupied parent leaves other workflows free and rechecks a disabled member before dispatch',
  {...hostOptions,timeout:60000},async t=>{
    const f=await mergeHost(t)
    await f.end('已核对订单。')
    const busy=await occupy(f)
    const workflow=f.room.group.workflow,runner=f.room.runtime.nativeWorkflow
    try{
      const submit=async(session,member)=>{
        const act=p=>workflow.act({session,team:f.team,bindingId:f.room.workspace.route(session).bindingId,
          confirmed:true,...p})
        const draft=await act({op:'draft',goal:'核对订单',tasks:[{id:'Check',member,task:'只读核对订单记录'}]})
        await act({...draft,op:'confirm',stepwise:false})
        return workflow.runs(draft.id)[0]
      }
      const a=await submit('main',f.a)
      await waitFor(()=>runner.waiting.size===1)
      const probes=t.mock.method(runner,'width')
      // A call waiting on external DSH capacity has no startup deadline.
      // During a long hold it should use one backing-off timer, no VM.
      runner.timeout=500
      await delay(2100)
      assert.ok(probes.mock.callCount()<=3)
      assert.equal(runner.stats().batches,0)
      assert.equal(runner.stats().fallback,0)
      assert.equal(f.calls.length,0)
      runner.timeout=15000
      const b=await submit('other',f.b)
      await waitFor(()=>f.calls.length===1)
      assert.equal(f.calls[0].task.run,b.run)
      assert.equal((await f.deliver(b,'已核对订单。')).status,'done')
      assert.equal(runner.waiting.size,1)
      f.db.save({...f.db.profiles().find(agent=>agent.id===f.a),enabled:false},f.models)
      await busy.release()
      await waitFor(()=>!runner.waiting.size&&!runner.stats().active)
      assert.equal(f.calls.length,1)
      assert.equal(f.db.detail(a.thread).status,'blocked')
      assert.equal(runner.stats().fallback,0)
      assert.equal(runner.stats().completed,1)
      assert.equal(runner.retry,undefined)
    }finally{await busy.release();await busy.close()}
  })

for(const cancel of [false,true])test('35 native slot wait preserves unissued team assignments across '+(cancel?'cancellation':'two reopens'),
  {...hostOptions,timeout:90000},async t=>{
    const file='src/orders.txt',base='price=0\nstock=0\n保留原文 🐟\n'
    const f=await mergeHost(t,{file,base})
    await f.end('已核对订单。')
    const workflow=()=>f.room.group.workflow
    const act=p=>workflow().act({session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,
      confirmed:true,...p})
    const runner=()=>f.room.runtime.nativeWorkflow
    let busy=await occupy(f)
    try{
      const plan=await act({op:'draft',goal:'更新订单',tasks:[f.a,f.b].map((member,i)=>({
        id:i?'Stock':'Price',member,task:'必须修改 '+file+' 的 '+(i?'stock':'price')+' 字段',writeScopes:[file]
      }))})
      await act({...plan,op:'confirm',stepwise:false})
      const expected=workflow().runs(plan.id).map(r=>r.run).sort()
      assert.equal(expected.length,2)
      const unissued=async()=>{
        await waitFor(()=>runner().waiting.size>0)
        for(let i=0;i<20;i++)await Promise.all([workflow().wake('main'),f.flow.recover()])
        assert.deepEqual(workflow().runs(plan.id).map(r=>r.run).sort(),expected)
        for(const run of expected){
          assert.equal(f.db.get("SELECT json_extract(payload,'$.nativePending') id FROM jobs WHERE run=?",run).id,plan.id)
          assert.equal(f.db.get('SELECT 1 FROM stages WHERE run=?',run),undefined)
        }
        assert.equal(f.calls.length,0)
        assert.equal(runner().stats().fallback,0)
        assert.equal(runner().stats().batches,0)
      }
      await unissued()
      if(cancel){
        const a=workflow().runs(plan.id).find(r=>r.member===f.a)
        f.flow.stop(a.thread)
        await waitFor(()=>!f.flow.active.has(a.thread))
      }else for(let pass=0;pass<2;pass++){
        await f.flow.close()
        assert.equal(runner().waiting.size,0)
        assert.equal(runner().retry,undefined)
        await busy.release()
        await busy.close()
        busy=await occupy(f)
        await f.restart()
        installPolicy(f.ctx,f.db,f.flow.health)
        await workflow().recover()
        await unissued()
      }
      await busy.release()
      const count=cancel?1:2
      await waitFor(()=>f.calls.length===count)
      const actors=f.calls.map(c=>f.agent(c.task))
      const hosts=await Promise.all(f.calls.map(c=>workerHost(t,f,c)))
      try{
        assert.deepEqual(f.calls.map(c=>c.member.name).sort(),(cancel?['乙']:['甲','乙']).sort())
        assert.equal(new Set(f.calls.map(c=>c.task.run)).size,count)
        for(const c of f.calls)assert.ok(expected.includes(c.task.run))
        const writes=actors.map((actor,i)=>{
          const field=f.calls[i].member.id===f.a?'price':'stock'
          actor.session.snapshotEvents=()=>hosts[i].session.snapshotEvents()
          return ()=>f.run(actor,'edit',{old_string:field+'=0',new_string:field+'=1'})
        })
        await Promise.all(actors.map(actor=>f.ok(actor,'read')))
        await Promise.all(hosts.map(h=>h.compact()))
        for(const result of await Promise.all(writes.map(write=>write())))
          assert.equal(result.isError,false,result.error?.message)
        for(const h of hosts){h.chunks();assert.ok(await h.compact())}
        for(const result of await Promise.all(writes.map(write=>write())))
          assert.match(result.error?.message||'',/重复执行/)
        assert.equal(f.text(),(cancel?base:base.replace('price=0','price=1')).replace('stock=0','stock=1'))
        for(const {task} of f.calls){
          assert.equal((await f.deliver({run:task.run,thread:task.id},'已修改并核对字段。')).status,'done')
        }
      }finally{
        for(const h of hosts){h.dispose();await h.ctx.fiber.dispose()}
      }
      await waitFor(()=>runner().stats().active===0)
      assert.equal(runner().waiting.size,0)
      assert.equal(runner().retry,undefined)
      assert.equal(runner().stats().fallback,0)
      assert.equal(runner().stats().completed,count)
      if(!cancel)assert.equal(workflow().read(plan.id).state,'done')
      assert.equal(f.calls.length,count)
      for(const action of ['原生工作流启动','原生工作流回执'])
        assert.equal(f.db.get('SELECT count(*) n FROM events WHERE action=?',action).n,count)
      for(const table of ['group_writer_queue','group_writer_checks','group_merge_conflicts','group_main_writes'])
        assert.equal(f.db.get('SELECT count(*) n FROM '+table).n,0,table)
      t.diagnostic(JSON.stringify({cancel,...runner().stats()}))
    }finally{await busy.release();await busy.close()}
  })
