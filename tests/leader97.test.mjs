import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {cycleIntent,readIntent} from '../plugin/leader-cycle.js'
import {followIntent} from '../plugin/group-followups.js'
import {Notice} from '../plugin/store.js'

const order='这个订单导出的问题查清楚之后，顺便看看历史订单有没有受到影响，有问题一起处理。'
const check='帮我核对订单总数，列出差异。'
const extra='顺便看看历史订单有没有受到影响，有问题一起处理。'
const cause='验收1：通过 | 复现导出仅取了第一页，少 38 行。'
const report='验收1：通过 | 过去三个月启用另一导出接口，逐月与列表比对后数量一致。'
const scope=f=>({session:'main',bindingId:f.room.workspace.route('main').bindingId,team:f.team})
const current=f=>parse(f.notices.at(-1))
const root=async(f,key='u:A')=>(await f.room.sessionInfo('main')).group.find(m=>m.key===key)
const tasks=async f=>(await root(f)).leaderTasks
const profile=(f,id,changes)=>f.db.save({...f.db.profiles().find(a=>a.id===id),...changes},f.models)
const decide=(f,job,action='accept',reason='已核对实际分页和订单数量')=>
  f.call('group_review',{decisions:[{run:job.run,action,reason}]})
const submit=async(f,text=order,ack='收到，马上安排。')=>{
  f.user('A',text)
  await f.end(ack)
  await f.pending(1)
  return {run:f.calls[0].task.run,thread:f.calls[0].task.id}
}
const add=async(f,text=extra,id='B')=>{
  f.user(id,text)
  f.room.group.followups.observe(f.main.session,f.events.at(-1).data)
  await f.end('已登记')
}

test('read-only steps are separate from edit grants, questions and reported speech',()=>{
  for(const s of [order,'先排查订单导出问题，再核实历史订单是否也受影响。','请定位发票异常，然后核对以往开票记录有无受到波及']){
    assert.equal(cycleIntent(s)?.kind,'investigate',s)
    assert.ok(cycleIntent(s).impact)
  }
  for(const s of ['先把订单导出异常查清楚，修好后再验证一下。','请帮我核实订单漏导，弄清原因后马上改好并验证。'])
    assert.equal(cycleIntent(s)?.kind,'repair',s)
  assert.equal(followIntent(extra).kind,'investigate')
  assert.equal(readIntent(check).check,true)
  assert.equal(readIntent('只读排查分页异常').check,true)
  for(const s of ['同事说'+order,'如果'+order,'举例'+order,'请问'+order,order+'先不要处理。','“'+order+'”',
    '排查支付异常，顺便看看历史订单是否受影响','排查订单，查明后修复并验证？','能不能帮我查下订单导出的问题查清楚，修复并验证'])
    assert.equal(cycleIntent(s),undefined,s)
  for(const s of ['举例：'+check,'核对订单总数吗','核对订单有没有遗漏','核对这个问题','核对订单总数并改好','排查密码泄漏',
    '排查用户令牌','排查导出异常后重启服务','核对订单数量。然后发送邮件','先别核对发票','请问订单有多少','查一下这个'])
    assert.equal(readIntent(s),undefined,s)
})

test('an acknowledgement starts a read-only inspection and evidence gates its conditional impact check',async t=>{
  const f=fixture(t)
  profile(f,f.a,{policy:'read'})
  profile(f,f.b,{policy:'none'})
  const a=await submit(f)
  assert.equal((await root(f)).intent.explicitRepair,false)
  const list=await tasks(f)
  assert.deepEqual(list.items.map(i=>[i.owner,i.state]),[['甲','running'],['甲','pending']])
  assert.match(list.items[1].title,/历史订单/)
  f.dispatch.idle(f.main)
  await f.deliver(a,cause)
  assert.equal(current(f).repair,undefined)
  assert.equal(current(f).impact.eligible,true)
  assert.equal(current(f).leaderTasks.items[0].state,'review')
  assert.equal((await tasks(f)).state,'review')
  const [one,two]=await Promise.all([decide(f,a),decide(f,a)])
  assert.deepEqual(one,two)
  const [impact]=one.receipts
  await f.pending(2)
  assert.equal(f.room.group.review.spec(impact.run).cycle,'impact')
  assert.match(f.calls[1].prompt,/历史订单/)
  assert.doesNotMatch(f.calls[1].prompt,/用户已明确要求修复/)
  await f.end('根因已核实，继续核查影响')
  await f.deliver(impact,report)
  assert.match(current(f).leaderPlan.next,/有影响.*确认/)
  assert.equal(current(f).repair,undefined)
  assert.deepEqual((await decide(f,impact)).receipts,[])
  await f.end('未发现历史订单受影响')
  await f.restart()
  assert.equal((await tasks(f)).state,'done')
  assert.equal((await root(f)).intent.state,'done')
  assert.equal(f.calls.length,2)
})

