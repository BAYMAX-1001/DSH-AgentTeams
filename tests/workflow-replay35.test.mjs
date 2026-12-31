// DSH_BIN=/path/to/@deepseek-ai/dsh/lib/bin.js node --test tests/workflow-replay35.test.mjs
// PTC, fixed members, native fs, receipts and compaction run locally. Only
// model responses, approval choices and session routing are supplied here.
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {setImmediate as tick,setTimeout as delay} from 'node:timers/promises'
import test from 'node:test'
import {observeTeamInput} from '../plugin/group-input.js'
import {nativePlanRunner} from '../plugin/native-workflow.js'
import {providerName} from '../plugin/native-workflow-provider.js'
import {writerWaiting} from '../plugin/group-writers.js'
import {hostOptions,mergeHost} from './merge-host-fixture.mjs'
import {workerHost} from './compaction-host.mjs'

const file='src/orders.txt',base='标题=0\n订单明细\n库存=0\n备注=保留🐟\n'
const insert={old_string:'订单明细',new_string:'订单明细\nA100=33'}
const stock={old_string:'库存=0',new_string:'库存=44'}
const title={old_string:'标题=0',new_string:'标题=新'}
const edited=(...changes)=>changes.reduce((s,c)=>s.replace(c.old_string,c.new_string),base)
async function until(done){
  for(let i=0;i<1200&&!done();i++)await delay(10)
  assert.ok(done(),'workflow condition did not settle')
}

async function workflow(t,exercise){
  const f=await mergeHost(t,{file,base})
  const load=createRequire(process.env.DSH_BIN)
  const {Context}=load('@deepseek-ai/cordis')
  const ctx=new Context(),starts=[],children=[]
  ctx.provide('profileContext',{installAnchor:load.resolve('@deepseek-ai/dsh/package.json')})
  ctx.provide('workingDirectory',{ensure:async()=>f.repo})
  ctx.provide('sandboxPolicy',{defaultMode:'read-only',resolve:({session})=>({
    mode:'read-only',workspaceRoot:f.repo,sessionId:session.id
  })})
  ctx.provide('sessionProjections',{register:async()=>({stateOf:()=>({})})})
  ctx.provide('agents',f.ctx.agents)
  for(const name of ['fs-local','subprocess-local','sandbox-local','ptc-runtime-node','subagent'])
    await ctx.plugin(load('@deepseek-ai/dsh-'+name).default,{})
  ctx.on('workflow/start',({meta})=>starts.push(meta.name))
  ctx.on('subagent/start',({provider})=>children.push(provider),{global:true})
  const native=f.flow.runtime.nativeWorkflow=nativePlanRunner(ctx,f.db)
  await tick()
  try{
    await f.end('已核对订单。')
    f.user('batch','按多步计划让甲乙并行更新 '+file+' 中的订单明细和库存。')
    observeTeamInput(f.room.group,f.main.session,f.events.at(-1).data,{warn:assert.fail})
    const tasks=['甲','乙'].map((member,i)=>({id:'W'+i,member,task:'必须修改 '+file+' 的'+(i?'库存':'订单明细'),writeScopes:[file]}))
    const p=await f.call('group_plan',{op:'draft',goal:'更新文件',tasks})
    const flow=f.room.group.workflow
    if(p.state==='draft')await flow.act({...p,op:'confirm',session:'main',team:f.team,
      bindingId:f.room.workspace.route('main').bindingId,confirmed:true,stepwise:false})
    await f.end('已安排修改。')
    await until(()=>f.calls.length===2)
    assert.deepEqual(starts,['agent-teams-batch'])
    assert.deepEqual(children,[providerName,providerName])
    assert.equal(native.stats().fallback,0)
    const calls=['甲','乙'].map(name=>f.calls.find(c=>c.member.name===name))
    const [a,b]=calls.map(c=>f.agent(c.task))
    f.user('leader','请负责人在原计划执行时更新标题。')
    const lead=f.main
    const mutations=[]
    for(const name of ['editText','writeText']){
      const original=f.fs[name].bind(f.fs)
      f.fs[name]=async(...args)=>{
        const result=await original(...args)
        mutations.push(f.text())
        return result
      }
    }
    await Promise.all([lead,a,b].map(agent=>f.ok(agent,'read')))
    const finish=async()=>{
      const jobs=await Promise.all(calls.map(c=>f.deliver({run:c.task.run,thread:c.task.id},'已完成修改并核对。')))
      await until(()=>native.stats().active===0)
      assert.equal(native.stats().fallback,0)
      assert.equal(f.calls.length,2)
      return jobs.map(j=>j.status)
    }
    const consumed=await exercise({f,lead,a,b,calls,mutations,finish})
    if(!consumed){
      assert.deepEqual(await finish(),['done','done'])
      assert.equal(flow.read(p.id).state,'done')
      for(const table of ['group_main_writes','group_writer_queue','group_writer_checks','group_merge_conflicts'])
        assert.equal(f.db.get('SELECT count(*) n FROM '+table).n,0,table)
    }
  }finally{
    await native.close()
    await ctx.fiber.dispose()
  }
}

