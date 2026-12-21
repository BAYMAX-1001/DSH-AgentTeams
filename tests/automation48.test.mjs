import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'
import {GroupAutomation,nextOccurrence} from '../plugin/group-automation.js'
import {dispatch} from '../plugin/index.js'
import {AGENT_PRESET_PREFIX} from '../plugin/state.js'

const minute=60000
const start=new Date(2026,0,2,8,15).getTime()
async function setup(t,options={}){
  const f=fixture(t,options)
  f.now=start
  f.attach=()=>f.auto=f.flow.automation=new GroupAutomation(f.room,()=>f.now)
  f.attach()
  const {team,a,b}=f
  f.root={session:'main',team,bindingId:f.room.workspace.route('main').bindingId}
  f.other={session:'other',team,bindingId:f.room.workspace.route('other').bindingId}
  f.api=(op,params={})=>dispatch(f.db,f.flow,f.room.runtime,{action:'groupAutomation',...f.root,scope:f.scope,op,...params})
  f.scope=(await f.api('list')).scope
  f.form={title:'早间汇总',text:'查阅本群上一次交付并列出待办',cadence:'interval',minutes:15,members:[a,b]}
  f.create=async params=>(await f.api('create',{...f.form,...params})).rules[0]
  f.action=async(op,{id,revision},p={})=>(await f.api(op,{id,revision,confirmed:true,...p})).rules[0]
  f.saved=async()=>(await f.api('list')).rules[0]
  return f
}

test('daily and weekday rules use host calendar dates, intervals retain phase after downtime',()=>{
  const daily={cadence:'daily',time:'08:15'}
  assert.equal(nextOccurrence(daily,start-1),start)
  assert.equal(nextOccurrence(daily,start),+new Date(2026,0,3,8,15))
  assert.equal(nextOccurrence({...daily,cadence:'weekdays'},start),+new Date(2026,0,5,8,15))
  assert.equal(nextOccurrence({cadence:'interval',minutes:15},start+91*minute,start),start+105*minute)
})

test('saved rules are inert, require exact scope, re-confirmation and a bounded roster',async t=>{
  const f=await setup(t)
  for(const bad of [{members:[]},{members:[f.leader]},{members:[f.a,f.a]},{members:['removed']},{minutes:1},
    {cadence:'hourly'},{cadence:'daily',time:'24:00'},{text:' '},{title:'a\nb'},{text:'x'.repeat(4001)},{scope:'stale'}])
    await assert.rejects(f.create(bad))
  const r=await f.create({enabled:true})
  assert.equal(r.enabled,false)
  assert.equal(r.next,null)
  f.now+=60*minute
  await f.auto.tick()
  assert.equal(f.calls.length,0)
  assert.equal((await f.api('list',f.other)).rules.length,0)
  await assert.rejects(f.api('list',{...f.other,bindingId:f.root.bindingId}))
  for(const op of ['enable','run','delete']){
    await assert.rejects(f.action(op,r,{confirmed:false}))
    await assert.rejects(f.action(op,r,f.other))
  }
  assert.equal((await f.saved()).revision,r.revision)
})

