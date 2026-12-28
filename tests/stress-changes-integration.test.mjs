import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {changeLimit,changeTextLimit} from '../plugin/workflow-stage.js'

const initial='本次导出只能导出最近90天的订单。'
const fields='订单号保留前导零，同时加一列支付渠道。'
const phases=[
  {id:'a',phase:'A',member:'甲',task:'核对订单号和订单导出字段',after:[]},
  {id:'b',phase:'B',phaseTitle:'开发',member:'乙',task:'开发订单导出',after:['a']}
]
async function scenario(t,{manual=false,tasks=phases}={}){
  const f=fixture(t)
  const where={session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true}
  const act=(op,p)=>f.room.group.workflow.act({...where,op,...p})
  let serial=0
  function observe(id,text){
    f.user(id,text)
    for(let i=0;i<2;i++)observeTeamInput(f.room.group,f.main.session,f.events.at(-1).data,{warn:assert.fail})
  }
  const post=async text=>{
    const id='sub'+(++serial)
    observe(id,text)
    await f.end('已收到')
    return 'u:'+id
  }
  observe('original','请先核对订单号，再开发订单导出。')
  const draft=await f.call('group_plan',{op:'draft',draftOnly:manual,goal:'实现订单导出',tasks})
  await f.end('已安排')
  if(manual)await act('confirm',{...draft,stepwise:true})
  await f.pending(tasks.filter(t=>!t.after.length).length)
  const info=()=>f.room.sessionInfo('main')
  const read=async()=>(await info()).workflows.find(w=>w.id===draft.id)
  const handoff=async()=>{
    await f.deliver((await read()).tasks[0],'核对完订单号。')
    if(manual){
      assert.equal(f.calls.length,1)
      const {id,version,focus:{phase,revision,stamp}}=await read()
      await act('acceptStep',{id,version,phase,revision,stamp})
      await post('开始开发')
    }
    await f.pending(2)
    return f.calls[1].prompt
  }
  return {f,post,read,info,act,handoff,where}
}

for(const manual of [false,true])for(const [steps,expected,absent] of [
  [[initial,'90天太多了，就30天吧。'],/导出范围为30天/,/90天/],
  [[initial,'范围缩小到一个月。'],/导出范围为一个月/,/90天/],
  [[initial,'天数按30来，其他不动。'],/导出范围为30天/,/90天|其他不动/],
  [[initial,'改成最近30天。','还是按原来的90天吧。'],/导出范围为90天/,/30天/],
  [[fields,'第二个先砍掉，第一个照旧。'],/前导零.*撤销要求 R2/s,/支付渠道/],
  [[fields,'渠道那列就算了。'],/前导零.*撤销要求 R2/s,/支付渠道/],
  [[fields,'刚才说的第二项先不做。'],/前导零.*撤销要求 R2/s,/支付渠道/],
  [['新增支付渠道列，仅管理员可见。','财务也能看这一列，其他人不行。'],/支付渠道.*仅管理员、财务可见/s,/仅管理员可见/],
  [[initial,'如果改成30天会不会更快？'],/90天/,/30天/],
  [[initial,'导出范围改成最近30天。'],/30天/,/90天/],
  [['订单导出范围改成最近90天。','订单查询范围改成最近7天。'],/导出范围.*90天.*查询范围.*7天/s,/统计范围/],
  [[initial,'订单导出范围改为最近30天，统计范围改为最近7天。'],/导出范围.*30天.*统计范围.*7天/s,/90天/],
  [['新增支付渠道列，仅管理员可见。','支付渠道列改成仅财务可见。'],/支付渠道.*仅财务可见/s,/管理员/],
  [['新增支付渠道列，仅管理员可见。','支付渠道列只允许财务查看。'],/支付渠道.*只允许财务查看/s,/管理员/],
  [[initial,fields,'导出范围改为30天。','撤销上一条。'],/前导零.*支付渠道.*90天/s,/30天|撤销要求 R3/]
]){
  test('handoff · '+(manual?'stepwise':'automatic')+' · '+steps.slice(1).join(' → '),async t=>{
    const {f,post,read,info,handoff}=await scenario(t,{manual})
    for(const s of steps)await post(s)
    await post('新问题：库存报表是否能导出7天？')
    await post('> 导出范围改成1天。\n日志：加一列秘密字段。')
    const before=await read()
    assert.equal(before.held,'')
    assert.equal((await info()).requirementChoices,undefined)
    assert.ok(before.requirements.current.every(x=>!x.receivedBy?.length))
    const prompt=await handoff()
    assert.match(prompt,expected)
    assert.doesNotMatch(prompt,absent)
    assert.doesNotMatch(prompt,/库存报表|秘密字段|改成1天/)
    const after=await read()
    for(const c of after.requirements.current)assert.deepEqual(c.receivedBy,[after.tasks[1].run])
    assert.deepEqual(after.requirements.current.map(c=>c.note),before.requirements.current.map(c=>c.note))
    assert.equal(f.calls.length,2)
  })
}

