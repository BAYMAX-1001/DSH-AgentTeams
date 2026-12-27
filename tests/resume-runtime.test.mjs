import test from 'node:test'
import assert from 'node:assert/strict'
import {DshRuntime} from '../plugin/runtime.js'
import {continuation,deadlineMarker,resumeReceipt} from '../plugin/resume-runtime.js'
import {Notice} from '../plugin/store.js'

const worker={id:'member',enabled:true,name:'Worker',provider:'lab',model:'vision'}
const task={id:'thread',run:'run',parentSession:'leader',snap:{id:'team',kind:'team'}}
const timeout={kind:'error',error:{code:'TIMEOUT',message:'stream idle timeout / private-provider'}}
const completed={kind:'completed'}
const text=v=>({type:'text',text:v})
const input=(rpcId='first',value='private-input')=>({role:'user',id:'m-'+rpcId,source:{kind:'user',rpcId},content:[text(value)]})

// Same event layout as the DSH v4 side-session log. A failed stream is
// retained as an attempt. A cancelled prefix is an interrupted message.
function record(events,{reason=timeout,message=input(),tools=[],prefix=false}={}){
  const turn=events.filter(e=>e.type==='turn/start').length+1
  const append=(type,data,extra={})=>{
    const event={seq:events.length,type,data,...extra}
    events.push(event)
    return event.seq
  }
  const visible={surfaceOp:'append'}
  append('agent/inbox/spliced',{target:'next-turn',start:0,inserted:[message]})
  append('turn/start',{turn})
  append('agent/inbox/spliced',{target:'next-turn',start:0,removedCount:1,inserted:[]})
  let step=1
  append('step/start',{turn,step})
  append('user/message',message,visible)
  for(const kind of ['runtime-context','skill-catalog','time-context'])
    append('user/message',{role:'user',source:{kind},content:[text('context')]},visible)
  append('request/header',{header:{config:{provider:worker.provider,model:worker.model}}})
  const answer=(content,interrupted=false)=>append('assistant/message',{turn,step,
    message:{role:'assistant',source:{kind:'model',provider:worker.provider,model:worker.model},content},
    ...(interrupted?{interrupted:true}:{})},visible)
  if(tools.length){
    const calls=tools.map((name,n)=>({type:'tool-call',id:'call-'+n,name,arguments:'{"query":"private-argument"}'}))
    answer([text('private-output'),...calls])
    const starts=calls.map(c=>append('tool/call',{turn,step,callId:c.id,name:c.name,arguments:c.arguments}))
    for(const [i,c] of calls.entries()){
      const message={role:'tool',toolCallId:c.id,source:{kind:'tool',callId:c.id},content:[text('private-result')],isError:false}
      append('tool/result',{turn,step,message},{...visible,sourceEventSeqs:[starts[i]]})
    }
    append('step/end',{turn,step})
    step++
    append('step/start',{turn,step})
  }
  if(reason.kind==='completed')answer([text('final answer')])
  else if(prefix)answer([text('private-prefix')],true)
  else append('assistant/attempt',{turn,step,stream:[]})
  append('step/end',{turn,step})
  append('turn/end',{turn,reason})
  return events
}

