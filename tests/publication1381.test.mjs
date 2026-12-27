import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {AGENT_PRESET_PREFIX} from '../plugin/state.js'
import {installPolicy,workToolDenial} from '../plugin/policy.js'
import {operationOrder,taskOperations} from '../plugin/operation-scope.js'

const view=async f=>(await f.room.sessionInfo('main')).workflows[0]
const observe=f=>observeTeamInput(f.room.group,f.main.session,f.events.at(-1).data,{warn:assert.fail})
const ask=(f,id,s)=>{f.user(id,s);return observe(f)}
const publish='发布订单导出到生产环境'
const order='排查并修复订单，完成后发布到生产环境。'
const conditional='排查并修复订单，测试通过后再发布到生产环境。'
const manual='排查并修复订单，发布到生产环境前先让我确认一下。'
const side=({branch:id,member})=>({session:{id,header:{id,parentSession:'main',origin:'side',agentPreset:AGENT_PRESET_PREFIX+member.id}}})
const guard=(f,name,args={},call=f.calls.at(-1))=>workToolDenial(f.room.group.control,
  {run:call.task.run,agent:call.member.id,project:{kind:'team'}},{name,agent:side(call),arguments:args})

async function begin(f,text,last=publish,draftOnly=false){
  ask(f,'a',text)
  const draft=await f.call('group_plan',{op:'draft',draftOnly,goal:'订单导出',tasks:[
    {id:'fix',phase:'A',member:'乙',task:'修复订单导出',after:[]},
    {id:'publish',phase:'B',member:'甲',task:last,after:['fix']}
  ]})
  assert.equal(draft.state,draftOnly?'draft':'active')
  await f.end('已安排')
  if(!draftOnly)await f.pending(1)
}
async function deliver(f,text,index=0){
  const {task}=f.calls[index]
  await f.deliver({thread:task.id,run:task.run},text)
  await f.room.group.workflow.recover()
}
async function post(f,id,text){
  const notice=ask(f,id,text)
  await f.end('收到')
  await f.room.group.workflow.recover()
  return notice
}

test('138.1 a draft shows a mismatched destination before launch, read and repair remain independent',async t=>{
  const f=fixture(t)
  await begin(f,'排查并修复订单，只允许发布到预发环境。',publish,true)
  const w=await view(f)
  assert.equal(w.draft[0].reason,undefined)
  assert.match(w.draft[1].reason,/生产环境.*尚未获准/)
  assert.equal(f.calls.length,0)
})

for(const limit of ['只部署到测试环境。','先在测试环境发布，生产环境别动。','上线这件事先缓缓，代码可以改。',
  '发布前先让我确认一下。','你先别发，修好后我自己来。','测试通过后再发布到生产环境。']){
  test('138.1 a narrowed grant takes effect before the native event and survives restart · '+limit,async t=>{
    const f=fixture(t)
    await begin(f,order)
    f.user('limit',limit)
    assert.equal(guard(f,'edit'),undefined)
    await deliver(f,'本地修复完成。')
    assert.equal(f.calls.length,1)
    assert.equal(observe(f).mode,'scope')
    await f.end('已记录')
    await f.restart()
    await f.room.group.workflow.recover()
    assert.equal((await view(f)).tasks[1].run,undefined)
    assert.equal(f.calls.length,1)
  })
}

test('138.1 the authorized environment must match the actual tool arguments, a guard probe spends no grant',async t=>{
  const f=fixture(t)
  await begin(f,'排查订单并修复，可以部署到测试环境，生产环境禁止发布。','发布到测试环境')
  await deliver(f,'本地修复完成。')
  await f.pending(2)
  for(const [name,args] of [
    ['deploy',{environment:'production'}],['deploy',{env:'test',target:'production'}],['deploy',{target:'unknown'}],
    ['deploy',{}],['bash',{command:'npm publish'}],['bash',{command:'deploy --env prod'}],
    ['bash',{command:'deploy --env test --env production'}],['bash',{command:'deploy test && deploy prod'}]
  ])assert.ok(guard(f,name,args),JSON.stringify(args))
  assert.equal(guard(f,'deploy',{target:'测试环境'}),undefined)
  assert.equal(guard(f,'bash',{command:'deploy --env test'}),undefined)
  installPolicy(f.ctx,f.db,f.flow.health)
  const invoke=environment=>f.hooks.guard({agent:side(f.calls[1]),name:'deploy',arguments:{environment}})
  assert.ok(invoke('production'))
  assert.equal(invoke('test'),undefined)
  assert.match(invoke('test'),/不要重复/)
  assert.equal(f.db.get('SELECT count(*) n FROM group_publication_calls').n,1)
})

for(const text of ['修复已完成。','计划测试通过后发布。','验收1：通过 | 未做任何测试，无法核实。','测试通过，另有两项未通过。']){
  test('138.1 no speculative or contradictory test result releases production · '+text,async t=>{
    const f=fixture(t)
    await begin(f,conditional)
    await deliver(f,text)
    assert.equal(f.calls.length,1)
    assert.match((await view(f)).tasks[1].reason,/测试|通过/)
    await post(f,'confirm','我批准发布到生产环境。')
    assert.equal(f.calls.length,1)
  })
}

test('138.1 the same current test result dispatches once and is rechecked at the command boundary',async t=>{
  const f=fixture(t)
  await begin(f,conditional)
  await deliver(f,'修正了导出逻辑，回归测试通过，12 个样本全部保留前导零。')
  await Promise.all([f.room.group.workflow.recover(),f.room.group.workflow.recover()])
  await f.pending(2)
  assert.equal(guard(f,'bash',{command:'deploy --env=production'}),undefined)
  const row=(await view(f)).tasks[0]
  const answer=f.room.group.plan.answer({...row,session:'main'})
  f.db.sql("INSERT OR REPLACE INTO group_marks(session,item,data) VALUES('main',?,?)",'m:'+answer.seq,JSON.stringify({deleted:true}))
  assert.match(guard(f,'deploy',{environment:'production'}),/交付|版本/)
})

