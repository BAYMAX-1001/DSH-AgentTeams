import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {runInNewContext} from 'node:vm'
import {fixture} from './dispatch-fixture.mjs'
import {DshRuntime} from '../plugin/runtime.js'
import {readStamp} from '../plugin/read-proof.js'
import {Notice} from '../plugin/store.js'
import {toolEvents} from '../plugin/task-evidence.js'

const monitor=async(f,r)=>(await f.room.sessionInfo('main')).projects.find(x=>x.run===r.run).execution.monitor
async function post(f,retries){
  f.db.save({...f.db.profiles().find(x=>x.id===f.a),retries},f.models)
  const r=await f.room.sessionPost('main',{text:'检查项目',target:f.a})
  await f.pending(1)
  return r
}
function failure(call,tools=0){
  return Object.assign(new Notice('模型响应流空闲超时'),{resume:{sessionId:call.branch,requestId:call.request,
    endSeq:10,reason:'STREAM_CLOSED',steps:tools?1:0,tools}})
}
function tool(f,r,name,finish=true){
  const trace=toolEvents(f.db),exec={name,arguments:{value:'PRIVATE-ARG'}}
  trace.begin(exec,{project:{kind:'team'},thread:r.thread,agent:f.a})
  if(finish)trace.end(exec,false)
}

test('a zero retry budget permits collection of an acknowledged final turn only, even across two restarts',async t=>{
  const f=fixture(t),r=await post(f,0)
  let reads=0
  f.flow.runtime.inspectRequest=async(task,a,signal,id)=>{
    assert.equal(id,f.calls[0].request)
    reads++
    return {text:'已完成',sessionId:f.calls[0].branch,provider:a.provider,model:a.model}
  }
  await f.restart()
  const d=await f.wait(r)
  assert.equal(d.status,'done')
  assert.equal(d.messages.filter(m=>m.kind==='reply').length,1)
  await f.restart()
  assert.equal(reads,1)
  assert.equal(f.calls.length,1)
  const log=await monitor(f,r)
  assert.match(log.detail,/取回交付/)
  assert.equal(log.checkpoint.remaining,0)
})

test('inspection at the retry limit cannot send again or accept a write as a checkpoint',async t=>{
  for(const blocked of ['disabled','sideEffects','unconfirmed','receipt']){
    const f=fixture(t),r=await post(f,0)
    let reads=0
    if(blocked==='sideEffects')tool(f,r,'write')
    if(blocked==='unconfirmed')tool(f,r,'read',false)
    if(blocked==='receipt')f.db.sql('UPDATE group_deliveries SET accepted=NULL WHERE run=?',r.run)
    f.flow.runtime.inspectRequest=async()=>{reads++;throw failure(f.calls[0])}
    await f.restart()
    await f.wait(r)
    assert.equal(reads,blocked==='disabled'?1:0,blocked)
    assert.equal(f.calls.length,1)
    const log=await monitor(f,r)
    assert.equal(log.checkpoint.blocked,blocked)
    assert.match(log.advice,/未自动续跑/)
    assert.doesNotMatch(JSON.stringify(log),/PRIVATE/)
  }
})

test('collecting a finished reply rechecks membership and still requires final approval',async t=>{
  for(const changed of [false,true]){
    const f=fixture(t,{approval:true})
    const r=await f.room.sessionPost('main',{text:'检查项目',target:f.a})
    await f.wait(r)
    f.flow.approve(r.thread,r.run,'plan',true)
    await f.pending(1)
    f.flow.runtime.inspectRequest=async(task,a)=>{
      if(changed)f.db.save({...f.db.profiles().find(x=>x.id===a.id),role:'变更职责'},f.models)
      return {text:'已完成',sessionId:f.calls[0].branch,provider:a.provider,model:a.model}
    }
    await f.restart()
    const d=await f.wait(r)
    assert.equal(d.status,changed?'blocked':'approval')
    if(changed)assert.equal((await monitor(f,r)).checkpoint.blocked,'identity')
    else assert.equal(d.waiting.slot,'final')
    assert.equal(d.messages.filter(m=>m.kind==='reply').length,changed?0:1)
    assert.equal(f.calls.length,1)
  }
})

