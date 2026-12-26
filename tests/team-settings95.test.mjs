import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'
import {teamSettings} from '../plugin/team-settings.js'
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
  const patch={approval:false,timeout:1200,idleTimeout:180,totalTimeout:2400,retries:0}
  const {preview,save}=await draft('team',patch,'confirm')
  assert.equal(preview.source,'team')
  assert.equal(preview.effective,'confirm')
  assert.equal(preview.risks.length,1)
  assert.equal((await status()).tester,undefined)
  assert.deepEqual(f.db.profiles(),original)
  await assert.rejects(save({confirmed:false}),/确认/)
  await assert.rejects(save({confirmation:null}),/确认/)
  await assert.rejects(save({patch:{...patch,timeout:1300}}),/确认/)
  assert.deepEqual(synced,[])
  const result=await save()
  assert.deepEqual(synced,[f.team])
  assert.equal(result.approval,false)
  const snap=f.db.snapshot(f.team)
  assert.equal(snap.agents.length,3)
  assert.deepEqual(deadlineLimits(snap.agents.find(a=>a.id===f.a),snap),{timeout:900,idleTimeout:180,totalTimeout:2400})
  assert.ok(!snap.reviewEnabled&&!snap.testerEnabled&&!snap.approval)
  assert.equal(snap.retries,0)
  for(const profile of original.filter(a=>a.kind==='agent'))
    assert.deepEqual(f.db.profiles().find(a=>a.id===profile.id),profile)
  await f.restart()
  assert.equal((await f.room.sessionInfo('other')).dispatchPolicy.mode,'confirm')
  await assert.rejects(draft('team',{tester:true}))
  await assert.rejects(draft('team',{review:true}))
  assert.equal(f.db.snapshot(f.team).agents.length,3)
  assert.equal(f.calls.length,0)
})

test('workspace context and delegation remain editable without a browser configuration',async t=>{
  const {status,draft}=setup(t)
  const edit=await draft('workspace',{lean:true},'simple')
  assert.equal(edit.preview.qa,undefined)
  await edit.save()
  assert.equal((await status()).lean,true)
  await assert.rejects(draft('workspace',{qa:{mode:'paired'}}))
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
  const stale=await draft('team',{approval:true})
  const member=f.db.profiles().find(a=>a.id===f.a)
  f.db.save({...member,acceptance:true},f.models)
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
