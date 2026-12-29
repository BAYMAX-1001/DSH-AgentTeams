import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {fixture} from './dispatch-fixture.mjs'
import {DshRuntime} from '../plugin/runtime.js'

const burst=(n,fn)=>Promise.allSettled(Array.from({length:n},fn))
const wins=rows=>rows.filter(r=>r.status==='fulfilled').length

function setup(t){
  const f=fixture(t)
  const wf=()=>f.room.group.workflow
  const plan=(sid,body)=>wf().act({session:sid,team:f.team,bindingId:f.room.workspace.route(sid).bindingId,confirmed:true,...body})
  const draft=(sid,member=f.a)=>plan(sid,{op:'draft',goal:'检查交付',tasks:[
    {id:'A',task:'检查订单记录',member},
    {id:'B',task:'总结记录',member:f.b,after:['A']}]})
  const start=(sid,w)=>plan(sid,{op:'confirm',...w,stepwise:false})
  const queued=async(sid,member)=>{
    const d=await draft(sid,member)
    const original=wf().wake
    wf().wake=async()=>{}
    try{await start(sid,d)}finally{wf().wake=original}
    return d.id
  }
  return {f,wf,plan,draft,start,queued}
}

test('a catalog request that never returns cannot strand unrelated recovery sessions',async t=>{
  const {f,wf,queued}=setup(t)
  await queued('main')
  await queued('other',f.b)
  const parked=Promise.withResolvers()
  const previous=f.room.runtime.catalog
  let calls=0,otherStarted
  f.room.runtime.catalog=async()=>++calls===1?parked.promise:f.models
  const recovered=wf().recover()
  try{
    for(let i=0;i<12&&!f.calls.length;i++)await tick()
    otherStarted=f.calls.length
  }finally{
    f.room.runtime.catalog=previous
    parked.resolve(f.models)
    await recovered
  }
  assert.equal(otherStarted,1)
  await f.pending(2)
  assert.equal(new Set(f.calls.map(c=>c.task.run)).size,2)
})

for(const layer of ['providers','models','info'])test('one stuck '+layer+' lookup expires for all waiting plans, stale results never win',async t=>{
  const pending=Promise.withResolvers()
  let stalled=true,calls=0
  const runtime=new DshRuntime({llm:{
    async listProviders(){calls++;return layer==='providers'&&stalled?pending.promise:[{id:'ok'},{id:'stale'}]},
    async listModels(id){return layer==='models'&&stalled&&id==='stale'?pending.promise:[{id:stalled?'old':'new'}]},
    async resolveModelInfo(id){return layer==='info'&&stalled&&id==='stale'?pending.promise:{}}
  }},{})
  t.mock.timers.enable({apis:['setTimeout']})
  let result
  const request=Promise.all(Array.from({length:128},()=>runtime.catalog())).then(rows=>{result=rows})
  await tick()
  assert.equal(calls,1)
  assert.equal(result,undefined)
  t.mock.timers.tick(9000)
  await tick()
  const expired=!!result
  stalled=false
  const next=runtime.catalog()
  pending.resolve(layer==='info'?{}:[{id:'stale'}])
  await request
  const fresh=await next
  assert.equal(expired,true,'catalog lookup is still hung')
  assert.equal(calls,2)
  assert.deepEqual(result.map(r=>r.map(m=>m.provider)),Array.from({length:128},()=>layer==='providers'?[]:['ok']))
  assert.deepEqual(fresh.map(r=>r.model),['new','new'])
})

test('uncancellable provider lookups cannot exhaust the catalog or accumulate probes indefinitely',async t=>{
  const stalled=Promise.withResolvers()
  let bad=0,healthy=0,hang=true
  const rt=new DshRuntime({llm:{
    async listProviders(){return [{id:'A'},{id:'B'}]},
    async listModels(id){
      if(id==='B'&&hang){bad++;return stalled.promise}
      healthy++
      return [{id:'enabled'}]
    },
    async resolveModelInfo(){return {}}
  }},{})
  t.mock.timers.enable({apis:['setTimeout']})
  for(let i=0;i<24;i++){
    const attempt=rt.catalog()
    await tick()
    t.mock.timers.tick(9000)
    assert.deepEqual((await attempt).map(m=>m.provider),['A'])
  }
  assert.equal(bad,2)
  assert.equal(healthy,24)
  hang=false
  stalled.resolve([{id:'no-longer-enabled'}])
  await tick()
  assert.equal(rt.catalogCalls.size,0)
  assert.deepEqual((await rt.catalog()).map(m=>m.model),['enabled','enabled'])
})

