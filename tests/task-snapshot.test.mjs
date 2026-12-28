import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'
import {attachTaskSnapshots,taskSnapshot} from '../plugin/task-snapshot.js'
import {listActivity,pendingActivity,sessionActivity,summarizeActivity} from '../plugin/session-activity.js'
import {archiveInbox} from '../plugin/inbox-archive.js'

const scope=f=>({session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId})
const act=(f,op,p)=>f.room.group.workflow.act({...scope(f),op,confirmed:true,...p})
const read=f=>f.room.sessionInfo('main')
const badge=f=>sessionActivity(f.room,['main']).entries[0]
const task=(id,member,phase,after=[])=>({id,task:'核对 '+id,member,phase,after})
async function start(f,tasks,stepwise=false){
  const draft=await act(f,'draft',{goal:'核对订单',tasks})
  return act(f,'confirm',{...draft,stepwise})
}

test('a complete member reply and an unrelated answer cannot close a phase gate',async t=>{
  const f=fixture(t)
  await start(f,[task('a',f.a,'A'),task('b',f.b,'B',['a'])],true)
  const run=async i=>{
    await f.pending(i+1)
    await f.deliver((await read(f)).workflows[0].tasks[i],'已提交样本')
    assert.equal(badge(f).state,'review')
    const data=await read(f),plan=data.workflows[0],{snapshot}=plan
    assert.equal(snapshot.state,'pending')
    assert.equal(snapshot.done,i+1)
    assert.equal(snapshot.step,(i+1)+'/2')
    assert.equal(snapshot.pending,1)
    assert.equal(pendingActivity(data).pending,1)
    const [todo]=snapshot.todos
    assert.equal(todo.kind,'review')
    assert.deepEqual(todo.actions,['acceptStep'])
    assert.equal(todo.afterAccept,i?'finish':'advance')
    f.user('extra'+i,'单独解释一下 CSV')
    assert.equal(badge(f).state,'review')
    await f.end('逗号分隔值')
    assert.equal((await read(f)).workflows[0].snapshot.todos[0].id,todo.id)
    const receipt={id:plan.id,version:todo.version,phase:todo.phase,revision:todo.revision,
      stamp:todo.stamp,afterAccept:todo.afterAccept,target:todo.targets?.[0]}
    await act(f,'acceptStep',receipt)
    await assert.rejects(act(f,'acceptStep',receipt))
    return todo
  }
  const first=await run(0),second=await run(1)
  assert.notEqual(first.id,second.id)
  const closed=(await read(f)).workflows[0].snapshot
  assert.equal(closed.state,'done')
  assert.equal(closed.pending,0)
  assert.deepEqual(closed.actions,[])
  assert.equal(badge(f).state,'done')
  assert.equal(f.calls.length,2)
})

test('parallel quality failure has one action, not one per downstream wait, before and after restart',async t=>{
  const f=fixture(t)
  await start(f,[{...task('a',f.a,'A'),acceptance:['包含 100 条订单']},task('b',f.b,'A'),
    task('c',f.a,'C',['a','b'])])
  await f.pending(2)
  const [a,b]=(await read(f)).workflows[0].tasks
  await f.deliver(a,'验收1：未通过 | 只有 98 条')
  const status=()=>{
    const row=badge(f)
    assert.equal(row.state,'attention')
    assert.equal(row.pending,1)
    assert.doesNotMatch(JSON.stringify(row),/订单|98 条|验收1|side-/u)
  }
  status()
  const w=(await read(f)).workflows[0]
  assert.equal(w.snapshot.state,'pending')
  assert.equal(w.snapshot.pending,1)
  assert.equal(w.snapshot.running,1)
  const [issue]=w.snapshot.todos
  assert.equal(issue.run,a.run)
  assert.deepEqual(issue.actions,['recheck','acceptFailed'])
  await f.deliver(b,'独立检查已完成')
  await f.restart({dormant:true})
  status()
  assert.equal(f.calls.length,2)
  assert.deepEqual(f.restores,[])
})

test('only the current attempt can create approval and recovery actions',()=>{
  const a={id:'a',phase:'A',run:'live',thread:'thread',status:'approval'}
  const w={id:'w',version:2,anchor:'u:q',state:'active',tasks:[
    {id:'old',run:'gone',supersededBy:'a',quality:{status:'failed'},status:'done'},a,
    {id:'b',phase:'B',reason:'等待前置步骤 a'}]}
  const p={run:a.run,thread:a.thread,status:'approval',anchor:w.anchor,workflow:w.id,waiting:{slot:'plan'}}
  const data={workflows:[w],projects:[p],group:[],canPost:true}
  const snapshot=()=>{attachTaskSnapshots(data);return w.snapshot}
  const pending=snapshot()
  assert.equal(pending.total,2)
  assert.equal(pending.pending,1)
  assert.deepEqual(pending.todos[0].actions,['approve','reject'])
  p.waiting={slot:'final',controlHeld:true}
  const final=snapshot().todos[0]
  assert.notEqual(final.id,pending.todos[0].id)
  assert.deepEqual(final.actions,['reject'])
  p.anchor='u:other'
  assert.deepEqual(snapshot().todos[0].actions,[])
  p.anchor=w.anchor
  p.status=a.status='blocked'
  delete p.waiting
  p.receipt={state:'failed',operationOutcome:{state:'unknown'},actions:['retry','takeover']}
  assert.deepEqual(snapshot().todos[0].actions,[])
  p.receipt.mayRecheckWrites=true
  assert.deepEqual(snapshot().todos[0].actions,['recheckWrites'])
  w.held='本次工作已停止'
  assert.equal(snapshot().state,'stopped')
  assert.equal(pendingActivity(data).pending,0)
})

