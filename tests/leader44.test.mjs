import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {setImmediate as tick} from 'node:timers/promises'
import {agentPresetId} from '../plugin/presets.js'
import {Notice} from '../plugin/store.js'
import {fixture,item,parse,reason} from './dispatch-fixture.mjs'

const choose=(r,action,reason,member)=>({run:r.run,action,reason,member})
const decide=(f,...decisions)=>f.call('group_review',{decisions})
const latest=f=>parse(f.notices.at(-1))
const review=r=>choose(r,'review','复核数据来源和逐行汇总','乙')
const accept=r=>choose(r,'accept','核对表格与计算结果一致')
const ask=r=>choose(r,'ask','请用户确认后再继续')
const update=(f,id,changes)=>f.db.save({...f.db.profiles().find(a=>a.id===id),...changes},f.models)
async function finished(f,text,assignment=item('统计金额'),request='计算金额并核对'){
  f.user('root',request)
  const [r]=await f.send([assignment])
  await f.pending(1)
  await f.end('已交给甲')
  await f.deliver(r,text)
  return r
}
function publish(f,r,value){
  const folder=join(f.db.detail(r.thread).cwd,'deliverables')
  mkdirSync(folder,{recursive:true})
  writeFileSync(join(folder,'data.csv'),value)
}
// Exercise the DSH guard and the actual side-session tool registration, not
// only a prompt instruction. Each worker has its own task directory.
function side(f,r){
  const {branch,task,member,request,signal}=f.calls.find(c=>c.task.run===r.run)
  const cwd=f.db.detail(r.thread).cwd
  mkdirSync(cwd,{recursive:true})
  f.ctx.workingDirectory={get:()=>cwd}
  const tools=new Map()
  const session={id:branch,header:{id:branch,origin:'side',parentSession:'main',cwd,agentPreset:agentPresetId(member.id)},
    snapshotEvents:()=>[{type:'user/message',data:{source:{kind:'user',rpcId:request},content:[]}}]}
  const agent={session,ctx:{tools:{register(d){tools.set(d.name,d);return ()=>tools.delete(d.name)}}}}
  const dispose=f.room.group.install(agent,{task,request,signal})
  return {tools,dispose,guard:(name,args={})=>f.hooks.guard({name,arguments:args,agent}),
    call:async(name,args)=>JSON.parse(await tools.get(name).execute(args,{agent,signal}))}
}

test('group_status returns current roles, routes, grants and unpaged same-group load without calling a member',async t=>{
  const f=fixture(t)
  update(f,f.b,{policy:'read',role:'数据核验'})
  f.user('work','两项独立统计')
  assert.match(f.guard('group_review'),/回执/)
  await assert.rejects(decide(f,accept({run:'forged'})),Notice)
  const [a,b]=await f.send([item('华东'),item('西南')])
  await f.pending(2)
  const status=await f.call('group_status',{run:a.run})
  const [leader,author,checker]=status
  assert.equal(leader.assignable,false)
  assert.equal(author.model,'甲')
  assert.equal(author.provider,'test')
  assert.equal(author.modelAvailable,true)
  assert.equal(author.vision,true)
  assert.equal(author.load.running,2)
  assert.equal(author.executions.length,1)
  assert.equal(checker.role,'数据核验')
  assert.equal(checker.assignable,true)
  assert.ok(checker.permittedTools.includes('read')&&!checker.permittedTools.includes('write'))
  assert.equal(checker.load.running,0)
  assert.equal(f.calls.length,2)
  await f.end('已经分工')
  await Promise.all([f.deliver(a,'10'),f.deliver(b,'15')])
  assert.equal((await f.call('group_status',{}))[1].load.running,0)
  await f.end('合计25')
})

