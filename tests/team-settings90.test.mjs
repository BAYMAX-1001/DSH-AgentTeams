import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'
import {teamSettings} from '../plugin/team-settings.js'
import {acceptanceSettings} from '../plugin/acceptance-settings.js'

function setup(t,opts){
  const f=fixture(t,opts)
  const scope=session=>{
    const {team,bindingId,workspaceId}=f.room.group.current(session)
    return {team,bindingId,workspaceId,session}
  }
  const get=(session='main')=>teamSettings(f.room,{...scope(session),op:'status'})
  const request=async(preset,target='session',session='main',extra={})=>{
    const {version}=await get(session)
    return teamSettings(f.room,{...scope(session),op:'save',confirmed:true,scope:target,preset,version,...extra})
  }
  return {f,get,request,scope}
}

test('plan settings have real precedence, can be reset and persist across restart',async t=>{
  const {f,get,request}=setup(t)
  const pending=await get()
  assert.equal(pending.effective,'auto')
  assert.equal(pending.source,'team')
  const preview=await request('confirm','workspace','main',{op:'preview',confirmed:false})
  assert.equal(preview.source,'workspace')
  assert.equal(preview.effective,'confirm')
  assert.deepEqual(await get(),pending)
  await request('confirm','workspace')
  assert.equal((await get('other')).source,'workspace')
  const {dispatchPolicy}=await f.room.sessionInfo('other')
  assert.equal(dispatchPolicy.mode,'confirm')
  assert.ok(!dispatchPolicy.local&&dispatchPolicy.workspaceOverride)
  await request('simple')
  assert.equal((await f.room.sessionInfo('main')).dispatchPolicy.autoPlan,false)
  const updated=await request('auto','workspace')
  assert.equal(updated.effective,'simple')
  assert.equal(updated.source,'session')
  assert.ok(updated.warnings.some(s=>s.includes('不会覆盖')))
  assert.equal((await get('other')).effective,'auto')
  await f.restart()
  assert.equal((await get()).effective,'simple')
  assert.equal((await request('inherit')).source,'workspace')
  assert.equal((await request('inherit','workspace')).source,'team')
  assert.equal((await get('other')).source,'team')
})

test('concurrent saves and stale settings from another session cannot apply',async t=>{
  const {get,request,scope,f}=setup(t)
  const {version}=await get()
  const base={...scope('main'),version,op:'save',confirmed:true,scope:'workspace',preset:'confirm'}
  for(const change of [{confirmed:false},{scope:'user'},{workspaceId:'other'},{team:'wrong'},
    {bindingId:'wrong'},{preset:'__proto__'},{preset:'toString'},{preset:null},{op:'activate'}])
    await assert.rejects(teamSettings(f.room,{...base,...change}))
  const other=await get('other')
  const saves=await Promise.allSettled([teamSettings(f.room,base),teamSettings(f.room,{...base,preset:'simple'})])
  assert.equal(saves.filter(x=>x.status==='fulfilled').length,1)
  await assert.rejects(request('inherit','workspace','other',{version:other.version}),/已变化/)
  await assert.rejects(request('simple','session','other',{version:(await get()).version}),/已变化/)
  const current=await get()
  await f.room.group.workflow.act({...scope('main'),op:'settings',mode:'confirm',autoPlan:true,
    version:(await f.room.sessionInfo('main')).dispatchPolicy.version})
  await assert.rejects(request('inherit','session','main',{version:current.version}),/已变化/)
})

test('changing workspace strategy never releases an existing draft or changes acceptance grants',async t=>{
  const {f,request,get,scope}=setup(t)
  const args={...scope('main'),op:'status'}
  const qa=await acceptanceSettings(f.room,args)
  const stale=await get()
  const changed=await acceptanceSettings(f.room,{...args,op:'save',version:qa.version,patch:{mode:'paired',allowScreenshots:false,allowCreate:false}})
  await assert.rejects(request('confirm','workspace','main',{version:stale.version}),/已变化/)
  const state=await request('confirm','workspace')
  assert.ok(state.qa.readOnly)
  assert.ok(state.warnings.some(w=>w.includes('配对 Chrome')))
  f.user('plan','分阶段检查分页和确认')
  const plan=await f.call('group_plan',{op:'draft',goal:'检查分页',tasks:[
    {id:'A',member:'甲',task:'查明原因'},{id:'B',member:'乙',task:'验证边界',after:['A']}]})
  assert.equal(f.room.group.workflow.runs(plan.id).length,0)
  assert.ok(f.room.group.workflow.read(plan.id).draft.length)
  await request('auto','workspace')
  await f.room.group.workflow.wake('main')
  assert.equal(f.room.group.workflow.runs(plan.id).length,0)
  assert.deepEqual(await acceptanceSettings(f.room,args),changed)
  assert.equal(f.calls.length,0)
})

test('presets communicate approval requirements and do not override group authorization',async t=>{
  const {f,request}=setup(t,{approval:true})
  const state=await request('auto')
  assert.equal(state.approval,true)
  assert.ok(state.warnings.some(w=>w.includes('审批')))
  const leader=f.db.profiles().find(p=>p.id===f.leader)
  f.db.save({...leader,allowDelegate:false},f.models)
  const after=await request('confirm')
  assert.equal(after.delegated,false)
  assert.ok(after.warnings.some(w=>w.includes('未获委派权限')))
  assert.equal(f.db.snapshot(f.team).approval,true)
})
