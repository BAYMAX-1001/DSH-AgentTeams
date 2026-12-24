import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {followIntent} from '../plugin/group-followups.js'

const order='你查到对应问题之后，直接启动修复工作流去修复'
const query='顺便告诉我，历史订单也受影响吗？'
const report='分页只读第一页，120 笔只导出了 50 笔。'
async function begin(f,id='A'){
  f.user(id,'排查订单导出异常'+id)
  const [r]=await f.send([item('核对分页'+id)])
  await f.pending(f.calls.length||1)
  await f.end('已委派')
  return r
}
async function add(f,id,text){
  f.user(id,text)
  const input=f.events.at(-1).data
  f.room.group.followups.observe(f.main.session,input)
  await f.end('已登记')
}
const accept=(f,r,action='accept')=>f.call('group_review',{decisions:[{run:r.run,action,reason:'已验证只读了第一页，导致漏导。'}]})
function act(f,id,args){
  return f.room.group.followups.act({session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,
    source:'u:'+id,confirmed:true,...args})
}
test('verified user follow-up starts one repair on the same issue, even after an unrelated request',async t=>{
  const f=fixture(t),r=await begin(f)
  await add(f,'extra',order+'。'+query)
  await add(f,'other','发票模板放在哪里？')
  await f.deliver(r,report)
  const notice=parse(f.notices[0])
  assert.equal(notice.anchor,'u:A')
  assert.equal(notice.followups[0].question,true)
  assert.equal(notice.repair.eligible,true)
  assert.equal((await f.call('group_history',{source:'u:extra'})).text,order+'。'+query)
  assert.doesNotMatch(JSON.stringify(notice),/发票模板/)
  const next=await accept(f,r)
  assert.equal(next.receipts.length,1)
  assert.deepEqual(await accept(f,r),next)
  const [job]=next.receipts
  assert.equal(job.anchor,'u:A')
  await f.pending(2)
  assert.equal(f.calls[1].member.id,f.a)
  assert.match(f.calls[1].prompt,/分页只读第一页/)
  assert.match(f.calls[1].prompt,/回归验证/)
  await f.end('查明原因，已进入修复')
  await f.deliver(job,'验收1：通过 | 已修复分页\n验收2：通过 | 导出120笔')
  assert.equal(f.notices.length,2)
  assert.equal(parse(f.notices[1]).repair,undefined)
  await f.end('已修复并验证')
  await f.restart()
  assert.equal(f.calls.length,2)
  assert.equal(f.room.group.followups.rows('main',f.room.workspace.route('main').bindingId)[0].nextRun,job.run)
})
test('multiple investigations require selection, same member cannot steal a follow-up',async t=>{
  const f=fixture(t),a=await begin(f),b=await begin(f,'B')
  await add(f,'extra',query)
  await act(f,'extra',{op:'select',anchor:'u:A'})
  await assert.rejects(act(f,'extra',{op:'select',anchor:'u:B'}))
  await f.deliver(b,'另一个问题')
  assert.equal(parse(f.notices[0]).followups,undefined)
  await f.end('先返回 B')
  await f.deliver(a,report)
  assert.equal(parse(f.notices[1]).followups[0].text,query)
  await f.end('只回答 A')
})
test('a human cancel, hold, withdrawal or ask prevents a new repair',async t=>{
  for(const op of ['cancel','hold','withdraw','ask','ui']){
    const f=fixture(t),r=await begin(f)
    await add(f,'extra',order)
    if(op==='cancel'||op==='hold')await add(f,'stop',op==='cancel'?'取消刚才的修复要求':'先别修复，等我确认')
    if(op==='withdraw')f.db.sql('INSERT INTO group_marks VALUES(?,?,?,?)','main','u:extra',2,JSON.stringify({deleted:true}))
    if(op==='ui')await act(f,'extra',{op:'cancel'})
    await f.deliver(r,report)
    const res=await accept(f,r,op==='ask'?'ask':'accept')
    assert.equal(res.receipts.length,0,op)
    assert.equal(f.calls.length,1)
    await f.end('未启动')
  }
})
test('ordinary text, quoted requests, negation and tool output never authorize work',async t=>{
  for(const text of ['发票模板在哪','如果查完后直接修复，可以吗？','查完后直接修复吗？','示例：查完后直接修复','查完后直接修复并部署','查完后直接修复。先别修复','查完后直接修复。发布到生产','不要自动修复'])
    assert.notEqual(followIntent(text)?.kind,'repair',text)
  const f=fixture(t),r=await begin(f)
  f.log('user/message',{source:{kind:'runtime-context'},id:'noise',content:[{type:'text',text:order}]})
  await add(f,'new','另外帮我看一下发票')
  await f.deliver(r,order)
  assert.equal(parse(f.notices[0]).followups,undefined)
  assert.equal((await accept(f,r)).receipts.length,0)
  await f.end('无修复')
})
test('a live investigation gets one targeted supplemental note',async t=>{
  const f=fixture(t),r=await begin(f)
  await add(f,'note','排查时重点检查数据库')
  assert.equal(f.db.get('SELECT count(*) n FROM group_notes WHERE run=?',r.run).n,1)
})
test('a text-only review receives one reminder, retains both native replies and cannot run forever',async t=>{
  const f=fixture(t),r=await begin(f)
  await add(f,'extra',order)
  await f.deliver(r,report)
  await f.end('已收到，等待复核')
  assert.match(parse(f.notices[1]).reviewRequired,/尚未启动/)
  await f.end('没有给出验收决定')
  await f.dispatch.recover()
  assert.equal(f.notices.length,2)
  assert.equal(f.calls.length,1)
  const replies=(await f.room.group.feed('main')).filter(m=>m.replyTo==='u:A')
  assert.deepEqual(replies.map(m=>m.text),['已收到，等待复核','没有给出验收决定'])
})
test('confirmed follow-up survives restart while waiting for a receipt and honors subsequent revocation',async t=>{
  const f=fixture(t),r=await begin(f)
  f.user('extra',order)
  await f.deliver(r,report)
  await f.end('已登记',undefined,{announce:false})
  f.room.group.followups.flush(f.main.session)
  await f.restart()
  assert.equal(parse(f.notices[0]).repair.source,'u:extra')
  await act(f,'extra',{op:'cancel'})
  assert.equal((await accept(f,r)).receipts.length,0)
  await f.end('已撤销')
  assert.equal(f.notices.length,1)
})
test('explicit topic pins survive concurrent jobs and cross-topic drift does not grant repairs',async t=>{
  const f=fixture(t),a=await begin(f),b=await begin(f,'B')
  const data={sessionId:'main',bindingId:f.room.workspace.route('main').bindingId,
    projects:[{anchor:'u:A',dispatchState:'pending'}],group:await f.room.group.feed('main')}
  f.room.group.followups.view(data,f.events)
  const code=data.group.find(m=>m.key==='u:A').issueCode
  await add(f,'extra','【追加 #'+code+'】 '+query)
  await f.deliver(b,report)
  assert.equal(parse(f.notices[0]).followups,undefined)
  await f.end('B 已完成')
  await add(f,'other','还有一个不相关的问题')
  await add(f,'ambiguous',order)
  await f.deliver(a,report)
  assert.deepEqual(parse(f.notices[1]).followups.map(r=>r.source),['u:extra'])
  assert.equal(parse(f.notices[1]).repair,undefined)
  await f.end('A 已完成')
})
