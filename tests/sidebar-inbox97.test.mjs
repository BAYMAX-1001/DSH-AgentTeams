import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {listActivity,pendingActivity} from '../plugin/session-activity.js'
import {archiveInbox} from '../plugin/inbox-archive.js'
import {confirmDelivery} from '../plugin/delivery-close.js'
import {leaderInbox80} from '../frontend/panel/inbox-model.mjs'
import {teamRounds37} from '../frontend/chat/round-index.mjs'

const view=async f=>(await listActivity(f.room,['main','other','main'])).entries.find(v=>v.session==='main')
async function delivered(f,id,parallel=false){
  f.user(id,'sensitive question '+id)
  const jobs=await f.send([item('sensitive task '+id),...parallel?[item('sensitive check','乙')]:[]])
  await f.pending(f.calls.length||jobs.length)
  await f.end('已委派')
  for(const job of jobs)await f.deliver(job,'sensitive report')
  await f.end('sensitive summary '+id)
}
async function change(f,anchor,op){
  const data=await f.room.sessionInfo('main')
  const scope={session:'main',bindingId:data.bindingId,team:f.team,anchor,op}
  if(op==='close'||op==='reopen'){
    const delivery=data.group.find(m=>m.key===anchor).delivery80
    return confirmDelivery(f.room.group,{...scope,...delivery,confirmed:true})
  }
  return archiveInbox(f.room.group,{...scope,...data.inboxArchive[anchor]})
}
async function check(f,state,count){
  const badge=await view(f)
  assert.equal(badge.state,state,JSON.stringify(badge))
  assert.equal(badge.pending||0,count)
  assert.doesNotMatch(JSON.stringify(badge),/sensitive|u:root|side-/)
  const data=await f.room.sessionInfo('main')
  assert.equal(leaderInbox80(data,teamRounds37(data),s=>s==='running').pending.length,count)
}
test('pending counts belong to questions, survive restart and stay in sync with archive, restore and confirmation',async t=>{
  const f=fixture(t)
  await delivered(f,'root',true)
  await check(f,'review',1)
  await delivered(f,'two')
  await check(f,'review',2)
  await change(f,'u:root','archive')
  await check(f,'review',1)
  await f.restart()
  await check(f,'review',1)
  await change(f,'u:root','restore')
  await check(f,'review',2)
  await change(f,'u:root','close')
  await check(f,'review',1)
  await change(f,'u:two','archive')
  await check(f,'done',0)
  await change(f,'u:root','reopen')
  await check(f,'review',1)
  assert.deepEqual(f.restores,[])
  assert.equal(f.calls.length,3)
})
test('inbox count remains available while busy, without repeated timeline reads',async t=>{
  const f=fixture(t)
  await delivered(f,'root')
  const full=t.mock.method(f.room,'sessionInfo')
  const read=f.room.group.projectActivity.bind(f.room.group)
  let reads=0
  f.room.group.projectActivity=(...args)=>{reads++;return read(...args)}
  await Promise.all([view(f),view(f)])
  assert.equal(reads,1)
  assert.equal(full.mock.callCount(),0)
  for(let i=0;i<5;i++)assert.equal((await view(f)).pending,1)
  assert.equal(reads,1)
  f.user('two','另一个问题')
  const row=await view(f)
  assert.equal(row.state,'running')
  assert.equal(row.pending,1)
  await f.end('直接回复')
  assert.equal((await view(f)).state,'review')
  f.db.sql("UPDATE workspace_bindings SET active=0")
  assert.equal(await view(f),undefined)
})
test('different reasons for the same question never double the count and suppressed prompts cannot reappear',()=>{
  const d={group:[{key:'u:a',mine:true,delivery80:{closed:false}},{key:'u:b',mine:true}],projects:[
    {run:'r1',anchor:'u:b',status:'done',execution:{leaderReview:{action:'ask'}}},
    {run:'r2',anchor:'u:b',status:'done',execution:{leaderReview:{action:'ask'}}}
  ]}
  assert.deepEqual(pendingActivity(d),{kind:'attention',pending:2})
  const hidden={...d,inboxArchive:{'u:a':{archived:true}}}
  assert.deepEqual(pendingActivity(hidden),{kind:'input',pending:1})
  assert.equal(pendingActivity({...hidden,group:[d.group[0],{...d.group[1],deleted:true}]}).pending,0)
})