test('the durable log separates successful operations, verified reads and the remaining retry allowance',async t=>{
  const f=fixture(t),r=await post(f,1)
  tool(f,r,'grep')
  f.calls[0].output.resolve(failure(f.calls[0],1))
  const deadline=Date.now()+5000
  while(f.calls.length<2&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,20))
  assert.equal(f.calls.length,2)
  f.calls[1].output.resolve(failure(f.calls[1]))
  await f.wait(r)
  await f.restart()
  const log=await monitor(f,r),p=log.checkpoint
  assert.equal(p.completedTools,1)
  assert.equal(p.verified.reads,1)
  assert.equal(p.verified.steps,1)
  assert.ok(p.lastSuccessAt<=p.verified.at)
  assert.equal(p.remaining,0)
  assert.equal(p.blocked,'exhausted')
  assert.match(log.advice,/次数已用完/)
  assert.equal(log.events.filter(e=>e.label==='已核对检查点').length,1)
  const source=readFileSync(new URL('../frontend/tasks/deadlines.js',import.meta.url),'utf8')
  const joinText=(kind,...s)=>s.filter(Boolean).join(' ')
  const render=runInNewContext(source+';workerCheckpoint',{box:joinText,span:joinText,format:String,h:(_k,_p,...s)=>s.join(' ')})
  assert.match(render(log),/工具成功 1 次.*剩余 0 次.*检索内容.*响应流关闭.*1 次只读操作/)
})

// Minimal closed DSH turns. Only the first turn reads a real file. A later
// failure must still validate that original proof against the whole branch.
test('a second disconnect checks earlier file receipts, rejecting changes without replaying the read',async t=>{
  const base=mkdtempSync(join(tmpdir(),'recovery84-'))
  t.after(()=>rmSync(base,{recursive:true,force:true}))
  const root=join(base,'workspaces','teams','team','job'),file=join(root,'input.md')
  mkdirSync(root,{recursive:true})
  const a={id:'a',provider:'test',model:'lab',enabled:true}
  const task={id:'job',run:'r',parentSession:'main',snap:{kind:'team',id:'team'},groupControl:{sending(){},received(){}}}
  for(const change of [false,true]){
    writeFileSync(file,'original')
    const args={path:'input.md'},stamp=readStamp(root,args,()=>false),events=[]
    assert.ok(stamp)
    const db={base,profiles:()=>[a,task.snap],get:q=>q.startsWith('SELECT session FROM links')?{session:'side'}:undefined,
      all:()=>[{request:'first',name:'read',stamp}]}
    const session={id:'side',header:{id:'side',origin:'side',parentSession:'main'},snapshotEvents:(n=0)=>events.slice(n),
      get seq(){return events.length}}
    function record(message,turn){
      const emit=(type,data,meta)=>events.push({seq:events.length,type,data,...meta})-1
      const visible={surfaceOp:'append'},step=1
      emit('turn/start',{turn})
      emit('step/start',{turn,step})
      emit('user/message',message,visible)
      if(turn===1){
        const call={name:'read',arguments:JSON.stringify(args)}
        emit('assistant/message',{turn,step,message:{role:'assistant',source:{...a,kind:'model'},
          content:[{type:'tool-call',id:'c',...call}]}},visible)
        const seq=emit('tool/call',{turn,step,callId:'c',...call})
        emit('tool/result',{turn,step,message:{role:'tool',toolCallId:'c',isError:false,source:{kind:'tool',callId:'c'}}},
          {...visible,sourceEventSeqs:[seq]})
      }else emit('assistant/attempt',{turn,step,stream:[]})
      emit('step/end',{turn,step})
      emit('turn/end',{turn,reason:{kind:'error',error:{code:'STREAM_CLOSED'}}})
    }
    let sends=0
    const agent={session,status:'idle',inbox:{nextTurn:[],nextStep:[]},whenIdle:async()=>{},model:{current:()=>a,select(){}},
      followup(message){sends++;record(message,2);if(change)writeFileSync(file,'changed')}}
    const ctx={agents:new Map([['side',agent]]),llm:{resolveCallConfig:async()=>{}},sessions:{flush:async()=>{}},
      sessionController:{resolveAgent:async()=>({agent}),prompt:async p=>record({role:'user',content:p.content,source:{kind:'user',rpcId:p.requestId}},1)}}
    const runtime=new DshRuntime(ctx,db)
    const send=(id,meta)=>runtime.request(task,a,'work',null,new AbortController().signal,id,meta)
    const first=await send('first').catch(e=>e)
    assert.equal(first.resume.tools,1)
    const second=await send('next',{resume:first.resume,checkResume(){}}).catch(e=>e)
    if(change){assert.equal(second.readChanged,true);assert.equal(second.resume,undefined)}
    else assert.equal(second.resume.reason,'STREAM_CLOSED')
    assert.equal(sends,1)
    assert.equal(events.filter(e=>e.type==='tool/call').length,1)
  }
})
