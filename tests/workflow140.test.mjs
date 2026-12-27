import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {fixture} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {sessionActivity,pendingActivity} from '../plugin/session-activity.js'
import {AGENT_PRESET_PREFIX} from '../plugin/state.js'
import {clauseVerdicts,optional,purpose} from '../plugin/workflow-evidence.js'

const first={id:'a',member:'甲',phase:'A',task:'核对订单号及订单导出字段',after:[]}
const build={id:'b',member:'乙',phase:'B',task:'开发订单导出',after:['a']}
const verify={id:'c',member:'甲',phase:'C',task:'核验订单导出字段是否正确',after:['b']}
const consume={id:'d',member:'乙',phase:'D',task:'用订单支付渠道列计算每个渠道的成交金额',after:['b']}
const amendment='订单号保留前导零，同时加一列支付渠道。'
const one='变更#1.1 | 通过 | 导出样本为 00123'
const pass=one+'\n变更#1.2 | 通过 | 导出样本含微信和支付宝渠道'
const missed=one+'\n变更#1.2 | 未验证 | 缺少支付样本'
const fail=one+'\n变更#1.2 | 未通过 | 导出缺少支付渠道整列'
async function plan(t,tail=[],manual=false,request='请先核对订单号，再开发订单导出。'){
  const f=fixture(t)
  const info=()=>f.room.sessionInfo('main')
  const post=(id,text)=>{
    f.user(id,text)
    const m=f.events.at(-1).data
    return observeTeamInput(f.room.group,f.main.session,m,{warn:assert.fail})
  }
  post('ask',request)
  const draft=await f.call('group_plan',{op:'draft',draftOnly:manual,goal:'实现订单导出',tasks:[first,build,...tail]})
  await f.end('已安排')
  const scope={session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true}
  const act=(op,p)=>f.room.group.workflow.act({...scope,op,...p})
  if(manual)await act('confirm',{...draft,stepwise:true})
  const read=async()=>(await info()).workflows.find(w=>w.id===draft.id)
  const amend=async(id='edit',text=amendment)=>{post(id,text);await f.end('已收到')}
  const deliver=async(index,text)=>{await f.deliver((await read()).tasks[index],text);await tick()}
  const wake=()=>f.room.group.workflow.wake('main')
  await f.pending(1)
  return {f,info,read,act,amend,wake,deliver}
}

test('140 an exact, admitted side step receives the latest update once, a queued reminder is not a receipt',async t=>{
  const {f,read,deliver,amend,wake}=await plan(t)
  await deliver(0,'订单号字段')
  await f.pending(2)
  await amend()
  await wake()
  await wake()
  const old=await read()
  assert.equal(old.requirements.changeImpact[1].notice,'queued')
  assert.equal(old.requirements.changes[0].receivedBy,undefined)
  const {task,member,request,branch,signal}=f.calls[1]
  const events=[{type:'user/message',seq:1,data:{id:'req',source:{kind:'user',rpcId:'wrong'},content:[]}}]
  const agent={status:'running',session:{id:branch,header:{id:branch,cwd:f.path,origin:'side',parentSession:'main',
    agentPreset:AGENT_PRESET_PREFIX+member.id},snapshotEvents:()=>events},ctx:{tools:{register:()=>()=>{}}}}
  f.ctx.agents.set(branch,agent)
  const dispose=f.room.group.install(agent,{task,request,signal})
  const step=(kind='enter')=>f.room.group.mail.inject({agent,signal,messages:[]},{kind,messages:[]}).messages
  assert.equal(step().length,0)
  events[0].data.source.rpcId=request
  assert.equal(step('reject').length,0)
  assert.equal((await read()).requirements.changes[0].receivedBy,undefined)
  assert.match(step()[0].content[0].text,/前导零.*支付渠道/s)
  assert.equal(step().length,0)
  assert.deepEqual((await read()).requirements.changes[0].receivedBy,[task.run])
  dispose()
  await deliver(1,pass)
  assert.equal(f.calls.length,2)
  assert.equal((await read()).state,'done')
})

