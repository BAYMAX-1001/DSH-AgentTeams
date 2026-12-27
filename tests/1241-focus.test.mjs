import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {changeTextLimit} from '../plugin/workflow-stage.js'

async function reviewed(t){
  const f=fixture(t)
  const scope={session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true}
  const act=(op,p)=>f.room.group.workflow.act({...scope,op,...p})
  const draft=await act('draft',{goal:'实现订单导出',tasks:[
    {id:'a',phase:'A',member:f.a,task:'核对订单字段',after:[]},
    {id:'c',phase:'C',member:f.b,task:'开发订单导出',phaseTitle:'开发',after:['a']}]})
  const read=async()=>(await f.room.sessionInfo('main')).workflows.find(w=>w.id===draft.id)
  const move=async(op,args)=>{
    const {id,version,focus:{phase,revision,stamp}}=await read()
    return act(op,{id,version,phase,revision,stamp,...args})
  }
  await act('confirm',{...draft,stepwise:true})
  await f.pending(1)
  await f.deliver((await read()).tasks[0],'确认导出订单号、金额和收货人。')
  await move('acceptStep')
  const initial=await read()
  const post=async(id,text,parts=[])=>{
    f.user(id,text,parts)
    const m=f.events.at(-1).data
    for(let i=0;i<2;i++)observeTeamInput(f.room.group,f.main.session,m)
    await f.end('已收到')
    return m
  }
  return {f,post,read,move,initial}
}

test('a replacement and a deletion each reopen the accepted phase once and keep the other columns',async t=>{
  const {f,post,read,move,initial}=await reviewed(t)
  await post('q','这一步做到哪了？')
  assert.deepEqual((await read()).focus,initial.focus)
  const changes=['订单号换为流水号，金额保持不变','收货人这一列不要了','把“流水号”替换为“交易号”','不要导出金额']
  for(const [i,text] of changes.entries()){
    await post('m'+i,text)
    const w=await read()
    assert.equal(w.focus.accepted,false,text)
    assert.equal(w.focus.changes.length,i+1,text)
    assert.equal(w.focus.changes.at(-1).note,'用户明确变更（原话）'+text)
    assert.equal(w.held,'')
    await move('acceptStep')
  }
  const before=await read()
  await f.restart()
  assert.deepEqual((await read()).focus,before.focus)
  await post('next','开始开发')
  await f.pending(2)
  assert.equal((await read()).focus.phase,'C')
  assert.match(f.calls[1].prompt,/这一列不要了.*订单号改叫交易号.*不要导出金额/s)
  assert.doesNotMatch(f.calls[1].prompt,/换为流水号|金额保持不变/)
  assert.match(before.requirements.changes.at(-1).note,/换为流水号.*金额保持不变/)
})

test('questions, negative edits and forwarded instructions preserve acceptance',async t=>{
  const {post,read,initial}=await reviewed(t)
  for(const [i,text] of [
    '不用改之前的计划，正常继续','订单号别改，其他保持原样','不要把订单号换为流水号',
    '这一步为什么删掉了订单号？','订单号已经换为流水号了吗？','这一步订单号是否已经删除',
    '客户说订单号换为流水号','> 订单号这一列不要了\n这一步做到哪了？',
    '转发消息：\n删除订单号\n订单号换为流水号','日志：删除订单号','“订单号这一列不要了”',
    '订单号换为流水号，可以吗？','这一步能不能删除订单号？','这一列不要了',
    '他说，删除订单号','订单号不换为流水号','不需要把订单号换成流水号'
  ].entries()){
    await post('q'+i,text)
    const w=await read()
    assert.deepEqual(w.focus,initial.focus,text)
    assert.equal(w.held,'',text)
  }
  const w=await read()
  assert.deepEqual(w.turns.filter(x=>x.proposal).map(x=>x.source),['u:q11','u:q12','u:q13'])
})

test('a confirmation condition alone does not add a requirement or discard acceptance',async t=>{
  const {post,read,initial}=await reviewed(t)
  await post('gate','修复必须等我确认')
  const w=await read()
  assert.ok(w.held)
  assert.equal(w.focus.stamp,initial.focus.stamp)
  assert.equal(w.focus.accepted,true)
  assert.deepEqual(w.requirements.changes,[])
})

