import test from 'node:test'
import assert from 'node:assert/strict'
import {linkSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture} from './dispatch-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {continueAction144,planContinuations144} from '../frontend/composer/continue-plan.mjs'

const orders='src/orders.js',payment='src/payment.js',extra='src/detail.js',alias='src/alias.js'
function setup(t){
  const f=fixture(t,{extras:['丙']})
  const repo=join(f.path,'repo')
  mkdirSync(join(repo,'src'),{recursive:true})
  for(const file of [orders,payment,extra])writeFileSync(join(repo,file),'original '+file)
  linkSync(join(repo,orders),join(repo,alias))
  for(const sid of ['main','other']){
    const r=f.room.group.current(sid)
    f.db.tx(()=>saveBinding(f.room,r,{path:repo,confirmed:true,scope:'session',locationVersion:locations(f.room,r).locationVersion}))
  }
  const owner=(file,name='甲')=>f.room.sessionPost('other',{text:'@'+name+' 修改 '+file})
  const flow=body=>f.room.group.workflow.act({session:'main',team:f.team,
    bindingId:f.room.workspace.route('main').bindingId,confirmed:true,...body})
  const plan=async files=>{
    const draft=await flow({op:'draft',goal:'处理订单和付款',tasks:files.map((file,i)=>({
      id:'N'+i,member:f.b,task:'修改第 '+i+' 部分',writeScopes:[file]}))})
    await flow({...draft,op:'confirm',stepwise:false})
    return draft.id
  }
  const command=async id=>continueAction144(planContinuations144(await f.room.sessionInfo('main')).find(x=>x.w.id===id)).body
  const track=()=>{
    const wf=f.room.group.workflow,claim=wf.claim.bind(wf),calls=[]
    wf.claim=(id,node,...args)=>{calls.push(node);return claim(id,node,...args)}
    return {calls,wf}
  }
  return {f,owner,flow,plan,command,track}
}

test('128 blocked steps use one negative probe, keep 128 independent tickets, and ignore 256 unrelated settlements',async t=>{
  const {f,owner,flow,plan,command,track}=setup(t)
  const a=await owner(orders),b=await owner(payment,'乙')
  await f.pending(2)
  const {wf,calls}=track()
  const id=await plan(Array(128).fill(orders))
  assert.deepEqual(calls,['N0'])
  assert.equal(wf.writerWaiters.get(id).size,128)
  const action=await command(id)
  assert.equal(new Set(action.fileWaits.map(x=>x.fileTicket)).size,128)
  const start=performance.now()
  await flow(action)
  const explicit=performance.now()-start
  assert.deepEqual(calls,['N0','N0'])
  assert.deepEqual((await command(id)).fileWaits,action.fileWaits)
  const before=performance.now()
  await Promise.all(Array.from({length:256},()=>wf.settle(b.run)))
  t.diagnostic('128 waits / explicit '+explicit.toFixed(1)+' ms / 256 unrelated notifications '+(performance.now()-before).toFixed(1)+' ms')
  assert.equal(calls.length,2)
  assert.equal(wf.runs(id).length,0)
  await f.deliver(a,'订单已更新')
  await f.pending(3)
  assert.deepEqual(wf.runs(id).map(x=>x.node),['N0'])
  assert.equal(wf.writerWaiters.size,0)
  await assert.rejects(flow(action))
  assert.equal(f.calls.length,3)
})

test('inferred paths share only identical waits, leaving a read-only task eligible',async t=>{
  const {f,owner,flow,track}=setup(t)
  await owner(orders)
  await f.pending(1)
  const {wf,calls}=track()
  const tasks=Array.from({length:32},(_,i)=>({id:'N'+i,member:f.b,task:'修改 '+orders+' 第 '+i+' 部分'}))
  tasks.push({id:'more',member:f.b,task:'修改 '+orders+'，修改 '+payment},
    {id:'read',member:f.b,task:'只读检查 '+orders})
  const draft=await flow({op:'draft',goal:'检查订单',tasks})
  await flow({...draft,op:'confirm',stepwise:false})
  await f.pending(2)
  assert.deepEqual(calls,['N0','more','read'])
  assert.equal(wf.writerWaiters.get(draft.id).size,33)
  assert.deepEqual(wf.runs(draft.id).map(r=>r.node),['read'])
})

