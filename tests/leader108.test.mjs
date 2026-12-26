import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {checkedPoints,summaryPoints} from '../plugin/summary-check.js'
import {Notice} from '../plugin/store.js'

const choose=(job,action,member)=>({run:job.run,action,reason:'按原始订单清单复核缺失的订单号',member})
const decide=(f,...decisions)=>f.call('group_review',{decisions})
const current=f=>parse(f.notices.at(-1))
const root=async f=>(await f.room.sessionInfo('main')).group.find(m=>m.key==='u:A')
const request='分析两项数据\n1. 订单总数\n2. 导出耗时'
const answer='1. 共 120 笔\n2. 耗时 2 秒'
const assignment={...item('统计订单'),acceptance:['订单号完整']}
const report='验收1：通过 | 实际导出和清单均有 120 个订单号'
async function begin(f,text=request,tasks=[item('核对导出')]){
  f.user('A',text)
  const jobs=await f.send(tasks)
  await f.pending(jobs.length)
  await f.end('已委派')
  return jobs
}
async function add(f,text,id='B'){
  f.user(id,text)
  f.room.group.followups.observe(f.main.session,f.events.at(-1).data)
  // The simulated driver has no pre-step mailbox. Acknowledge the note on
  // the existing branch as the host would before returning its delivery.
  f.db.sql("UPDATE group_notes SET status='done' WHERE status='queued'")
  await f.end('已记录')
}

test('an echoed item, an empty title and mixed fences cannot satisfy numbered coverage',()=>{
  const points=summaryPoints({request:'1. 订单总数；2. 导出耗时',anchor:'u:A',results:[]})
  assert.deepEqual(points.map(p=>p.title),['订单总数','导出耗时'])
  for(const text of ['1. 订单总数\n2. **导出耗时**：','1. 订单总数：待补充\n2. TODO',
    '~~~~\n~~~\n1. 假结果\n2. 假结果\n~~~~','    1. 示例\n    2. 示例'])
    assert.deepEqual(checkedPoints(points,text).map(p=>p.found),[false,false])
  assert.deepEqual(checkedPoints(points,answer).map(p=>p.found),[true,true])
})

test('two lists keep their own source offsets before delivery and after one incomplete correction',async t=>{
  const f=fixture(t),[a]=await begin(f)
  await add(f,'补充要求：\n- 历史订单数量\n- 昨日内存峰值')
  const list=async()=> (await root(f)).leaderTasks.items.filter(i=>i.id.includes(':point:'))
  assert.deepEqual((await list()).map(i=>i.source),['u:A','u:A','u:B','u:B'])
  await f.deliver(a,'120 笔，用时 2 秒。历史订单 100 笔，昨日峰值 5 MB')
  assert.deepEqual(current(f).points.map(p=>p.part),[0,1,0,1])
  await f.end(answer+'\n3. 历史订单数量\n4. 峰值 5 MB')
  assert.deepEqual(current(f).missingPoints,[3])
  assert.match(current(f).leaderTasks.next,/已有交付/)
  await f.end(answer+'\n4. 峰值 5 MB')
  await f.restart()
  assert.equal(f.calls.length,1)
  assert.equal(f.notices.length,2)
  assert.deepEqual((await list()).filter(i=>i.state==='blocked').map(i=>i.title),['3. 历史订单数量'])
  assert.match((await root(f)).leaderTasks.next,/补齐/)
  assert.equal((await root(f)).delivery80,undefined)
})

test('a dormant summary correction stays read-only when its pending inbox is restored',async t=>{
  const f=fixture(t),[a]=await begin(f)
  await f.deliver(a,'共 120 笔，耗时 2 秒')
  const {main}=f,deliver=main.followup
  main.followup=m=>main.inbox.nextTurn.push(m)
  main.inbox.remove=id=>{
    assert.equal(id,main.inbox.nextTurn[0].id)
    f.dispatch.discard({agent:main,message:main.inbox.nextTurn.shift()})
    return true
  }
  await f.end('1. 共 120 笔')
  assert.equal(main.inbox.nextTurn[0].source.summaryOnly,true)
  main.followup=deliver
  await f.restart()
  assert.deepEqual(current(f).missingPoints,[2])
  assert.equal(f.notices.at(-1).source.summaryOnly,true)
  assert.equal(f.state(a).attempts,2)
  assert.deepEqual(current(f).results[0].actions,[])
  assert.ok(f.guard('write'))
  await assert.rejects(decide(f,choose(a,'rework')))
  await f.end(answer)
  await f.restart()
  assert.equal(f.calls.length,1)
  assert.equal(f.notices.length,2)
  assert.equal((await root(f)).leaderTasks.state,'done')
})

