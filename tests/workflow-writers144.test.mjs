import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {setImmediate as tick,setTimeout as delay} from 'node:timers/promises'
import {fixture} from './dispatch-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {planContinuations144,continueAction144} from '../frontend/composer/continue-plan.mjs'
import {archiveInbox} from '../plugin/inbox-archive.js'

const file='src/orders.js',second='src/payments.js'
const legacy='同一文件已有并行修改，原分工已中断。请先核对原会话和文件，未自动重发。'
function setup(t,options={}){
  const f=fixture(t,{extras:['丙'],...options})
  const repo=join(f.path,'repo')
  mkdirSync(join(repo,'src'),{recursive:true})
  writeFileSync(join(repo,file),'const orders=[]')
  writeFileSync(join(repo,second),'const payments=[]')
  for(const sid of ['main','other']){
    const r=f.room.group.current(sid)
    f.db.tx(()=>saveBinding(f.room,r,{path:repo,confirmed:true,scope:'session',locationVersion:locations(f.room,r).locationVersion}))
  }
  const scope=()=>({session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true})
  const view=()=>f.room.sessionInfo('main')
  const flow=body=>f.room.group.workflow.act({...scope(),...body})
  const start=async()=>{
    const draft=await flow({op:'draft',goal:'核对订单和分页',tasks:[
      {id:'A',task:'更新订单',member:f.b,writeScopes:[file]},
      {id:'B',task:'核对无关资料',member:f.db.snapshot(f.team).agents.find(m=>m.name==='丙').id}]})
    await flow({...draft,op:'confirm',stepwise:false})
    return draft.id
  }
  const choice=async id=>planContinuations144(await view()).find(x=>x.w.id===id)
  const waiting=id=>f.db.get("SELECT reason FROM group_workflow_wait WHERE workflow=? AND node='A'",id)?.reason
  const owner=(sid='main',path=file)=>f.room.sessionPost(sid,{text:'@甲 修改 '+path})
  const rows=id=>f.room.group.workflow.runs(id)
  const proceed=async id=>flow(continueAction144(await choice(id)).body)
  return {f,scope,view,flow,start,choice,waiting,owner,rows,proceed,repo}
}

async function legacyCommandWait(t,sid='main'){
  const x=setup(t),{f,owner,start,rows}=x
  const old=await owner(sid)
  await f.pending(1)
  const id=await start()
  await f.pending(2)
  const done=rows(id)[0]
  await f.deliver(done,'独立工作已完成')
  const delivery=f.db.get('SELECT request FROM group_deliveries WHERE run=?',old.run)
  for(let i=0;i<5;i++)f.db.sql(`INSERT INTO workspace_tool_events(run,agent,slot,request,path,name,state,started,ended)
    VALUES(?,?,'legacy',?,'','pwsh','done',?,?)`,old.run,f.a,delivery.request,100+i,101+i)
  await f.restart()
  await f.room.group.plan.recover()
  f.db.sql("UPDATE group_workflow_wait SET reason=? WHERE workflow=? AND node='A'",legacy,id)
  const command=continueAction144(await x.choice(id)).body
  return {...x,id,old,done,command}
}
test('a closed historical command needs one explicit review and never replays the original or finished sibling',async t=>{
  const {f,id,old,done,command,flow,rows,waiting}=await legacyCommandWait(t)
  const {fileReview}=await flow(command)
  assert.ok(fileReview?.token,waiting(id))
  assert.equal(fileReview.node,'A')
  assert.equal(fileReview.actions,5)
  assert.deepEqual(fileReview.owners,[old.run])
  assert.equal(rows(id).length,1)
  assert.equal(f.calls.length,2)
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_retired').n,0)
  const confirm={...command,fileApproval:fileReview.token}
  await Promise.allSettled(Array.from({length:64},()=>flow(confirm)))
  await f.pending(3)
  assert.equal(waiting(id),undefined)
  assert.equal(f.db.detail(old.thread).status,'interrupted')
  assert.equal(rows(id).find(r=>r.node==='B').run,done.run)
  assert.equal(f.calls.filter(c=>c.task.run===old.run).length,1)
  await assert.rejects(flow(confirm))
})

