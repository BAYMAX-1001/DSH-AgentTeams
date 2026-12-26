import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {fixture} from './dispatch-fixture.mjs'
import {BrowserChecks} from '../plugin/browser-check.js'
import {installAcceptance} from '../plugin/acceptance-agent.js'
import {trackQa,dispatchQa,runQa,completeQa,dismissQa,qaProgress,qaSubmission} from '../plugin/acceptance-progress.js'

const client=readFileSync(new URL('../plugin/client.js',import.meta.url),'utf8')
const helpers=runInNewContext(client.slice(client.indexOf('function qaProgressFor('),client.indexOf('function QaProgressCard('))+
  ';({qaStages,qaProgressFor})')
const stages=state=>Array.from(helpers.qaStages(state),n=>n.id)
const plan=hash=>({hash,design:{cases:[{},{}],manual:[{}]}})
function setup(t){
  const f=fixture(t),{db,room}=f
  const service=new BrowserChecks(room,async()=>assert.fail('displaying progress must not schedule any execution'))
  installAcceptance(room,service)
  t.after(()=>service.close())
  const r=room.group.current('main'),current=()=>qaProgress(service,r)
  const key=JSON.stringify([r.workspaceId,r.workspace,r.team])
  const draftKey=JSON.stringify([r.session,r.bindingId])
  const project={version:'project-v1',session:r.session,bindingId:r.bindingId,approved:plan('v1'),config:{tester:f.a}}
  service.save(key,project)
  const prepare=(id='j1',options={})=>{
    const done=Promise.withResolvers()
    const job={id,state:{percent:42,message:'分析接口'},ctrl:new AbortController(),done:done.promise,
      launch:{team:r.team,name:'甲',config:{tester:f.a,requirement:'检查订单。password=someSecret'},materials:['private-file']}}
    service.generations.jobs.set(draftKey,job)
    trackQa(service,r,job,{plan:true,anchor:'c:'+id,...options})
    return {job,done}
  }
  const trace=(id,run,props={},version='project-v1')=>{
    const row={id,session:r.session,bindingId:r.bindingId,version,status:'执行中',stage:'接口测试',open:true,total:3,completed:1,...props}
    db.sql('INSERT OR REPLACE INTO browser_checks VALUES(?,?,?)',id,key,JSON.stringify(row))
    db.sql('INSERT OR REPLACE INTO qa_assignments VALUES(?,?,?,?,?,?,?,?,?)',key,r.session,r.bindingId,run,'r:'+run,f.a,version,id,Date.now())
    return row
  }
  return {f,service,prepare,r,key,draftKey,current,trace}
}

test('generation, review, revisions and cases-only delivery stay bound to their own command',async t=>{
  const {service,r,prepare,current,draftKey}=setup(t)
  const {job,done}=prepare('a',{casesOnly:true})
  assert.equal(current().active,true)
  assert.equal(current().percent,42)
  assert.equal(current().anchor,'c:a')
  assert.deepEqual(stages(current()),['prepare','generate','review','deliver'])
  assert.doesNotMatch(JSON.stringify(current()),/someSecret|private-file/)
  job.plan=plan('v1')
  done.resolve()
  await job.done
  assert.equal(current().stage,'review')
  assert.equal(current().editions,1)
  const change=Promise.withResolvers()
  job.done=change.promise
  job.revising={state:{percent:18}}
  trackQa(service,r,job)
  assert.match(current().label,/修订/)
  assert.equal(current().percent,18)
  delete job.revising
  job.plan=plan('v2')
  change.resolve()
  await job.done
  assert.equal(current().editions,2)
  completeQa(service,r,job.id)
  job.ctrl.abort()
  service.generations.jobs.delete(draftKey)
  assert.equal(current().tone,'done')
  assert.equal(current().stage,'deliver')
  assert.equal(current().run,undefined)
  assert.equal(qaProgress(service,{...r,session:'other'}),undefined)
  assert.equal(qaProgress(service,{...r,bindingId:'different'}),undefined)
  assert.equal(qaProgress(service,{...r,team:'different'}),undefined)
  const next=prepare('b',{plan:false})
  assert.equal(current().plan,false)
  assert.equal(helpers.qaProgressFor({qaProgress:current()},'c:a').stage,'deliver')
  assert.equal(helpers.qaProgressFor({qaProgress:current()},'c:b').stage,'generate')
  assert.equal(helpers.qaProgressFor({qaProgress:current()},'c:x'),undefined)
  dismissQa(service,r,next.job.id)
  next.done.resolve()
  await next.job.done
  assert.equal(current().label,'已取消')
  assert.equal(current().active,false)
})