function fixture(){
  const events=[],prompts=[],followups=[],sent=[],cancelled=[]
  const f={events,prompts,followups,sent,cancelled,link:{session:'side'},profiles:[worker,task.snap]}
  const db={get:sql=>sql.startsWith('SELECT session FROM links')?f.link:undefined,profiles:()=>f.profiles,all:()=>[]}
  const session={id:'side',header:{id:'side',origin:'side',parentSession:'leader',isSeeded:false},
    get seq(){return events.length},snapshotEvents:(start=0)=>events.slice(start)}
  const agent={session,inbox:{nextStep:[],nextTurn:[]},status:'idle',whenIdle:async()=>{},
    model:{current:()=>worker,select:()=>{}},
    cancel(cause){cancelled.push(cause)},
    followup(message){
      followups.push(message)
      record(events,{message,reason:completed})
    }}
  const ctx={agents:new Map([['side',agent]]),llm:{resolveCallConfig:async()=>{}},sessions:{flush:async()=>{}},
    sessionController:{resolveAgent:async()=>({agent}),create:()=>assert.fail('unexpected create'),
      prompt:async p=>{
        prompts.push(p)
        record(events,{message:input(p.requestId),tools:['read','grep']})
      }}}
  const runtime=new DshRuntime(ctx,db)
  const current={...task,groupControl:{sending:(_t,_a,id)=>sent.push(id),received:()=>{}}}
  const request=(rpc='first',meta={},signal=new AbortController().signal)=>
    runtime.request(current,worker,'private-input',{type:'image',data:'private-image'},signal,rpc,meta)
  return Object.assign(f,{agent,ctx,request,session,control:current.groupControl})
}
async function failure(promise){
  let error
  await assert.rejects(promise,e=>(error=e) instanceof Notice)
  return error
}
const proof=events=>resumeReceipt({id:'side'},events,'first',worker,{recover:true})

test('a same-branch continuation uses one fresh RPC, never restates input, model text, tools or attachments',async()=>{
  const f=fixture()
  const first=await failure(f.request())
  assert.equal(first.transient,false)
  assert.deepEqual(first.resume,{sessionId:'side',requestId:'first',turn:1,endSeq:f.events.at(-1).seq,steps:1,tools:2,reason:'TIMEOUT'})
  assert.doesNotMatch(first.message,/private-/)
  let checks=0
  const meta={resume:structuredClone(first.resume),checkResume(){checks++}}
  assert.equal((await f.request('next',meta)).text,'final answer')
  assert.equal((await f.request('next',meta)).text,'final answer')
  assert.equal(checks,1)
  assert.equal(f.prompts.length,1)
  assert.equal(f.followups.length,1)
  assert.deepEqual(f.followups[0].content,[text(continuation)])
  assert.deepEqual(f.followups[0].source,{kind:'user',rpcId:'next'})
  assert.deepEqual(f.sent,['first','next'])
  assert.doesNotMatch(JSON.stringify(f.followups),/private-/)
  await failure(f.request('another',meta))
  assert.equal(f.followups.length,1)
})

test('restart reads the latest admitted request, including a finished result, without creating or prompting',async()=>{
  for(const [reason,expected] of [[completed,null],[{kind:'interrupted'},'INTERRUPTED'],
    [{kind:'aborted',reason:{kind:'disposed'}},'INTERRUPTED'],[timeout,'TIMEOUT']]){
    const f=fixture()
    f.ctx.llm.resolveCallConfig=()=>assert.fail('inspection contacted the provider')
    record(f.events,{reason})
    f.events.push({seq:f.events.length,type:'session/end-seed',data:{}})
    const job=f.request('first',{recover:true})
    if(expected)assert.equal((await failure(job)).resume.reason,expected)
    else assert.equal((await job).text,'final answer')
    assert.deepEqual(f.sent,[])
    assert.deepEqual(f.followups,[])
    assert.deepEqual(f.prompts,[])
  }
})

test('inspection fails closed for missing, pending, duplicate, inherited and superseded receipts',async()=>{
  for(const change of [
    f=>{f.link=null},f=>{f.events.length=1},f=>{f.agent.status='running'},
    f=>{f.agent.inbox.nextTurn.push(input())},f=>{f.session.id='moved'},
    f=>{f.session.header.isSeeded=true},f=>{f.session.header.parentSession='another'},
    f=>{f.events.push({seq:f.events.length,type:'session/end-seed',data:{inherited:true}})},
    f=>{f.session.inheritedEventCount=3},f=>{record(f.events)},
    f=>{record(f.events,{message:input('other')})},f=>{f.events.pop()},
    f=>{f.events.find(e=>e.type==='user/message').data.source.kind='retry'}
  ]){
    const f=fixture()
    record(f.events)
    change(f)
    assert.equal((await failure(f.request('first',{recover:true}))).resume,undefined)
    assert.deepEqual([...f.sent,...f.prompts,...f.followups,...f.cancelled],[])
  }
})