test('an explicit repair consumes the grant once and carries its question into the final summary',async t=>{
  const f=fixture(t),[a]=await begin(f,'排查订单导出异常')
  await add(f,'查明原因后直接修复。顺便告诉我，历史订单也受影响吗？')
  await f.deliver(a,'核对了分页结束条件，只导出首页。')
  const [fix]=(await decide(f,choose(a,'accept'))).receipts
  await f.pending(2)
  await f.end('已接续')
  await f.deliver(fix,report+'\n验收2：通过 | 核对 120 笔与历史数据一致')
  assert.equal(current(f).repair,undefined)
  assert.deepEqual(current(f).points.map(p=>p.source),['u:A','u:B'])
  assert.deepEqual((await decide(f,choose(fix,'accept'))).receipts,[])
  await f.end('1. 已处理分页，核对 120 笔。')
  assert.deepEqual(current(f).missingPoints,[2])
  assert.equal(f.notices.at(-1).source.summaryOnly,true)
  await f.end('1. 已处理分页，核对 120 笔。\n2. 历史数据一致。')
  assert.equal((await root(f)).leaderTasks.state,'done')
  assert.equal(f.calls.length,2)
})

test('a withdrawn supplemental source cancels a pending reminder and does not leave a ghost requirement',async t=>{
  const f=fixture(t),[a]=await begin(f)
  await add(f,'补充要求：重点核对归档清单')
  await f.deliver(a,'清单上共 120 笔，耗时 2 秒')
  f.db.sql('INSERT INTO group_marks VALUES(?,?,?,?)','main','u:B',1,JSON.stringify({deleted:true}))
  await f.end(answer)
  await f.restart()
  assert.equal(f.notices.length,1)
  assert.doesNotMatch(JSON.stringify((await root(f)).leaderTasks),/归档清单/)
})

test('disputed checks prevent an unrelated relay and persist against accepted evidence across one revision',async t=>{
  const f=fixture(t)
  const [a,b]=await begin(f,'交叉核实订单号',[assignment,{...item('核对清单','乙'),acceptance:['订单号完整','金额一致']}])
  await f.deliver(a,report)
  await f.deliver(b,'验收1：未通过 | 只找到 118 个订单号')
  assert.match(current(f).leaderTasks.next,/争议项/)
  assert.match((await root(f)).leaderTasks.items.find(i=>i.run===b.run).reason,/第 1 项未通过.*第 2 项缺少证据/)
  assert.ok(!current(f).results.find(r=>r.run===a.run).actions.includes('relay'))
  await assert.rejects(decide(f,choose(a,'relay','乙'),choose(b,'rework')),/相互矛盾/)
  const [revision]=(await decide(f,choose(a,'accept'),choose(b,'rework'))).receipts
  await f.pending(3)
  await f.end('仅复核未通过和缺失的部分')
  await f.deliver(revision,'验收1：未通过 | 原清单只有 118 个订单号\n验收2：通过 | 总金额相同')
  assert.deepEqual(current(f).coordination.conflicts,[{passed:[{run:a.run,check:1}],failed:[{run:revision.run,check:1}]}])
  assert.ok(!current(f).results[0].actions.includes('rework'))
  await decide(f,choose(revision,'ask'))
  await f.end('请提供原始订单清单')
  assert.equal((await root(f)).leaderTasks.state,'waiting')
  assert.equal(f.calls.length,3)
})

test('a hold or cancellation forbids rework, retry, reassignment and further reminders',async t=>{
  for(const text of ['暂停后续操作','取消后续操作']){
    const f=fixture(t),[a,b]=await begin(f,'分别核对订单',[assignment,item('核对导出','乙')])
    await add(f,text)
    await f.deliver(a,'验收1：未通过 | 未找到清单')
    await f.deliver(b,new Notice('NETWORK'))
    assert.deepEqual(current(f).results.map(r=>r.actions),[['ask'],['ask']])
    for(const action of ['retry','reassign'])await assert.rejects(
      decide(f,choose(a,'rework'),choose(b,action,action==='reassign'?'甲':undefined)),/暂停或取消/)
    await f.end('已记录')
    await f.restart()
    assert.equal(f.calls.length,2)
    assert.equal(f.notices.length,1)
  }
})

test('a change in DSH permissions during a transient-failure decision cannot authorize another worker',async t=>{
  const f=fixture(t),[a]=await begin(f)
  await f.deliver(a,new Notice('NETWORK'))
  assert.match(current(f).leaderTasks.next,/仅重试这项分工一次/)
  const delayed=Promise.withResolvers()
  f.room.runtime.catalog=()=>delayed.promise
  const decision=decide(f,choose(a,'retry'))
  f.ctx.get=()=>({current:()=>'different'})
  delayed.resolve(f.models)
  await assert.rejects(decision,Notice)
  assert.equal(f.calls.length,1)
  assert.equal(f.db.get('SELECT count(*) n FROM group_leader_reviews').n,0)
})
