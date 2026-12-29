import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {attachDispatchChecks} from '../plugin/dispatch-proof.js'

const request='请让甲分别处理订单导出和库存对账，各派一项任务。'
const last=async f=>(await f.room.sessionInfo('main')).group.filter(m=>m.key.startsWith('a:')).at(-1)
for(const mode of ['none','same','otherJob','otherMember','running','both'])for(const kind of ['delivery','dispatch'])
test('a named task requires its own assignment and delivery '+[mode,kind],async t=>{
  const f=fixture(t)
  f.user('q',request)
  const list=mode==='none'?[]:mode==='running'||mode==='both'?[item('订单导出'),item('库存对账')]:
    [item(mode==='otherJob'?'订单导出':'库存对账',mode==='otherMember'?'乙':'甲')]
  const jobs=list.length?await f.send(list):[]
  await f.pending(jobs.length)
  // A reply about the second task on the first run is not its receipt.
  for(const [i,job] of jobs.entries())if(mode!=='running'||!i)await f.deliver(job,'库存对账已完成。PRIVATE')
  await f.end(kind==='delivery'?'甲已完成库存对账。':'已经把库存对账任务派给甲了。')
  const answer=await last(f)
  assert.ok(answer)
  const matched=['same','running','both'].includes(mode)
  const expected=kind==='delivery'?(!matched||mode==='running'?'delivery':undefined):
    matched?undefined:mode==='none'?'missing':'partial'
  assert.equal(answer.dispatchCheck?.state,expected)
  if(!matched)assert.match(answer.dispatchCheck.detail,/未核实。相关分工登记 0 项/)
  if(mode==='running'&&kind==='delivery'){
    assert.match(answer.dispatchCheck.detail,/登记 1 项，已接单 1 项，已交付 0 项/)
    await f.deliver(jobs[1],'已完成')
    await f.restart()
    const history=(await f.room.sessionInfo('main')).group.find(m=>m.key===answer.key)
    assert.deepEqual(history.dispatchCheck,answer.dispatchCheck)
  }
  if(expected)assert.doesNotMatch(JSON.stringify(answer.dispatchCheck),/PRIVATE|库存对账|订单导出|[0-9a-f-]{32}/)
  assert.equal(f.calls.length,jobs.length)
})

const members=[{id:'a',name:'甲'},{id:'b',name:'乙'}]
function row(run,member,task,kind='delivery'){
  return {run,member,created:1,anchor:'u:q',receipt:{accepted:true},execution:{run,member,task},
    workStatus:{run,evidence:{kind,source:'m:'+run}}}
}
function check(text,projects=[],override={}){
  const answer={key:'a:reply',agent:'leader',originKey:'u:q',time:3,text}
  const group=[answer,...projects.map(p=>({kind:'reply',key:'m:'+p.run,time:2,agent:p.member,run:p.run,...override}))]
  attachDispatchChecks({projects,leader:'leader',members,group},[
    {type:'user/message',data:{source:{kind:'user'},id:'q',content:[{type:'text',text:request}]}},
    {type:'assistant/message',data:{message:{id:'reply'}}},{type:'turn/end',data:{reason:{kind:'completed'}}}
  ])
  return answer.dispatchCheck?.state
}
const exported=row('r1','a','订单导出','accepted')
const pending=row('r2','a','库存对账','receipt')
const done=row('r3','a','库存对账')
const other=row('r4','b','库存对账')
test('passive and active task names, review and separately attributed work must agree',()=>{
  for(const text of ['甲的库存对账任务已完成。','库存对账已由甲完成。','甲已完成库存对账。']){
    assert.equal(check(text,[exported,pending]),'delivery',text)
    assert.equal(check(text,[exported,done]),undefined,text)
  }
  for(const text of ['已给甲派了库存对账任务。','库存对账已交由甲处理。','已经把库存对账任务派给甲了。','我已让甲处理库存对账。']){
    assert.equal(check(text,[exported,other]),'partial',text)
    assert.equal(check(text,[exported,pending]),undefined,text)
  }
  assert.equal(check('甲已完成库存对账，我也已验收。',[exported,done]),'acceptance')
  assert.equal(check('甲已完成库存对账。',[row('only','a','仅做订单导出，不负责库存对账')]),'delivery')
  assert.equal(check('我已验收甲的库存对账任务。',[exported,done]),'acceptance')
  assert.equal(check('甲和乙分别完成了导出和对账。',[exported,other]),undefined)
  assert.equal(check('甲和乙分别完成了对账和导出。',[exported,other]),'delivery')
  assert.equal(check('甲已完成。',[exported,pending]),'delivery')
  assert.equal(check('甲已完成第一项，剩下那项也做完了。',[exported,pending]),'delivery')
  assert.equal(check('甲的两笔分工都已完成。',[exported]),'delivery')
  assert.equal(check('甲已完成订单导出。',[exported,pending]),undefined)
  for(const invalid of [{run:'another'},{agent:'b'},{deleted:true},{edited:true},{time:4}])
    assert.equal(check('甲已完成库存对账。',[done],invalid),'delivery')
})