test('adopting a suggestion excludes the quoted request and trailing transcript',async t=>{
  const {f,post,read,move}=await reviewed(t)
  await post('candidate','> 删除金额\n这一步可以把订单号换为流水号吗？\n日志：再加秘密列')
  await f.restart()
  assert.equal((await read()).turns[0].proposal,true)
  await move('includeStepQuestion',{source:'u:candidate'})
  const w=await read()
  assert.deepEqual(w.focus.changes.map(c=>c.note),['用户已纳入本步的要求（原话）这一步可以把订单号换为流水号吗？'])
})

test('a reference in one clause does not hide an explicit edit to another column',async t=>{
  const {post,read}=await reviewed(t)
  await post('edit','图片仅供参考。删掉收货人，保留金额，请把之前的订单号换为交易编号')
  const w=await read()
  assert.equal(w.focus.changes.length,1)
  assert.match(w.focus.changes[0].note,/删掉收货人.*保留金额.*订单号换为交易编号/s)
  assert.doesNotMatch(w.focus.changes[0].note,/图片/)
})

test('only the requested clauses reach the dependent worker, even with an image and long logs',async t=>{
  const {f,post,read,move}=await reviewed(t)
  const image={type:'image',attachment:{name:'删除秘密字段.png',attachmentId:'i',mediaType:'image/png',bytes:4}}
  const text='> 把订单号替换为内部编码\n这一步做到哪了？订单号别改，收货人换为客户名。\n日志：删除金额\n'+'x'.repeat(2600)
  await post('edit',text,[image])
  await f.restart()
  const w=await read()
  assert.equal(w.focus.changes.length,1)
  assert.match(w.focus.changes[0].note,/订单号别改.*收货人换为客户名/s)
  assert.doesNotMatch(f.db.get('SELECT detail FROM group_stage_changes').detail,/客户名|内部编码|删除金额/)
  await move('acceptStep')
  await post('go','开始开发')
  await f.pending(2)
  assert.match(f.calls[1].prompt,/客户名/)
  assert.doesNotMatch(f.calls[1].prompt,/秘密字段|内部编码|删除金额|做到哪|x{30}/)
})

test('the same message can register a change and hold writes but cannot advance',async t=>{
  const {f,post,read,move}=await reviewed(t)
  await post('both','订单号换为流水号，修复等我确认')
  const w=await read()
  assert.ok(w.held)
  assert.equal(w.focus.accepted,false)
  assert.deepEqual(w.focus.changes.map(c=>c.note),['用户明确变更（原话）订单号换为流水号'])
  await assert.rejects(move('advanceStep',{target:'C'}))
  await f.restart()
  await post('release','继续修复')
  const released=await read()
  assert.equal(released.held,'')
  assert.equal(released.focus.accepted,false)
  assert.deepEqual(released.focus.changes,w.focus.changes)
  assert.equal(f.calls.length,1)
})

test('a continuing check stays with the active phase without treating a separate request as a change',async t=>{
  const {read,post}=await reviewed(t)
  await post('a1','补充核对跨页数据')
  await post('a2','还需要看状态筛选')
  await post('a3','新问题：还需要看看明天的天气')
  const w=await read()
  assert.deepEqual(w.turns.map(r=>r.source),['u:a1','u:a2'])
  assert.deepEqual(w.focus.changes.map(c=>c.note),['用户明确变更（原话）补充核对跨页数据'])
  assert.equal(w.tasks[1].run,undefined)
})

test('oversized change clauses are visible, never silently truncated or automatically handed off',async t=>{
  const {post,read,f,move}=await reviewed(t)
  await post('large','订单号换为'.padEnd(changeTextLimit+1,'新'))
  const w=await read()
  assert.equal(w.turns?.length||0,0)
  assert.equal(w.focus.accepted,false)
  assert.deepEqual(w.focus.changes,[])
  assert.match(w.focus.notice,new RegExp('超过 '+changeTextLimit+' 字.*未登记'))
  assert.match(f.room.group.workflow.focus.hint('main','变更','u:large'),/不要自行派单/)
  await post('small','订单号换为新编号')
  const next=await read()
  assert.equal(next.focus.notice,'')
  assert.equal(next.focus.changes.length,1)
  await assert.rejects(move('acceptStep'),/未确认/)
  const q=(await f.room.sessionInfo('main')).requirementChoices[0]
  await f.room.group.workflow.act({...q.targets[0],op:'resolveRequirement',source:q.source,decision:'keep',confirmed:true,
    session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId})
  await move('acceptStep')
  assert.equal(f.calls.length,1)
})
