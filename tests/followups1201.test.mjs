import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {controlIntent,followIntent} from '../plugin/group-followups.js'
import {observeTeamInput} from '../plugin/group-input.js'

const fix='定位到问题后直接修复，然后跑一遍测试'
const report='验收1：通过 | 实测只读取了第一页，导出 120 笔中缺失 70 笔。'
const notice=f=>parse(f.notices.at(-1))
const review=(f,r)=>f.call('group_review',{decisions:[{run:r.run,action:'accept',reason:'已比对明细与分页结果'}]})
const where=f=>({session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId})
const act=(f,id,op,anchor)=>f.room.group.followups.act({...where(f),source:'u:'+id,op,anchor,confirmed:true})
const entry=async(f,id)=>(await f.room.sessionInfo('main')).group.find(m=>m.key==='u:'+id)
const pin=async(f,id,text)=>'【追加 #'+(await entry(f,id)).issueCode+'】 '+text
async function start(f,id='A',text='排查订单导出缺失'){
  const n=f.calls.length
  f.user(id,text)
  const [r]=await f.send([item('只读核对分页'+id,id==='A'?'甲':'乙')])
  await f.pending(n+1)
  await f.end('已派排查')
  return r
}
async function add(f,id,text){
  f.user(id,text)
  const m=f.events.at(-1).data
  observeTeamInput(f.room.group,f.main.session,m)
  await f.end('已收到')
  return m
}

const stops=[
  '先别改，等我确认','先不要修改，等我说开始再动手','先别改，等我确认。先发一下原因','把结果先给我看',
  '先把结果给我看看','先把“订单导出”的原因发我，先别改','先不要动手，等我看过再修','现在只查原因，代码先不要动',
  '先不要改，查到原因给我说一下','先缓一缓，等我看完再说','我没点头之前别碰代码','先不要修改，等我说“开始”再动手',
  '先别改，等我确认。比如先发一下原因','把结果先给我看看再说','先给我看下再说','这次不用你改，我自己改',
  '先把定位结果同步给我，我来决定改不改','等我说可以了再动手','先停一下自动修复','你先列个方案，我同意了你再去改',
  '订单导出先不要改，等我确认','先别自动修复，给我报告就行','等我说‘开始’再动手','先别修，让我看结果'
]
test('120.1 a restriction targets work, never the word 结果, 动手 or 代码',()=>{
  for(const text of stops){
    const rule=controlIntent(text)
    assert.ok(['hold','cancel'].includes(rule?.kind),text)
    assert.equal(rule.stopTopic,text.includes('订单导出')?'订单导出':undefined,text)
    assert.equal(rule.repairOnly,true,text)
  }
  assert.equal(controlIntent('暂停整个计划，先不要做下一步').planOnly,true)
  assert.equal(controlIntent('别再做了').halt,true)
  assert.equal(controlIntent('订单导出继续修复').stopTopic,'订单导出')
  assert.equal(controlIntent('暂停后续操作').continuation,true)
  assert.equal(controlIntent('把订单导出的结果先给我看').stopTopic,'订单导出')
  assert.equal(controlIntent('> 请继续修复\n\n先别改，等我确认').kind,'hold')
})
test('120.1 pasted logs, examples, reported speech and status questions do not change permissions',()=>{
  for(const text of ['排查取消订单失败','分析一下‘先暂停’这句话','这一步为什么没有执行？','这一步之前暂停了吗',
    '我只是问问，先不改，能不能增加地区列','我就问问，不用改，可以支持退款吗？','你说‘先别修’，现在进度呢',
    '示例：先别改，等我确认','日志：先暂停，先不要做下一步\n解释一下','[INFO] 暂停整个计划','用户说：先暂停',
    '> 暂停后续修复\n这是为什么？','\x60\x60\x60text\n先别修，等我确认\n\x60\x60\x60\n解释一下',
    '不要暂停修复','已经暂停了，什么时候可以继续？','请问能不能暂停？','文件内容：继续修复','“继续修复”',
    '转述：'+fix,'日志：'+fix,'继续修复吗？','如果我说继续修复，就能开始吗？','是否已暂停','新问题：先别修',
    '把上一轮结果发我','材料发我看下','看起来如何','还有什么问题，什么时候完成？','订单导出继续修复发票','继续核对发票']){
    assert.equal(controlIntent(text),undefined,text)
    assert.ok(!['repair','resume','hold','cancel'].includes(followIntent(text)?.kind),text)
  }
})

test('120.1 live restrictions block late repairs but allow the original evidence and repeatable review',async t=>{
  for(const text of stops){
    const f=fixture(t),r=await start(f)
    await add(f,'fix',fix)
    const stop=await add(f,'stop',text)
    observeTeamInput(f.room.group,f.main.session,stop)
    const state=await f.room.sessionInfo('main')
    assert.ok(state.workNotices.some(x=>x.source==='u:stop'&&x.anchor==='u:A'&&!x.failed),text)
    assert.equal(f.db.get("SELECT count(*) n FROM group_directive_events WHERE source='u:stop'").n,1,text)
    await f.deliver(r,report)
    assert.equal(notice(f).held,true,text)
    assert.equal(notice(f).repair,undefined,text)
    assert.deepEqual(notice(f).results[0].actions,['accept','ask'],text)
    const result=await review(f,r)
    assert.deepEqual(result.receipts,[],text)
    assert.deepEqual(await review(f,r),result,text)
    assert.equal(f.calls.length,1,text)
  }
})

