import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {dispatch} from '../plugin/index.js'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {pendingActivity} from '../plugin/session-activity.js'

const truncated='根因是读取时被截断在2000字符。'
const request='1. 分析文档内容缺失的原因。2. 提供完整原文和修复建议。'
const wrong='1. 根因是解析错误。'
async function setup(t,original=truncated,input=request){
  const f=fixture(t)
  f.ctx.workingDirectory={get:s=>s.header.cwd}
  f.user('A',input)
  const [job]=await f.send([item('核对订单数据','甲')])
  await f.pending(1)
  await f.end('已派发')
  await f.deliver(job,original)
  await f.end(wrong)
  if(f.notices.length>1)await f.end(wrong)
  const view=()=>f.room.sessionInfo('main')
  const data=await view(),p=data.projects[0],choice=p.summaryChoice
  assert.ok(p.summaryGap)
  assert.ok(choice?.version,p.summaryGap)
  assert.deepEqual(choice.runs,[job.run])
  const act=(op,patch)=>dispatch(f.db,f.flow,f.room.runtime,{action:'groupSummaryWake',op,
    session:'main',bindingId:data.bindingId,team:f.team,leader:f.leader,run:job.run,confirmed:true,version:choice.version,...patch},{team:f.room})
  return Object.assign(f,{actSummary:act,view,data,job,choice})
}
test('149 summary gap: read only within the receipt scope, never write or dispatch',async t=>{
  const f=await setup(t)
  assert.equal(f.choice.reread,true)
  assert.equal(pendingActivity(f.data).pending,1)
  const count=f.notices.length
  await f.actSummary('reread')
  const m=f.notices.at(-1)
  assert.equal(f.notices.length,count+1)
  assert.equal(m.source.summaryOnly,true)
  assert.equal(m.source.reread,true)
  assert.match(parse(m).summaryGap,/截断/)
  assert.deepEqual(parse(m).results[0].actions,[])
  const guard=(name,file_path)=>f.hooks.guard({agent:f.main,name,arguments:{file_path}})
  const scoped='deliverables/'+f.job.run+'/raw.txt'
  assert.equal(guard('read',scoped),undefined)
  assert.ok(guard('write',scoped))
  assert.ok(guard('read','deliverables/other/raw.txt'))
  assert.ok(guard('read','outside.csv'))
  for(const name of ['write','edit','group_mention','group_review','group_plan','pwsh'])assert.ok(f.guard(name),name)
  await assert.rejects(f.actSummary('summary'))
  await f.end('1. '+truncated+'\n2. 建议分段读取，尚未核实尾部。')
  assert.equal(f.calls.length,1)
  assert.equal(f.notices.length,count+1)
  assert.equal(f.state(f.job).state,'done')
  assert.equal((await f.view()).projects[0].summaryGap,undefined)
})
test('149 summary gap: exact reply adoption, stale decisions and restart',async t=>{
  const f=await setup(t)
  const count=f.notices.length
  for(const patch of [{session:'other'},{leader:f.b},{bindingId:'old'},{run:'foreign'},{version:'stale'},{confirmed:false}])
    await assert.rejects(f.actSummary('adopt',patch))
  await f.actSummary('adopt')
  await assert.rejects(f.actSummary('reread'))
  await f.restart()
  const data=await f.view(),p=data.projects[0]
  assert.equal(p.summaryAdopted,true)
  assert.equal(p.summaryGap,f.data.projects[0].summaryGap)
  assert.equal(pendingActivity(data).pending,0)
  assert.ok(!data.group.find(m=>m.key==='u:A').delivery80?.closed)
  assert.equal(f.notices.length,count)
  assert.equal(f.calls.length,1)
  assert.deepEqual(p.receipt.actions,f.data.projects[0].receipt.actions)
  f.events.findLast(e=>e.type==='assistant/message').data.message.content[0].text='1. 根因是另一个解析问题。'
  const updated=(await f.view()).projects[0]
  assert.ok(!updated.summaryAdopted)
  assert.notEqual(updated.summaryChoice.version,f.choice.version)
  await assert.rejects(f.actSummary('adopt'))
})
test('149 ordinary missing answer: one manual correction only and local rework retained',async t=>{
  const f=await setup(t,'根因是文件名为空。')
  assert.equal(f.choice.reread,false)
  await assert.rejects(f.actSummary('reread'))
  const count=f.notices.length
  const results=await Promise.allSettled(Array.from({length:12},()=>f.actSummary('summary')))
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(f.notices.length,count+1)
  assert.equal(f.notices.at(-1).source.summaryOnly,true)
  assert.equal(f.notices.at(-1).source.reread,false)
  assert.ok(f.guard('read'))
  await f.end(wrong)
  const data=await f.view(),p=data.projects[0]
  assert.ok(p.receipt.actions.includes('rework'))
  assert.ok(p.summaryChoice)
  assert.notEqual(p.summaryChoice.version,f.choice.version)
  await assert.rejects(f.actSummary('adopt'))
  assert.equal(f.calls.length,1)
  assert.equal(f.notices.length,count+1)
})

