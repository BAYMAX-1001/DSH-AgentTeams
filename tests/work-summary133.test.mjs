import test from 'node:test'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {reportProgress} from '../plugin/group-progress.js'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {Notice} from '../plugin/store.js'
import {workSummary} from '../plugin/group-work-summary.js'
import {toolEvents} from '../plugin/task-evidence.js'
import {listActivity,pendingActivity} from '../plugin/session-activity.js'
import {leaderInbox80} from '../plugin/inbox-model.js'
import {teamRounds37} from '../frontend/chat/round-index.mjs'

test('133 a previous public completion is independent of the latest action, edits and corrections',()=>{
  const steps=[{title:'核对字段',state:'done'},{title:'比对笔数',state:'active'}]
  const p={name:'甲',run:'r',member:'a',status:'running',progress:[{time:2,steps},{time:4,text:'修订中'}],
    receipt:{accepted:true,acceptedAt:1},execution:{run:'r',task:'核对订单',waitingFor:[],monitor:{}}}
  const summary=()=>workSummary(p,new Map(),new Map())
  assert.deepEqual(summary().previousAchievement,{at:2,title:'核对字段'})
  assert.equal(summary().milestone,undefined)
  assert.equal(workSummary(p,new Map(),new Map(),false).previousAchievement,undefined)
  for(const key of ['edited','deleted','run','agent']){
    p.progress[0][key]=true
    assert.equal(summary().previousAchievement,undefined)
    delete p.progress[0][key]
  }
  p.receipt.paused=true
  assert.equal(summary().previousAchievement,undefined)
  p.receipt.paused=false
  p.progress.push({time:5,steps:[{title:'重新核对',state:'active'}]},{time:6,text:'比对中'})
  assert.equal(summary().previousAchievement,undefined)
  p.receipt.state='replaced'
  assert.equal(summary(),undefined)
})

async function start(t){
  const f=fixture(t)
  f.user('root','计算金额并核对')
  const [job]=await f.send([item('统计金额')])
  await f.pending(1)
  await f.end('已交给甲')
  return {f,job}
}

test('133 an available leader retry stays in tracking until the leader asks for input',async t=>{
  const {f,job}=await start(t)
  await f.deliver(job,new Notice('TIMEOUT'))
  const data=await f.room.sessionInfo('main')
  const p=data.projects.find(p=>p.run===job.run)
  assert.equal(p.workStatus.next.owner,'负责人')
  const inbox=leaderInbox80(data,teamRounds37(data),()=>false)
  assert.equal(inbox.pending.length,0)
  assert.equal(inbox.tracking.length,1)
  assert.equal(pendingActivity(data).pending,0)
  assert.equal((await listActivity(f.room,['main'])).entries[0].pending||0,0)
  await f.call('group_review',{decisions:[{action:'ask',run:job.run,reason:'请选择口径'}]})
  await f.end('请确认')
  assert.equal(pendingActivity(await f.room.sessionInfo('main')).pending,1)
})

for(const state of ['unknown','notRun','confirmed'])test('133 tool outcome '+state,async t=>{
  const {f,job}=await start(t)
  const trace=toolEvents(f.db)
  const exec={name:state==='confirmed'?'grep':'pwsh',arguments:{command:'PRIVATE'}}
  const link={thread:job.thread,agent:f.a,run:job.run,project:{kind:'team'}}
  trace.begin(exec,link,state==='notRun'?'denied':undefined)
  if(state==='confirmed')trace.end(exec,false,link)
  await f.deliver(job,Object.assign(new Notice('网络中断'),{interruption:'NETWORK'}))
  const receipt=async()=>(await f.room.sessionInfo('main')).projects.find(p=>p.run===job.run).receipt
  const r=await receipt()
  assert.equal(r.operationOutcome?.state,state)
  assert.doesNotMatch(r.operationOutcome.label,/PRIVATE/)
  if(state==='unknown'){
    for(const op of ['retry','takeover','remaining','reassign']){
      assert.ok(!r.actions.includes(op))
      await assert.rejects(f.act(job,op,{target:f.b}))
    }
    await f.restart()
    assert.equal((await receipt()).operationOutcome.state,'unknown')
    assert.equal(f.calls.length,1)
  }
})

test('133 the original member row separates earlier public results from current work',async t=>{
  const {f,job}=await start(t)
  reportProgress(f.db,job.run,'one',{text:'字段已核对',steps:[{title:'金额列',state:'done'}]})
  reportProgress(f.db,job.run,'two',{text:'修订中'})
  const data=await f.room.sessionInfo('main'),p=data.projects.find(p=>p.run===job.run)
  assert.equal(p.workStatus.previousAchievement.title,'金额列')
  assert.equal(p.workStatus.previousAchievement.at,p.progress[0].time)
  const noop=()=>'',join=(tag,...values)=>values.flat().filter(Boolean).join(' ')
  const render=runInNewContext(readFileSync(new URL('../frontend/chat/task-card.js',import.meta.url),'utf8')+';TaskBody78',{
    h:(tag,props,...values)=>join(tag,...values),box:join,span:join,React:{Fragment:'fragment'},glyph:noop,face:noop,
    flowIndex75:()=>({byRun:new Map()}),pendingResults86:()=>[],teamRounds37:noop,elapsed:noop,workerReceipts107:noop,
    useState:v=>[v,noop],statusName:String,roundExcerpt37:String,RunAlert80:noop,WorkControls:noop,DeliveryClose80:noop
  })
  const display={}
  const card=()=>render({sid:'main',data:{members:[]},round:{anchor:'u:root',prompt:{},projects:[p]},projects:[p],display})
  assert.doesNotMatch(card(),/上次成员汇报已完成/)
  display.openRuns=new Set([JSON.stringify(['u:root',p.run,p.thread])])
  assert.match(card(),/上次成员汇报已完成 · 金额列 · \d\d:\d\d:\d\d.*修订中/)
  p.receipt.paused=true
  assert.doesNotMatch(card(),/金额列/)
})

test('133 a same-named host tool cannot use a local file handoff after interruption',async t=>{
  const {f,job}=await start(t)
  f.db.sql("UPDATE group_writer_claims SET paths=?,localAnchor=NULL WHERE run=?",JSON.stringify(['src/orders.js']),job.run)
  assert.ok(f.db.get('SELECT 1 FROM group_writer_claims WHERE run=?',job.run))
  const trace=toolEvents(f.db)
  const exec={name:'write',host:true,arguments:{file_path:'src/orders.js'}}
  trace.begin(exec,{thread:job.thread,agent:f.a,run:job.run,project:{kind:'team'}})
  await f.deliver(job,Object.assign(new Notice('中断'),{interruption:'NETWORK'}))
  const r=(await f.room.sessionInfo('main')).projects.find(p=>p.run===job.run).receipt
  assert.equal(r.operationOutcome.state,'unknown')
  assert.equal(r.operationOutcome.scopedLocal,undefined)
  assert.ok(!r.actions.includes('reassign'))
  await assert.rejects(f.act(job,'reassign',{target:f.b}))
})
