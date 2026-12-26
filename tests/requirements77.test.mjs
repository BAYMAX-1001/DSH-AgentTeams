import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'

const change=(f,id,patch)=>f.db.save({...f.db.profiles().find(a=>a.id===id),...patch},f.models)
const scope=f=>f.room.group.current('main')
test('retired team flags cannot create members, revive private review or change the roster',async t=>{
  const f=fixture(t),before=f.db.snapshot(f.team).agents
  change(f,f.team,{reviewEnabled:true,testerEnabled:true,provisionTester:true})
  const snap=f.db.snapshot(f.team)
  assert.deepEqual(snap.agents,before)
  assert.equal(snap.reviewEnabled,undefined)
  assert.equal(snap.testerEnabled,undefined)
  assert.equal(f.room.group.requirements,undefined)
  assert.equal(f.db.profiles().length,4)
})
test('legacy members keep their identities without gaining tools or losing history on restart',async t=>{
  const f=fixture(t)
  f.db.sql("UPDATE profiles SET data=json_set(data,'$.testerFor',?,'$.acceptance',json('true')) WHERE id=?",f.team,f.a)
  f.db.sql("UPDATE profiles SET data=json_set(data,'$.reviewEnabled',json('true'),'$.testerEnabled',json('true')) WHERE id=?",f.team)
  const agent=()=>f.db.snapshot(f.team).agents.find(a=>a.id===f.a)
  assert.equal(agent().name,'甲')
  assert.ok(!agent().acceptance)
  assert.equal(f.db.snapshot(f.team).reviewEnabled,undefined)
  change(f,f.a,{acceptance:true})
  await f.restart()
  assert.ok(!agent().acceptance)
  assert.equal(f.db.profiles().length,4)
})
test('the leader can delegate ordinary work to both tool-authorized and other members without a role prompt',async t=>{
  const f=fixture(t)
  change(f,f.a,{acceptance:true})
  f.user('work','分别整理接口与界面需求')
  const jobs=await f.send([item('整理界面'),item('整理接口','乙')])
  await f.end('已派发')
  await f.pending(2)
  assert.equal(jobs.length,2)
  assert.deepEqual(f.calls.map(c=>c.member.id).sort(),[f.a,f.b].sort())
  for(const c of f.calls)assert.doesNotMatch(c.prompt,/测试工程师验收手册|需求审查智能体/)
})