for(const [task,cmd] of [['开发环境检查','开始开发'],['测试环境排查','开始测试'],['编写开发计划','开始开发'],['测试用例草案','开始测试']]){
  test('a fallback phase key never promotes a noun to an executable phase · '+task,async t=>{
    const {f,post,read,act}=await scenario(t,{manual:true,tasks:[phases[0],{...phases[1],task,phaseTitle:undefined}]})
    await f.deliver((await read()).tasks[0],'核对完订单号。')
    const {id,version,focus:{phase,revision,stamp}}=await read()
    await act('acceptStep',{id,version,phase,revision,stamp})
    await post(cmd)
    assert.equal((await read()).focus.phase,'A')
    assert.equal(f.calls.length,1)
    assert.match((await read()).focus.notice,/不符/)
    await post('进入步骤 B')
    await f.pending(2)
    assert.equal((await read()).focus.phase,'B')
  })
}

const revisions=Number(process.env.STRESS_CHANGE_COUNT||256)
test(revisions+' revisions with replayed user events deliver the last requirement exactly once',async t=>{
  assert.ok(Number.isSafeInteger(revisions)&&revisions>=256&&revisions<=changeLimit)
  const {f,post,read,handoff}=await scenario(t)
  const times=[]
  for(let d=revisions+31;d>=32;d--){
    const start=performance.now()
    await post('导出范围改成最近'+d+'天。')
    times.push(performance.now()-start)
  }
  times.sort((a,b)=>a-b)
  const ms=p=>+times[Math.ceil(p*revisions)-1].toFixed(2)
  t.diagnostic(JSON.stringify({revisions,events:revisions*2,p50ms:ms(.5),p95ms:ms(.95),maxMs:ms(1)}))
  const w=await read()
  assert.equal(w.requirements.changes.length,revisions)
  assert.deepEqual(w.requirements.current.map(c=>[c.seq,c.items[0].id,c.items[0].text]),[[revisions,'R1','导出范围改成最近32天']])
  assert.equal(f.calls.length,1)
  const prompt=await handoff()
  assert.deepEqual(prompt.match(/导出范围改成最近\d+天/gu),['导出范围改成最近32天'])
  assert.deepEqual((await read()).requirements.current[0].receivedBy,[f.calls[1].task.run])
})

test('the final allowed revision succeeds, overflow blocks automatic dispatch until explicit dismissal',async t=>{
  const {f,post,read,info,where,act}=await scenario(t)
  await post(initial)
  // Start immediately before the sequence boundary. Keep the original
  // source, assignment and receipt checks live for both subsequent turns.
  f.db.sql('UPDATE group_stage_changes SET seq=? WHERE workflow=?',changeLimit-1,(await read()).id)
  await post('导出范围改成最近33天。')
  const key=await post('导出范围改成最近32天。')
  const w=await read()
  assert.equal(w.requirements.current[0].seq,changeLimit)
  assert.match(f.room.group.workflow.focus.notice('main',where.bindingId,f.team,key),new RegExp(changeLimit+' 次变更.*未登记'))
  await f.deliver(w.tasks[0],'核对完订单号。')
  assert.equal(f.calls.length,1)
  await f.restart()
  const q=(await info()).requirementChoices[0]
  assert.equal(q.source,key)
  assert.equal(q.targets[0].expired,true)
  const click={...q.targets[0],source:key}
  await assert.rejects(act('resolveRequirement',{...click,decision:'new'}))
  assert.equal(f.calls.length,1)
  await act('resolveRequirement',{...click,decision:'keep'})
  await f.pending(2)
  assert.match(f.calls[1].prompt,/最近33天/)
  assert.doesNotMatch(f.calls[1].prompt,/最近32天/)
})

