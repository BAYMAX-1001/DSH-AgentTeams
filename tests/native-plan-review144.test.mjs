import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'
import {sessionActivity} from '../plugin/session-activity.js'

const draft={op:'draft',draftOnly:true,goal:'核对订单字段',tasks:[
  {id:'A',member:'甲',task:'核对订单金额',acceptance:['金额单位']},
  {id:'B',member:'乙',task:'汇总结果',after:['A']}],
  recommendation:{action:'confirm',reason:'先查金额能缩小排查范围。'}}
function setup(t,ask){
  const f=fixture(t)
  f.ctx.get=name=>name==='userQuestions'?{ask}:undefined
  f.user('turn','先给我制定核对订单的计划，等我确认')
  return f
}
const answer=q=>({answers:[{id:q.id,selected:[q.intent.approve]}]})
test('while DSH is asking, the running tool call is a pending approval in both sidebar projections',async t=>{
  const status=room=>sessionActivity(room,['main']).entries[0]
  const seen=[]
  const f=setup(t,async({questions:[q],agent})=>{
    agent.status='running'
    seen.push(status(Object.create(f.room)))
    await f.room.sessionInfo('main')
    seen.push(status(f.room))
    return answer(q)
  })
  assert.equal((await f.call('group_plan',draft)).state,'active')
  assert.deepEqual(seen.map(row=>[row.state,row.count]),[['approval',1],['approval',1]])
  await f.pending(1)
  assert.equal(status(f.room).state,'running')
})
test('native DSH review of a new leader proposal commits only the reviewed revision and honors dependencies',async t=>{
  let calls=0
  const f=setup(t,async({questions:[q],agent})=>{
    calls++
    assert.equal(agent,f.ctx.agents.get('main'))
    const data=await f.room.sessionInfo('main')
    assert.equal(data.nativePlanReview?.state,'asking')
    assert.equal(data.nativePlanReview?.version,data.workflows[0].version)
    assert.equal((await f.room.sessionInfo('other')).nativePlanReview,undefined)
    assert.equal(q.intent.kind,'plan-review')
    assert.match(q.detail,/先查金额能缩小排查范围/)
    assert.match(q.detail,/金额单位/)
    assert.match(q.detail,/前置步骤 · A/)
    assert.equal(f.calls.length,0)
    return answer(q)
  })
  const result=await f.call('group_plan',draft)
  assert.equal(calls,1)
  assert.equal(result.state,'active')
  assert.equal((await f.room.sessionInfo('main')).nativePlanReview,undefined)
  await f.pending(1)
  assert.equal(f.room.group.workflow.runs(result.id)[0].node,'A')
})
for(const mode of ['dismiss','no-provider','custom','wrong-id','multiple','abort','stale']){
  test('native review does not start work after '+mode,async t=>{
    let called=0
    const stop=new AbortController()
    const f=setup(t,async({questions:[q]})=>{
      called++
      if(mode==='dismiss'||mode==='no-provider')throw Object.assign(Error(),{code:mode==='dismiss'?'ASK_CANCELLED':'NO_PROVIDER'})
      if(mode==='abort')stop.abort()
      if(mode==='stale'){
        const {id,version}=(await f.room.sessionInfo('main')).nativePlanReview
        await f.room.group.workflow.act({op:'discard',session:'main',bindingId:f.room.workspace.route('main').bindingId,
          team:f.team,id,version,confirmed:true})
      }
      const value=answer(q)
      if(mode==='custom')value.answers[0].custom='稍后'
      if(mode==='wrong-id')value.answers[0].id='another'
      if(mode==='multiple')value.answers.push(value.answers[0])
      return value
    })
    const promise=f.call('group_plan',draft,undefined,stop.signal)
    if(mode==='abort'||mode==='stale')await assert.rejects(promise)
    else assert.equal((await promise).state,'draft')
    assert.equal(called,1)
    const data=await f.room.sessionInfo('main')
    assert.equal(data.nativePlanReview?.state,['dismiss','custom','wrong-id','multiple'].includes(mode)?'deferred':undefined)
    assert.equal(f.calls.length,0)
  })
}
test('automatic plans never request extra confirmation',async t=>{
  let calls=0
  const f=fixture(t)
  f.ctx.get=name=>name==='userQuestions'?{ask:()=>{calls++}}:undefined
  f.user('turn','按计划直接执行')
  const p=await f.call('group_plan',{...draft,draftOnly:false})
  assert.equal(p.state,'active')
  await f.pending(1)
  assert.equal(calls,0)
})