test('general read-only fallback uses the idle member, never grants edits, and handles a safe failure once',async t=>{
  const f=fixture(t)
  f.user('old','另行统计发票')
  await f.send([item('发票统计')])
  await f.pending(1)
  await f.end('已安排发票统计')
  f.user('A',check)
  await f.end('明白，我来核查订单总数。')
  await f.pending(2)
  const {task,member}=f.calls[1],a={run:task.run,thread:task.id}
  assert.equal(member.id,f.b)
  assert.equal(f.room.group.review.spec(a.run).cycle,'inspect')
  await f.deliver(a,new Notice('NETWORK'))
  assert.deepEqual(current(f).results[0].actions,['ask','retry'])
  assert.match(current(f).leaderTasks.reason,/重试/)
  assert.doesNotMatch(JSON.stringify(current(f)),/发票/)
  await f.end('收到')
  assert.ok(current(f).reviewRequired)
  const [again]=(await decide(f,a,'retry','未执行工具，原成员重试一次')).receipts
  await f.end('已重试')
  await f.pending(3)
  assert.equal((await tasks(f)).items.length,1)
  assert.equal((await tasks(f)).items[0].run,again.run)
  await f.deliver(again,new Notice('NETWORK'))
  assert.deepEqual(current(f).results[0].actions,['ask'])
  await decide(f,again,'ask','能否补充可读取的本地资料？')
  await f.end('请补充资料')
  assert.equal((await tasks(f)).state,'waiting')
  assert.match((await tasks(f)).reason,/补充/)
  assert.equal(f.calls.length,3)
})

test('an unrelated focus allows independent work while explicit plans, approval and later orders retain priority',async t=>{
  for(const op of ['sent','plan','focus','approval','unclear','question','later','stopped','cancel']){
    const f=fixture(t),g=f.room.group
    if(op==='focus')g.workflow.focus.active=()=>true
    if(op==='approval'){
      const {bindingId}=scope(f),snap=f.db.snapshot(f.team)
      g.workflow.setPolicy('main',bindingId,snap,{...g.workflow.policy('main',bindingId,snap),mode:'confirm'})
    }
    f.user('A',op==='question'?'请问订单有多少？':check)
    if(op==='sent')await f.send([item('核对订单数据','乙')])
    if(op==='plan')await f.call('group_plan',{op:'draft',draftOnly:true,goal:'订单核查',tasks:[{id:'one',task:'核查金额',member:'甲'}]})
    if(op==='later')f.user('B','算了，先暂停')
    if(op==='unclear'||op==='cancel'){
      await f.call('group_intent',{kind:'unclear',goal:'核对订单',question:'哪一天？',scope:[],acceptance:[],prohibitions:[],next:[]})
      if(op==='cancel')await g.intents.act({...scope(f),source:'u:A',op:'cancel',confirmed:true})
    }
    await f.end('收到',op==='stopped'?{kind:'aborted',reason:{kind:'user'}}:undefined)
    assert.equal(f.calls.length,op==='sent'||op==='focus'?1:0,op)
    if(op==='plan')assert.equal((await tasks(f)).state,'waiting')
    if(op==='sent')assert.equal((await tasks(f)).items[0].owner,'乙')
  }
})

test('multiple repeated addenda are reconciled with the same member and one live run, even after rework',async t=>{
  const f=fixture(t),a=await submit(f,check)
  await add(f,extra)
  await add(f,extra,'C')
  assert.equal((await tasks(f)).items.length,2)
  await f.deliver(a,cause)
  assert.equal(current(f).impact.eligible,true)
  const [impact]=(await decide(f,a)).receipts
  await f.end('已派影响排查')
  await f.pending(2)
  await add(f,extra,'D')
  await f.deliver(impact,'可能没影响，缺少对比数据。')
  await assert.rejects(decide(f,impact),/验收项/)
  const [revision]=(await decide(f,impact,'rework','请用同一月份的历史列表补齐比对证据')).receipts
  await f.pending(3)
  await f.end('等待补充')
  await f.deliver(revision,report)
  assert.equal(current(f).impact,undefined)
  assert.equal((await decide(f,revision)).receipts.length,0)
  await f.end('已核实')
  for(const id of ['B','C','D'])assert.equal((await root(f,'u:'+id)).followup.nextRun,revision.run)
  assert.deepEqual((await tasks(f)).items.map(i=>i.state),['done','done'])
})

test('holds, revocation and changing the input block the second step; an unrelated plan does not',async t=>{
  for(const op of ['hold','cancel','focus','withdraw','approval']){
    const f=fixture(t),a=await submit(f,check)
    await add(f)
    if(op==='hold')await add(f,'先暂停一下，等我确认。','C')
    await f.deliver(a,cause)
    assert.equal(!!current(f).impact?.eligible,op!=='hold')
    const catalog=Promise.withResolvers()
    f.room.runtime.catalog=()=>catalog.promise
    const decision=decide(f,a)
    if(op==='cancel')await f.room.group.followups.act({...scope(f),source:'u:B',op:'cancel',confirmed:true})
    if(op==='focus')f.room.group.workflow.focus.active=()=>true
    if(op==='withdraw')f.db.sql('INSERT INTO group_marks VALUES(?,?,?,?)','main','u:B',1,JSON.stringify({deleted:true}))
    if(op==='approval'){
      const {workflow}=f.room.group,{bindingId}=scope(f),snap=f.db.snapshot(f.team)
      workflow.setPolicy('main',bindingId,snap,{...workflow.policy('main',bindingId,snap),mode:'confirm'})
    }
    catalog.resolve(f.models)
    const {receipts}=await decision
    if(op==='focus'){
      assert.equal(receipts.length,1)
      assert.equal(receipts[0].anchor,'u:A')
      await f.pending(2)
      assert.equal(f.calls.length,2)
    }else{
      assert.deepEqual(receipts,[],op)
      assert.equal(f.calls.length,1,op)
    }
  }
})

