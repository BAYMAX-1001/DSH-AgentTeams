import {audit} from './policy.js'
import {need,Notice} from './notice.js'
import {attachWorkflowEngine,startNativeBatch} from './native-workflow-engine.js'
import {installNativeProvider,providerName} from './native-workflow-provider.js'

// A native run owns just one ready wave. The plan, checkpoints, approvals,
// file reservations and the authoritative delivery live in the existing DB.
// PTC receives opaque handles, never a prompt, file contents or permissions.
const stale='计划分工或会话已变化，请重新检查当前计划。'
const missing='原生工作流未返回成员启动回执，请核对分工后继续。'
export function nativePlanRunner(ctx,db){
  let engine,provider
  try{
    engine=attachWorkflowEngine(ctx)
    ctx.inject(['subagents'],child=>{
      try{
        const current=installNativeProvider(child)
        provider=current
        child.effect(()=>async()=>{
          if(provider===current)provider=undefined
          await current.close()
        },'teams.workflow.provider')
      }catch{ctx.logger?.warn?.('原生工作流成员接口不可用，保留固定成员调度。')}
    })
  }catch{ctx.logger?.warn?.('原生工作流未加载，保留固定成员调度。')}
  return new NativePlanRunner(ctx,db,{engine,provider:()=>provider})
}

export class NativePlanRunner {
  constructor(ctx,db,{engine,provider,start=startNativeBatch,timeout=15000,limit=8}){
    Object.assign(this,{ctx,db,engine,provider,start,timeout,limit})
    this.pending=new Map()
    this.live=new Set()
    this.counts={batches:0,admitted:0,started:0,completed:0,failed:0,fallback:0}
    this.closed=false
  }
  stats(){return {...this.counts,active:this.live.size}}
  note(item,action,detail){
    try{audit(this.db,item.task.id,'调度器',action,item.task.planId+' · '+detail)}
    catch{this.ctx.logger?.warn?.('计划运行记录未能保存')}
  }
  // Coalesce synchronous claims only. No SQL transaction or user reply is
  // kept open while waiting for the VM, and different parents never mix.
  submit(task,controller,execute){
    if(this.closed||controller.signal.aborted)return Promise.reject(new Notice(stale))
    const key=JSON.stringify([task.parentSession,task.planId])
    let batch=this.pending.get(key)
    if(!batch){
      batch=[]
      this.pending.set(key,batch)
      queueMicrotask(()=>{
        this.pending.delete(key)
        this.dispatch(batch)
      })
    }
    const result=Promise.withResolvers()
    batch.push({task,controller,execute,result,taken:false})
    return result.promise
  }
  async take(item,signal,id){
    if(item.taken)return false
    item.taken=true
    const {task,controller,result}=item
    const stop=()=>controller.abort()
    try{
      if(signal){
        if(signal.aborted)stop()
        signal.addEventListener('abort',stop,{once:true})
      }
      controller.signal.throwIfAborted()
      need(!this.closed&&(!item.parent||this.ctx.agents.get(task.parentSession)===item.parent),stale)
      if(id){
        item.native=true
        this.counts.started++
        this.note(item,'原生工作流启动',id)
      }
      await item.execute()
      controller.signal.throwIfAborted()
      result.resolve()
      return true
    }catch(error){
      result.reject(error)
      return false
    }finally{signal?.removeEventListener('abort',stop)}
  }
  fallback(item,reason){
    if(item.taken)return
    this.counts.fallback++
    this.note(item,'沿用固定成员调度',reason)
    void this.take(item)
  }
  dispatch(batch){
    const items=batch.filter(item=>{
      if(!this.closed&&!item.controller.signal.aborted)return true
      item.result.reject(new Notice(stale))
      return false
    })
    if(!items.length)return
    let engine,provider,parent
    try{
      engine=this.engine?.get()
      provider=this.provider()
      parent=this.ctx.agents.get(items[0].task.parentSession)
    }catch{}
    // Older profiles and cold recovery may have no live parent. No new
    // agent or session is created to substitute for a missing parent.
    if(!engine||!provider||!parent||this.live.size>=this.limit){
      const reason=!parent?'主会话暂未激活':!engine||!provider?'宿主工作流不可用':'原生工作流并发已满'
      for(const item of items)this.fallback(item,reason)
      return
    }
    // The DSH subagent ceiling is shared by all workflows under a root.
    // Account for launches not yet visible in capacityOf() before starting
    // another VM. Let the script feed a bounded number of parallel lanes.
    let width=items.length
    try{
      const sub=this.ctx.get?.('subagents')??this.ctx.subagents
      if(sub?.capacityOf){
        const {limit,running}=sub.capacityOf(parent)
        let available=limit-running
        for(const active of this.live)if(active.parent===parent)
          available-=Math.max(0,active.width-active.inFlight)
        width=Math.min(width,available)
      }
    }catch{width=0}
    if(width<1){
      for(const item of items)this.fallback(item,'当前主会话的原生成员名额已满')
      return
    }
    const group={controller:new AbortController(),parent,width,inFlight:0}
    this.live.add(group)
    group.done=this.drive(group,items,parent,engine,provider).finally(()=>this.live.delete(group))
  }
  async drive(group,items,parent,engine,provider){
    const {controller}=group
    let run,outcome,timer
    const cancelled=()=>{
      for(const item of items){
        if(!item.taken&&item.controller.signal.aborted){
          item.taken=true
          item.result.reject(new Notice(stale))
        }
      }
      if(items.every(i=>i.controller.signal.aborted))controller.abort()
    }
    try{
      for(const item of items){
        item.parent=parent
        item.ticket=provider.issue(parent,async signal=>{
          group.inFlight++
          try{return await this.take(item,signal,run?.id)}
          finally{group.inFlight--}
        })
        item.controller.signal.addEventListener('abort',cancelled,{once:true})
      }
      run=this.start(engine,parent,providerName,items.map(i=>i.ticket.prompt),controller.signal,group.width)
      this.counts.batches++
      this.counts.admitted+=items.length
      // A slow startup must not hold file reservations forever. Never time
      // out an executing member here; Flow owns its task/approval deadlines.
      timer=setTimeout(()=>{
        if(items.some(i=>i.native))return
        for(const item of items)if(!item.taken){
          item.ticket.revoke()
          this.fallback(item,'原生工作流启动超时')
        }
        controller.abort()
      },this.timeout)
      timer.unref()
      outcome=await run.result
    }catch{}finally{
      clearTimeout(timer)
      for(const [index,item] of items.entries()){
        item.ticket?.revoke()
        item.controller.signal.removeEventListener('abort',cancelled)
        if(!item.taken){
          if(this.closed||controller.signal.aborted||outcome?.stopReason==='cancelled'||outcome?.stopReason==='completed'){
            item.taken=true
            item.result.reject(new Notice(missing))
          }else this.fallback(item,'原生引擎未启动该成员')
        }
        if(item.native){
          const ok=outcome?.stopReason==='completed'&&outcome.value?.[index]===true
          this.counts[ok?'completed':'failed']++
          this.note(item,'原生工作流回执',run.id+(ok?' · 已返回':' · 请以分工状态为准'))
        }
      }
      try{await run?.dispose()}catch{this.ctx.logger?.warn?.('原生工作流清理未完成')}
    }
  }
  async close(){
    this.closed=true
    const live=[...this.live]
    for(const group of live)group.controller.abort()
    await Promise.allSettled(live.map(group=>group.done))
    await this.engine?.close()
  }
}
