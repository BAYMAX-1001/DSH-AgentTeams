import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {reportProgress} from '../plugin/group-progress.js'

const choose=(r,action,reason)=>({run:r.run,action,reason})
const decide=(f,...decisions)=>f.call('group_review',{decisions})
const done=(f,jobs)=>Promise.all(jobs.map(j=>f.deliver(j,'已核验')))
async function supplement(f){
  f.user('note','排查时重点检查数据库')
  f.room.group.followups.observe(f.main.session,f.events.at(-1).data)
  await f.end('已登记')
}

test('same request detects redundant assignments and competing writers atomically, not independent reads',async t=>{
  const f=fixture(t)
  f.user('root','修订分页，另请复核')
  await assert.rejects(f.send([item('修改 ./src/orders.js'),item('编辑 `src/orders.js`','乙'),
    {...item('调整排序'),writeScopes:['../bad']}]),/上级目录/)
  await assert.rejects(f.send([item('核验分页'),item('核验分页。')]),/相同分工/)
  assert.equal(f.db.get('SELECT count(*) n FROM group_dispatches').n,0)
  const batch=[item('修改 src/orders.js'),item('核验分页'),item('核验分页','乙')]
  const jobs=await f.send(batch,'one')
  await f.pending(3)
  assert.deepEqual(await f.send(batch,'one'),jobs)
  const [queued]=await f.send([item('更新 src\\orders.js','乙')])
  assert.equal(f.room.group.control.summary('main',queued.run).code,'writer_wait')
  await assert.rejects(f.send([item('核验分页。')]),/相同分工/)
  await f.end('已派')
  await done(f,jobs)
  await f.pending(4)
  await f.deliver(queued,'已更新')
})

test('separate paths and read-only analysis run together, the same member queues the next write',async t=>{
  const f=fixture(t)
  f.user('a','分别核对')
  const jobs=await f.send([item('更新 a/index.ts'),item('更新 b/index.ts','乙'),item('只读核实，不要修改 a/index.ts','乙')])
  await f.pending(3)
  await f.end('已派')
  f.user('b','另一独立问题')
  const second=await f.send([item('修改 a/index.ts','乙')])
  assert.equal(second[0].waitingForMember,true)
  assert.equal(f.calls.length,3)
  await done(f,jobs.slice(1))
  await f.pending(4)
  await f.end('已派')
  await done(f,[jobs[0],...second])
})

test('disagreeing checks and missing evidence identify exact runs and narrow only the requested revision',async t=>{
  const f=fixture(t)
  f.user('a','独立核对金额与订单')
  const [a,b]=await f.send([{...item('核验'),acceptance:['金额一致','订单齐全']},
    {...item('复核','乙'),acceptance:['字段齐全','金额一致','订单齐全']}])
  await f.pending(2)
  await f.end('已派')
  reportProgress(f.db,b.run,'p',{text:'核对完成两项',blocker:'缺历史账单'})
  await f.deliver(a,'验收1：通过 | 两边均为3元\n验收2：通过 | 两条订单')
  await f.deliver(b,'验收1：通过 | 核对三列\n验收2：未通过 | 金额实际为2元')
  const {coordination}=parse(f.notices.at(-1))
  assert.deepEqual(coordination.conflicts,[{passed:[{run:a.run,check:1}],failed:[{run:b.run,check:2}]}])
  assert.deepEqual(coordination.issues,[{run:b.run,failed:[2],missing:[3],lastBlocker:'缺历史账单'}])
  const decisions=[choose(a,'accept','已核对原金额并保留报告'),choose(b,'rework','复核差额，补齐遗漏证据')]
  const next=await decide(f,...decisions)
  assert.equal(next.receipts.length,1)
  assert.deepEqual(await decide(f,...decisions),next)
  await f.pending(3)
  assert.equal(f.calls[2].member.name,'乙')
  assert.match(f.calls[2].prompt,/只修正未通过的第 2 项。补齐第 3 项证据/)
  assert.doesNotMatch(f.calls[2].prompt,/缺历史账单/)
  await f.end('已退回')
  await f.deliver(next.receipts[0],'验收1：通过 | 核对三列\n验收2：通过 | 已确认3元\n验收3：通过 | 核实两笔订单')
  const final=parse(f.notices.at(-1))
  assert.equal(final.coordination,undefined)
  assert.equal(final.priorResults[0].run,a.run)
})

test('a cancelled supplement delivery is not misreported as delivered, and withdrawal races never start stale follow-up work',async t=>{
  const f=fixture(t)
  f.user('root','排查订单导出异常')
  const [r]=await f.send([item('核对分页')])
  await f.pending(1)
  await f.end('已派')
  await supplement(f)
  f.db.sql("UPDATE group_notes SET status='cancelled' WHERE run=?",r.run)
  await f.deliver(r,'已核对')
  const record=parse(f.notices.at(-1))
  assert.equal(record.coordination.changes[0].source,'u:note')
  assert.equal(record.coordination.changes[0].deliveredTo,undefined)
  f.room.runtime.catalog=async()=>{
    f.db.sql('INSERT INTO group_marks VALUES(?,?,?,?)','main','u:note',2,JSON.stringify({deleted:true}))
    return f.models
  }
  await assert.rejects(decide(f,choose(r,'rework','核实旧库数据是否完整')),/已更改补充要求/)
  assert.equal(f.db.get('SELECT count(*) n FROM group_leader_reviews').n,0)
  assert.equal(f.calls.length,1)
})

test('supplement routing and blocker visibility come from current evidence, not deleted progress',async t=>{
  const f=fixture(t)
  f.user('root','排查订单导出异常')
  const [r]=await f.send([item('核对分页')])
  await f.pending(1)
  await f.end('已派')
  await supplement(f)
  f.db.sql("UPDATE group_notes SET status='done' WHERE run=?",r.run)
  reportProgress(f.db,r.run,'p',{text:'等待回复',blocker:'不可见的内容'})
  const {id}=f.db.get('SELECT rowid id FROM group_progress WHERE run=?',r.run)
  f.db.sql('INSERT INTO group_marks VALUES(?,?,?,?)','main','p:'+id,2,JSON.stringify({deleted:true}))
  await f.deliver(r,'已核对')
  const record=parse(f.notices.at(-1))
  assert.equal(record.coordination.changes[0].deliveredTo,r.run)
  assert.doesNotMatch(JSON.stringify(record),/不可见的内容/)
})

test('after a human hold or cancellation, a generic relay cannot replace the cancelled continuation',async t=>{
  for(const text of ['暂停后续操作','取消后续操作']){
    const f=fixture(t)
    f.user('root','排查订单导出异常')
    const [r]=await f.send([item('核对分页')])
    await f.pending(1)
    await f.end('已派')
    f.user('stop',text)
    f.room.group.followups.observe(f.main.session,f.events.at(-1).data)
    await f.end('已登记')
    await f.deliver(r,'已核对')
    assert.ok(!parse(f.notices.at(-1)).results[0].actions.includes('relay'))
    await assert.rejects(decide(f,{...choose(r,'relay','继续修复代码'),member:'乙'}),/暂停或取消/)
    assert.equal((await decide(f,choose(r,'accept','仅核对了原排查结果'))).receipts.length,0)
  }
})
