import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'
import {teamSettings} from '../plugin/team-settings.js'
import {teamPresetId} from '../plugin/presets.js'
import {observeTeamInput} from '../plugin/group-input.js'
import {dispatch} from '../plugin/index.js'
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
    ['team',{leaderGrant:1}],['workspace',{leaderGrant:true}],['session',{leaderGrant:true}],
    ['team',{sessionGrant:true}],['workspace',{sessionGrant:true}],['session',{sessionGrant:1}],
    ['workspace',{review:true}],['workspace',{lean:0}],['workspace',{qa:[]}],['workspace',{qa:{allowEdit:'yes'}}],
    ['workspace',{qa:{mode:'system'}}],['workspace',{qa:{maxRetests:10}}],['workspace',{qa:{grant:true}}],
    ['session',{answer:'unknown'}],['session',{tester:true}],['session',{qa:{mode:'paired'}}],
    ['session',null],['session',{}],['constructor',{approval:true}]
  ])await assert.rejects(invoke({scope,patch,preset,version:before.version,op:'save',confirmed:true}))
  assert.deepEqual(await status(),before)
})

test('team-only leader grant resolves a visible denial, preserves the agent policy and expires on edit',async t=>{
  const {f,draft,status}=setup(t,{approval:true})
  const profile=()=>f.db.profiles().find(a=>a.id===f.leader)
  f.db.save({...profile(),policy:'read',allowDelegate:false},f.models)
  f.user('grant','请让甲核查订单')
  assert.match(f.guard('group_mention'),/允许负责人委派或成员在工作流中安排子任务/)
  const feed=()=>f.room.sessionInfo('main')
  assert.equal((await feed()).dispatchAlerts?.[0]?.tool,'group_mention')
  const {preview,save}=await draft('team',{approval:false,leaderGrant:true})
  assert.ok(preview.risks.length>=2)
  await assert.rejects(save({confirmed:false}))
  assert.ok(f.guard('group_mention'))
  await save()
  assert.equal((await status()).leaderGrant,true)
  assert.equal(profile().allowDelegate,false)
  assert.equal(profile().policy,'read')
  assert.equal(f.guard('group_mention'),undefined)
  assert.equal((await feed()).dispatchAlerts?.length||0,0)
  const [r]=await f.send([{member:'甲',task:'核查订单'}])
  await f.pending(1)
  await f.deliver(r,'已核查')
  f.db.save({...profile(),name:'新负责人'},f.models)
  assert.ok(f.guard('group_mention'))
  assert.equal((await status()).leaderGrant,false)
})

function restricted(t,policy='read'){
  const setupResult=setup(t)
  const {f}=setupResult
  const profile=id=>f.db.profiles().find(a=>a.id===id)
  f.db.save({...profile(f.leader),policy,allowDelegate:false},f.models)
  const alerts=async(sid='main')=>(await f.room.sessionInfo(sid)).dispatchAlerts||[]
  return {...setupResult,profile,alerts}
}

test('a team grant cannot be imported, replayed on another team or transferred to another leader',async t=>{
  const {f,draft,status,profile,alerts}=restricted(t)
  const pending=await draft('team',{leaderGrant:true})
  await assert.rejects(pending.save({confirmation:null}),/确认/)
  await pending.save()
  assert.equal((await status('other')).leaderGrant,true)
  const {members,leader,leaderGrant}=profile(f.team)
  const second=f.db.save({kind:'team',name:'独立团队',members,leader,leaderGrant},f.models)
  const other=f.ctx.agents.get('other')
  other.session.header.agentPreset=teamPresetId(second)
  f.room.workspace.usePreset(other.session,second)
  assert.equal((await status('other')).delegated,false)
  assert.match(f.hooks.guard({agent:other,name:'group_mention',arguments:{}}),/未授权委派/)
  assert.equal((await alerts('other')).length,1)
  assert.deepEqual(await alerts(),[])
  await f.restart()
  assert.equal((await status()).delegated,true)
  assert.equal((await status('other')).delegated,false)
  assert.equal(f.guard('group_plan'),undefined)
  for(const name of ['write','spawn_agent','team_dispatch','team_dispatch_batch'])assert.ok(f.guard(name),name)
  f.db.save({...profile(f.a),allowDelegate:false},f.models)
  f.db.save({...profile(f.team),leader:f.a},f.models)
  assert.equal((await status()).delegated,false)
  f.db.save({...profile(f.team),leader,leaderGrant},f.models)
  assert.equal((await status()).delegated,false)
})