test('due work starts exactly once, in parallel in the original group, with real worker receipts',async t=>{
  const f=await setup(t)
  const active=await f.action('enable',await f.create())
  assert.equal(active.next,start+15*minute)
  f.now=active.next-1
  await f.auto.tick()
  assert.equal(f.calls.length,0)
  f.now++
  const rival=new GroupAutomation(f.room,()=>f.now)
  await Promise.all([f.auto.tick(),f.auto.tick(),rival.tick()])
  await f.pending(2)
  assert.deepEqual(f.calls.map(v=>v.member.id),[f.a,f.b])
  assert.ok(f.calls.every(c=>c.task.parentSession==='main'&&c.prompt.includes('团队自动化')&&c.prompt.includes(f.form.text)))
  const rule=await f.saved(),jobs=rule.history[0].jobs
  assert.equal(rule.history.length,1)
  assert.equal(rule.next,start+30*minute)
  assert.equal(jobs.length,2)
  assert.ok(jobs.every(j=>j.status==='running'))
  await f.deliver(jobs[0],'交付甲')
  await f.deliver(jobs[1],'交付乙')
  assert.equal(f.notices.length,0)
  const d=await f.room.sessionInfo('main')
  assert.equal(d.callChains.length,1)
  assert.equal(d.callChains[0].nodes.length,2)
  assert.equal(d.group.filter(m=>m.automation&&!m.mine&&m.name==='团队自动化').length,1)
  assert.equal(d.group.filter(m=>m.kind==='reply').length,2)
  assert.equal((await f.room.sessionInfo('other')).group.length,0)
  const done=(await f.saved()).history[0].jobs
  assert.ok(done.every(j=>j.label==='已交付'&&d.group.some(m=>m.run===j.run&&m.key===j.reply)))
  await f.room.group.mark({...f.root,key:done[0].reply,version:0,op:'delete',confirmed:true})
  assert.equal((await f.saved()).history[0].jobs[0].reply,undefined)
  await f.auto.tick()
  assert.equal(f.calls.length,2)
})

test('manual work never enables a saved rule and the same revision cannot be replayed',async t=>{
  const f=await setup(t)
  const r=await f.create({members:[f.a]})
  const results=await Promise.allSettled([f.action('run',r),f.action('run',r)])
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1)
  await f.pending(1)
  let current=await f.saved()
  assert.equal(current.enabled,false)
  assert.equal(current.history[0].planned,null)
  current=await f.action('run',current)
  assert.equal(current.history[0].state,'skipped')
  assert.equal(f.calls.length,1)
  await f.deliver(current.history[1].jobs[0],'完成')
  current=await f.action('enable',current)
  current=await f.action('edit',current,{...f.form,title:'改为工作日',cadence:'weekdays',time:'09:00'})
  assert.equal(current.enabled,false)
  assert.equal(current.next,null)
  current=await f.action('enable',current)
  assert.equal(current.next,+new Date(2026,0,2,9,0))
  current=await f.action('disable',current)
  assert.equal(current.enabled,false)
  await f.action('delete',current)
  assert.equal(await f.saved(),undefined)
  assert.ok((await f.room.sessionInfo('main')).group.some(m=>m.automation))
})

test('read-only guard is tighter than inherit and survives deletion and revocation',async t=>{
  const f=await setup(t)
  const r=await f.action('run',await f.create({members:[f.a]}))
  await f.pending(1)
  const [{branch}]=f.calls
  const session={id:branch,header:{id:branch,parentSession:'main',origin:'side',agentPreset:AGENT_PRESET_PREFIX+f.a}}
  const guard=(name,extra)=>f.hooks.guard({agent:{session},name,arguments:{},...extra})
  assert.equal(guard('group_history'),undefined)
  for(const tool of ['bash','write','group_mention','web_search','group_send','qq_send','mcp__ext__post','run_code'])
    assert.ok(guard(tool))
  assert.ok(guard('group_history',{host:'external'}))
  await f.action('delete',r)
  assert.ok(guard('write'))
  const p=f.db.profiles().find(p=>p.id===f.a)
  f.db.save({...p,policy:'none'},f.models)
  assert.ok(guard('group_history'))
  assert.throws(()=>f.room.group.validateExecution(f.calls[0].task,f.calls[0].member))
})

