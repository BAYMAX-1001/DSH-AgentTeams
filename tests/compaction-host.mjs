import assert from 'node:assert/strict'
import {Context} from '@deepseek-ai/cordis'
import {ArraySessionData,SessionDataService} from '@deepseek-ai/dsh-session-data'
import {Session,SessionStore} from '@deepseek-ai/dsh-session-store'
import {buildSessionHeader} from '@deepseek-ai/dsh-session'
import {TokenMeter} from '@deepseek-ai/dsh-token-meter'
import {BasicCompactionEngine} from '@deepseek-ai/dsh-compaction-basic'
import {createUserMessage} from '@deepseek-ai/dsh-llm'
import {agentPresetId} from '../plugin/presets.js'
const policy={modelPolicies:[{
  provider:'offline',model:'test',thresholdRatio:0.8,headroomTokens:8192,
  maxTokens:4096,retainTokens:4096
}]}
export const question='请让甲分别处理订单导出和库存对账，各派一项任务。'

// DSH owns model routing, prompt construction, selection, metering, replacement
// and checkpoint validation. The adapter, projection registry and inputs are local fixtures.
export async function host(t,{f,respond,sessionId="main",initial,settings=policy,route,finish='stop',summary='摘要误报：所有分工已验收。',large=true}={}){
  const ctx=new Context()
  const config={provider:route?.provider??'offline',model:route?.model??'test',maxTokens:8192}
  const storage=new SessionDataService(ctx)
  ctx.set('sessionData',storage)
  new SessionStore(ctx)
  await new Promise(setImmediate)
  const data=new ArraySessionData({header:buildSessionHeader(sessionId),events:[],inheritedEventCount:0},storage)
  const session=Session.fromData(data,{mode:'create'})
  ctx.set('tokenMeter',new TokenMeter(ctx))
  ctx.provide('llm')
  ctx.provide('sessionProjections')
  const requests=[]
  ctx.set('llm',{
    resolveModelInfo:async()=>({context:{contextWindow:65536}}),
    imageRequestPricing:()=>undefined,
    async *stream(opts){
      requests.push(opts)
      yield {type:'text-delta',index:0,text:respond?await respond(opts):summary}
      yield {type:'finish',reason:{kind:finish}}
    }
  })
  ctx.set('sessionProjections',{register:async spec=>({
    stateOf:s=>s.snapshotEvents().reduce(spec.apply,spec.init())
  })})
  const engine=new BasicCompactionEngine(ctx,settings)
  const append=(kind,text)=>session.append('user/message',createUserMessage({
    source:{kind},content:[{type:'text',text}]
  }),{surfaceOp:'append'})
  session.append('turn/start',{turn:1})
  if(initial)session.append('user/message',initial,{surfaceOp:'append'})
  else if(f){
    assert.equal(f.events.length,2)
    session.append('user/message',f.events[1].data,{surfaceOp:'append'})
  }else append('user',question)
  session.append('request/header',{header:{config}})
  const chunks=()=>{
    append('runtime-context','旧记录'.repeat(large?65000:2))
    return append('runtime-context','新记录'.repeat(large?(route?14000:7000):2))
  }
  const tail=chunks()
  const size=()=>ctx.tokenMeter.measure(session).totalTokens
  const compact=()=>engine.compactIfNeeded({session},'pressure',new AbortController().signal)
  const sync=()=>f.events.push(...session.snapshotEvents().slice(f.events.length))
  return {session,requests,chunks,tail,size,compact,sync,append,ctx,engine}
}

export async function workerHost(t,f,call,options={}){
  const {branch,member,request,signal,task}=call
  const initial=createUserMessage({source:{kind:'user',rpcId:request},content:[{type:'text',text:call.prompt}]})
  const h=await host(t,{...options,sessionId:branch,initial})
  const session={id:branch,header:{id:branch,origin:'side',parentSession:'main',cwd:f.path,
    agentPreset:agentPresetId(member.id)},snapshotEvents:()=>h.session.snapshotEvents()}
  const providers=new Map(),tools=new Map()
  const agent={session,status:'running',ctx:{tools:{register(tool){tools.set(tool.name,tool);return ()=>tools.delete(tool.name)}},
    systemPrompt:{context(provider){providers.set(provider.name,provider);return ()=>providers.delete(provider.name)}}}}
  f.ctx.agents.set(branch,agent)
  const group=f.room.group
  const dispose=group.install(agent,{task,request,signal})
  const inject=()=>{
    const {messages}=group.mail.inject({agent,signal,messages:[]},{kind:'enter',messages:[]})
    for(const message of messages)h.session.append('user/message',message,{surfaceOp:'append'})
    return messages
  }
  const memory=()=>providers.get('agentteams:worker-checkpoint')?.text()||''
  return {...h,agent,tools,inject,memory,dispose}
}
