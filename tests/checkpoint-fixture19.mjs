import assert from 'node:assert/strict'
import {DshRuntime} from '../plugin/runtime.js'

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

export {fixture,record,timeout,completed,worker}
