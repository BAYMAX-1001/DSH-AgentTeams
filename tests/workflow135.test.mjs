import assert from 'node:assert/strict'
import test from 'node:test'
import {fixture} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {listActivity} from '../plugin/session-activity.js'

const params=({id,version,focus:{phase,revision,stamp}})=>({id,version,phase,revision,stamp})
const observe=(f,msg)=>observeTeamInput(f.room.group,f.main.session,msg,{warn:assert.fail})
async function start(t,{manual=false,parallel=false}={}){
  const f=fixture(t)
  const scope={session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true}
  const act=(op,p)=>f.room.group.workflow.act({...scope,op,...p})
  const data=()=>f.room.sessionInfo('main')
  const post=async(id,text,check)=>{
    f.user(id,text)
    const msg=f.events.at(-1).data
    observe(f,msg)
    observe(f,msg)
    if(check)await check()
    await f.end('仅已收到')
  }
  f.user('a','请先核对订单号，再开发订单导出。')
  observe(f,f.events.at(-1).data)
  const draft=await f.call('group_plan',{op:'draft',draftOnly:manual,goal:'实现订单导出',tasks:[
    {id:'a',phase:'A',member:'甲',task:'核对订单号和订单导出字段',after:[],phaseTitle:'核对字段'},
    {id:'c',phase:'C',member:'乙',task:'开发订单导出',after:['a'],phaseTitle:'开发'},
    ...parallel?[
      {id:'b',phase:'B',member:'乙',task:'核对字体',after:[],phaseTitle:'排版'},
      {id:'d',phase:'D',member:'乙',task:'核对行距',after:['b'],phaseTitle:'行距'}
    ]:[]
  ]})
  await f.end('已安排')
  if(manual)await act('confirm',{...draft,stepwise:true})
  await f.pending(parallel&&!manual?2:1)
  const read=async()=>(await data()).workflows.find(w=>w.id===draft.id)
  return {f,scope,act,data,post,read,initial:await read()}
}

for(const manual of [false,true])test('135 complete changes, offsets, actual receipt and an older result · '+(manual?'stepwise':'automatic'),async t=>{
  const {f,initial,post,read,act}=await start(t,{manual})
  const original='订单号改叫交易号，同时新增一列支付渠道。'
  const text='> '+original+'\r\n我的要求：'+original+'新问题：库存报表加上商品编号。'
  await post('both',text)
  await post('limit','本次导出只能导出最近90天的订单。')
  await post('extra','订单号这一列要以文本格式导出，保留前导零。')
  await post('consult','如果订单号改成内部编号，工作量大吗？')
  await post('other','新问题：库存报表增加商品编码。')
  const before=await read()
  const changes=before.requirements.changes
  assert.deepEqual(changes.map(c=>c.sourceKey),['u:extra','u:limit','u:both'])
  assert.deepEqual(changes.at(-1).items.map(i=>i.text),['订单号改叫交易号','同时新增一列支付渠道'])
  for(const item of changes.at(-1).items){
    assert.equal(item.start,text.lastIndexOf(item.text))
    assert.equal(item.text,text.slice(item.start,item.end))
  }
  assert.doesNotMatch(JSON.stringify(f.db.all('SELECT detail FROM group_stage_changes')),/交易号|前导零|支付渠道/)
  assert.equal(!!before.focus,manual)
  assert.deepEqual((before.focus||before.requirements).changeImpact.map(t=>t.state),['notify','pending'])
  await f.deliver(initial.tasks[0],'原始结论是订单号')
  if(manual){
    const ready=await read()
    assert.equal(f.calls.length,1)
    await act('acceptStep',params(ready))
    await post('go','开始开发')
  }
  await f.pending(2)
  assert.match(f.calls[1].prompt,/交易号.*支付渠道.*90天.*前导零/s)
  assert.doesNotMatch(f.calls[1].prompt,/内部编号|库存报表|商品编号|商品编码/)
  const next=await read()
  assert.deepEqual((next.focus||next.requirements).changeImpact.map(t=>t.state),['recheck','included'])
  for(const change of changes){
    const receipt=await act('materialImpact',{id:next.id,version:next.version,changeSeq:change.seq})
    assert.deepEqual(receipt.items.map(i=>i.node),['c'])
    assert.equal(receipt.items[0].version,next.version)
  }
  await f.room.group.workflow.wake('main')
  assert.equal(f.calls.length,2)
})

for(const manual of [false,true])for(const decision of ['new','keep'])
  test('135 only the ambiguous remainder needs a decision · '+(manual?'stepwise':'automatic')+' · '+decision,async t=>{
    const {f,act,data,post,read,initial}=await start(t,{manual})
    await post('both','订单号改叫交易号，同时把这个字段改成新名称。')
    const q=(await data()).requirementChoices[0]
    assert.equal(q.source,'u:both')
    assert.equal(q.applied,1)
    assert.match(q.excerpt,/新名称/)
    assert.doesNotMatch(q.excerpt,/交易号/)
    assert.equal(q.targets.length,1)
    assert.doesNotMatch((await read()).requirements.changes[0].note,/新名称/)
    await f.deliver(initial.tasks[0],'该版沿用订单号')
    if(manual)await assert.rejects(act('acceptStep',params(await read())),/未确认/)
    assert.equal(f.calls.length,1)
    const badge=async()=>(await listActivity(f.room,['main'])).entries[0]
    assert.equal((await badge()).state,'decision')
    await f.restart()
    assert.deepEqual((await data()).requirementChoices[0],q)
    assert.equal((await badge()).state,'decision')
    const click={...q.targets[0],source:q.source,decision,note:'伪造原话'}
    await assert.rejects(act('resolveRequirement',{...click,stamp:'stale'}))
    await assert.rejects(act('resolveRequirement',{...click,confirmed:false}))
    await act('resolveRequirement',click)
    await assert.rejects(act('resolveRequirement',click))
    assert.equal((await data()).requirementChoices,undefined)
    assert.notEqual((await badge()).state,'decision')
    if(manual){
      assert.equal(f.calls.length,1)
      await act('acceptStep',params(await read()))
      await post('go','开始开发')
    }
    await f.pending(2)
    const {prompt}=f.calls[1]
    assert.match(prompt,/交易号/)
    assert.doesNotMatch(prompt,/伪造原话/)
    assert.equal(prompt.includes('新名称'),decision==='new')
    assert.equal((await read()).requirements.changes.length,decision==='new'?2:1)
  })

