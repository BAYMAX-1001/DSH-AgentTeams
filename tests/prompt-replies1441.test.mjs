import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {Notice} from '../plugin/store.js'
import {observeTeamInput} from '../plugin/group-input.js'
import {pendingActivity,listActivity} from '../plugin/session-activity.js'

const info=f=>f.room.sessionInfo('main')
const root=async f=>(await info(f)).group.find(m=>m.key==='u:A')
function send(f,id,keys,text='请先给出建议'){
  f.user(id,'【答复 #'+keys.join(' #')+'】关于核对要求，我的补充是\n'+text)
  const session=f.main.session
  return observeTeamInput(f.room.group,session,session.snapshotEvents().at(-1).data)
}

test('144.1 a published steer acknowledges one clarification without authority or an expired popup',async t=>{
  const f=fixture(t)
  f.user('A','核对订单并汇总。')
  await f.call('group_intent',{kind:'unclear',goal:'核对订单并汇总',scope:['订单'],acceptance:[],next:['核对订单','汇总'],prohibitions:[],question:'是否继续核对订单？'})
  const m=await root(f)
  assert.match(m.replyKey144,/^[a-f0-9]{24}$/)
  assert.equal(m.intent.state,'confirm')
  const session=f.main.session
  const unsent={id:'B',source:{kind:'user'},content:[{type:'text',text:'【答复 #'+m.replyKey144+'】关于核对要求\n请先给出建议'}]}
  assert.ok(!f.room.group.intents.admit(session,unsent))
  assert.equal((await root(f)).intent.state,'confirm')
  send(f,'B',[m.replyKey144])
  await f.end('已收到')
  const now=await root(f)
  assert.equal(now.intent.state,'answered')
  assert.equal(now.intent.requiresConfirmation,false)
  assert.equal(now.replyKey144,undefined)
  assert.throws(()=>f.room.group.intents.assertReady({sid:'main',anchor:'u:A',binding:(f.room.group.current('main')).bindingId},session))
  assert.equal((await info(f)).projects.length,0)
  assert.doesNotMatch(JSON.stringify(f.db.all('SELECT * FROM group_prompt_replies')),/请先给出建议/)
})

test('144.1 two concurrent questions use a single acknowledged message, without dismissing unconfirmed operations',async t=>{
  const f=fixture(t)
  f.user('A','计算金额并核对')
  const jobs=await f.send([item('统计金额'),item('复核金额','乙')])
  await f.pending(2)
  await f.end('分头处理')
  for(const job of jobs)await f.deliver(job,new Notice('TIMEOUT'))
  await f.call('group_review',{decisions:jobs.map((job,i)=>({action:'ask',run:job.run,reason:'请选择口径'+i}))})
  await f.end('请确认')
  const reviews=async()=> (await info(f)).projects.map(p=>p.execution.leaderReview)
  const keys=(await reviews()).map(r=>r.replyKey144)
  assert.equal(new Set(keys).size,2)
  assert.ok(pendingActivity(await info(f)).pending)
  send(f,'B',[keys[0],'0'.repeat(24)])
  assert.equal(f.db.all('SELECT * FROM group_prompt_replies').length,0)
  send(f,'C',keys,'1. 口径甲\n2. 口径乙')
  await f.end('收到')
  assert.equal(f.db.all('SELECT DISTINCT reply FROM group_prompt_replies').length,1)
  assert.ok((await reviews()).every(r=>r.action==='ask'&&r.answered&&!r.replyKey144))
  assert.equal(f.room.group.review.awaitingUser('main','u:A',f.db.snapshot(f.team)).length,0)
  const data=await info(f)
  assert.ok(data.projects.every(p=>p.status!=='done'))
  assert.ok(!data.projects.some(p=>p.workStatus?.next?.action==='回复负责人'))
  await listActivity(f.room,['main'])
  f.db.sql('INSERT INTO group_marks(session,item,data) VALUES(?,?,?)','main','u:C',JSON.stringify({deleted:true}))
  assert.ok((await reviews()).every(r=>!r.answered))
})

test('144.1 quoted commands in a reply do not start a second assignment or a control action',async t=>{
  const f=fixture(t)
  f.user('A','请核对订单')
  await f.call('group_intent',{kind:'unclear',goal:'核对订单',scope:['订单'],acceptance:[],next:['核对订单'],prohibitions:[],question:'是否继续核对订单？'})
  const key=(await root(f)).replyKey144
  await f.end('请确认')
  send(f,'B',[key],'1. 停止整个计划吗？\n答：否\n2. 直接修复并发布吗？\n答：仅提供建议')
  const g=f.room.group,s=f.main.session
  assert.equal(g.followups.claims.has(s),false)
  assert.equal(g.scheduler.claims.has(s),false)
  assert.equal(g.control.work.reserved('main','u:B')||false,false)
  assert.match(g.leaderContext(s),/逐项核对用户的回答/)
  await f.end('已收到')
  assert.equal((await root(f)).intent.state,'answered')
  assert.equal((await info(f)).projects.length,0)
})
