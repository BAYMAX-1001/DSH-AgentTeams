import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'

const action=(id,member,phase='A',after=[])=>({id,task:'核查 '+id,member,phase,after})
function scenario(t){
  const f=fixture(t)
  const workflow=()=>f.room.group.workflow
  const keys={session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId}
  const plan=()=>workflow().list('main',f.team)[0]
  const act=(op,params={})=>workflow().act({...keys,op,confirmed:true,...params})
  const change=(op,params)=>act(op,{id:plan().id,version:plan().version,...params})
  const history=(phase='A')=>change('history',{phase})
  const start=async tasks=>act('confirm',await act('draft',{goal:'模拟用户验收',tasks}))
  const finish=async ids=>{
    for(const id of ids){
      const task=plan().tasks.find(t=>t.id===id)
      assert.ok(task.run,'未执行 '+id)
      await f.deliver(task,'执行完成 '+id)
    }
  }
  return {f,plan,start,act,change,history,finish}
}

test('one round per approved batch, including concurrent members and delayed joins, never per draft edit',async t=>{
  const {f,plan,act,change,history,finish}=scenario(t)
  const tasks=[{id:'start',phase:'A',task:'分头检查',members:[f.a,f.b],duties:['核对前端','核对后端']},action('join',f.a,'A',['start'])]
  await act('draft',{goal:'模拟用户验收',tasks})
  await change('edit',{tasks})
  assert.deepEqual((await history()).rounds,[])
  assert.ok(plan().draft.every(t=>t.round===0&&t.phaseRound===0))
  await change('confirm')
  await f.pending(2)
  await finish(['start__2'])
  const first=(await history()).rounds
  assert.equal(first.length,1)
  assert.deepEqual(first[0].tasks.map(t=>t.round),[1,1,1])
  await change('append',{tasks:[action('probe',f.b,'A',['join'])]})
  await change('edit',{tasks:[action('probe2',f.b,'A',['join'])]})
  await finish(['start','join'])
  const before=plan()
  assert.ok(before.tasks.every(t=>t.round===1&&t.phaseRound===1))
  assert.deepEqual((await history()).rounds[0].tasks.map(t=>t.id),['start','start__2','join'])
  await change('confirm')
  await finish(['probe2'])
  const {rounds,graphs}=await history()
  assert.deepEqual(rounds.map(r=>r.round),[2,1])
  assert.ok(graphs.length>rounds.length)
  assert.deepEqual(rounds[1].tasks.map(t=>t.run),before.tasks.map(t=>t.run))
  assert.deepEqual(rounds[0].tasks.map(t=>t.round),[1,1,1,2])
  assert.ok(rounds.every(r=>r.tasks.every(t=>t.status==='done'&&t.thread&&!t.pending&&t.phaseRound===r.round)))
  assert.equal(rounds[1].created,first[0].created)
  await f.restart()
  assert.deepEqual((await history()).rounds,rounds)
  assert.ok(plan().tasks.every(t=>t.phaseRound===2))
  assert.equal(f.calls.length,4)
})

