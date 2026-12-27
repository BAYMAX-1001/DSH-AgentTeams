import assert from 'node:assert/strict'
import test from 'node:test'
import {fixture} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {controlIntent} from '../plugin/group-followups.js'

async function scenario(t,manual=false){
  const f=fixture(t)
  const scope={session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true}
  const act=(op,p)=>f.room.group.workflow.act({...scope,op,...p})
  const info=()=>f.room.sessionInfo('main')
  const read=async()=>(await info()).workflows[0]
  const say=(id,text)=>{
    f.user(id,text)
    const input=f.events.at(-1).data
    observeTeamInput(f.room.group,f.main.session,input,{warn:assert.fail})
    observeTeamInput(f.room.group,f.main.session,input,{warn:assert.fail})
  }
  say('original','请先核对订单号，再开发订单导出。')
  const draft=await f.call('group_plan',{op:'draft',draftOnly:manual,goal:'实现订单导出',tasks:[
    {id:'a',phase:'A',member:'甲',task:'核对订单号和订单导出字段',after:[]},
    {id:'b',phase:'B',phaseTitle:'开发',member:'乙',task:'开发订单导出',after:['a']}
  ]})
  await f.end('已安排')
  if(manual)await act('confirm',{...draft,stepwise:true})
  await f.pending(1)
  let n=0
  const post=async text=>{
    say('change'+(++n),text)
    await f.end('收到')
  }
  const dispatch=async()=>{
    await f.deliver((await read()).tasks[0],'已核对订单号。')
    if(manual){
      const {id,version,focus:{phase,revision,stamp}}=await read()
      await act('acceptStep',{id,version,phase,revision,stamp})
      await post('开始开发')
    }
    await f.pending(2)
    return f.calls[1].prompt
  }
  return {f,scope,act,info,post,read,dispatch}
}

for(const manual of [false,true])test('139 a corrected range and restricted field survive unrelated turns and restart · '+(manual?'stepwise':'automatic'),async t=>{
  const {f,post,read,dispatch}=await scenario(t,manual)
  await post('本次导出只能导出最近90天的订单。')
  await post('将订单导出时间范围从90天改成30天，同时加一列支付渠道，只有管理员能看，普通用户隐藏，退款单不展示这一列。')
  await post('另外问一下，库存报表能不能导出？')
  await post('库存报表新增一列商品编号。')
  await post('如果改成15天，会影响速度吗？')
  await post('> 导出范围改成最近1天。\n日志：加一列秘密字段。')
  const r=(await read()).requirements
  assert.equal(r.changes.length,2)
  assert.equal(r.changes[1].items[0].state,'replaced')
  assert.equal(r.changes[1].items[0].id,r.current[0].items[0].id)
  assert.deepEqual(r.current.map(c=>c.items.map(i=>[i.id,i.index,i.version])),[[['R1',1,2],['R2',2,2]]])
  assert.match(r.current[0].items[1].text,/支付渠道.*管理员.*普通用户隐藏.*退款单/)
  assert.doesNotMatch(JSON.stringify(f.db.all('SELECT detail FROM group_stage_changes')),/管理员|支付渠道|90天|30天/)
  const prompt=await dispatch()
  assert.match(prompt,/30天.*支付渠道.*管理员.*普通用户隐藏.*退款单/s)
  assert.doesNotMatch(prompt,/90天|库存|商品编号|15天|1天|秘密字段/)
  const latest=await read()
  assert.deepEqual(latest.requirements.current[0].receivedBy,[latest.tasks[1].run])
  assert.equal(latest.requirements.changes[1].receivedBy,undefined)
  await f.deliver(latest.tasks[1],'变更#2.1 | 通过 | 导出时间窗已核实\n变更#2.2 | 通过 | 已对照管理员和普通账号')
  const before=await read()
  await f.restart()
  assert.deepEqual((await read()).requirements.current,before.requirements.current)
})

for(const text of ['撤销刚才第二条。','支付渠道不用加了，前导零保留。','本步骤补充要求：删除支付渠道列，保留前导零。'])
  test('139 a withdrawal applies to one item only · '+text,async t=>{
    const {read,post,dispatch}=await scenario(t)
    await post('订单号保留前导零，同时加一列支付渠道。')
    await post(text)
    const {requirements:r,held}=await read()
    assert.equal(held,'')
    assert.deepEqual(r.current.flatMap(c=>c.items.map(i=>i.id)),['R1'])
    assert.deepEqual(r.current.at(-1).revoked,['R2'])
    assert.deepEqual(r.changes[1].items.map(i=>i.state),['current','revoked'])
    assert.match(r.changes[1].note,/支付渠道/)
    const prompt=await dispatch()
    assert.match(prompt,/前导零.*撤销要求 R2/s)
    assert.doesNotMatch(prompt,/支付渠道/)
  })

