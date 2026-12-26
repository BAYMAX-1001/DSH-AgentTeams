import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {archiveInbox,inboxVersions} from '../plugin/inbox-archive.js'
import {teamRounds37} from '../frontend/chat/round-index.mjs'
import {leaderInbox80} from '../frontend/panel/inbox-model.mjs'

async function delivered(f,request,reply){
  f.user('root',request)
  const [r]=await f.send([{...item(request),acceptance:['逐项作答']}])
  await f.pending(1)
  await f.end('已委派')
  await f.deliver(r,reply)
  return {r,decision:action=>f.call('group_review',{decisions:[{run:r.run,action,reason:'核对结论'}]}),
    row:parse(f.notices.at(-1)).results[0]}
}
const inbox=d=>leaderInbox80(d,teamRounds37(d),s=>s==='running')
test('a checked article mentioning deployment can end but cannot authorize a relay',async t=>{
  const f=fixture(t)
  const {r,decision,row}=await delivered(f,'写一篇评论','文中提及亲自部署。\n验收1：通过 | 已交付全文')
  assert.deepEqual(row.actions,['accept','ask'])
  assert.match(row.decisionHint,/收尾/)
  await assert.rejects(decision('rework'))
  await decision('accept')
  await f.end('已交付')
  assert.equal(f.calls.length,1)
  assert.equal((await f.room.sessionInfo('main')).projects.find(x=>x.run===r.run).execution.leaderReview.action,'accept')
})
test('missing evidence is still blocking, even for a narrative answer',async t=>{
  const {row,decision}=await delivered(fixture(t),'写一篇评论','文中提及部署')
  assert.deepEqual(row.actions,['ask'])
  await assert.rejects(decision('accept'),/证据不完整/)
})
test('credentials require a decision and an archived question is neither approved nor forgotten',async t=>{
  const f=fixture(t)
  const {row,decision}=await delivered(f,'核对凭据配置','检查完毕\n验收1：通过 | 已核对文件')
  assert.deepEqual(row.actions,['ask'])
  await assert.rejects(decision('accept'),/涉及凭据或受限操作/)
  await decision('ask')
  await f.end('需要你确认')
  const read=()=>f.room.sessionInfo('main')
  const before=await read()
  const anchor='u:root'
  const change=(d,op='archive',extra={})=>archiveInbox(f.room.group,{session:'main',team:d.team,bindingId:d.bindingId,
    anchor,op,...d.inboxArchive[anchor],...extra})
  assert.equal(inbox(before).pending.length,1)
  for(const p of [{team:'bad'},{bindingId:'bad'},{anchor:'u:bad'},{version:'bad'},{op:'accept'}])
    await assert.rejects(change(before,'archive',p))
  await change(before)
  await assert.rejects(change(before))
  await f.restart()
  const hidden=await read()
  assert.equal(inbox(hidden).pending.length,0)
  assert.equal(inbox(hidden).archived.length,1)
  assert.equal(hidden.projects[0].execution.leaderReview.action,'ask')
  assert.equal(f.db.all('SELECT * FROM group_user_acceptance').length,0)
  await change(hidden,'restore')
  assert.equal(inbox(await read()).pending.length,1)
  assert.equal(f.calls.length,1)
})
test('time alone cannot unarchive a reminder, a new delivery, approval, alert, or plan revision can',()=>{
  const d={group:[],sessionId:'s',team:'t',canPost:true,bindingId:'b',projects:[{anchor:'a',run:'r',status:'running',execution:{elapsedMs:5}}]}
  const db={all:()=>[]}
  const version=()=>{inboxVersions(db,d);return d.inboxArchive.a.version}
  const initial=version()
  d.projects[0].execution.elapsedMs=60000
  assert.equal(version(),initial)
  for(const status of ['approval','failed','done']){d.projects[0].status=status;assert.notEqual(version(),initial)}
  d.projects[0].status='running'
  d.projects[0].execution.monitor={level:'danger'}
  assert.notEqual(version(),initial)
  d.workflows=[{anchor:'a',id:'p',draft:[{id:'1',task:'核对'}]}]
  const a=version()
  d.workflows[0].draft[0].task='复测'
  assert.notEqual(version(),a)
})
