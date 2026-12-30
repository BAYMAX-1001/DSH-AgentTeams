import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {writeFileSync} from 'node:fs'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {host,workerHost} from './compaction-host.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {planContinuations144,continueAction144} from '../frontend/composer/continue-plan.mjs'
import {installPolicy} from '../plugin/policy.js'

const file='src/orders.txt'
const base='A=old\nunchanged 🐟\nB=old\n'
const first=base.replace('A=old','A=one')
const second=s=>s.replace('B=old','B=two')
async function compact(h,n=2){
  for(let i=0;i<n;i++){
    if(h.requests.length)h.chunks()
    assert.ok(await h.compact())
  }
}
async function branch(t,f,job){
  const actor=f.agent(job)
  const h=await workerHost(t,f,f.calls.find(c=>c.task.run===job.run))
  actor.session.snapshotEvents=()=>h.session.snapshotEvents()
  return {actor,h}
}
const task=(member,part)=>({member,task:'修改 '+file+' 的 '+part,writeScopes:[file]})

for(const overlap of [false,true])
test('18 compressed workers submit concurrent drafts, overlap='+overlap,hostOptions,async t=>{
  const f=await mergeHost(t,{base,file})
  const jobs=await f.send([task('甲','A'),task('乙',overlap?'首行':'B')])
  await f.pending(2)
  const actors=await Promise.all(jobs.map(j=>branch(t,f,j)))
  await Promise.all(actors.map(({actor})=>f.ok(actor,'read')))
  const drafts=[first,overlap?base.replace('A=old','A=two'):second(base)]
  await Promise.all(actors.map(({h})=>compact(h,3)))
  const submit=i=>f.run(actors[i].actor,'write',{content:drafts[i]})
  const results=await Promise.all([submit(0),submit(1)])
  const ok=[0,1].filter(i=>!results[i].isError)
  assert.equal(ok.length,overlap?1:2)
  const expected=overlap?drafts[ok[0]]:second(first)
  assert.equal(f.text(),expected)
  await Promise.all(actors.map(({h})=>compact(h)))
  const retries=await Promise.all(Array.from({length:24},(_,i)=>submit(ok[i%ok.length])))
  for(const r of retries){
    assert.equal(r.isError,true)
    assert.match(JSON.stringify(r),/重复执行/)
  }
  assert.equal(f.text(),expected)
  for(const {h} of actors)h.dispose()
})

test('18 a compressed leader cannot overwrite delivered changes after reopening the store',hostOptions,async t=>{
  const f=await mergeHost(t,{base,file})
  const lead=await host(t,{f})
  const [job]=await f.send([task('甲','A')])
  await f.pending(1)
  const {actor,h}=await branch(t,f,job)
  await Promise.all([f.ok(f.main,'read'),f.ok(actor,'read')])
  await compact(lead)
  lead.sync()
  await f.ok(actor,'write',{content:first})
  await compact(h)
  h.dispose()
  assert.equal((await f.deliver(job,'完成修改')).status,'done')
  await f.restart()
  await f.ok(f.main,'read')
  assert.equal((await f.run(f.main,'write',{content:second(base)})).isError,true)
  assert.equal(f.text(),first)
  await f.ok(f.main,'write',{content:second(first)})
  assert.equal(f.text(),second(first))
  assert.equal(f.calls.length,1)
})

test('18 cross-session interrupted plan after compaction invalidates stale review and resumes only once',hostOptions,async t=>{
  const f=await mergeHost(t,{base,file})
  const sid='other',route=f.room.group.current(sid)
  f.db.tx(()=>saveBinding(f.room,route,{path:f.repo,confirmed:true,scope:'session',
    locationVersion:locations(f.room,route).locationVersion}))
  const [owner]=await f.send([task('甲','A')])
  await f.pending(1)
  const {actor,h}=await branch(t,f,owner)
  await f.ok(actor,'read')
  await compact(h)
  await f.ok(actor,'edit',{old_string:'A=old',new_string:'A=one'})
  const other=join(f.repo,'src','notes.txt')
  await f.ok(actor,'write',{file_path:other,content:'original'})
  await compact(h)
  h.dispose()
  // Preserve the operation log, simulate missing per-file proofs at restart.
  f.db.sql('DELETE FROM workspace_write_proofs WHERE event IN (SELECT id FROM workspace_tool_events WHERE run=?)',owner.run)
  const act=body=>f.room.group.workflow.act({session:sid,team:f.team,
    bindingId:f.room.workspace.route(sid).bindingId,confirmed:true,...body})
  const draft=await act({op:'draft',goal:'核对订单',tasks:[
    {id:'A',...task(f.b,'B')},{id:'B',member:f.a,task:'复核',after:['A']}]})
  await act({...draft,op:'confirm',stepwise:false})
  await f.restart()
  installPolicy(f.ctx,f.db,f.flow.health)
  await f.room.group.plan.recover()
  const check=async args=>{
    const choice=planContinuations144(await f.room.sessionInfo(sid)).find(x=>x.w.id===draft.id)
    assert.equal(choice.kind,'pending')
    return act({...continueAction144(choice).body,fileRecovery:true,...args})
  }
  const review=async b=>(await check({fileInspect:b.inspectToken})).fileReview
  const approve=r=>check({fileInspect:r.inspectToken,fileApproval:r.token})
  // The test registry survives a store restart. A live branch must still block
  // recovery until the host actually removes it.
  assert.equal((await check()).fileBlock.code,'active')
  assert.ok(f.ctx.agents.delete(actor.session.id))
  const {fileBlock:b}=await check()
  assert.equal(b.canInspect,true)
  assert.equal(b.sources[0].run,owner.run)
  const r=await review(b)
  writeFileSync(other,'changed')
  const {fileBlock:updated}=await approve(r)
  assert.notEqual(updated.inspectToken,b.inspectToken)
  assert.equal(f.calls.length,1)
  const current=await review(updated)
  await Promise.allSettled(Array.from({length:24},()=>approve(current)))
  await f.pending(2)
  assert.equal(f.calls.filter(c=>c.task.run===owner.run).length,1)
  assert.deepEqual(f.room.group.workflow.runs(draft.id).map(row=>row.node),['A'])
  assert.equal(f.text(),first)
  assert.equal(f.db.detail(owner.thread).status,'interrupted')
})
