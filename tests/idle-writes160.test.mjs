import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {sessionPacket} from '../plugin/group-snapshot.js'
import {listActivity} from '../plugin/session-activity.js'
import {pollVersions} from '../plugin/poll-version.js'

async function setup(t){
  const file='src/orders.js'
  const f=await mergeHost(t,{file,base:'const orders = 0;\n'})
  const {room,db}=f,wf=room.group.workflow
  await f.end('准备完成')
  for(let i=0;i<16;i++){
    f.user('q'+i,'核对清单 '+i)
    const plan=await f.call('group_plan',{op:'draft',goal:'核对清单 '+i,tasks:[
      {id:'A',member:'甲',task:'核对清单'},{id:'B',member:'乙',task:'汇总',after:['A']}]})
    await f.end('开始核对')
    for(let j=0;j<2;j++){
      await f.pending(1)
      await f.deliver(wf.runs(plan.id)[j],'已核对，一致。')
      f.calls.shift()
    }
    assert.equal(wf.read(plan.id).state,'done')
  }
  const route=room.group.current('other')
  db.tx(()=>saveBinding(room,route,{path:f.repo,confirmed:true,scope:'session',locationVersion:locations(room,route).locationVersion}))
  const start=async(session,task)=>{
    const act=body=>wf.act({session,team:f.team,bindingId:room.workspace.route(session).bindingId,confirmed:true,...body})
    const draft=await act({op:'draft',goal:task.task,tasks:[task]})
    await act({...draft,op:'confirm',stepwise:false})
    return draft.id
  }
  const id=await start('other',{id:'A',member:f.a,task:'必须修改 '+file,writeScopes:[file]})
  await f.pending(1)
  const [job]=wf.runs(id)
  const actor=f.agent(job)
  actor.session.header.parentSession='other'
  const env={team:room},query={protocol:1,indexSections:true,messageRows:true,sparseRows:true}
  const poll=async()=>{
    const result=await sessionPacket(env,f.flow,'main',undefined,query)
    query.revision=result.revision
    return result
  }
  const badge=async()=>(await listActivity(room,['main'],true)).entries[0]
  const first=await poll()
  assert.equal(first.data.projects.length,32)
  assert.equal((await badge()).state,'done')
  const counts={history:0,sidebar:0},all=db.all.bind(db)
  db.all=(sql,...args)=>{
    if(sql.includes('SELECT s.*,t.title,t.snapshot'))counts.history++
    if(sql.includes('WITH work AS MATERIALIZED'))counts.sidebar++
    return all(sql,...args)
  }
  let n=0
  const edit=async()=>{
    await f.ok(actor,'read')
    const old_string=f.text().trim(),new_string='const orders = '+(++n)+';'
    if(n%2)await f.ok(actor,'edit',{old_string,new_string})
    else await f.ok(actor,'write',{content:new_string+'\n'})
    assert.equal(f.text().trim(),new_string)
  }
  return {f,db,wf,start,edit,job,poll,badge,counts,binding:first.data.bindingId}
}

test('completed plans stay warm through native edits and writes, while triggers and access changes invalidate them',hostOptions,async t=>{
  const {db,edit,poll,badge,job,counts,binding}=await setup(t)
  // Force the ten-second Flow timer's exact write without relying on timing.
  const owner=pollVersions(db,'other'),peer=pollVersions(db,'main')
  db.sql('UPDATE jobs SET heartbeat=? WHERE run=?',Date.now(),job.run)
  assert.notEqual(pollVersions(db,'other').completed,owner.completed)
  assert.notEqual(pollVersions(db,'main').live,peer.live)
  assert.equal(pollVersions(db,'main').completed,peer.completed)
  for(let i=0;i<18;i++){
    const owner=pollVersions(db,'other'),peer=pollVersions(db,'main')
    await edit()
    assert.notEqual(pollVersions(db,'other').completed,owner.completed)
    assert.notEqual(pollVersions(db,'main').live,peer.live)
    assert.equal((await badge()).state,'done')
    assert.equal((await poll()).format,'same')
  }
  assert.deepEqual(counts,{history:0,sidebar:0})
  assert.equal(db.get('SELECT count(*) n FROM group_writer_checks').n,0)
  assert.ok(db.get('SELECT count(*) n FROM group_execution_events WHERE run=?',job.run).n>0)
  db.db.exec(`CREATE TEMP TRIGGER change_profile AFTER INSERT ON workspace_local_file_actions
    BEGIN UPDATE profiles SET name=name WHERE id=(SELECT agent FROM workspace_tool_events WHERE id=NEW.event); END`)
  await edit()
  assert.equal((await badge()).state,'done')
  assert.equal((await poll()).format,'same')
  assert.deepEqual(counts,{history:1,sidebar:1})
  db.sql('UPDATE workspace_bindings SET active=0 WHERE id=?',binding)
  assert.equal(await badge(),undefined)
  assert.ok(!(await poll()).canPost)
})

test('finished runs with a pending file wait still observe peer edits and release',hostOptions,async t=>{
  const {f,wf,start,edit,job,poll,badge,counts}=await setup(t)
  const plan=await start('main',{id:'B',member:f.b,task:'调整目录内容',writeScopes:['src']})
  assert.equal(wf.runs(plan).length,0)
  await poll()
  assert.notEqual((await badge()).state,'done')
  const before=counts.history
  await edit()
  await poll()
  assert.ok(counts.history>before)
  assert.equal((await f.deliver(job,'已更新订单')).status,'done')
  await f.pending(2)
  const [next]=wf.runs(plan)
  assert.equal((await badge()).state,'running')
  const packet=await poll()
  assert.equal(packet.format,'delta')
  assert.ok(packet.delta.projects.edits.some(([,p])=>p.run===next.run&&p.status==='running'))
})
