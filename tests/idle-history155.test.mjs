import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'
import {sessionPacket} from '../plugin/group-snapshot.js'
import {listActivity} from '../plugin/session-activity.js'

test('a live sibling plan does not invalidate an unchanged team transcript or hide local changes',async t=>{
  const f=fixture(t),wf=f.room.group.workflow,env={team:f.room}
  const query={protocol:1,indexSections:true,messageRows:true,sparseRows:true}
  const poll=()=>sessionPacket(env,f.flow,'main',undefined,query)
  const tasks=[{id:'A',member:f.a,task:'核对订单'},{id:'B',member:f.b,task:'汇总',after:['A']}]
  for(let i=0;i<16;i++){
    f.user('q'+i,'核对订单 '+i)
    const plan=await f.call('group_plan',{op:'draft',goal:'订单 '+i,
      tasks:tasks.map((task,j)=>({...task,member:j?'乙':'甲'}))})
    await f.end('开始核对')
    for(let j=0;j<2;j++){
      await f.pending(i*2+j+1)
      await f.deliver(wf.runs(plan.id)[j],'已核对')
    }
    assert.equal(wf.read(plan.id).state,'done')
  }
  const act=op=>wf.act({session:'other',team:f.team,bindingId:f.room.workspace.route('other').bindingId,confirmed:true,...op})
  const other=await act({op:'draft',goal:'独立核对',tasks})
  await act({...other,op:'confirm',stepwise:false})
  await f.pending(33)
  const [job]=wf.runs(other.id)
  assert.equal(f.flow.active.get(job.thread).parentSession,'other')
  const first=await poll()
  assert.equal(first.data.projects.length,32)
  query.revision=first.revision
  await listActivity(f.room,['main'],true)
  // Count only. mock.method retains every large SQL response until teardown.
  let scans=0,sidebar=0
  const all=f.db.all.bind(f.db)
  f.db.all=(sql,...args)=>{
    if(sql.includes('SELECT s.*,t.title,t.snapshot'))scans++
    if(sql.includes('WITH work AS MATERIALIZED'))sidebar++
    return all(sql,...args)
  }
  for(let i=0;i<48;i++){
    await listActivity(f.room,['main'],true)
    assert.equal((await poll()).format,'same')
  }
  assert.equal(scans,0)
  assert.equal(sidebar,0)
  // A parent job can remain active while finalization has marked its rows
  // complete. Such a job, or an unknown owner, must bypass the idle proof.
  for(const owner of ['main',undefined]){
    f.flow.active.set('still-settling',{parentSession:owner})
    try{
      const before=scans
      await poll()
      assert.ok(scans>before)
    }finally{f.flow.active.delete('still-settling')}
  }
  const branch=first.data.members.find(m=>!m.isLeader&&m.session).session
  f.ctx.agents.set(branch,{id:branch,status:'running'})
  assert.equal((await poll()).format,'delta')
  f.ctx.agents.delete(branch)
  f.events.find(e=>e.type==='user/message').data.content[0].text='订单已修订'
  assert.equal((await poll()).format,'delta')
  f.ctx.workspaceRegistry.archivedSessionIds.push('main')
  assert.equal((await poll()).canPost,false)
  await f.deliver(job,'核对完毕')
  await f.pending(34)
  await f.deliver(wf.runs(other.id)[1],'汇总完毕')
})
