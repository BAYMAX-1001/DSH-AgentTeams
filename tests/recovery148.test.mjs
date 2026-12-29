import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture,item} from './dispatch-fixture.mjs'
import {hostOptions,mergeHost} from './merge-host-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {installPolicy} from '../plugin/policy.js'
import {planContinuations144,continueAction144} from '../frontend/composer/continue-plan.mjs'

const file='src/orders.js'
function bind(f,sid){
  const route=f.room.group.current(sid)
  f.db.tx(()=>saveBinding(f.room,route,{path:f.repo,confirmed:true,scope:'session',
    locationVersion:locations(f.room,route).locationVersion}))
}
async function restart(f){
  await f.restart()
  installPolicy(f.ctx,f.db,f.flow.health)
  await f.room.group.plan.recover()
}
async function waitingPlan(f,owner,sid='main'){
  const flow=body=>f.room.group.workflow.act({session:sid,team:f.team,bindingId:f.room.workspace.route(sid).bindingId,
    confirmed:true,...body})
  const draft=await flow({op:'draft',goal:'核对订单',tasks:[
    {id:'A',task:'更新订单',member:f.b,writeScopes:[file]},
    {id:'B',task:'复核',member:f.a,after:['A']}]})
  await flow({...draft,op:'confirm',stepwise:false})
  const command=async()=>{
    const choice=planContinuations144(await f.room.sessionInfo(sid)).find(x=>x.w.id===draft.id)
    assert.equal(choice?.kind,'pending')
    return continueAction144(choice).body
  }
  const check=async fileApproval=>flow({...await command(),fileApproval})
  const started=async()=>{
    await f.pending(2)
    assert.deepEqual(f.room.group.workflow.runs(draft.id).map(r=>r.node),['A'])
    assert.equal(f.calls.filter(c=>c.task.run===owner.run).length,1)
    assert.equal(f.db.detail(owner.thread).status,'interrupted')
  }
  return {flow,command,check,started}
}

// A ledger far beyond the old 512-event cut-off. Do not let a successful
// prefix hide an unfinished operation or authorize a stale preview.
async function history(t,count){
  const f=fixture(t)
  f.repo=join(f.path,'repo')
  mkdirSync(join(f.repo,'src'),{recursive:true})
  writeFileSync(join(f.repo,file),'before')
  bind(f,'main')
  const owner=await f.room.sessionPost('main',{text:'@甲 修改 '+file})
  await f.pending(1)
  const {request}=f.db.get('SELECT request FROM group_deliveries WHERE run=?',owner.run)
  f.db.sql(`WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<?)
    INSERT INTO workspace_tool_events(run,agent,slot,request,path,name,state,started,ended)
    SELECT ?,?,'legacy',?,'','read','done',n,n+1 FROM seq`,count,owner.run,f.a,request)
  f.db.sql("INSERT INTO workspace_delivery_operations SELECT id,'read' FROM workspace_tool_events WHERE run=?",owner.run)
  await restart(f)
  return {f,owner,...await waitingPlan(f,owner)}
}

for(const count of [513,1024,10000])test('interrupted read-only ledger recovers once with '+count+' receipts',async t=>{
  const {f,check,started}=await history(t,count)
  const before=performance.now()
  const response=await check()
  t.diagnostic('recheck '+count+' tools in '+Math.round(performance.now()-before)+' ms')
  assert.equal(response.fileReview,undefined)
  assert.equal(response.fileBlock,undefined)
  await started()
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_retired').n,1)
})

test('late unfinished tool blocks, changed earlier evidence invalidates review, repeated clicks start only one node',async t=>{
  const {f,owner,flow,command,check,started}=await history(t,2049)
  const last=f.db.get('SELECT max(id) id FROM workspace_tool_events WHERE run=?',owner.run)
  f.db.sql("UPDATE workspace_tool_events SET name='pwsh',state='running',ended=NULL WHERE id=?",last.id)
  assert.equal((await check()).fileBlock.code,'operation')
  assert.equal(f.calls.length,1)
  f.db.sql("UPDATE workspace_tool_events SET state='done',ended=started+1 WHERE id=?",last.id)
  const first=(await check()).fileReview
  assert.equal(first.actions,1)
  f.db.sql('UPDATE workspace_tool_events SET ended=ended+1 WHERE run=? AND started=200',owner.run)
  const second=(await check(first.token)).fileReview
  assert.ok(second.token&&second.token!==first.token)
  const confirm={...await command(),fileApproval:second.token}
  await Promise.allSettled(Array.from({length:64},()=>flow(confirm)))
  await started()
})

test('an orphaned running write without its original marker cannot be released by an unrelated read or a click',async t=>{
  const {f,owner,check}=await history(t,513)
  const {id}=f.db.get('SELECT max(id) id FROM workspace_tool_events WHERE run=?',owner.run)
  f.db.sql("UPDATE workspace_tool_events SET name='edit',state='running',ended=NULL WHERE id=?",id)
  f.db.sql('INSERT INTO workspace_local_file_actions VALUES(?)',id)
  const exec={agent:f.main,name:'read',arguments:{file_path:join(f.repo,file)}}
  assert.equal(f.hooks.guard(exec),undefined)
  f.hooks['tools/result'](exec,{isError:false})
  assert.equal((await check()).fileBlock.code,'receipt')
  assert.equal(f.calls.length,1)
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_retired').n,0)
})

