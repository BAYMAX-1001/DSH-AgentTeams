import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'
import {sessionPacket} from '../plugin/group-snapshot.js'
import {listActivity} from '../plugin/session-activity.js'
import {toolEvents} from '../plugin/task-evidence.js'
import {pollVersion} from '../plugin/poll-version.js'
import {reserveWriter} from '../plugin/group-writers.js'

const eventSQL="INSERT INTO workspace_tool_events(run,agent,slot,request,path,name,state,started,ended) VALUES(?,?,'test',?,'',?,'done',1,2)"
test('busy sibling reads and archived tool logs leave completed history and badges warm',async t=>{
  const f=fixture(t),wf=f.room.group.workflow,env={team:f.room}
  for(let i=0;i<16;i++){
    f.user('q'+i,'核对清单 '+i)
    const plan=await f.call('group_plan',{op:'draft',goal:'订单 '+i,tasks:[
      {id:'A',member:'甲',task:'核对清单'},{id:'B',member:'乙',task:'复核',after:['A']}]})
    await f.end('开始核对')
    for(let j=0;j<2;j++){
      await f.pending(i*2+j+1)
      await f.deliver(wf.runs(plan.id)[j],'确认一致')
    }
  }
  const {run,thread}=await f.room.sessionPost('other',{text:'@甲 核对清单'})
  await f.pending(33)
  const query={protocol:1,indexSections:true,messageRows:true,sparseRows:true}
  const poll=()=>sessionPacket(env,f.flow,'main',undefined,query)
  const badge=async()=>(await listActivity(f.room,['main'],true)).entries[0]
  const first=await poll()
  query.revision=first.revision
  assert.equal(first.data.projects.length,32)
  assert.equal((await badge()).state,'done')
  const all=f.db.all.bind(f.db)
  let scans=0,badges=0
  f.db.all=(sql,...args)=>{
    if(sql.includes('SELECT s.*,t.title,t.snapshot'))scans++
    if(sql.includes('WITH work AS MATERIALIZED'))badges++
    return all(sql,...args)
  }
  const trace=toolEvents(f.db),link={project:{kind:'team'},run,thread,agent:f.a}
  for(let i=0;i<40;i++){
    const op={name:'read',arguments:{}}
    trace.begin(op,link,undefined,'',()=>'stamp')
    trace.end(op,false,link)
    assert.equal((await badge()).state,'done')
    assert.equal((await poll()).format,'same')
  }
  assert.ok(f.db.get('SELECT count(*) n FROM group_execution_events WHERE run=?',run).n>64)
  assert.equal(f.db.get('SELECT count(*) n FROM workspace_read_proofs').n,40)
  assert.deepEqual([scans,badges],[0,0])
  const own=first.data.projects[0]
  f.db.sql(eventSQL,own.run,own.member,'late','read')
  assert.equal((await poll()).format,'delta')
  await badge()
  assert.deepEqual([scans,badges],[1,1])
  f.db.sql("UPDATE workspace_bindings SET active=0 WHERE id=?",first.data.bindingId)
  assert.equal(await badge(),undefined)
  assert.ok(!(await poll()).canPost)
})

test('only attributed reads skip unrelated polls, including when a trigger or raw SQL writes too',async t=>{
  const f=fixture(t),db=f.db
  const {run}=await f.room.sessionPost('other',{text:'@甲 核对清单'})
  await f.pending(1)
  const version=sid=>[pollVersion(db,sid),pollVersion(db,sid,true)]
  const main=version('main'),other=version('other')
  const write=(agent=f.a,name='read')=>db.sql(eventSQL,run,agent,'tick',name)
  write()
  assert.deepEqual(version('main'),main)
  assert.notDeepEqual(version('other'),other)
  const invalidates=fn=>{
    const before=version('main')
    fn()
    const after=version('main')
    for(let i=0;i<2;i++)assert.notEqual(after[i],before[i])
  }
  invalidates(()=>write(f.b))
  invalidates(()=>write(f.a,'write'))
  invalidates(()=>write(f.a,'unknown'))
  invalidates(()=>db.db.prepare(eventSQL).run(run,f.a,'tick','read'))
  invalidates(()=>db.sql('UPDATE profiles SET name=name WHERE id=?',f.a))
  db.db.exec(`CREATE TEMP TRIGGER extra_write AFTER INSERT ON workspace_tool_events
    BEGIN UPDATE profiles SET name=name WHERE id=NEW.agent; END`)
  invalidates(()=>write())
  db.db.exec('DROP TRIGGER extra_write')
  invalidates(()=>db.tx(()=>reserveWriter(f.room,'other',run,{replace:run,supplement:true,observed:'src/file.js'})))
  invalidates(()=>write())
})

test('two busy sessions see their own progress and both observe a new writer claim',async t=>{
  const f=fixture(t),trace=toolEvents(f.db),env={team:f.room}
  const main=await f.room.sessionPost('main',{text:'@甲 核对订单'})
  const other=await f.room.sessionPost('other',{text:'@乙 核对清单'})
  await f.pending(2)
  const version=sid=>[pollVersion(f.db,sid),pollVersion(f.db,sid,true)]
  const changed=(sid,prior)=>version(sid).forEach((next,i)=>assert.notEqual(next,prior[i]))
  const runTool=async(sid,job,agent,peer)=>{
    const link={project:{kind:'team'},run:job.run,thread:job.thread,agent}
    const op={name:'read',arguments:{}}
    const current=version(sid),before=version(peer)
    trace.begin(op,link)
    changed(sid,current)
    assert.deepEqual(version(peer),before)
    const query={protocol:1,indexSections:true,messageRows:true,sparseRows:true}
    const poll=()=>sessionPacket(env,f.flow,sid,undefined,query)
    const first=await poll()
    assert.equal(first.data.projects[0].execution.tools[0].state,'running')
    query.revision=first.revision
    const active=version(sid)
    trace.end(op,false,link)
    changed(sid,active)
    assert.deepEqual(version(peer),before)
    const packet=await poll()
    assert.equal(packet.delta.projects.edits[0][1].execution.tools[0].state,'done')
  }
  await runTool('main',main,f.a,'other')
  await runTool('other',other,f.b,'main')
  const a=version('main'),b=version('other')
  f.db.tx(()=>{
    assert.deepEqual(version('main'),[undefined,undefined])
    reserveWriter(f.room,'other',other.run,{replace:other.run,supplement:true,observed:'src/orders.js'})
  })
  changed('main',a)
  changed('other',b)
})
