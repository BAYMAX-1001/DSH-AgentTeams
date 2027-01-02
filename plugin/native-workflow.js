import {audit} from './policy.js'
import {openNativeAudit,closeNativeAudit} from './native-audit.js'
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
    this.waiting=new Set()
    this.retryDelay=200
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
        if(this.db.tx&&task.run){
          try{item.auditToken=openNativeAudit(this.db,task,id)}
          catch{this.ctx.logger?.warn?.('计划运行记录未能保存')}
        }
        if(!item.auditToken)this.note(item,'原生工作流启动',id)
      }
      await item.execute()
      controller.signal.throwIfAborted()
      result.resolve()
      return true
    }catch(error){
      result.reject(error)
      return false
    }finally{
      item.settled=true
      signal?.removeEventListener('abort',stop)
    }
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
    const parent=this.ctx.agents?.get(items[0].task.parentSession)
    // Older profiles and cold recovery may have no live parent. No new
    // agent or session is created to substitute for a missing parent.
    if(!parent){
      for(const item of items)this.fallback(item,'主会话暂未激活')
      return
    }
    // The persisted nativePending marker stays untouched until Flow admits
    // the original run. Queued members own no VM, provider ticket or timeout.
    const wave={parent,session:parent.session,items:new Set(items)}
    const cancel=()=>{
      for(const item of wave.items)if(item.controller.signal.aborted){
        wave.items.delete(item)
        item.result.reject(new Notice(stale))
      }
      if(!wave.items.size)this.dequeue(wave)
    }
    wave.cancel=cancel
    for(const item of items)item.controller.signal.addEventListener('abort',cancel,{once:true})
    this.waiting.add(wave)
    this.pump()
  }
  dequeue(wave){
    this.waiting.delete(wave)
    for(const item of wave.items)item.controller.signal.removeEventListener('abort',wave.cancel)
    if(!this.waiting.size){
      clearTimeout(this.retry)
      this.retry=undefined
      this.retryDelay=200
    }
    return [...wave.items]
  }
  width(parent,count){
    // The DSH subagent ceiling is shared by all workflows under a root.
    // Account for launches not yet visible in capacityOf() before starting
    // another VM. Let the script feed a bounded number of parallel lanes.
    const sub=this.ctx.get?.('subagents')??this.ctx.subagents
    if(!sub?.capacityOf)return count
    const {limit,running}=sub.capacityOf(parent)
    let available=limit-running
    for(const active of this.live)if(active.parent===parent)
      available-=Math.max(0,active.width-active.inFlight)
    return Math.min(count,available)
  }
  pump(){
    if(this.closed||this.pumping)return
    this.pumping=true
    try{
      // FIFO among eligible waves. A saturated parent cannot block an
      // independent session. Revalidate the parent before minting tickets.
      for(const wave of this.waiting){
        if(this.closed||this.live.size>=this.limit)break
        const {parent}=wave
        if(this.ctx.agents?.get(parent.id)!==parent||parent.session!==wave.session){
          for(const item of this.dequeue(wave))item.result.reject(new Notice(stale))
          continue
        }
        let engine,provider,width
        try{
          engine=this.engine?.get()
          provider=this.provider()
          width=this.width(parent,wave.items.size)
        }catch{}
        if(!engine||!provider||!Number.isSafeInteger(width)){
          for(const item of this.dequeue(wave))this.fallback(item,'宿主工作流不可用')
          continue
        }
        if(width<1)continue
        const items=this.dequeue(wave)
        this.retryDelay=200
        const group={controller:new AbortController(),parent,width,inFlight:0,items}
        this.live.add(group)
        group.done=this.drive(group,items,parent,engine,provider).finally(()=>{
          this.live.delete(group)
          this.pump()
        })
      }
      // External DSH activations may release a slot even without publishing
      // a child, so a lifecycle event alone cannot wake every waiter. Use
      // one backoff timer only when the VM pool itself still has room.
      if(this.waiting.size&&this.live.size<this.limit&&!this.retry){
        this.retry=setTimeout(()=>{this.retry=undefined;this.pump()},this.retryDelay)
        this.retry.unref()
        this.retryDelay=Math.min(2000,2*this.retryDelay)
      }
    }finally{this.pumping=false}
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
      const checkStartup=()=>{
        if(items.some(i=>i.native))return
        if(items.some(i=>this.engine?.waiting?.(i.ticket.prompt))){
          timer=setTimeout(checkStartup,this.timeout).unref()
          return
        }
        for(const item of items)if(!item.taken){
          item.ticket.revoke()
          this.fallback(item,'原生工作流启动超时')
        }
        controller.abort()
      }
      timer=setTimeout(checkStartup,this.timeout).unref()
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
          const detail=run.id+(ok?' · 已返回':' · 请以分工状态为准')
          if(item.auditToken){
            try{closeNativeAudit(this.db,item.auditToken,item.task,detail)}
            catch{this.ctx.logger?.warn?.('原生工作流回执未能保存')}
          }else this.note(item,'原生工作流回执',detail)
        }
      }
      try{await run?.dispose()}catch{this.ctx.logger?.warn?.('原生工作流清理未完成')}
    }
  }
  async close(){
    this.closed=true
    for(const wave of this.waiting)
      for(const item of this.dequeue(wave))item.result.reject(new Notice(stale))
    const live=[...this.live]
    // Give finished providers a short chance to publish their real outcome.
    // A still executing wave is cancelled immediately, as before.
    const settling=[]
    for(const group of live){
      if(group.items.every(i=>i.settled))settling.push(group.done)
      else group.controller.abort()
    }
    if(settling.length){
      let timer
      try{
        await Promise.race([Promise.allSettled(settling),new Promise(resolve=>{timer=setTimeout(resolve,500)})])
      }finally{clearTimeout(timer)}
    }
    for(const group of live)if(this.live.has(group))group.controller.abort()
    await Promise.allSettled(live.map(group=>group.done))
    await this.engine?.close()
  }
}