test('135 two concurrent automatic plans wait for one owner choice without sharing requirements',async t=>{
  const {f,act,data,post,read,initial}=await start(t)
  const other=await act('draft',{goal:'实现订单导出',tasks:[
    {id:'b',phase:'B',member:f.b,task:'核对订单号和订单导出字段',after:[]},
    {id:'d',phase:'D',member:f.a,task:'核对导出文件',after:['b']}
  ]})
  await act('confirm',other)
  await f.pending(2)
  const otherPlan=async()=>(await data()).workflows.find(w=>w.id===other.id)
  await post('choice','订单号改叫交易号。',async()=>{
    await assert.rejects(f.send([{member:'乙',task:'提前开发'}]),/待确认/)
  })
  await f.deliver(initial.tasks[0],'结论一')
  await f.deliver((await otherPlan()).tasks[0],'结论二')
  assert.equal((await read()).requirements,undefined)
  assert.equal((await otherPlan()).requirements,undefined)
  assert.equal(f.calls.length,2)
  const q=(await data()).requirementChoices[0]
  assert.equal(q.targets.length,2)
  assert.equal((await listActivity(f.room,['main'])).entries[0].pending,1)
  const chosen=q.targets.find(t=>t.id===other.id)
  await act('resolveRequirement',{...chosen,source:q.source,decision:'new'})
  await f.pending(4)
  assert.equal((await read()).requirements,undefined)
  assert.equal((await otherPlan()).requirements.changes[0].sourceKey,q.source)
  for(const call of f.calls.slice(2))assert.equal(call.prompt.includes('交易号'),call.member.id===f.a)
})

test('135 an unresolved field only blocks its own dependants, including during recovery',async t=>{
  const {f,initial,post,data,read,act}=await start(t,{parallel:true})
  await post('change','订单号改叫交易号，同时把这个字段改成新名称。')
  const q=(await data()).requirementChoices[0]
  assert.deepEqual(q.targets.map(t=>t.phase),['A'])
  await f.deliver(initial.tasks[0],'结论一')
  await f.deliver(initial.tasks[2],'字体正常')
  await f.pending(3)
  assert.doesNotMatch(f.calls[2].prompt,/交易号|新名称/)
  assert.equal((await read()).tasks[1].run,undefined)
  await f.deliver((await read()).tasks[3],'行距正常')
  await f.restart()
  assert.equal(f.calls.length,3)
  await act('resolveRequirement',{...q.targets[0],source:q.source,decision:'keep'})
  await f.pending(4)
  assert.match(f.calls[3].prompt,/交易号/)
  assert.doesNotMatch(f.calls[3].prompt,/新名称/)
})

test('135 an edited source withdraws applied and pending clauses and invalidates the old click',async t=>{
  const {f,scope,post,initial,act,data,read}=await start(t)
  await post('change','订单号改叫交易号，同时把这个字段改成新名称。')
  const q=(await data()).requirementChoices[0]
  await f.room.group.mark({...scope,key:q.source,version:0,op:'edit',text:'改成其他秘密字段'})
  assert.equal((await data()).requirementChoices,undefined)
  await assert.rejects(act('resolveRequirement',{...q.targets[0],source:q.source,decision:'new'}))
  assert.equal((await read()).requirements,undefined)
  await f.deliver(initial.tasks[0],'原有字段')
  await f.pending(2)
  assert.doesNotMatch(f.calls[1].prompt,/新名称|交易号|秘密字段/)
})

test('135 operational scope stays separate from the two changes in a single user turn',async t=>{
  const {f,post,initial,read}=await start(t)
  await post('mixed','订单号保留前导零，同时加一列支付渠道。可以本地修，但不要发布。')
  const [c]=(await read()).requirements.changes
  assert.deepEqual(c.items.map(item=>item.text),['订单号保留前导零','同时加一列支付渠道'])
  assert.doesNotMatch(c.note,/本地修|发布/)
  await f.deliver(initial.tasks[0],'按旧版订单号交付')
  await f.pending(2)
  assert.match(f.calls[1].prompt,/前导零.*支付渠道/s)
})

test('135 a change after prompt preparation cannot send the obsolete request to the host',async t=>{
  const {f,post,initial,read}=await start(t)
  await post('one','订单号改叫交易号，同时新增支付渠道。')
  const {runtime}=f.flow,send=runtime.request,attempt=Promise.withResolvers()
  runtime.request=async(...args)=>{
    assert.match(args[2],/交易号.*支付渠道/s)
    await post('late','本步骤补充要求：保留前导零。')
    try{return await send(...args)}
    catch(e){attempt.resolve(e.message);throw e}
  }
  await f.deliver(initial.tasks[0],'先前的交付')
  assert.match(await attempt.promise,/最新要求/)
  assert.equal(f.calls.length,1)
  assert.equal((await read()).requirements.changes.length,2)
})
