import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {followIntent} from '../plugin/group-followups.js'
import {cycleIntent} from '../plugin/leader-cycle.js'

const fix='定位到问题后直接修复，然后跑一遍测试'
const look='再帮我看看历史订单有没有同样的问题'
const report='已复现只读取第一页，共 120 笔漏掉 70 笔。'
const current=f=>parse(f.notices.at(-1))
async function start(f,id='A',text='排查订单导出缺失原因'){
  f.user(id,text)
  const [job]=await f.send([item(text)])
  await f.pending(id==='A'?1:2)
  await f.end('已委派')
  return job
}
async function add(f,text){
  f.user('B',text)
  f.room.group.followups.observe(f.main.session,f.events.at(-1).data)
  await f.end('已登记')
}
const act=(f,op,anchor)=>f.room.group.followups.act({op,session:'main',team:f.team,source:'u:B',
  bindingId:f.room.workspace.route('main').bindingId,confirmed:true,anchor})
const inspect=async f=>(await f.room.sessionInfo('main')).group.find(m=>m.key==='u:B')
const accept=(f,job)=>f.call('group_review',{decisions:[{run:job.run,action:'accept',reason:'比对分页返回与明细总数，已核实'}]})

test('112 parses bounded repair and read-only checks without widening an unclear question into action',()=>{
  for(const text of [fix,'搞清楚了就修一下，再跑一轮回归测试。','查明原因后修复。再执行一次测试','查清后修好，验证一下']){
    const intent=followIntent(text)
    assert.equal(intent?.kind,'repair',text)
    assert.ok(!intent.regression&&!intent.question)
  }
  assert.equal(cycleIntent('排查订单导出异常，'+fix).kind,'repair')
  assert.equal(followIntent('定位到问题后直接修复，然后让另一位成员跑一遍回归测试').regression,true)
  assert.equal(followIntent(look)?.kind,'investigate')
  assert.equal(followIntent(look+'？')?.kind,'question')
  for(const text of ['假设'+fix,'“'+fix+'”',fix+'？','示例：'+fix,fix+'。等我确认',fix+'并发布',fix+'，部署到线上',
    '查明问题后修复，然后执行脚本','如果确认有问题就一起处理吧','新问题：'+fix,'定位到问题后直接修复，然后让客服跑一次测试',
    '查明后修复，再提交本地代码',look+'并修复','再看看线上数据有没有同样的问题','再看看删除订单有没有同样的问题','新问题：'+look])
    assert.ok(!['repair','investigate'].includes(followIntent(text)?.kind),text)
})

test('112 a self-test stays with the assigned author, on one anchor, without an extra tester',async t=>{
  const f=fixture(t),a=await start(f)
  await add(f,fix)
  const b=await inspect(f)
  assert.equal(b.followup.anchor,'u:A')
  assert.equal(b.followup.state,'pending')
  assert.equal(b.intent.kind,'repair')
  assert.equal(f.calls.length,1)
  await f.deliver(a,report)
  assert.equal(current(f).repair.eligible,true)
  const first=await accept(f,a)
  assert.deepEqual(await accept(f,a),first)
  assert.equal(first.receipts.length,1)
  await f.pending(2)
  assert.equal(f.calls[1].member.id,f.a)
  assert.match(f.calls[1].prompt,/回归验证/)
  assert.equal((await inspect(f)).followup.nextRun,first.receipts[0].run)
  await assert.rejects(act(f,'cancel'))
  await f.end('已启动修复')
  await f.deliver(first.receipts[0],'验收1：通过 | 已补齐分页\n验收2：通过 | 120 笔与明细一致')
  assert.equal(current(f).regression,undefined)
})