test('long change at the message limit keeps its tail and never repeats the body',async t=>{
  const {post,read,handoff}=await scenario(t)
  const suffix='结尾编号，仅管理员可见。'
  const text='订单号换为'.padEnd(changeTextLimit-suffix.length,'新')+suffix
  await post(text)
  const w=await read()
  assert.equal(w.requirements.changes[0].note,'用户明确变更（原话）'+text)
  const prompt=await handoff()
  assert.equal(prompt.split(text.slice(0,-1)).length,2)
})

test('failed registration rolls back links, blocks the old handoff across restart and can retry once',async t=>{
  const {f,post,read,info,act}=await scenario(t)
  await post(initial)
  f.db.db.exec("CREATE TEMP TRIGGER fail_change BEFORE INSERT ON group_stage_changes BEGIN SELECT RAISE(ABORT,'test'); END")
  const key=await post('导出范围改成最近30天。')
  const w=await read()
  assert.equal(w.requirements.changes.length,1)
  assert.ok(!w.turns.some(t=>t.source===key))
  await f.deliver(w.tasks[0],'核对完订单号。')
  assert.equal(f.calls.length,1)
  const q=(await info()).requirementChoices[0]
  assert.match(q.failure,/登记失败/)
  const click={...q.targets[0],source:key,decision:'new',note:'伪造'}
  await assert.rejects(act('resolveRequirement',click))
  await f.restart()
  assert.equal(f.calls.length,1)
  await act('resolveRequirement',click)
  await assert.rejects(act('resolveRequirement',click))
  await f.pending(2)
  assert.match(f.calls[1].prompt,/最近30天/)
  assert.doesNotMatch(f.calls[1].prompt,/90天|伪造/)
  assert.equal((await read()).requirements.changes.length,2)
})

test('multi-member fan-out · short update belongs to the data branch only, late sibling replies cannot sign it',async t=>{
  const {f,post,read}=await scenario(t,{tasks:[...phases,
    {id:'font',phase:'F',member:'乙',task:'核对字体',after:[]},
    {id:'css',phase:'S',member:'甲',task:'核对行间距',after:['font']}
  ]})
  await post(initial)
  await post('90天太多了，就30天吧。')
  const w=await read()
  assert.deepEqual(w.requirements.current.map(c=>c.from),['A'])
  await Promise.all([f.deliver(w.tasks[2],'字体已核对'),f.deliver(w.tasks[0],'字段已核对')])
  await f.pending(4)
  const after=await read()
  const lookup=i=>f.calls.find(c=>c.task.run===after.tasks[i].run)
  assert.match(lookup(1).prompt,/30天/)
  assert.doesNotMatch(lookup(3).prompt,/30天|90天|本步骤关联的用户变更/)
  assert.deepEqual(after.requirements.current[0].receivedBy,[after.tasks[1].run])
})

test('a shorthand referring to two similar columns pauses the affected handoff until an exact choice',async t=>{
  const {f,post,read,info,act,handoff}=await scenario(t)
  await post('加一列支付渠道，同时加一列退款渠道。')
  await post('渠道那列就算了。')
  const choice=(await info()).requirementChoices[0]
  assert.deepEqual(choice.targets.map(x=>x.itemId),['R1','R2'])
  const target={...choice.targets[1],source:choice.source,decision:'new'}
  await assert.rejects(act('resolveRequirement',{...target,itemId:'R9'}))
  assert.equal(f.calls.length,1)
  await act('resolveRequirement',target)
  await assert.rejects(act('resolveRequirement',target))
  assert.equal((await info()).requirementChoices,undefined)
  const prompt=await handoff()
  assert.match(prompt,/支付渠道/)
  assert.doesNotMatch(prompt,/退款渠道/)
  assert.deepEqual((await read()).requirements.current.at(-1).revoked,['R2'])
})

