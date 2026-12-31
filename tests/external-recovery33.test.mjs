import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {fixture} from './dispatch-fixture.mjs'
import {ExternalWorkflows} from '../plugin/external-workflows.js'
import {toolEvents} from '../plugin/task-evidence.js'

// Only the deterministic guest and member model are simulated. Keep the real
// session checks, GroupWorkflow, approvals, file evidence and SQLite restarts.
const text='使用「核对」工作流，检查订单'
const steps=[{id:'A',member:'甲',task:'核对订单'},{id:'B',member:'乙',task:'复核订单'}]
const source='return await agent({id:"A",member:"甲",task:"核对订单"})'
async function setup(t,{execute,limit=2,...opts}={}){
  let service
  t.after(async()=>{await service?.close()})
  const f=fixture(t,opts)
  const history=[]
  function open(){
    const group=f.room.group
    service=group.external=new ExternalWorkflows(group,{engine:{get:()=>({})},execute:async packet=>{
      const {receipts}=packet
      history.push(receipts.map(({id,result})=>[id,result]))
      if(execute)await execute(packet)
      if(receipts.length===limit)return {requests:[],value:receipts.map(r=>r.result).join(' / ')}
      return {requests:[steps[receipts.length]],value:null}
    }})
    // Trigger inspections explicitly, never by wall clock.
    service.arm=()=>{}
  }
  open()
  const scope=(session='main')=>({session,team:f.team,bindingId:f.room.workspace.route(session).bindingId})
  const act=(op,p={},sid)=>service.act({...scope(sid),op,...p})
  const saved=(await act('save',{name:'核对',source})).item
  const enabled=(await act('toggle',{...saved,enabled:true})).item
  const command=(sid='main',requestId='example')=>act('command',{text,requestId},sid)
  const drain=async()=>{
    while(service.active.size)await Promise.all([...service.active.values()].map(job=>job.job))
    await tick()
  }
  const poll=async()=>{
    for(let i=0;i<4;i++)service.recover()
    await drain()
  }
  const reopen=async options=>{
    await service.close()
    await f.restart(options)
    open()
    await f.room.group.workflow.recover()
    await poll()
  }
  const get=id=>f.db.get('SELECT * FROM group_external_runs WHERE id=?',id)
  const rows=id=>f.room.group.workflow.runs(get(id).planId)
  const waves=id=>f.db.all('SELECT * FROM group_external_waves WHERE run=? ORDER BY phase',id)
  const submit=async()=>{
    const {run}=await command()
    await drain()
    return run
  }
  return {f,history,enabled,scope,act,command,submit,drain,poll,reopen,get,rows,waves}
}

test('external workflow retries the same request once and reconstructs completed waves across restarts',async t=>{
  const {f,history,act,command,drain,reopen,get,rows,waves}=await setup(t)
  const commands=await Promise.all(Array.from({length:32},()=>command()))
  const run=commands[0].run
  assert.ok(run&&commands.every(response=>response.matched&&response.run===run))
  await drain()
  assert.equal(get(run).status,'running',get(run).message)
  const [a]=rows(run)
  assert.equal(a.member,f.a)
  await f.pending(1)
  await f.deliver(a,'已核对一共七单')
  await reopen()
  await f.pending(2)
  const [b]=rows(run)
  assert.equal(b.member,f.b)
  assert.deepEqual(history,[[],[['A','已核对一共七单']]])
  assert.equal(waves(run).length,2)
  assert.equal((await command()).run,run)
  await assert.rejects(act('command',{text:text+'及价格',requestId:'example'}),/同一请求/)
  await f.deliver(b,'复核通过')
  await reopen()
  assert.equal(get(run).status,'done',get(run).message)
  assert.equal(get(run).message,'已核对一共七单 / 复核通过')
  await reopen()
  assert.equal((await command()).run,run)
  await drain()
  assert.deepEqual(f.calls.map(c=>c.task.run),[a.run,b.run])
  assert.equal(history.length,3)
})

test('external plan in confirm mode stays a draft through repeated resume and restart',async t=>{
  const {f,submit,drain,act,reopen,get,rows,scope,waves}=await setup(t,{dispatchMode:'confirm'})
  const run=await submit()
  const {planId}=get(run)
  assert.equal(get(run).status,'waiting',get(run).message)
  await reopen()
  await Promise.all(Array.from({length:20},()=>act('resume',{run})))
  await drain()
  assert.equal(f.calls.length,0)
  assert.equal(waves(run).length,1)
  const wf=f.room.group.workflow
  const version=wf.read(planId).version
  const body={...scope(),id:planId,op:'confirm',confirmed:true,version,stepwise:false}
  const clicks=await Promise.allSettled(Array.from({length:12},()=>wf.act(body)))
  assert.equal(clicks.filter(r=>r.status==='fulfilled').length,1)
  await f.pending(1)
  await f.deliver(rows(run)[0],'第一步已完成')
  await reopen()
  assert.equal(get(run).status,'waiting',get(run).message)
  assert.notEqual(get(run).planId,planId)
  assert.equal(f.calls.length,1)
  assert.equal(waves(run).length,2)
})