test('a grant revoked during catalog lookup stops the dispatch and reports the actual refusal',async t=>{
  const {f,draft,alerts}=restricted(t)
  await (await draft('team',{leaderGrant:true})).save()
  f.user('revoke','让甲核对订单')
  const pending=Promise.withResolvers()
  f.room.runtime.catalog=()=>pending.promise
  const dispatch=f.send([{member:'甲',task:'核对订单'}])
  await (await draft('team',{leaderGrant:false})).save()
  pending.resolve(f.models)
  await assert.rejects(dispatch,/未授权委派/)
  assert.match((await alerts())[0].reason,/委派权限/)
  assert.equal(f.calls.length,0)
  await (await draft('team',{leaderGrant:true})).save()
  await (await draft('team',{leaderGrant:false})).save()
  assert.deepEqual(await alerts(),[])
})

test('disabling team approvals never releases a waiting assignment or its final delivery',async t=>{
  const {f,draft}=setup(t,{approval:true})
  f.user('waiting','让甲核对金额')
  const [job]=await f.send([{member:'甲',task:'核对金额'}])
  assert.equal((await f.wait(job)).waiting.slot,'plan')
  await (await draft('team',{approval:false})).save()
  assert.equal((await f.wait(job)).waiting.slot,'plan')
  assert.equal(f.calls.length,0)
  f.flow.approve(job.thread,job.run,'plan',true)
  await f.pending(1)
  assert.equal((await f.deliver(job,'已核对')).waiting.slot,'final')
})

test('revocation during receipt review prevents the next assignment and reports the lost grant',async t=>{
  const {f,draft,alerts}=restricted(t)
  await (await draft('team',{leaderGrant:true})).save()
  f.user('review','让甲核对订单，乙复核')
  const [job]=await f.send([{member:'甲',task:'核对订单'}])
  await f.pending(1)
  await f.end('已派发')
  await f.deliver(job,'金额正确')
  assert.equal(f.guard('group_review'),undefined)
  const pending=Promise.withResolvers()
  f.room.runtime.catalog=()=>pending.promise
  const review=f.call('group_review',{decisions:[{run:job.run,action:'review',member:'乙',reason:'复核订单'}]})
  await (await draft('team',{leaderGrant:false})).save()
  pending.resolve(f.models)
  await assert.rejects(review,/已变化/)
  assert.equal((await alerts())[0].tool,'group_review')
  assert.equal(f.calls.length,1)
})

test('permission queries stay silent and only actionable denials generate scoped public alerts',async t=>{
  const {f,draft,alerts,profile}=restricted(t)
  f.user('assist','让甲核查订单')
  assert.equal((await f.call('group_permissions',{tool:'group_mention'})).checks[0].permitted,false)
  assert.deepEqual(await alerts(),[])
  await assert.rejects(f.call('group_send',{member:'甲',intent:'support',text:'核对订单'}),/未授权唤醒/)
  assert.equal((await alerts())[0].tool,'group_send')
  const stale=await draft('team',{leaderGrant:true})
  f.db.save({...profile(f.leader),policy:'none'},f.models)
  await assert.rejects(stale.save(),/已变化/)
  await assert.rejects(draft('team',{leaderGrant:true}),/仅对话/)
  assert.ok(f.guard('group_plan'))
  assert.match((await alerts())[0].reason,/仅对话模式/)
  assert.deepEqual(await alerts('other'),[])
  assert.equal(f.calls.length,0)
})

async function refusePublication(f,task){
  const get=f.ctx.get
  const cards=[]
  f.ctx.get=name=>name==='userQuestions'?{async ask({questions}){
    cards.push(...questions)
    return {answers:questions.map(q=>({id:q.id,selected:['拒绝']}))}
  }}:get?.call(f.ctx,name)
  try{
    await assert.rejects(f.send([{member:'甲',task}]),/已拒绝本次操作/)
    assert.equal(cards.length,1)
    assert.match(cards[0].question,/发布/)
    assert.match(cards[0].detail,/生产环境/)
    assert.deepEqual(cards[0].options.map(o=>o.label),['本次允许','本会话默认允许，之后不再提醒','本团队默认允许，之后不再提醒','拒绝'])
    assert.equal(f.db.get('SELECT count(*) n FROM group_operation_defaults').n,0)
  }finally{f.ctx.get=get}
}

