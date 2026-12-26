import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {followIntent} from '../plugin/group-followups.js'
import {agentPresetId} from '../plugin/presets.js'
import {installAcceptance} from '../plugin/acceptance-agent.js'

const order='查明原因后直接修复，再让测试工程师做回归测试。'
const cause='订单服务提前结束，仅读取了第一页。'
const fixed='验收1：通过 | 已复现 138 条仅导出 100 条的问题并修复分页\n验收2：通过 | 本地自测 138 条已全部导出'
const tested='验收1：通过 | 测试环境导出 138 条订单\n验收2：通过 | 与页面列表总量和订单号核对一致'
const review=(f,...rows)=>f.call('group_review',{decisions:rows.map(({run})=>({run,action:'accept',reason:'交付证据已核实。'}))})
const who=f=>({session:'main',bindingId:f.room.workspace.route('main').bindingId,team:f.team})
const action=(f,op)=>f.room.group.followups.act({...who(f),op,source:'u:extra',confirmed:true})
async function data(f){
  const state={...who(f),sessionId:'main',group:await f.room.group.feed('main'),projects:[{dispatchState:'pending',anchor:'u:A'}]}
  f.room.group.followups.view(state,f.events)
  return state.group
}
const follow=async f=>(await data(f)).find(m=>m.key==='u:extra')?.followup
async function start(f,{tester=true,pair=false}={}){
  if(tester){
    const profile=f.db.profiles().find(p=>p.id===f.b)
    f.db.save({...profile,acceptance:true},f.models)
  }
  f.user('A','查一下订单导出的问题')
  const receipt=await f.send([item('定位根因'),...pair?[item('复现遗漏','乙')]:[]])
  await f.pending(receipt.length)
  await f.end('已提交排查')
  return receipt
}
async function add(f,text=order,id='extra'){
  f.user(id,text)
  f.room.group.followups.observe(f.main.session,f.events.at(-1).data)
  await f.end('已登记')
}
test('independent regression requires a complete instruction and never an unanchored quotation',()=>{
  assert.equal(followIntent(order).regression,true)
  assert.equal(followIntent('定位后修复，然后交给测试成员进行回归验证').regression,true)
  for(const text of ['示例：'+order,order+'不用修复','新问题：'+order,'定位后修复，再让测试工程师做回归测试吗？',
    '定位后修复，再让测试工程师做回归测试并部署','查明后直接修复，明天可以让测试工程师做回归吗？']){
    assert.notEqual(followIntent(text)?.kind,'repair',text)
  }
})
test('two investigators → one verified repair → one independent tester, receipts survive restart and repeated reviews',async t=>{
  const f=fixture(t),[dev,tester]=await start(f,{pair:true})
  await add(f)
  assert.equal((await follow(f)).regression,true)
  await f.deliver(tester,'列表 138 条，导出 100 条')
  assert.equal(f.notices.length,0)
  await f.deliver(dev,cause)
  assert.equal(parse(f.notices[0]).repair.owner,dev.run)
  const result=await review(f,tester,dev)
  assert.deepEqual(await review(f,tester,dev),result)
  const [fix]=result.receipts
  assert.equal(result.receipts.length,1)
  assert.equal(fix.member,'甲')
  assert.equal(fix.anchor,'u:A')
  await f.pending(3)
  assert.match(f.calls[2].prompt,/仅读取了第一页/)
  assert.match(f.calls[2].prompt,/列表 138 条/)
  await f.end('已派发修复')
  await f.deliver(fix,fixed)
  assert.equal(parse(f.notices[1]).regression.eligible,true)
  await f.end('仅回复文字')
  assert.match(parse(f.notices[2]).reviewRequired,/回归尚未启动/)
  const reg=await review(f,fix)
  assert.deepEqual(await review(f,fix),reg)
  const [qa]=reg.receipts
  assert.equal(qa.member,'乙')
  assert.equal(qa.anchor,'u:A')
  await assert.rejects(action(f,'cancelRegression'))
  await f.pending(4)
  assert.match(f.calls[3].prompt,/独立回归测试/)
  assert.match(f.calls[3].prompt,/本地自测/)
  await f.end('验收已提交')
  await f.deliver(qa,tested)
  assert.equal(parse(f.notices[3]).regression,undefined)
  assert.equal((await review(f,qa)).receipts.length,0)
  await f.end('回归通过')
  await f.restart()
  const info=await follow(f)
  assert.equal(info.nextRun,fix.run)
  assert.equal(info.regressionRun,qa.run)
  const root=(await f.room.sessionInfo('main')).group.find(m=>m.key==='u:A')
  assert.equal(root.delivery80?.closed,false,'completed repair with independent QA is ready for user acceptance')
  assert.equal(f.calls.length,4)
  await assert.rejects(action(f,'restore'))
})
test('restore after cancellation requires a pending investigation and respects superseding human input',async t=>{
  const f=fixture(t),[r]=await start(f)
  await add(f)
  await action(f,'cancel')
  assert.equal((await follow(f)).restorable,true)
  await action(f,'restore')
  await assert.rejects(action(f,'restore'))
  await f.deliver(r,cause)
  assert.equal(parse(f.notices[0]).repair.eligible,true)
  await action(f,'cancel')
  await assert.rejects(action(f,'restore'))
  assert.equal((await review(f,r)).receipts.length,0)
  const g=fixture(t)
  await start(g)
  await add(g)
  await add(g,'先不要修复，等我确认','hold')
  await assert.rejects(action(g,'restore'))
})
test('independent question does not authorize repair and explicitly pinned supplement reaches only the original branch',async t=>{
  const f=fixture(t),[r]=await start(f)
  f.user('B','查一下角色权限')
  const [b]=await f.send([item('核对入口')])
  await f.pending(2)
  await f.end('已提交')
  await add(f,'新问题：'+order,'independent')
  assert.equal(f.room.group.followups.rows('main',who(f).bindingId).length,0)
  const code=(await data(f)).find(m=>m.key==='u:A').issueCode
  await add(f,'【追加 #'+code+'】 也检查一下历史订单，尤其是已退款的记录。')
  assert.equal((await follow(f)).kind,'note')
  assert.equal(f.db.get('SELECT count(*) n FROM group_notes WHERE run=?',r.run).n,1)
  assert.equal(f.db.get('SELECT count(*) n FROM group_notes WHERE run=?',b.run).n,0)
})
test('missing role, failed checks or withdrawn authorization never schedule independent regression',async t=>{
  for(const reason of ['role','checks','withdraw','permission']){
    const f=fixture(t),[r]=await start(f,{tester:reason!=='role'})
    await add(f)
    await f.deliver(r,cause)
    const [fix]=(await review(f,r)).receipts
    await f.pending(2)
    await f.end('开始修复')
    await f.deliver(fix,reason==='checks'?'没有执行测试':fixed)
    if(reason==='withdraw')f.db.sql('INSERT INTO group_marks VALUES(?,?,?,?)','main','u:extra',1,JSON.stringify({deleted:true}))
    if(reason==='permission')f.ctx.get=()=>({current:()=>'changed'})
    if(reason==='checks'||reason==='permission')await assert.rejects(review(f,fix))
    else assert.equal((await review(f,fix)).receipts.length,0)
    if(reason==='role'){
      assert.match((await follow(f)).blockedReason,/测试成员/)
      await action(f,'cancelRegression')
      assert.equal((await follow(f)).blockedReason,undefined)
    }
    assert.equal(f.calls.length,2)
  }
})
test('a user can stop a pending regression without aborting an issued repair',async t=>{
  const f=fixture(t),[r]=await start(f)
  await add(f)
  await f.deliver(r,cause)
  const [fix]=(await review(f,r)).receipts
  await f.pending(2)
  await f.end('开始修复')
  await add(f,'取消后续回归测试','stop')
  assert.equal((await follow(f)).regressionCancelled,true)
  await f.deliver(fix,fixed)
  assert.equal(parse(f.notices.at(-1)).regression,undefined)
  assert.equal((await review(f,fix)).receipts.length,0)
  assert.equal(f.calls.length,2)
})
test('withdrawing only regression before diagnosis preserves the authorized repair',async t=>{
  const f=fixture(t),[r]=await start(f)
  await add(f)
  await add(f,'取消回归测试','stop')
  assert.equal((await follow(f)).regressionCancelled,true)
  await f.deliver(r,cause)
  const payload=parse(f.notices.at(-1))
  assert.equal(payload.repair.eligible,true)
  assert.equal(payload.repair.regression,undefined)
  const [fix]=(await review(f,r)).receipts
  await f.pending(2)
  await f.end('开始修复')
  await f.deliver(fix,fixed)
  assert.equal(parse(f.notices.at(-1)).regression,undefined)
  assert.equal((await review(f,fix)).receipts.length,0)
  assert.equal((await follow(f)).regressionCancelled,true)
})
test('an expired target is not dispatched as a new task or added to a remaining task',async t=>{
  for(const pending of [false,true]){
    const f=fixture(t),[r]=await start(f)
    const code=(await data(f)).find(m=>m.key==='u:A').issueCode
    await f.deliver(r,cause)
    await review(f,r)
    await f.end('已回复')
    if(pending){
      f.user('B','查一下账户权限')
      await f.send([item('排查授权')])
      await f.pending(2)
      await f.end('已派发')
    }
    f.user('extra','【追加 #'+code+'】 '+order)
    await assert.rejects(f.send([item('另开任务')]),/追加已登记/)
    await f.end('未送达')
    const info=await follow(f)
    assert.equal(info.state,'choose')
    assert.deepEqual(info.choices,[])
    assert.equal(info.anchor,null)
    assert.equal(f.calls.length,pending?2:1)
  }
})
test('cancelRegression rechecks eligibility at review time and persists across restart',async t=>{
  const f=fixture(t),[r]=await start(f)
  await add(f)
  await assert.rejects(action(f,'cancelRegression'))
  await f.deliver(r,cause)
  const [fix]=(await review(f,r)).receipts
  await f.pending(2)
  await f.end('开始修复')
  assert.equal((await follow(f)).canCancelRegression,true)
  await f.deliver(fix,fixed)
  assert.equal(parse(f.notices.at(-1)).regression.eligible,true)
  await action(f,'cancelRegression')
  await assert.rejects(action(f,'cancelRegression'))
  assert.equal((await review(f,fix)).receipts.length,0)
  await f.end('独立回归已撤销')
  await f.restart()
  const info=await follow(f)
  assert.equal(info.nextRun,fix.run)
  assert.equal(info.state,'started')
  assert.equal(info.regressionCancelled,true)
  assert.equal(info.blockedReason,undefined)
  assert.equal(f.calls.length,2)
})
test('a read-only verification can never authorize repair, even with an explicit known issue reference',async t=>{
  for(const method of ['request','replacement']){
    const f=fixture(t),[r,prior]=await start(f,{pair:true})
    await add(f)
    await f.deliver(prior,'已复现')
    if(method==='request')f.db.sql('UPDATE team_session_runs SET request=? WHERE run=?',JSON.stringify(['verify-only',prior.run]),r.run)
    else f.db.sql('INSERT INTO group_replacements VALUES(?,?,?)',prior.run,r.run,'verify')
    await f.deliver(r,cause)
    const payload=parse(f.notices.at(-1))
    assert.equal(payload.repair.eligible,false)
    assert.equal((await review(f,...payload.results)).receipts.length,0)
    assert.equal(f.calls.length,2)
  }
})
test('a regression worker cannot reuse a browser assignment from another issue, tester, binding or version',async t=>{
  const f=fixture(t),[r]=await start(f)
  await add(f)
  await f.deliver(r,cause)
  const [fix]=(await review(f,r)).receipts
  await f.pending(2)
  await f.end('开始修复')
  await f.deliver(fix,fixed)
  await review(f,fix)
  await f.pending(3)
  const {branch,task,request,member,signal}=f.calls[2],tools=new Map()
  const session={id:branch,header:{id:branch,origin:'side',parentSession:'main',agentPreset:agentPresetId(member.id)},
    snapshotEvents:()=>[{type:'user/message',data:{source:{kind:'user',rpcId:request},content:[]}}]}
  const agent={session,ctx:{tools:{register(tool){tools.set(tool.name,tool);return ()=>tools.delete(tool.name)}}}}
  installAcceptance(f.room,{project:()=>({version:'v1'})})
  t.after(f.room.group.install(agent,{task,request,signal}))
  const tool=tools.get('group_acceptance')
  assert.ok(tool)
  assert.equal(tools.has('group_mention'),false)
  const route=f.room.group.current('main'),key=JSON.stringify([route.workspaceId,route.workspace,route.team])
  const restricted=/当前问题没有对应版本已授权的验收记录/
  const call=op=>tool.execute({op,version:'v1'},{agent,signal})
  await assert.rejects(call('run'),restricted)
  for(const [anchor,actor,version,binding] of [
    ['u:B',f.b,'v1',route.bindingId],['u:A',f.b,'old',route.bindingId],['u:A',f.a,'v1',route.bindingId],['u:A',f.b,'v1','old']
  ]){
    f.db.sql('INSERT INTO qa_assignments VALUES(?,?,?,?,?,?,?,?,?)',key,'main',binding,'prior',anchor,actor,version,'record',1)
    await assert.rejects(call('run'),restricted)
  }
  f.db.sql('INSERT INTO qa_assignments VALUES(?,?,?,?,?,?,?,?,?)',key,'main',route.bindingId,'prior','u:A',f.b,'v1','record',1)
  await assert.rejects(call('ask'),restricted)
  await assert.rejects(call('history'),restricted)
})

test('a pinned upload is routed once to its original leader, never auto-repaired or copied to workers',async t=>{
  const f=fixture(t)
  await start(f,{pair:true})
  const pin=(await data(f)).find(m=>m.key==='u:A').issueCode
  const parts=['image','file'].map(type=>({type,attachment:{attachmentId:'private-'+type}}))
  f.user('extra','【追加 #'+pin+'】 '+order,parts)
  f.room.group.followups.observe(f.main.session,f.events.at(-1).data)
  await f.end('已登记')
  const current=()=>f.room.group.followups.current('main',who(f).bindingId,'u:A',f.events).filter(x=>x.source==='u:extra')
  assert.equal(current().length,1)
  assert.equal(current()[0].attachmentCount,2)
  assert.equal(current()[0].kind,'question')
  assert.equal(current()[0].regression,undefined)
  assert.equal(f.db.all('SELECT id FROM group_notes').length,0)
  parts[1].attachment.attachmentId='replacement'
  assert.equal(current().length,0)
})
