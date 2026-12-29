import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture} from './dispatch-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {planContinuations144,continueAction144} from '../frontend/composer/continue-plan.mjs'
import {listActivity} from '../plugin/session-activity.js'
import {archiveInbox} from '../plugin/inbox-archive.js'
// A correctly completed, newer question can hide an archived interrupted
// run. Permissions and recovery decisions must still refer to that run.
async function orphan(t,name,state,scope='src 目录',size=1){
  const f=fixture(t)
  const repo=join(f.path,'repo')
  mkdirSync(join(repo,'src'),{recursive:true})
  for(const sid of ['main','other']){
    const r=f.room.group.current(sid)
    f.db.tx(()=>saveBinding(f.room,r,{path:repo,confirmed:true,scope:'session',
      locationVersion:locations(f.room,r).locationVersion}))
  }
  const flow=body=>f.room.group.workflow.act({session:'main',team:f.team,
    bindingId:f.room.workspace.route('main').bindingId,confirmed:true,...body})
  const old=await f.room.sessionPost('other',{text:'@甲 修改 '+scope})
  await f.pending(1)
  const {request}=f.db.get('SELECT request FROM group_deliveries WHERE run=?',old.run)

  f.db.sql("INSERT INTO workspace_tool_events(run,agent,slot,request,path,name,state,started,ended) VALUES(?,?,'legacy',?,'',?,?,?,?)",old.run,f.a,request,name,state,Date.now()-10,state==='running'?null:Date.now())
  if(state==='done'&&name==='read')f.db.sql("INSERT INTO workspace_delivery_operations SELECT id,'read' FROM workspace_tool_events WHERE run=?",old.run)
  await f.restart()
  const badge=async ()=>{await f.room.sessionInfo('other');return (await listActivity(f.room,['other'],true)).entries[0]?.state}
  const pre=await badge()
  const later=await f.room.sessionPost('other',{text:'@乙 解释订单状态'})
  await f.pending(2)
  await f.deliver(later,'已完成说明。')
  assert.equal(pre,'failed')
  const data=await f.room.sessionInfo('other')
  const anchor=data.projects.find(x=>x.run===old.run)?.anchor||'r:'+old.run
  if(data.inboxArchive[anchor])await archiveInbox(f.room.group,{session:'other',team:f.team,bindingId:data.bindingId,anchor,op:'archive',...data.inboxArchive[anchor]})
  assert.equal(await badge(),'done')
  assert.equal(f.db.detail(later.thread).status,'done')
  assert.equal(f.db.detail(old.thread).status,'interrupted')
  const paths=Array.from({length:size},(_,i)=>'src/f'+i+'.js')
  for(const path of paths)writeFileSync(join(repo,path),'base')
  const draft=await flow({op:'draft',goal:'处理订单',tasks:paths.map((path,i)=>({
    id:'N'+i,member:f.b,task:'修改模块 '+i,writeScopes:[path]}))})
  await flow({...draft,op:'confirm',stepwise:false})
  const command=async()=>continueAction144(planContinuations144(await f.room.sessionInfo('main')).find(x=>x.w.id===draft.id)).body


  const check=async extra=>flow({...await command(),fileRecovery:true,...extra})
  const nodes=()=>f.room.group.workflow.runs(draft.id).map(r=>r.node)
  return {f,check,nodes,old,paths,repo,flow,command}
}