test('old command receipts retain their own redacted filenames after leaving the live history',async t=>{
  const {service,f,r,prepare,current}=setup(t)
  const query={tester:f.a,anchor:'c:old'}
  const input={repo:'project',files:[{name:'需求.md',source:'交付中心 · 第 2 版',kind:'design',data:'not-recorded'},
    {name:'C:/private/original.csv',source:'上传',kind:'tests'}]}
  const {job,done}=prepare('old',{...query,casesOnly:true,requirement:'查订单 token=confidential',submission:input})
  job.plan=plan('draft')
  done.resolve()
  await job.done
  completeQa(service,r,job.id)
  for(let i=0;i<17;i++)dispatchQa(service,r,'other'+i,null,{anchor:'c:other'+i})
  assert.equal(current().history.some(x=>x.anchor===query.anchor),false)
  const saved=qaSubmission(service,r,query)
  assert.equal(saved.progress.label,'用例已交付')
  assert.equal(saved.submission.files[0].source,'交付中心 · 第 2 版')
  assert.equal(saved.submission.files[1].name,'original.csv')
  assert.doesNotMatch(JSON.stringify(saved),/confidential|private|not-recorded/)
  for(const k of ['team','bindingId','session'])assert.deepEqual(qaSubmission(service,{...r,[k]:'other'},query),{})
})

test('an interrupted draft, failed generation and failed dispatch never become successful deliveries',async t=>{
  const {service,r,prepare,current,draftKey}=setup(t)
  const first=prepare()
  service.generations.jobs.delete(draftKey)
  first.job.ctrl.abort()
  first.done.resolve()
  await first.job.done
  assert.equal(current().tone,'error')
  assert.match(current().label,/中断/)
  const bad=prepare('bad')
  bad.job.state.error='生成失败 token=secret123'
  bad.done.resolve()
  await bad.job.done
  assert.equal(current().stage,'generate')
  assert.doesNotMatch(current().detail,/secret123/)
  const waiting=prepare('run')
  waiting.job.plan=plan('v1')
  waiting.done.resolve()
  await waiting.job.done
  dispatchQa(service,r,'run',null,{error:'未能派发'})
  assert.equal(current().tone,'error')
  assert.equal(current().detail,'未能派发')
})

test('only an exact assignment and approved version can complete the execution step',async t=>{
  const {service,r,prepare,current,f,key,draftKey,trace}=setup(t)
  const {job,done}=prepare()
  job.plan=plan('v1')
  done.resolve()
  await job.done
  service.generations.jobs.delete(draftKey)
  const task=await f.room.sessionPost(r.session,{session:r.session,team:r.team,bindingId:r.bindingId,target:f.a,
    targetName:'甲',requestId:'qa-launch-real',text:'核对本轮结果'})
  await f.pending(1)
  dispatchQa(service,r,job.id,task.run)
  assert.deepEqual(stages(current()),['prepare','generate','review','execute','deliver'])
  assert.equal(current().active,true)
  assert.equal(current().trace,undefined)
  trace('unrelated','other',{open:false,status:'通过'})
  trace('old',task.run,{open:false,status:'通过'},'project-old')
  assert.equal(current().trace,undefined)
  await f.deliver(task,'我已完成')
  assert.equal(current().tone,'error')
  assert.match(current().label,/未收到验收回执/)
  trace('actual',task.run)
  const doneTrace=Promise.withResolvers()
  const worker={id:'actual',done:doneTrace.promise}
  service.jobs.set(key,worker)
  runQa(service,r,worker)
  assert.equal(current().label,'接口测试')
  assert.equal(current().trace.completed,1)
  trace('actual',task.run,{open:false,status:'覆盖不全',rounds:2,completed:2,design:true})
  service.jobs.delete(key)
  doneTrace.resolve()
  await worker.done
  const result=current()
  assert.equal(result.tone,'error')
  assert.equal(result.trace.id,'actual')
  assert.equal(result.trace.rounds,2)
  assert.equal(result.label,'覆盖不全')
  assert.equal(result.stage,'deliver')
  assert.equal(result.active,false)
  assert.doesNotMatch(JSON.stringify(result),/project-v1|project-old|unrelated|password=|someSecret/)
})

test('an explicit approved rerun skips generation and review, and detects an interrupted browser',t=>{
  const {service,r,current,trace,f}=setup(t)
  dispatchQa(service,r,'reuse','runner',{name:'甲',tester:f.a,plan:true,anchor:'c:rerun'})
  trace('lost','runner')
  assert.deepEqual(stages(current()),['prepare','execute','deliver'])
  assert.equal(current().label,'已中断')
  assert.equal(current().active,false)
  trace('lost','runner',{status:'通过',open:false,design:true,completed:3})
  assert.equal(current().label,'通过')
  assert.equal(current().tone,'done')
  assert.equal(current().stage,'deliver')
})
