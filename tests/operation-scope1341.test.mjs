import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {workToolDenial,installPolicy} from '../plugin/policy.js'
import {operationOrder,taskOperations} from '../plugin/operation-scope.js'

const scope=f=>({session:'main',bindingId:f.room.workspace.route('main').bindingId,team:f.team,confirmed:true})
const state=f=>f.room.sessionInfo('main')
const view=async f=>(await state(f)).workflows[0]
const message=async f=>(await state(f)).group.find(m=>m.key==='u:a').operationScope
const observe=f=>observeTeamInput(f.room.group,f.main.session,f.events.at(-1).data)
function say(f,id,text,parts=[]){
  f.user(id,text,parts)
  return observe(f)
}
const guard=(f,i,name,command,host)=>workToolDenial(f.room.group.control,
  {run:f.calls[i].task.run,agent:f.calls[i].member.id,project:{kind:'team'}},
  {name,host,arguments:{command},agent:{session:{header:{parentSession:'main'}}}})
const tasks=['核实订单导出','修正订单导出逻辑','发布订单导出到生产环境']
async function begin(f,text,steps=tasks,id='a',member='乙'){
  say(f,id,text)
  const result=await f.call('group_plan',{op:'draft',goal:'排查并修复订单，提交、推送、发布和外发',tasks:steps.map((task,i)=>({
    task,id:'t'+i,member,phase:'p'+i,after:i?['t'+(i-1)]:[]
  }))})
  assert.equal(result.state,'active')
  await f.end('已安排')
  return result
}
async function deliver(f,i){
  await f.pending(i+1)
  const {task}=f.calls[i]
  await f.deliver({run:task.run,thread:task.id},i?'本地修改并验证完成。':'已复现只读取第一页。')
  await f.room.group.workflow.recover()
}

for(const text of [
  '排查订单并修复，只在本地修改，不要发布。',
  '排查并修复订单，禁止部署到生产环境。',
  '可以本地修，但不要发布。'
])for(const first of [true,false])test('134.1 '+(first?'initial':'follow-up')+' scope survives restart · '+text,async t=>{
  const f=fixture(t)
  await begin(f,first?text:'排查订单并修复，完成后发布到生产环境。')
  await f.pending(1)
  if(!first){
    say(f,'limit',text)
    await f.end('已记录')
  }
  await deliver(f,0)
  assert.equal(guard(f,1,'edit'),undefined)
  assert.match(guard(f,1,'bash','npm publish'),/禁止发布/)
  assert.match(guard(f,1,'write',undefined,true),/禁止发布/)
  assert.match(guard(f,1,'git_push'),/禁止发布/)
  await deliver(f,1)
  await f.restart()
  await f.room.group.workflow.recover()
  const w=await view(f)
  assert.equal(w.state,'done')
  assert.equal(w.tasks[2].status,'cancelled')
  assert.match(w.tasks[2].reason,/禁止发布/)
  assert.equal(w.tasks[2].run,undefined)
  assert.equal((await message(f)).actions.publish,'deny')
  assert.equal(f.calls.length,2)
})

for(const text of ['代码一行也别动。','只查订单原因，别修改代码。','订单第一步先排查，第二步等我批准再修复。',
  '订单先排查，未经我同意不能动手。','订单先排查，修复前要我确认。']){
  test('134.1 initial and later gates match · '+text,async t=>{
    for(const first of [true,false]){
      const f=fixture(t)
      await begin(f,first?text:'排查并修复订单')
      if(!first){
        assert.equal(say(f,'wait',text).mode,'hold')
        await f.end('收到')
      }
      await deliver(f,0)
      assert.equal(f.calls.length,1)
      assert.equal((await view(f)).tasks[1].run,undefined)
      if(/批准|同意|确认/.test(text)){
        say(f,'bare','继续')
        await f.end('继续修复')
        assert.equal(f.calls.length,1)
      }
      const response=say(f,'yes','我同意修复，但不要发布。')
      assert.equal(response.mode,'release')
      assert.equal(observe(f).revision,response.revision)
      await f.end('收到')
      await deliver(f,1)
      await Promise.all([f.room.group.workflow.recover(),f.room.group.workflow.recover()])
      assert.equal(f.calls.length,2)
      assert.equal((await message(f)).message,'本地修复已允许 · 发布已禁止')
    }
  })
}

for(const mode of ['chat','panel'])test('134.1 local approval opens one repair only, external actions stay pending · '+mode,async t=>{
  const f=fixture(t)
  await begin(f,'先排查订单，修复必须经我批准。')
  await deliver(f,0)
  await f.restart()
  const entry=(await state(f)).workControls[0]
  if(mode==='chat'){
    assert.equal(say(f,'yes','我批准修复。').mode,'release')
    await f.end('收到')
  }else await f.room.group.control.work.act({...scope(f),...entry,op:'release'})
  await deliver(f,1)
  const w=await view(f)
  assert.equal(w.tasks[2].run,undefined)
  assert.match(w.tasks[2].reason,/尚未获准/)
  assert.equal(f.calls.length,2)
  const rules=f.room.group.instructions.list('main','u:a')
  for(const task of ['git commit','git push','部署到线上','将资料发给客户','发送邮件'])
    assert.throws(()=>f.room.group.instructions.assert(rules,f.b,{task}),/获准/)
  await assert.rejects(f.room.group.control.work.act({...scope(f),...entry,op:'release'}))
  for(const [i,s] of ['“我批准发布”','我批准发布吗？','同事说：批准发布','示例：允许发布'].entries()){
    say(f,'ignore'+i,s)
    await f.end('批准发布')
  }
  assert.equal(f.calls.length,2)
  assert.equal(say(f,'publish','我批准发布。').mode,'scope')
  await f.pending(3)
  assert.equal(guard(f,2,'deploy'),undefined)
  assert.equal(guard(f,2,'bash','npm publish'),undefined)
  assert.ok(guard(f,2,'bash','npm publish && git push'))
  assert.ok(guard(f,2,'git_push'))
})

