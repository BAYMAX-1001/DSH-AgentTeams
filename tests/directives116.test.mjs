import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {followIntent} from '../plugin/group-followups.js'
import {cycleIntent} from '../plugin/leader-cycle.js'

const fix='定位到问题后直接修复，然后跑一遍测试'
const order='排查订单导出缺失'
const limited=fix+'，不要发布'
const report='验收1：通过 | 实测只读取了第一页，导出 120 笔中缺失 70 笔。'
const where=f=>({session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId})
const act=(f,id,op,anchor)=>f.room.group.followups.act({...where(f),source:'u:'+id,op,anchor,confirmed:true})
const view=async(f,id)=>(await f.room.sessionInfo('main')).group.find(m=>m.key==='u:'+id)
const pin=async(f,id,text)=>'【追加 #'+(await view(f,id)).issueCode+'】 '+text
const notice=f=>parse(f.notices.at(-1))
const review=(f,r,action='accept')=>f.call('group_review',{decisions:[{run:r.run,action,reason:'已核对分页与漏导数。'}]})
async function begin(f,id='A',text=order){
  const n=f.calls.length
  f.user(id,text)
  const [r]=await f.send([item('只读核对分页'+id,id==='A'?'甲':'乙')])
  await f.pending(n+1)
  await f.end('已派排查')
  return r
}
async function add(f,id,text){
  f.user(id,text)
  f.room.group.followups.observe(f.main.session,f.events.at(-1).data)
  await f.end('已登记')
}
const count=f=>f.db.get("SELECT count(*) n FROM team_session_runs WHERE request LIKE '[\"user-repair\",%'").n

test('116 only explicit, local repair and verification survive an exact publication prohibition',()=>{
  for(const text of [limited,'查明后直接修复，不要发布','只修不发布','只修复并验证，禁止发布']){
    assert.equal(followIntent(text)?.kind,'repair',text)
    assert.equal(followIntent(text)?.noPublish,true)
  }
  assert.equal(cycleIntent(order+'，'+limited)?.noPublish,true)
  for(const text of ['“'+limited+'”','举例：'+limited,limited+'吗？',limited+'，等我确认',fix+'，不要发布并上传',
    fix+'，部署测试环境，不要发布','不要发布','新问题：'+limited,'可不可以只修不发布','只修不发布？'])
    assert.notEqual(followIntent(text)?.kind,'repair',text)
  for(const text of ['先别动','待我确认','先发方案给我看','你只需要告诉我原因','查完后给我看一下','先别改任何代码','我还没确认，先别动手','别修改了，先确认']){
    assert.equal(followIntent(text)?.kind,'hold',text)
    assert.equal(followIntent(text).stopTopic,undefined,text)
  }
  assert.equal(followIntent('取消订单导出的自动修复')?.stopTopic,'订单导出')
  for(const text of ['新问题：先别改','另一个问题，等我确认','示例：先别改','“先给我看”','为什么暂停修复？',
    '排查取消订单失败','先确认用户列表','只读核查发票数量'])
    assert.ok(!['hold','cancel'].includes(followIntent(text)?.kind),text)
})

test('115.1 newer confirmation, pause and cancellation suppress repair on the original receipt and repeated review',async t=>{
  for(const stop of ['查完后先发我看，别直接改','你先只告诉我原因，等我确认再动手','先给我看一下方案，确认之后再修',
    '先别改，等我确认','先给我看','不用修了，只要原因','撤销自动修复','暂停后续操作']){
    const f=fixture(t),r=await begin(f)
    await add(f,'fix',fix)
    await add(f,'stop',stop)
    await add(f,'status','这个问题进展如何？')
    const original=await view(f,'A'),prior=await view(f,'fix'),latest=await view(f,'stop')
    assert.equal(original.directive.source,'u:stop',stop)
    assert.equal(prior.followup.supersededBy,'u:stop',stop)
    assert.ok(['held','cancelled'].includes(prior.followup.state),stop)
    assert.equal(latest.followup.effective,original.directive.label,stop)
    await assert.rejects(act(f,'fix','restore'))
    await f.deliver(r,report)
    assert.equal(notice(f).held,true,stop)
    assert.equal(notice(f).repair,undefined,stop)
    assert.ok(!notice(f).followups.some(i=>i.source==='u:fix'))
    const one=await review(f,r)
    assert.deepEqual(one.receipts,[])
    assert.deepEqual(await review(f,r),one)
    assert.equal(count(f),0)
  }
})

