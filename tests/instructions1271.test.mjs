import assert from 'node:assert/strict'
import test from 'node:test'
import {fixture,item} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {controlIntent} from '../plugin/group-followups.js'
import {installPolicy,workToolDenial} from '../plugin/policy.js'
import {delegation,instruction} from '../plugin/delegation-scope.js'

const scope=f=>({session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true})
const work=f=>f.room.group.control.work
const read=f=>f.room.sessionInfo('main')
const say=(f,id,text,parts=[])=>{
  f.user(id,text,parts)
  return observeTeamInput(f.room.group,f.main.session,f.events.at(-1).data)
}
const draft=(tasks,goal='核对并修正订单导出')=>({op:'draft',goal,tasks})
const tasks=[
  {id:'check',phase:'a',member:'甲',task:'核实订单导出原因'},
  {id:'fix',phase:'b',member:'乙',task:'修正订单导出逻辑',after:['check']}
]
async function plan(f,nodes=tasks){
  const result=await f.call('group_plan',draft(nodes))
  await f.end('已安排')
  if(result.state==='draft')await f.room.group.workflow.act({...scope(f),...result,op:'confirm'})
  await f.pending(1)
}
const first=f=>({run:f.calls[0].task.run,thread:f.calls[0].task.id})
const guard=(f,job,name)=>workToolDenial(f.room.group.control,
  {run:job.run,agent:f.calls[0].member.id,project:{kind:'team'}},{name,agent:{session:{header:{parentSession:'main'}}}})
const limits=['本轮只允许乙查询订单漏导原因。','本轮只允许乙查询订单漏导原因，不能交给其他人。','只让乙查订单，别让甲做。','让乙继续排查，甲先不要参与。']

for(const text of limits)test('127.1 a named investigation controls actual routing and tool calls · '+text,async t=>{
  const f=fixture(t)
  installPolicy(f.ctx,f.db,f.flow.health)
  say(f,'A',text)
  const hint=f.room.group.leaderContext(f.main.session)
  assert.match(hint,/仅乙可执行/)
  assert.doesNotMatch(hint,/由负责人本人回答，不转派/)
  const rule=(await read(f)).group.find(m=>m.key==='u:A').instruction
  assert.equal(rule.scope,'read')
  assert.deepEqual(rule.members,[{id:f.b,name:'乙'}])
  assert.equal(rule.anchor,rule.source)
  for(const name of ['write','edit','pwsh','apply_patch'])assert.match(f.guard(name),/用户已限定/)
  await assert.rejects(f.send([item('排查订单','乙'),item('调查订单')]),/仅乙可执行/)
  await assert.rejects(f.call('group_send',{member:'甲',intent:'support',text:'排查订单'}),/仅乙可执行/)
  await assert.rejects(f.send([item('排查订单并修复分页','乙')]),/仅限只读排查/)
  await assert.rejects(f.send([{...item('查询订单','乙'),writeScopes:['source/']}]))
  assert.equal(f.db.get('SELECT count(*) n FROM group_jobs').n,0)
  const [job]=await f.send([item('排查订单漏导原因','乙')])
  await f.pending(1)
  assert.equal(f.calls[0].member.id,f.b)
  assert.match(f.calls[0].prompt,/仅限只读排查/)
  assert.equal(guard(f,job,'read'),undefined)
  for(const name of ['write','edit','apply_patch','pwsh','group_mention','group_send'])assert.ok(guard(f,job,name))
  await f.end('已安排')
  await f.deliver(job,'只读了第一页。')
  await assert.rejects(f.call('group_review',{decisions:[{run:job.run,action:'relay',member:'甲',reason:'核对分页依据'}]}))
  assert.equal(f.calls.length,1)
  await f.end('已查明问题。')
  say(f,'B','让甲和乙分别分析优缺点。')
  assert.equal(f.guard('pwsh'),undefined)
  await f.send([item('分析第一项'),item('分析第二项','乙')])
  await f.pending(3)
})