test('external workflow inherits both member approvals and never consumes a pending delivery',async t=>{
  const {f,history,submit,poll,reopen,get,rows,waves}=await setup(t,{approval:true,limit:1})
  const run=await submit()
  const [a]=rows(run)
  assert.equal((await f.wait(a)).waiting.slot,'plan')
  await reopen()
  assert.equal((await f.wait(a)).waiting.slot,'plan')
  assert.equal(f.calls.length,0)
  f.flow.approve(a.thread,a.run,'plan',true)
  await f.pending(1)
  assert.equal((await f.deliver(a,'审核结果')).waiting.slot,'final')
  await reopen()
  assert.equal(history.length,1)
  assert.equal(waves(run)[0].receipts,null)
  assert.equal((await f.wait(a)).waiting.slot,'final')
  f.flow.approve(a.thread,a.run,'final',true)
  await f.wait(a)
  await poll()
  assert.equal(get(run).status,'done',get(run).message)
  assert.equal(get(run).message,'审核结果')
  assert.equal(f.calls.length,1)
})

test('one team may reuse a request id in two conversations without sharing runs or controls',async t=>{
  const {f,command,act,drain,poll,get,rows}=await setup(t,{limit:1})
  const [{run:a},{run:b}]=await Promise.all([command(),command('other')])
  assert.notEqual(a,b)
  await drain()
  await f.pending(2)
  assert.deepEqual((await act('list')).runs.map(r=>r.id),[a])
  assert.deepEqual((await act('list',{},'other')).runs.map(r=>r.id),[b])
  await assert.rejects(act('stop',{run:b}))
  await assert.rejects(act('resume',{run:a},'other'))
  const [ra]=rows(a),[rb]=rows(b)
  assert.notEqual(ra.run,rb.run)
  assert.equal(ra.session,'main')
  assert.equal(rb.session,'other')
  await f.deliver(rb,'分会话执行结果')
  await f.deliver(ra,'主会话执行结果')
  await poll()
  assert.equal(get(a).message,'主会话执行结果')
  assert.equal(get(b).message,'分会话执行结果')
})

for(const op of ['stop','toggle','save','remove']){
  test('a delayed script cannot launch work after '+op,async t=>{
    const held=Promise.withResolvers(),entered=Promise.withResolvers()
    const {f,command,act,drain,reopen,get,enabled,waves}=await setup(t,{execute:async()=>{
      entered.resolve()
      await held.promise
    }})
    const {run}=await command()
    try{
      await entered.promise
      if(op==='stop')await act(op,{run})
      else await act(op,{id:enabled.id,version:enabled.version,enabled:false,name:enabled.name,source:'return 42'})
    }finally{held.resolve()}
    await drain()
    await reopen()
    assert.ok(['failed','stopped'].includes(get(run).status))
    await assert.rejects(act('resume',{run}))
    assert.equal(waves(run).length,0)
    assert.equal(f.calls.length,0)
    assert.equal(f.db.get('SELECT count(*) n FROM group_workflows').n,0)
  })
}

test('a failed wave insert rolls back the plan and leaves the prior receipt resumable once',async t=>{
  const {f,submit,rows,poll,get,waves,act,drain}=await setup(t)
  const run=await submit()
  await f.pending(1)
  const [a]=rows(run)
  await f.deliver(a,'待交叉核对')
  f.db.db.exec("CREATE TEMP TRIGGER fail_wave BEFORE INSERT ON group_external_waves BEGIN SELECT RAISE(ABORT,'failed wave'); END")
  await poll()
  assert.equal(get(run).status,'failed')
  assert.equal(waves(run).length,1)
  assert.ok(waves(run)[0].receipts)
  assert.equal(f.db.get('SELECT count(*) n FROM group_workflows').n,1)
  assert.equal(f.calls.length,1)
  f.db.db.exec('DROP TRIGGER fail_wave')
  await Promise.all(Array.from({length:24},()=>act('resume',{run})))
  await drain()
  await f.pending(2)
  const [b]=rows(run)
  assert.equal(b.member,f.b)
  assert.equal(waves(run).length,2)
  await f.deliver(b,'已复核')
  await poll()
  assert.equal(get(run).status,'done')
  assert.deepEqual(f.calls.map(c=>c.task.run),[a.run,b.run])
})

test('an external plan with an interrupted file operation cannot replay the write or start its successor',async t=>{
  const {f,submit,rows,reopen,get,waves,act,drain}=await setup(t,{separateWorkspace:true})
  const run=await submit()
  await f.pending(1)
  const [a]=rows(run)
  toolEvents(f.db).begin({name:'write',arguments:{file_path:'orders.txt'}},
    {project:{kind:'team'},run:a.run,thread:a.thread,agent:f.a},null,'orders.txt')
  for(let i=0;i<2;i++){
    await reopen()
    await act('resume',{run})
    await drain()
    assert.equal(get(run).status,'waiting',get(run).message)
    assert.equal(rows(run)[0].status,'interrupted')
    assert.equal(waves(run)[0].receipts,null)
    assert.equal(f.db.get('SELECT count(*) n FROM workspace_tool_events WHERE run=?',a.run).n,1)
  }
  assert.deepEqual(f.calls.map(c=>c.task.run),[a.run])
})

