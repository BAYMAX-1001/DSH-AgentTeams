import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {teamSettings} from '../plugin/team-settings.js'
import {draftRequest,explicitPlan,proposalOnly,taskPolicy} from '../plugin/workflow-policy.js'

function setup(t,opts){
  const f=fixture(t,opts)
  const keys=(session='main')=>{
    const {bindingId,team,workspaceId}=f.room.group.current(session)
    return {session,bindingId,team,workspaceId}
  }
  const settings=(p={},session)=>teamSettings(f.room,{...keys(session),op:'status',...p})
  const update=async(scope,patch,preset)=>{
    const {version}=await settings()
    const request={version,scope,patch,preset}
    const preview=await settings({...request,op:'preview'})
    const result=await settings({...request,op:'save',confirmed:true,confirmation:preview.confirmation})
    assert.deepEqual(result.planning,preview.planning)
    return result
  }
  const wf=()=>f.room.group.workflow
  const act=(op,p,session)=>wf().act({...keys(session),op,confirmed:true,...p})
  const policy=async()=>(await act('list')).policy
  const mode=async(progress,stepwise)=>act('progressMode',{progress,stepwise,version:(await policy()).version})
  const plan=(goal='排查并复核订单',lead=f.a,review=f.b)=>({goal,tasks:[
    {id:'inspect',member:lead,task:'核对订单'},{id:'verify',after:['inspect'],member:review,task:'复核结论'}]})
  const propose=extra=>f.call('group_plan',{op:'draft',...plan(undefined,'甲','乙'),...extra})
  return {f,keys,settings,update,wf,act,policy,mode,plan,propose}
}

test('144 new teams confirm once, older missing fields retain the previous direct behavior on save',async t=>{
  const {f,settings,propose}=setup(t,{dispatchMode:null})
  const expected={mode:'confirm',autoPlan:true,stepwise:false}
  assert.deepEqual((await settings()).planning,{team:expected,workspace:null,session:null,effective:expected})
  f.user('A','核对订单后按结论复核')
  assert.equal((await propose()).state,'draft')
  assert.equal(f.calls.length,0)
  const profile=()=>f.db.profiles().find(p=>p.id===f.team)
  f.db.sql("UPDATE profiles SET data=json_remove(data,'$.dispatchMode','$.stepwise','$.autoPlan') WHERE id=?",f.team)
  assert.equal(f.db.snapshot(f.team).dispatchMode,'direct')
  f.db.save({...profile(),role:'旧团队资料'},f.models)
  assert.deepEqual((await settings()).planning.team,{...expected,mode:'direct'})
  f.db.save({...profile(),stepwise:true},f.models)
  const {stepwise,...oldForm}=profile()
  f.db.save(oldForm,f.models)
  assert.equal(f.db.snapshot(f.team).stepwise,true)
})

test('144 all eight combinations survive layer changes, inheritance, stale previews and restart',async t=>{
  const {f,update,settings,policy,mode}=setup(t)
  for(const scope of ['team','workspace','session']){
    for(const autoPlan of [false,true])for(const confirmStart of [false,true])for(const stepwise of [true,false]){
      const previous=await settings()
      const patch={autoPlan,confirmStart,stepwise}
      const changed=await update(scope,patch)
      const expected={autoPlan,mode:confirmStart?'confirm':'direct',stepwise}
      assert.equal(changed.source,scope)
      assert.deepEqual(changed.planning.effective,expected)
      assert.deepEqual(changed.planning[scope],expected)
      const current=await policy()
      assert.equal(current.stepwise,stepwise)
      assert.equal(current.mode,expected.mode)
      assert.equal(current.autoPlan,autoPlan)
      if(previous.version!==changed.version)
        await assert.rejects(settings({op:'save',scope,patch,confirmed:true,version:previous.version}),/变化/)
    }
  }
  await update('team',{stepwise:true})
  await update('workspace',{autoPlan:false,confirmStart:true,stepwise:true})
  await update('session',{autoPlan:true,confirmStart:false,stepwise:false})
  await f.restart()
  assert.deepEqual((await settings()).planning.effective,{autoPlan:true,mode:'direct',stepwise:false})
  assert.deepEqual((await settings({},'other')).planning.effective,{autoPlan:false,mode:'confirm',stepwise:true})
  assert.equal((await update('session',undefined,'inherit')).source,'workspace')
  assert.equal((await update('workspace',undefined,'inherit')).planning.effective.stepwise,true)
  await mode('qa')
  const legacy=await settings()
  assert.equal(legacy.progress,'qa')
  assert.equal(legacy.planning.effective.autoPlan,false)
  assert.equal((await update('session',undefined,'inherit')).progress,undefined)
  assert.equal((await policy()).stepwise,true)
  for(const patch of [{stepwise:1},{autoPlan:'true'},{confirmStart:0},{mode:'direct'}])
    await assert.rejects(update('team',patch))
})