test('35 workflow retries before and after compaction preserve the original deliveries',hostOptions,async t=>{
  await workflow(t,async({f,lead,a,b,calls,mutations})=>{
    const h=await workerHost(t,f,calls[0])
    a.session.snapshotEvents=()=>h.session.snapshotEvents()
    const requests=[[a,'edit',insert],[b,'write',{content:edited(stock)}],[lead,'edit',title]]
    try{
      await Promise.all(requests.map(args=>f.ok(...args)))
      for(let round=0;round<4;round++){
        if(round){
          if(round>1)h.chunks()
          assert.ok(await h.compact())
        }
        await Promise.all(requests.map(([actor])=>f.ok(actor,'read')))
        const result=await Promise.all(requests.map(args=>f.run(...args)))
        for(const r of result)assert.match(r.error?.message,/成功回执.*重复执行/)
        const equivalent=await f.run(a,'edit',{...insert,replace_all:false,file_path:f.pathname.replace('orders.txt','./orders.txt')})
        assert.match(equivalent.error?.message,/重复执行/)
        assert.equal(mutations.length,3)
        assert.equal(f.text(),edited(insert,stock,title))
      }
      // Distinct operations are still permitted within the same turn.
      const amend={old_string:'A100=33',new_string:'A100=34'}
      await f.ok(a,'edit',amend)
      assert.equal(f.text(),edited(insert,amend,stock,title))
      assert.equal(mutations.length,4)
    }finally{h.dispose();await h.ctx.fiber.dispose()}
  })
})

test('35 workflow preflight retries, cancellation and true re-entry have different outcomes',hostOptions,async t=>{
  await workflow(t,async({f,a,b,calls,mutations})=>{
    const entered=Promise.withResolvers(),hold=Promise.withResolvers()
    f.gate=async(exec,next)=>exec.name==='edit'&&exec.agent===a?{kind:'ask',reason:'确认修改'}:next()
    f.approve=async()=>'rejected'
    assert.ok((await f.run(a,'edit',insert)).isError)
    f.approve=async()=>{entered.resolve();return hold.promise}
    const first=f.run(a,'edit',insert)
    try{
      await Promise.race([entered.promise,first.then(r=>assert.fail(r.error?.message))])
      const reentry=await f.run(a,'edit',stock)
      assert.match(reentry.error?.message,/上一次文件操作尚未完成/)
      const controller=new AbortController()
      const waiter=f.run(b,'edit',stock,controller.signal)
      await until(()=>!!writerWaiting(f.db,calls[1].task.run))
      const duplicates=await Promise.all(Array.from({length:18},(_,i)=>i%2?f.run(a,'edit',insert):f.run(b,'edit',stock)))
      for(const duplicate of duplicates)assert.match(duplicate.error?.message,/正在等待或执行/)
      controller.abort()
      assert.ok((await waiter).isError)
      assert.equal(mutations.length,0)
    }finally{hold.resolve('allowed-once')}
    assert.equal((await first).isError,false)
    await f.ok(b,'edit',stock)
    assert.equal(f.text(),edited(insert,stock))
    assert.equal(mutations.length,2)
  })
})