const samples=[
  '已经把订单导出任务派给甲了。','甲收到我派的任务了。','已安排甲和乙各处理一项任务。',
  '我已经让甲开始改了。','已经叫甲去改了。','我已经交代甲去改了。','已让甲立刻开跑，任务已提交后台。',
  '订单导出已交由甲处理。','订单导出的修复工作已经分配给甲。','订单导出的修复工作已分配给甲和乙。',
  '甲已在后台处理这项任务。','我已经让甲和乙并行处理了。','已把任务分派给甲、乙两人。',
  '两位成员都已经接单了。','甲和乙都已确认接单。','甲已收到我发给他的任务。','甲已完成订单导出修复。',
  '甲的修改已完成，乙的也完成了。','甲和乙分别完成了导出和对账。','甲、乙两人都已完成。',
  '我已经验收了甲提交的结果。','甲和乙的交付都已经通过验收。','甲的交付我已经确认通过。',
  '我已经给甲派发了两项任务。','甲的两笔分工都已完成。','甲的两项任务都完成了。',
  '我已经分别给甲和乙派了任务。','甲已完成，乙也已经交付。','甲已完成第一项，剩下那项也做完了。',
  '甲已完成第一项，第二项已完成。'
]
test('affirmative assignment, start, delivery and acceptance statements need receipts',()=>{
  for(const text of samples)assert.ok(check(text),text)
  assert.equal(check('甲已接单，但还没有交付。'),'missing')
  assert.equal(check('我已经分别给甲和乙派了任务。',[exported,done]),'partial')
  assert.equal(check('甲和乙都已确认接单。',[exported,done]),'execution')
  assert.equal(check('甲的修改已完成，乙的也完成了。',[exported]),'delivery')
  assert.equal(check('我已经验收了甲提交的结果。',[done]),'acceptance')
  assert.equal(check('甲的交付我已经确认通过。',[exported]),undefined)
  assert.equal(check('甲和乙的交付都已经通过验收。',[exported,other]),'acceptance')
})
test('quotes, questions, conditions, intentions and denials never create a warning',()=>{
  for(const projects of [[],[exported],[exported,pending]]){
    for(const text of ['我正在考虑让甲处理。','等你确认后再安排甲。','我没有派给甲。','甲已经接单了吗？',
      '甲的交付还没通过验收。','如果甲已完成，请告诉我。','“甲已完成”只是示例，实际还没开始。',
      '我已经叫甲不要改了。','甲和乙都已确认接单了吗？','如果我已经分别给甲和乙派了任务，请提醒我。',
      '原文是“我已验收了甲提交的结果”。','甲的交付我尚未确认通过。','我已安排好甲和乙的日程。'])
      assert.equal(check(text,projects),undefined,text)
  }
})