test('direct assignment keeps human approval, publication and solo instructions in force',async t=>{
  const {f,draft,alerts}=restricted(t)
  await (await draft('team',{leaderGrant:true,approval:false},'auto')).save()
  f.user('publish','排查并修复订单，发布到生产环境前先让我确认一下。')
  observeTeamInput(f.room.group,f.main.session,f.events.at(-1).data,{warn:assert.fail})
  await refusePublication(f,'发布订单 PRIVATE-CONTENT 到生产环境')
  assert.match((await alerts())[0].reason,/已被明确拒绝，未提交对应分工/)
  assert.doesNotMatch(JSON.stringify(f.db.all('SELECT * FROM group_dispatch_alerts')),/PRIVATE-CONTENT/)
  f.user('draft','仅起草，等我确认')
  const plan=await f.call('group_plan',{op:'draft',goal:'检查订单',tasks:[{id:'A',member:'甲',task:'核查订单'}]})
  assert.equal(plan.state,'draft')
  f.user('solo','你亲自处理，不要转派')
  assert.match(f.guard('group_mention'),/亲自/)
  await assert.rejects(f.send([{member:'甲',task:'核对金额'}]),/亲自/)
  assert.equal(f.calls.length,0)
})

const api=(f,action,params)=>dispatch(f.db,f.flow,f.room.runtime,{action,session:'main',...params},{team:f.room})
async function rememberRequest(f,job){
  await f.wait(job)
  const {waiting}=await api(f,'detail',{id:job.thread})
  assert.equal(waiting.slot,'plan')
  assert.ok(waiting.sessionGrantVersion)
  return {id:job.thread,run:job.run,team:f.team,bindingId:f.room.group.current('main').bindingId,
    slot:waiting.slot,yes:true,controlRevision:waiting.controlRevision,sessionGrant:true,sessionGrantVersion:waiting.sessionGrantVersion}
}

test('remembering one plan is atomic, preserves other pending decisions and never approves delivery',async t=>{
  const {f,status,draft}=setup(t,{approval:true})
  const profiles=f.db.profiles()
  f.user('first','检查两个地区的订单')
  const [a,b]=await f.send([{member:'甲',task:'核对华东'},{member:'乙',task:'核对华北'}])
  const one=await rememberRequest(f,a),two=await rememberRequest(f,b)
  for(const spoof of [{yes:false},{session:'other'},{team:'another'},{bindingId:'wrong'},{controlRevision:999},
    {sessionGrantVersion:null},{sessionGrantVersion:two.sessionGrantVersion}]){
    await assert.rejects(api(f,'approve',{...one,...spoof}))
    assert.equal((await status()).sessionGrant,false)
    assert.equal((await f.wait(a)).waiting.slot,'plan')
  }
  await api(f,'approve',one)
  await f.pending(1)
  assert.equal((await status()).sessionGrant,true)
  assert.equal((await status('other')).sessionGrant,false)
  assert.equal((await f.room.sessionInfo('main')).sessionGrant,true)
  assert.deepEqual(f.db.profiles(),profiles)
  await assert.rejects(api(f,'approve',two))
  assert.equal((await f.wait(b)).waiting.slot,'plan')
  assert.equal((await f.deliver(a,'华东金额正确')).waiting.slot,'final')
  assert.equal((await api(f,'detail',{id:a.thread})).waiting.sessionGrantVersion,undefined)
  await assert.rejects(api(f,'approve',{...one,slot:'final'}))
  await f.restart()
  assert.equal((await status()).sessionGrant,true)
  f.user('second','让甲复查华南')
  const [next]=await f.send([{member:'甲',task:'复查华南'}])
  await f.pending(2)
  assert.equal((await f.deliver(next,'华南金额正确')).waiting.slot,'final')
  assert.equal((await f.wait(b)).waiting.slot,'plan')
  await (await draft('session',{sessionGrant:false})).save()
  assert.equal((await status()).sessionGrant,false)
  await assert.rejects(api(f,'approve',two),/已变化/)
  f.user('third','再次检查')
  const [after]=await f.send([{member:'甲',task:'核对华中'}])
  assert.equal((await f.wait(after)).waiting.slot,'plan')
  assert.equal(f.calls.length,2)
})

