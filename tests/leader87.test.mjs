import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {agentPresetId} from '../plugin/presets.js'
import {cycleIntent} from '../plugin/leader-cycle.js'

const order='排查订单导出数据缺失的问题，找到原因后修复并测试'
const independent='排查订单导出数据缺失的问题，找到原因后修复，再让另一名成员做回归测试。'
const cause='验收1：通过 | 已复现仅导出第一页，138 条只返回 100 条'
const fix='验收1：通过 | 修正分页结束条件\n验收2：通过 | 用 138 条样本核对导出结果一致'
const check='验收1：通过 | 本地核对 138 条订单\n验收2：通过 | 总数和订单号一致'
const current=f=>parse(f.notices.at(-1))
const where=f=>({session:'main',bindingId:f.room.workspace.route('main').bindingId,team:f.team})
const review=(f,r,action='accept')=>f.call('group_review',{decisions:[{run:r.run,action,reason:action==='rework'?'请补齐分页检查的实际结果和依据':'已核对分页范围和样本数量'}]})
const info=async(f,key='u:A')=>(await f.room.sessionInfo('main')).group.find(m=>m.key===key)
const options=(f,mode,autoPlan=true)=>{
  const {workflow}=f.room.group,snap=f.db.snapshot(f.team),{bindingId}=where(f)
  workflow.setPolicy('main',bindingId,snap,{...workflow.policy('main',bindingId,snap),mode,autoPlan})
}
async function start(f,text=order){
  f.user('A',text)
  const tasks=[item('定位分页问题')]
  const [r]=await f.send(tasks,'stable')
  assert.equal((await f.send(tasks,'stable'))[0].run,r.run)
  await assert.rejects(f.send(tasks,'other'))
  await f.pending(1)
  await f.end('排查已派发')
  return r
}
function guard(f,i){
  const {branch,member,task}=f.calls[i]
  const cwd=f.db.detail(task.id).cwd
  mkdirSync(cwd,{recursive:true})
  f.ctx.workingDirectory={get:()=>cwd}
  const session={id:branch,header:{id:branch,origin:'side',parentSession:'main',cwd,agentPreset:agentPresetId(member.id)}}
  return (name,file_path='deliverables/fix.js')=>f.hooks.guard({name,agent:{session},arguments:{file_path}})
}
test('only complete original imperatives grant a local cycle',()=>{
  for(const text of [order,'帮我排查订单导出漏数据，查清后直接修复并验证','排查订单导出问题，定位后修复并测试'])
    assert.equal(cycleIntent(text)?.regression,false,text)
  assert.equal(cycleIntent(independent)?.regression,true)
  for(const text of ['示例：'+order,'只'+order,'如果'+order,order+'？',order+'。等我确认',order+'并部署',order+'，发邮件',
    '排查订单导出问题，找到原因后告诉我','排查不要改代码的问题，定位后修复并测试','排查密码泄露，查明后修复并测试',
    '排查订单导出问题，定位后修复并测试吗','请帮我分析：'+order,'排查订单导出问题，定位后再问我是否修复',order+'\n'+order])
    assert.equal(cycleIntent(text),undefined,text)
})
test('original request → diagnosis → verified local fix → summary, isolated from a later task and duplicate calls',async t=>{
  const f=fixture(t),r=await start(f)
  assert.equal((await info(f)).leaderPlan.stage,'diagnose')
  assert.match(f.calls[0].prompt,/只读排查/)
  const a=guard(f,0)
  assert.ok(a('write'))
  assert.ok(a('bash'))
  assert.ok(a('group_mention'))
  assert.equal(a('read'),undefined)
  f.user('B','另外核对发票')
  const [other]=await f.send([item('发票数量','乙')])
  await f.pending(2)
  await f.end('核对中')
  await f.deliver(r,cause)
  assert.equal(current(f).repair.eligible,true)
  assert.match(current(f).leaderPlan.next,/自动修复/)
  assert.doesNotMatch(JSON.stringify(current(f)),/发票/)
  const [one,two]=await Promise.all([review(f,r),review(f,r)])
  assert.deepEqual(one,two)
  const [job]=one.receipts
  assert.equal(job.anchor,'u:A')
  await f.pending(3)
  assert.equal(f.calls[2].member.id,f.a)
  assert.match(f.calls[2].prompt,/仅导出第一页/)
  const b=guard(f,2)
  assert.equal(b('write'),undefined)
  for(const tool of ['pwsh','web_fetch','group_send','group_mention','mcp__remote__write'])assert.ok(b(tool),tool)
  assert.ok(b('write','../bad'))
  await f.end('修复中')
  await f.deliver(job,fix)
  assert.equal(current(f).leaderPlan.stage,'repair')
  assert.deepEqual(current(f).priorResults.map(x=>x.run),[r.run])
  assert.equal((await review(f,job)).receipts.length,0)
  await f.end('修复分页并核对了 138 条。')
  await f.deliver(other,'发票完整')
  assert.equal(current(f).leaderPlan,undefined)
  await f.end('发票完成')
  await f.restart()
  assert.equal(f.calls.length,3)
  const state=await info(f)
  assert.equal(state.leaderPlan.accepted,true)
  assert.equal(state.delivery80.closed,false)
  assert.equal(state.followup.nextRun,job.run)
})
test('incomplete diagnosis must be reworked before any repair, and missing test evidence never closes',async t=>{
  const f=fixture(t),r=await start(f)
  await f.deliver(r,'猜测可能是分页')
  assert.equal(current(f).repair.eligible,false)
  assert.match(current(f).leaderPlan.next,/退回/)
  await assert.rejects(review(f,r),/验收项/)
  const [again]=(await review(f,r,'rework')).receipts
  await f.pending(2)
  await f.end('补充证据中')
  await f.deliver(again,cause)
  assert.equal(current(f).repair.eligible,true)
  const [job]=(await review(f,again)).receipts
  await f.pending(3)
  await f.end('修复中')
  await f.deliver(job,'验收1：通过 | 修改分页\n验收2：未通过 | 无测试数据')
  await assert.rejects(review(f,job))
  await f.end('仅文字答复')
  assert.match(current(f).reviewRequired,/尚未提交/)
  await f.end('仍未验收')
  assert.equal((await info(f)).delivery80,undefined)
  await f.restart()
  assert.equal(f.notices.length,4)
  assert.equal(f.calls.length,3)
})
test('independent QA follows a verified revised fix only, not a failed first revision',async t=>{
  const f=fixture(t)
  f.db.save({...f.db.profiles().find(a=>a.id===f.b),acceptance:true},f.models)
  const r=await start(f,independent)
  await f.deliver(r,cause)
  const [job]=(await review(f,r)).receipts
  await f.pending(2)
  await f.end('修复中')
  await f.deliver(job,'验收1：通过 | 修改分页\n验收2：未通过 | 仍遗漏一条')
  await assert.rejects(review(f,job))
  const [revision]=(await review(f,job,'rework')).receipts
  await f.pending(3)
  assert.equal(revision.member,'甲')
  await f.end('返工中')
  await f.deliver(revision,fix)
  assert.equal(current(f).regression.eligible,true)
  const [qa]=(await review(f,revision)).receipts
  assert.equal(qa.member,'乙')
  await f.pending(4)
  assert.doesNotMatch(f.calls[3].prompt,/仍遗漏一条/)
  await f.end('独立回归中')
  await f.deliver(qa,check)
  assert.equal(current(f).leaderPlan.stage,'regression')
  assert.equal((await review(f,qa)).receipts.length,0)
  await f.end('独立回归通过')
  assert.equal((await info(f)).followup.regressionRun,qa.run)
})
test('cancellation, policy change, withdrawal and changed host permissions prevent continuation',async t=>{
  for(const op of ['cancel','stop','mode','delete','permission']){
    const f=fixture(t),r=await start(f)
    if(op==='cancel')await f.room.group.followups.act({...where(f),op:'cancel',source:'u:A',confirmed:true})
    if(op==='stop'){
      f.user('stop','停止')
      await f.end('已停止')
    }
    if(op==='mode')options(f,'confirm')
    if(op==='delete')f.db.sql('INSERT INTO group_marks VALUES(?,?,?,?)','main','u:A',1,JSON.stringify({deleted:true}))
    if(op==='permission')f.ctx.get=()=>({current:()=>'changed'})
    await f.deliver(r,cause)
    if(op!=='delete'){
      assert.ok(!current(f).repair?.eligible,op)
      assert.equal((await review(f,r)).receipts.length,0,op)
    }
    assert.equal(f.calls.length,1)
  }
})
test('a manual review on an unrelated plan cannot change an existing repair grant',async t=>{
  const f=fixture(t),r=await start(f)
  const act=(op,p)=>f.room.group.workflow.act({...where(f),op,confirmed:true,...p})
  const draft=await act('draft',{goal:'核查发票',tasks:[{id:'invoice',task:'核查发票',member:f.b}]})
  await act('confirm',{...draft,stepwise:true})
  await f.pending(2)
  await f.deliver(r,cause)
  assert.equal(current(f).repair.eligible,true)
  assert.equal((await review(f,r)).receipts.length,1)
  await f.pending(3)
  const w=(await f.room.sessionInfo('main')).workflows.find(w=>w.id===draft.id)
  assert.ok(w.focus.following&&!w.focus.accepted)
  assert.doesNotMatch(f.calls[2].prompt,/核查发票/)
})
test('draft approval and disabled plans never enroll a new autonomous repair',async t=>{
  const f=fixture(t)
  options(f,'confirm')
  f.user('A',order)
  await assert.rejects(f.send([item('调查分页')]),/委派前确认/)
  assert.equal(f.calls.length,0)
  const plan=await f.call('group_plan',{op:'draft',goal:order,tasks:[{id:'A',member:'甲',task:'只读排查'}]})
  assert.equal(plan.state,'draft')
  options(f,'direct',false)
  f.user('B',order)
  const [r]=await f.send([item('调查分页')])
  await f.pending(1)
  await f.end('调查中')
  await f.deliver(r,cause)
  assert.equal(current(f).repair,undefined)
  assert.equal(current(f).leaderPlan,undefined)
})
test('a direct draft cannot start downstream steps before diagnosis, and explicit draft-only stays dormant',async t=>{
  const f=fixture(t)
  const plan={op:'draft',goal:order,tasks:[
    {id:'check',member:'甲',task:'只读定位分页遗漏'},
    {id:'fix',member:'甲',task:'修复分页',after:['check']},
    {id:'test',member:'乙',task:'回归测试',after:['fix']}]}
  f.user('draft',order)
  assert.equal((await f.call('group_plan',{...plan,draftOnly:true})).state,'draft')
  assert.equal(f.calls.length,0)
  await f.end('等待确认')
  f.user('A',order)
  const {receipts:[r]}=await f.call('group_plan',plan)
  await f.pending(1)
  assert.equal(r.anchor,'u:A')
  assert.equal(f.room.group.workflow.count('main',r.anchor),0)
  await f.end('只读定位中')
  await f.deliver(r,cause)
  assert.equal(f.calls.length,1)
  assert.equal(current(f).repair.eligible,true)
  assert.equal((await review(f,r)).receipts.length,1)
  await f.pending(2)
})
test('stepwise investigation never permits an automatic write when the session subsequently switches to auto',async t=>{
  const f=fixture(t)
  const mode=async stepwise=>f.room.group.workflow.act({...where(f),op:'progressMode',progress:'plan',
    version:(await f.room.sessionInfo('main')).dispatchPolicy.version,stepwise,confirmed:true})
  await mode(true)
  f.user('A',order)
  const {receipts:[r],notice}=await f.call('group_plan',{op:'draft',goal:order,tasks:[
    {id:'check',member:'甲',task:'只读定位分页遗漏'},
    {id:'fix',member:'甲',task:'修复分页',after:['check']}]})
  assert.match(notice,/等待用户确认/)
  await f.pending(1)
  await f.end('只读定位中')
  await mode(false)
  await f.deliver(r,cause)
  assert.equal(current(f).repair.eligible,false)
  assert.match(current(f).leaderPlan.next,/逐步验收/)
  assert.equal((await review(f,r)).receipts.length,0)
  assert.equal(f.calls.length,1)
})
test('an in-flight review rechecks cancellation after the asynchronous catalog lookup',async t=>{
  const f=fixture(t),r=await start(f)
  await f.deliver(r,cause)
  const delayed=Promise.withResolvers()
  f.room.runtime.catalog=()=>delayed.promise
  const pending=review(f,r)
  await f.room.group.followups.act({...where(f),op:'cancel',source:'u:A',confirmed:true})
  delayed.resolve(f.models)
  assert.equal((await pending).receipts.length,0)
  assert.equal(f.calls.length,1)
})
test('approval remains mandatory on both stages and no eligible second worker cannot silently complete the order',async t=>{
  const f=fixture(t,{approval:true})
  f.db.save({...f.db.profiles().find(a=>a.id===f.b),policy:'none'},f.models)
  f.user('A',independent)
  const [r]=await f.send([item('排查')])
  await f.end('等待审批')
  const approve=async(job,n,report)=>{
    assert.equal((await f.wait(job)).waiting.slot,'plan')
    assert.equal(f.calls.length,n-1)
    f.flow.approve(job.thread,job.run,'plan',true)
    await f.pending(n)
    assert.equal((await f.deliver(job,report)).waiting.slot,'final')
    assert.equal(f.notices.length,n-1)
    f.flow.approve(job.thread,job.run,'final',true)
    await f.wait(job)
  }
  await approve(r,1,cause)
  const [job]=(await review(f,r)).receipts
  await f.end('等待修复审批')
  await approve(job,2,fix)
  assert.equal((await review(f,job)).receipts.length,0)
  await f.end('缺少测试角色')
  const state=await info(f)
  assert.match(state.followup.blockedReason,/其他成员/)
  assert.equal(state.delivery80,undefined)
})
test('no worker text can enable the cycle without a matching human instruction or local grant',async t=>{
  const f=fixture(t)
  f.user('B','请问导出为什么漏数据？')
  const [r]=await f.send([item(order)])
  await f.pending(1)
  await f.end('排查中')
  await f.deliver(r,order)
  assert.equal(current(f).repair,undefined)
  assert.equal((await review(f,r)).receipts.length,0)
  await f.end('完成')
  f.db.save({...f.db.profiles().find(a=>a.id===f.a),policy:'read'},f.models)
  f.user('A',order)
  await assert.rejects(f.send([item('排查')]),/修复权限/)
  assert.equal(f.calls.length,1)
})
