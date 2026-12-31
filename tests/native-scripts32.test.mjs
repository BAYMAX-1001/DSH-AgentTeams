// Run only the four trusted example bodies, never an arbitrary project file.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createRequire} from 'node:module'
import {setImmediate as tick} from 'node:timers/promises'
import test from 'node:test'
import {attachWorkflowEngine} from '../plugin/native-workflow-engine.js'
import {installNativeProvider,providerName} from '../plugin/native-workflow-provider.js'

test('DSH script bodies loaded from separate files in read-only PTC',
  {skip:!process.env.DSH_BIN&&'Set DSH_BIN',timeout:90000},async t=>{
  const load=createRequire(resolve(process.env.DSH_BIN))
  const {Context}=load('@deepseek-ai/cordis')
  const ctx=new Context(),parent={id:'external-test',session:{id:'external-test',header:{origin:'root'}}}
  t.after(()=>ctx.fiber.dispose())
  ctx.provide('profileContext',{installAnchor:load.resolve('@deepseek-ai/dsh/package.json')})
  ctx.provide('workingDirectory',{ensure:async()=>process.cwd()})
  ctx.provide('sandboxPolicy',{defaultMode:'read-only',resolve:()=>({
    mode:'read-only',workspaceRoot:process.cwd(),sessionId:parent.id
  })})
  ctx.provide('sessionProjections',{register:async()=>({stateOf:()=>({})})})
  ctx.provide('agents',new Map([[parent.id,parent]]))
  for(const name of ['fs-local','subprocess-local','sandbox-local','ptc-runtime-node','subagent']){
    await ctx.plugin(load('@deepseek-ai/dsh-'+name).default,{})
  }
  const tickets=installNativeProvider(ctx),handle=attachWorkflowEngine(ctx)
  await tick()
  const engine=handle.get()
  assert.ok(engine)
  async function run(name,setup,source){
    const calls=[],issued=[]
    function issue(label,success=true){
      const entry=tickets.issue(parent,async()=>{calls.push(label);return success})
      issued.push(entry)
      return entry.prompt
    }
    const args=setup(issue)
    const script=source??readFileSync(new URL('../examples/workflows/'+name+'.workflow.js',import.meta.url),'utf8')
    let live
    try{
      live=engine.start({meta:{name,description:'独立脚本验证'},parent,script,args,
        subagentProvider:providerName,signal:AbortSignal.timeout(12000)})
      const result=await live.result
      return {calls,...result}
    }finally{
      for(const entry of issued)entry.revoke()
      await live?.dispose()
      assert.equal(ctx.subagents.capacityOf(parent).running,0)
    }
  }
  await t.test('external file · parallel join requires all receipts',async()=>{
    const r=await run('parallel-review',issue=>({orders:issue('orders'),stock:issue('stock'),summary:issue('join')}))
    assert.equal(r.stopReason,'completed',r.error)
    assert.deepEqual(r.value,{reviewed:2,summarized:true})
    assert.equal(r.calls.length,3)
    assert.equal(r.calls.at(-1),'join')
  })
  await t.test('external file · failed member blocks join',async()=>{
    const r=await run('parallel-review',issue=>({orders:issue('orders'),stock:issue('stock',false),summary:issue('join')}))
    assert.equal(r.stopReason,'error')
    assert.match(r.error,/停止汇总/)
    assert.deepEqual(r.calls.sort(),['orders','stock'])
  })
  await t.test('external file · three pipelines advance independently',async()=>{
    const r=await run('batch-pipeline',issue=>({files:['A','B','C'].map(name=>({
      name,read:issue('read'+name,name!=='B'),verify:issue('verify'+name)
    }))}))
    assert.equal(r.stopReason,'completed',r.error)
    assert.deepEqual(r.value.map(f=>f.verified),[true,false,true])
    assert.equal(r.agentsStarted,5)
    for(const n of ['A','C'])assert.ok(r.calls.indexOf('verify'+n)>r.calls.indexOf('read'+n))
    assert.ok(!r.calls.includes('verifyB'))
  })
  for(const [received,approved,status,expected] of [[false,true,'review',['inspect']],[true,false,'waiting',[]],[true,true,'verified',['accept']]]){
    await t.test('external file · receipt and approval branch '+status,async()=>{
      const r=await run('guarded-delivery',issue=>({received,approved,inspect:issue('inspect'),accept:issue('accept')}))
      assert.equal(r.stopReason,'completed',r.error)
      assert.deepEqual(r.value,{status})
      assert.deepEqual(r.calls,expected)
    })
  }
  await t.test('external file · JSON calculation without an agent',async()=>{
    const r=await run('summarize',()=>({items:[{id:'A',accepted:true},{id:'B'}]}))
    assert.equal(r.agentsStarted,0)
    assert.deepEqual(r.value,{total:2,remaining:['B']})
  })
  await t.test('a file path passed as script text is not a loader',async()=>{
    await assert.rejects(run('path-only',()=>({}),'./examples/workflows/summarize.workflow.js'),e=>e.code==='SCRIPT_PARSE')
  })
  await t.test('an ES module export is not a script body',async()=>{
    await assert.rejects(run('module',()=>({}),'export default async function test(){}'),e=>e.code==='SCRIPT_PARSE')
  })
  await tickets.close()
  await handle.close()
})