test('139 rewording a numbered field retains its role and uses its own latest receipt',async t=>{
  const {post,read,dispatch}=await scenario(t)
  await post('订单号保留前导零，同时加一列支付渠道，仅对管理员可见。')
  await post('第二项改成支付方式，第一项不变。')
  const prompt=await dispatch()
  assert.match(prompt,/前导零.*支付方式.*仅对管理员可见/s)
  assert.doesNotMatch(prompt,/支付渠道|第一项不变|第二项改成/)
  const r=(await read()).requirements
  assert.deepEqual(r.current.flatMap(c=>c.items.map(i=>[i.id,i.index,i.version])),[['R1',1,1],['R2',1,2]])
  assert.deepEqual(r.changes[0].items.map(i=>i.state),['current','duplicate'])
})

test('139 a late role restriction follows one named column and disambiguation stays on the source',async t=>{
  const {f,post,read,info,act,dispatch}=await scenario(t)
  await post('只有管理员能看支付渠道，普通用户隐藏。')
  await post('加一列支付渠道。')
  await post('另外增加一列退款金额。')
  await post('退款单不展示这一列。')
  const q=(await info()).requirementChoices[0]
  assert.equal(q.source,'u:change4')
  assert.deepEqual(q.targets.map(t=>t.itemId),['R1','R2'])
  assert.match(q.targets[0].itemText,/支付渠道.*管理员.*隐藏/)
  assert.equal((await read()).requirements.changes.length,3)
  const choice={...q.targets[1],source:q.source,decision:'new',itemText:'伪造字段'}
  await assert.rejects(act('resolveRequirement',{...choice,itemId:'R9'}))
  await assert.rejects(act('resolveRequirement',{...choice,itemId:undefined}))
  await act('resolveRequirement',choice)
  await assert.rejects(act('resolveRequirement',choice))
  assert.equal((await info()).requirementChoices,undefined)
  const {requirements:r}=await read()
  assert.match(r.current.at(-1).items[0].text,/退款金额.*退款单/)
  assert.doesNotMatch(r.current[0].items[0].text,/退款单/)
  const prompt=await dispatch()
  assert.doesNotMatch(prompt,/伪造字段/)
  assert.match(prompt,/支付渠道.*管理员.*普通用户.*退款金额.*退款单/s)
  assert.equal(f.calls.length,2)
})

test('139 repeated messages remain inspectable while only the effective requirement is signed',async t=>{
  const {f,post,read,dispatch}=await scenario(t)
  for(let i=0;i<20;i++)await post('本次导出只能导出最近90天的订单。')
  const prompt=await dispatch()
  assert.equal(prompt.match(/最近90天/gu).length,1)
  const {tasks,requirements:r}=await read()
  assert.equal(r.changes.length,20)
  assert.ok(r.changes.slice(0,19).every(c=>c.items[0].state==='duplicate'&&!c.receivedBy))
  assert.deepEqual(r.current.map(c=>c.seq),[1])
  assert.deepEqual(f.db.all('SELECT seq FROM group_stage_inputs WHERE run=?',tasks[1].run).map(x=>x.seq),[1])
})

test('139 a withdrawal never discards an accompanying pause or cancels an entire plan by mistake',()=>{
  assert.equal(controlIntent('撤销刚才第二条。'),undefined)
  assert.equal(controlIntent('撤销刚才第二条，暂停整个计划。').kind,'hold')
  assert.equal(controlIntent('撤销整个计划。').kind,'cancel')
  assert.equal(controlIntent('取消第二步。').kind,'cancel')
})

test('139 a just-returned automatic delivery accepts a directly linked correction',async t=>{
  const {f,post,read,dispatch}=await scenario(t)
  await dispatch()
  await f.deliver((await read()).tasks[1],'开发已完成。')
  assert.equal((await read()).state,'done')
  await post('订单号保留前导零，同时加一列支付渠道。')
  const w=await read()
  assert.equal(w.requirements.current[0].from,'B')
  assert.equal(w.state,'active')
})

test('139 a completed plan cannot claim an independent follow-up by recency',async t=>{
  const {f,post,read,dispatch}=await scenario(t)
  await dispatch()
  await f.deliver((await read()).tasks[1],'开发已完成。')
  await post('新问题：库存报表字段有哪些？')
  await post('加一列商品编号。')
  const w=await read()
  assert.equal(w.requirements,undefined)
  assert.equal(w.state,'done')
})
