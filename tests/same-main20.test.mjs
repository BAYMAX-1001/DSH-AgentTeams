import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {fixture} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {installPolicy} from '../plugin/policy.js'
import {planContinuations144,continueAction144} from '../frontend/composer/continue-plan.mjs'

const file='src/orders.txt',base='first=old\nlast=old\n'
const goal='更新订单',task='修改 '+file
const job=({task})=>({run:task.run,thread:task.id})
const act=(f,args)=>f.room.group.workflow.act({...args,session:'main',team:f.team,
  bindingId:f.room.workspace.route('main').bindingId,confirmed:true})
const propose=(f,member,scope=file)=>f.call('group_plan',{op:'draft',goal,
  tasks:[{id:'A',member,task,writeScopes:[scope]}]})
function say(f,id,text){
  f.user(id,text)
  const message=f.events.at(-1).data
  // Include the host's input hook. Calling the tool alone skips the decision
  // between a new request and an amendment to the current plan.
  observeTeamInput(f.room.group,f.main.session,message,{warn:assert.fail})
}
async function reopen(f){
  await f.restart()
  installPolicy(f.ctx,f.db,f.flow.health)
  await f.room.group.plan.recover()
}
async function edit(f,index,key){
  const run=job(f.calls[index]),actor=f.agent(run)
  await f.ok(actor,'read')
  await f.ok(actor,'edit',{old_string:key+'=old',new_string:key+'=new'})
  assert.equal((await f.deliver(run,'已修改 '+key)).status,'done')
}
for(const member of ['甲','乙'])for(const mode of ['done','running','stepwise','restart'])
test('20 separate plans in one main session use the same title, node and file · '+mode+' '+member,hostOptions,async t=>{
  const f=await mergeHost(t,{file,base})
  const scope=mode==='running'?'src':file
  await f.end('已核对订单。')
  say(f,'one','创建一个计划，让甲'+task+' 的 first。'+(mode==='stepwise'?'每步都要我验收。':''))
  const first=await propose(f,'甲',scope)
  await f.pending(1)
  if(mode==='restart'){
    const {host}=await import('./compaction-host.mjs')
    const lead=await host(t,{initial:f.events.at(-1).data})
    assert.ok(await lead.compact())
    f.events.push(...lead.session.snapshotEvents().slice(2))
  }
  await f.end('已安排第一项。')
  if(mode!=='running')await edit(f,0,'first')
  if(mode==='restart')await reopen(f)
  const flow=f.room.group.workflow
  assert.equal(flow.read(first.id).state,mode==='running'?'active':'done')
  const title=mode==='restart'?'创建第二个计划':mode==='stepwise'?'请另建一个新计划':'再创建一个计划'
  say(f,'two',title+'，让'+member+task+' 的 last。')
  assert.doesNotMatch(f.room.group.leaderContext(f.main.session),/当前计划保持原范围|本轮属于正在跟进/)
  const second=await propose(f,member,scope)
  assert.notEqual(first.id,second.id)
  assert.deepEqual([first,second].map(p=>flow.read(p.id).anchor),['u:one','u:two'])
  assert.equal(f.db.get('SELECT count(*) n FROM group_stage_changes').n,0)
  assert.equal(f.db.get('SELECT count(*) n FROM group_step_questions').n,0)
  await assert.rejects(propose(f,member,scope),/已有计划/)
  if(mode==='running'){
    assert.equal(f.calls.length,1)
    const wait=f.db.get('SELECT reason FROM group_workflow_wait WHERE workflow=?',second.id)
    assert.match(wait.reason,member==='甲'?/指定成员空闲/:/并行修改/)
    await edit(f,0,'first')
  }
  await f.pending(2)
  assert.equal(f.calls[1].member.name,member)
  await edit(f,1,'last')
  assert.equal(f.text(),'first=new\nlast=new\n')
  assert.equal(new Set(f.calls.map(c=>c.task.run)).size,2)
  for(const plan of [first,second]){
    assert.equal(flow.read(plan.id).state,'done')
    assert.equal(flow.runs(plan.id).length,1)
  }
})

