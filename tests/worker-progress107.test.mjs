import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'
import {confirmedProgress,latestProgress,reportProgress} from '../plugin/group-progress.js'
import {resumeReceipt} from '../plugin/resume-runtime.js'
import {resumeBlocker} from '../plugin/group-resume.js'
import {toolEvents} from '../plugin/task-evidence.js'

async function start(t){
  const f=fixture(t)
  f.db.save({...f.db.profiles().find(x=>x.id===f.a),retries:1},f.models)
  const job=await f.room.sessionPost('main',{text:'核对两组数据',target:f.a})
  await f.pending(1)
  const {task,member,request,branch}=f.calls[0],{run}=job
  const trace=toolEvents(f.db),link={project:{kind:'team'},run,thread:task.id,agent:member.id}
  const info=async()=> (await f.room.sessionInfo('main')).projects.find(p=>p.run===run)
  let now=Date.now()+1
  t.mock.method(Date,'now',()=>now)
  const tick=(ms=1)=>now+=ms
  const begin=(name,args,reason)=>{
    const exec={name,arguments:args}
    trace.begin(exec,link,reason)
    return (failed=false)=>trace.end(exec,failed,link)
  }
  const publish=(id,args)=>{
    const finish=begin('group_progress',args)
    const result=reportProgress(f.db,run,id,args)
    finish()
    return result
  }
  return {f,run,task,job,member,request,branch,tick,info,begin,publish}
}

test('a live run counts only confirmed operations, independently of polling, model signals and public reports',async t=>{
  const {f,run,request,job,tick,info,begin,publish}=await start(t)
  const log=f.room.group.monitor.log
  const view=async()=> (await info()).execution.monitor
  for(const name of ['group_status','group_permissions','group_inbox'])begin(name)()
  const pending=begin('read',{file_path:'PRIVATE.md'})
  begin('edit',{file_path:'PRIVATE.md'})(null)
  assert.deepEqual((await view()).activity.operations,[])
  assert.equal((await view()).lastProgressAt,null)
  pending()
  pending()
  for(let i=0;i<6;i++){
    begin('group_project',{op:'read',query:'PRIVATE'})()
    begin('grep',{query:'PRIVATE'})()
  }
  begin('write',{file_path:'PRIVATE.js'})()
  begin('bash',{command:'npm test && echo PRIVATE'})()
  const good=tick()
  begin('pwsh',{command:'node --test PRIVATE'})()
  const before=await view()
  assert.equal(before.activity.lastReportAt,null)
  assert.equal(before.lastProgressAt,good)
  assert.equal(before.activity.failureStreak,0)
  assert.deepEqual(before.activity.operations.map(x=>[x.kind,x.done]),
    [['read',7],['write',1],['query',6],['verify',1],['command',1]])
  const signal=tick(91000)
  for(const type of ['step/start','assistant/message','compaction/end','stream'])log.event({run,request},type,signal)
  begin('group_status')()
  publish('a',{text:'模型自述已完成'})
  const still=await view()
  assert.equal(still.activity.lastReportAt,signal)
  assert.equal(still.activity.stalledSince,good)
  assert.equal(still.activity.lastEffectiveAt,good)
  assert.equal(still.lastSuccess,'运行测试')
  assert.match(still.activity.advice,/执行日志/)
  tick()
  begin('pwsh',{command:'node --test PRIVATE'})(true)
  begin('group_inbox')()
  const denied=tick()
  begin('edit',{file_path:'PRIVATE.md'},'PRIVATE')
  const failures=(await view()).activity
  assert.equal(failures.failureStreak,2)
  assert.equal(failures.lastReceiptAt,denied)
  assert.equal(failures.lastEffectiveAt,good)
  assert.match(failures.notice,/连续 2 次/)
  assert.match(failures.advice,/检查成员权限/)
  assert.equal(failures.operations.find(x=>x.kind==='verify').failed,1)
  assert.equal(failures.operations.find(x=>x.kind==='write').denied,1)
  publish('block',{text:'等待提供资料',blocker:'缺少数据'})
  assert.match((await view()).activity.advice,/补充要求/)
  publish('unblock',{text:'收到资料'})
  const recovered=tick()
  begin('read_image')()
  const fresh=await view()
  assert.equal(fresh.activity.notice,undefined)
  assert.equal(fresh.activity.stalledSince,undefined)
  assert.equal(fresh.lastProgressAt,recovered)
  assert.equal(fresh.activity.failureStreak,0)
  assert.doesNotMatch(JSON.stringify(fresh),/PRIVATE|模型自述|缺少数据|node --test/)
  const other=await f.room.sessionInfo('other')
  assert.equal(other.projects.length,0)
  await f.deliver(job,'已交付')
  await f.restart()
  assert.deepEqual((await view()).activity.operations,fresh.activity.operations)
})