test('144 a preview request cannot dispatch through mention, self-check, group mail, or a false draftOnly',async t=>{
  const {f,propose,wf,act,plan}=setup(t)
  for(const text of ['先给方案。','先给我方案，等我确认再动手','先拟一份修复计划','仅起草，等我确认','只要方案','Draft only.']){
    assert.ok(proposalOnly(text),text)
    assert.ok(draftRequest(text))
    assert.ok(explicitPlan(text))
  }
  for(const text of ['核对订单再修复','测试'.repeat(10000),'示例：先给方案。','“只要方案”是什么意思？','无需等我确认','对比两种方案']){
    assert.equal(proposalOnly(text),false,text)
    assert.equal(draftRequest(text),false,text)
  }
  for(const text of ['每步都要我验收','先核对，分阶段验收','不要后续自动推进','后续不要自动推进']){
    assert.equal(taskPolicy({stepwise:false},text).stepwise,true,text)
  }
  assert.equal(taskPolicy({stepwise:true},'这次无需逐步验收').stepwise,false)
  f.user('A','排查订单导出，修好后按原数据核对。先给方案。')
  await assert.rejects(f.send([item('核对订单')]),/只拟草案/)
  await assert.rejects(f.call('group_self_check',{}),/只拟草案/)
  await assert.rejects(f.call('group_send',{member:'甲',intent:'support',text:'核对订单'}),/只拟草案/)
  const first=await propose({draftOnly:false,mode:'direct',confirmed:true})
  const second=await act('edit',{...first,...plan('第一版')})
  const final=await act('edit',{...second,...plan('第二版')})
  assert.equal(wf().read(first.id).policy.mode,'confirm')
  assert.equal(wf().runs(first.id).length,0)
  await f.restart()
  await assert.rejects(act('confirm',first))
  await assert.rejects(act('confirm',second))
  const confirmations=await Promise.allSettled(Array.from({length:16},()=>act('confirm',final)))
  assert.equal(confirmations.filter(x=>x.status==='fulfilled').length,1)
  await f.pending(1)
  assert.equal(wf().runs(first.id).length,1)
  const {policy,version}=wf().read(first.id)
  assert.equal(policy.mode,'confirm')
  assert.equal(version,4)
  assert.equal(f.db.get('SELECT count(*) n FROM group_workflow_policy WHERE workflow=?',first.id).n,4)
})