test('a changed delivery invalidates any computation pending after the receipt was sampled',async t=>{
  const entered=Promise.withResolvers(),held=Promise.withResolvers()
  const {f,submit,rows,poll,get,waves,reopen}=await setup(t,{execute:async({receipts})=>{
    if(receipts.length){
      entered.resolve(receipts[0])
      await held.promise
    }
  }})
  const run=await submit()
  await f.pending(1)
  await f.deliver(rows(run)[0],'初版交付数据')
  const advancing=poll()
  try{
    const first=await entered.promise
    assert.equal(first.result,'初版交付数据')
    assert.equal(f.db.sql("UPDATE messages SET data=json_set(data,'$.text','已修正') WHERE seq=?",first.seq).changes,1)
  }finally{held.resolve()}
  await advancing
  await reopen()
  assert.equal(get(run).status,'failed')
  assert.equal(waves(run).length,1)
  assert.equal(f.calls.length,1)
})

test('dormant main session restarts after first delivery without losing the original member or scope',async t=>{
  const {f,submit,rows,reopen,get,poll}=await setup(t)
  const run=await submit()
  await f.pending(1)
  const [a]=rows(run)
  await f.deliver(a,'第一轮已核对')
  await reopen({dormant:true})
  assert.equal(get(run).status,'running',get(run).message)
  await f.pending(2)
  const [b]=rows(run)
  assert.equal(b.member,f.b)
  assert.equal(b.session,'main')
  assert.deepEqual(f.restores,['main'])
  await f.deliver(b,'第二轮已核对')
  await poll()
  assert.equal(get(run).status,'done',get(run).message)
  assert.deepEqual(f.calls.map(c=>c.task.run),[a.run,b.run])
})

test('revoking a delegation grant while the guest computes blocks the next external wave',async t=>{
  const entered=Promise.withResolvers(),held=Promise.withResolvers()
  const {f,scope,submit,rows,poll,get,waves,reopen}=await setup(t,{execute:async({receipts})=>{
    if(receipts.length){
      entered.resolve()
      await held.promise
    }
  }})
  const leader=f.db.profiles().find(m=>m.id===f.leader)
  f.db.save({...leader,policy:'read',allowDelegate:false},f.models)
  const binding=scope().bindingId
  const grant=on=>f.db.tx(()=>f.db.setSessionGrant('main',binding,f.db.snapshot(f.team),on))
  grant(true)
  const run=await submit()
  await f.pending(1)
  await f.deliver(rows(run)[0],'已交付')
  const advancing=poll()
  try{
    await entered.promise
    grant(false)
  }finally{held.resolve()}
  await advancing
  await reopen()
  assert.equal(get(run).status,'failed',get(run).message)
  assert.equal(waves(run).length,1)
  assert.equal(f.calls.length,1)
})

test('completed plan under stepwise review cannot advance a workflow until the user accepts the delivery',async t=>{
  const {f,submit,rows,reopen,get,waves,scope,poll}=await setup(t,{dispatchMode:'confirm'})
  const run=await submit()
  const id=get(run).planId
  const workflow=()=>f.room.group.workflow
  const action=(op,p)=>workflow().act({...scope(),confirmed:true,op,id,...p})
  await action('confirm',{version:workflow().read(id).version,stepwise:true})
  await f.pending(1)
  await f.deliver(rows(run)[0],'交付一')
  await reopen()
  assert.equal(get(run).status,'waiting',get(run).message)
  assert.equal(waves(run)[0].receipts,null)
  const read=async()=>(await f.room.sessionInfo('main')).workflows.find(w=>w.id===id)
  const {version,focus:{phase,revision,stamp}}=await read()
  await assert.rejects(action('acceptStep',{version,phase,revision,stamp:'stale',afterAccept:'finish'}))
  await poll()
  assert.equal(waves(run).length,1)
  await action('acceptStep',{version,phase,revision,stamp,afterAccept:'finish'})
  await reopen()
  assert.equal((await read()).focus.notice,'已归档')
  assert.equal(waves(run).length,2)
  assert.ok(waves(run)[0].receipts)
  assert.equal(workflow().read(get(run).planId).state,'draft')
  assert.equal(f.calls.length,1)
})

test('external workflow discard and resume cannot recreate a declined plan',async t=>{
  const {f,submit,reopen,get,waves,scope,act,drain}=await setup(t,{dispatchMode:'confirm'})
  const run=await submit()
  const id=get(run).planId,wf=f.room.group.workflow
  await wf.act({...scope(),op:'discard',id,version:wf.read(id).version,confirmed:true})
  await reopen()
  assert.equal(get(run).status,'failed')
  assert.match(get(run).message,/撤销/)
  await act('resume',{run})
  await drain()
  assert.equal(get(run).status,'failed')
  assert.equal(waves(run).length,1)
  assert.equal(f.calls.length,0)
})