test('a cross-member review checks actual files, returns defects to the author, then verifies only the revised version',async t=>{
  const f=fixture(t)
  f.user('root','制作数据表并独立检查')
  const assignment={...item('汇总表格'),acceptance:['包含全部三行']}
  const [original]=await f.send([assignment],'stable')
  await assert.rejects(f.send([{...assignment,acceptance:['改过的验收要求']}],'stable'),Notice)
  await f.pending(1)
  assert.match(f.calls[0].prompt,/包含全部三行/)
  await f.end('已分工')
  publish(f,original,'one\ntwo')
  await f.deliver(original,'交付 `deliverables/data.csv`\n验收1：通过 | 报称三行')
  const first=latest(f).results[0]
  assert.equal(first.checks[0].passed,true)
  assert.equal(f.guard('group_review'),undefined)
  assert.match(f.guard('group_mention'),/回执/)
  assert.match(f.guard('pwsh'),/回执/)
  const attachment={source:first.source,index:0}
  assert.equal(JSON.parse((await f.call('group_read_attachment',attachment)).text).text,'one\ntwo')
  await assert.rejects(decide(f,{...review(original),member:'甲'}),Notice)
  await assert.rejects(decide(f,{...review(original),member:'外部成员'}),Notice)
  const [a,b]=await Promise.all([decide(f,review(original)),decide(f,review(original))])
  assert.deepEqual(a,b)
  await assert.rejects(decide(f,accept(original)),/已有判断/)
  const [checker]=a.receipts
  assert.equal(checker.anchor,'u:root')
  assert.equal(checker.member,'乙')
  await f.pending(2)
  assert.match(f.calls[1].prompt,/独立复核/)
  assert.match(f.calls[1].prompt,/data.csv/)
  const branch=side(f,checker)
  assert.deepEqual([...branch.tools.keys()].sort(),['group_history','group_permissions','group_read_attachment'])
  assert.equal(branch.guard('read',{file_path:'input.csv'}),undefined)
  for(const tool of ['bash','group_review','group_mention','group_send','write','web_fetch','run_code'])
    assert.ok(branch.guard(tool,{file_path:'deliverables/data.csv'}),tool)
  assert.equal(JSON.parse((await branch.call('group_read_attachment',attachment)).text).text,'one\ntwo')
  await assert.rejects(branch.call('group_history',{source:'u:root'}),Notice)
  branch.dispose()
  await f.end('已交给乙核对')
  await f.deliver(checker,'实读文件后发现仅两行\n验收1：未通过 | 第三行缺失')
  assert.equal(latest(f).results[0].reviewOf,original.run)
  assert.deepEqual(latest(f).priorResults.map(r=>r.run),[original.run])
  assert.equal(latest(f).results[0].checks[0].passed,false)
  await assert.rejects(decide(f,accept(checker)),/验收项/)
  await assert.rejects(decide(f,choose(checker,'rework','重做')),/失败项/)
  const [fix]=(await decide(f,choose(checker,'rework','补齐遗漏的第三行并重算合计'))).receipts
  await f.pending(3)
  assert.equal(fix.member,'甲')
  assert.match(f.calls[2].prompt,/补齐遗漏/)
  assert.match(f.calls[2].prompt,/第三行缺失/)
  assert.match(f.calls[2].prompt,/data.csv/)
  const repair=side(f,fix)
  assert.equal(repair.guard('write',{file_path:'deliverables/data.csv'}),undefined)
  for(const path of ['shared/input','../test','deliverables/../test'])assert.ok(repair.guard('write',{file_path:path}))
  assert.ok(repair.guard('pwsh'))
  repair.dispose()
  await f.end('发现遗漏，已交原作者修正')
  publish(f,fix,'one\ntwo\nthree')
  await f.deliver(fix,'修正版 `deliverables/data.csv`\n验收1：通过 | 重新读取可见三行')
  assert.ok(!latest(f).results[0].actions.includes('rework'))
  assert.ok(!latest(f).priorResults?.some(r=>r.run===original.run))
  await assert.rejects(decide(f,choose(fix,'rework','重新检查第一列')),Notice)
  const [verified]=(await decide(f,review(fix))).receipts
  await f.pending(4)
  await f.end('复验修订版')
  await f.deliver(verified,'验收1：通过 | 三项数据与源行一致')
  assert.equal(latest(f).results[0].round,3)
  assert.deepEqual(latest(f).results[0].actions,['accept','ask'])
  assert.deepEqual(latest(f).priorResults.map(r=>r.run),[fix.run])
  await assert.rejects(f.call('group_read_attachment',attachment),Notice)
  await assert.rejects(decide(f,choose(verified,'rework','再修下一列')),Notice)
  const accepted=await decide(f,accept(verified))
  assert.deepEqual(accepted.receipts,[])
  await f.end('核对完成，可以使用 data.csv')
  const panel=await f.room.sessionInfo('main')
  const exec=r=>panel.projects.find(p=>p.run===r.run).execution
  assert.deepEqual(exec(original).leaderReview,{action:'review',reason:review(original).reason,nextRun:checker.run})
  assert.equal(exec(checker).followupOf,original.run)
  assert.equal(exec(fix).followupOf,checker.run)
  assert.equal(exec(verified).leaderReview.action,'accept')
  const reply=panel.group.filter(m=>m.replyTo).at(-1)
  assert.equal(reply.replyTo,'u:root')
  assert.deepEqual(reply.deliveries.map(d=>d.run),[fix.run])
  await f.restart()
  assert.equal(f.calls.length,4)
  assert.equal(f.notices.length,4)
  assert.equal((await f.room.sessionInfo('main')).projects.find(p=>p.run===verified.run).execution.leaderReview.action,'accept')
})