test('recovery · changing the same role twice and a withdrawal do not return after restart',async t=>{
  const {f,post,read,handoff}=await scenario(t)
  await post('新增支付渠道列，仅管理员可见。')
  await post('财务也能看这一列。')
  await post('财务也能看这一列。')
  await post('同时加一列退款类型。')
  await post('第二项先砍掉。')
  const prompt=await handoff()
  assert.match(prompt,/管理员、财务可见/)
  assert.doesNotMatch(prompt,/财务、财务|退款类型/)
  await f.deliver((await read()).tasks[1],'变更#2.1 | 通过 | 已对照管理员、财务和普通用户的导出列')
  const before=(await read()).requirements.current
  await f.restart()
  const after=(await read()).requirements.current
  assert.deepEqual(after,before)
  assert.equal(after.filter(x=>x.items.length).length,1)
  assert.equal(after[0].items[0].version,2)
})

const docs=['订单设计 v2','订单设计 v3','接口约定']
const tasks=[item('排查后端错误','甲'),item('核对订单字段','乙')]
async function materials(t){
  const f=fixture(t)
  const scope={session:'main',team:f.team,bindingId:f.room.group.current('main').bindingId,confirmed:true}
  for(const title of docs)await f.room.group.memory.act({...scope,op:'save',scope:'team',title,text:title+' 专用正文'})
  return f
}
for(const reverse of [false,true])for(const [text,a,b] of [
  ['甲负责《接口约定》，乙负责《订单设计 v3》，都要先看各自的资料。',[2],[1]],
  ['甲看《订单设计 v3》，乙跟甲看同一份。',[1],[1]],
  ['《订单设计 v3》甲乙都得过一遍，旧的《订单设计 v2》就不用看了。',[1],[1]],
  ['甲看《接口约定》，乙看《订单设计 v3》，两份都不用发给对方。',[2],[1]],
  ['甲和乙都看《订单设计 v3》，后者还要对照《订单设计 v2》。',[1],[0,1]],
  ['甲读《接口约定》。乙也读这份，再看一下《订单设计 v3》。',[2],[1,2]],
  ['两个人都要看《订单设计 v3》，《接口约定》只要乙读就够了。',[1],[1,2]],
  ['甲看《订单设计 v2》，乙看《订单设计 v3》。说反了，两人换一下。',[1],[0]],
  ['甲看《接口约定》，乙看《订单设计 v3》。',[2],[1]],
  ['甲和乙都阅读《订单设计 v3》。',[1],[1]]
])test('documents · '+(reverse?'乙先派发':'甲先派发')+' · '+text,async t=>{
  const f=await materials(t)
  f.user('msg',text)
  const jobs=await f.send(reverse?tasks.toReversed():tasks)
  await f.pending(2)
  for(const job of jobs){
    const expected=job.member==='甲'?a:b
    const names=f.room.group.workflow.materials.required(job.run)?.missing.map(x=>x.name)||[]
    assert.deepEqual(names.sort(),expected.map(i=>docs[i]).sort())
    const prompt=f.calls.find(c=>c.task.run===job.run).prompt
    for(const [i,name] of docs.entries())if(!expected.includes(i))assert.ok(!prompt.includes(name+' 专用正文'))
  }
})

test('ambiguous sharing never borrows another title, a missing reader, or an exclusive assignment',async t=>{
  const f=await materials(t)
  for(const [i,text] of [
    '甲负责《接口约定》，丙负责《订单设计 v3》，都要先看各自的资料。',
    '丙负责《接口约定》，乙负责《订单设计 v3》，都要先看各自的资料。',
    '《订单设计 v3》甲丙都得过一遍，旧的《订单设计 v2》就不用看了。',
    '甲读《接口约定》和《订单设计 v3》，乙跟甲看同一份。',
    '甲看《订单设计 v2》，乙跟丙看同一份。',
    '《订单设计 v3》只给甲，乙跟甲看同一份。',
    '甲读《订单设计 v3》，乙读《接口约定》和《订单设计 v2》。说反了，两人换一下。',
    '甲看《接口约定》，乙看《订单设计 v3》，《接口约定》只要丙读就够了。'
  ].entries()){
    f.user('x'+i,text)
    await assert.rejects(f.send(tasks),/明确/,text)
  }
  assert.equal(f.calls.length,0)
})