test('missed periods collapse into one skip, busy chats never collect new turns, and history stays bounded',async t=>{
  const f=await setup(t)
  const r=await f.action('enable',await f.create({members:[f.a]}))
  f.now=r.next+90*minute
  await f.auto.tick()
  let current=await f.saved()
  assert.equal(current.history.length,1)
  assert.equal(current.history[0].state,'skipped')
  assert.match(current.history[0].reason,/错过/)
  assert.equal(current.next,f.now+15*minute)
  f.main.status='running'
  for(let i=0;i<17;i++){
    f.now+=15*minute
    await f.auto.tick()
  }
  f.main.status='idle'
  f.main.inbox.nextTurn.push({id:'busy'})
  f.now+=15*minute
  await f.auto.tick()
  f.main.inbox.nextTurn.length=0
  current=await f.saved()
  assert.equal(current.history.length,12)
  assert.ok(current.history.every(h=>h.state==='skipped'&&!h.jobs.length))
  assert.equal(f.calls.length,0)
  f.now=current.next+4*minute
  await f.auto.tick()
  await f.pending(1)
  f.now+=15*minute
  await f.auto.tick()
  assert.equal(f.calls.length,1)
  assert.equal((await f.saved()).history[0].state,'skipped')
})

test('a restart with a cold root runs the original slot once and interrupted worker calls are never replayed',async t=>{
  const f=await setup(t)
  const r=await f.action('enable',await f.create({members:[f.b]}))
  f.auto.close()
  await f.restart({dormant:true})
  f.attach()
  f.now=r.next
  await f.auto.tick()
  await f.pending(1)
  assert.equal(f.calls[0].task.parentSession,'main')
  assert.deepEqual(f.restores,[])
  f.auto.close()
  await f.restart({dormant:true})
  f.attach()
  await f.auto.tick()
  const saved=await f.saved()
  assert.equal(saved.history.length,1)
  assert.equal(saved.history[0].jobs[0].status,'interrupted')
  assert.equal(saved.next,null)
  assert.equal(saved.enabled,false)
  assert.match(saved.history[0].reason,/已停用/)
  assert.equal(f.calls.length,1)
  assert.equal(f.notices.length,0)
})

test('team approval is respected and changed permissions invalidate a worker awaiting approval',async t=>{
  const f=await setup(t,{approval:true})
  const r=await f.action('enable',await f.create({members:[f.a]}))
  f.now=r.next
  await f.auto.tick()
  const [job]=(await f.saved()).history[0].jobs
  await f.wait(job)
  assert.equal(f.db.detail(job.thread).status,'approval')
  assert.equal(f.calls.length,0)
  f.now+=15*minute
  await f.auto.tick()
  assert.equal((await f.saved()).history[0].state,'skipped')
  const a=f.db.profiles().find(p=>p.id===f.a)
  f.db.save({...a,policy:'read'},f.models)
  f.flow.approve(job.thread,job.run,'plan',true)
  await f.wait(job)
  assert.equal(f.db.detail(job.thread).status,'blocked')
  assert.equal(f.calls.length,0)
  f.now+=15*minute
  await f.auto.tick()
  const failed=await f.saved()
  assert.equal(failed.enabled,false)
  assert.equal(failed.needsReview,true)
  assert.match(failed.history[1].reason,/已停用/)
  await assert.rejects(f.action('enable',failed))
  await assert.rejects(f.action('run',failed))
})

test('an unavailable model rolls back the entire batch and the next attempt requires explicit consent',async t=>{
  const f=await setup(t)
  const r=await f.action('enable',await f.create())
  f.now=r.next
  f.room.runtime.catalog=async()=>f.models.slice(0,2)
  await f.auto.tick()
  const saved=await f.saved()
  assert.equal(saved.enabled,false)
  assert.equal(saved.history[0].state,'failed')
  assert.match(saved.history[0].reason,/模型/)
  assert.equal(f.db.get('SELECT count(*) n FROM team_session_runs').n,0)
  assert.equal(f.db.get('SELECT count(*) n FROM group_plans').n,0)
  assert.equal(f.calls.length,0)
  f.room.runtime.catalog=async()=>f.models
  f.now+=15*minute
  await f.auto.tick()
  assert.equal(f.calls.length,0)
  const run=await f.action('run',saved)
  await f.pending(2)
  assert.equal(run.enabled,false)
})

