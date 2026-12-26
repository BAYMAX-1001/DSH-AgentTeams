import assert from 'node:assert/strict'
import test from 'node:test'
import {confirmedProgress,reportProgress} from '../plugin/group-progress.js'
import {resumeReceipt,resumeReadOnly} from '../plugin/resume-runtime.js'
import {resumeBlocker} from '../plugin/group-resume.js'
import {toolEvents} from '../plugin/task-evidence.js'
import {Notice} from '../plugin/store.js'
import {fixture} from './dispatch-fixture.mjs'

async function setup(t){
  const f=fixture(t)
  f.db.save({...f.db.profiles().find(x=>x.id===f.a),retries:1},f.models)
  const job=await f.room.sessionPost('main',{target:f.a,text:'查阅现有项目说明'})
  await f.pending(1)
  const {task,request,member,branch,output}=f.calls[0]
  const session={id:branch,header:{id:branch,origin:'side',parentSession:'main'}}
  const trace=toolEvents(f.db)
  const start=name=>{
    const op={name,arguments:{file_path:'PRIVATE.ts'}}
    trace.begin(op,{project:{kind:'team'},thread:job.thread,agent:f.a})
    return ()=>trace.end(op,false)
  }
  const monitor=async()=> (await f.room.sessionInfo('main')).projects.find(p=>p.run===task.run).execution.monitor
  return {f,task,request,member,session,start,output,job,monitor}
}

function closedTurn(member,rpcId,call){
  const events=[],turn=1,step=1
  const append=(type,data,extra)=>events.push({type,seq:events.length,surfaceOp:'append',data,...extra})-1
  append('turn/start',{turn})
  append('step/start',{turn,step})
  append('user/message',{role:'user',source:{kind:'user',rpcId},content:[{type:'text',text:'PRIVATE'}]})
  append('assistant/message',{turn,step,message:{role:'assistant',source:{kind:'model',provider:member.provider,model:member.model},
    content:[{type:'tool-call',...call}]}})
  const source=append('tool/call',{turn,step,callId:call.id,name:call.name,arguments:call.arguments})
  append('tool/result',{turn,step,message:{role:'tool',toolCallId:call.id,isError:false,
    source:{kind:'tool',callId:call.id}}},{sourceEventSeqs:[source]})
  append('step/end',{turn,step})
  append('turn/end',{turn,reason:{kind:'error',error:{code:'NETWORK'}}})
  return events
}

const message={text:'核完第一章',steps:[{title:'章节',state:'done'}]}
test('a successful progress post is independently attested by the same branch, public message, RPC and ledger',async t=>{
  const {f,task,request,member,session,start}=await setup(t)
  const post={id:'public1',name:'group_progress',arguments:JSON.stringify(message)}
  const events=closedTurn(member,request,post)
  const verify=(call,source=session)=>confirmedProgress(f.db,task,member,source,request,call)
  const inspect=(input=events)=>resumeReceipt(session,input,request,member,{progress:verify})
  const blocked=source=>resumeBlocker(f.room.group.control,task,member,{attempt:1,request},source)
  const finish=start(post.name)
  reportProgress(f.db,task.run,post.id,message)
  assert.equal(inspect(),undefined)
  finish()
  assert.equal(resumeReadOnly(post.name),false)
  assert.equal(resumeReceipt(session,events,request,member),undefined)
  const proof=inspect()
  assert.equal(proof.reports,1)
  assert.equal(proof.tools,1)
  assert.equal(proof.reason,'NETWORK')
  assert.equal(blocked(proof),null)
  assert.equal(blocked({...proof,reports:0}),'evidence')
  assert.doesNotMatch(JSON.stringify(proof),/PRIVATE|核完|public1/)
  assert.equal(inspect(closedTurn(member,request,{...post,arguments:JSON.stringify({...message,text:'另一条'})})),undefined)
  assert.equal(inspect(closedTurn(member,request,{...post,id:'new'})),undefined)
  assert.equal(verify(post,{...session,header:{...session.header,parentSession:'other'}}),false)
  assert.equal(confirmedProgress(f.db,task,member,session,'other',post),false)
  const changed=structuredClone(events)
  changed.find(e=>e.type==='tool/result').data.message.isError=true
  assert.equal(inspect(changed),undefined)
  f.db.sql("INSERT INTO group_marks SELECT 'main','p:'||rowid,1,? FROM group_progress WHERE run=?",
    JSON.stringify({deleted:true}),task.run)
  assert.equal(inspect(),undefined)
  assert.equal(blocked(proof),'unconfirmed')
})

test('an explicit progress blocker never grants a continuation',async t=>{
  const {f,task,request,member,session,start}=await setup(t)
  const args={...message,blocker:'需指定目录'}
  const finish=start('group_progress')
  reportProgress(f.db,task.run,'c',args)
  finish()
  assert.equal(confirmedProgress(f.db,task,member,session,request,{id:'c',name:'group_progress',arguments:JSON.stringify(args)}),false)
})

test('the interruption checkpoint retains only confirmed operation labels and sanitized write counts across restarts',async t=>{
  const {f,job,start,output,monitor}=await setup(t)
  start('write')()
  output.resolve(Object.assign(new Notice('PRIVATE error'),{interruption:'NETWORK',writes:{path:'PRIVATE'}}))
  await f.wait(job)
  for(let i=0;i<2;i++){
    const {checkpoint}=await monitor()
    assert.equal(checkpoint.reason,'连接异常')
    assert.match(checkpoint.completed,/写入源码/)
    assert.ok(checkpoint.at>0)
    assert.equal(checkpoint.blocked,'sideEffects')
    assert.equal(checkpoint.writes.unconfirmed,1)
    assert.equal(checkpoint.writes.verified,false)
    assert.match(checkpoint.next,/核对原会话/)
    assert.doesNotMatch(JSON.stringify(checkpoint),/PRIVATE/)
    if(!i){
      const status=await f.room.group.monitor.status('main',{run:job.run})
      const execution=status.flatMap(m=>m.executions).find(x=>x.run===job.run)
      assert.equal(execution.monitor.checkpoint.writes,undefined)
      await f.restart()
    }
  }
  assert.equal(f.calls.length,1)
})

test('auth, network, server and missing receipts produce distinct owner diagnostics without replay',async t=>{
  for(const [interruption,expected] of [['auth','模型授权失败'],['SERVER','服务暂不可用'],['NETWORK','连接异常'],
    ['INTERRUPTED','服务重启'],['PRIVATE','未取得完整回执']]){
    const {f,job,output,monitor}=await setup(t)
    output.resolve(Object.assign(new Notice('PRIVATE'),{interruption}))
    await f.wait(job)
    const {checkpoint}=await monitor()
    assert.ok(checkpoint.reason.includes(expected))
    assert.ok(checkpoint.next)
    assert.doesNotMatch(JSON.stringify(checkpoint),/PRIVATE/)
    assert.equal(f.calls.length,1)
  }
})