test('the durable checkpoint and authorization are revalidated immediately before sending',async()=>{
  for(const change of [
    (f,m)=>{m.resume.endSeq++},(f,m)=>{m.resume.requestId='other'},(f,m)=>{m.resume.sessionId='other'},
    (f,m)=>{m.resume.tools++},(f,m)=>{m.resume.reason='SERVER'},(f,m)=>{delete m.checkResume},
    (f,m)=>{m.checkResume=()=>false},(f,m)=>{m.checkResume=()=>{throw new Notice('stopped')}},
    (f,m)=>{m.checkResume=()=>{f.ctx.agents.delete('side')}},
    (f,m)=>{m.checkResume=()=>{record(f.events,{message:input('other')})}},
    f=>{f.profiles=[]},f=>{f.agent.inbox.nextStep.push(input())},f=>{f.agent.model.current=()=>({...worker,model:'changed'})},
    f=>{record(f.events,{message:input('other')})},f=>{f.events.find(e=>e.type==='tool/call').data.name='write'}
  ]){
    const f=fixture()
    const meta={resume:(await failure(f.request())).resume,checkResume(){}}
    change(f,meta)
    await failure(f.request('next',meta))
    assert.deepEqual(f.sent,['first'])
    assert.deepEqual(f.followups,[])
  }
})

test('a recovered attempt cannot hide prior refusal, nor deliver an interrupted text prefix as a result',async()=>{
  const events=record([],{reason:{kind:'interrupted'}})
  events.find(e=>e.type==='assistant/attempt').data.stream.push({type:'chunk',
    chunk:{type:'finish',reason:{kind:'error',failure:{code:'AUTH',status:401}}}})
  assert.equal(proof(events),undefined)
  const f=fixture()
  record(f.events,{reason:completed})
  f.events.find(e=>e.type==='assistant/message').data.interrupted=true
  assert.equal((await failure(f.request('first',{recover:true}))).resume,undefined)
  assert.deepEqual(f.sent,[])
})

test('130 collection checks all model and tool receipts, not just a trailing success',async()=>{
  for(const change of [
    events=>{events.find(e=>e.type==='request/header').data.header.config.model='other'},
    events=>{events.find(e=>e.type==='assistant/message').data.message.source.provider='other'},
    events=>{events.find(e=>e.type==='tool/result').data.message.isError=true},
    events=>{events.find(e=>e.type==='tool/result').sourceEventSeqs=[0]},
    events=>{events.find(e=>e.type==='tool/call').data.name='pwsh'},
    events=>{events.find(e=>e.type==='tool/result').type='tool/outcome-unknown'}
  ]){
    const f=fixture()
    record(f.events,{reason:completed,tools:['grep']})
    change(f.events)
    await failure(f.request('first',{recover:true}))
    assert.deepEqual([...f.sent,...f.followups,...f.prompts],[])
  }
  const f=fixture()
  record(f.events,{reason:completed,tools:['grep','glob']})
  assert.equal((await f.request('first',{recover:true})).text,'final answer')
  assert.deepEqual(f.sent,[])
})

test('130 model switches at the admission and collection boundaries cannot change the owner of a reply',async()=>{
  const f=fixture()
  const change=()=>{f.agent.model.current=()=>({...worker,model:'other'})}
  const error=await failure(f.request())
  await failure(f.request('next',{resume:error.resume,checkResume:change}))
  assert.equal(f.followups.length,0)
  const g=fixture()
  record(g.events,{reason:completed})
  g.ctx.sessions.flush=async()=>{g.agent.model.current=()=>({...worker,provider:'other'})}
  await failure(g.request('first',{recover:true}))
  assert.equal(g.sent.length,0)
})