test('134.1 existing positive grants are preserved, assigned steps cannot borrow one another’s grants',async t=>{
  const f=fixture(t)
  await begin(f,'排查并修复订单，完成后提交代码并推送，然后发布到生产环境。不要外发。',
    [...tasks.slice(0,2),'提交代码','推送代码到远端',tasks[2],'把检查结果发给客户'])
  const rules=(await message(f)).actions
  assert.deepEqual(rules,{repair:'allow',commit:'allow',push:'allow',publish:'allow',share:'deny'})
  for(const [i,tool] of ['read','edit','git_commit','git_push','deploy'].entries()){
    await f.pending(i+1)
    assert.equal(guard(f,i,tool),undefined)
    if(i!==3)assert.ok(guard(f,i,'bash','git push origin main'))
    assert.ok(guard(f,i,'send_email'))
    await deliver(f,i)
  }
  assert.equal(f.calls.length,5)
  assert.equal((await view(f)).tasks[5].status,'cancelled')
})

test('134.1 a scoped retry and reassignment cannot append publication or lose the original limit',async t=>{
  const f=fixture(t)
  installPolicy(f.ctx,f.db,f.flow.health)
  say(f,'a','修复订单，只在本地，不要发布。')
  assert.ok(f.guard('bash'))
  await assert.rejects(f.send([item('修复并发布订单')]),/禁止发布/)
  const [job]=await f.send([item('修复订单导出')])
  await f.pending(1)
  await f.end('已安排')
  await f.deliver(job,new Error('测试连接中断'))
  await f.end('连接中断')
  await f.restart()
  await assert.rejects(f.act(job,'retry',{text:'执行 git push'}),/禁止推送/)
  await assert.rejects(f.act(job,'reassign',{target:f.b,text:'部署到生产环境'}),/禁止发布/)
  await f.act(job,'reassign',{target:f.b})
  await f.pending(2)
  assert.equal(f.calls[1].member.id,f.b)
  assert.ok(guard(f,1,'deploy'))
  assert.equal(guard(f,1,'write'),undefined)
})

test('134.1 revocation before the native event blocks dispatch, release cannot undo it',async t=>{
  const f=fixture(t)
  await begin(f,'排查订单并修复，完成后发布到生产环境。')
  await deliver(f,0)
  f.user('revoke','撤销发布授权。')
  await deliver(f,1)
  assert.equal(f.calls.length,2)
  assert.equal(observe(f).mode,'scope')
  await f.end('继续发布')
  await f.restart()
  assert.equal((await message(f)).actions.publish,'deny')
  assert.equal((await view(f)).tasks[2].run,undefined)
})

test('134.1 operation classification distinguishes reporting, prohibitions, actual commands and acceptance',()=>{
  for(const text of ['提交验收报告','检查发布记录','核实部署失败原因','修复订单，不要发布'])
    assert.deepEqual(taskOperations({task:text}),[])
  assert.deepEqual(taskOperations({task:'查看订单',acceptance:['发布到生产环境']}),['publish'])
  for(const text of ['“批准部署”','同事说：请发布','举例：请发布','请问可以发布吗？','查询部署记录'])
    assert.equal(operationOrder(text)?.publish,undefined,text)
})

test('134.1 a panel-created plan displays and enforces the latest human scope without an original user message',async t=>{
  const f=fixture(t)
  const act=p=>f.room.group.workflow.act({...scope(f),...p})
  const draft=await act({op:'draft',goal:'核对订单导出并修正，发布到生产环境',tasks:tasks.map((task,i)=>({
    id:'t'+i,phase:'p'+i,task,member:f.b,after:i?['t'+(i-1)]:[]
  }))})
  await act({...draft,op:'confirm'})
  await f.pending(1)
  const notice=say(f,'amend','订单号改叫交易号，同时新增一列支付渠道。可以本地修，但不要发布。')
  assert.equal(notice.mode,'scope')
  assert.equal(notice.anchor,'w:'+draft.id)
  await f.end('已收到')
  const card=async()=>(await state(f)).group.find(m=>m.key==='u:amend').operationScope
  assert.equal((await card()).message,'本地修复已允许 · 发布已禁止')
  await deliver(f,0)
  assert.ok(guard(f,1,'deploy'))
  await deliver(f,1)
  await f.restart()
  assert.equal((await card()).actions.publish,'deny')
  assert.equal((await view(f)).tasks[2].status,'cancelled')
  assert.equal(f.calls.length,2)
})
