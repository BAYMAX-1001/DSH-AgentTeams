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
export async function host(t,{f,respond,sessionId="main",initial,seedEvents,settings=policy,route,finish='stop',summary='摘要误报：所有分工已验收。',large=true}={}){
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
  for(const e of seedEvents)session.append(e.type,e.data,{surfaceOp:e.surfaceOp,sourceEventSeqs:e.sourceEventSeqs})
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
