import {realpathSync} from 'node:fs'
import {access,audit} from './policy.js'
import {field,need,Notice} from './store.js'

const IDLE=15*60_000
const quiet=agent=>agent.status==='idle'&&!agent.inbox?.nextTurn?.length&&!agent.inbox?.nextStep?.length
const archived=(ctx,row)=>[row.session,row.parent].some(id=>ctx.workspaceRegistry?.archivedSessionIds?.includes(id))

// Only a handle returned to this plugin by DSH carries the right to release
// an agent. A live session opened elsewhere is never disposed by this pool.
export class Branches {
  constructor(ctx,db){
    this.ctx=ctx
    this.db=db
    this.owned=new Map()
    this.locks=new Map()
    this.closed=false
  }
  register(handle,a){
    if(typeof handle?.dispose!=='function')return
    const h=handle.agent.session.header
    if(h.origin!=='side'||h.isSeeded||!h.parentSession)return
    this.db.sql('INSERT OR REPLACE INTO managed_branches VALUES(?,?,?,?,?,?)',h.id,a.id,h.agentPreset,h.parentSession,h.cwd,Date.now())
    this.owned.set(h.id,handle)
  }
  listen(){
    this.ctx.on('session/event',(session,e)=>{
      if(!this.closed&&e.type==='turn/end'&&this.owned.has(session.id))
        this.db.sql('UPDATE managed_branches SET updated=? WHERE session=?',Date.now(),session.id)
    },{global:true})
    this.ctx.on('agent/disposed',({agent})=>{
      if(this.owned.get(agent.id)?.agent===agent)this.owned.delete(agent.id)
    },{global:true})
    const timer=setInterval(()=>this.sweep().catch(()=>{}),60000)
    timer.unref?.()
    return ()=>clearInterval(timer)
  }
  find(id){
    if(!id)return
    return this.db.get(`SELECT b.*,t.id thread,t.status FROM managed_branches b
      LEFT JOIN links l ON b.session=l.session AND b.agent=l.agent
      LEFT JOIN team_members m ON m.session=b.session AND b.agent=m.agent
      LEFT JOIN team_rooms r ON r.team=m.team
      JOIN threads t ON t.id=coalesce(l.thread,r.thread)
      WHERE b.session=?`,id)
  }
  state(id){
    const row=this.find(id)
    if(!row)return {power:null,canSleep:false,canWake:false}
    const agent=this.ctx.agents?.get(id)
    const owned=this.owned.get(id)?.agent
    const busy=this.locks.has(id)||!!(agent&&!quiet(agent))
    const active=['running','recovering'].includes(row.status)
    const enabled=!busy&&!active&&!this.closed&&!archived(this.ctx,row)
    return {power:busy?'busy':agent?'awake':'asleep',canSleep:enabled&&!!agent&&agent===owned,canWake:enabled&&!agent}
  }
  locked(id,fn){
    if(this.closed)return Promise.reject(new Notice('插件正在切换'))
    const last=this.locks.get(id)
    const next=Promise.resolve(last).catch(()=>{}).then(fn).finally(()=>{if(this.locks.get(id)===next)this.locks.delete(id)})
    this.locks.set(id,next)
    return next
  }
  async sweep(now=Date.now()){
    const due=this.db.all('SELECT session FROM managed_branches WHERE updated<=?',now-IDLE)
    for(const {session} of due){
      if(this.closed)return
      if(this.state(session).canSleep)await this.power(session,'sleep',now-IDLE).catch(()=>{})
    }
  }
  async close(){
    this.closed=true
    await Promise.allSettled(this.locks.values())
    this.owned.clear()
  }
  async power(id,op,deadline=null){
    const key=field(id,128)
    const status=this.state(key)
    need(op==='sleep'?status.canSleep:op==='wake'&&status.canWake,'当前会话不归插件管理、正在执行或状态已变更')
    return this.locked(key,async()=>{
      const row=this.find(key)
      need(row&&!this.closed&&!archived(this.ctx,row)&&!['running','recovering'].includes(row.status),'已有任务开始，请稍后再试')
      if(op==='wake')await this.wake(row)
      else{
        const handle=this.owned.get(key)
        need(handle&&handle.agent===this.ctx.agents.get(key)&&quiet(handle.agent),'会话忙碌，暂不能休眠')
        const agent=handle.agent
        const seq=agent.session.seq
        await this.ctx.sessions.flush(agent.session)
        const current=this.find(key)
        need(current&&quiet(agent)&&agent.session.seq===seq&&this.ctx.agents.get(key)===agent&&
          !['running','recovering'].includes(current.status)&&(deadline==null||current.updated<=deadline),'成员刚收到新消息，请稍后再试')
        await handle.dispose()
        this.owned.delete(key)
      }
      audit(this.db,row.thread,deadline==null?'用户':'调度器',op==='wake'?'唤醒成员':'成员休眠',row.agent)
      return {power:op==='wake'?'awake':'asleep'}
    })
  }
  async resolve(id){
    if(!this.find(id))return this.ctx.sessionController.resolveAgent(id)
    return this.locked(id,async()=>{
      const row=this.find(id)
      need(row&&!this.closed&&!archived(this.ctx,row),'成员分支已归档或发生变更')
      const agent=this.ctx.agents.get(id)
      if(agent)return {agent}
      return this.wake(row)
    })
  }
  async wake(row){
    const {ctx,db}=this
    const id=row.session
    need(!ctx.agents.get(id)&&!archived(ctx,row),'会话已激活或归档')
    const observation=await ctx.sessionQuery.observeSession(id)
    let a
    try{
      const h=observation.header
      const expected=observation.projections?.values?.agentPreset??h.agentPreset
      need(h.id===id&&h.origin==='side'&&!h.isSeeded&&h.parentSession===row.parent&&h.agentPreset===row.preset&&expected===row.preset
        &&realpathSync(h.cwd)===realpathSync(row.cwd),'分支来源或模型预设已发生变化')
      const link=access(ctx,db,{id,header:h},{wake:true})
      need(link?.a?.id===row.agent&&link.who?.enabled&&(!link.denied||link.scope==='native-root'),'成员身份已失效，暂不能唤醒')
      a=link.a
    }finally{observation[Symbol.dispose]()}
    need((await ctx.agentPresets.resolve(row.preset))?.id===row.preset&&!this.closed,'成员预设不可用')
    const handle=await ctx.agents.resume({
      resumeSessionId:id,
      agentOptions:{provider:a.provider,model:a.model,...(a.effort?{reasoningEffort:a.effort}:{})},
      setup:async scope=>{await ctx.agentPresets.mount(scope,row.preset)}
    })
    this.register(handle,a)
    return {agent:handle.agent}
  }
}
