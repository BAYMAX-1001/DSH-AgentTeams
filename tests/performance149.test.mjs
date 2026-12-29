import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture} from './dispatch-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {planContinuations144,continueAction144} from '../frontend/composer/continue-plan.mjs'
import {ownerDelays} from '../plugin/workflow-file-waits.js'

test('128 distinct files under the same interrupted owner scan 10,000 operations once per user check',async t=>{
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
  const old=await f.room.sessionPost('other',{text:'@甲 修改 src 目录'})
  await f.pending(1)
  const {request}=f.db.get('SELECT request FROM group_deliveries WHERE run=?',old.run)
  f.db.sql("WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<10000) "+
    "INSERT INTO workspace_tool_events(run,agent,slot,request,path,name,state,started,ended) "+
    "SELECT ?,?,'legacy',?,'','read',case when n=1 then 'failed' else 'done' end,n,n+1 FROM seq",old.run,f.a,request)
  f.db.sql("INSERT INTO workspace_delivery_operations SELECT id,'read' FROM workspace_tool_events WHERE run=? AND state='done'",old.run)
  await f.restart()
  const paths=Array.from({length:128},(_,i)=>'src/f'+i+'.js')
  for(const path of paths)writeFileSync(join(repo,path),'base')
  const draft=await flow({op:'draft',goal:'处理订单',tasks:paths.map((path,i)=>({
    id:'N'+i,member:f.b,task:'修改模块 '+i,writeScopes:[path]}))})
  await flow({...draft,op:'confirm',stepwise:false})
  const command=async()=>continueAction144(planContinuations144(await f.room.sessionInfo('main')).find(x=>x.w.id===draft.id)).body
  const cmd=await command()
  assert.equal(cmd.fileWaits.length,128)
  const wf=f.room.group.workflow,claim=wf.claim.bind(wf),all=f.db.all.bind(f.db)
  let calls=0,reads=0,pages=0
  wf.claim=(...args)=>{calls++;return claim(...args)}
  f.db.all=(q,...args)=>{
    const rows=all(q,...args)
    if(q.includes('e.id>? ORDER BY e.id LIMIT 256')){reads+=rows.length;pages++}
    return rows
  }
  const run=async iteration=>{
    const start=performance.now()
    const response=await flow({...cmd,fileRecovery:true})
    t.diagnostic('128 waiters × 10k events, pass '+iteration+' in '+(performance.now()-start).toFixed(1)+' ms')
    assert.equal(calls,iteration)
    assert.equal(reads,iteration*10000)
    assert.equal(pages,iteration*40)
    assert.deepEqual(response.fileReview.paths,[paths[0]])
    assert.deepEqual((await command()).fileWaits,cmd.fileWaits)
    assert.equal(wf.runs(draft.id).length,0)
    return response.fileReview
  }
  const first=await run(1)
  const second=await run(2)
  assert.equal(first.token,second.token)
  f.db.sql("UPDATE workspace_tool_events SET ended=ended+1 WHERE run=? AND started=9999",old.run)
  const third=await run(3)
  assert.notEqual(first.token,third.token)
  const next={...cmd,fileRecovery:true,fileWaits:[cmd.fileWaits[0]]}
  const stale=await flow({...next,fileApproval:first.token})
  assert.equal(stale.fileReview.token,third.token)
  assert.equal(wf.runs(draft.id).length,0)
  await flow({...next,fileApproval:third.token})
  await f.pending(2)
  assert.deepEqual(wf.runs(draft.id).map(r=>r.node),['N0'])
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_releases').n,1)
})

test('a deferral never covers independent paths and expires after a launch or database change',t=>{
  const f=fixture(t)
  const hints=ownerDelays(f.db)
  const blocked={task:'修改文件',writeScopes:['src/next.js']}
  const unrelated={task:'修改文件',writeScopes:['docs/a.md']}
  const evidence={deferrals:[paths=>paths.some(p=>p.startsWith('src/'))]}
  hints.remember(evidence)
  assert.equal(hints.holds(blocked),true)
  assert.equal(hints.holds(unrelated),false)
  hints.clear()
  assert.equal(hints.holds(blocked),false)
  hints.remember(evidence)
  f.db.sql('UPDATE profiles SET name=name WHERE id=?',f.a)
  assert.equal(hints.holds(blocked),false)
})
