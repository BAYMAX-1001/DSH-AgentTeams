import assert from 'node:assert/strict'
import test from 'node:test'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {controlIntent,followIntent} from '../plugin/group-followups.js'

const scope=f=>({session:'main',bindingId:f.room.workspace.route('main').bindingId,team:f.team,confirmed:true})
const work=f=>f.room.group.control.work
const observe=(f,m=f.events.at(-1).data)=>observeTeamInput(f.room.group,f.main.session,m)
const image={type:'image',attachment:{attachmentId:'id',name:'继续修复.png',mediaType:'image/png',bytes:3}}
const logs='日志：'+'x'.repeat(2100)+'\n先停止整个计划\n继续修复'
const cancel='先撤掉修复这一步，保留调查'
const gates=['定位完发我看一眼，我点头了再修','先出分析报告，修复等我说了再做','先别改，等我确认。\n\n'+logs]

async function start(f,id='A',topic='订单导出',member='甲'){
  const goal='核对并修正'+topic
  f.user(id,goal)
  const draft=await f.call('group_plan',{op:'draft',goal,tasks:[
    {id:'look',task:'核实'+topic+'问题',member},
    {id:'fix',task:'修正'+topic+'逻辑',member:'乙',after:['look']}
  ]})
  await f.end('已安排排查')
  if(draft.state==='draft')await f.room.group.workflow.act({...scope(f),...draft,op:'confirm'})
}
async function say(f,id,text,parts=[]){
  f.user(id,text,parts)
  const result=observe(f)
  await f.end('已收到')
  return result
}
const deliver=(f,index=0)=>f.deliver({run:f.calls[index].task.run,thread:f.calls[index].task.id},'确认只读取了第一页。')

test('124.1 keep clauses, quoted commands, questions and forwarded material cannot stop or grant',()=>{
  for(const text of ['不用改之前的计划，正常继续','原计划不要改，照常推进','订单号别改，收货人换为客户名',
    '别停，按原计划继续','不要撤掉修复，保留调查','同事转发继续修复','同事说：我点头了再修',
    '你说的“修复等我确认”是什么意思？','我点头了再修吗？',
    '> 我点头了再修','转发消息：\n先撤掉修复这一步，保留调查','【转发】\n等我确认',
    '2026-01-01 12:00 [INFO] 等我确认','继续修复。\n\n'+logs,'\x60\x60\x60\n先别改\n\x60\x60\x60\n继续修复',
    '引用：'+cancel+'\n'+logs,'附件内容：恢复修复','日志：'+cancel+'\n\n继续修复']){
    assert.equal(controlIntent(text),undefined,text.slice(0,32))
    assert.ok(!['repair','cancel','hold','resume'].includes(followIntent(text)?.kind))
  }
  for(const text of ['取消修复任务，调查继续','先给我分析，撤掉修复','撤掉修复这一步，保留调查']){
    const intent=controlIntent(text)
    assert.equal(intent.kind,'cancel')
    assert.equal(intent.repairOnly,true)
  }
  for(const text of [logs+'\n\n修复等我说了再做','转发：\n继续修复\n我的要求：我点头了再修',
    '不用改之前的计划，修复等我确认','> 继续修复\n先发我看，我点头了再修']){
    const intent=controlIntent(text)
    assert.equal(intent.kind,'hold')
    assert.equal(intent.repairOnly,true)
    assert.equal(intent.confirmation,true)
    assert.equal(intent.planOnly,undefined)
  }
})

