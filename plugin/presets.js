import { AGENT_PRESET_PREFIX, TEAM_PRESET_PREFIX } from './state.js'
import { replyGuidance } from './reply-guidance.js'
import { compactionConfig } from './compaction-policy.js'

export function agentPresetId(agentId) { return AGENT_PRESET_PREFIX + agentId }
export function teamPresetId(teamId) { return TEAM_PRESET_PREFIX + teamId }

export function personaPrefix(profile, team) {
  const role = String(profile?.role || '').trim()
  const lines = [`你是「${profile?.name || '智能体'}」，DeepSeek Harness 中的智能体。`]
  if (role) lines.push('', role)
  if (team) lines.push('', `你是固定团队「${team.name}」的负责人，直接与用户对话。插件负责提供能力，负责人负责思考和调度，成员负责执行和反馈。`,
    '固定成员：'+team.roster.map(a=>a.name+(a.id===team.leader?'（负责人）':'')+(a.enabled?'':'（已停用）')).join('、')+'。只以自己的身份回复。不得扮演其他成员。需要协作时按当前会话规则实际委派并核对回执。')
  lines.push('', '请按当前会话规则处理用户的需求，仅在允许时使用工具读写工作区。需要时说明假设与结果。', replyGuidance)
  return lines.join('\n')
}