test('a provider failure pauses future runs, with no raw provider error copied to the panel',async t=>{
  const f=await setup(t)
  const r=await f.action('enable',await f.create({members:[f.b]}))
  f.now=r.next
  await f.auto.tick()
  await f.pending(1)
  const job=(await f.saved()).history[0].jobs[0]
  await f.deliver(job,new Error('private response must not surface'))
  f.now+=15*minute
  await f.auto.tick()
  const paused=await f.saved()
  assert.equal(paused.enabled,false)
  assert.equal(paused.history[0].jobs[0].status,'blocked')
  assert.match(paused.history[0].reason,/已停用/)
  assert.doesNotMatch(JSON.stringify(paused),/private response/)
  assert.equal(f.calls.length,1)
})

test('a permission change during scheduling invalidates the original consent with no launch',async t=>{
  const f=await setup(t)
  const r=await f.action('enable',await f.create({members:[f.a]}))
  f.now=r.next
  const actor=f.db.profiles().find(p=>p.id===f.a)
  f.room.runtime.catalog=async()=>{
    f.db.save({...actor,policy:'read'},f.models)
    return f.models
  }
  await f.auto.tick()
  const saved=await f.saved()
  assert.equal(saved.enabled,false)
  assert.equal(saved.needsReview,true)
  assert.match(saved.history[0].reason,/权限/)
  assert.equal(f.calls.length,0)
})

test('archive, detachment, other preset, budget and binding changes prevent unattended dispatch',async t=>{
  for(const [reason,change] of Object.entries({
    archived:f=>f.ctx.workspaceRegistry.archivedSessionIds.push('main'),
    detached:f=>f.ctx.workspaceRegistry.get().sessionIds.splice(0,1),
    preset:f=>{f.ctx.agentPresets={presetForSession:()=> 'different'}},
    budget:f=>{
      f.db.sql('INSERT INTO prices VALUES(?,?,?,?,?,?)','test','甲',1,1,1,0)
      f.db.sql('INSERT INTO meter VALUES(?,?,?,?,?,?,?,?,?,?,?,?)','main',1,0,'',f.team,f.a,'test','甲',1,0,1,0)
    },
    replaced:f=>{
      f.room.workspace.usePreset(f.main.session,undefined)
      f.room.workspace.usePreset(f.main.session,f.team)
      assert.notEqual(f.room.workspace.route('main').bindingId,f.root.bindingId)
    }
  }))await t.test(reason,async t=>{
    const f=await setup(t)
    const r=await f.action('enable',await f.create())
    change(f)
    f.now=r.next
    await f.auto.tick()
    assert.equal(f.calls.length,0)
    assert.equal(f.db.get('SELECT enabled FROM group_automations WHERE id=?',r.id).enabled,0)
    assert.equal(f.db.get('SELECT state FROM group_automation_log WHERE rule=?',r.id).state,'failed')
    if(reason==='replaced'){
      const fresh={bindingId:f.room.workspace.route('main').bindingId}
      assert.equal((await f.api('list',fresh)).rules.length,0)
      await assert.rejects(f.api('list'))
    }
  })
})

test('disabling, deleting or closing while the model catalog loads wins against a pending tick',async t=>{
  for(const op of ['disable','delete','close'])await t.test(op,async t=>{
    const f=await setup(t)
    const r=await f.action('enable',await f.create())
    const loading=Promise.withResolvers(),release=Promise.withResolvers()
    f.room.runtime.catalog=()=>{loading.resolve();return release.promise}
    f.now=r.next
    const pending=f.auto.tick()
    await loading.promise
    if(op==='close')f.auto.close()
    else await f.action(op,r)
    release.resolve(f.models)
    await pending
    assert.equal(f.calls.length,0)
    assert.equal(f.db.get('SELECT count(*) n FROM team_session_runs').n,0)
  })
})
