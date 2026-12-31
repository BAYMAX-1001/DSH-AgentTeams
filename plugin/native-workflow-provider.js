import {randomUUID} from 'node:crypto'
import {setImmediate as nextTurn} from 'node:timers/promises'

export const providerName='agent-teams-fixed-workflow'

function matches(ticket,parent){
  return ticket.parent===parent&&ticket.session===parent.session&&
    ticket.id===parent.id&&ticket.id===parent.session.id
}

function ticketPrompt(request){
  // RC2's PTC host sends one plain text block. Never interpret prompt text,
  // metadata or the resolved cwd as instructions for a member.
  const {prompt}=request
  if(!Array.isArray(prompt)||prompt.length!==1)return
  const block=prompt[0]
  if(block?.type!=='text'||typeof block.text!=='string'||Object.keys(block).length!==2)return
  if(request.agentOptions!==undefined||request.agentPreset!==undefined||
     request.outputSchema!==undefined||request.maxDepth!==undefined||request.model!==undefined)return
  if(request.provider!==undefined&&request.provider!==providerName)return
  if(request.delivery!==undefined&&request.delivery!=='caller')return
  return block.text
}

async function executeTicket(ticket,signal){
  // Give the manager a chance to publish the handle or roll back admission
  // before starting an approved assignment with side effects.
  await nextTurn()
  const {execute,parent}=ticket
  try{
    signal.throwIfAborted()
    if(!matches(ticket,parent))return {stopReason:'error',output:[]}
    const ok=await execute(signal)
    if(ok===true&&!signal.aborted&&matches(ticket,parent)){
      return {stopReason:'completed',output:[{type:'text',text:'ok'}]}
    }
  }catch(error){
    // The callback owns detailed reporting. Keep errors and member data
    // out of workflow progress, lifecycle events and the script's result.
    if(error?.name==='AbortError')return {stopReason:'aborted',output:[]}
  }
  return {stopReason:signal.aborted?'aborted':'error',output:[]}
}

export function installNativeProvider(ctx){
  const pending=new Map(),active=new Set()
  let closed=false
  const subagents=ctx.get?ctx.get('subagents'):ctx.subagents
  const unregister=subagents.registerProvider({
    name:providerName,
    inheritsParentContext:false,
    capabilities:{agentOptions:false,agentPreset:false,outputSchema:false,depthLimit:false},
    async start(request){
      const prompt=ticketPrompt(request)
      const ticket=pending.get(prompt)
      if(!ticket||!matches(ticket,request.parent))throw new Error('固定团队分工凭据无效或已失效')
      // Consume synchronously, including when startup is already cancelled.
      pending.delete(prompt)
      request.signal.throwIfAborted()
      const controller=new AbortController()
      const signal=AbortSignal.any([request.signal,controller.signal])
      const run={
        id:randomUUID(),
        result:executeTicket(ticket,signal).finally(()=>active.delete(run)),
        async dispose(){
          if(active.has(run))controller.abort()
          await run.result
        }
      }
      active.add(run)
      return run
    }
  })

  return {
    issue(parent,execute){
      if(closed)throw new Error('固定团队工作流已关闭')
      const id=parent?.id,session=parent?.session
      if(typeof id!=='string'||!id.trim()||session?.id!==id||typeof execute!=='function'){
        throw new TypeError('固定团队分工缺少有效父会话或执行函数')
      }
      // PTC uses the first line as a fallback display label.
      const prompt='固定团队分工\n'+randomUUID()
      pending.set(prompt,{id,parent,session,execute})
      return {prompt,revoke(){pending.delete(prompt)}}
    },
    async close(){
      try{
        if(!closed){
          closed=true
          pending.clear()
          unregister()
        }
      }finally{
        await Promise.all([...active].map(run=>run.dispose()))
      }
    }
  }
}