function basePlugins(profile, team, compact) {
  return [
    { id: 'persona', name: '@deepseek-ai/dsh-persona', config: { prefix: personaPrefix(profile, team) } },
    { id: 'agent-instructions', name: '@deepseek-ai/dsh-agent-instructions', config: { maxBytes: 65536 } },
    { id: 'time-context', name: '@deepseek-ai/dsh-time-context' },
    { id: 'tool-bash', name: '@deepseek-ai/dsh-tool-bash', disabled: process.platform === 'win32' },
    { id: 'tool-pwsh', name: '@deepseek-ai/dsh-tool-pwsh', disabled: process.platform !== 'win32' },
    { id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs' },
    { id: 'tool-fs-search', name: '@deepseek-ai/dsh-tool-fs-search', config: { sampleOverCapGlobResults: false } },
    { id: 'tool-jobs', name: '@deepseek-ai/dsh-tool-jobs' },
    { id: 'skill-filesystem', name: '@deepseek-ai/dsh-skill-filesystem' },
    { id: 'tool-skill', name: '@deepseek-ai/dsh-tool-skill' },
    { id: 'command-goal', name: '@deepseek-ai/dsh-command-goal' },
    { id: 'tool-goal', name: '@deepseek-ai/dsh-tool-goal' },
    {
      id: 'compaction', name: 'cordis:group', group: true,
      isolate: { compaction: true, toolResultPruner: true },
      config: [
        { id: 'compaction-basic', name: '@deepseek-ai/dsh-compaction-basic', config: compact },
        { id: 'command-compact', name: '@deepseek-ai/dsh-command-compact' },
        { id: 'tool-result-pruner', name: '@deepseek-ai/dsh-compaction-tool-result-pruner', config: { thresholdChars: 8192, headChars: 4096, tailChars: 1024 } },
      ],
    },
    {
      id: 'delegation', name: 'cordis:group', group: true, isolate: { workflowEngine: true },
      config: [
        { id: 'tool-subagent-control', name: '@deepseek-ai/dsh-tool-subagent-control', config: { interrupt: false } },
        { id: 'tool-subagent', name: '@deepseek-ai/dsh-tool-subagent', config: { provider: 'spawn', toolName: 'subagent', modelSelection: true, modelDiscovery: true } },
        { id: 'tool-subagent-fork', name: '@deepseek-ai/dsh-tool-subagent', config: { provider: 'fork', toolName: 'subagent_fork' } },
      ],
    },
    { id: 'tool-ask-user', name: '@deepseek-ai/dsh-tool-ask-user' },
    { id: 'tool-todo', name: '@deepseek-ai/dsh-tool-todo', config: { allowParallelInProgress: true } },
    { id: 'tool-web', name: '@deepseek-ai/dsh-tool-web', config: { fetch: true, searchTimeoutMs: 60000 } },
    { id: 'present', name: '@deepseek-ai/dsh-tool-present' },
    { id: 'tool-document', name: '@deepseek-ai/dsh-tool-document' },
  ].filter(plugin => !team || plugin.id !== 'delegation')
}

function agentSignature(profile) {
  return JSON.stringify([profile.id, profile.name, profile.role || '', profile.provider, profile.model, profile.effort || '', profile.channel || 'web'])
}

function teamSignature(team, leader, members) {
  return JSON.stringify([team.id, team.name, team.role || '', team.leader,
    leader && [leader.id, leader.name, leader.role || '', leader.provider, leader.model, leader.effort || '', leader.channel || 'web'],
    members.map(m => [m.id, m.name, m.role || '', m.duty || '', m.provider, m.model, m.enabled])])
}

export class Presets {
  constructor(ctx, db) {
    this.ctx = ctx
    this.db = db
    this.registry = ctx.agentPresets
    this.records = new Map()
    this.chain = Promise.resolve()
    this.ready = Promise.resolve()
    this.disposed = false
    this.budgets = new Map()
    ctx.on?.('llm/adapters-updated',()=>this.budgets.clear())
  }

  // This DSH version has one display list shared by the picker and Settings.
  // Keep definitions resolvable for worker launches, restores and individual chats.
  installRoster() {
    const registry = this.registry
    if (this.restoreRoster || !registry?.list) return
    const descriptor = Object.getOwnPropertyDescriptor(registry, 'list')
    const list = registry.list
    let active = true
    const visible = async function (...args) {
      const rows = await list.apply(this, args)
      return active ? rows.filter(row => !row.id?.startsWith(AGENT_PRESET_PREFIX)) : rows
    }
    Object.defineProperty(registry, 'list', { configurable: true, writable: true, value: visible })
    this.allPresets = () => list.call(registry)
    this.restoreRoster = () => {
      active = false
      if (registry.list !== visible) return
      if (descriptor) Object.defineProperty(registry, 'list', descriptor)
      else delete registry.list
    }
  }

  start() {
    try { this.installRoster() }
    catch (e) { this.ctx.logger?.warn?.('无法隐藏内部成员预设：' + e.message) }
    this.ready = this.serialize(() => this.syncAll()).catch(error => {
      this.ctx.logger?.warn?.('智能体与团队：注册预设失败：' + (error?.message || error))
    })
    return this.ready
  }

  serialize(fn) {
    const run = this.chain.then(() => { if (this.disposed) return undefined; return fn() })
    this.chain = run.catch(() => {})
    return run
  }

  async syncAll() {
    const profiles = this.db.profiles()
    this.compact = await compactionConfig(this.ctx,this.db,profiles,this.budgets)
    const keep = new Set()
    for (const profile of profiles) {
      if (profile.kind === 'agent') {
        keep.add(agentPresetId(profile.id))
        await this.syncAgent(profile)
      } else if (profile.kind === 'team') {
        keep.add(teamPresetId(profile.id))
        await this.syncTeam(profile, profiles)
      }
    }
    for (const id of [...this.records.keys()]) {
      if (!keep.has(id)) await this.removeRecord(id)
    }
  }

  async syncAgent(profile) {
    const id = agentPresetId(profile.id)
    if (profile.enabled === false) return this.removeRecord(id)
    const compact=this.compact??await compactionConfig(this.ctx,this.db,[profile],this.budgets)
    return this.register(id, agentSignature(profile)+JSON.stringify(compact), {
      id,
      name: profile.name,
      description: `${profile.role ? String(profile.role).slice(0, 80) + ' · ' : ''}智能体与团队 · ${profile.provider} / ${profile.model}`,
      order: 100,
      plugins: basePlugins(profile, null, compact),
    })
  }

  async syncTeam(team, profiles = this.db.profiles()) {
    const id = teamPresetId(team.id)
    const leader = profiles.find(p => p.id === team.leader)
    const members = (team.members || []).map(m => profiles.find(p => p.id === m.id)).filter(Boolean)
    if (!leader || leader.enabled === false) return this.removeRecord(id)
    const roster = members.map(m => ({
      ...m,
      duty: team.members.find(x => x.id === m.id)?.duty || '',
    }))
    const compact=this.compact??await compactionConfig(this.ctx,this.db,profiles,this.budgets)
    return this.register(id, teamSignature(team, leader, roster)+JSON.stringify(compact), {
      id,
      name: `团队 · ${team.name}`,
      description: `${team.role ? String(team.role).slice(0, 80) + ' · ' : ''}AgentTeams · 负责人 ${leader.name} · ${roster.length} 位成员`,
      order: 100,
      plugins: basePlugins(leader, {...team,roster}, compact),
    })
  }

  async register(id, signature, definition) {
    const current = this.records.get(id)
    if (current?.signature === signature) return id
    await this.removeRecord(id)
    if (this.disposed) return undefined
    try {
      const dispose = await this.registry.register(definition)
      let broken
      try {
        const rows = await (this.allPresets?.() ?? this.registry.list())
        broken = rows.find(row => row.id === id)?.broken
      } catch {}
      if (broken) {
        try { await dispose() } catch {}
        this.ctx.logger?.warn?.(`智能体与团队：预设 ${id} 未激活：${broken}`)
        return undefined
      }
      this.records.set(id, { signature, dispose })
      return id
    } catch (error) {
      this.ctx.logger?.warn?.(`智能体与团队：注册预设 ${id} 失败：${error?.message || error}`)
      return undefined
    }
  }

  async removeRecord(id) {
    const record = this.records.get(id)
    if (!record) return
    this.records.delete(id)
    try { await record.dispose?.() } catch {}
  }

  async ensureAgentById(agentId) {
    await this.ready
    return this.serialize(async () => {
      const profile = this.db.profiles().find(p => p.id === agentId)
      if (!profile || profile.kind !== 'agent' || profile.enabled === false) {
        await this.removeRecord(agentPresetId(agentId))
        return undefined
      }
      return this.syncAgent(profile)
    })
  }

  async ensureTeamById(teamId) {
    await this.ready
    return this.serialize(async () => {
      const profiles = this.db.profiles()
      const team = profiles.find(p => p.id === teamId && p.kind === 'team')
      if (!team) {
        await this.removeRecord(teamPresetId(teamId))
        return undefined
      }
      return this.syncTeam(team, profiles)
    })
  }

  async syncById(id) {
    await this.ready
    return this.serialize(async () => {
      const profile = this.db.profiles().find(p => p.id === id)
      if (!profile) {
        await this.removeRecord(agentPresetId(id))
        await this.removeRecord(teamPresetId(id))
        return undefined
      }
      return profile.kind === 'team' ? this.syncTeam(profile, this.db.profiles()) : this.syncAgent(profile)
    })
  }

  async dispose() {
    this.disposed = true
    this.restoreRoster?.()
    await this.chain.catch(() => {})
    for (const id of [...this.records.keys()]) await this.removeRecord(id)
  }
}