test('20 two running plans read the same file before editing adjacent lines concurrently',hostOptions,async t=>{
  const f=await mergeHost(t,{file,base})
  const first=await propose(f,'甲')
  await f.pending(1)
  await f.end('已安排第一项。')
  say(f,'two','再创建一个计划派发乙'+task+' 的 last。')
  const next=await propose(f,'乙')
  await f.pending(2)
  const jobs=f.calls.map(job),actors=jobs.map(f.agent)
  await Promise.all(actors.map(actor=>f.ok(actor,'read')))
  assert.equal(f.text(),base)
  await Promise.all(['first','last'].map((key,i)=>f.ok(actors[i],'edit',{old_string:key+'=old',new_string:key+'=new'})))
  assert.equal(f.text(),'first=new\nlast=new\n')
  for(const [i,plan] of [first,next].entries()){
    assert.equal((await f.deliver(jobs[i],i?'已改末行':'已改首行')).status,'done')
    assert.equal(f.room.group.workflow.read(plan.id).state,'done')
  }
  assert.equal(f.calls.length,2)
  assert.equal(f.db.get('SELECT count(*) n FROM group_merge_conflicts').n,0)
})

test('20 an interrupted owner is reviewed explicitly and never replayed by the new plan',hostOptions,async t=>{
  const f=await mergeHost(t,{file,base})
  await propose(f,'甲')
  await f.pending(1)
  const old=job(f.calls[0])
  await f.ok(f.agent(old),'read')
  await f.end('已安排。')
  await reopen(f)
  assert.equal(f.db.detail(old.thread).status,'interrupted')
  say(f,'two','再创建一个计划，让乙'+task+'。')
  const next=await propose(f,'乙')
  const choice=planContinuations144(await f.room.sessionInfo('main')).find(c=>c.w.id===next.id)
  assert.equal(choice?.kind,'pending')
  assert.match(choice.w.tasks[0].reason,/已中断/)
  assert.equal(f.calls.length,1)
  const command=continueAction144(choice).body
  await act(f,command)
  await f.pending(2)
  await assert.rejects(act(f,command))
  await edit(f,1,'last')
  assert.equal(f.text(),'first=old\nlast=new\n')
  assert.equal(f.db.detail(old.thread).status,'interrupted')
  assert.equal(f.calls.filter(c=>c.task.run===old.run).length,1)
})

for(const autoPlan of [true,false])
test('20 an independent plan still respects preview and planning defaults · '+autoPlan,async t=>{
  const f=fixture(t)
  say(f,'one','创建一个计划，让甲'+task)
  const first=await propose(f,'甲')
  await f.pending(1)
  await f.end('已安排。')
  const {version}=(await act(f,{op:'list'})).policy
  await act(f,{op:'settings',mode:'direct',autoPlan,version})
  say(f,'two','创建第二个计划，让乙'+task+(autoPlan?'，执行前先征得我的同意。':'。'))
  const next=await propose(f,'乙')
  assert.equal(next.state,'draft')
  assert.equal(f.room.group.workflow.runs(next.id).length,0)
  assert.equal(f.room.group.workflow.runs(first.id).length,1)
  assert.equal(f.calls.length,1)
  await act(f,{...next,op:'confirm'})
  await f.deliver(job(f.calls[0]),'已核对。')
  await f.pending(2)
  assert.equal(f.calls[1].member.name,'乙')
})

for(const prefix of ['当前计划','不要再创建一个计划，当前计划','“再创建一个计划”是示例。当前计划'])
test('20 amendments stay on the original plan · '+prefix,async t=>{
  const f=fixture(t)
  say(f,'one','创建一个计划，让甲'+task)
  const first=await propose(f,'甲')
  await f.pending(1)
  await f.end('已安排。')
  say(f,'two',prefix+'补充要求，'+task+' 的 last。')
  await assert.rejects(propose(f,'乙'),/变更已登记到原计划/)
  assert.equal(f.db.get('SELECT workflow FROM group_workflow_turns WHERE source=?','u:two').workflow,first.id)
  assert.equal(f.calls.length,1)
})
