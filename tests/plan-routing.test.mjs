import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {prepare} from '../plugin/files.js'
import {leaderRoute} from '../plugin/leader-routing.js'

const key=({id,version,focus:{phase,revision,stamp}})=>({id,version,phase,revision,stamp})
const action=(id,member,task,after=[])=>({id,member,phase:id,task,after})
function scenario(t){
  const f=fixture(t)
  const scope={team:f.team,session:'main',bindingId:f.room.workspace.route('main').bindingId,confirmed:true}
  const workflow=()=>f.room.group.workflow
  const act=(op,p)=>workflow().act({...scope,op,...p})
  const data=()=>f.room.sessionInfo('main')
  const read=async id=>(await data()).workflows.find(w=>w.id===id)
  const post=async(id,text,check)=>{
    f.user(id,text)
    const message=f.events.at(-1).data
    for(let i=0;i<2;i++)observeTeamInput(f.room.group,f.main.session,message,{warn:assert.fail})
    if(check)await check(f.room.group.leaderContext(f.main.session))
    await f.end('只回应本次问题。')
  }
  const start=async(goal,member,stepwise=true,tasks=[
    action('A',member,'核对订单号和金额'),action('B',member,'开发导出文件',['A'])])=>{
    const draft=await act('draft',{goal,tasks})
    await act('confirm',{...draft,stepwise})
    return draft.id
  }
  return {f,scope,workflow,act,data,read,post,start}
}

test('an ordinary question, parallel lookups, dependent work and an explicit draft remain distinct',()=>{
  const route=text=>leaderRoute(text,{policy:{autoPlan:true},names:['甲','乙']})
  assert.equal(route('解释一下订单导出的规则').mode,'answer')
  assert.equal(route('让甲查一下导出日志').mode,'lookup')
  assert.equal(route('甲查接口，乙查页面，各自回答').mode,'collaborate')
  assert.equal(route('查明原因后修复').mode,'plan')
  assert.equal(route('这个需求要持续跟进').mode,'plan')
  assert.match(route('先给我方案，等我确认再动手').hint,/只提交草案/)
  assert.equal(route('怎么查明原因后修复？').mode,'answer')
  for(const text of ['修到哪了','订单修复进度如何？','现在做得怎么样了','CSV 和 Excel 有什么区别'])
    assert.equal(leaderRoute(text,{policy:{autoPlan:true,progress:'plan'}}).mode,'answer',text)
})

for(const manual of [true,false])test('side questions cannot mutate two active plans or dispatch again · '+(manual?'manual':'automatic'),async t=>{
  const {f,start,post,read,data}=scenario(t)
  const first=await start('订单导出',f.a,manual),second=await start('发票导出',f.b,manual)
  await f.pending(2)
  const plans=()=>Promise.all([read(first),read(second)])
  const before=await plans()
  for(const [i,text] of ['CSV 和 Excel 有什么区别','修到哪了','进度呢？','订单导出修到哪了','修复进度如何'].entries()){
    await post('q'+i,text,async hint=>{
      if(i){
        assert.match(hint,/只读任务进度/)
        assert.match(hint,/订单导出/)
        if(i===3)assert.doesNotMatch(hint,/发票导出/)
        else assert.match(hint,/发票导出/)
        assert.match(hint,/执行中/)
      }else assert.doesNotMatch(hint,/订单导出|发票导出/)
      await assert.rejects(f.send([{member:'甲',task:'再次排查'}]),/不派单/)
      await assert.rejects(f.call('group_plan',{op:'draft',goal:'重复任务',tasks:[action('X','甲','再次排查')]}),/不派单/)
    })
  }
  assert.deepEqual(await plans(),before)
  assert.equal((await data()).requirementChoices,undefined)
  assert.equal(f.db.get('SELECT count(*) n FROM group_stage_changes').n,0)
  assert.equal(f.calls.length,2)
})

