import test from 'node:test'
import assert from 'node:assert/strict'
import {renameSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {item} from './dispatch-fixture.mjs'
import {hostOptions,mergeHost} from './merge-host-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {installPolicy} from '../plugin/policy.js'
import {planContinuations144,continueAction144} from '../frontend/composer/continue-plan.mjs'

const file='src/orders.js',other='src/other.txt'
async function restart(f){
  await f.restart()
  installPolicy(f.ctx,f.db,f.flow.health)
  await f.room.group.plan.recover()
}
async function plan(f,owner,sid='main'){
  const flow=body=>f.room.group.workflow.act({session:sid,team:f.team,bindingId:f.room.workspace.route(sid).bindingId,
    confirmed:true,...body})
  const draft=await flow({op:'draft',goal:'核对订单',tasks:[
    {id:'A',task:'更新订单',member:f.b,writeScopes:[file]},
    {id:'B',task:'复核',member:f.a,after:['A']}]})
  await flow({...draft,op:'confirm',stepwise:false})
  const check=async extra=>{
    const choice=planContinuations144(await f.room.sessionInfo(sid)).find(x=>x.w.id===draft.id)
    assert.equal(choice?.kind,'pending')
    return flow({...continueAction144(choice).body,fileRecovery:true,...extra})
  }
  const nodes=()=>f.room.group.workflow.runs(draft.id).map(r=>r.node)
  const started=async n=>{
    await f.pending(n)
    assert.deepEqual(nodes(),['A'])
    assert.equal(f.calls.filter(c=>c.task.run===owner.run).length,1)
    assert.equal(f.db.detail(owner.thread).status,'interrupted')
  }
  const approve=r=>check({fileInspect:r.inspectToken,fileApproval:r.token})
  return {check,approve,started,nodes}
}
async function cross(t){
  const f=await mergeHost(t,{base:'before\n'})
  const route=f.room.group.current('other')
  f.db.tx(()=>saveBinding(f.room,route,{path:f.repo,confirmed:true,scope:'session',
    locationVersion:locations(f.room,route).locationVersion}))
  const [owner]=await f.send([item('修改 '+file)])
  await f.pending(1)
  const actor=f.agent(owner)
  await f.ok(actor,'read')
  await f.ok(actor,'edit',{old_string:'before',new_string:'after'})
  await f.ok(actor,'write',{file_path:join(f.repo,other),content:'other'})
  f.db.sql('DELETE FROM workspace_write_proofs WHERE event IN (SELECT id FROM workspace_tool_events WHERE run=?)',owner.run)
  const pending=await plan(f,owner,'other')
  await restart(f)
  return {f,owner,...pending}
}
test('authorized cross-session recovery is opt-in, scoped to the approved file and bound to both versions',hostOptions,async t=>{
  const {f,owner,check,approve,nodes,started}=await cross(t)
  assert.equal((await check({fileRecovery:false})).fileBlock.sources,undefined)
  const {fileBlock:b}=await check()
  assert.equal(b.sameSession,false)
  assert.equal(b.canInspect,true)
  assert.equal(b.sources[0].session,'main')
  assert.equal(b.sources[0].run,owner.run)
  assert.deepEqual(b.sources[0].required.sort(),[file,other])
  await assert.rejects(check({fileRecovery:false,fileInspect:b.inspectToken}))
  const {fileReview:r}=await check({fileInspect:b.inspectToken})
  assert.deepEqual(r.paths,[file])
  assert.deepEqual(r.sources[0].checked.sort(),[file,other])
  writeFileSync(join(f.repo,other),'new')
  const {fileBlock:changed}=await approve(r)
  assert.notEqual(changed.inspectToken,b.inspectToken)
  assert.deepEqual(nodes(),[])
  const result=await check({fileInspect:changed.inspectToken})
  await approve(result.fileReview)
  await started(2)
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_releases').n,1)
  assert.equal(f.text(),'after\n')
})
test('moved files remain missing, no replacement file is guessed or recreated',hostOptions,async t=>{
  const {f,check,approve,started}=await cross(t)
  renameSync(f.pathname,f.pathname+'.new')
  const {fileBlock:b}=await check()
  const {fileReview:r}=await check({fileInspect:b.inspectToken})
  assert.deepEqual(r.sources[0].missing,[file])
  assert.deepEqual(r.sources[0].checked,[other])
  await approve(r)
  await started(2)
  assert.throws(()=>f.text(),{code:'ENOENT'})
})
async function orphan(t,text){
  const f=await mergeHost(t,{base:'before\nunchanged\n'})
  const [owner]=await f.send([item('修改 '+file)])
  await f.pending(1)
  const actor=f.agent(owner)
  await f.ok(actor,'read')
  // Crash after a native tool begins, before tools/result arrives.
  const exec={agent:actor,name:'edit',callId:'pending',signal:new AbortController().signal,
    arguments:{file_path:f.pathname,old_string:'before',new_string:'after'}}
  const gate=await f.hooks['tools/pre-execute'](exec,async()=>({kind:'allow'}))
  assert.equal(gate.kind,'allow')
  assert.equal(f.hooks.guard(exec),undefined)
  writeFileSync(f.pathname,text)
  const pending=await plan(f,owner)
  await restart(f)
  const checks=()=>f.db.get('SELECT count(*) n FROM group_writer_checks WHERE run=?',owner.run).n
  assert.equal(checks(),1)
  return {f,owner,checks,...pending}
}
for(const mode of ['partial','truncated','failed','full'])test('orphan readback '+mode,hostOptions,async t=>{
  const {f,check,checks,started,nodes}=await orphan(t,(mode==='truncated'?'x'.repeat(6000):'')+'after\nunchanged\n')
  assert.equal((await check()).fileBlock.code,'readback')
  const result=await f.run(f.main,'read',mode==='partial'?{offset:2,limit:1}:mode==='failed'?{offset:999}:{})
  assert.equal(!!result.isError,mode==='failed')
  if(mode==='truncated')assert.equal(result.meta.lines[0].text.includes('after'),false)
  if(mode==='full'){
    await started(2)
    assert.equal(checks(),0)
  }else{
    await delay(120)
    assert.equal(checks(),1)
    assert.deepEqual(nodes(),[])
  }
})
test('explicitly checking a missing write receipt never schedules a job without confirmation',hostOptions,async t=>{
  const {check,checks,approve,started,nodes}=await orphan(t,'after\nunchanged\n')
  const {fileBlock:b}=await check()
  assert.equal(b.canInspect,true)
  const {fileReview:r}=await check({fileInspect:b.inspectToken})
  assert.equal(checks(),1)
  assert.deepEqual(nodes(),[])
  await approve(r)
  await started(2)
  assert.equal(checks(),0)
})
test('a real overlapping edit needs separate conflict inspection and confirmation',hostOptions,async t=>{
  const f=await mergeHost(t,{base:'before\nunchanged\n'})
  const jobs=await f.send(['甲','乙'].map(member=>({member,task:'修改 '+file,writeScopes:[file]})))
  await f.pending(2)
  const [a,b]=jobs.map(f.agent)
  await Promise.all([f.ok(a,'read'),f.ok(b,'read')])
  await f.ok(a,'edit',{old_string:'before',new_string:'first'})
  assert.ok((await f.run(b,'edit',{old_string:'before',new_string:'second'})).isError)
  await f.deliver(jobs[0],'完成交付')
  await restart(f)
  const {check,approve,nodes,started}=await plan(f,jobs[1])
  const {fileBlock:first}=await check()
  assert.equal(first.code,'conflict')
  assert.equal(first.canInspect,true)
  writeFileSync(f.pathname,'first + correction\nunchanged\n')
  const {fileBlock:next}=await check({fileInspect:first.inspectToken})
  assert.notEqual(next.inspectToken,first.inspectToken)
  const {fileReview:r}=await check({fileInspect:next.inspectToken})
  assert.deepEqual(r.sources[0].conflicts,[file])
  assert.deepEqual(nodes(),[])
  await approve(r)
  await started(3)
  assert.equal(f.text(),'first + correction\nunchanged\n')
})

test('a changed source route or revoked read policy cannot expose the source or approve a stale check',hostOptions,async t=>{
  const {f,check,owner,approve,nodes}=await cross(t)
  const {fileBlock:b}=await check()
  const {fileReview:r}=await check({fileInspect:b.inspectToken})
  assert.equal(r.sources[0].session,'main')
  const route=f.room.workspace.route.bind(f.room.workspace)
  const deny=async()=>{
    const {fileBlock:blocked}=await approve(r)
    assert.equal(blocked.code,'access')
    assert.equal(blocked.sources,undefined)
    assert.deepEqual(blocked.owners,[])
    assert.deepEqual(blocked.paths,[])
    assert.equal(JSON.stringify(blocked).includes(owner.run),false)
    assert.equal(JSON.stringify(blocked).includes(other),false)
    assert.equal(f.db.get('SELECT count(*) n FROM group_writer_releases').n,0)
    assert.deepEqual(nodes(),[])
  }
  for(const change of [{workspaceId:'elsewhere'},{archived:true},{denied:'失效'},{active:false}]){
    f.room.workspace.route=sid=>sid==='main'?{...route(sid),...change}:route(sid)
    await deny()
  }
  f.room.workspace.route=route
  const snapshot=f.db.snapshot.bind(f.db)
  f.db.snapshot=(id,sid,...rest)=>{
    const snap=snapshot(id,sid,...rest)
    if(sid!=='main')return snap
    return {...snap,agents:snap.agents.map(a=>a.id===snap.leader?{...a,policy:'none'}:a)}
  }
  await deny()
  f.db.snapshot=snapshot
  assert.equal((await check()).fileBlock.canInspect,true)
})

for(const legacy of [true,false])test('an optional declared file was never created, legacy = '+legacy,hostOptions,async t=>{
  const f=await mergeHost(t,{base:'before\n'})
  const [owner]=await f.send([{member:'甲',task:'修改 '+file+' 和 '+other}])
  await f.pending(1)
  const actor=f.agent(owner)
  await f.ok(actor,'read')
  if(legacy){
    await f.ok(actor,'edit',{old_string:'before',new_string:'after'})
    f.db.sql('DELETE FROM workspace_write_proofs WHERE event IN (SELECT id FROM workspace_tool_events WHERE run=?)',owner.run)
  }else assert.ok((await f.run(actor,'edit',{old_string:'not there',new_string:'after'})).isError)
  await restart(f)
  const {check,approve,started,nodes}=await plan(f,owner)
  await f.ok(f.main,'read')
  const {fileBlock:b}=await check()
  assert.deepEqual(b.sources[0].checked,[file])
  assert.deepEqual(b.sources[0].required,[other])
  assert.deepEqual(b.sources[0].missing,[other])
  const {fileReview:r}=await check({fileInspect:b.inspectToken})
  assert.deepEqual(r.paths,[file])
  assert.deepEqual(nodes(),[])
  await approve(r)
  await started(2)
  assert.equal(f.text(),legacy?'after\n':'before\n')
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_releases').n,1)
})

test('missing, incomplete, sparse and forged line metadata never clear an orphan marker',hostOptions,async t=>{
  const {f,checks,nodes}=await orphan(t,'after\nunchanged\n')
  const second={number:2,text:'unchanged'}
  for(const meta of [null,{offset:1,totalLines:0,lines:[]},{offset:1,totalLines:2,lines:[,second]},
    {offset:1,totalLines:2,lines:[{number:1,text:'before'},second]}]){
    const exec={agent:f.main,name:'read',arguments:{file_path:f.pathname}}
    assert.equal(f.hooks.guard(exec),undefined)
    f.hooks['tools/result'](exec,{isError:false,meta})
    assert.equal(checks(),1)
  }
  assert.deepEqual(nodes(),[])
})