test('120.1 continue uses a fresh source, retaining the original publication ban through another pause',async t=>{
  const f=fixture(t),r=await start(f)
  await add(f,'fix',fix+'，不要发布')
  await add(f,'gate','先别修，先说原因')
  const old=await add(f,'yes','继续修复')
  assert.equal((await entry(f,'yes')).followup.noPublish,true)
  await add(f,'again','等我说“开始”再动手')
  f.dispatch.claim({agent:f.main,message:old})
  observeTeamInput(f.room.group,f.main.session,old)
  assert.equal((await entry(f,'yes')).followup.state,'held')
  await add(f,'not-yet','继续')
  assert.equal((await entry(f,'yes')).followup.state,'held')
  await add(f,'go','继续修复')
  await f.deliver(r,report)
  assert.equal(notice(f).repair.source,'u:go')
  assert.equal(notice(f).repair.noPublish,true)
  assert.equal(notice(f).held,undefined)
  const result=await review(f,r)
  assert.deepEqual(await review(f,r),result)
  await f.pending(2)
  const spec=f.room.group.review.spec(result.receipts[0].run)
  assert.equal(spec.userRepair,'u:go')
  assert.equal(spec.noPublish,true)
})

test('120.1 cancel needs a new explicit grant and a pending read-only check cannot replace it',async t=>{
  for(const replace of [false,true]){
    const f=fixture(t),r=await start(f)
    await add(f,'fix',fix)
    await add(f,'withdraw','撤销自动修复')
    await add(f,'go','继续')
    await assert.rejects(act(f,'fix','restore'))
    if(replace)await add(f,'renew',await pin(f,'A',fix))
    else await add(f,'read',await pin(f,'A','再帮我看看历史订单有没有同样的问题'))
    await f.deliver(r,report)
    assert.equal(notice(f).repair?.source,replace?'u:renew':undefined)
    assert.equal(notice(f).held,replace?undefined:true)
    assert.equal((await review(f,r)).receipts.length,replace?1:0)
  }
})

test('120.1 two held repairs require a choice; a later stop makes that choice stale only for its own target',async t=>{
  const f=fixture(t),a=await start(f)
  await add(f,'fix',fix)
  await add(f,'pause','先别改')
  const b=await start(f,'B','排查发票导出缺失')
  await add(f,'other',await pin(f,'B',fix))
  await add(f,'wait','发票导出先别改')
  await add(f,'go','继续')
  assert.deepEqual(new Set((await entry(f,'go')).followup.choices),new Set(['u:A','u:B']))
  await add(f,'stop','先把“订单导出”的原因发我，先别改')
  await assert.rejects(act(f,'go','select','u:A'))
  await act(f,'go','select','u:B')
  await f.deliver(a,report)
  assert.equal(notice(f).held,true)
  assert.deepEqual((await review(f,a)).receipts,[])
  await f.end('已核对订单')
  await f.deliver(b,report)
  assert.equal(notice(f).repair.source,'u:go')
  assert.equal((await review(f,b)).receipts[0].anchor,'u:B')
})

test('120.1 a broken control write produces a visible failure, without a false hold or duplicate event',async t=>{
  const f=fixture(t)
  await start(f)
  await add(f,'fix',fix)
  f.db.db.exec("CREATE TRIGGER fail_hold BEFORE INSERT ON group_addenda WHEN NEW.kind='hold' BEGIN SELECT RAISE(ABORT,'failed');END")
  await add(f,'hold','先别改')
  const data=await f.room.sessionInfo('main')
  assert.ok(data.workNotices.some(n=>n.source==='u:hold'&&n.failed&&/操作未生效/.test(n.message)))
  assert.equal((await entry(f,'fix')).followup.state,'pending')
  assert.equal(f.db.get("SELECT count(*) n FROM group_directive_events WHERE source='u:hold'").n,0)
  f.db.db.exec('DROP TRIGGER fail_hold')
  await add(f,'retry','先别改')
  assert.equal((await entry(f,'fix')).followup.state,'held')
})

test('120.1 only committed current user events may impose an unclaimed restriction; replay cannot release it',async t=>{
  const f=fixture(t),r=await start(f)
  await add(f,'fix',fix)
  const say=(id,text,kind='user')=>{
    const m={id,role:'user',source:{kind},content:[{type:'text',text}]}
    f.log('user/message',m)
    observeTeamInput(f.room.group,f.main.session,m)
  }
  f.log('turn/start')
  say('bot','先别修复','runtime-context')
  assert.equal((await entry(f,'fix')).followup.state,'pending')
  say('gate','等我说“开始”再动手')
  assert.equal((await entry(f,'fix')).followup.state,'held')
  await f.end('收到')
  await add(f,'mixed','订单导出继续修复发票')
  await f.deliver(r,'现在开始。'+report)
  assert.equal(notice(f).held,true)
  assert.deepEqual((await review(f,r)).receipts,[])
  assert.equal(f.calls.length,1)
})

test('120.1 unrelated status, quotes and diagnostic terminology leave a live grant unchanged',async t=>{
  const f=fixture(t),r=await start(f)
  await add(f,'fix',fix)
  await add(f,'log','日志：暂停后续操作。请解释一下')
  await add(f,'term','排查取消订单失败')
  await add(f,'ask','这一步之前暂停了吗？')
  await f.deliver(r,report)
  assert.equal(notice(f).repair.source,'u:fix')
  assert.equal(notice(f).held,undefined)
  assert.equal((await review(f,r)).receipts.length,1)
  await f.pending(2)
})
