import {Branches} from './branches.js'
import {projectTools} from './collab.js'
import { prepare,prepareOutput } from './files.js'
import { charge, gate } from './policy.js'
import { randomUUID } from 'node:crypto'
import {realpathSync} from 'node:fs'
import { need, Notice, routeKey } from './store.js'

export class DshRuntime {
  constructor(ctx, db, presets = null) { this.ctx = ctx; this.db = db; this.presets = presets; this.branches=new Branches(ctx,db) }
  async catalog() {
    const { llm } = this.ctx
    const groups = await Promise.all(llm.listProviders().map(async p => {
      try {
        const entries = await llm.listModels(p.id)
        return await Promise.all(entries.map(async m => {
          try {
            const info = await llm.resolveModelInfo(p.id, m.id)
            return {provider:p.id, providerName:p.name || p.id, model:m.id, name:m.name || m.id,
              image:!!info.inputModalities?.includes('image'),
              efforts:(info.reasoning?.efforts ?? []).map(x => ({id:x.id,name:x.name || x.id}))}
          } catch { return null }
        }))
      } catch { return [] }
    }))
    return groups.flat().filter(Boolean)
  }
  async capabilities() {
    let skills=[], tools=[]
    try {skills=(await this.ctx.skills.list({cwd:process.cwd()})).filter(s=>s.invocation?.modelInvocable!==false).map(s=>s.name)}catch{}
    try {tools=this.ctx.tools.getAll().map(t=>t.name).sort()}catch{}
    return {skills,tools,bridge:!!this.ctx.bail(this.ctx,'agent-teams/qq-ready')}
  }
  // DSH's workspace tree excludes side conversations. Create a fresh, unseeded
  // branch so a worker never inherits the leader's messages, model or tools.
  // The native subagent origin would require the separate subagent delivery API.
  async createBranch(parentSession,cwd,preset,a){
    const {agents,agentPresets}=this.ctx
    need(parentSession&&preset&&agents?.create&&agentPresets?.mount,'DSH 暂不支持创建独立的团队分支')
    const resolved=await agentPresets.resolve(preset)
    need(resolved?.id===preset,'智能体预设不可用，未创建普通会话')
    const sessionId='session-'+randomUUID()
    const handle=await agents.create({
      sessionId,
      agentOptions:{provider:a.provider,model:a.model,...(a.effort?{reasoningEffort:a.effort}:{})},
      meta:{cwd:realpathSync(cwd),agentPreset:preset,parentSession,origin:'side'},
      setup:async scope=>{await agentPresets.mount(scope,preset)}
    })
    const h=handle.agent?.session?.header
    need(h?.id===sessionId&&h.origin==='side'&&h.parentSession===parentSession&&!h.isSeeded&&h.agentPreset===preset,'无法确认成员分支身份，未发送任务')
    this.branches.register(handle,a)
    return {sessionId}
  }
  async request(task, a, text, image, signal, requestId=randomUUID(),meta) {
    const {sessionController: api, llm, sessions} = this.ctx
    const cfg = {provider:a.provider, model:a.model, ...(a.effort ? {reasoningEffort:a.effort} : {})}
    await llm.resolveCallConfig(cfg)
    signal.throwIfAborted()
    let link = task.lobby?{session:await this.team.ensureSession(task.snap.id,a)}:this.db.get('SELECT session FROM links WHERE thread=? AND agent=?', task.id, a.id)
    if (!link) {
      const cwd = prepare(this.db,task)
      const preset = await this.presets?.ensureAgentById?.(a.id)
      need(!this.presets||preset,'智能体预设不可用，请检查 DSH 预设状态')
      const webTeam=task.snap.kind==='team'&&!this.db.get('SELECT origin FROM jobs WHERE run=?',task.run)?.origin
      const {sessionId}=webTeam?
        await this.createBranch(task.parentSession||await this.team.leaderSession(task.snap.id),cwd,preset,a):
        await api.create({cwd,...(preset?{agentPreset:preset}:{})})
      link = {session:sessionId}
      this.db.sql('INSERT INTO links VALUES(?,?,?)', task.id,a.id,sessionId)
      await api.rename({sessionId,title: (a.name + ' · ' + task.title.replace(/\s+/g,' ')).slice(0,60)})
    }
    const sessionId = link.session
    if(task.lobby)this.team.setMember(task.snap.id,a.id,sessionId,'running',task.title.slice(0,240))
    const {agent} = await this.branches.resolve(sessionId)
    need(agent, '无法恢复 DSH 会话，请检查原会话是否被归档或删除')
    const earlier=agent.session.snapshotEvents().some(e=>e.type==='user/message'&&e.data.source?.rpcId===requestId||e.type==='agent/inbox/spliced'&&e.data.inserted.some(m=>m.source?.rpcId===requestId))
    if(!earlier)need(agent.status === 'idle' && !agent.inbox.nextTurn.length && !agent.inbox.nextStep.length, a.name + ' 的原会话正忙，请稍后再试')
    // The public session.selectModel also persists the global default. Keep selection local.
    if(!earlier)agent.model.select(cfg)
    need(routeKey(agent.model.current()) === routeKey(a), 'DSH 会话模型与绑定模型不一致')
    const start = earlier?0:agent.session.seq
    const content = [{type:'text', text}, ...(image ? [image] : [])]
    signal.throwIfAborted()
    if(meta?.output)prepareOutput(this.db,task,meta.output)
    const dispose=projectTools(this.db,agent,task,a,requestId,meta,signal)
    let unwatch
    const stop = () => agent.cancel({kind:'user'})
    try {
      if(!earlier)await api.prompt({sessionId,requestId,content,mode:'queue'}, signal)
      if (signal.aborted) stop()
      signal.addEventListener('abort',stop,{once:true})
      unwatch=this.live?.watch(agent,task,a,meta?.slot,requestId,signal)
      await agent.whenIdle()
      unwatch?.()
      await sessions.flush(agent.session)
      signal.throwIfAborted()
      const events = agent.session.snapshotEvents(start)
      const input = events.find(e => e.type === 'user/message' && e.data.source?.rpcId === requestId)
      need(input, 'DSH 未确认这条消息，请在原会话中检查')
      const turn = events.find(e => e.type === 'turn/end' && e.seq > input.seq)
      const reason = turn?.data.reason
      const accounted = events.filter(e=>e.seq>input.seq&&(!turn||e.seq<turn.seq))
      for(const ev of accounted)if(ev.type==='assistant/message')charge(this.db,sessionId,ev,{thread:task.id,owner:task.snap.id,agent:a.id})
      if (reason?.kind !== 'completed') {
        const code = reason?.error?.code || reason?.kind || 'NO_TURN'
        const reasonText=gate(this.db,task.snap,a)
        const err=new Notice(reasonText||a.name + ' 未完成回复（' + code + '）。请检查 DSH 原会话、模型授权和连接。')
        // DSH closes an unfinished turn as "interrupted" when reopening its event log.
        const replayable=earlier&&code==='interrupted'
        const temporary=/^(TIMEOUT|RATE_LIMIT|NETWORK|UNAVAILABLE|TRANSPORT|STREAM_CLOSED|SERVER|SERVER_ERROR|HTTP_5\d\d)$/.test(code)
        err.transient=!reasonText&&(replayable||temporary)&&!accounted.some(e=>e.type.startsWith('tool/')||e.type==='assistant/message'||e.type==='user/message'&&e.data.source?.kind==='user')
        throw err
      }
      const relevant = events.filter(e => e.seq > input.seq && e.seq < turn.seq)
      const applied=this.live?.verify(task.run,requestId,sessionId,relevant)
      if(!this.live)need(!relevant.some(e=>e.type==='user/message'&&e.data.source?.kind==='user'),'会话已收到外部消息，请检查原会话')
      const messages = relevant.filter(e => e.type === 'assistant/message').map(e => e.data.message)
      const last = messages.at(-1)
      need(last && routeKey(last.source) === routeKey(a), '模型回复来源与成员配置不符，已暂停交接')
      const result = last.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim()
      need(result, a.name + ' 未返回可用的文字结果，请检查 DSH 会话')
      const tokens = relevant.filter(e => e.type === 'assistant/message').map(e => e.data.usage).filter(Boolean)
      return {text:result,provider:last.source.provider,model:last.source.model,sessionId,applied,
        tokens:tokens.reduce((n,u) => n + (u.totalTokens ?? (u.inputTokens + u.outputTokens + (u.cacheReadTokens || 0) + (u.cacheWriteTokens || 0))),0)}
    } finally { signal.removeEventListener('abort',stop);unwatch?.();dispose() }
  }
}
