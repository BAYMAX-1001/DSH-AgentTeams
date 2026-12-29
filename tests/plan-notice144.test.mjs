import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as pause} from 'node:timers/promises'
import {fixture} from './dispatch-fixture.mjs'
import {dispatchAlert} from '../plugin/policy.js'
import {listActivity,summarizeActivity} from '../plugin/session-activity.js'

test('an accepted plan worker keeps the running badge between model requests, tools and leader idle periods',async t=>{
  const f=fixture(t)
  f.user('task','分工核对订单')
  const plan=await f.call('group_plan',{op:'draft',goal:'核对订单',tasks:[
    {id:'A',member:'甲',task:'分析订单'},{id:'B',member:'乙',task:'整理答案',after:['A']}]})
  await f.pending(1)
  await f.end('开始')
  const [worker]=f.room.group.workflow.runs(plan.id)
  const badge=async()=>(await listActivity(f.room,['main'])).entries[0]
  for(let i=0;i<10;i++){
    if(i%3===0)await f.room.sessionInfo('main')
    const model=i%2===1
    assert.equal(f.db.sql("UPDATE group_execution_logs SET data=json_set(data,'$.waiting',?,'$.tools',json(?)) WHERE run=?",
      model?'等待模型响应':'执行中',model?'{}':'{"read":1}',worker.run).changes,1)
    const current=await badge()
    assert.equal(current.state,'running')
    if(model)assert.ok(current.items.some(i=>i.detail==='等待模型响应'))
  }
  await f.act(worker,'pause')
  assert.equal((await badge()).state,'paused')
  await f.act(worker,'continue')
  assert.equal((await badge()).state,'running')
})

test('real gates, late or missing receipts and idle scheduling stay distinguishable from active model work',()=>{
  const plan={id:'w',state:'active',stepwise:0,stages:JSON.stringify([['P','running','one','A']])}
  const badge=(p={})=>summarizeActivity([{workflow:'w',run:'one',status:'running',live:1,modelWait:1,...p}],[plan]).state
  assert.equal(badge({unconfirmed:1}),'waiting')
  assert.equal(badge({paused:1}),'paused')
  assert.equal(badge({warning:90}),'alert')
  assert.equal(badge({retry:'waiting'}),'alert')
  assert.equal(badge({status:'queued'}),'waiting')
  assert.equal(badge(),'running')
  assert.equal(summarizeActivity([{status:'running',modelWait:1,live:1}],[]).state,'waiting')
})

test('a repeated denial has one identity, dismissing it persists but never grants access or hides the next turn',async t=>{
  const f=fixture(t)
  const bindingId=f.room.workspace.route('main').bindingId
  const signal=(anchor,reason='本次操作等待你确认')=>dispatchAlert(f.db,'main',bindingId,f.team,f.leader,'group_mention',reason,false,anchor)
  const alerts=async()=>(await f.room.sessionInfo('main')).dispatchAlerts||[]
  signal('u:one')
  const [a]=await alerts()
  await pause(8)
  for(let i=0;i<30;i++)signal('u:one')
  assert.equal((await alerts())[0].ts,a.ts)
  assert.equal(a.confirmation,true)
  const body={session:'main',team:f.team,bindingId,leader:f.leader,tool:a.tool,ts:a.ts}
  const dismiss=patch=>f.room.group.dismissDispatchAlert({...body,...patch})
  await assert.rejects(dismiss({bindingId:'old'}))
  await assert.rejects(dismiss({leader:f.b}))
  assert.equal((await dismiss()).dismissed,true)
  assert.deepEqual(await alerts(),[])
  await f.restart()
  f.db.sql("UPDATE group_dispatch_alerts SET ts=ts-700000 WHERE session='main'")
  signal('u:one')
  assert.deepEqual(await alerts(),[])
  signal('u:two')
  assert.equal((await alerts()).length,1)
  assert.equal((await dismiss()).dismissed,false)
  assert.equal((await alerts()).length,1)
  assert.equal(f.calls.length,0)
  assert.ok(!(await f.room.sessionInfo('main')).sessionGrant)
})

test('a pending decision already handled in chat is not a second dispatch failure, and success clears the same request',async t=>{
  const f=fixture(t)
  f.user('one','请帮忙分析分页')
  const signal=(msg)=>dispatchAlert(f.db,'main',f.room.workspace.route('main').bindingId,f.team,f.leader,'group_mention',msg,false,'u:one')
  const alerts=async()=>(await f.room.sessionInfo('main')).dispatchAlerts||[]
  for(const msg of ['变更还有待确认的部分，等待用户在原消息下选择。','计划有待确认的草案，请先处理草案。'])signal(msg)
  assert.deepEqual(await alerts(),[])
  signal('当前要求尚待确认或已暂停，先核对用户要求再继续。')
  assert.equal((await alerts())[0]?.confirmation,true)
  assert.equal((await alerts()).length,1)
  await f.send([{member:'甲',task:'查看分页'}])
  await f.pending(1)
  assert.deepEqual(await alerts(),[])
})