for(const [i,text] of [...gates,cancel].entries())test('124.1 late evidence, restart and fresh resume · '+text.slice(0,18),async t=>{
  const f=fixture(t)
  await start(f)
  await f.pending(1)
  f.user('gate',text,i===2?[image]:[])
  const m=f.events.at(-1).data
  assert.equal(work(f).effective('main','u:A').scope,'writes')
  const result=observe(f,m)
  assert.equal(result.mode,'hold')
  assert.match(result.message,text===cancel?/撤销自动修复/:/等待你确认/)
  assert.equal(observe(f,m).revision,1)
  assert.equal(f.calls[0].signal.aborted,false)
  await f.end('继续修复')
  await deliver(f)
  await f.restart()
  await f.room.group.workflow.recover()
  assert.equal(f.calls.length,1)
  const state=await f.room.sessionInfo('main')
  const notice=state.workNotices.filter(n=>n.source==='u:gate')
  assert.equal(notice.length,1)
  assert.equal(notice[0].message,state.workControls[0].message)
  assert.equal(state.workflows[0].tasks[0].status,'done')
  assert.match(state.workflows[0].tasks[1].reason,/暂停/)
  await say(f,'misleading','转发消息：继续修复')
  await say(f,'media','继续修复',[image])
  await say(f,'preserve','不用改之前的计划，正常继续')
  if(text===cancel)assert.equal((await say(f,'bare','继续')).failed,true)
  assert.equal(work(f).state('main','u:A').revision,1)
  assert.equal(f.calls.length,1)
  assert.equal((await say(f,'resume','恢复修复')).mode,'release')
  await f.pending(2)
  assert.equal(f.calls[1].member.id,f.b)
})

test('124.1 explicit topic restrains only the named work and keeps the other dispatch moving',async t=>{
  const f=fixture(t)
  await start(f)
  await start(f,'B','发票导出','乙')
  await f.pending(2)
  const result=await say(f,'gate','订单导出的修复等我说了再做，发票导出继续')
  assert.equal(result.anchor,'u:A')
  assert.equal(work(f).effective('main','u:B'),undefined)
  await deliver(f)
  await deliver(f,1)
  await f.pending(3)
  assert.equal(work(f).key('main',f.calls[2].task.run),'u:B')
})

test('124.1 a partial module reference needs a choice, an unrelated topic does not freeze work',async t=>{
  const f=fixture(t)
  await start(f)
  await f.pending(1)
  assert.equal(await say(f,'other','发票导出先别改，等我确认'),undefined)
  assert.equal(work(f).effective('main','u:A'),undefined)
  const pick=await say(f,'gate','导出模块的修复等我确认')
  assert.deepEqual(pick.choices.map(c=>c.anchor),['u:A'])
  assert.equal(work(f).state('main','u:A'),undefined)
  assert.equal(work(f).effective('main','u:A').scope,'writes')
  await deliver(f)
  await f.room.group.workflow.recover()
  assert.equal(f.calls.length,1)
  await work(f).act({...scope(f),op:'choose',source:pick.source,version:pick.version,anchor:'u:A'})
  assert.equal(work(f).state('main','u:A').mode,'hold')
})

test('124.1 long user restrictions also survive re-reading a conditional repair grant',async t=>{
  const f=fixture(t)
  f.user('A','排查订单导出遗漏')
  const [job]=await f.send([item('只读核对分页')])
  await f.pending(1)
  await f.end('已安排排查')
  await say(f,'grant','定位到问题后直接修复，然后跑一遍测试')
  await say(f,'gate',gates[2],[image])
  assert.equal(f.db.get("SELECT state FROM group_addenda WHERE source='u:grant'").state,'held')
  await f.deliver(job,'验收1：通过 | 实测导出 120 笔缺失 70 笔。')
  const notice=parse(f.notices.at(-1))
  assert.equal(notice.held,true)
  assert.equal(notice.repair,undefined)
  assert.equal(notice.followups.find(row=>row.source==='u:gate').text,'先别改，等我确认。')
  assert.equal(f.calls.length,1)
})

test('124.1 a dispatched write stays marked for inspection after abort and restart',async t=>{
  const f=fixture(t)
  await start(f)
  await f.pending(1)
  await deliver(f)
  await f.pending(2)
  const result=await say(f,'gate',cancel)
  assert.equal(result.inFlight,1)
  assert.match(result.message,/写入需核对/)
  assert.equal(f.calls[1].signal.aborted,true)
  await f.wait({thread:f.calls[1].task.id})
  await f.restart()
  const state=await f.room.sessionInfo('main')
  assert.match(state.workNotices.find(n=>n.source==='u:gate').message,/写入任务已发出，请核对实际结果/)
  assert.equal(f.calls.length,2)
})