test('changed snapshots continue after bursts, merge only consecutive identical content and keep original marks',async t=>{
  const {f,run,info,tick}=await start(t)
  const post=(id,args)=>reportProgress(f.db,run,id,args)
  const a={text:'已核对',steps:[{title:'复测',state:'next'}]}
  const sent=post('1',a),first=latestProgress(f.db,'main',run)
  tick(1000)
  const merged=post('2',a)
  assert.match(merged,/合并/)
  assert.deepEqual(latestProgress(f.db,'main',run),first)
  const b={...a,steps:[{title:'复测',state:'active'}]}
  post('3',b)
  assert.equal(post('2',a),merged)
  assert.equal(post('1',a),sent)
  assert.throws(()=>post('2',b),/不一致/)
  assert.equal((await info()).progress.length,2)
  assert.equal(latestProgress(f.db,'main',run).steps[0].state,'active')
  for(let i=4;i<=9;i++)post(String(i),{text:'第 '+i+' 组'})
  assert.throws(()=>post('10',a),/频繁/)
  tick(30000)
  post('10',a)
  const data=await f.room.sessionInfo('main')
  const rows=data.group.filter(m=>m.run===run&&m.kind==='progress')
  assert.equal(rows.length,9)
  const last=rows.at(-1)
  await f.room.group.mark({session:'main',bindingId:data.bindingId,team:data.team,key:last.key,op:'delete',confirmed:true,version:last.version})
  assert.match(post('11',a),/合并/)
  assert.equal((await info()).progress.length,8)
  assert.equal(latestProgress(f.db,'main',run).text,'第 9 组')
})

test('more than five reports and a merged call still require every original receipt before resuming',async t=>{
  const {f,run,task,member,branch,request,tick,publish}=await start(t)
  const session={id:branch,header:{id:branch,origin:'side',parentSession:'main'}}
  const events=[],turn=1,step=1
  const append=(type,data,extra)=>events.push({type,seq:events.length,surfaceOp:'append',data,...extra})-1
  const calls=Array.from({length:8},(_,i)=>{
    const id='report-'+i,args={text:'核对第 '+Math.min(6,i)+' 组'}
    tick()
    publish(id,args)
    return {type:'tool-call',id,name:'group_progress',arguments:JSON.stringify(args)}
  })
  append('turn/start',{turn})
  append('step/start',{turn,step})
  append('user/message',{role:'user',source:{kind:'user',rpcId:request},content:[{type:'text',text:'输入'}]})
  append('assistant/message',{turn,step,message:{role:'assistant',source:{kind:'model',provider:member.provider,model:member.model},content:calls}})
  for(const call of calls){
    const source=append('tool/call',{turn,step,callId:call.id,name:call.name,arguments:call.arguments})
    append('tool/result',{turn,step,message:{role:'tool',toolCallId:call.id,isError:false,
      source:{kind:'tool',callId:call.id}}},{sourceEventSeqs:[source]})
  }
  append('step/end',{turn,step})
  append('turn/end',{turn,reason:{kind:'error',error:{code:'NETWORK'}}})
  const progress=call=>confirmedProgress(f.db,task,member,session,request,call)
  const inspect=()=>resumeReceipt(session,events,request,member,{progress})
  const proof=inspect()
  assert.equal(proof.reports,8)
  const blocked=()=>resumeBlocker(f.room.group.control,task,member,{attempt:1,request},proof)
  assert.equal(blocked(),null)
  assert.equal(f.db.get('SELECT count(*) n FROM group_progress WHERE run=?',run).n,7)
  f.db.sql("INSERT INTO group_marks SELECT 'main','p:'||rowid,1,? FROM group_progress WHERE run=? AND request=?",
    JSON.stringify({deleted:true}),run,'report-6')
  assert.equal(progress(calls.at(-1)),false)
  assert.equal(inspect(),undefined)
  assert.equal(blocked(),'unconfirmed')
})
