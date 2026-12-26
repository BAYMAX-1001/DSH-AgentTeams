import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item,parse} from './dispatch-fixture.mjs'

const order='排查订单导出数据缺失的问题，找到原因后修复并测试'
const ack='明白，记下来了。'
const intent={kind:'repair',goal:'查清导出缺行',scope:['订单导出'],prohibitions:[],acceptance:['数量一致'],next:['修复','验证']}
function profile(f,id,changes){
  f.db.save({...f.db.profiles().find(p=>p.id===id),...changes},f.models)
}
function setup(t){
  const f=fixture(t)
  profile(f,f.b,{policy:'read'})
  return f
}
const original=async f=>(await f.room.sessionInfo('main')).group.find(m=>m.key==='u:A')
const review=(f,r)=>f.call('group_review',{decisions:[{run:r.run,action:'accept',reason:'已复现并核实实际分页数量'}]})

test('an acknowledgement without a tool dispatch starts read-only diagnosis exactly once and follows the verified receipt',async t=>{
  const f=setup(t)
  f.user('A',order)
  await f.call('group_intent',intent)
  assert.equal(f.calls.length,0)
  await f.end(ack)
  await f.pending(1)
  f.dispatch.idle(f.main)
  const {scheduler,intent:spec}=await original(f)
  assert.equal(spec.origin,'leader')
  assert.equal(scheduler.state,'started')
  assert.equal(scheduler.run,f.calls[0].task.run)
  assert.equal(f.calls[0].member.id,f.a)
  assert.match(f.calls[0].prompt,/仅只读排查/)
  assert.equal(f.calls.length,1)
  await f.deliver({run:scheduler.run,thread:f.calls[0].task.id},'验收1：通过 | 只导出了第一页，预期 138 条，实际 100 条')
  const r=parse(f.notices.at(-1)).results[0]
  assert.equal(r.run,scheduler.run)
  await review(f,r)
  await f.end('已定位分页问题，继续修复。')
  await f.pending(2)
  assert.equal(f.calls[1].member.id,f.a)
  assert.match(f.calls[1].prompt,/针对原排查问题执行修复/)
  assert.equal((await original(f)).leaderPlan.stage,'repair')
})
test('multiple eligible workers require a choice unless a single developer has a clear duty',async t=>{
  const f=fixture(t)
  f.user('A',order)
  await f.end(ack)
  assert.match((await original(f)).scheduler.reason,/指定/)
  assert.equal(f.calls.length,0)
  profile(f,f.team,{members:[{id:f.leader},{id:f.a,duty:'后端开发'},{id:f.b,duty:'检查文档'}]})
  f.user('B',order)
  await f.end(ack)
  await f.pending(1)
  assert.equal(f.calls[0].member.id,f.a)
})
test('a rule-only claim works without AI tools and a normal dispatch is never repeated',async t=>{
  const f=setup(t)
  f.user('A',order)
  await f.end(ack)
  assert.equal((await original(f)).intent.origin,'rule')
  await f.pending(1)
  f.user('B',order)
  await f.send([item('只读排查')])
  await f.end(ack)
  await f.pending(2)
  assert.equal(f.calls.length,2)
  assert.equal(f.db.all('SELECT * FROM group_schedules').length,1)
})
test('no automatic execution from model paraphrase, refusals, unclear acknowledgements or aborted turns',async t=>{
  const f=setup(t)
  f.user('Q','分析导出原因，暂时不要修复')
  await f.call('group_intent',intent)
  await f.end(ack)
  for(const [id,text] of ['先等等，请你确认。','好的，暂时不要排查','无法访问项目','已找到，原因是分页。','需要更多资料','好的？',''].entries()){
    f.user('T'+id,order)
    await f.end(text)
  }
  f.user('U',order)
  await f.end(ack,{kind:'aborted',reason:{kind:'user'}})
  f.user('V',order)
  f.user('W','算了，先暂停')
  await f.end(ack)
  f.user('X',order)
  f.log('assistant/message',{message:{content:[{type:'tool-call',name:'edit'}]}})
  await f.end(ack)
  f.user('Y',order)
  await f.call('group_intent',{...intent,question:'要处理哪些订单？'})
  await f.end(ack)
  assert.equal(f.calls.length,0)
})
for(const [mode,autoPlan] of [['confirm',true],['direct',false]]){
  test('never bypass session policy '+mode+' / '+autoPlan,async t=>{
    const f=setup(t)
    const {workflow}=f.room.group,snap=f.db.snapshot(f.team),binding=f.room.workspace.route('main').bindingId
    workflow.setPolicy('main',binding,snap,{...workflow.policy('main',binding,snap),mode,autoPlan})
    f.user('A',order)
    await f.end(ack)
    assert.equal(f.calls.length,0)
  })
}
test('a pending clarification or a cancellation prevents late delegation and automatic planning',async t=>{
  const f=setup(t)
  f.user('A','只讨论订单分页，不要修改')
  await f.call('group_intent',{...intent,kind:'unclear',question:'只需要排查吗？'})
  await assert.rejects(f.send([item('修改分页')]),/确认/)
  await assert.rejects(f.call('group_plan',{op:'draft',goal:'修改分页',tasks:[{id:'one',member:'甲',task:'处理分页'}]}),/确认/)
  await f.room.group.intents.act({session:'main',bindingId:f.room.workspace.route('main').bindingId,
    team:f.team,source:'u:A',op:'cancel',confirmed:true})
  await assert.rejects(f.send([item('再次修改')]),/撤回/)
  await f.end(ack)
  assert.equal(f.calls.length,0)
})
test('a genuine assignment supersedes a passive note and cannot be withdrawn via the note control',async t=>{
  const f=setup(t)
  f.user('A','查一下订单分页')
  await f.call('group_intent',{...intent,kind:'investigate',next:['排查原因']})
  assert.equal((await original(f)).intent.state,'recorded')
  await f.send([item('检查分页条件')])
  await f.pending(1)
  assert.equal((await original(f)).intent.state,'started')
  await assert.rejects(f.room.group.intents.act({session:'main',bindingId:f.room.workspace.route('main').bindingId,
    team:f.team,source:'u:A',op:'cancel',confirmed:true}))
})
test('the real reservation and its schedule survive restart without replaying a second diagnosis',async t=>{
  const f=setup(t)
  f.user('A',order)
  await f.end(ack)
  await f.pending(1)
  const job=f.calls[0].task
  await f.deliver({run:job.run,thread:job.id},'没有复现，等待新的样本。')
  await f.end('需要补充样本。')
  await f.restart()
  f.dispatch.idle(f.main)
  assert.equal((await original(f)).scheduler.run,job.run)
  assert.equal(f.db.get('SELECT count(*) AS total FROM group_jobs').total,1)
})
for(const operation of ['cancel','permission','steer','replace','inbox']){
  test('revalidate after waiting for model catalogue: '+operation,async t=>{
    const f=setup(t),catalog=Promise.withResolvers()
    f.room.runtime.catalog=()=>catalog.promise
    f.user('A',order)
    await f.end(ack)
    const {bindingId}=f.room.workspace.route('main')
    assert.equal(f.db.get('SELECT state FROM group_schedules')?.state,'pending')
    if(operation==='cancel')await f.room.group.intents.act({session:'main',bindingId,team:f.team,source:'u:A',op:'cancel',confirmed:true})
    if(operation==='permission')profile(f,f.leader,{allowDelegate:false})
    if(operation==='steer')f.user('B','别动')
    if(operation==='replace')f.events.find(e=>e.type==='user/message').data.content[0].text='其他问题'
    if(operation==='inbox')f.main.inbox.nextTurn.push({id:'B'})
    catalog.resolve(f.models)
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(f.calls.length,0)
    assert.equal(f.db.get('SELECT state FROM group_schedules')?.state,'blocked')
  })
}
