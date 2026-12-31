// Real native workflow, worker compaction, SQLite and file tools. Simulate
// claim -> step/start -> user/message separately, including a lost acknowledgement.
import assert from 'node:assert/strict'
import test from 'node:test'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {lifecycle,entry,start,checkpoint,until} from './workflow-recover36-host.mjs'

async function setup(t){
  const f=await mergeHost(t,{file:'src/orders.txt',base:'订单=0\n保留原文🐟\n'})
  const env=await lifecycle(f)
  const parent=await start(f,env,{write:true})
  const active=await checkpoint(t,f,parent)
  const inbox=[]
  const record=message=>{
    inbox.push(message)
    f.log('agent/inbox/spliced',{target:'next-turn',start:0,inserted:[message]})
    f.log('agent/inbox/spliced',{target:'next-turn',start:0,inserted:[],removedCount:1})
  }
  f.main.followup=f.main.steer=record
  const post=(requestId,extra={})=>f.room.sessionPost('main',{target:f.leader,team:f.team,requestId,
    bindingId:f.room.workspace.route('main').bindingId,text:'请继续按工作流核对订单。',...extra})
  const finish=async()=>{
    await f.ok(active.actor,'read')
    const op={old_string:'订单=0',new_string:'订单=1'}
    await f.ok(active.actor,'edit',op)
    await active.compact(4)
    assert.match((await f.run(active.actor,'edit',op)).error?.message??'',/重复执行/)
    await f.ok(active.actor,'read')
    assert.equal((await f.deliver(entry(parent),'已修改订单数量并核对。')).status,'done')
    await until(()=>!f.flow.active.size&&!env.runner.stats().active)
    assert.equal(env.runner.stats().fallback,0)
    assert.equal(env.children.length,1)
    assert.equal(f.text(),'订单=1\n保留原文🐟\n')
    await active.close()
    await env.close()
  }
  return {f,inbox,post,finish,active}
}
const options={...hostOptions,timeout:60000}

test('37 workflow • claim gap, message event, compaction, same id with other text, new requests and reopen',options,async t=>{
  const {f,inbox,post,finish,active}=await setup(t)
  assert.ok(!f.db.get("SELECT 1 FROM sqlite_master WHERE name='group_leader_requests'"))
  const burst=()=>Promise.all(Array.from({length:32},()=>post('same')))
  const [receipt]=await burst()
  assert.equal(inbox.length,1)
  await active.compact(4)
  await burst()
  await assert.rejects(post('same',{text:'不同内容'}),/相同的发送编号/)
  assert.equal(inbox.length,1)
  f.log('user/message',inbox[0])
  await burst()
  assert.equal(inbox.length,1)
  await post('new')
  assert.equal(inbox.length,2)
  await finish()
  for(let n=0;n<3;n++){
    await f.restart()
    assert.deepEqual(await post('same'),receipt)
    assert.deepEqual(await post('new'),receipt)
    assert.equal(inbox.length,2)
    assert.equal(f.calls.length,1)
    assert.equal(f.text(),'订单=1\n保留原文🐟\n')
    assert.equal(f.db.get('SELECT count(*) n FROM group_leader_requests').n,2)
  }
})
test('37 workflow • uncertainty during submission survives reopen without silent replay',options,async t=>{
  const {f,inbox,post,finish}=await setup(t)
  const send=f.main.followup
  f.main.followup=f.main.steer=()=>{throw Error('lost host acknowledgement')}
  await assert.rejects(post('interrupted'),/lost host acknowledgement/)
  f.main.followup=f.main.steer=send
  await assert.rejects(post('interrupted'),/尚未核实送达/)
  await finish()
  await f.restart()
  await assert.rejects(post('interrupted'),/尚未核实送达/)
  await assert.rejects(post('interrupted',{text:'另一单'}),/相同的发送编号/)
  assert.equal(inbox.length,0)
  await post('confirmed-new')
  assert.equal(inbox.length,1)
})
test('37 workflow • old splices deduplicate, identical ids in independent sessions stay separate',options,async t=>{
  const {f,inbox,post,finish}=await setup(t)
  await post('parallel')
  f.db.sql('DELETE FROM group_leader_requests') // Simulate an upgraded pre-ledger session.
  await post('parallel')
  await assert.rejects(post('parallel',{text:'不同要求'}),/相同的发送编号/)
  assert.equal(inbox.length,1)
  const other=f.ctx.agents.get('other'),otherInputs=[]
  other.followup=other.steer=m=>{otherInputs.push(m);other.inbox.nextStep.push(m)}
  const send=()=>f.room.sessionPost('other',{target:f.leader,team:f.team,requestId:'parallel',
    text:'请继续按工作流核对订单。',bindingId:f.room.workspace.route('other').bindingId})
  await Promise.all(Array.from({length:32},send))
  assert.equal(otherInputs.length,1)
  assert.notEqual(otherInputs[0].source.rpcId,inbox[0].source.rpcId)
  await finish()
})
test('37 workflow • stable attachment identity across retries and a rejected handoff before enqueue',options,async t=>{
  const {f,inbox,post,finish}=await setup(t)
  let next=0
  const get=f.ctx.get
  f.ctx.get=name=>name==='attachments'?{saveFile:async file=>({...file,attachmentId:'ref-'+(++next)})}:get(name)
  const file={name:'orders.txt',data:Buffer.from('订单').toString('base64')}
  await Promise.all(Array.from({length:8},()=>post('file',{file})))
  await assert.rejects(post('file',{file:{...file,data:Buffer.from('差异').toString('base64')}}),/相同的发送编号/)
  assert.equal(inbox.length,1)
  const snap=f.db.snapshot(f.team)
  await assert.rejects(f.room.sessions.postLeader('main',f.room.workspace.route('main'),snap,
    snap.agents.find(a=>a.id===f.leader),{requestId:'rollback'},'测试拒绝后重试',{},null,
    ()=>{throw Error('preflight')}),/preflight/)
  await post('rollback',{text:'测试拒绝后重试'})
  assert.equal(inbox.length,2)
  await finish()
})