test('35 workflow pending approval cannot be consumed by a different user instruction',hostOptions,async t=>{
  await workflow(t,async({f,lead,a,b,mutations})=>{
    f.gate=async(exec,next)=>exec.agent===lead&&exec.name==='edit'?{kind:'ask',reason:'确认修改'}:next()
    f.approve=async()=>{f.user('replacement','请先核对订单。');return 'allowed-once'}
    const old=await f.run(lead,'edit',insert)
    assert.match(old.error?.message,/请求已变化/)
    assert.equal(mutations.length,0)
    f.gate=undefined
    await f.ok(a,'edit',title)
    await f.ok(b,'edit',stock)
    for(const id of ['first','new']){
      f.user(id,'负责人再次登记一条相同明细')
      await f.ok(lead,'read')
      await f.ok(lead,'edit',insert)
      assert.match((await f.run(lead,'edit',insert)).error?.message,/重复执行/)
      await f.end('已追加。')
    }
    assert.equal(mutations.length,4)
    assert.equal(f.text(),edited(insert,insert,stock,title))
  })
})

test('35 workflow declined nested approval leaves the unsent proposal retryable',hostOptions,async t=>{
  await workflow(t,async({f,a,b,mutations})=>{
    await f.ok(a,'edit',insert)
    const draft={content:edited(stock)}
    let prompts=0
    f.gate=async(exec,next)=>exec.arguments.content===edited(insert,stock)?{kind:'ask',reason:'确认合并结果'}:next()
    f.approve=async()=>++prompts===1?'rejected':'allowed-once'
    assert.match((await f.run(b,'write',draft)).error?.message,/rejected/)
    assert.deepEqual(mutations,[edited(insert)])
    assert.equal(f.db.get('SELECT count(*) n FROM compact_actions WHERE confirmed=0').n,0)
    await f.ok(b,'write',draft)
    assert.equal(prompts,2)
    assert.deepEqual(mutations,[edited(insert),edited(insert,stock)])
    assert.match((await f.run(b,'write',draft)).error?.message,/重复执行/)
    assert.equal(prompts,2)
  })
})

test('35 identical merged body goes through both DSH approvals but has exactly one owner',hostOptions,async t=>{
  await workflow(t,async({f,a,b,mutations})=>{
    await f.ok(a,'edit',title)
    const draft={content:edited(title,stock)},asked=[]
    let prompts=0
    f.gate=async(exec,next)=>{
      if(exec.name!=='write')return next()
      asked.push(exec.arguments.content)
      return {kind:'ask',reason:'确认修改'}
    }
    f.approve=async()=>++prompts===2?'rejected':'allowed-once'
    assert.match((await f.run(b,'write',draft)).error?.message,/rejected/)
    assert.deepEqual(mutations,[edited(title)])
    await f.ok(b,'write',draft)
    assert.deepEqual(asked,Array(4).fill(draft.content))
    assert.match((await f.run(b,'write',draft)).error?.message,/重复执行/)
    assert.equal(prompts,4)
    assert.deepEqual(mutations,[edited(title),draft.content])
  })
})

test('35 workflow missing and externally invalidated receipts cannot authorize replays',hostOptions,async t=>{
  await workflow(t,async({f,a,b,mutations,finish})=>{
    await f.ok(b,'edit',stock)
    const end=f.hooks['tools/result']
    f.hooks['tools/result']=(exec,result)=>end(exec,exec.name==='edit'?{}:result)
    await f.ok(a,'edit',insert)
    f.hooks['tools/result']=end
    assert.match((await f.run(a,'edit',insert)).error?.message,/未确认/)
    assert.equal(mutations.length,2)
    writeFileSync(f.pathname,base.replace('标题=0','标题=外部更新'))
    await f.ok(b,'read')
    assert.match((await f.run(b,'edit',stock)).error?.message,/成功回执.*核对当前文件/)
    assert.equal(f.text(),base.replace('标题=0','标题=外部更新'))
    assert.equal(mutations.length,2)
    assert.ok((await finish()).every(status=>status!=='done'))
    return true
  })
})