test('112 named historical scope is visible before launch, then yields one read-only check',async t=>{
  const f=fixture(t),a=await start(f)
  await add(f,look)
  const b=await inspect(f)
  assert.equal(b.followup.label,'核查历史订单是否存在同类问题')
  assert.equal(b.intent.explicitRepair,false)
  assert.equal(b.intent.anchor,'u:A')
  await f.deliver(a,report)
  assert.equal(current(f).impact.eligible,true)
  assert.equal(current(f).repair,undefined)
  const [job]=(await accept(f,a)).receipts
  await f.pending(2)
  assert.equal(job.anchor,'u:A')
  const spec=f.room.group.review.spec(job.run)
  assert.equal(spec.cycle,'impact')
  assert.equal(spec.similar,true)
  assert.equal(spec.impact,'历史订单')
  assert.match(f.calls[1].prompt,/不得修改代码/)
  assert.equal((await inspect(f)).followup.nextRun,job.run)
  await f.end('已启动追查')
  await f.deliver(job,'验收1：通过 | 上月和本月的历史订单导出与清单逐笔一致，未发现同类问题')
  assert.deepEqual((await accept(f,job)).receipts,[])
  await f.end('历史订单未发现同类问题')
  await f.restart()
  assert.equal((await inspect(f)).intent.state,'done')
})

test('112 cannot guess the target or select a stale candidate after a concurrent delivery',async t=>{
  const f=fixture(t),a=await start(f),c=await start(f,'C','排查发票异常')
  await add(f,fix)
  const pick=(await inspect(f)).followup
  assert.equal(pick.state,'choose')
  assert.deepEqual(new Set(pick.choices),new Set(['u:A','u:C']))
  await f.deliver(c,'发票核查结束')
  assert.equal(current(f).repair,undefined)
  assert.deepEqual((await inspect(f)).followup.choices,['u:A'])
  await assert.rejects(act(f,'select','u:C'))
  await f.end('发票已核查')
  await act(f,'select','u:A')
  assert.equal((await inspect(f)).followup.anchor,'u:A')
  await act(f,'cancel')
  await f.deliver(a,report)
  assert.equal(current(f).repair,undefined)
  assert.deepEqual((await accept(f,a)).receipts,[])
  assert.equal(f.calls.length,2)
})

test('112 cancel only unsent questions and verify that cancelling a read-only check blocks work',async t=>{
  for(const mode of ['cancel','sent','impact']){
    const f=fixture(t),a=await start(f)
    await add(f,mode==='impact'?look:look+'？')
    if(mode!=='sent')await act(f,'cancel')
    await f.deliver(a,report)
    assert.equal(current(f).impact,undefined)
    if(mode==='sent'){
      await assert.rejects(act(f,'cancel'))
      assert.equal(current(f).followups[0].kind,'question')
    }else assert.equal(current(f).followups,undefined)
    assert.deepEqual((await accept(f,a)).receipts,[])
    assert.equal(f.calls.length,1)
  }
})

test('112 chat receipt shows assignment target, wait state, withdrawal and a missed check',()=>{
  const source=readFileSync(new URL('../frontend/chat/followups.js',import.meta.url),'utf8')
  const h=(tag,props,...children)=>children.flat().filter(Boolean).join('|')
  const view=new Function('h','useState','span','btn','roundExcerpt37','statusName',source+'\nreturn Followup62')(
    h,a=>[a,()=>{}],(style,text)=>text,label=>label,s=>s,()=> '执行中')
  const root={prompt:{text:'排查订单'},projects:[{dispatchState:'pending',status:'running'}]}
  const f={kind:'investigate',state:'pending',label:'核查历史订单是否存在同类问题',impact:'历史订单',anchor:'u:A'}
  const index={rounds:new Map([['u:A',root]]),runs:new Map()}
  const render=()=>view({sid:'main',index,item:{followup:f},data:{}})
  assert.match(render(),/已登记.*历史订单.*等待原分工交付.*原问题.*排查订单.*撤销自动追查/)
  root.projects[0].dispatchState='done'
  assert.match(render(),/追查尚未启动/)
  index.runs.set('test',{status:'running',name:'甲'})
  Object.assign(f,{state:'started',nextRun:'test'})
  assert.match(render(),/只读.*历史订单.*执行成员 · 甲.*查看进度/)
  assert.doesNotMatch(render(),/撤销自动追查/)
})