for(const [tool,state,scope] of [
  ['read','running','src/f0.js'],['read','running','src 目录'],['pwsh','failed'],['custom_tool','done'],['edit','running']
])test('completed origin with archived interruption: '+[tool,state,scope].join(' '),async t=>{
  const {f,check,nodes,old,paths,repo,flow,command}=await orphan(t,tool,state,scope)
  const {fileBlock:b}=await check()
  assert.equal(b.code,'operation')
  assert.equal(b.canInspect,true)
  assert.deepEqual(b.paths,paths)
  const [source]=b.sources
  assert.equal(source.run,old.run)
  assert.equal(source.uncertain[0].name,tool)
  assert.equal(source.uncertainCount,1)
  assert.equal(source.session,'other')
  assert.deepEqual(source.required,paths)
  assert.deepEqual(nodes(),[])
  const {fileReview:first}=await check({fileInspect:b.inspectToken})
  assert.deepEqual(first.paths,paths)
  assert.equal(first.sources[0].versions[0].size,4)
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_releases').n,0)
  writeFileSync(join(repo,paths[0]),'other version')
  const {fileBlock:next}=await check({fileInspect:first.inspectToken,fileApproval:first.token})
  assert.notEqual(next.inspectToken,first.inspectToken)
  const {fileReview:r}=await check({fileInspect:next.inspectToken})
  assert.equal(r.sources[0].versions[0].size,13)
  assert.deepEqual(nodes(),[])
  const approval={...await command(),fileRecovery:true,fileInspect:r.inspectToken,fileApproval:r.token}
  await Promise.allSettled(Array.from({length:12},()=>flow(approval)))
  await f.pending(3)
  assert.deepEqual(nodes(),['N0'])
  assert.equal(f.calls.filter(c=>c.task.run===old.run).length,1)
  assert.equal(f.db.detail(old.thread).status,'interrupted')
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_releases').n,1)
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_retired').n,0)
})

test('old file approval cannot bypass an active member or an arriving receipt',async t=>{
  const {f,old,check,nodes}=await orphan(t,'read','running')
  const {fileBlock:b}=await check()
  const {fileReview:r}=await check({fileInspect:b.inspectToken})
  const {branch}=f.db.get('SELECT branch FROM group_deliveries WHERE run=?',old.run)
  f.ctx.agents.set(branch,{status:'running'})
  const retry={fileInspect:r.inspectToken,fileApproval:r.token}
  assert.equal((await check(retry)).fileBlock.code,'active')
  f.ctx.agents.delete(branch)
  f.db.sql("UPDATE workspace_tool_events SET state='failed',ended=started+1 WHERE run=?",old.run)
  const {fileReview:newReview}=await check(retry)
  assert.ok(newReview.token&&newReview.token!==r.token)
  assert.equal(newReview.inspectToken,undefined)
  assert.deepEqual(nodes(),[])
})

test('128 distinct paths blocked by last incomplete read share a single scan per recheck',async t=>{
  const {f,old,check,nodes}=await orphan(t,'read','running','src 目录',128)
  const {request}=f.db.get('SELECT request FROM group_deliveries WHERE run=?',old.run)
  f.db.sql("UPDATE workspace_tool_events SET state='done',ended=started+1 WHERE run=?",old.run)
  f.db.sql("WITH RECURSIVE seq(n) AS (VALUES(2) UNION ALL SELECT n+1 FROM seq WHERE n<10000) "+
    "INSERT INTO workspace_tool_events(run,agent,slot,request,path,name,state,started,ended) "+
    "SELECT ?,?,'legacy',?,'','read',case when n=10000 then 'running' else 'done' end,n,case when n=10000 then null else n+1 end FROM seq",old.run,f.a,request)
  f.db.sql("INSERT INTO workspace_delivery_operations SELECT id,'read' FROM workspace_tool_events WHERE run=? AND state='done'",old.run)
  const all=f.db.all.bind(f.db)
  let reads=0
  f.db.all=(q,...args)=>{
    const rows=all(q,...args)
    if(q.includes('e.id>? ORDER BY e.id LIMIT 256'))reads+=rows.length
    return rows
  }
  for(let i=1;i<=2;i++){
    const {fileBlock:b}=await check()
    assert.equal(b.canInspect,true)
    assert.equal(b.code,'operation')
    assert.deepEqual(b.paths,['src/f0.js'])
    assert.equal(reads,i*10000)
  }
  assert.deepEqual(nodes(),[])
})