test('115.1 durable stop beats a late receipt after restart, even if its display text is withdrawn',async t=>{
  const f=fixture(t),job=await begin(f)
  await add(f,'fix',fix)
  f.user('stop','先给我看结果，等我确认')
  f.room.group.followups.observe(f.main.session,f.events.at(-1).data)
  await f.deliver(job,report)
  await f.end('已暂停',undefined,{announce:false})
  f.db.sql('INSERT INTO group_marks VALUES(?,?,?,?)','main','u:stop',1,JSON.stringify({deleted:true}))
  await f.restart()
  assert.equal(notice(f).repair,undefined)
  await assert.rejects(act(f,'fix','restore'))
  assert.deepEqual((await review(f,job)).receipts,[])
  assert.equal(count(f),0)
  const log=f.db.all('SELECT source,state FROM group_directive_events WHERE anchor=? ORDER BY revision','u:A')
  assert.deepEqual(log.map(i=>[i.source,i.state]),[['u:fix','pending'],['u:stop','pending'],['u:fix','held']])
})

test('115.1 a new stop during catalogue lookup supersedes the claimed receipt before reservation',async t=>{
  const f=fixture(t),r=await begin(f)
  await add(f,'fix',fix)
  await f.deliver(r,report)
  assert.equal(notice(f).repair.eligible,true)
  const catalog=Promise.withResolvers()
  f.room.runtime.catalog=()=>catalog.promise
  const pending=review(f,r)
  f.user('stop','先只告诉我原因，等我确认再改')
  f.room.group.followups.observe(f.main.session,f.events.at(-1).data)
  catalog.resolve(f.models)
  await assert.rejects(pending)
  await f.end('已暂停')
  assert.equal(notice(f).held,true)
  assert.deepEqual((await review(f,r)).receipts,[])
  assert.equal(count(f),0)
})

test('115.1 after reservation, stop or receipt cancellation prevents admission to the member driver',async t=>{
  for(const op of ['text','button','mode']){
    const f=fixture(t),r=await begin(f)
    await add(f,'fix',fix)
    await f.deliver(r,report)
    const ready=Promise.withResolvers(),release=Promise.withResolvers(),original=f.room.runtime.request
    f.room.runtime.request=async(...args)=>{ready.resolve();await release.promise;return original(...args)}
    const [job]=(await review(f,r)).receipts
    await ready.promise
    await f.end('修复排队')
    try{
      assert.equal((await view(f,'fix')).followup.awaitingStart,true)
      if(op==='text')await add(f,'stop','查完后先发我看，别直接改')
      if(op==='button')await act(f,'fix','cancel')
      if(op==='mode')f.ctx.get=()=>({current:()=>'changed'})
    }finally{release.resolve()}
    await f.wait(job)
    assert.equal(f.calls.length,1,op)
    assert.equal(f.db.get('SELECT 1 FROM group_deliveries WHERE run=?',job.run),undefined,op)
    await assert.rejects(act(f,'fix','restore'))
  }
})

test('116 named and pinned restrictions stay on one issue while an independent repair can proceed',async t=>{
  for(const mode of ['named','pin','choose']){
    const f=fixture(t),a=await begin(f)
    await add(f,'fix',fix)
    const b=await begin(f,'B','排查发票导出缺失')
    await add(f,'other',await pin(f,'B',fix))
    await add(f,'stop',mode==='named'?'订单导出先别改，等我确认':mode==='pin'?await pin(f,'A','先给我看方案'):'先别动手，等我确认')
    if(mode==='choose'){
      assert.equal((await view(f,'stop')).followup.state,'choose')
      assert.equal((await view(f,'other')).followup.state,'held')
      await act(f,'stop','select','u:A')
    }
    assert.equal((await view(f,'stop')).followup.anchor,'u:A')
    assert.equal((await view(f,'other')).followup.state,'pending')
    await f.deliver(a,report)
    assert.deepEqual((await review(f,a)).receipts,[])
    await f.end('等待确认')
    await f.deliver(b,report)
    assert.equal(notice(f).repair.source,'u:other')
    assert.equal((await review(f,b)).receipts[0].anchor,'u:B')
    assert.equal(count(f),1)
  }
})

test('116 stale selection and stale controls cannot revive an earlier order through another issue',async t=>{
  const f=fixture(t),a=await begin(f)
  await begin(f,'B','排查发票导出缺失')
  await add(f,'ambiguous',fix)
  await add(f,'stop',await pin(f,'A','先给我看方案再修'))
  assert.deepEqual((await view(f,'ambiguous')).followup.choices,['u:B'])
  await assert.rejects(act(f,'ambiguous','select','u:A'))
  await assert.rejects(act(f,'stop','cancel'))
  await f.deliver(a,report)
  assert.deepEqual((await review(f,a)).receipts,[])
  assert.equal(count(f),0)
})

