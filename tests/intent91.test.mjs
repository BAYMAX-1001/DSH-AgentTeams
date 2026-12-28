import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {cycleIntent} from '../plugin/leader-cycle.js'
import {followIntent} from '../plugin/group-followups.js'

const problem='订单导出漏数据，查清楚以后直接改好再跑回归'
const order='先查一下导出少了哪些订单，查完直接修复并验证'
const extra='查到原因后直接修复并验证'
const proposal={kind:'repair',goal:'修复订单漏导',scope:['订单导出'],acceptance:['核对全部订单号和总量'],
  prohibitions:['不影响发票导出'],next:['检查分页','修复并验证']}
const who=f=>({session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId})
const record=(f,args=proposal)=>f.call('group_intent',args)
const current=(f,key='u:A')=>f.room.group.intents.current('main',who(f).bindingId,key,f.events)
const view=async(f,key='u:A')=>(await f.room.sessionInfo('main')).group.find(m=>m.key===key)?.intent
const cancel=(f,options={})=>f.room.group.intents.act({...who(f),op:'cancel',source:'u:A',confirmed:true,...options})
const accept=(f,r)=>f.call('group_review',{decisions:[{run:r.run,action:'accept',reason:'核实了分页边界和样本数量'}]})
const count=f=>f.db.get('SELECT count(*) n FROM group_intents').n

test('colloquial commands require a complete imperative and distinguish an independent test from local verification',()=>{
  assert.deepEqual(cycleIntent(problem),{kind:'repair',topic:'订单导出漏数据',regression:false})
  assert.deepEqual(cycleIntent(order),{kind:'repair',topic:'导出少了哪些订单',regression:false})
  assert.equal(cycleIntent('订单导出漏数据，查清楚以后直接改好再让另一名成员跑回归')?.regression,true)
  assert.equal(followIntent(extra)?.kind,'repair')
  assert.equal(followIntent('请你查到原因后直接修复并验证。')?.kind,'repair')
  assert.equal(followIntent('查清楚以后直接改好再跑回归')?.kind,'repair')
  assert.equal(followIntent(extra)?.regression,undefined)
  for(const text of ['讨论一下'+problem,'同事说'+problem,'示例'+problem,'如果'+problem,'请解释'+order,
    problem+'？','“'+problem+'”','我只想知道'+problem,problem+'，等我确认','先不要'+problem,problem+'并部署',
    '只分析'+problem,problem+'，再发给客户',problem+'\n先别修改','排查密码泄漏，'+extra,'订单导出漏数据，查清后能否修复并验证'])
    assert.equal(cycleIntent(text),undefined,text)
  for(const text of [extra+'？','讨论'+extra,'“'+extra+'”','如果'+extra,extra+'，先等我确认','不要'+extra,
    extra+'。只读','引用：'+extra,extra+'。顺便告诉我能否修复？',extra+'并推送','请把这段话转给同事：'+extra])
    assert.notEqual(followIntent(text)?.kind,'repair',text)
})

test('leader tool records structured advice only, checks schema, and deduplicates by immutable human source',async t=>{
  const f=fixture(t)
  f.user('A','只讨论订单漏导可能的原因，先别动代码。')
  assert.match(f.room.group.leaderPrompt(f.team,'main',who(f).bindingId),/group_intent/)
  assert.equal(f.guard('group_intent'),undefined)
  for(const bad of [{source:'u:B'},{binding:'another'},{explicitRepair:true},{kind:'approve'},{next:'修复'},
    {scope:Array(9).fill('订单')},{goal:'密码：1234'},{acceptance:[null]},{op:'cancel'}])
    await assert.rejects(record(f,{...proposal,...bad}))
  assert.equal(count(f),0)
  const [a,b]=await Promise.all([record(f),record(f)])
  assert.deepEqual(a,b)
  assert.equal(a.origin,'leader')
  assert.equal(a.source,'u:A')
  assert.equal(a.explicitRepair,false)
  assert.equal(a.state,'confirm')
  assert.match(a.result,/确认/)
  assert.deepEqual(a.prohibitions,proposal.prohibitions)
  assert.deepEqual(await record(f,{op:'get'}),await view(f))
  await assert.rejects(record(f,{...proposal,goal:'另一任务'}),/已有/)
  assert.equal(count(f),1)
  assert.equal(f.calls.length,0)
  assert.equal(f.room.group.followups.rows('main',who(f).bindingId).length,0)
  assert.equal(f.room.group.followups.cycle(f.main.session,'u:A'),undefined)
  await f.end('请确认具体范围。')
  await assert.rejects(record(f))
  await f.restart()
  assert.equal((await view(f)).state,'confirm')
  f.user('B','换个问题，核对发票模板')
  assert.equal(current(f).state,'expired')
  assert.equal(await record(f,{op:'get'}),null)
})