test('concurrent notifications merge while catalog loads, matching directories, case and hard links but not other roots',async t=>{
  const {f,owner,plan,track}=setup(t)
  const a=await owner(orders),b=await owner(payment,'乙')
  await f.pending(2)
  const id=await plan([orders,payment,alias])
  const {wf,calls}=track()
  const {root}=f.db.get('SELECT root FROM group_writer_claims WHERE run=?',a.run)
  await wf.settle(null,{root:'different',paths:['.']})
  await wf.settle(null,{root,paths:['src/order',extra]})
  assert.deepEqual(calls,[])
  await wf.settle(null,{root,paths:[payment.toUpperCase()]})
  assert.deepEqual(calls.splice(0),['N1'])
  await wf.settle(a.run)
  assert.deepEqual(calls.splice(0),['N0','N2'])
  assert.equal(wf.writerWaiters.get(id).size,3)
  const gate=Promise.withResolvers(),runtime=f.room.runtime,original=runtime.catalog
  let count=0
  runtime.catalog=()=>{count++;return gate.promise}
  const passes=Promise.all([wf.settle(a.run),wf.settle(b.run),wf.settle(b.run)])
  gate.resolve(f.models)
  await passes
  assert.equal(count,1)
  assert.deepEqual(calls.splice(0),['N0','N1','N2'])
  runtime.catalog=original
  await wf.settle(null,{root,paths:['src']})
  assert.deepEqual(calls.splice(0),['N0','N1','N2'])
  await Promise.all([wf.settle(b.run),wf.wake('main')])
  assert.deepEqual(calls.splice(0),['N0','N1','N2'])
  assert.equal(wf.runs(id).length,0)
})

test('legacy waits without hints are recovered and one stale ticket invalidates the entire selection before claim',async t=>{
  const {f,owner,flow,plan,command,track}=setup(t)
  await owner(orders)
  const b=await owner(payment,'乙')
  await f.pending(2)
  const id=await plan([orders,orders])
  const {wf,calls}=track()
  const original=await command(id)
  f.db.sql("UPDATE group_workflow_wait SET reason='同一文件已有并行修改，原分工已中断。' WHERE workflow=? AND node='N1'",id)
  await assert.rejects(flow(original))
  assert.deepEqual(calls,[])
  await wf.settle(b.run)
  assert.deepEqual(calls,['N1'])
  assert.equal(wf.writerWaiters.get(id).size,2)
  await wf.settle(b.run)
  assert.deepEqual(calls,['N1'])
})

test('a blocked first node never hides a later review, and its siblings never inherit an approval',async t=>{
  const {f,owner,flow,plan,command,track}=setup(t)
  const a=await owner(orders),b=await owner(payment,'乙')
  await f.pending(2)
  await f.restart()
  const request=f.db.get('SELECT request FROM group_deliveries WHERE run=?',b.run).request
  f.db.sql("INSERT INTO workspace_tool_events(run,agent,slot,request,path,name,state,started,ended) VALUES(?,?,'old',?,'','pwsh','done',1,2)",
    b.run,f.b,request)
  f.db.sql("INSERT INTO group_writer_checks(session,run,root,aliases) SELECT 'other',run,root,aliases FROM group_writer_claims WHERE run=?",a.run)
  const id=await plan([orders,payment,payment])
  const {wf,calls}=track()
  const initial=await command(id)
  const {fileReview}=await flow(initial)
  assert.equal(fileReview.node,'N1')
  assert.equal(fileReview.fileTicket,initial.fileWaits[1].fileTicket)
  assert.deepEqual(calls,['N0','N1'])
  const current=await command(id)
  assert.deepEqual(current.fileWaits.slice(1),initial.fileWaits.slice(1))
  const forNode=i=>({...current,fileWaits:[current.fileWaits[i]]})
  const {fileBlock}=await flow(forNode(0))
  assert.equal(fileBlock.fileTicket,current.fileWaits[0].fileTicket)
  const other=await flow({...forNode(2),fileApproval:fileReview.token})
  assert.equal(other.fileReview.node,'N2')
  assert.notEqual(other.fileReview.token,fileReview.token)
  assert.equal(wf.runs(id).length,0)
  await flow({...forNode(1),fileApproval:fileReview.token})
  await f.pending(3)
  assert.deepEqual(wf.runs(id).map(x=>x.node),['N1'])
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_checks WHERE run=?',a.run).n,1)
})