// Use the installed DSH file tools and pipeline. Remove the new proof to
// reproduce 0.144.7, where bound-repository writes had no target digest.
async function oldWrite(t,kind,other=false){
  const f=await mergeHost(t,{base:'before\n'})
  if(other)bind(f,'other')
  const [owner]=await f.send([item('修改 '+file)])
  await f.pending(1)
  const member=f.agent(owner)
  await f.ok(member,'read')
  if(kind==='read-error')assert.equal((await f.run(member,'read',{file_path:join(f.repo,'missing.js')})).isError,true)
  else if(kind==='edit-error')assert.equal((await f.run(member,'edit',{old_string:'missing',new_string:'after'})).isError,true)
  else{
    if(kind==='edit')await f.ok(member,'edit',{old_string:'before',new_string:'after'})
    else await f.ok(member,'write',{content:'after\n'})
    if(kind==='two')await f.ok(member,'write',{file_path:join(f.repo,'src/other.txt'),content:'other'})
    f.db.sql('DELETE FROM workspace_write_proofs WHERE event IN (SELECT id FROM workspace_tool_events WHERE run=?)',owner.run)
  }
  // With the native merge bridge, live same-session writers can already
  // run in parallel. Only a different session is blocked before restart.
  const plan=other&&await waitingPlan(f,owner,'other')
  await restart(f)
  return {f,owner,...(plan||await waitingPlan(f,owner))}
}

for(const kind of ['edit','write','edit-error'])test('legacy '+kind+' needs stable original-team read and explicit confirmation',hostOptions,async t=>{
  const {f,owner,check,started}=await oldWrite(t,kind)
  const {fileBlock}=await check()
  assert.equal(fileBlock.code,'readback')
  assert.deepEqual(fileBlock.paths,[file])
  assert.deepEqual(fileBlock.owners,[owner.run])
  assert.equal(f.calls.length,1)
  await f.ok(f.main,'read')
  assert.equal(f.calls.length,1)
  const review=(await check()).fileReview
  assert.equal(review.actions,1)
  assert.equal(f.calls.length,1)
  await check(review.token)
  await started()
  assert.equal(f.text(),kind==='edit-error'?'before\n':'after\n')
})

test('canonical readback can reconcile a legacy claim recorded under another spelling',hostOptions,async t=>{
  const {f,owner,check,started}=await oldWrite(t,'edit')
  f.db.sql('UPDATE group_writer_claims SET paths=? WHERE run=?',JSON.stringify(['src/./orders.js']),owner.run)
  assert.equal((await check()).fileBlock.code,'readback')
  await f.ok(f.main,'read')
  const {fileReview}=await check()
  assert.ok(fileReview?.token)
  await check(fileReview.token)
  await started()
})

test('an ended failed read requires review without claiming a successful operation',hostOptions,async t=>{
  const {f,check,started}=await oldWrite(t,'read-error')
  const review=(await check()).fileReview
  assert.equal(review.actions,1)
  assert.equal(f.calls.length,1)
  await check(review.token)
  await started()
  assert.equal(f.text(),'before\n')
})

test('late activity and generation changes invalidate an in-flight or previously successful read',hostOptions,async t=>{
  const {f,owner,check,started}=await oldWrite(t,'edit')
  const {branch,request}=f.db.get('SELECT branch,request FROM group_deliveries WHERE run=?',owner.run)
  const read=()=>{
    const exec={agent:f.main,name:'read',arguments:{file_path:f.pathname}}
    assert.equal(f.hooks.guard(exec),undefined)
    return ()=>f.hooks['tools/result'](exec,{isError:false})
  }
  const stale=read()
  f.ctx.agents.set(branch,{status:'running'})
  stale()
  assert.equal((await check()).fileBlock.code,'active')
  f.ctx.agents.delete(branch)
  const second=read()
  const {lastInsertRowid}=f.db.sql(`INSERT INTO workspace_tool_events(run,agent,slot,request,path,name,state,started,ended)
    VALUES(?,?,'legacy',?,'','read','done',20,21)`,owner.run,f.a,request)
  f.db.sql("INSERT INTO workspace_delivery_operations VALUES(?,'read')",lastInsertRowid)
  second()
  assert.equal((await check()).fileBlock.code,'readback')
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_probes').n,0)
  await f.ok(f.main,'read')
  const previous=(await check()).fileReview
  f.db.sql('UPDATE threads SET updated=updated+1 WHERE run=?',owner.run)
  assert.equal((await check(previous.token)).fileBlock.code,'readback')
  await f.ok(f.main,'read')
  const current=(await check()).fileReview
  assert.notEqual(current.token,previous.token)
  await check(current.token)
  await started()
})

test('wrong team session, duplicate reads, changed file and stale approvals cannot substitute for both reads',hostOptions,async t=>{
  const {f,owner,check,started}=await oldWrite(t,'two',true)
  const other=join(f.repo,'src/other.txt')
  const blocked=async token=>{
    const {fileBlock}=await check(token)
    assert.equal(fileBlock.code,'readback')
    assert.deepEqual(fileBlock.owners,[])
    assert.ok(!JSON.stringify(fileBlock).includes(owner.run)&&!JSON.stringify(fileBlock).includes('other.txt'))
    assert.equal(f.calls.length,1)
  }
  await f.ok(f.ctx.agents.get('other'),'read',{file_path:other})
  await f.ok(f.main,'read')
  await f.ok(f.main,'read')
  await blocked()
  await restart(f)
  await f.ok(f.main,'read',{file_path:other})
  const review=(await check()).fileReview
  assert.equal(review.actions,2)
  writeFileSync(f.pathname,'changed after preview')
  await blocked(review.token)
  await f.ok(f.main,'read')
  const refreshed=(await check()).fileReview
  assert.notEqual(refreshed.token,review.token)
  await check(refreshed.token)
  await started()
  assert.equal(f.text(),'changed after preview')
})
