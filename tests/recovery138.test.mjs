import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {fixture,item} from './dispatch-fixture.mjs'
import {sessionActivity} from '../plugin/session-activity.js'
import {Notice} from '../plugin/store.js'
import {toolEvents} from '../plugin/task-evidence.js'

const source=file=>readFileSync(new URL('../frontend/'+file,import.meta.url),'utf8').replace(/export \{.*\}/,'')
const text=(_, ...children)=>children
const ui=runInNewContext(['chat/round-index.mjs','chat/delegation.js','workflow/layout.js'].map(source).join('\n')+
  '\n;({Delegation58,workflowState})',{
    useState:v=>[v,()=>{}],useEffect:()=>{},h:(_,props,...children)=>children,box:text,span:text,
    btn:()=>null,face:()=>null,TaskBody78:null,deadlineTarget:()=>false,statusName:String
  })
const sidebar=f=>sessionActivity(f.room,['main']).entries[0]
const project=async(f,r)=>(await f.room.sessionInfo('main')).projects.find(p=>p.run===r.run)
function observe(f,call){
  const session={id:call.branch,header:{id:call.branch,parentSession:'main',origin:'side'}}
  const monitor=f.room.group.monitor
  const emit=(seq,type,data={})=>monitor.observe(session,{type,seq,data})
  const receive=()=>emit(1,'user/message',{source:{rpcId:call.request}})
  const frame=frame=>monitor.stream({agent:{session},frame})
  return {emit,receive,frame}
}

test('138 the sidebar, main card and team graph distinguish receipt, model wait, execution, approval and closure',async t=>{
  const f=fixture(t,{approval:true})
  const r=await f.room.sessionPost('main',{text:'核对订单',target:f.a})
  const check=async(state,card,tone)=>{
    const data=await f.room.sessionInfo('main'),p=data.projects.find(p=>p.run===r.run)
    const round={anchor:p.anchor,projects:[p],answers58:[],dispatch58:{sender:f.leader},prompt:{text:'核对订单'}}
    const body=ui.Delegation58({sid:'main',data,round,rows:[]})
    assert.ok(body.flat(Infinity).includes(card),JSON.stringify(body))
    assert.equal(ui.workflowState(p,p,false)[0],tone)
    assert.equal(sidebar(f).state,state)
    return p
  }
  await f.wait(r)
  await check('approval','等待你的审批','hold')
  const control=f.room.group.control,received=control.received
  control.received=()=>{} // DSH has not committed the input yet.
  f.flow.approve(r.thread,r.run,'plan',true)
  await f.pending(1)
  control.received=received
  const {receive,emit,frame}=observe(f,f.calls[0])
  await check('waiting','等待接单','wait')
  receive()
  const accepted=await check('running','正在处理','running')
  emit(2,'request/header',{header:{config:f.models[1]}})
  await check('waiting','等待模型响应','wait')
  frame({type:'start',attemptId:1})
  receive()
  frame({type:'chunk',attemptId:1,index:0,chunk:{type:'text-delta',text:'PRIVATE'}})
  const working=await check('running','正在处理','running')
  assert.equal(working.receipt.acceptedAt,accepted.receipt.acceptedAt)
  assert.equal(working.execution.monitor.activity.action,'模型正在生成')
  emit(3,'llm/retry',{retry:1})
  await check('alert','等待请求重试','wait')
  emit(4,'llm/retry-started',{retry:1})
  await check('running','正在处理','running')
  assert.equal(sidebar(f).items[0].detail,'请求重试中')
  await f.deliver(r,'订单已核对。')
  await check('approval','等待你的审批','hold')
  f.flow.approve(r.thread,r.run,'final',true)
  await f.wait(r)
  await check('done','成员已交付','done')
  assert.equal(f.calls.length,1)
})