test('parallel manual reviews preserve each other, require an owner and never bind a generic advance',async t=>{
  const {f,start,act,read,post,data}=scenario(t)
  const a=await start('订单导出',f.a),b=await start('发票导出',f.b)
  await f.pending(2)
  await f.deliver((await read(a)).tasks[0],'订单号已核对')
  await f.deliver((await read(b)).tasks[0],'发票已核对')
  await act('acceptStep',key(await read(a)))
  await act('acceptStep',key(await read(b)))
  const before=await Promise.all([read(a),read(b)])
  await post('go','进入步骤 B',async hint=>{
    assert.match(hint,/其他计划/)
    await assert.rejects(f.send([{member:'甲',task:'跳过验收'}]),/其他计划/)
  })
  assert.deepEqual(await Promise.all([read(a),read(b)]),before)
  await post('both','这一步补充要求：保留前导零。')
  const choice=(await data()).requirementChoices[0]
  assert.deepEqual(new Set(choice.targets.map(t=>t.id)),new Set([a,b]))
  await assert.rejects(act('advanceStep',{...key(before[0]),target:'B'}),/未确认/)
  await f.restart()
  const click={...choice.targets.find(t=>t.id===b),source:choice.source,decision:'new'}
  await assert.rejects(act('resolveRequirement',{...click,id:a}))
  await assert.rejects(act('resolveRequirement',{...click,bindingId:'other'}))
  await act('resolveRequirement',click)
  await assert.rejects(act('resolveRequirement',click))
  assert.deepEqual((await read(a)).focus,before[0].focus)
  const changed=await read(b)
  assert.equal(changed.focus.accepted,false)
  assert.equal(changed.requirements.changes.length,1)
  await post('named','计划「订单导出」：进入步骤 B')
  await f.pending(3)
  assert.equal((await read(a)).focus.phase,'B')
  assert.equal((await read(b)).focus.phase,'A')
  assert.doesNotMatch(f.calls[2].prompt,/前导零/)
})

test('an exact owner binds only original message slices and leaves a sibling proposal valid',async t=>{
  const {f,start,act,read,post,data}=scenario(t)
  const a=await start('订单导出',f.a),b=await start('发票导出',f.b)
  await post('maybe','计划「发票导出」：这一步能不能导出税率？')
  const sibling=await read(b)
  assert.ok(sibling.turns[0].proposal)
  await post('wrong','计划「不存在」：这一步新增地区列。')
  await post('edit','计划「订单导出」：订单号还要保留前导零。')
  const own=await read(a)
  assert.equal(own.requirements.changes.length,1)
  assert.match(own.requirements.changes[0].note,/订单号还要保留前导零/)
  assert.doesNotMatch(own.requirements.changes[0].note,/计划「|地区列/)
  assert.deepEqual((await read(b)).focus,sibling.focus)
  assert.equal((await data()).requirementChoices,undefined)
  await assert.rejects(act('includeStepQuestion',{...key(own),source:'u:maybe'}))
  await act('includeStepQuestion',{...key(sibling),source:'u:maybe'})
  const [edit]=(await read(b)).requirements.changes
  assert.match(edit.note,/税率/)
  assert.doesNotMatch(edit.note,/计划「|前导零/)
  assert.equal(f.calls.length,2)
})

test('an invalid target rolls back sign-off, duplicate accepts commit once and the last review can finish',async t=>{
  const {f,start,act,read}=scenario(t)
  const id=await start('订单导出',f.a)
  await f.deliver((await read(id)).tasks[0],'已核对')
  const first=await read(id),p={...key(first),afterAccept:'advance',target:'B'}
  for(const bad of [{target:undefined},{target:'A'},{target:'x'},{afterAccept:'finish',target:undefined},
    {afterAccept:'invalid'},{stamp:'过期'},{version:0},{confirmed:false},{bindingId:'other'}])
    await assert.rejects(act('acceptStep',{...p,...bad}))
  assert.deepEqual(await read(id),first)
  assert.equal(f.db.get('SELECT count(*) n FROM group_stage_review').n,0)
  const results=await Promise.allSettled([act('acceptStep',p),act('acceptStep',p)])
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  await f.pending(2)
  const next=await read(id)
  assert.equal(next.focus.phase,'B')
  assert.equal(next.requirements.acceptances.length,1)
  await f.deliver(next.tasks[1],'已交付')
  const finish={...key(await read(id)),afterAccept:'finish'}
  await act('acceptStep',finish)
  await f.restart()
  await assert.rejects(act('acceptStep',finish))
  const done=await read(id)
  assert.equal(done.state,'done')
  assert.equal(done.focus.following,false)
  assert.equal(done.requirements.acceptances.length,2)
  assert.equal(f.calls.length,2)
})