test('many sessions recover once per node, advancing only after their own delivery',async t=>{
  const {f,wf,queued}=setup(t),ids=[]
  const ws=f.ctx.workspaceRegistry.get()
  const count=process.env.WORKFLOW_PRESSURE==='1'?64:6
  while(ws.sessionIds.length<count){
    const id='session-'+ws.sessionIds.length
    const session={id,header:{...f.main.session.header,id},snapshotEvents:()=>[]}
    ws.sessionIds.push(id)
    f.ctx.agents.set(id,{...f.main,id,session})
    f.room.workspace.usePreset(session,f.team)
  }
  for(const sid of ws.sessionIds)ids.push(await queued(sid))
  const runtime=f.room.runtime
  const previous=runtime.catalog
  let reads=0
  const dsh=new DshRuntime({llm:{
    async listProviders(){reads++;return [{id:'test'}]},
    async listModels(){return f.models.map(m=>({id:m.model}))},
    async resolveModelInfo(){return {inputModalities:['image']}}
  }},{})
  runtime.catalog=()=>dsh.catalog()
  const start=performance.now()
  await Promise.all(Array.from({length:16},()=>wf().recover()))
  await f.pending(ids.length)
  const scans=reads
  assert.equal(scans,Math.ceil(count/32))
  assert.equal(wf().pendingCatalog.size,0)
  const rows=ids.map(id=>wf().runs(id))
  assert.ok(rows.every(rs=>rs.length===1&&rs[0].node==='A'))
  assert.equal(new Set(rows.map(rs=>rs[0].session)).size,count)
  runtime.catalog=previous
  const odd=rows.filter((_,i)=>i%2===1)
  await Promise.all(odd.map(([r])=>f.deliver(r,'结果 '+r.session)))
  await f.pending(count+odd.length)
  for(const [i,id] of ids.entries()){
    const runs=wf().runs(id)
    assert.deepEqual(runs.map(r=>r.node),i%2?['A','B']:['A'])
    if(i%2)assert.deepEqual(wf().step(runs[1].run).afterRuns,[rows[i][0].run])
  }
  t.diagnostic(JSON.stringify({sessions:count,recoveries:16,scans,requests:f.calls.length,ms:Math.round(performance.now()-start)}))
})

test('a paused plan cannot launch under a duplicate confirmation, resume burst or stale binding',async t=>{
  const {f,wf,draft,start,plan}=setup(t)
  const d=await draft('main')
  assert.equal(wins(await burst(128,()=>start('main',d))),1)
  await f.pending(1)
  const [a]=wf().runs(d.id),ctrl=f.room.group.control.work
  const hold=async op=>{
    const current=wf().read(d.id)
    const c=(await f.room.sessionInfo('main')).workControls.find(r=>r.anchor===current.anchor)
    return {session:'main',team:f.team,bindingId:current.binding,anchor:current.anchor,version:c.version,confirmed:true,op}
  }
  await ctrl.act(await hold('hold'))
  f.calls[0].output.resolve('真实交付')
  await tick()
  await Promise.all(Array.from({length:16},()=>wf().recover()))
  assert.equal(f.calls.length,1)
  const release=await hold('release')
  const action={op:'resumePending',id:d.id,version:wf().read(d.id).version,pendingOnly:true}
  assert.equal(wins(await burst(64,()=>plan('main',action))),0)
  await assert.rejects(ctrl.act({...release,bindingId:'obsolete'}))
  assert.equal(wins(await burst(64,()=>ctrl.act(release))),1)
  await f.wait(a)
  await f.pending(2)
  assert.deepEqual(wf().runs(d.id).map(r=>r.node),['A','B'])
})