test('116 a repair hold leaves an independent non-repair branch alone, including a second message in the same turn',async t=>{
  const f=fixture(t),a=await begin(f)
  await add(f,'fix',fix)
  const b=await begin(f,'B','核对发票数量')
  f.user('hold','先别改任何文件，等我确认')
  f.user('status','现在做到哪了？')
  await f.end('确认前不修改')
  assert.equal((await view(f,'hold')).followup.anchor,'u:A')
  await f.deliver(b,'发票 100 份')
  assert.equal(notice(f).held,undefined)
  assert.ok(notice(f).results[0].actions.includes('relay'))
  await review(f,b)
  await f.end('发票已核对')
  await f.deliver(a,report)
  assert.equal(notice(f).held,true)
  assert.deepEqual((await review(f,a)).receipts,[])
})

test('116 a superseding explicit grant for a staged diagnosis is the only current repair',async t=>{
  const f=fixture(t),a=await begin(f,'A',order+'，'+fix)
  await add(f,'pause','先给我看，别改')
  await add(f,'replacement',limited)
  await assert.rejects(act(f,'A','restore'))
  await f.deliver(a,report)
  assert.equal(notice(f).repair.source,'u:replacement')
  assert.equal((await review(f,a)).receipts.length,1)
  await f.pending(2)
  assert.equal(f.room.group.review.spec(f.calls[1].task.run).userRepair,'u:replacement')
})

test('116 publication prohibition retains self-test, scope and a local-only grant',async t=>{
  for(const mode of ['same','later','root']){
    const f=fixture(t),a=await begin(f,'A',mode==='root'?order+'，'+limited:order)
    if(mode!=='root')await add(f,'fix',mode==='same'?limited:fix)
    if(mode==='later')await add(f,'ban','不要发布')
    const root=await view(f,'A')
    assert.match(root.directive.label,/修复.*验证.*禁止发布/u)
    const added=await view(f,mode==='root'?'A':mode==='later'?'ban':'fix')
    assert.ok(added.intent.prohibitions.includes('禁止发布'))
    await f.deliver(a,report)
    assert.equal(notice(f).repair.noPublish,true)
    const [job]=(await review(f,a)).receipts
    await f.pending(2)
    const spec=f.room.group.review.spec(job.run)
    assert.equal(spec.cycle,'repair')
    assert.equal(spec.noPublish,true)
    assert.match(f.calls[1].prompt,/禁止发布/u)
    assert.match(f.calls[1].prompt,/验证/u)
    assert.equal(count(f),1)
  }
})

test('116 latest order requires its own source, and unrelated named restrictions cannot steal the current investigation',async t=>{
  const f=fixture(t),a=await begin(f)
  await add(f,'first',fix)
  await add(f,'pause','先给我看一下方案，确认之后再修')
  await add(f,'later',limited)
  await add(f,'else','发票导出先别改，等我确认')
  await assert.rejects(act(f,'first','restore'))
  assert.equal((await view(f,'else')).followup,undefined)
  await f.deliver(a,report)
  assert.equal(notice(f).repair.source,'u:later')
  assert.equal(notice(f).held,undefined)
  assert.deepEqual(notice(f).followups.map(i=>i.source),['u:later'])
  assert.equal((await review(f,a)).receipts.length,1)
  await f.pending(2)
})

test('116 receipt distinguishes a superseded order from the current confirmation gate',()=>{
  const source=readFileSync(new URL('../frontend/chat/followups.js',import.meta.url),'utf8')
  const h=(tag,props,...children)=>children.flat().filter(Boolean).join('|')
  const card=new Function('h','useState','span','btn','roundExcerpt37','statusName',source+'\nreturn Followup62')(
    h,a=>[a,()=>{}],(style,text)=>text,label=>label,s=>s,()=> '待接单')
  const index={rounds:new Map([['u:A',{prompt:{text:order},projects:[]}]]),runs:new Map()}
  const render=followup=>card({sid:'main',index,item:{followup:{anchor:'u:A',...followup}},data:{}})
  assert.match(render({kind:'repair',state:'held',supersededBy:'u:stop'}),/被后续要求替代.*查看生效要求/u)
  assert.match(render({kind:'hold',state:'pending',confirmation:true,effective:'先汇报，等你确认后再改'}),/已暂停修改.*当前要求.*等你确认/u)
})