test('138.1 a specific test environment must be proved in the result, not just in a task title',async t=>{
  for(const [environment,permitted] of [['本地',false],['测试环境',true]]){
    const f=fixture(t)
    await begin(f,'排查并修复订单，在测试环境验证通过后再发布到生产环境。')
    await deliver(f,environment+'验证通过，12 个样本保留前导零。')
    assert.equal(f.calls.length,permitted?2:1)
  }
})

test('138.1 an early approval is bound to the old delivery, a fresh confirmation releases only once',async t=>{
  const f=fixture(t)
  await begin(f,manual)
  assert.equal((await post(f,'early','我批准发布到生产环境。')).mode,'scope')
  await deliver(f,'本次修复已经测试通过。')
  assert.equal(f.calls.length,1)
  await f.restart()
  for(const [i,s] of ['继续','“我批准发布”','同事说：允许发布','可以发布吗？'].entries())await post(f,'ignore'+i,s)
  assert.equal(f.calls.length,1)
  const approval=await post(f,'latest','我批准发布。')
  assert.equal(approval.mode,'scope')
  await f.pending(2)
  assert.equal(guard(f,'deploy',{environment:'production'}),undefined)
  const review=(await f.room.sessionInfo('main')).group.find(m=>m.key==='u:a').operationScope
  assert.equal(review.publication[0].source,'u:latest')
  assert.match(review.publication[0].approval,/^[a-f0-9]{64}$/u)
  assert.equal(f.db.get('SELECT count(*) n FROM group_publication_claims').n,1)
})

test('138.1 an in-flight production job cannot use a later test-only grant, even before the user message is recorded',async t=>{
  const f=fixture(t)
  await begin(f,order)
  await deliver(f,'本地修复完成。')
  await f.pending(2)
  assert.equal(guard(f,'deploy',{target:'production'}),undefined)
  f.user('limit','只部署到测试环境。')
  assert.ok(guard(f,'deploy',{target:'production'}))
  const receipt=observe(f)
  assert.match(receipt.message,/已发出/)
  assert.ok(guard(f,'deploy',{target:'test'}))
  assert.ok(guard(f,'deploy',{target:'production'}))
  await f.end('已收紧')
  await f.restart()
  assert.ok(guard(f,'deploy',{target:'production'}))
})

test('138.1 a direct delegation and retry must keep their original target, no implied approval from quotes',async t=>{
  const f=fixture(t)
  ask(f,'a','请部署到测试环境。')
  await assert.rejects(f.send([item('发布到生产环境')]),/环境/)
  const [job]=await f.send([item('部署到测试环境')])
  await f.pending(1)
  await f.end('已安排')
  assert.equal(guard(f,'deploy',{environment:'test'}),undefined)
  assert.ok(guard(f,'deploy',{environment:'production'}))
  await f.deliver(job,new Error('测试连接中断'))
  await f.end('等待核对')
  await f.restart()
  await assert.rejects(f.act(job,'reassign',{target:f.b,text:'发布到生产环境'}),/目标|环境/)
  for(const text of ['请问可以发布到生产环境吗？','“允许发布到生产环境”','日志：发布到生产环境','同事说：批准发布到生产环境'])
    assert.notEqual(operationOrder(text)?.publish,'allow')
})

test('138.1 resuming the plan does not release the separate production confirmation',async t=>{
  const f=fixture(t)
  await begin(f,manual)
  await deliver(f,'修复后测试通过。')
  assert.equal((await post(f,'pause','暂停整个计划。')).mode,'hold')
  await f.restart()
  assert.equal((await post(f,'resume','继续整个计划。')).mode,'release')
  assert.equal(f.calls.length,1)
  assert.match((await view(f)).tasks[1].reason,/等待你确认/)
  await post(f,'ok','我批准发布到生产环境。')
  await f.pending(2)
})

test('138.1 an approved release is not repeated for a rerun of the same task with a different delivery',async t=>{
  const f=fixture(t)
  await begin(f,manual)
  await deliver(f,'第一轮修复测试通过。')
  await post(f,'approve','我批准发布到生产环境。')
  await f.pending(2)
  await deliver(f,'已核对本轮发布结果。',1)
  const w=await view(f)
  const act=(op,extra)=>f.room.group.workflow.act({op,session:'main',bindingId:f.room.workspace.route('main').bindingId,
    team:f.team,id:w.id,version:w.version,run:w.tasks[0].run,includeSource:true,confirmed:true,...extra})
  const {token}=await act('previewRerun')
  assert.ok(token)
  await act('rerun',{token})
  await f.pending(3)
  await deliver(f,'第二轮修复测试通过。',2)
  assert.equal(f.calls.length,3)
  assert.match((await view(f)).tasks[1].reason,/重新批准/)
  await post(f,'approve2','我批准发布到生产环境。')
  await f.pending(4)
})
test('138.1 past-event questions are not releases and a later command still needs approval',()=>{
  for(const task of ['解释一下为什么发布后看不到按钮','请说明为什么上次部署后没有更新','为何上线后回退了']){
    assert.deepEqual(taskOperations({task}),[])
    assert.ok(taskOperations({task:task+'然后发布到生产'}).includes('publish'))
    assert.ok(taskOperations({task:task+'，帮我上线'}).includes('publish'))
  }
})
