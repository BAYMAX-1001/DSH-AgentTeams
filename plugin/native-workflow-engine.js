import {createRequire} from 'node:module'
import {setTimeout as delay} from 'node:timers/promises'
import {providerName as fixedProvider} from './native-workflow-provider.js'

const attached=new WeakMap()
const unavailable=Object.freeze({get:()=>undefined,close:async()=>{}})

// Other host tools can take the last slot while the VM starts. DSH raises
// ACTIVATION_LIMIT_REACHED before it calls the provider, so this one case
// can retain its unconsumed ticket and wait without restarting the script.
function capacityAware(sub,waiting){
  return {
    getProvider:name=>sub.getProvider(name),
    async startActivation(spec){
      const ticket=spec.prompt[0].text
      try{
        for(;;){
          spec.signal.throwIfAborted()
          try{return await sub.startActivation(spec)}
          catch(error){
            if(error?.code!=='ACTIVATION_LIMIT_REACHED'||spec.provider!==fixedProvider)throw error
            waiting.add(ticket)
            for(let ms=150;;ms=Math.min(1500,ms*2)){
              await delay(ms,undefined,{signal:spec.signal})
              const capacity=sub.capacityOf?.(spec.parent)
              if(!capacity||capacity.running<capacity.limit)break
            }
            waiting.delete(ticket)
          }
        }
      }finally{waiting.delete(ticket)}
    }
  }
}

// Web presets have separate workflowEngine scopes. Load only the engine in
// ours, sharing the host's PTC runtime and the parent session's sandbox policy.
export function attachWorkflowEngine(ctx){
  const current=attached.get(ctx)
  if(current)return current
  try{
    if(typeof ctx?.isolate!=='function'||typeof ctx.get!=='function'||typeof ctx.effect!=='function')return unavailable
    // A linked plugin can live outside the DSH installation's node_modules.
    const require=createRequire(ctx.get('profileContext')?.installAnchor??import.meta.url)
    const Engine=require('@deepseek-ai/dsh-workflow-ptc').default
    if(typeof Engine?.prototype?.start!=='function')return unavailable
    const scope=ctx.isolate('workflowEngine')
    if(scope===ctx||scope.get('workflowEngine')!==undefined)return unavailable
    // Keep optional dependencies off the main plugin's required inject list.
    // Cordis tears down this child and reactivates it on service replacement.
    const waiting=new Set()
    const owner=scope.inject(['subagents','ptcRuntime','sandboxPolicy','workingDirectory'],child=>{
      const runtime=child.ptcRuntime,sub=child.subagents
      if(runtime?.language!=='typescript'||typeof runtime.resolve!=='function'||typeof runtime.run!=='function'||
        typeof sub?.getProvider!=='function'||typeof sub.startActivation!=='function'||
        typeof child.sandboxPolicy?.resolve!=='function'||typeof child.workingDirectory?.ensure!=='function')return
      const local=child.isolate('subagents')
      if(local.get('subagents')!==undefined)return
      local.provide('subagents',capacityAware(sub,waiting))
      local.plugin(Engine,{provider:fixedProvider})
    })
    let closing
    const handle={
      get:()=>closing?undefined:scope.get('workflowEngine'),
      waiting:ticket=>waiting.has(ticket),
      close(){
        if(!closing){
          attached.delete(ctx)
          closing=Promise.resolve(owner.dispose())
        }
        return closing
      },
    }
    ctx.effect(()=>handle.close)
    attached.set(ctx,handle)
    return handle
  }catch{
    // Older installations may lack workflow-ptc or the Cordis isolation API.
    return unavailable
  }
}

// Only opaque tickets cross into the guest. The default agent label includes
// the prompt, so always supply an ordinal instead. Keep flags in ticket order.
const script=`
phase('执行团队分工')
const {tickets,width}=args
const receipts=Array(tickets.length).fill(false)
let next=0
await parallel(Array.from({length:width},()=>async()=>{
  while(next<tickets.length){
    const index=next++
    const result=await agent(tickets[index],{label:'成员 '+(index+1)})
    receipts[index]=result==='ok'
  }
}))
return receipts
`

// The caller owns the native run and must await run.dispose() on every exit.
export function startNativeBatch(engine,parent,providerName,prompts,signal,width=prompts?.length){
  if(providerName!==fixedProvider)throw new TypeError('团队工作流执行通道不匹配')
  if(!Array.isArray(prompts)||!prompts.length)throw new TypeError('缺少团队工作流票据')
  if(!Number.isSafeInteger(width)||width<1||width>prompts.length)throw new TypeError('工作流并发数量无效')
  const tickets=[...prompts]
  if(tickets.some(ticket=>typeof ticket!=='string'||!ticket.trim())||new Set(tickets).size!==tickets.length)
    throw new TypeError('团队工作流票据无效或重复')
  return engine.start({
    parent,signal,script,args:{tickets,width},subagentProvider:providerName,maxTotalAgents:tickets.length,
    meta:{name:'agent-teams-batch',description:'并行执行已分配的团队任务',phases:[{title:'执行团队分工'}]},
  })
}
