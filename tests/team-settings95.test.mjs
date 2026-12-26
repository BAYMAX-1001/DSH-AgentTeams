import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'
import {teamSettings} from '../plugin/team-settings.js'
import {approvalFor,permitsApproval,settingsFor} from '../plugin/acceptance-settings.js'
import {deadlineLimits} from '../plugin/deadline.js'

function setup(t,opts){
  const f=fixture(t,opts),synced=[]
  const source=(sid='main')=>{
    const {bindingId,team,workspaceId}=f.room.group.current(sid)
    return {session:sid,bindingId,team,workspaceId}
  }
  const invoke=(args,sid)=>teamSettings(f.room,{...source(sid),...args},team=>synced.push(team))
  const status=sid=>invoke({op:'status'},sid)
  const draft=async (scope,patch,preset)=>{
    const {version}=await status()
    const request={scope,patch,preset,version}
    const preview=await invoke({...request,op:'preview'})
    const save=(extra={})=>invoke({...request,op:'save',confirmed:true,confirmation:preview.confirmation,...extra})
    return {preview,save}
  }
  return {f,synced,status,draft,invoke}
}

test('team default and controls use the actual profile, preserve member permissions and survive restart',async t=>{
  const {f,status,draft,synced}=setup(t,{approval:true})
  const leader=f.db.profiles().find(a=>a.id===f.leader)
  f.db.save({...leader,acceptance:true},f.models)
  const original=f.db.profiles()
  const patch={approval:false,review:true,tester:true,timeout:1200,idleTimeout:180,totalTimeout:2400,retries:0}
  const {preview,save}=await draft('team',patch,'confirm')
  assert.equal(preview.source,'team')
  assert.equal(preview.effective,'confirm')
  assert.equal(preview.risks.length,3)
  assert.equal((await status()).tester,false)
  assert.deepEqual(f.db.profiles(),original)
  await assert.rejects(save({confirmed:false}),/确认/)
  await assert.rejects(save({confirmation:null}),/确认/)
  await assert.rejects(save({patch:{...patch,timeout:1300}}),/确认/)
  assert.deepEqual(synced,[])
  const result=await save()
  assert.deepEqual(synced,[f.team])
  assert.equal(result.approval,false)
  const snap=f.db.snapshot(f.team)
  assert.equal(snap.agents.length,4)
  const tester=snap.agents.find(a=>a.acceptance&&a.id!==snap.leader)
  assert.ok(tester&&tester.policy==='read'&&!tester.allowDelegate)
  assert.deepEqual(deadlineLimits(tester,snap),{timeout:900,idleTimeout:180,totalTimeout:2400})
  assert.ok(snap.reviewEnabled&&snap.testerEnabled&&!snap.approval)
  assert.equal(snap.retries,0)
  for(const profile of original.filter(a=>a.kind==='agent'))
    assert.deepEqual(f.db.profiles().find(a=>a.id===profile.id),profile)
  await f.restart()
  assert.equal((await f.room.sessionInfo('other')).dispatchPolicy.mode,'confirm')
  assert.equal((await status()).tester,true)
  const pause=await draft('team',{tester:false})
  assert.equal((await pause.save()).tester,false)
  const resume=await draft('team',{tester:true})
  await resume.save()
  assert.equal(f.db.snapshot(f.team).agents.length,4)
  assert.equal(f.calls.length,0)
})

test('workspace changes roll back as one unit, preserve revocations and never approve a run',async t=>{
  const {f,status,draft}=setup(t)
  const route=f.room.group.current('main')
  const original={mode:'isolated',...approvalFor(f.room,route)}
  const initial=await status()
  const edit=await draft('workspace',{lean:true,qa:{allowEdit:false,allowCreate:false,autoLearn:false}},'simple')
  assert.equal(edit.preview.qa.readOnly,true)
  assert.deepEqual(await status(),initial)
  const key=JSON.stringify([route.workspaceId,route.workspace,'another-team'])
  f.room.browser={jobs:new Map([[key,{}]])}
  await assert.rejects(edit.save(),/停止当前工作区验收/)
  assert.deepEqual(await status(),initial)
  assert.equal((await f.room.sessionInfo('other')).dispatchPolicy.autoPlan,true)
  f.room.browser.jobs.clear()
  await edit.save()
  const other=await status('other')
  assert.equal(other.effective,'simple')
  assert.equal(other.lean,true)
  assert.equal(other.qa.allowEdit,false)
  assert.equal(permitsApproval(f.room,route,original),false)
  const restore=await draft('workspace',{qa:{allowEdit:true,allowCreate:true,reviewDocuments:false,reviewCases:false,
    mode:'paired',autoRepair:true,maxRetests:1}})
  assert.ok(restore.preview.risks.length>=6)
  await assert.rejects(restore.save({confirmation:edit.preview.confirmation}),/确认/)
  await restore.save()
  assert.equal(permitsApproval(f.room,route,original),false)
  assert.equal(settingsFor(f.room,route).maxRetests,1)
  assert.equal(settingsFor(f.room,route).mode,'paired')
  assert.equal(settingsFor(f.room,route).autoRepair,true)
  assert.equal(f.calls.length,0)
  delete f.room.browser
})

test('busy leaders and changed snapshots cannot leave half-saved session or team edits',async t=>{
  const {f,draft,status}=setup(t)
  const initial=await status()
  const edit=await draft('session',{answer:'deep'},'simple')
  f.main.status='running'
  await assert.rejects(edit.save(),/完成当前回复/)
  f.main.status='idle'
  assert.deepEqual(await status(),initial)
  const selected=f.main.model.current
  f.main.model.current=()=>f.models[1]
  await assert.rejects(edit.save(),/已变化/)
  f.main.model.current=selected
  assert.equal((await edit.save()).answer,'deep')
  assert.equal((await f.room.sessionInfo('other')).answerMode.mode,'auto')
  const stale=await draft('team',{tester:true,approval:true})
  const resolve=f.room.runtime.catalog
  f.room.runtime.catalog=async()=>{
    const member=f.db.profiles().find(a=>a.id===f.a)
    f.db.save({...member,acceptance:true},f.models)
    return resolve()
  }
  await assert.rejects(stale.save(),/已变化/)
  const snap=f.db.snapshot(f.team)
  assert.equal(snap.approval,false)
  assert.equal(snap.agents.length,3)
})

test('invalid, out-of-layer and injected fields fail before making changes',async t=>{
  const {status,invoke}=setup(t)
  const before=await status()
  for(const [scope,patch,preset] of [
    ['team',{timeout:5}],['team',{idleTimeout:86401}],['team',{totalTimeout:-1}],['team',{retries:4}],
    ['team',{approval:0}],['team',{tester:1}],['team',{review:'false'}],['team',{lean:true}],['team',{},'inherit'],
    ['team',{allowDelegate:true}],['team',{leader:'someone'}],['team',{members:[]}],['team',{provisionTester:true}],
    ['workspace',{review:true}],['workspace',{lean:0}],['workspace',{qa:[]}],['workspace',{qa:{allowEdit:'yes'}}],
    ['workspace',{qa:{mode:'system'}}],['workspace',{qa:{maxRetests:10}}],['workspace',{qa:{grant:true}}],
    ['session',{answer:'unknown'}],['session',{tester:true}],['session',{qa:{mode:'paired'}}],
    ['session',null],['session',{}],['constructor',{approval:true}]
  ])await assert.rejects(invoke({scope,patch,preset,version:before.version,op:'save',confirmed:true}))
  assert.deepEqual(await status(),before)
})