test('a file changed after the preview requires another review even if the plan revision stayed the same',async t=>{
  const {f,id,repo,old,command,flow,rows}=await legacyCommandWait(t,'other')
  const first=(await flow(command)).fileReview
  assert.deepEqual(first.owners,[])
  assert.ok(!JSON.stringify(first).includes(old.run))
  writeFileSync(join(repo,file),'changed outside the plan')
  const second=(await flow({...command,fileApproval:first.token})).fileReview
  assert.notEqual(second.token,first.token)
  assert.equal(rows(id).length,1)
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_retired').n,0)
  await flow({...command,fileApproval:second.token})
  await f.pending(3)
  assert.equal(rows(id).length,2)
})

test('history review cannot clear a missing receipt, unfinished write, conflicting file or busy branch',async t=>{
  const {f,id,old,flow,rows,choice,command}=await legacyCommandWait(t)
  const review=(await flow(command)).fileReview
  const blocked=async()=>{
    const current=continueAction144(await choice(id)).body
    const result=await flow({...current,fileApproval:review.token})
    assert.equal(result.fileReview,undefined)
    assert.equal(rows(id).length,1)
    assert.equal(f.db.get('SELECT count(*) n FROM group_writer_retired').n,0)
    assert.equal(f.calls.length,2)
  }
  const db=f.db
  const {branch}=db.get('SELECT branch FROM group_deliveries WHERE run=?',old.run)
  f.ctx.agents.set(branch,{status:'running'})
  await blocked()
  f.ctx.agents.delete(branch)
  db.sql('INSERT INTO group_merge_conflicts VALUES(?,?,?)',old.run,file,'overlap')
  await blocked()
  db.sql('DELETE FROM group_merge_conflicts WHERE run=?',old.run)
  db.sql("UPDATE workspace_tool_events SET state='running',ended=NULL WHERE run=?",old.run)
  await blocked()
  db.sql("UPDATE workspace_tool_events SET state='done',ended=started+1 WHERE run=?",old.run)
  db.sql("INSERT INTO group_writer_checks(session,run,root,aliases) SELECT 'main',run,root,aliases FROM group_writer_claims WHERE run=?",old.run)
  await blocked()
  assert.equal(db.get('SELECT count(*) n FROM group_writer_checks').n,1)
  assert.match(db.get("SELECT reason FROM group_workflow_wait WHERE workflow=? AND node='A'",id).reason,/写入回执待核对/)
})

test('unrelated confirmation cannot be applied to the same scope in a second workflow',async t=>{
  const {id,command,flow,rows,choice}=await legacyCommandWait(t)
  const first=(await flow(command)).fileReview
  const draft=await flow({op:'draft',goal:'其他计划',tasks:[
    {id:'A',task:'补充订单',member:(await choice(id)).w.tasks[0].member,writeScopes:[file]},
    {id:'B',task:'核对订单状态',after:['A']}]})
  await flow({...draft,op:'confirm',stepwise:false})
  const other=continueAction144(await choice(draft.id)).body
  const review=(await flow({...other,fileApproval:first.token})).fileReview
  assert.ok(review&&review.token!==first.token)
  assert.equal(rows(draft.id).length,0)
  assert.equal(rows(id).length,1)
})

test('a persisted file wait survives a restart, then an explicit check admits only the unstarted step',async t=>{
  const {f,start,owner,waiting,rows,choice,proceed}=setup(t)
  const original=await owner()
  await f.pending(1)
  const id=await start()
  await f.pending(2)
  assert.match(waiting(id),/并行修改/)
  const [done]=rows(id)
  await f.deliver(done,'核对完成')
  await f.restart()
  await f.room.group.plan.recover()
  assert.equal(f.db.detail(original.thread).status,'interrupted')
  assert.match(waiting(id),/原分工已中断/)
  assert.equal((await choice(id)).kind,'pending')
  await proceed(id)
  assert.equal(waiting(id),undefined)
  await f.pending(3)
  assert.equal(rows(id).find(r=>r.node==='B').run,done.run)
  assert.equal(f.db.detail(original.thread).status,'interrupted')
  assert.equal(f.calls.filter(c=>c.task.run===original.run).length,1)
})

