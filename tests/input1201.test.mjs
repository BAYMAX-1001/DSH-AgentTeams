import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {workToolDenial} from '../plugin/policy.js'

function say(f,id,text){
  f.user(id,text)
  return observeTeamInput(f.room.group,f.main.session,f.events.at(-1).data)
}
async function waiting(f){
  say(f,'A','帮我修改导出列')
  const [job]=await f.send([item('修改导出列')])
  await f.wait(job)
  await f.end('收到')
  return job
}
test('chat pause and resume supersede pending approval without reusing stale authorization',async t=>{
  const f=fixture(t,{approval:true})
  const r=await waiting(f)
  const guard=()=>f.flow.approvalControl(r.run)
  const approve=rev=>f.flow.approve(r.thread,r.run,'plan',true,'','Web',rev)
  assert.equal(f.db.detail(r.thread).status,'approval')
  const first=guard()
  assert.equal(first.controlHeld,false)
  const receipt=say(f,'B','暂停整个任务')
  assert.equal(receipt?.mode,'hold')
  assert.equal(guard().controlHeld,true)
  assert.throws(()=>approve(first.controlRevision),/暂停/)
  assert.equal(f.db.detail(r.thread).status,'approval')
  await f.end('已暂停')
  const after=say(f,'C','继续执行')
  assert.equal(after?.mode,'release')
  assert.equal(guard().controlHeld,false)
  assert.throws(()=>approve(first.controlRevision),/刷新/)
  assert.equal(f.calls.length,0)
  approve(guard().controlRevision)
  await f.pending(1)
  await f.deliver(r,'已处理导出列')
})
test('a restricted member can report results and read, but cannot start a new side effect or reuse a host label',async t=>{
  const f=fixture(t,{approval:true})
  const r=await waiting(f)
  const control=f.room.group.control
  const link={run:r.run,project:{kind:'team'}}
  const call=(name,extra={})=>workToolDenial(control,link,{name,agent:{session:{header:{parentSession:'main'}}},...extra})
  assert.equal(call('write'),undefined)
  say(f,'B','先别修改')
  assert.ok(call('write'))
  assert.ok(call('bash'))
  assert.ok(call('read',{host:'other'}))
  assert.equal(call('read'),undefined)
  assert.equal(call('group_progress'),undefined)
  const leader={agent:f.leader,scope:'ws-team',workspace:{kind:'team'},snap:{leader:f.leader}}
  assert.ok(workToolDenial(control,leader,{agent:f.main,name:'group_mention'}))
  assert.equal(workToolDenial(control,leader,{agent:f.main,name:'group_history'}),undefined)
  const info=await f.room.sessionInfo('main')
  assert.ok(info.workNotices.some(n=>n.source==='u:B'&&n.scope==='writes'))
})