test('the original author may still propose a fix with a read-only profile after a pinned, explicit repair request',async t=>{
  const f=fixture(t)
  profile(f,f.a,{policy:'read',allowDelegate:false})
  f.user('A','ASK62 排查订单漏导')
  const [a]=await f.send([item('LOOKUP62 查明漏导原因')])
  await f.pending(1)
  await f.end('已提交')
  const code=(await root(f)).issueCode
  await add(f,'【追加 #'+code+'】 你查到对应问题之后，直接启动修复工作流去修复。顺便告诉我，历史订单也受影响吗？')
  await f.deliver(a,'FOUND62 导出只读取了第一页，历史订单也受影响。')
  assert.equal(current(f).repair.readOnly,true)
  const [job]=(await decide(f,a)).receipts
  await f.pending(2)
  assert.equal(job.member,'甲')
  assert.equal(f.calls[1].member.policy,'read')
  assert.match(f.calls[1].prompt,/仅提供修复建议/)
  assert.equal((await root(f,'u:B')).followup.question,true)
})

test('one failing sibling triggers one review reminder and only that assignment is retried',async t=>{
  const f=fixture(t)
  f.user('A','分别核对北区和南区的订单')
  const [north,south]=await f.send([item('核对北区'),item('核对南区','乙')])
  await f.pending(2)
  await f.end('分别委派')
  await f.deliver(north,'北区清单核对一致，共 100 笔')
  await f.deliver(south,new Notice('TIMEOUT'))
  assert.equal(current(f).leaderPlan.stage,'review')
  assert.deepEqual(current(f).leaderTasks.items.map(i=>i.owner),['甲','乙'])
  await f.end('收到')
  assert.ok(current(f).reviewRequired)
  const {receipts}=await f.call('group_review',{decisions:[
    {run:north.run,action:'accept',reason:'已核对 100 笔订单'},
    {run:south.run,action:'retry',reason:'读取前超时，未执行工具'}
  ]})
  assert.deepEqual(receipts.map(r=>r.member),['乙'])
  await f.pending(3)
  await f.end('保留北区，重试南区')
  assert.deepEqual((await tasks(f)).items.map(i=>[i.owner,i.state]),[['甲','done'],['乙','running']])
  await f.deliver(receipts[0],'南区订单核对一致')
  assert.deepEqual(current(f).priorResults.map(r=>r.run),[north.run])
  await decide(f,receipts[0])
  await f.end('两区均已核实')
  assert.equal((await tasks(f)).state,'done')
})

test('a topic-specific addendum never switches to a neighbouring active investigation',async t=>{
  const f=fixture(t)
  f.user('A','排查订单导出漏单')
  const [a]=await f.send([item('核查订单')])
  await f.pending(1)
  await f.end('已安排订单')
  f.user('other','排查发票生成报错')
  const [b]=await f.send([item('核查发票','乙')])
  await f.pending(2)
  await f.end('已安排发票')
  await add(f,order)
  assert.equal((await root(f,'u:B')).followup.state,'choose')
  await f.room.group.followups.act({...scope(f),op:'select',source:'u:B',anchor:'u:A',confirmed:true})
  await f.deliver(b,'发票模板缺失')
  assert.equal(current(f).impact,undefined)
  assert.doesNotMatch(JSON.stringify(current(f).leaderTasks),/订单/)
  await f.end('请补充模板')
  await f.deliver(a,'订单导出只读取一页')
  assert.equal(current(f).impact.eligible,true)
  await assert.rejects(f.call('group_review',{decisions:[{run:a.run,action:'relay',member:'乙',reason:'按其他任务继续处理'}]}))
  const [job]=(await decide(f,a)).receipts
  assert.equal(job.anchor,'u:A')
  assert.equal(job.member,'甲')
  await f.pending(3)
  assert.doesNotMatch(f.calls[2].prompt,/发票模板/)
})

test('the team approval gate remains in force and rejected work is not reissued',async t=>{
  const f=fixture(t,{approval:true})
  f.user('A',check)
  await f.end('收到')
  const [job]=(await f.room.sessionInfo('main')).projects
  await f.wait(job)
  assert.equal((await tasks(f)).state,'waiting')
  f.flow.approve(job.thread,job.run,'plan',false)
  await f.wait(job)
  assert.equal((await tasks(f)).state,'cancelled')
  assert.equal(f.calls.length,0)
  assert.equal((await f.room.sessionInfo('main')).projects.length,1)
})