test('a legacy wait with a live owner first still checks the interrupted owner in another session',async t=>{
  const {f,flow,owner,choice,waiting,rows}=setup(t)
  const old=await owner('other',second)
  await f.pending(1)
  await f.restart()
  const live=await owner('other')
  await f.pending(2)
  const draft=await flow({op:'draft',goal:'处理两个文件',tasks:[
    {id:'A',task:'核对订单',member:f.a,writeScopes:[file]},
    {id:'B',task:'核对付款',member:f.b,writeScopes:[second]}]})
  const {id}=draft
  await flow({...draft,op:'confirm',stepwise:false})
  assert.match(waiting(id),/等待其他成员/)
  assert.equal(f.db.sql("UPDATE group_workflow_wait SET reason=? WHERE workflow=? AND node='B'",legacy,id).changes,1)
  const target=await choice(id)
  assert.equal(f.db.get("SELECT reason FROM group_workflow_wait WHERE workflow=? AND node='B'",id).reason,legacy)
  assert.ok(target.w.tasks[1].fileTicket)
  assert.equal(target.w.tasks[1].reason,'原分工已中断，文件待核对。请查看原分工记录并读回文件，确认后点「继续计划」。不会重跑原分工。')
  assert.equal(target.kind,'pending')
  assert.doesNotMatch(target.reason,/甲|payments|orders/)
  const action=continueAction144(target).body
  await flow(action)
  assert.deepEqual(rows(id).map(r=>r.node),['B'])
  await f.pending(3)
  await assert.rejects(flow(action))
  assert.equal(f.db.detail(old.thread).status,'interrupted')
  assert.equal(f.db.detail(live.thread).status,'running')
  assert.match(waiting(id),/等待其他成员/)
  await f.deliver(live,'订单已处理')
  await f.pending(4)
  assert.deepEqual(rows(id).map(r=>r.node),['B','A'])
  assert.equal(new Set(f.calls.map(c=>c.task.run)).size,4)
})

test('old declarations are reconstructed but an open branch, missing acceptance or unfinished clock prevents retirement',async t=>{
  const {f,start,owner,waiting,rows,proceed}=setup(t)
  const original=await owner()
  await f.pending(1)
  await f.restart()
  f.db.sql('DELETE FROM group_writer_claims WHERE run=?',original.run)
  const id=await start()
  await f.pending(2)
  const {branch,accepted}=f.db.get('SELECT * FROM group_deliveries WHERE run=?',original.run)
  const {ended}=f.db.get('SELECT ended FROM work_times WHERE run=?',original.run)
  const blocked=async()=>{
    await proceed(id)
    assert.match(waiting(id),/原分工已中断/)
    assert.deepEqual(rows(id).map(r=>r.node),['B'])
    assert.equal(f.db.get('SELECT count(*) n FROM group_writer_retired').n,0)
  }
  const agent={status:'running'}
  f.ctx.agents.set(branch,agent)
  await blocked()
  agent.status='idle'
  agent.inbox={nextStep:[{}]}
  await blocked()
  f.ctx.agents.delete(branch)
  f.db.sql('UPDATE group_deliveries SET accepted=NULL WHERE run=?',original.run)
  await blocked()
  f.db.sql('UPDATE group_deliveries SET accepted=? WHERE run=?',accepted,original.run)
  f.db.sql('UPDATE work_times SET ended=NULL WHERE run=?',original.run)
  await blocked()
  f.db.sql('UPDATE work_times SET ended=? WHERE run=?',ended,original.run)
  const log=f.db.get('SELECT data FROM group_execution_logs WHERE run=?',original.run)
  for(const writes of [{drifted:1},{unconfirmed:1}]){
    f.db.sql("UPDATE group_execution_logs SET data=json_set(data,'$.checkpoint.writes',json(?)) WHERE run=?",JSON.stringify(writes),original.run)
    await blocked()
  }
  f.db.sql('UPDATE group_execution_logs SET data=? WHERE run=?',log.data,original.run)
  await proceed(id)
  await f.pending(3)
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_retired').n,1)
  assert.equal(waiting(id),undefined)
})