test('140 missed last step keeps the old output, revises only the affected node once and survives restart',async t=>{
  const {f,read,deliver,amend,wake}=await plan(t)
  await deliver(0,'字段是订单号')
  const before=await read()
  await amend()
  await deliver(1,'只导出了订单号。')
  await f.pending(3)
  const next=await read()
  assert.equal(next.state,'active')
  assert.equal(next.tasks[0].run,before.tasks[0].run)
  assert.notEqual(next.tasks[1].run,before.tasks[1].run)
  assert.equal(next.tasks[1].versions[0].excerpt,'只导出了订单号。')
  assert.deepEqual(next.requirements.changes[0].receivedBy,[next.tasks[1].run])
  assert.match(f.calls[2].prompt,/前导零.*支付渠道/s)
  await deliver(1,pass)
  await f.restart()
  await f.room.group.workflow.recover()
  await wake()
  assert.equal((await read()).state,'done')
  assert.equal(f.calls.length,3)
})

for(const [status,reply] of [['未验证',missed],['未逐项说明',one],['未验证',one+'\n变更#1.2 | 通过 | 未做任何测试，无法核实']])
  test('140 '+status+' cannot complete a workflow, consume the result or create an approval for the user · '+reply.slice(-6),async t=>{
    const {f,info,read,amend,deliver,wake}=await plan(t,[consume])
    await amend()
    await deliver(0,'订单号字段')
    await deliver(1,reply)
    await f.restart()
    await f.room.group.workflow.recover()
    await wake()
    const w=await read()
    assert.equal(w.state,'active')
    assert.equal(w.tasks[1].status,'done')
    assert.equal(w.progress.reports.at(-1).state,status)
    assert.equal(w.tasks[2].run,undefined)
    assert.equal(pendingActivity(await info()).pending,0)
    assert.equal(sessionActivity(f.room,['main']).entries[0].state,'waiting')
    assert.equal(f.calls.length,2)
  })

test('140 verification may fill missing evidence, actual consumption waits for the verifier',async t=>{
  const {f,read,amend,deliver}=await plan(t,[verify,consume])
  await amend()
  await deliver(0,'订单号字段')
  await deliver(1,missed)
  await f.pending(3)
  const waiting=await read()
  assert.ok(waiting.tasks[2].run)
  assert.equal(waiting.tasks[3].run,undefined)
  await deliver(2,pass)
  await f.pending(4)
  const latest=await read()
  assert.ok(latest.tasks[3].run)
  assert.equal(latest.progress.blocked,false)
  await deliver(3,'微信渠道合计 100 元。')
  assert.equal((await read()).state,'done')
})

test('140 a defect from verification reopens the original developer and verification once, never the consumer',async t=>{
  const {f,read,amend,deliver,wake}=await plan(t,[verify,{...consume,after:['c']}])
  await amend()
  await deliver(0,'订单号字段')
  await deliver(1,pass)
  await deliver(2,fail)
  await f.pending(4)
  const rework=await read()
  assert.equal(rework.tasks[1].versions.length,2)
  assert.equal(rework.tasks[2].run,undefined)
  assert.equal(rework.tasks[3].run,undefined)
  await deliver(1,pass)
  await f.pending(5)
  await deliver(2,fail)
  await wake()
  await wake()
  assert.equal(f.calls.length,5)
  assert.equal((await read()).progress.issues.at(-1).state,'未通过')
  assert.equal((await read()).state,'active')
})

test('140 read-only owner review can reuse only literal evidence for a missing line and cannot forge a receipt',async t=>{
  const {f,read,deliver,amend,wake}=await plan(t)
  await deliver(0,'字段是订单号')
  await amend()
  let calls=0
  f.ctx.llm={async *stream(p){
    calls++
    assert.equal(p.tools,undefined)
    assert.match(p.messages[0].content[0].text,/前导零.*支付渠道/s)
    yield {type:'text-delta',text:JSON.stringify({items:[{id:'1.1',quote:'订单号保留了 00123'}, {id:'1.2',quote:'支付渠道为微信'}]})}
    yield {type:'usage',usage:{totalTokens:50}}
    yield {type:'finish',reason:{kind:'stop'}}
  }}
  await deliver(1,'订单号保留了 00123，支付渠道为微信。')
  await tick()
  await wake()
  const w=await read()
  assert.equal(w.state,'done')
  assert.equal(w.progress.resolved.length,2)
  assert.equal(w.requirements.changes[0].receivedBy,undefined)
  assert.equal(f.calls.length,2)
  assert.equal(calls,1)
  await f.restart()
  assert.equal((await read()).state,'done')
  assert.equal(calls,1)
})