test('144 converting an old question in QA mode requires the original human turn and does not change defaults',async t=>{
  const {f,act,wf,policy,mode,plan,propose}=setup(t)
  const qa=await mode('qa')
  f.user('old','解释订单导出的范围')
  await f.end('按下单时间筛选')
  f.user('later','解释订单号')
  await assert.rejects(propose(),/已关闭/)
  const request={...plan(),anchor:'u:old',anchorVersion:0,stepwise:true}
  for(const patch of [{anchor:'m:old'},{anchor:'u:missing'},{anchorVersion:1},{team:'other'},{bindingId:'other'},{stepwise:'true'}])
    await assert.rejects(act('draft',{...request,...patch}))
  await assert.rejects(act('draft',request,'other'))
  const draft=await act('draft',request)
  assert.equal(wf().read(draft.id).anchor,'u:old')
  await assert.rejects(act('draft',request),/已有计划/)
  assert.equal(f.calls.length,0)
  await act('confirm',draft)
  await f.pending(1)
  assert.equal(wf().focus.get(wf().read(draft.id)).phase,'inspect')
  assert.deepEqual(await policy(),qa)
  f.user('explicit','新任务：只要一份发票核对方案。')
  const side=await propose()
  assert.equal(side.state,'draft')
  assert.deepEqual(await policy(),qa)
  f.user('withdraw','解释地区')
  const stale=await act('draft',{...plan(),anchor:'u:withdraw'})
  await f.room.group.mark({session:'main',team:f.team,bindingId:f.room.group.current('main').bindingId,
    key:'u:withdraw',version:0,op:'delete',confirmed:true})
  await assert.rejects(act('confirm',stale),/变化|撤回/)
  assert.equal(wf().runs(stale.id).length,0)
})

test('144 whole-question conversion pins every completed result and never replays the original dispatches',async t=>{
  const {f,act,wf,plan}=setup(t)
  f.user('A','甲核查华东订单，乙核查华南订单，各自回复')
  const [one,two]=await f.send([item('查华东'),item('查华南','乙')])
  await f.pending(2)
  await assert.rejects(act('draft',{...plan(),anchor:'u:A'}),/交付/)
  await f.end('正在核查')
  await Promise.all([f.deliver(one,'华东二十笔'),f.deliver(two,'华南三十笔')])
  await f.end('各区结果已收到')
  const draft=await act('draft',{anchor:'u:A',goal:'汇总区域结果',tasks:[{id:'join',task:'汇总现有数据',member:f.b}]})
  assert.equal(f.calls.length,2)
  await f.restart()
  const list=(await act('list')).workflows[0]
  assert.equal(list.basis.run,one.run)
  assert.equal(list.basis.others[0].run,two.run)
  await act('confirm',draft)
  await f.pending(3)
  const [job]=wf().runs(draft.id)
  assert.match(wf().prompt(job.run),/华东二十笔/)
  assert.match(wf().prompt(job.run),/华南三十笔/)
  await f.deliver(job,'共五十笔')
  assert.equal(wf().read(draft.id).state,'done')
  assert.equal(f.calls.length,3)
})

test('144 live defaults never rewrite a draft or a parallel plan, explicit overrides are local',async t=>{
  const {f,act,wf,update,plan}=setup(t)
  await update('team',{stepwise:true,confirmStart:true})
  const manual=await act('draft',plan())
  await update('team',{stepwise:false,confirmStart:false})
  const auto=await act('draft',{...plan('检查页面',f.b,f.a),stepwise:true})
  await f.restart()
  await act('confirm',manual)
  await act('confirm',{...auto,stepwise:false})
  await f.pending(2)
  await update('team',{stepwise:true,confirmStart:true,autoPlan:false})
  const first=id=>wf().runs(id)[0]
  await f.deliver(first(manual.id),'已检查订单')
  assert.equal(wf().runs(manual.id).length,1)
  await f.deliver(first(auto.id),'已检查页面')
  await f.pending(3)
  assert.equal(wf().runs(manual.id).length,1)
  assert.equal(wf().read(manual.id).policy.stepwise,true)
  assert.equal(wf().read(auto.id).policy.stepwise,false)
  assert.ok(!wf().focus.get(wf().read(auto.id)))
  await f.deliver(wf().runs(auto.id)[1],'已复核页面')
  assert.equal(wf().read(auto.id).state,'done')
  assert.equal(wf().read(manual.id).state,'active')
})