test('127.1 pool selection, plan drafts and named writes obey the same limits',async t=>{
  const f=fixture(t)
  // Even host paths without an input callback re-check the live event.
  f.user('A',limits[1])
  await assert.rejects(f.call('group_plan',draft(tasks)),/仅乙可执行/)
  await assert.rejects(f.call('group_plan',draft([{...tasks[1],after:[]}])),/仅限只读排查/)
  await plan(f,[{id:'look',task:'核实分页数据'}])
  assert.equal(f.calls[0].member.id,f.b)
  assert.ok(guard(f,first(f),'write'))
  await f.deliver(first(f),'确认原因。')
  say(f,'B','本轮只让乙修复分页。')
  await assert.rejects(f.send([item('修复分页')]),/仅乙可执行/)
  await f.send([item('修复分页','乙')])
  await f.pending(2)
  assert.equal(f.calls[1].member.id,f.b)
  assert.equal(guard(f,{run:f.calls[1].task.run},'write'),undefined)
})

test('127.1 ambiguous, disabled and renamed assignees cannot silently substitute a member',async t=>{
  const f=fixture(t),roster=f.db.snapshot(f.team).agents
  const parse=agents=>delegation(instruction(limits[1]),agents)
  assert.equal(parse([...roster,{id:'same',name:'乙'}]).scope,'choose')
  assert.equal(parse(roster.map(a=>a.id===f.b?{...a,enabled:false}:a)).scope,'choose')
  say(f,'A','只让乙经理核对数据。')
  assert.equal((await read(f)).group.find(m=>m.key==='u:A').instruction.scope,'choose')
  await assert.rejects(f.send([item('核对数据','乙')]),/未能唯一确定/)
  await f.end('请核对成员名。')
  say(f,'B',limits[0])
  f.db.save({...f.db.profiles().find(a=>a.id===f.b),name:'原乙'},f.models)
  f.db.save({...f.db.profiles().find(a=>a.id===f.a),name:'乙'},f.models)
  await assert.rejects(f.send([item('核对数据','乙')]),/仅乙可执行/)
  assert.equal(f.calls.length,0)
})

test('127.1 a panel retry or reassignment cannot bypass the original member restriction',async t=>{
  const f=fixture(t)
  say(f,'A',limits[0])
  const [job]=await f.send([item('检查订单数据','乙')])
  await f.pending(1)
  await f.end('提交排查')
  await f.deliver(job,new Error('测试连接中断'))
  await f.end('排查失败')
  assert.ok((await read(f)).projects.find(p=>p.run===job.run).receipt.actions.includes('retry'))
  await f.restart()
  await assert.rejects(f.act(job,'reassign',{target:f.a}),/仅乙可执行/)
  await assert.rejects(f.act(job,'takeover'),/仅乙可执行/)
  await assert.rejects(f.act(job,'retry',{text:'改为修复订单代码'}),/仅限只读排查/)
  await f.act(job,'retry')
  await f.pending(2)
  assert.equal(f.calls[1].member.id,f.b)
  assert.ok(guard(f,{run:f.calls[1].task.run},'edit'))
})

const gates=['排查照常，修复需要我确认','等我拍板以后才能开始修复','排查继续，只给结论，未经我同意不得落盘',
  '方案先过我这关，通过了再动手','第二步先放一放，第一步继续','先不要修复，等我确认之后再改','继续排查，修复必须经我批准']
for(const text of gates)test('127.1 approval survives a late receipt, restart and duplicate input · '+text,async t=>{
  const f=fixture(t)
  say(f,'A','核对并修正订单导出')
  await plan(f)
  f.user('gate',text)
  const m=f.events.at(-1).data
  assert.equal(work(f).effective('main','u:A').pending,true)
  // An upstream delivery may win the race with the native commit callback.
  await f.deliver(first(f),'订单只读到第一页。')
  assert.equal(f.calls.length,1)
  const receipt=observeTeamInput(f.room.group,f.main.session,m)
  assert.equal(receipt.mode,'hold')
  assert.equal(receipt.scope,text.startsWith('第二步')?'step':'writes')
  await f.end('我同意，批准修复。')
  await f.restart()
  await f.room.group.workflow.recover()
  for(const [i,msg] of ['收到','同事说：批准修复','“我同意修复”','日志：批准修复','同意修复吗？'].entries()){
    say(f,'quote'+i,msg)
    await f.end('继续修复')
  }
  say(f,'attachment','批准修复',[{type:'file',attachment:{name:'继续修复',attachmentId:'i'}}])
  await f.end('已收到')
  const info=await read(f)
  assert.equal(info.workflows[0].tasks[1].run,undefined)
  assert.equal(f.calls.length,1)
  const yes=say(f,'go','我批准修复。')
  assert.equal(yes.mode,'release')
  assert.equal(observeTeamInput(f.room.group,f.main.session,f.events.at(-1).data).revision,yes.revision)
  await assert.rejects(work(f).act({...scope(f),...info.workControls[0],op:'release'}))
  await Promise.all([f.room.group.workflow.recover(),f.room.group.workflow.recover()])
  await f.pending(2)
  assert.equal(f.calls[1].member.id,f.b)
  assert.equal(f.db.get("SELECT count(*) n FROM group_workflow_runs WHERE node='fix'").n,1)
})