test('140 explicit defects, malformed rows, quoted examples and contradicted passes remain separate',()=>{
  const verdicts=clauseVerdicts([one,one,'> 变更#1.2 | 通过 | 样本正确','~~~','变更#1.3 | 通过 | 例子','~~~',
    '变更#1.4 | 未通过 | 缺少渠道','变更#1.5 | 通过 | 尚未执行测试','变更#1.6 | 通过 | 无'].join('\n'))
  assert.deepEqual(Array.from(verdicts.values(),v=>v.state),['需核对','未通过','未验证','未验证'])
  assert.equal(optional('新增支付渠道列（可选）'),true)
  assert.equal(optional('必须增加支付渠道选项'),false)
  assert.equal(purpose({kind:'verify',task:'核对后发布到生产环境'}),'consume')
  assert.equal(purpose({kind:'verify',task:'核对后计算金额'}),'consume')
})
test('142 amended export survives a late reply, a separate inquiry, restart and failed verification before production',async t=>{
  const release={id:'p',member:'乙',phase:'P',task:'发布订单导出到生产环境',after:['c']}
  const {f,read,amend,deliver,info,wake}=await plan(t,[{...verify,task:'在测试环境核验订单导出字段是否正确'},release],false,
    '排查并修复订单导出，发布到生产环境前先让我确认一下。')
  await amend('range','本次导出只能导出最近90天的订单。')
  await deliver(0,'已核对订单号。')
  await f.pending(2)
  assert.match(f.calls[1].prompt,/90天/)
  await amend('revise','将订单导出时间范围从90天改成30天，同时加一列支付渠道，只有管理员能看，普通用户隐藏。')
  await amend('other','新问题：库存报表增加商品编号。')
  await deliver(1,'旧版只导出90天的订单。')
  const before=await read()
  assert.ok(!before.tasks[3].run)
  assert.equal(before.state,'active')
  const safe='变更#2.1 | 通过 | 30天以前的订单未返回\n变更#2.2 | 通过 | 管理员有渠道列，普通账号无该列'
  const failed='变更#2.1 | 通过 | 仅最近30天有记录\n变更#2.2 | 未通过 | 普通账号仍能看到渠道列'
  // Verification is allowed to assess the old artifact, never to consume
  // it for deployment or to turn a missing receipt into an approval.
  await f.pending(3)
  assert.match(f.calls[2].prompt,/30天.*支付渠道.*管理员/s)
  assert.doesNotMatch(f.calls[2].prompt,/库存报表|商品编号/)
  if((await read()).tasks[1].run!==f.calls[1].task.run){
    await deliver(1,safe)
    await f.pending(4)
  }
  await deliver(2,failed)
  const after=await read()
  assert.equal(after.tasks[3].run,undefined)
  assert.equal(after.state,'active')
  assert.equal(pendingActivity(await info()).pending,0)
  assert.ok(after.tasks[1].versions.length>1)
  const repaired=after.tasks[1].run
  assert.notEqual(repaired,f.calls[1].task.run)
  await deliver(1,safe)
  await wake()
  await deliver(2,safe)
  await f.restart()
  await f.room.group.workflow.recover()
  await wake()
  const final=await read()
  assert.equal(final.tasks[1].run,repaired)
  assert.equal(final.tasks[3].run,undefined)
  assert.equal(final.progress.blocked,false,JSON.stringify(final.progress))
  assert.match(final.tasks[3].reason,/确认|批准|授权/)
  assert.deepEqual(final.requirements.current.map(c=>c.seq),[2])
  assert.equal(final.requirements.changes.length,2)
  assert.equal(f.calls.filter(m=>/库存报表|商品编号/.test(m.prompt)).length,0)
})
