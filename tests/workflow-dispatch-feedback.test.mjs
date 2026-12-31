// Run a native workflow while the leader processes a second user turn.
// Only the model and host routing are fixtures. Poll the room between tool
// attempts, as the composer does, instead of checking the final result alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {lifecycle,start,entry,until,checkpoint} from './workflow-recover36-host.mjs'
import {dispatchAlert} from '../plugin/policy.js'

const options={...hostOptions,timeout:60000}
async function setup(t){
  const f=await mergeHost(t)
  const env=await lifecycle(f)
  const parent=await start(f,env)
  const worker=await checkpoint(t,f,parent)
  t.after(async()=>{await worker.close();await env.close()})
  f.user('new','请用工作流安排库存核对。')
  const route=f.room.workspace.route('main')
  const alerts=async()=> (await f.room.sessionInfo('main')).dispatchAlerts??[]
  const signal=(msg,source='u:new')=>dispatchAlert(f.db,'main',route.bindingId,f.team,f.leader,'group_mention',msg,false,source)
  const bad=()=>f.send([{member:'不存在的成员',task:'核对库存'}])
  const done=async()=>{
    await f.deliver(entry(parent),'订单已核对。')
    await until(()=>!f.flow.active.size&&!env.runner.stats().active)
    assert.equal(env.runner.stats().fallback,0)
    assert.equal(env.starts.length,1)
    assert.equal(env.children.length,1)
  }
  return {f,alerts,signal,bad,worker,done}
}

test('composer does not announce a failed dispatch during a corrected leader attempt',options,async t=>{
  const {f,bad,alerts,worker,done}=await setup(t)
  await assert.rejects(bad())
  const sample=()=>alerts().then(items=>items.map(a=>a.code))
  const before=await sample()
  await worker.compact(3)
  const during=await sample()
  const [job]=await f.send([{member:'乙',task:'核对库存'}])
  await f.pending(2)
  await f.end('已派单。')
  const after=await sample()
  await f.deliver(job,'库存核对完成。')
  await done()
  assert.deepEqual([before,during,after],[[],[],[]])
  assert.equal(f.calls.length,2)
})

for(const reason of ['completed','cancelled'])test('composer retains a genuine failure on turn end · '+reason,options,async t=>{
  const {f,bad,alerts,done}=await setup(t)
  await assert.rejects(bad())
  const early=await alerts()
  await f.end('成员名称有误。',{kind:reason})
  const [failure]=await alerts()
  assert.equal(failure.code,'member')
  assert.equal('turnKey' in failure,false)
  assert.equal((await alerts())[0].ts,failure.ts)
  assert.equal(f.calls.length,1)
  await done()
  assert.deepEqual(early,[])
})

test('a new input or an inactive host never masks an earlier failure',options,async t=>{
  const {f,bad,alerts,done}=await setup(t)
  await assert.rejects(bad())
  f.main.status='idle'
  const [prior]=await alerts()
  assert.equal(prior.code,'member')
  f.main.status='running'
  f.user('another','核对下一条需求。')
  assert.equal((await alerts())[0].ts,prior.ts)
  await f.end('已收到。')
  await done()
})

test('approval, scope, interrupted owner and explicit refusals stay visible during work',options,async t=>{
  const {f,alerts,signal,done}=await setup(t)
  for(const [message,code] of [
    ['本次操作等待你确认','confirmation'],
    ['当前要求尚待确认或已暂停，先核对用户要求再继续。','scope'],
    ['同一文件已有并行修改，原分工已中断','interruptedFile'],
    ['写入回执待核对','pendingWrite'],
    ['已拒绝本次操作','operationDenied'],
    ['用户已禁止部署','forbidden']
  ]){
    signal(message)
    assert.equal((await alerts())[0].code,code)
  }
  await f.end('收到。')
  await done()
})