test('a textual acknowledgement still records the original order, with no dispatch, and cancellation survives restart',async t=>{
  const f=fixture(t)
  f.user('A',problem)
  const {intents}=f.room.group
  const before=intents.ensure(f.main.session,'u:A')
  assert.equal(before.explicitRepair,true)
  assert.equal(before.origin,'rule')
  assert.equal(before.state,'recorded')
  assert.deepEqual(intents.ensure(f.main.session,'u:A'),before)
  await assert.rejects(cancel(f,{bindingId:'invalid'}))
  await assert.rejects(cancel(f,{confirmed:false}))
  await cancel(f)
  await cancel(f)
  await assert.rejects(record(f))
  await assert.rejects(f.send([item('排查导出')]),/撤回/)
  await f.end('好的')
  await f.restart()
  assert.equal((await view(f)).state,'cancelled')
  assert.equal(count(f),1)
  assert.equal(f.calls.length,0)
  f.user('B',order)
  await f.end('好的。')
  assert.equal(current(f,'u:B').explicitRepair,true)
  f.user('C','先别改，等我确认')
  await f.end('已暂停。')
  assert.equal(current(f,'u:B').state,'cancelled')
})

test('registration requires a real committed human turn from the same binding and ignores changed content',async t=>{
  const f=fixture(t)
  const forged={id:'A',source:{kind:'user'},content:[{type:'text',text:problem}]}
  f.dispatch.claim({agent:f.main,message:forged})
  assert.equal(f.room.group.intents.ensure(f.main.session,'u:A'),undefined)
  f.log('user/message',{...forged,source:{kind:'runtime-context'}})
  await assert.rejects(record(f))
  assert.equal(count(f),0)
  f.user('B',problem)
  f.events.at(-1).data.content[0].text=order
  await assert.rejects(record(f))
  assert.equal(count(f),0)
  f.user('C','需要我提供哪个项目？')
  const value=await record(f,{...proposal,kind:'unclear',question:'具体是哪个项目？'})
  assert.equal(value.reason,'具体是哪个项目？')
  assert.equal(f.room.group.intents.current('main','old','u:C',f.events),undefined)
  f.db.sql('INSERT INTO group_marks VALUES(?,?,?,?)','main','u:C',1,JSON.stringify({edited:true,text:'其他内容'}))
  assert.equal(current(f,'u:C'),undefined)
  assert.equal(await view(f,'u:C'),undefined)
  await assert.rejects(record(f))
})

test('explicit order uses verified evidence, with AI details excluded from the worker prompt and receipts',async t=>{
  const f=fixture(t)
  f.user('A',problem)
  f.room.group.followups.observe(f.main.session,f.events.at(-1).data)
  assert.equal(current(f).origin,'rule')
  const result=await record(f,{...proposal,next:['改写一个不相关的模块']})
  assert.equal(result.origin,'leader')
  assert.equal(result.explicitRepair,true)
  assert.equal(count(f),1)
  assert.equal(f.calls.length,0)
  const [r]=await f.send([item('核对分页条件')])
  await f.pending(1)
  assert.match(f.calls[0].prompt,/只读排查/)
  assert.doesNotMatch(f.calls[0].prompt,/不相关的模块/)
  await f.end('已派发排查')
  assert.equal((await view(f)).state,'pending')
  await f.deliver(r,'验收1：通过 | 每页 100 条，导出在第一页就结束，共 138 条。')
  assert.equal(parse(f.notices.at(-1)).repair.eligible,true)
  assert.ok(f.guard('group_intent'))
  await assert.rejects(record(f))
  const [job]=(await accept(f,r)).receipts
  await f.pending(2)
  assert.equal(current(f).state,'started')
  assert.doesNotMatch(f.calls[1].prompt,/不相关的模块/)
  await f.end('已交付排查，开始修复。')
  await f.deliver(job,'验收1：通过 | 补齐分页循环\n验收2：通过 | 核对了 138 条数据一致。')
  await accept(f,job)
  await f.end('已完成修复和验证')
  assert.equal((await view(f)).state,'done')
})

test('a colloquial follow-up stays with its investigation across a separate review and respects changed dispatch policy',async t=>{
  for(const mode of ['direct','focus','confirm','cancel']){
    const f=fixture(t)
    f.user('A','排查订单导出缺失')
    const [r]=await f.send([item('核对导出')])
    await f.pending(1)
    await f.end('排查中')
    f.user('B',extra)
    await f.end('收到')
    assert.equal(current(f,'u:B').anchor,'u:A')
    assert.equal(current(f,'u:B').state,'pending')
    const {workflow}=f.room.group
    if(mode==='focus'){
      const act=(op,p)=>workflow.act({...who(f),op,confirmed:true,...p})
      const draft=await act('draft',{goal:'核查发票',tasks:[{id:'invoice',task:'核查发票',member:f.b}]})
      await act('confirm',{...draft,stepwise:true})
      await f.pending(2)
    }
    if(mode==='confirm'){
      const snap=f.db.snapshot(f.team),{bindingId}=who(f)
      workflow.setPolicy('main',bindingId,snap,{...workflow.policy('main',bindingId,snap),mode})
    }
    if(mode==='cancel')await cancel(f,{source:'u:B'})
    await f.deliver(r,'导出 100 条即终止，遗漏了第 101 条。')
    const eligible=mode==='direct'||mode==='focus'
    assert.equal(!!parse(f.notices.at(-1)).repair?.eligible,eligible)
    assert.equal((await accept(f,r)).receipts.length,eligible?1:0)
  }
})