test('a session grant resolves an actual denial without replay or permission leakage, and expires on edits',async t=>{
  const {f,status,draft,alerts,profile}=restricted(t)
  f.user('check','安排甲核对金额')
  await assert.rejects(f.send([{member:'甲',task:'检查金额'}]),/未授权委派/)
  assert.equal((await alerts())[0].canGrant,true)
  assert.equal((await f.room.sessionInfo('main')).canGrant,true)
  const grant=await draft('session',{sessionGrant:true})
  await assert.rejects(grant.save({confirmation:null}),/确认/)
  assert.equal((await grant.save()).delegated,true)
  assert.deepEqual(await alerts(),[])
  assert.equal(f.calls.length,0)
  assert.equal((await status()).leaderGrant,false)
  assert.equal((await status('other')).delegated,false)
  assert.equal(f.db.snapshot(f.team).agents.find(a=>a.id===f.leader).sessionGrant,undefined)
  assert.equal(f.db.snapshot(f.team,'main','unrelated-binding').agents.find(a=>a.id===f.leader).sessionGrant,undefined)
  assert.equal(f.guard('group_mention'),undefined)
  assert.equal(f.guard('group_plan'),undefined)
  for(const tool of ['write','team_dispatch','team_dispatch_batch','spawn_agent'])assert.ok(f.guard(tool),tool)
  const [run]=await f.send([{member:'甲',task:'检查金额'}])
  await f.pending(1)
  await f.deliver(run,'已核对')
  f.db.save({...profile(f.team),role:'修改团队配置'},f.models)
  assert.equal((await status()).delegated,false)
  await (await draft('session',{sessionGrant:true})).save()
  f.db.save({...profile(f.leader),role:'修改负责人档案'},f.models)
  assert.equal((await status()).sessionGrant,false)
  assert.ok(f.guard('group_mention'))
})

test('a session grant covers ordinary workflow dispatches while preserving explicit draft and release gates',async t=>{
  const {f,draft,alerts,profile}=restricted(t)
  f.db.save({...profile(f.team),approval:true},f.models)
  await (await draft('session',{sessionGrant:true})).save()
  const proposal={op:'draft',goal:'检查订单',tasks:[{id:'A',member:'甲',task:'核对金额'}]}
  f.user('first','仅起草，等我确认')
  assert.equal((await f.call('group_plan',proposal)).state,'draft')
  assert.equal(f.calls.length,0)
  f.user('second','安排甲核对订单')
  const workflow=await f.call('group_plan',proposal)
  await f.pending(1)
  const [job]=f.room.group.workflow.runs(workflow.id)
  assert.equal((await f.deliver(job,'已核对')).waiting.slot,'final')
  f.user('third','查明订单异常')
  await refusePublication(f,'部署到生产环境')
  assert.equal((await alerts())[0].canGrant,false)
  f.user('fourth','你亲自处理，不要转派')
  assert.ok(f.guard('group_mention'))
  assert.equal(f.calls.length,1)
})

test('explicit confirmation on a single dispatch cannot be remembered or skipped by a session default',async t=>{
  const {f,draft}=setup(t,{approval:true})
  f.user('first','核实金额，委派前先让我确认。')
  const [first]=await f.send([{member:'甲',task:'核对金额'}])
  await f.wait(first)
  const check=async job=>{
    const {waiting}=await api(f,'detail',{id:job.thread})
    assert.equal(waiting.slot,'plan')
    assert.equal(waiting.sessionGrantVersion,undefined)
  }
  await check(first)
  await (await draft('session',{sessionGrant:true})).save()
  f.user('second','新任务，核实发票，等我批准后再派单。')
  const [second]=await f.send([{member:'乙',task:'复核金额'}])
  await f.wait(second)
  await check(second)
  await check(first)
  assert.equal(f.calls.length,0)
  f.user('third','新任务，检查订单，这次分工必须经我批准。')
  const plan=await f.call('group_plan',{op:'draft',goal:'检查订单',tasks:[{id:'A',member:'甲',task:'核查订单'}]})
  assert.equal(plan.state,'draft')
  assert.equal(f.calls.length,0)
})

test('a manually drafted root plan keeps explicit launch confirmation and offers session approval on dispatch',async t=>{
  const {f,status}=setup(t,{approval:true})
  const run=(op,fields)=>f.room.group.workflow.act({session:'main',team:f.team,
    bindingId:f.room.group.current('main').bindingId,op,...fields})
  const plan=await run('draft',{goal:'核对金额',tasks:[{id:'A',member:f.a,task:'核对华南'}]})
  assert.equal(plan.state,'draft')
  assert.equal(f.calls.length,0)
  await run('confirm',{id:plan.id,version:plan.version,confirmed:true})
  const [job]=f.room.group.workflow.runs(plan.id)
  const request=await rememberRequest(f,job)
  await api(f,'approve',request)
  assert.equal((await status()).sessionGrant,true)
  await f.pending(1)
  assert.equal((await f.deliver(job,'已核对')).waiting.slot,'final')
})
