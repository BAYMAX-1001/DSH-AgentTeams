import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {pollVersion,withReadProgress} from '../plugin/poll-version.js'
import {audit} from '../plugin/policy.js'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import assert from 'node:assert/strict'
import test from 'node:test'

test('native audits, execution logs and receipts are scoped to a running reader even with a write declaration',hostOptions,async t=>{
  const file='src/orders.js'
  const f=await mergeHost(t,{file,base:'const orders = 1;\n'})
  const {room,db}=f
  const route=room.group.current('other')
  db.tx(()=>saveBinding(room,route,{path:f.repo,confirmed:true,scope:'session',locationVersion:locations(room,route).locationVersion}))
  const wf=room.group.workflow
  const act=body=>wf.act({session:'other',team:f.team,bindingId:route.bindingId,confirmed:true,...body})
  const draft=await act({op:'draft',goal:'核对订单',tasks:[
    {id:'A',member:f.a,task:'调整 '+file,writeScopes:[file]},
    {id:'B',member:f.b,task:'核对资料'}]})
  await act({...draft,op:'confirm',stepwise:false})
  await f.pending(2)
  const version=sid=>[pollVersion(db,sid),pollVersion(db,sid,true)]
  const changed=(sid,prior)=>version(sid).forEach((v,i)=>assert.notEqual(v,prior[i]))
  const jobs=wf.runs(draft.id)
  for(const job of jobs){
    const actor=f.agent(job)
    actor.session.header.parentSession='other'
    const main=version('main')
    for(let i=0;i<36;i++){
      const before=version('other')
      await f.ok(actor,'read')
      changed('other',before)
      assert.deepEqual(version('main'),main)
    }
    const count=db.get("SELECT count(*) n FROM events WHERE thread=(SELECT thread FROM team_session_runs WHERE run=?) AND action IN ('调用工具','工具完成') AND detail='read'",job.run)
    assert.equal(count.n,72)
    assert.equal(db.get("SELECT count(*) n FROM workspace_tool_events WHERE run=? AND state='done' AND name='read'",job.run).n,36)
  }
  const writer=jobs.find(j=>j.node==='A')
  const link={run:writer.run,thread:db.get('SELECT thread FROM team_session_runs WHERE run=?',writer.run).thread,project:{kind:'team'},agent:f.a}
  const entry=()=>audit(db,link.thread,f.a,'工具完成','read')
  for(const change of [
    entry,
    ()=>withReadProgress(db,{...link,agent:f.b},{name:'read'},entry),
    ()=>withReadProgress(db,link,{name:'read',host:true},entry),
    ()=>withReadProgress(db,link,{name:'read'},()=>audit(db,link.thread,f.a,'工具完成','write')),
    ()=>withReadProgress(db,link,{name:'read'},()=>db.sql('UPDATE profiles SET name=name WHERE id=?',f.a)),
    ()=>f.ok(f.agent(writer),'edit',{old_string:'orders = 1',new_string:'orders = 2'})
  ]){
    const prior=version('main')
    await change()
    changed('main',prior)
  }
  assert.equal(f.text(),'const orders = 2;\n')
  await f.deliver(writer,'完成')
  const after=version('main')
  withReadProgress(db,link,{name:'read'},entry)
  changed('main',after)
})