test('138 late model telemetry after a disconnect and racing reassignment cannot rewrite either receipt',async t=>{
  const f=fixture(t)
  const first=await f.room.sessionPost('main',{text:'核对库存',target:f.a})
  await f.pending(1)
  const {receive,emit}=observe(f,f.calls[0])
  receive()
  emit(2,'request/header',{header:{config:f.models[1]}})
  const sample=()=>f.db.get('SELECT seq,data FROM group_samples WHERE run=?',first.run)
  const original=sample()
  assert.equal(original.seq,2)
  await f.deliver(first,new Notice('STREAM_CLOSED'))
  const race=await Promise.allSettled([f.act(first,'reassign',{target:f.b}),f.act(first,'reassign',{target:f.b})])
  assert.equal(race.filter(r=>r.status==='fulfilled').length,1)
  const next=race.find(r=>r.status==='fulfilled').value
  await f.pending(2)
  await f.deliver(next,'乙已核实库存。')
  receive()
  emit(3,'llm/retry',{retry:1})
  emit(4,'assistant/message',{message:{source:{provider:'late',model:'late'}}})
  assert.deepEqual(sample(),original)
  await f.restart()
  assert.equal((await project(f,first)).receipt.nextRun,next.run)
  assert.equal((await project(f,next)).receipt.state,'done')
  assert.equal(f.db.detail(next.thread).messages.filter(m=>m.kind==='reply').length,1)
  assert.deepEqual(sidebar(f).items.map(i=>i.name),['乙'])
  assert.equal(f.calls.length,2)
})

test('138 a reply without an input receipt stays unconfirmed after late acknowledgement and restart',async t=>{
  const f=fixture(t),control=f.room.group.control,received=control.received
  control.received=()=>{}
  const r=await f.room.sessionPost('main',{text:'查验库存',target:f.a})
  await f.pending(1)
  control.received=received
  const {receive}=observe(f,f.calls[0])
  await f.deliver(r,'无法匹配接单记录')
  receive()
  await f.restart()
  const p=await project(f,r)
  assert.equal(p.receipt.state,'unconfirmed')
  assert.equal(ui.workflowState(p,p,false)[0],'error')
  assert.equal(sidebar(f).state,'attention')
  assert.equal(f.calls.length,1)
})

test('138 duplicate delivery and recovery signals never repeat a recorded write',async t=>{
  const f=fixture(t)
  f.user('order','核对订单')
  const [r]=await f.send([item('核对订单')])
  await f.pending(1)
  await f.end('已安排')
  const {receive}=observe(f,f.calls[0])
  receive();receive()
  const trace=toolEvents(f.db),op={name:'write',arguments:{file_path:'PRIVATE'}}
  trace.begin(op,{project:{kind:'team'},thread:r.thread,agent:f.a})
  trace.end(op,false)
  await f.restart()
  await Promise.all([f.flow.recover(),f.flow.recover()])
  await f.restart()
  assert.equal(f.calls.length,1)
  assert.equal((await project(f,r)).receipt.state,'interrupted')
  assert.equal(f.db.get('SELECT count(*) n FROM workspace_tool_events WHERE run=?',r.run).n,1)
  assert.equal(f.db.get('SELECT count(*) n FROM group_deliveries WHERE run=?',r.run).n,1)
  assert.doesNotMatch(JSON.stringify(sidebar(f)),/PRIVATE/)
})

test('138 one active parallel branch keeps the session running while the other waits on its model',async t=>{
  const f=fixture(t)
  f.user('A','核对订单和库存')
  const [a,b]=await f.send([item('核对订单'),item('核对库存','乙')])
  await f.pending(2)
  await f.end('已安排')
  const {receive,emit}=observe(f,f.calls.find(c=>c.task.run===a.run))
  receive()
  emit(2,'request/context',{contextWindow:2000})
  assert.equal(sidebar(f).state,'running')
  assert.deepEqual(sidebar(f).items.map(i=>i.state),['running','waiting'])
  await f.deliver(b,'库存已核对')
  assert.equal(sidebar(f).state,'waiting')
  assert.equal(f.notices.length,0)
  await f.deliver(a,'订单已核对')
  assert.equal(sidebar(f).state,'summary')
  await f.end('核对完成')
  assert.equal(sidebar(f).state,'done')
  assert.equal(f.notices.length,1)
})