test('a provider ignoring stop and returning success late cannot release downstream work',async t=>{
  const {f,wf,draft,start}=setup(t)
  const runtime=f.room.runtime,request=runtime.request
  const late=Promise.withResolvers()
  runtime.request=(task,member,prompt,image,signal,id)=>{
    const branch='side-'+task.id
    f.db.sql('INSERT OR IGNORE INTO links VALUES(?,?,?)',task.id,member.id,branch)
    const session={id:branch,header:{id:branch,origin:'side',parentSession:task.parentSession}}
    task.groupControl.sending(task,member,id,{session})
    task.groupControl.received(task.run,id,session,{type:'user/message',data:{source:{rpcId:id}}})
    f.calls.push({task})
    return late.promise.then(()=>({text:'迟到结果',model:member.model,provider:member.provider,sessionId:branch,tokens:1}))
  }
  const d=await draft('main')
  try{
    await start('main',d)
    await f.pending(1)
    const [a]=wf().runs(d.id)
    const stopped=await burst(32,()=>f.act(a,'stop'))
    assert.equal(wins(stopped),1)
    await wf().recover()
    assert.equal(f.calls.length,1)
    runtime.request=request
    late.resolve()
    await f.wait(a)
    await wf().recover()
    assert.deepEqual(wf().runs(d.id).map(r=>r.status),['interrupted'])
    assert.equal(f.db.get("SELECT count(*) n FROM stages WHERE run=? AND state='done'",a.run).n,0)
    assert.equal(f.calls.length,1)
  }finally{late.resolve()}
})

test('failed leg, independent completion, duplicate retry and old settlement never release the wrong edge',async t=>{
  const {f,wf,start,plan}=setup(t)
  const d=await plan('main',{op:'draft',goal:'验证多个独立任务',tasks:[
    {id:'A',task:'收集记录',member:f.a},
    {id:'B',task:'统计订单',member:f.b},
    {id:'C',task:'核对统计',member:f.b,after:['B']},
    {id:'D',task:'汇总两边结果',member:f.a,after:['A','C']}]})
  await start('main',d)
  await f.pending(2)
  const [a,b]=wf().runs(d.id)
  await f.deliver(a,new Error('temporary'))
  await f.deliver(b,'成功的独立分支')
  await f.pending(3)
  const c=wf().runs(d.id).at(-1)
  assert.equal(c.node,'C')
  await f.deliver(c,'核对完成')
  assert.equal(wf().runs(d.id).length,3)
  const retries=await burst(32,()=>f.act(a,'retry'))
  assert.equal(wins(retries),1)
  await f.pending(4)
  const corrected=wf().runs(d.id).at(-1)
  assert.equal(corrected.node,'A')
  await Promise.all(Array.from({length:128},()=>wf().settle(a.run)))
  assert.equal(f.calls.length,4)
  await f.deliver(corrected,'重试成功')
  await f.pending(5)
  const merged=wf().runs(d.id).at(-1)
  assert.equal(merged.node,'D')
  assert.deepEqual(wf().step(merged.run).afterRuns,[corrected.run,c.run])
  await f.deliver(merged,'完整报告')
  await f.restart()
  await wf().recover()
  assert.equal(f.calls.length,5)
  assert.equal(wf().read(d.id).state,'done')
})

test('a provider re-registration under the same id clears hung probes and rejects stale results',async t=>{
  const hooks={},pending=Promise.withResolvers()
  let online=false
  const runtime=new DshRuntime({on:(event,fn)=>{hooks[event]=fn},llm:{
    listProviders:()=>[{id:'test'}],
    listModels:()=>online?[{id:'current'}]:pending.promise,
    resolveModelInfo:async()=>({})
  }},{})
  t.mock.timers.enable({apis:['setTimeout']})
  const request=runtime.catalog()
  await tick()
  t.mock.timers.tick(4000)
  assert.deepEqual(await request,[])
  const old=runtime.catalog()
  await tick()
  online=true
  hooks['llm/adapters-updated']?.()
  const fresh=runtime.catalog()
  pending.resolve([{id:'expired'}])
  assert.deepEqual(await old,[])
  assert.deepEqual((await fresh).map(m=>m.model),['current'])
  assert.equal(runtime.catalogCalls.size,0)
})
