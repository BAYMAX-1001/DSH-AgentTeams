// DSH_BIN=/path/to/@deepseek-ai/dsh/lib/bin.js node --test tests/external-script33.test.mjs
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {createRequire} from 'node:module'
import {setImmediate as tick} from 'node:timers/promises'
import test from 'node:test'
import {createScriptEngine,executeScript} from '../plugin/external-script.js'

test('external declarations in the native DSH PTC runner',
  {skip:!process.env.DSH_BIN&&'Set DSH_BIN',timeout:90000},async t=>{
  const load=createRequire(resolve(process.env.DSH_BIN))
  const {Context}=load('@deepseek-ai/cordis')
  const ctx=new Context(),parent={id:'main-test',session:{id:'main-test',header:{origin:'root'}}}
  t.after(()=>ctx.fiber.dispose())
  ctx.provide('profileContext',{installAnchor:load.resolve('@deepseek-ai/dsh/package.json')})
  ctx.provide('workingDirectory',{ensure:async()=>process.cwd()})
  const policy={defaultMode:'danger-full-access',resolve:()=>({
    mode:'danger-full-access',workspaceRoot:process.cwd(),sessionId:parent.id,additionalWritableRoots:['other']
  })}
  ctx.provide('sandboxPolicy',policy)
  ctx.provide('sessionProjections',{register:async()=>({stateOf:()=>({})})})
  ctx.provide('agents',new Map([[parent.id,parent]]))
  for(const name of ['fs-local','subprocess-local','sandbox-local','ptc-runtime-node','subagent']){
    await ctx.plugin(load('@deepseek-ai/dsh-'+name).default,{})
  }
  const runtime=ctx.ptcRuntime, policies=[]
  const original=runtime.resolve
  runtime.resolve=function(options){
    policies.push(options.sandboxPolicy)
    return original.call(this,options)
  }
  const actual=ctx.subagents
  let nativeCalls=0
  ctx.on('subagent/start',()=>nativeCalls++)
  const handle=createScriptEngine(ctx)
  await tick()
  const engine=handle.get()
  assert.ok(engine)
  const members=['小白','核对员']
  const a={id:'A',member:'小白',task:'核对订单'}
  const b={id:'B',member:'核对员',task:'复核库存'}
  const run=(source,receipts=[],more={})=>executeScript({source,engine,parent,members,input:'订单',receipts,...more})
  await t.test('separate read-only policy and no live agent service',async()=>{
    assert.equal(ctx.sandboxPolicy.resolve({}).mode,'danger-full-access')
    assert.deepEqual(engine.ctx.sandboxPolicy.resolve(parent),{workspaceRoot:process.cwd(),sessionId:parent.id,mode:'read-only'})
    assert.notEqual(engine.ctx.subagents,actual)
    await assert.rejects(run('return 1',[],{engine:{start:assert.fail}}),/只读/)
  })
  await t.test('pure calculation with structured parameters and ordinary JS',async()=>{
    const value=await run("phase('整理'); log(args.input); return args.params.items.map((v,i)=>args.members[i]+v)",[],{params:{items:[1,2]}})
    assert.deepEqual(value,{requests:[],value:['小白1','核对员2']})
  })
  await t.test('parallel, conditional and joined tasks replay without executing agents',async()=>{
    const script=[
      "const [order,stock]=await parallel([",
      "()=>agent({id:'A',member:args.members[0],task:'核对'+args.input}),",
      "async()=>{for(let i=0;i<1000;i++)await 0;return await agent({id:'B',member:'核对员',task:'复核库存'})}])",
      "if(order!==stock)return await agent({id:'C',member:'核对员',task:'复核 '+order+' '+stock})",
      "return {count:order}"].join('\n')
    const done=[{...a,result:'三'},{...b,result:'四'}],c={id:'C',member:'核对员',task:'复核 三 四'}
    assert.deepEqual(await run(script),{requests:[a,b],value:null})
    assert.deepEqual(await run(script,[done[0]]),{requests:[b],value:null})
    assert.deepEqual(await run(script,done),{requests:[c],value:null})
    assert.deepEqual(await run(script,[...done,{...c,result:'已复核'}]),{requests:[],value:'已复核'})
    assert.deepEqual(await run(script,[done[0],{...b,result:'三'}]),{requests:[],value:{count:'三'}})
  })
  await t.test('pipeline catches no fictitious error on a pending call',async()=>{
    const body=[
      'return await pipeline([1,2,3],',
      "async id=>{try{return await agent({id:'s'+id,member:'小白',task:'读'+id})}catch{return '跳过'}},",
      "(value,id)=>value==='OK'?agent({id:'v'+id,member:'核对员',task:'验证'+id}):value)"].join('\n')
    const left=(await run(body)).requests
    assert.deepEqual(left.map(s=>s.id),['s1','s2','s3'])
    const done=left.map((s,i)=>({...s,result:i===1?'NO':'OK'}))
    const right=(await run(body,done)).requests
    assert.deepEqual(right.map(s=>s.id),['v1','v3'])
    assert.deepEqual((await run(body,[...done,...right.map(s=>({...s,result:s.id}))])).value,['v1','NO','v3'])
  })
  await t.test('never ignore earlier receipts, change an old task or accept ambiguous steps',async()=>{
    const source="return await agent({id:'A',member:'小白',task:'新要求'})"
    const receipt={...a,result:'已交付'}
    await assert.rejects(run(source,[receipt]),/已完成步骤/)
    await assert.rejects(run('return true',[receipt]),/未复用/)
    await assert.rejects(run('return true',[receipt,receipt]),/回执缺失或重复/)
    await assert.rejects(run('return 0',[receipt],{members:['核对员']}),/固定成员/)
    await assert.rejects(run("return await parallel([()=>agent(args.params),()=>agent(args.params)])",[],{params:a}),/编号重复/)
    await assert.rejects(run(source.replace('小白','其他人')),/固定成员/)
    await assert.rejects(run(source.replace('return await','void')),/请使用 await/)
    await assert.rejects(run(source.replace('新要求',' ')),/步骤任务为空/)
  })
  await t.test('provider options and invalid calls cannot reach real members',async()=>{
    await assert.rejects(run("return await agent('test',{provider:'spawn'})"),/agent/)
    await assert.rejects(run("return await globalThis.agent({id:'A',member:'小白',task:'试试',model:'foreign'})"),/agent/)
    await assert.rejects(run("return await agent({id:'A',member:'小白',task:'试试'},{provider:'foreign'})"),/agent/)
  })
  await t.test('source, result and syntax bounds, abort and fresh run',async()=>{
    await assert.rejects(run(' '.repeat(65536)+'return 1'),/64 KiB/)
    await assert.rejects(run("return '汉'.repeat(30000)"),/64 KiB/)
    await assert.rejects(run('return ('),/语法错误/)
    await assert.rejects(run('return 0',[],{signal:AbortSignal.abort()}),{name:'AbortError'})
    await assert.rejects(run('await new Promise(()=>{})',[],{signal:AbortSignal.timeout(100)}),{name:'TimeoutError'})
    assert.equal((await run('return 42')).value,42)
  })
  await t.test('concurrent workflows isolate same-named steps and input at maximum width',async()=>{
    const script=[
      "const items=Array.from({length:128},(_,i)=>i)",
      "return await parallel(items.map(i=>()=>agent({id:'T'+i,member:args.members[i%2],task:args.input+i})))"
    ].join('\n')
    await Promise.all([0,1,2,3].map(async i=>{
      const id='room'+i,opts={parent:{id,session:{id,header:{origin:'root'}}},input:id+'-'}
      const wave=await run(script,[],opts)
      assert.deepEqual(wave.requests.map(x=>x.task),Array.from({length:128},(_,n)=>opts.input+n))
      const done=wave.requests.map(e=>({...e,result:e.task}))
      assert.deepEqual((await run(script,done,opts)).value,done.map(e=>e.task))
    }))
    await assert.rejects(run(script.replace('length:128','length:129')),/128/)
    await assert.rejects(run('await 0;while(true){}',[],{signal:AbortSignal.timeout(600)}),{name:'TimeoutError'})
    assert.equal((await run('return 42')).value,42)
  })
  assert.ok(policies.length>0)
  assert.ok(policies.every(p=>p.mode==='read-only'&&!p.additionalWritableRoots))
  assert.equal(nativeCalls,0)
  assert.equal(ctx.subagents.capacityOf(parent).running,0)
  assert.equal(ctx.sandboxPolicy.resolve({}).mode,'danger-full-access')
  await handle.close()
  assert.equal(handle.get(),undefined)
  await assert.rejects(run('return 1'),/只读/)
})