const add='新增支付渠道列，仅管理员可见。',rename='支付渠道列改名为付款渠道。'
const to30='导出范围改成最近30天。',back='撤销上一条。'
const cases=[
['保留其他要求并恢复删除的列',[initial,add,'删除支付渠道列。',back],['90天','支付渠道','管理员'],['撤销要求 R1','撤销要求 R2']],
['保留其他列并恢复删除的列',[add,'新增客户姓名列，仅财务可见。','去掉支付渠道列。',back],['支付渠道','管理员','客户姓名','财务'],['撤销要求 R1','撤销要求 R2']],
['按编号删除后撤销',[initial,'订单查询范围改成最近7天。','删除第二项。',back],['90天','7天'],['撤销要求 R1','撤销要求 R2']],
['单次撤销对照',[initial,to30,'导出范围改成最近7天。',back],['30天'],['7天','90天']],
['连续撤销按编辑历史回退',[initial,to30,'导出范围改成最近7天。',back,back],['90天'],['7天','30天']],
['撤销上一条改动对照',[initial,to30,back],['90天'],['30天']],
['同义指令撤销刚才的修改',[initial,to30,'撤销刚才的修改。'],['90天'],['30天']],
['撤销上一条改名对照',[add,rename,back],['支付渠道','管理员'],['付款渠道']],
['撤销刚才的改名',[add,rename,'撤销刚才的改名。'],['支付渠道','管理员'],['付款渠道']],
['取消改名',[add,rename,'取消改名。'],['支付渠道','管理员'],['付款渠道']],
...['取消改名。','不用改名了。','撤销刚才的改名。'].map(undo=>['改名后独立修改可见范围 '+undo,
  [add,rename,'付款渠道列改成仅财务可见。',undo],['支付渠道','财务'],['付款渠道','管理员']]),
]
for(const manual of [false,true])for(const [label,lines,want,avoid] of cases)test((manual?'逐步验收':'自动推进')+' '+label,async t=>{
  const {post,read,info,handoff}=await scenario(t,{manual})
  for(const line of lines)await post(line)
  assert.ok(!(await read()).held)
  assert.ok(!(await info()).requirementChoices?.length)
  const prompt=await handoff()
  for(const text of want)assert.ok(prompt.includes(text),'should contain '+text)
  for(const text of avoid)assert.ok(!prompt.includes(text),'should omit '+text)
})

for(const manual of [false,true])for(const mixed of [false,true])for(const verb of ['暂停','停止'])
  for(const word of ['','同时','并','然后','并且','顺便','请','先','现在','立即']){
    const text=(mixed?'撤销刚才的修改，':'')+word+verb+'整个计划。'
    test((manual?'逐步验收':'自动推进')+' '+text,async t=>{
      const {f,read,post}=await scenario(t,{manual})
      await post(initial)
      await post(to30)
      await post(text)
      const w=await read()
      const events=f.db.all("SELECT op FROM group_work_events WHERE session='main' AND state='applied'")
      assert.deepEqual(events.map(e=>e.op),[verb==='暂停'?'hold':'halt'])
      assert.ok(w.held)
      assert.equal(w.tasks[1].status,'queued')
      await f.room.group.workflow.wake('main')
      assert.equal(f.calls.length,1)
    })
  }

for(const manual of [false,true])for(const [word,op] of [['暂停','hold'],['停止','halt']]){
  test('计划控制仅响应直接指令 '+word+' manual='+manual,async t=>{
    const {f,post,read}=await scenario(t,{manual})
    const records=()=>f.db.all("SELECT op FROM group_work_events WHERE session='main' AND state='applied'")
    for(const prefix of ['我没让你立即','不要立即','我没让你']){
      await post(prefix+word+'整个计划。')
      assert.equal((await read()).tasks[0].status,'running')
      assert.equal(records().length,0)
    }
    await post('请帮我'+word+'整个计划。')
    assert.deepEqual(records().map(r=>r.op),[op])
  })
}
