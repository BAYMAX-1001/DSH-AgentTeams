import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'
import {attachDispatchChecks} from '../plugin/dispatch-proof.js'

const request='请让甲和乙分别完成导出和对账'
test('157 assertions are reported without creating any assignments',async t=>{
  const f=fixture(t)
  const samples=[
    ['我已给甲派了两单。','missing'],
    ['甲和乙已经分别接单。','missing'],
    ['两个任务都已经做完了。','delivery'],
    ['我已验收甲的交付。','delivery'],
    ['甲和乙均已接到任务。','missing'],
    ['我已经安排好甲和乙的任务了。','missing'],
    ['甲的订单导出任务已经完成。','delivery'],
    ['我计划给甲派两单。'],['我还没给甲派单。'],['甲和乙已经分别接单了吗？'],
    ['请核实甲和乙均已接到任务。'],['如果甲的订单导出任务已经完成，我就会验收。'],
    ['我准备验收甲的交付。'],['我已验收甲的交付，但实际没有验收。'],
    ['我自己已经完成两个任务。'],['我已安排好甲和乙的日程。'],
    ['我已验收甲的交付说明文档。'],['甲已接到任务取消通知。'],
    ['两个任务都已经做完了。',undefined,'请你自己整理材料。']
  ]
  for(const [i,[text,,input=request]] of samples.entries()){
    f.user('q'+i,input)
    await f.end(text)
  }
  const replies=(await f.room.sessionInfo('main')).group.filter(m=>m.key.startsWith('a:'))
  assert.equal(replies.length,samples.length)
  for(const [i,[text,state]] of samples.entries())assert.equal(replies[i].dispatchCheck?.state,state,text)
  assert.equal(f.calls.length,0)
  assert.equal(f.db.get('SELECT count(*) n FROM group_dispatches').n,0)
})

const row=(run,member,kind)=>({
  run,member,anchor:'u:q',created:1,receipt:{accepted:kind!=='registered'},
  workStatus:{run,evidence:{kind,source:'m:'+run}}
})
const a=row('r1','a','accepted'),b=row('r2','b','delivery')
const pending=row('r3','a','running'),second=row('r4','a','delivery')
function inspect(text,projects,input=request){
  const answer={key:'a:reply',agent:'leader',originKey:'u:q',time:3,text}
  const data={projects,leader:'leader',members:[{id:'a',name:'甲'},{id:'b',name:'乙'}],
    group:[answer,...projects.map(p=>({kind:'reply',key:p.workStatus.evidence.source,time:2}))]}
  const before=structuredClone(projects)
  attachDispatchChecks(data,[
    {type:'user/message',data:{source:{kind:'user'},id:'q',content:[{type:'text',text:input}]}},
    {type:'assistant/message',data:{message:{id:'reply'}}},
    {type:'turn/end',data:{reason:{kind:'completed'}}}
  ])
  assert.deepEqual(projects,before)
  return answer.dispatchCheck?.state
}

test('157 a second assignee needs matching registration, acceptance and review',()=>{
  for(const text of ['甲和乙均已接到任务。','甲和乙已经分别接单。']){
    assert.equal(inspect(text,[a,second]),'execution')
    assert.equal(inspect(text,[a,row('r2','b','registered')]),'execution')
    assert.equal(inspect(text,[a,b]),undefined)
  }
  for(const text of ['已安排甲去处理，乙的部分也已派出。','我已经安排好甲和乙的任务了。']){
    assert.equal(inspect(text,[a,second]),'partial')
    assert.equal(inspect(text,[a,b]),undefined)
  }
  assert.equal(inspect('两个任务都已经做完了。',[a,second]),'delivery')
  assert.equal(inspect('两个任务都已经做完了。',[a,b]),undefined)
  assert.equal(inspect('我已验收甲和乙的交付。',[a,b]),'acceptance')
  assert.equal(inspect('乙已交付，验收已通过。',[a,b]),'acceptance')
  assert.equal(inspect('我已验收甲的交付。',[a,b]),undefined)
})

test('157 numbered claims count assignments only, not files or orders',()=>{
  const own='请让甲分别完成两项任务'
  for(const text of ['甲已完成第一个，第二个也已经完成了。','甲的两项任务均已完成。','两个任务都已经做完了。']){
    assert.equal(inspect(text,[a],own),'delivery')
    assert.equal(inspect(text,[a,pending],own),'delivery')
    assert.equal(inspect(text,[a,second],own),undefined)
  }
  for(const text of ['甲已接到两项任务。','甲已完成第一项，第二项还在运行。']){
    assert.equal(inspect(text,[a],own),'execution')
    assert.equal(inspect(text,[a,pending],own),undefined)
  }
  assert.equal(inspect('我已给甲派了两单。',[a,b]),'partial')
  assert.equal(inspect('我已给甲派了两单。',[a,pending]),undefined)
  assert.equal(inspect('我已给甲和乙各派了两单。',[a,b]),'partial')
  assert.equal(inspect('我已验收甲的两项交付。',[a,second]),'acceptance')
  assert.equal(inspect('甲已完成第一个文件，第二个也已经完成了。',[a]),undefined)
  assert.equal(inspect('甲已完成两单订单的修改。',[a]),undefined)
  assert.equal(inspect('甲已完成第一项，我也已完成分析。',[a]),undefined)
})