test('reruns preserve exact attempt numbers per phase, unrelated plans and reuse, including pre-index upgrade',async t=>{
  const {f,plan,start,act,change,history,finish}=scenario(t)
  await start([action('a',f.a),action('b',f.b),action('c',f.a,'A',['a']),action('d',f.b,'B',['c']),action('e',f.b,'E')])
  await finish(['a','b','c','e','d'])
  const original=plan()
  const [a,b,c,d]=original.tasks
  const preview=await change('previewRerun',{run:a.run,includeSource:true})
  await assert.rejects(act('rerun',{...preview,confirmed:false}))
  assert.equal((await history()).rounds.length,1)
  await act('rerun',preview)
  const pending=plan()
  assert.deepEqual(pending.tasks.map(t=>t.round),[2,1,2,2,1])
  assert.deepEqual(pending.tasks.map(t=>t.phaseRound),[2,2,2,2,1])
  await finish(['a','c','d'])
  const second=plan()
  const again=await change('previewRerun',{run:a.run,includeSource:false})
  await act('rerun',again)
  await finish(['c','d'])
  const third=plan()
  assert.deepEqual(third.tasks.map(t=>t.round),[2,1,3,3,1])
  assert.deepEqual(third.tasks.map(t=>t.versions.map(v=>v.round)),[[1,2],[1],[1,2,3],[1,2,3],[1]])
  const {rounds}=await history()
  assert.deepEqual(rounds.map(r=>r.round),[3,2,1])
  assert.deepEqual(rounds.map(r=>r.tasks.map(t=>t.run)),[
    [second.tasks[0].run,b.run,third.tasks[2].run],[second.tasks[0].run,b.run,second.tasks[2].run],[a.run,b.run,c.run]
  ])
  assert.deepEqual((await history('B')).rounds.map(r=>r.tasks[0].run),[third.tasks[3].run,second.tasks[3].run,d.run])
  assert.ok((await history('B')).rounds.every(r=>r.inputs.some(i=>i.id==='c'&&i.phase==='A'&&i.title)))
  assert.deepEqual((await history('E')).rounds.map(r=>r.round),[1])
  await assert.rejects(change('history',{phase:'A',session:'other',bindingId:f.room.workspace.route('other').bindingId}))
  f.db.db.exec('DROP TABLE group_workflow_rounds')
  await f.restart()
  const simplify=rs=>rs.map(r=>[r.round,r.version,r.tasks.map(t=>[t.id,t.round,t.run])])
  assert.deepEqual(simplify((await history()).rounds),simplify(rounds))
  assert.deepEqual(plan().tasks.map(t=>t.versions.map(v=>v.round)),[[1,2],[1],[1,2,3],[1,2,3],[1]])
  assert.equal(f.db.get('SELECT count(*) n FROM group_workflow_rounds').n,0)
  await change('append',{tasks:[action('next',f.a,'B',['d'])]})
  await change('confirm')
  await finish(['next'])
  assert.deepEqual((await history('B')).rounds.map(r=>r.round),[4,3,2,1])
  assert.deepEqual((await history()).rounds.map(r=>r.round),[3,2,1])
})

test('single rework keeps the previous execution addressable and omits withdrawn content and private grants',async t=>{
  const {f,start,plan,history,finish}=scenario(t)
  await start([action('a',f.a)])
  await finish(['a'])
  const old=plan().tasks[0]
  await f.act(old,'rework',{text:'补测'})
  await finish(['a'])
  const current=plan().tasks[0]
  assert.notEqual(current.run,old.run)
  assert.deepEqual(current.versions.map(v=>[v.run,v.round]),[[old.run,1],[current.run,2]])
  const reply=f.room.group.plan.answer({...old,session:'main'})
  f.db.sql('INSERT INTO group_marks(session,item,version,data) VALUES(?,?,?,?)','main','m:'+reply.seq,1,JSON.stringify({deleted:true}))
  const {rounds}=await history()
  assert.deepEqual(rounds.map(r=>r.tasks[0].run),[current.run,old.run])
  assert.equal(rounds[1].tasks[0].reason,'交付已移除')
  assert.equal(plan().tasks[0].versions[0].available,false)
  assert.doesNotMatch(JSON.stringify(rounds),/eligible|replay|执行完成 a/)
})

test('automatic repair and its review share a new round, leaving the rejected run in its original round',async t=>{
  const {f,act,plan,history,finish}=scenario(t)
  const workflow=f.room.group.workflow
  Object.assign(f.room.group.quality,{
    settle(){},
    result:run=>workflow.step(run)?.node==='review'?{status:'failed',issues:['缺少输出']}:{status:'passed'},
    passed:run=>workflow.step(run)?.node!=='review'
  })
  const tasks=[{...action('review',f.a),kind:'review',acceptance:['需要输出']},action('publish',f.b,'B',['review'])]
  await act('confirm',await act('draft',{goal:'自动检查',tasks,autoRepair:true}))
  await finish(['review'])
  const [fix,retest]=plan().tasks.slice(2)
  await finish([fix.id,retest.id,'publish'])
  assert.equal(plan().state,'done')
  const {rounds}=await history()
  assert.deepEqual(rounds.map(r=>r.tasks.map(t=>[t.kind,t.round])),[
    [['review',1],['fix',2],['review',2]],[['review',1]]
  ])
  assert.equal(rounds[1].tasks[0].quality.status,'failed')
  assert.equal(rounds[0].tasks[2].quality.status,'passed')
  assert.equal((await history('B')).rounds.length,1)
})