test('130 host command events survive a missing local receipt as an unsafe retry marker',async()=>{
  for(const when of ['turn','prompt','flush']){
    const f=fixture()
    f.control.db={all:()=>[{name:'grep'}]}
    f.ctx.sessionController.prompt=async()=>{
      record(f.events,{tools:['grep','pwsh']})
      if(when==='prompt'){
        f.events.length=f.events.findIndex(e=>e.type==='tool/result')
        throw new Notice('NETWORK')
      }
    }
    if(when==='flush')f.ctx.sessions.flush=async()=>{throw new Notice('TIMEOUT')}
    const error=await failure(f.request())
    assert.equal(error.resume,undefined)
    assert.equal(error.calledTools,true)
    assert.equal(error.unconfirmedTools,true)
    assert.doesNotMatch(JSON.stringify(error),/private-argument|private-output/)
  }
})

test('130 equal tool counts cannot hide a different ledger at collection or follow-up',async()=>{
  for(const when of ['collect','send','unchanged']){
    const f=fixture()
    let ledger=['grep','glob']
    f.control.db={all:()=>ledger.map(name=>({name}))}
    if(when==='collect'){
      record(f.events,{tools:['grep','grep'],reason:completed})
      await failure(f.request('first',{recover:true}))
    }else{
      f.ctx.sessionController.prompt=async()=>{record(f.events,{tools:['glob','grep']})}
      const {resume}=await failure(f.request())
      assert.equal(resume.tools,2)
      const job=f.request('next',{resume,checkResume(){if(when==='send')ledger=['glob','glob']}})
      if(when==='send')await failure(job)
      else assert.equal((await job).text,'final answer')
    }
    assert.equal(f.followups.length,when==='unchanged'?1:0)
  }
})

test('temporary failures use structured DSH facts only',()=>{
  for(const [code,expected] of Object.entries({TRANSPORT:'NETWORK',HTTP_502:'SERVER',RATE_LIMIT:'RATE_LIMIT',
    TIMEOUT:'TIMEOUT',STREAM_CLOSED:'STREAM_CLOSED',EMPTY_RESPONSE:'EMPTY_RESPONSE'})){
    assert.equal(proof(record([],{reason:{kind:'error',error:{code}}})).reason,expected)
  }
  for(const reason of [completed,{kind:'blocked'},{kind:'forked'},{kind:'max-tokens'},
    ...['user','parent','hook','legacy'].map(kind=>({kind:'aborted',reason:{kind,reason:'timeout'}})),
    {kind:'error',error:{code:'TRANSPORT',status:403}},
    ...['AUTH','QUOTA','ABORTED','INVALID_TOOL_ARGUMENTS','UNKNOWN','HTTP_401','HTTP_403'].map(code=>
      ({kind:'error',error:{code,message:'TIMEOUT'}}))]){
    assert.equal(proof(record([],{reason})),undefined)
  }
})

test('unknown, mutating, unpaired, failed and repaired calls never become a checkpoint',()=>{
  for(const name of ['group_mention','group_send','team_send','write','edit','pwsh','todo_write','run_code','mcp__x__read','unknown']){
    assert.equal(proof(record([],{tools:['read',name]})),undefined,name)
  }
  for(const change of [
    e=>{e['tool/call'].data.callId='wrong'},e=>{e['tool/call'].data.step=2},
    e=>{e['tool/call'].data.name='write'},e=>{e['tool/result'].data.message.isError=true},
    e=>{e['tool/result'].data.error={code:'TOOL_OUTCOME_UNKNOWN'}},
    e=>{e['tool/result'].data.message.source.callId='wrong'},e=>{e['tool/result'].sourceEventSeqs=[0]},
    e=>{e['tool/result'].type='assistant/attempt'},e=>{e['tool/call'].type='unknown'},
    e=>{e['assistant/message'].data.message.source.provider='changed'},
    e=>{e['assistant/message'].data.message.content.pop()},
    e=>{e['assistant/attempt'].type='approval/asked'},e=>{e['assistant/attempt'].type='tool/ptc-dispatch'},
    e=>{e['user/message'].data=input('extra')},e=>{e['turn/end'].seq++}
  ]){
    const events=record([],{tools:['read']})
    change(Object.fromEntries(events.map(e=>[e.type,e])))
    assert.equal(proof(events),undefined,change.toString())
  }
})