test('149 all completed members kept on the same correction, historical replies remain linked',async t=>{
  const f=fixture(t)
  f.user('A',request)
  const jobs=await f.send([item('检查第一份数据','甲'),item('检查第二份数据','乙')])
  await f.pending(2)
  await f.end('已派发')
  for(const job of jobs)await f.deliver(job,truncated)
  await f.end(wrong)
  if(f.notices.length>1)await f.end(wrong)
  const view=()=>f.room.sessionInfo('main')
  const data=await view()
  const p=data.projects.find(p=>p.summaryChoice)
  assert.ok(p?.summaryChoice)
  assert.deepEqual(new Set(p.summaryChoice.runs),new Set(jobs.map(j=>j.run)))
  const answerKeys=d=>d.group.filter(m=>m.replyTo==='u:A'&&m.key.startsWith('a:')).map(m=>m.key)
  const act=()=>f.dispatch.alerts.act({session:'main',bindingId:data.bindingId,team:f.team,leader:f.leader,
    run:p.run,confirmed:true,version:p.summaryChoice.version,op:'summary'})
  f.main.status='running'
  await assert.rejects(act())
  f.main.status='idle'
  await act()
  assert.equal(f.notices.at(-1).source.summaryOnly,true)
  assert.equal(parse(f.notices.at(-1)).results.length,2)
  await f.end(wrong)
  assert.deepEqual(answerKeys(await view()).slice(0,-1),answerKeys(data))
  assert.equal(f.calls.length,2)
})
test('149 pure disagreement stays non-blocking with manual choices',async t=>{
  const f=await setup(t,truncated,'分析文档内容缺失的原因')
  const p=f.data.projects[0]
  assert.equal(p.summaryReview,true)
  assert.equal(f.choice.reread,true)
  assert.equal(pendingActivity(f.data).pending,0)
  await f.actSummary('adopt')
  assert.equal((await f.view()).projects[0].summaryAdopted,true)
})
test('149 composer exposes scoped choices and keeps the existing rework editor',async t=>{
  const f=await setup(t),p=f.data.projects[0],requests=[],hooks=[]
  const source=readFileSync(new URL('../frontend/tasks/controls.js',import.meta.url),'utf8')
  let offset
  const h=(type,props,...children)=>({type,props,children})
  const GroupControls=runInNewContext(source+';GroupControls',{
    h,box:(className,...children)=>h('div',{className},...children),
    btn:(label,onClick,className,disabled)=>h('button',{onClick,className,disabled},label),
    useRef:value=>hooks[offset++]??={current:value},useEffect(){},
    useState:value=>{const i=offset++;if(!(i in hooks))hooks[i]=value;return [hooks[i],v=>hooks[i]=v]},
    replacementMembers:()=>[],deadlineAction(){},refresh(){},
    api:(action,body)=>requests.push({action,...body})
  })
  const flat=node=>node?.type?[node,...node.children.flatMap(flat)]:[]
  const render=()=>{
    offset=0
    const rows=flat(GroupControls({sid:'main',data:f.data,p}))
    return rows.filter(n=>n.type==='button'||n.type==='textarea')
  }
  const labels=['只读补读并重新汇总','仅重新汇总','采用本次汇总（不验收）','局部返工']
  assert.deepEqual(render().map(n=>n.children[0]),labels)
  for(const [index,op] of ['reread','summary','adopt'].entries()){
    await render()[index].props.onClick()
    const r=requests.at(-1)
    assert.equal(r.action,'groupSummaryWake')
    assert.equal(r.run,p.run)
    assert.equal(r.version,p.summaryChoice.version)
    assert.equal(r.confirmed,true)
    assert.equal(r.op,op)
  }
  p.summaryChoice.reread=false
  assert.deepEqual(render().map(n=>n.children[0]),labels.slice(1))
  render().at(-1).props.onClick()
  assert.equal(render()[0].type,'textarea')
  assert.equal(requests.length,3)
})
