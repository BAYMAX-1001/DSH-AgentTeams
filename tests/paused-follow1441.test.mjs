import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {fixture} from './dispatch-fixture.mjs'
import {listActivity,pendingActivity} from '../plugin/session-activity.js'
import {teamRounds37} from '../frontend/chat/round-index.mjs'

// Use the actual composer queue and overview selector on the same room
// snapshot used by the plugin. No generated client or browser is needed.
const source=['plugin/inbox-model','frontend/workflow/layout','frontend/workflow/dispatch',
  'frontend/workflow/call-tree','frontend/tasks/deadlines','frontend/composer/approvals']
  .map(file=>readFileSync(new URL('../'+file+'.js',import.meta.url),'utf8').replace(/export \{.*\}/,'')).join('\n')
const ui=runInNewContext(source+';({dispatchRequests,progressIndex})',{
  teamRounds37,currentRun:s=>['running','approval','recovering'].includes(s)
})
const token=({id,version,focus:{phase,revision,stamp}})=>({id,version,phase,revision,stamp})
const read=f=>f.room.sessionInfo('main')
const act=(f,op,p)=>f.room.group.workflow.act({session:'main',team:f.team,
  bindingId:f.room.workspace.route('main').bindingId,confirmed:true,op,...p})
async function setup(t,{approval=false,quality=false}={}){
  const f=fixture(t,{approval})
  const tasks=[{id:'A',phase:'P',task:'核对订单',member:f.a,...quality&&{acceptance:['包含 100 条订单']}},
    {id:'B',phase:'P',task:'整理结果',member:f.b,after:['A']},
    {id:'C',phase:'Q',task:'复核结果',member:f.a,after:['B']}]
  const draft=await act(f,'draft',{goal:'排查订单',tasks})
  await act(f,'confirm',{...draft,stepwise:true})
  if(!approval)await f.pending(1)
  await act(f,'pauseStep',token((await read(f)).workflows[0]))
  return f
}

async function check(f,state,pending,running=0){
  const sidebar=async()=>{
    const [entry]=(await listActivity(f.room,['main'],true)).entries
    assert.equal(entry.state,state)
    assert.equal(entry.pending||0,pending)
    return entry
  }
  // The first lookup follows a revision change (or restart). The second
  // lookup reuses the hot room projection, including its real inbox.
  const cold=await sidebar()
  const data=await read(f),[w]=data.workflows
  assert.deepEqual(await sidebar(),cold)
  assert.equal(w.snapshot.pending,pending)
  assert.equal(w.snapshot.running,running)
  assert.equal(pendingActivity(data).pending,pending)
  const requests=ui.dispatchRequests(data)
  assert.equal(requests.length,pending)
  if(pending)assert.equal(requests[0].plan?.id||requests[0].project?.workflow,w.id)
  const home=ui.progressIndex(data,'overview')
  assert.equal(home.byPlan.has(w.id),!!running)
  return {w,request:requests[0],data}
}

test('paused collection keeps same-phase work live and requires separate resume, review and handoff',async t=>{
  const f=await setup(t)
  for(let i=0;i<2;i++){
    await f.pending(i+1)
    const {w}=await check(f,'running',0,1)
    assert.equal(w.focus.following,false)
    assert.equal(w.snapshot.state,'running')
    assert.deepEqual(w.snapshot.actions,['followStep'])
    await f.deliver(w.tasks[i],'已核对')
  }
  const {w,request}=await check(f,'review',1)
  assert.match(request.title,/验收.*继续归入/u)
  const [review]=w.snapshot.todos
  assert.deepEqual(review.actions,['followStep'])
  assert.equal(review.afterAccept,undefined)
  await assert.rejects(act(f,'acceptStep',{...token(w),afterAccept:'advance',target:'Q'}))
  await f.restart()
  const {w:restored}=await check(f,'review',1)
  assert.equal(restored.snapshot.todos[0].id,review.id)
  await act(f,'followStep',token(restored))
  const {w:ready}=await check(f,'review',1)
  assert.notEqual(ready.snapshot.todos[0].id,review.id)
  assert.deepEqual(ready.snapshot.todos[0].actions,['acceptStep'])
  await assert.rejects(act(f,'acceptStep',token(restored)))
  await act(f,'acceptStep',token(ready))
  await act(f,'pauseStep',token((await read(f)).workflows[0]))
  const {w:waiting}=await check(f,'advance',1)
  assert.deepEqual(waiting.snapshot.todos[0].actions,['followStep'])
  await assert.rejects(act(f,'advanceStep',{...token(waiting),target:'Q'}))
  await act(f,'followStep',token(waiting))
  const {w:accepted}=await check(f,'advance',1)
  await f.room.group.workflow.wake('main')
  assert.equal(f.calls.length,2)
  await act(f,'advanceStep',{...token(accepted),target:'Q'})
  await f.pending(3)
  const {w:last}=await check(f,'running',0,1)
  await act(f,'pauseStep',token(last))
  await f.deliver(last.tasks[2],'复核完成')
  const {w:final}=await check(f,'review',1)
  assert.equal(final.state,'done')
  const hint=f.room.group.workflow.focus.hint('main','排查订单进度如何？')
  assert.match(hint,/验收.*继续归入/u)
  await act(f,'followStep',token(final))
  await act(f,'acceptStep',token((await read(f)).workflows[0]))
  await act(f,'pauseStep',token((await read(f)).workflows[0]))
  const {w:archive}=await check(f,'archive',1)
  assert.deepEqual(archive.snapshot.todos[0].actions,['followStep'])
  await assert.rejects(act(f,'finishStep',token(archive)))
  await act(f,'followStep',token(archive))
  const {w:finish}=await check(f,'archive',1)
  await act(f,'finishStep',token(finish))
  assert.deepEqual((await check(f,'done',0)).w.snapshot.actions,[])
  assert.equal(f.calls.length,3)
})

for(const quality of [true,false])test('paused collection preserves '+(quality?'quality':'execution')+' recovery',async t=>{
  const f=await setup(t,{quality})
  const first=(await read(f)).workflows[0].tasks[0]
  await f.deliver(first,quality?'验收1：未通过 | 只有 98 条':new Error('执行失败'))
  const {w,request}=await check(f,'attention',1)
  assert.equal(request.title,quality?'处理计划验收':'处理失败步骤')
  const [issue]=w.snapshot.todos
  assert.equal(issue.run,first.run)
  assert.equal(issue.kind,quality?'attention':'failed')
  if(quality)assert.deepEqual(issue.actions,['recheck','acceptFailed'])
  await act(f,'followStep',token(w))
  const {w:resumed}=await check(f,'attention',1)
  assert.deepEqual(resumed.snapshot.todos[0].actions,issue.actions)
  assert.equal(f.calls.length,1)
})

test('paused collection preserves the exact approval and a real execution hold still wins',async t=>{
  const f=await setup(t,{approval:true})
  const {w,request,data}=await check(f,'approval',1)
  assert.equal(request.approval,true)
  assert.equal(request.project.run,w.tasks[0].run)
  assert.equal(request.project.waiting.slot,'plan')
  const work=data.workControls.find(c=>c.anchor===w.anchor)
  await f.room.group.control.work.act({...work,session:'main',team:f.team,bindingId:data.bindingId,op:'hold',confirmed:true})
  const held=(await read(f)).workflows[0]
  assert.equal(held.snapshot.state,'paused')
  assert.deepEqual(held.snapshot.actions,[])
  assert.equal((await listActivity(f.room,['main'])).entries[0].state,'paused')
  assert.equal(f.calls.length,0)
})