test('only our deadline hook can attest a timer cancellation, never a racing user stop',async()=>{
  for(const [user,reason,expected] of [[false,undefined,'STEP_TIMEOUT'],[true,undefined,undefined],
    [false,'idle','IDLE_TIMEOUT'],[true,'idle',undefined],[false,'total',undefined]]){
    const f=fixture(),timer=new AbortController(),stop=new AbortController(),idle=Promise.withResolvers()
    const signal=AbortSignal.any([timer.signal,stop.signal])
    f.agent.whenIdle=()=>idle.promise
    f.ctx.sessionController.prompt=async()=>{
      f.agent.status='running'
      record(f.events,{tools:['read'],prefix:true})
      const end=f.events.pop()
      f.agent.cancel=cause=>{
        f.cancelled.push(cause)
        end.data.reason={kind:'aborted',reason:user?{kind:'user'}:cause}
        f.events.push(end)
        f.agent.status='idle'
        idle.resolve()
      }
      timer.abort(new DOMException('deadline','TimeoutError'))
      throw signal.reason
    }
    const err=await failure(f.request('first',{timer:timer.signal,deadline:{reason,check(){}}},signal))
    assert.deepEqual(f.cancelled,[{kind:'hook',reason:deadlineMarker('first',reason)}])
    assert.equal(err.resume?.reason,expected)
    if(expected)assert.equal(err.resume.tools,1)
  }
})

test('recovery across streamed failures, access denials, route changes, and side effects',t=>{
  const errors=[
    ['TIMEOUT',408,'TIMEOUT'],['NETWORK',undefined,'NETWORK'],['TRANSPORT',502,'NETWORK'],
    ['RATE_LIMIT',429,'RATE_LIMIT'],['SERVER_ERROR',503,'SERVER'],['HTTP_504',504,'SERVER'],
    ['STREAM_CLOSED',undefined,'STREAM_CLOSED'],['EMPTY_RESPONSE',undefined,'EMPTY_RESPONSE'],
    ['RATE_LIMIT',403],['TRANSPORT',401],['NETWORK',400],['AUTH',401],['QUOTA',429],
    ['UNKNOWN',undefined],['ABORTED',undefined],['INVALID_TOOL_ARGUMENTS',400]
  ]
  const operations=['read','read_image','glob','grep','group_status','group_history','group_knowledge',
    'write','edit','run_code','pwsh','team_send','group_send','group_mention','unknown','mcp__x__read']
  const runs=Number(process.env.FAULT_REPEATS||1)
  assert.ok(Number.isInteger(runs)&&runs>=1&&runs<=64)
  let samples=0,eligible=0
  for(let k=0;k<runs;k++)for(const [code,status,reason] of errors)for(const [i,op] of operations.entries()){
    for(const changed of ['none','model','request','missing-tool-result','late-user']){
      const events=record([],{reason:{kind:'error',error:{code,status,message:'not a trusted signal'}},
        tools:[...Array.from({length:k},()=>operations[k%7]),op],prefix:!!(k%2)})
      if(changed==='model')events.find(e=>e.type==='request/header').data.header.config.model='other'
      if(changed==='request')events.find(e=>e.type==='user/message').data.source.rpcId='wrong'
      if(changed==='missing-tool-result')events.splice(events.findLastIndex(e=>e.type==='tool/result'),1)
      if(changed==='late-user')record(events,{message:input('later')})
      const expected=changed==='none'&&i<7?reason:undefined
      const receipt=proof(events)
      assert.equal(receipt?.reason,expected,JSON.stringify({code,status,op,changed,k}))
      if(expected){
        assert.equal(receipt.tools,k+1)
        eligible++
      }
      samples++
    }
  }
  t.diagnostic(JSON.stringify({faultChecks:samples,eligible,blocked:samples-eligible}))
})