test('a legacy workflow with only an explicit file scope remains exclusive through recovery',async t=>{
  const {f,start,flow,waiting,rows}=setup(t)
  const other={session:'other',bindingId:f.room.workspace.route('other').bindingId}
  const first=await flow({...other,op:'draft',goal:'处理订单',tasks:[
    {id:'source',task:'核对金额',member:f.a,writeScopes:[file]}]})
  await flow({...first,...other,op:'confirm',stepwise:false})
  await f.pending(1)
  const [owner]=rows(first.id)
  f.db.sql('DELETE FROM group_writer_claims WHERE run=?',owner.run)
  const id=await start()
  assert.match(waiting(id),/等待其他成员/)
  await f.pending(2)
  await f.deliver(rows(id)[0],'无关分工已完成')
  await f.restart()
  await f.room.group.plan.recover()
  assert.match(waiting(id),/原分工已中断/)
  assert.equal(f.calls.length,2)
  assert.equal(f.db.detail(owner.thread).status,'interrupted')
})

test('a file recheck still stops at plan approval and cannot consume an old ticket twice',async t=>{
  const {f,owner,flow,choice,rows}=setup(t,{approval:true})
  const old=await owner()
  await f.wait(old)
  f.flow.approve(old.thread,old.run,'plan',true)
  await f.pending(1)
  await f.restart()
  const draft=await flow({op:'draft',goal:'审批后更新订单',tasks:[
    {id:'A',task:'补充订单',member:f.b,writeScopes:[file]},
    {id:'B',task:'核对结果',member:f.a,after:['A']}]})
  await flow({...draft,op:'confirm',stepwise:false})
  const action=continueAction144(await choice(draft.id)).body
  await flow(action)
  const [a]=rows(draft.id)
  await f.wait(a)
  assert.equal((await choice(draft.id)).kind,'approval')
  assert.equal(f.db.detail(a.thread).status,'approval')
  await assert.rejects(flow(action))
  assert.equal(f.calls.length,1)
  assert.equal(rows(draft.id).length,1)
})

test('a lost release notification can be rechecked with an unrelated step still running',async t=>{
  const {f,start,owner,waiting,rows,choice,proceed}=setup(t)
  const original=await owner()
  await f.pending(1)
  const id=await start()
  await f.pending(2)
  const wf=f.room.group.workflow,settle=wf.settle
  wf.settle=()=>{}
  await f.deliver(original,'原修改完成')
  wf.settle=settle
  assert.match(waiting(id),/并行修改/)
  assert.equal((await choice(id))?.kind,'pending')
  await proceed(id)
  await f.pending(3)
  assert.equal(rows(id).length,2)
})

test('archiving the inbox reminder does not make a live plan with a file wait impossible to resume',async t=>{
  const {f,scope,view,start,owner,waiting,rows,choice}=setup(t)
  await owner()
  await f.pending(1)
  const id=await start()
  await f.pending(2)
  await f.deliver(rows(id)[0],'核对完成')
  const data=await view(),w=data.workflows.find(w=>w.id===id)
  const {version,revision}=data.inboxArchive[w.anchor]
  await archiveInbox(f.room.group,{...scope(),op:'archive',anchor:w.anchor,version,revision})
  assert.ok((await view()).inboxArchive[w.anchor].archived)
  assert.match(waiting(id),/并行修改/)
  assert.equal((await choice(id))?.kind,'pending')
})

test('a live owner cannot be evicted by 64 concurrent clicks, and a missed signal still schedules only once',async t=>{
  const {f,owner,start,rows,choice,flow,waiting}=setup(t)
  const original=await owner()
  await f.pending(1)
  const id=await start()
  await f.pending(2)
  const command=continueAction144(await choice(id)).body
  await Promise.all(Array.from({length:64},()=>flow(command)))
  assert.equal(rows(id).length,1)
  assert.match(waiting(id),/并行修改/)
  const wf=f.room.group.workflow,settle=wf.settle
  wf.settle=()=>{}
  try{await f.deliver(original,'原修改完成')}finally{wf.settle=settle}
  assert.match(waiting(id),/并行修改/)
  for(let i=0;i<60&&f.calls.length<3;i++)await delay(100)
  await f.pending(3)
  assert.equal(wf.writerWaiters.size,0)
  assert.equal(waiting(id),undefined)
  await assert.rejects(flow(command))
  assert.equal(rows(id).length,2)
  assert.equal(f.calls.length,3)
})
