import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {attachDispatchChecks} from '../plugin/dispatch-proof.js'

const request='请让甲完成订单导出，让乙检查库存对账。'
const lines=[
  '已让甲做订单导出，也让乙做库存对账。',
  '我已经把订单导出交给甲，库存对账交给乙。',
  '订单导出和库存对账均已派发。'
]
for(const text of lines)for(const mode of ['none','one','delivered','both'])
test('compound dispatch · '+mode+' · '+text,async t=>{
  const f=fixture(t)
  f.user('q',request)
  const tasks=[item('订单导出'),item('库存对账','乙')].slice(0,mode==='both'?2:mode==='none'?0:1)
  const jobs=tasks.length?await f.send(tasks):[]
  await f.pending(jobs.length)
  if(mode==='delivered')await f.deliver(jobs[0],'订单导出完成，库存对账已交付。PRIVATE')
  await f.end(text)
  const answer=(await f.room.sessionInfo('main')).group.find(m=>m.key.startsWith('a:'))
  assert.equal(answer.text,text)
  assert.equal(answer.dispatchCheck?.state,mode==='none'?'missing':mode==='both'?undefined:'partial')
  if(answer.dispatchCheck)assert.doesNotMatch(answer.dispatchCheck.detail,/PRIVATE|订单导出|库存对账|[0-9a-f-]{32}/u)
  assert.equal(f.calls.length,tasks.length)
  assert.equal(f.db.get('SELECT count(*) n FROM group_dispatches').n,tasks.length)
})

function row(run,member,task,kind='delivery'){
  return {run,member,anchor:'u:q',created:1,receipt:{accepted:true,run,member},
    execution:{run,member,task},workStatus:{run,evidence:{kind,source:'m:'+run}}}
}
const a=row('one','a','订单导出')
const b=row('two','b','库存对账')
const both=row('both','a','完成订单导出并处理库存对账')
function inspect(text,projects,input=request){
  const answer={key:'a:r',originKey:'u:q',agent:'lead',time:3,text}
  const members=[{id:'a',name:'甲'},{id:'b',name:'乙'}]
  const group=[answer,...projects.map(p=>({key:'m:'+p.run,run:p.run,kind:'reply',agent:p.member,time:2}))]
  attachDispatchChecks({leader:'lead',group,projects,members},[
    {type:'user/message',data:{source:{kind:'user'},id:'q',content:[{type:'text',text:input}]}},
    {type:'assistant/message',data:{message:{id:'r'}}},
    {type:'turn/end',data:{reason:{kind:'completed'}}}
  ])
  return answer.dispatchCheck?.state
}

test('separate clauses and lists require the right pairings in the current turn',()=>{
  for(const text of [...lines,'已让甲做订单导出，乙做库存对账。','已安排甲和乙分别处理订单导出和库存对账。',
    '我已把订单导出和库存对账分别交给甲和乙。']){
    for(const projects of [[both],[a,{...b,anchor:'u:old'}],[a,{...b,created:4}],
      [a,row('other','b','订单导出')],[row('x','a','库存对账'),row('y','b','订单导出')]])
      assert.equal(inspect(text,projects),'partial',text)
    assert.equal(inspect(text,[b,a]),undefined,text)
  }
  const pair='请让甲和乙分别完成订单导出和库存对账。'
  assert.equal(inspect(lines[2],[both],pair),'partial')
  assert.equal(inspect(lines[2],[b,a],pair),undefined)
  assert.equal(inspect(lines[2],[a],'请正式派单。'),'partial')
  assert.equal(inspect(lines[2],[b,a],'请正式派单。'),undefined)
})

test('multiple objects in one assignment do not imply multiple runs',()=>{
  const single='请让甲一起处理订单导出和库存对账。'
  for(const text of [lines[2],'已安排甲分别处理订单导出和库存对账。','甲已完成订单导出和库存对账。']){
    assert.equal(inspect(text,[both],single),undefined,text)
    assert.equal(inspect(text,[a,row('b','a','库存对账')],single),undefined,text)
    assert.equal(inspect(text,[a],single),text.startsWith('甲')?'delivery':'partial',text)
  }
  assert.equal(inspect(lines[2],[a,b],single),'partial')
  assert.equal(inspect('已给甲派了两项任务。',[both],single),'partial')
})

test('acceptance of a job and delivery need different evidence for each member',()=>{
  const unreceived={...b,receipt:{accepted:false}}
  const running=row('two','b','库存对账','running')
  assert.equal(inspect(lines[0],[a,unreceived]),undefined)
  for(const text of ['甲已接单。乙也已接单。','乙那边已经跑起来了。','乙正在处理库存对账。']){
    for(const bad of [unreceived,{...b,receipt:a.receipt}])assert.equal(inspect(text,[a,bad]),'execution',text)
    assert.equal(inspect(text,[a,running]),undefined,text)
  }
  for(const text of ['甲已完成订单导出，乙已完成库存对账。','甲已完成订单导出。库存对账也做完了。']){
    for(const projects of [[a],[a,running],[a,{...b,receipt:a.receipt}],[a,{...b,workStatus:a.workStatus}]])
      assert.equal(inspect(text,projects),'delivery',text)
    assert.equal(inspect(text,[a,b]),undefined,text)
  }
  assert.equal(inspect('甲的订单导出已完成，乙还没开始。',[]),'delivery')
  assert.equal(inspect('甲的订单导出已完成，乙还没开始。',[a]),undefined)
})

test('intentions, denials and questions do not inherit an affirmative dispatch',()=>{
  for(const text of ['我计划让甲做订单导出，也让乙做库存对账。','我还没让甲做订单导出，也没让乙做库存对账。',
    '如果我已经把订单导出交给甲，库存对账交给乙。','订单导出和库存对账均已派发了吗？',
    '“已让甲做订单导出，也让乙做库存对账。”','订单导出和库存对账均未派发。'])
    assert.equal(inspect(text,[]),undefined,text)
  for(const text of ['已让甲做订单导出，计划让乙做库存对账。','订单导出已交给甲，库存对账稍后交给乙。',
    '已让甲做订单导出，还没让乙做库存对账。','已让甲做订单导出，是否需要让乙做库存对账？',
    '已让甲做订单导出。也让乙做库存对账。','已让甲做订单导出，乙还未接单。',
    '已让甲做订单导出，我已决定让乙做库存对账。'])
    assert.equal(inspect(text,[a]),undefined,text)
})