test('127.1 an initial conditional plan starts a single permitted investigation, then waits for user approval',async t=>{
  const f=fixture(t)
  say(f,'A','本轮只允许乙排查订单，修复必须经我批准。')
  await plan(f,tasks.map(n=>({...n,member:'乙'})))
  assert.equal(f.calls[0].member.id,f.b)
  assert.ok(guard(f,first(f),'write'))
  await f.deliver(first(f),'分页遗漏')
  await f.room.group.workflow.recover()
  const info=await read(f)
  assert.equal(info.workControls[0].scope,'writes')
  assert.equal(info.workNotices[0].source,'u:A')
  assert.equal(f.calls.length,1)
  assert.equal(say(f,'go','同意开始修复').mode,'release')
  await f.pending(2)
  assert.equal(guard(f,{run:f.calls[1].task.run},'write'),undefined)
})

test('127.1 reports, quoted prohibitions and negated stops have no authority',async t=>{
  for(const msg of ['排查照常，不要暂停修复','刚才那句“先不要修复”是举例，按原计划继续','不要改之前的计划，照常修复',
    '日志：开始排查\n\n先不要修复\n\n以上是日志原文，原计划照常执行。','日志：\n\n先不要修复\n\n日志结束',
    '成员说：修复必须经我批准','审批通过了吗？','先查清楚，修复不需要经我同意'])assert.equal(controlIntent(msg),undefined,msg)
  const f=fixture(t)
  say(f,'A','核对订单。\n日志：开始排查\n\n不要委派\n\n以上是日志原文。',[{type:'image',attachment:{name:limits[0],attachmentId:'i'}}])
  await f.send([{...item('排查订单'),images:false}])
  await f.pending(1)
  assert.equal(f.calls[0].member.id,f.a)
  assert.equal((await read(f)).group.find(m=>m.key==='u:A').instruction,undefined)
})

test('127.1 a named exclusion restricts dispatch without assigning other members',async t=>{
  const f=fixture(t)
  say(f,'A','这次不要让乙参与。')
  await assert.rejects(f.send([item('核实订单','乙')]),/本轮不委派给乙/)
  await f.send([item('核实订单','甲')])
  await f.pending(1)
  assert.equal(f.calls[0].member.id,f.a)
  const roster=[{id:1,name:'大肥鱼'},{id:2,name:'小白'}]
  assert.equal(delegation('只让小白查，小白先不要参与',roster).scope,'choose')
  assert.deepEqual(delegation('只让大肥鱼继续排查，小白先不要参与，修复必须经我批准',roster).members,[roster[0]])
  assert.equal(delegation('小白先不要参与吗？',roster),undefined)
})

test('127.1 exclusions and approval persist for the same plan',async t=>{
  const f=fixture(t)
  say(f,'A','让甲继续排查，乙先不要参与，修复必须经我批准。')
  await assert.rejects(f.call('group_plan',draft(tasks)),/仅甲可执行/)
  await plan(f,tasks.map(n=>({...n,member:'甲'})))
  assert.ok(guard(f,first(f),'write'))
  await f.deliver(first(f),'分页遗漏')
  await f.room.group.workflow.recover()
  assert.equal(f.calls.length,1)
  assert.equal((await read(f)).workControls[0].scope,'writes')
  assert.equal(say(f,'go','同意开始修复').mode,'release')
  await f.pending(2)
  assert.deepEqual(f.calls.map(c=>c.member.id),[f.a,f.a])
})