test('missing evidence cannot pass or feed a relay, independent evidence can resolve the missing check',async t=>{
  const f=fixture(t)
  const r=await finished(f,'我完成了',{...item('统计'),acceptance:['列出计算过程']})
  assert.equal(latest(f).results[0].checks[0].passed,null)
  assert.ok(!latest(f).results[0].actions.includes('accept'))
  await assert.rejects(decide(f,accept(r)),Notice)
  await assert.rejects(decide(f,choose(r,'relay','写总结','乙')),Notice)
  const [b]=(await decide(f,review(r))).receipts
  await f.pending(2)
  await f.end()
  await f.deliver(b,'验收1：通过 | 核对 3 + 4 = 7')
  assert.equal(latest(f).results[0].checks[0].passed,true)
  await decide(f,accept(b))
  await f.end('合计7')
})

test('batch decisions are atomic and a steered leader cannot replay a committed relay or inspect another request',async t=>{
  const f=fixture(t)
  f.user('first','两个地区')
  const [a,b]=await f.send([item('地区一'),item('地区二')])
  f.user('later','其他工作')
  const [c]=await f.send([item('无关数据')])
  await f.pending(3)
  await f.end('已安排')
  await Promise.all([f.deliver(a,'地区一结果'),f.deliver(b,'地区二结果')])
  await assert.rejects(f.call('group_status',{run:c.run}),Notice)
  assert.doesNotMatch(JSON.stringify(await f.call('group_status',{})),/无关数据/)
  await assert.rejects(decide(f,review(a)),Notice)
  await assert.rejects(decide(f,review(a),accept(c)),Notice)
  await assert.rejects(decide(f,review(a),{...review(b),member:'不存在'}),Notice)
  assert.equal(f.db.get('SELECT count(*) n FROM group_leader_reviews').n,0)
  assert.equal(f.calls.length,3)
  const [next]=(await decide(f,choose(a,'relay','用已有数据制作第一份分析','乙'),accept(b))).receipts
  await f.pending(4)
  assert.match(f.calls[3].prompt,/地区一结果/)
  assert.doesNotMatch(f.calls[3].prompt,/地区二结果|无关数据/)
  f.user('intervening','新插入的消息')
  await assert.rejects(decide(f,review(a),accept(b)),Notice)
  await f.end('已收到新消息')
  assert.equal(f.state(a).state,'done')
  await f.deliver(c,'无关结果')
  assert.equal(latest(f).anchor,'u:later')
  await f.end('另一个问题已回答')
  await f.deliver(next,'分析完成')
  assert.equal(latest(f).anchor,'u:first')
  assert.deepEqual(latest(f).priorResults.map(r=>r.run),[a.run,b.run])
  assert.doesNotMatch(JSON.stringify(latest(f)),/无关数据|无关结果|新插入/)
  await f.end('分析完成')
  assert.equal(f.notices.length,3)
  assert.equal(f.calls.length,4)
})