test('a crash after commit but before wake recovers the one pending successor without replay',async t=>{
  const {f,start,act,read,workflow}=scenario(t)
  const id=await start('订单导出',f.a)
  await f.deliver((await read(id)).tasks[0],'已核对')
  const p={...key(await read(id)),afterAccept:'advance',target:'B'}
  workflow().wake=async()=>{throw Error('simulated shutdown')}
  await assert.rejects(act('acceptStep',p),/simulated shutdown/)
  assert.equal(f.calls.length,1)
  await f.restart()
  await Promise.all([workflow().recover(),workflow().recover()])
  await f.pending(2)
  await assert.rejects(act('acceptStep',p))
  const plan=await read(id)
  assert.equal(plan.focus.phase,'B')
  assert.equal(plan.requirements.acceptances.length,1)
  assert.equal(workflow().runs(id).length,2)
})

test('rollback skips the unrelated last review, invalidates old actions and never repeats prior work',async t=>{
  const {f,start,act,read}=scenario(t)
  const id=await start('依赖路径',f.a,true,[action('A',f.a,'检查接口'),action('B',f.b,'检查颜色'),action('C',f.a,'复核接口',['A'])])
  const sign=async target=>act('acceptStep',{...key(await read(id)),afterAccept:'advance',target})
  await f.deliver((await read(id)).tasks[0],'接口已交付')
  const first=key(await read(id))
  await sign('B')
  await f.deliver((await read(id)).tasks[1],'界面已交付')
  assert.equal((await read(id)).focus.canBack,false)
  await sign('C')
  await f.deliver((await read(id)).tasks[2],'复核已交付')
  const c=await read(id)
  assert.equal(c.focus.previous.id,'A')
  await assert.rejects(act('backStep',{...key(c),target:'B'}))
  await act('backStep',{...key(c),target:'A'})
  await f.restart()
  assert.equal((await read(id)).focus.phase,'A')
  await assert.rejects(act('acceptStep',first))
  await sign('C')
  await assert.rejects(act('acceptStep',{...key(c),afterAccept:'finish'}))
  assert.deepEqual((await read(id)).tasks.map(t=>t.run),c.tasks.map(t=>t.run))
  assert.equal(f.calls.length,3)
})

test('edited delivery bytes reject combined sign-off before any handoff',async t=>{
  const {f,start,act,read}=scenario(t)
  const id=await start('文件复核',f.a)
  const file=join(prepare(f.db,f.calls[0].task),'deliverables','result.md')
  writeFileSync(file,'first')
  await f.deliver((await read(id)).tasks[0],'已交付 deliverables/result.md')
  const p={...key(await read(id)),afterAccept:'advance',target:'B'}
  writeFileSync(file,'other')
  await assert.rejects(act('acceptStep',p))
  assert.equal((await read(id)).requirements.acceptances.length,0)
  assert.equal(f.calls.length,1)
})

test('an upgraded unique focus index preserves a legacy signature, permits parallel gates and remains readable after rollback',async t=>{
  const {f,start,act,read}=scenario(t)
  const a=await start('订单导出',f.a)
  await f.deliver((await read(a)).tasks[0],'订单确认')
  await act('acceptStep',key(await read(a)))
  const before=await read(a)
  const legacyIndex='CREATE UNIQUE INDEX IF NOT EXISTS focus_by_binding ON group_workflow_focus(session,binding,team) WHERE following=1'
  f.db.db.exec('DROP INDEX focus_by_binding; '+legacyIndex)
  await f.restart()
  assert.equal(f.calls.length,1)
  const b=await start('发票导出',f.b)
  await f.pending(2)
  f.db.db.exec(legacyIndex)
  assert.deepEqual((await read(a)).focus,before.focus)
  assert.equal((await read(b)).focus.following,true)
  assert.equal(f.db.get('SELECT count(*) n FROM group_workflow_focus WHERE following=1').n,2)
})