test('manual holds do not create approval prompts, unlike unconfirmed changes or missing legacy policy',()=>{
  const plan={id:'w',anchor:'u:q',version:1,state:'active',tasks:[{id:'a',status:'queued',reason:'等待并行名额'}]}
  assert.equal(taskSnapshot(plan).state,'running')
  assert.equal(taskSnapshot({...plan,held:'本次工作已暂停'}).pending,0)
  assert.equal(taskSnapshot(plan,{hold:{mode:'hold',confirmation:true}}).state,'pending')
  assert.deepEqual(taskSnapshot({...plan,policy:{unknown:true}}).actions,['resumePending'])
  const focus={following:true,ready:true,phase:'a',revision:1,stamp:'a',canBack:true}
  const change=taskSnapshot({...plan,focus,turns:[{source:'u:change',decision:true,phase:'a'}]})
  assert.deepEqual(change.actions,['includeStepQuestion','pauseStep'])
  assert.equal(change.todos[0].source,'u:change')
  const paused=taskSnapshot({...plan,focus:{...focus,following:false},tasks:[{id:'a',status:'done',run:'r'}]})
  assert.equal(paused.state,'pending')
  assert.equal(paused.todos[0].kind,'review')
  assert.deepEqual(paused.todos[0].actions,['followStep'])
  assert.deepEqual(paused.actions,['followStep'])
  const held=taskSnapshot({...plan,focus:{...focus,following:false}},{hold:{mode:'hold'}})
  assert.equal(held.state,'paused')
  assert.equal(held.pending,0)
  assert.deepEqual(held.actions,[])
  const wait=taskSnapshot({...plan,tasks:[{id:'a',reason:'调度未完成，请刷新后核对'}]})
  assert.equal(wait.state,'pending')
  assert.deepEqual(wait.todos[0].actions,['resumePending'])
})

test('session priority is pending, active, paused, draft and terminal across independent plans',()=>{
  const draft={id:'d',draft:2},paused={id:'p',state:'active',mode:'hold'}
  const queue={id:'q',state:'active',stages:JSON.stringify([['B',null,null,'b','等待并行名额']])}
  const blocked={id:'w',state:'active',stages:JSON.stringify([['A','blocked','r','a']])}
  const state=(...plans)=>summarizeActivity([{status:'done'}],plans).state
  assert.equal(state(),'done')
  assert.equal(state(draft),'approval')
  assert.equal(state(draft,paused),'paused')
  assert.equal(state(draft,paused,queue),'waiting')
  assert.equal(state(draft,paused,queue,blocked),'attention')
  assert.equal(state(blocked,queue,paused,draft),'attention')
})

test('archiving a failed question clears the reminder without rewriting the original result',async t=>{
  const f=fixture(t)
  const run=await f.room.sessionPost('main',{text:'核对数据',target:f.a})
  await f.pending(1)
  await f.deliver(run,new Error('failed'))
  const anchor='r:'+run.run
  const change=async op=>{
    const data=await read(f)
    return archiveInbox(f.room.group,{...scope(f),anchor,op,...data.inboxArchive[anchor]})
  }
  await change('archive')
  const row=async()=>(await listActivity(f.room,['main'],true)).entries[0]
  assert.equal((await row()).state,'idle')
  assert.equal(f.db.detail(run.thread).status,'blocked')
  await change('restore')
  assert.equal((await row()).pending,1)
  assert.equal((await row()).state,'failed')
})

test('cold list of 100 plans in a 10,000-turn room reads no transcript and launches no work',async t=>{
  const f=fixture(t)
  const {bindingId}=scope(f)
  for(let i=0;i<10000;i++){
    f.log('user/message',{id:i,source:{kind:'user'}})
    f.log('turn/end',{reason:{kind:'completed'}})
  }
  f.db.tx(()=>{
    for(let i=0;i<100;i++)f.db.sql(`INSERT INTO group_workflows
        (id,session,team,binding,anchor,goal,state,version,tasks,draft,leader,autoRepair,updated)
        VALUES(?, 'main', ?, ?, ?, 'secret goal', 'active',1,?,'[]','',0,1)`,
      'plan'+i,f.team,bindingId,'u:'+i,JSON.stringify([{phase:'A',id:'x',automatic:true,task:'secret task'}]))
  })
  const snapshot=t.mock.method(f.main.session,'snapshotEvents')
  const observe=t.mock.method(f.ctx.sessionQuery,'observeSession')
  const full=t.mock.method(f.room,'sessionInfo')
  const queries=t.mock.method(f.db,'all')
  for(let i=0;i<10;i++){
    const row=(await listActivity(f.room,['main'])).entries[0]
    assert.equal(row.state,'waiting')
    assert.equal(row.total,100)
    assert.ok(row.items.length<=8)
    assert.doesNotMatch(JSON.stringify(row),/secret|u:|plan\d/)
  }
  assert.equal(snapshot.mock.callCount()+observe.mock.callCount()+full.mock.callCount(),0)
  assert.ok(queries.mock.callCount()<100,'the list should not issue a separate query for every plan')
  assert.equal(f.calls.length,0)
})