for(const op of ['retry','reassign'])test('transient failure permits one leader-selected '+op+' with no tool or error payload replay',async t=>{
  const f=fixture(t)
  const first=await finished(f,new Notice('TIMEOUT private-provider-detail'))
  const data=latest(f).results[0]
  assert.equal(data.receipt.code,'timeout')
  assert.deepEqual(data.actions,['ask','retry','reassign'])
  assert.doesNotMatch(JSON.stringify(data),/private-provider-detail/)
  await assert.rejects(decide(f,accept(first)),Notice)
  const action=choose(first,op,'上次超时，核实来源',op==='retry'?undefined:'乙')
  const [again]=(await decide(f,action)).receipts
  await f.pending(2)
  assert.equal(again.member,op==='retry'?'甲':'乙')
  assert.match(f.calls[1].prompt,/统计金额/)
  assert.doesNotMatch(f.calls[1].prompt,/private-provider-detail|上次超时/)
  const branch=side(f,again)
  assert.ok(branch.guard('write',{file_path:'deliverables/data.csv'}))
  branch.dispose()
  await f.end('仅重试一次')
  await f.deliver(again,new Notice('NETWORK'))
  assert.deepEqual(latest(f).results[0].actions,['ask'])
  await assert.rejects(decide(f,choose(again,'retry','再次重试')),Notice)
  await decide(f,ask(again))
  await f.end('仍未收到结果，是否检查服务？')
  assert.equal(f.calls.length,2)
})

test('tools, permissions, uncertain execution, sensitive requests and exhausted retry limits require a user decision',async t=>{
  for(const [kind,error] of [['tools','TIMEOUT'],['permission','AUTH 403'],['budget','QUOTA'],
    ['unknown','未确认'],['sensitive','TIMEOUT'],['disabled','RATE_LIMIT']]){
    const f=fixture(t)
    if(kind==='disabled')update(f,f.a,{retries:0})
    f.user('root',kind==='sensitive'?'请发送邮件':'核对资料')
    const [r]=await f.send([item('核验')])
    await f.pending(1)
    if(kind==='tools'){
      const branch=side(f,r)
      assert.equal(branch.guard('write',{file_path:'results.csv'}),undefined)
      branch.dispose()
    }
    await f.end()
    await f.deliver(r,new Notice(error))
    assert.deepEqual(latest(f).results[0].actions,['ask'],kind)
    for(const op of [review(r),choose(r,'retry','试一次'),choose(r,'reassign','换人','乙')])await assert.rejects(decide(f,op),Notice)
    await decide(f,ask(r))
    assert.equal(f.calls.length,1)
    await f.end('需要核对')
  }
})

test('a question remains open across a sibling review and final acceptance without exposing failed text',async t=>{
  const f=fixture(t)
  f.user('mix','核对两组数据')
  const [a,b]=await f.send([item('第一组'),item('第二组')])
  await f.pending(2)
  await f.end('已安排')
  await Promise.all([f.deliver(a,'金额核对完毕'),f.deliver(b,new Notice('AUTH private-provider-log'))])
  const question=choose(b,'ask','第二组缺少访问权限，请确认是否改用公开数据。')
  const outcome=await decide(f,review(a),question)
  const expected=[{run:b.run,member:'甲',reason:question.reason}]
  assert.deepEqual(outcome.awaitingUser,expected)
  assert.equal(outcome.receipts.length,1)
  await f.pending(3)
  assert.doesNotMatch(f.calls[2].prompt,/第二组|private-provider-log/)
  await f.end('第一组已交复核，第二组是否改用公开数据？')
  await f.deliver(outcome.receipts[0],'第一组通过复核')
  assert.deepEqual(latest(f).awaitingUser,expected)
  assert.doesNotMatch(JSON.stringify(latest(f)),/private-provider-log/)
  const done=await decide(f,accept(outcome.receipts[0]))
  assert.deepEqual(done.awaitingUser,expected)
  assert.match(done.result,/待用户确认/)
  await f.end('第一组已完成，第二组仍待确认')
  assert.equal(f.calls.length,3)
})

test('approvals remain mandatory for follow-ups and a rejected result never becomes evidence',async t=>{
  const f=fixture(t,{approval:true})
  f.user('root','核验')
  const [r]=await f.send([item('校对')])
  await f.wait(r)
  await f.end('待批准')
  f.flow.approve(r.thread,r.run,'plan',true)
  await f.pending(1)
  await f.deliver(r,'已交付')
  f.flow.approve(r.thread,r.run,'final',true)
  await f.wait(r)
  const [b]=(await decide(f,review(r))).receipts
  await f.wait(b)
  assert.equal(f.db.detail(b.thread).waiting.slot,'plan')
  assert.equal(f.calls.length,1)
  await f.end('复核待审批')
  f.flow.approve(b.thread,b.run,'plan',true)
  await f.pending(2)
  await f.deliver(b,'不应回显的内部答复')
  f.flow.approve(b.thread,b.run,'final',false)
  await tick()
  assert.equal(latest(f).results[0].status,'rejected')
  assert.deepEqual(latest(f).results[0].actions,['ask'])
  assert.doesNotMatch(JSON.stringify(latest(f)),/不应回显/)
  await assert.rejects(decide(f,accept(b)),Notice)
  await f.end('复核未通过审批')
})

