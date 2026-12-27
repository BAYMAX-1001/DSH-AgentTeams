import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {agentPresetId} from '../plugin/presets.js'
import {observeTeamInput} from '../plugin/group-input.js'

const original=async f=>(await f.room.sessionInfo('main')).group.find(m=>m.key==='u:A')
const decide=(f,r,action='rework')=>f.call('group_review',{decisions:[{run:r.run,action,reason:'请重新启动服务并修改订单表'}]})
async function start(t){
  const f=fixture(t)
  f.user('A','订单导出漏了多少笔？')
  const [r]=await f.send([item('核对订单数据')])
  await f.pending(1)
  await f.end('已派发')
  return {f,r}
}
async function missing(t){
  const {f,r}=await start(t)
  await f.deliver(r,'未能查到缺失数量。')
  const notice=f.notices.at(-1)
  assert.deepEqual(notice.source.proofRuns,[r.run])
  assert.match(parse(notice).results[0].decisionHint,/只读补证/)
  await assert.rejects(decide(f,r,'accept'))
  const first=await decide(f,r)
  await f.pending(2)
  assert.deepEqual(await decide(f,r),first)
  assert.equal(f.calls.length,2)
  await f.end('已请原成员补证')
  return {f,r,next:first.receipts[0]}
}
test('a missing measurement may only return to the original member for one read-only lookup',async t=>{
  const {f,next}=await missing(t)
  await f.deliver(next,'核对导出明细，漏掉 42 笔订单。')
  await f.end('漏了 42 笔订单。')
  const m=await original(f)
  assert.ok(m.delivery80?.closed,JSON.stringify(m.delivery80||m.leaderTasks))
  assert.equal(f.calls.length,2)
})
test('an inconclusive lookup cannot trigger a second one, including after restart',async t=>{
  const {f,next}=await missing(t)
  await f.deliver(next,'未能核实。')
  assert.ok(!f.notices.at(-1).source.proofRuns)
  await assert.rejects(decide(f,next))
  await f.end('没有查到原始记录，数量未核实。')
  await f.restart()
  assert.equal(f.calls.length,2)
  assert.ok(!(await original(f)).delivery80?.closed)
})
test('a proof run cannot grant itself a write, shell, or delegation capability',async t=>{
  const {f,next}=await missing(t)
  const {branch,member,prompt}=f.calls[1]
  assert.equal(f.calls[0].member.id,member.id)
  assert.match(prompt,/只读补证/)
  assert.doesNotMatch(prompt,/修改订单表/)
  const session={id:branch,header:{id:branch,origin:'side',parentSession:'main',agentPreset:agentPresetId(member.id)}}
  for(const name of ['write','bash','team_dispatch']){
    assert.ok(f.hooks.guard({agent:{session},name,arguments:{file_path:'deliverables/a.txt',command:'echo 1'}}))
  }
  await f.deliver(next,'仍未查到。')
})
test('a write hold admits the existing investigation report with no permission to act',async t=>{
  const f=fixture(t)
  f.user('A','核对并修正订单导出')
  const plan=await f.call('group_plan',{op:'draft',goal:'核对并修正订单导出',tasks:[
    {id:'find',member:'甲',task:'核实订单导出问题',phase:'a',phaseTitle:'排查'},
    {id:'fix',member:'乙',task:'修正导出逻辑',phase:'b',phaseTitle:'修正',after:['find']}
  ]})
  await f.end('已派发')
  if(plan.state==='draft')await f.room.group.workflow.act({...plan,session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,op:'confirm',confirmed:true})
  await f.pending(1)
  const r=(await f.room.sessionInfo('main')).workflows[0].tasks[0]
  f.user('hold','先别改，等我确认')
  observeTeamInput(f.room.group,f.main.session,f.events.at(-1).data)
  await f.end('已暂停修改')
  await f.deliver(r,'核对导出明细，漏掉 42 笔订单。')
  const info=await f.room.sessionInfo('main'),work=info.workflows[0]
  const report=info.projects.find(p=>p.run===r.run)
  assert.ok(work.held)
  assert.equal(work.tasks[0].status,'done')
  assert.equal(report.receipt.state,'done')
  assert.ok(info.group.some(m=>m.key==='m:'+report.receipt.replySeq&&m.text.includes('42')))
  assert.ok(!work.tasks[1].run)
  assert.equal(f.calls.length,1)
})

test('a mixed batch keeps the verified sibling and rechecks only the identifiable source',async t=>{
  const f=fixture(t)
  f.user('A','1. 说明订单导出缺失数量\n2. 给出建议')
  const [one,two]=await f.send([item('核对 R1'),item('核对 R2','乙')])
  await f.pending(2)
  await f.end('已安排')
  await f.deliver(two,'建议逐页处理。')
  await f.deliver(one,'已处理。')
  const notice=f.notices.at(-1)
  assert.deepEqual(notice.source.proofRuns,[one.run])
  const decisions=[{run:one.run,action:'rework',reason:'缺少数量'},{run:two.run,action:'accept',reason:'已给出建议'}]
  const {receipts}=await f.call('group_review',{decisions})
  assert.equal(receipts.length,1)
  await f.pending(3)
  await f.end('只补查漏单数字。')
  await f.deliver(receipts[0],'漏了 42 笔订单。')
  const payload=parse(f.notices.at(-1))
  assert.equal(payload.priorResults.find(row=>row.run===two.run).result,'建议逐页处理。')
  assert.deepEqual(payload.evidence?.issues||[],[])
  await f.end('1. 漏了 42 笔订单。\n2. 建议逐页处理。')
  const result=await original(f)
  assert.ok(result.delivery80?.automatic,JSON.stringify(result.delivery80||result.leaderTasks))
  assert.equal(f.calls.filter(c=>c.member.id===f.b).length,1)
  assert.equal(f.calls.length,3)
})