test('144 archived reviews resume at a ready appended phase only on confirmation and retain prior sign-offs',async t=>{
  const {f,act,wf}=setup(t)
  const draft=await act('draft',{goal:'核查订单',stepwise:true,tasks:[{id:'A',task:'核查',member:f.a}]})
  const read=async()=>(await f.room.sessionInfo('main')).workflows.find(w=>w.id===draft.id)
  const key=({id,version,focus:{phase,revision,stamp}})=>({id,version,phase,revision,stamp})
  await act('confirm',draft)
  await f.pending(1)
  await f.deliver(wf().runs(draft.id)[0],'已核查')
  const finish={...key(await read()),afterAccept:'finish'}
  await act('acceptStep',finish)
  const archived=await read()
  assert.equal(archived.focus.notice,'已归档')
  assert.equal(archived.snapshot.state,'done')
  const append=async()=>act('append',{...key(await read()),tasks:[
    {id:'C1',phase:'C',after:['B1'],task:'汇总',member:f.a},
    {id:'B1',phase:'B',after:['A'],task:'复核',member:f.b}]})
  const discarded=await append()
  await act('discard',discarded)
  assert.equal((await read()).snapshot.state,'done')
  const added=await append()
  await f.restart()
  await assert.rejects(act('confirm',discarded))
  assert.equal(f.calls.length,1)
  const pending=await read()
  assert.equal(pending.snapshot.state,'draft')
  assert.ok(pending.snapshot.actions.includes('confirm'))
  const active=await act('confirm',added)
  assert.equal(active.stepwise,true)
  await f.pending(2)
  const next=await read()
  assert.equal(next.focus.phase,'B')
  assert.equal(next.focus.following,true)
  assert.deepEqual(next.requirements.acceptances,archived.requirements.acceptances)
  await assert.rejects(act('acceptStep',finish))
  await assert.rejects(act('confirm',added))
  await f.deliver(wf().runs(draft.id)[1],'复核无误')
  assert.equal(f.calls.length,2)
  await act('acceptStep',{...key(await read()),afterAccept:'advance',target:'C'})
  await f.pending(3)
  assert.deepEqual(wf().runs(draft.id).map(r=>r.node),['A','B1','C1'])
})

test('144 no evidence for legacy automatic progression requires a fresh decision after restart',async t=>{
  const {f,act,wf,plan}=setup(t)
  const draft=await act('draft',plan())
  const active=await act('confirm',{...draft,stepwise:true})
  await f.pending(1)
  await f.deliver(wf().runs(active.id)[0],'已检查订单')
  f.db.sql('DELETE FROM group_workflow_policy WHERE workflow=?',active.id)
  f.db.sql('DELETE FROM group_step_cursor WHERE workflow=?',active.id)
  f.db.sql('DELETE FROM group_workflow_focus WHERE workflow=?',active.id)
  await f.restart()
  await wf().recover()
  const old=(await act('list')).workflows[0]
  assert.equal(old.policy.unknown,true)
  await assert.rejects(act('resumePending',{id:active.id,version:active.version}),/推进记录/)
  await assert.rejects(act('resumePending',{...active,stepwise:false,confirmed:false}),/推进记录/)
  assert.equal(f.calls.length,1)
  await act('resumePending',{...active,stepwise:false})
  await f.pending(2)
  assert.equal(wf().runs(active.id)[1].node,'verify')
  await assert.rejects(act('resumePending',{...active,stepwise:false}))
})

test('144 automatic transitions recheck revocation, even with a saved policy and a ready upstream',async t=>{
  const {f,wf,propose}=setup(t)
  f.user('A','先排查订单，核对后再复核')
  const active=await propose()
  await f.pending(1)
  const profile=f.db.profiles().find(p=>p.id===f.leader)
  f.db.save({...profile,allowDelegate:false},f.models)
  await f.deliver(wf().runs(active.id)[0],'核对完成')
  await wf().recover()
  assert.equal(f.calls.length,1)
  assert.equal(wf().runs(active.id).length,1)
  assert.match(wf().list('main',f.team)[0].tasks[1].reason,/委派权限/)
})