test('a changed request, withdrawn evidence, or a manual replacement invalidates a pending decision',async t=>{
  for(const kind of ['steering','withdrawn','manual','edit','hold','halt']){
    const f=fixture(t)
    const r=await finished(f,'交付')
    const started=Promise.withResolvers(),release=Promise.withResolvers()
    f.room.runtime.catalog=async()=>{started.resolve();await release.promise;return f.models}
    const pending=decide(f,review(r))
    await started.promise
    if(kind==='steering')f.user('later','已改方向')
    if(kind==='withdrawn'||kind==='edit')f.db.sql('INSERT INTO group_marks VALUES(?,?,?,?)',
      'main',kind==='withdrawn'?latest(f).results[0].source:r.anchor,1,JSON.stringify(kind==='edit'?{edited:true,text:'新要求'}:{deleted:true}))
    if(kind==='hold'||kind==='halt')f.db.sql('INSERT INTO group_holds VALUES(?,?,1,?,?)','main',r.anchor,kind,'[]')
    if(kind==='manual'){
      f.room.runtime.catalog=async()=>f.models
      await f.act(r,'rework',{text:'用户手工修改要求'})
      await f.pending(2)
    }
    release.resolve()
    await assert.rejects(pending,Notice)
    assert.equal(f.db.get('SELECT count(*) n FROM group_leader_reviews').n,0,kind)
    assert.equal(f.calls.length,kind==='manual'?2:1)
  }
})

test('a review cannot certify an original version replaced while its reviewer was working',async t=>{
  const f=fixture(t)
  const a=await finished(f,'原交付')
  const [b]=(await decide(f,review(a))).receipts
  await f.pending(2)
  await f.end('已复核')
  await f.deliver(b,'看过旧版本')
  const manual=await f.act(a,'rework',{text:'用户明确要求换版'})
  await f.pending(3)
  await assert.rejects(decide(f,accept(b)),Notice)
  await assert.rejects(decide(f,choose(b,'rework','只修订旧版本')),Notice)
  await f.end('等待用户的新版')
  await f.deliver(manual,'用户指定的新版')
  assert.deepEqual(latest(f).results[0].actions,[])
  await assert.rejects(decide(f,review(manual)),Notice)
  await f.end('新版已返回')
})

test('explicit no-delegation, fixed membership, budget and original user anchors remain enforced',async t=>{
  const f=fixture(t)
  f.user('solo','不要派发，请亲自处理')
  assert.match(f.guard('group_mention'),/亲自/)
  await assert.rejects(f.send([item('绕过')]),Notice)
  assert.equal(f.calls.length,0)
  await f.end('本人处理')
  update(f,f.b,{budget:1})
  const r=await finished(f,'结果')
  f.db.sql('INSERT INTO meter VALUES(?,?,?,?,?,?,?,?,?,?,?,?)','meter',1,Date.now(),r.thread,f.team,f.b,'test','乙',1,0,1,null)
  assert.equal((await f.call('group_status',{})).find(m=>m.name==='乙').assignable,false)
  await assert.rejects(decide(f,review(r)),/预算/)
  await assert.rejects(decide(f,{...review(r),member:'负责人'}),Notice)
  assert.equal(f.calls.length,1)
  await f.end('预算不足')
  await assert.rejects(decide(f,accept(r)),Notice)
})

test('restarting between a committed decision and the leader acknowledgement never replays the author',async t=>{
  const f=fixture(t)
  const r=await finished(f,'首份结果')
  const [next]=(await decide(f,review(r))).receipts
  await f.pending(2)
  await f.deliver(next,'已独立复核')
  await f.end(null,reason,{announce:false})
  await f.restart()
  assert.equal(f.state(r).state,'done')
  assert.equal(latest(f).results[0].run,next.run)
  assert.equal(f.calls.length,2)
  await decide(f,accept(next))
  await f.end('最终结论')
  await f.restart()
  assert.equal(f.notices.length,2)
})
