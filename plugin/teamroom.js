import { files } from './files.js'
import { address, plan } from './flow.js'
import { randomUUID } from 'node:crypto'
import { mkdirSync,lstatSync } from 'node:fs'
import { join } from 'node:path'
import { need, field, Notice } from './store.js'
import { access, audit, bindSession, canDelegate, gate, signature } from './policy.js'

export class TeamRoom {
  constructor(db, runtime, presets, ctx, workspaceRegistry) {
    this.db = db
    this.runtime = runtime
    this.presets = presets
    this.ctx = ctx
    this.workspaces = workspaceRegistry
    this.opening = new Map()
    this.closing = false
  }

  // Never infer a speaker from prose, a workspace path or a session title.
  identity(session) {
    const task=this.db.get('SELECT l.agent,t.snapshot FROM links l JOIN threads t ON t.id=l.thread WHERE l.session=?',session)
    const binding=task||this.db.get('SELECT * FROM bindings WHERE session=?',session)
    if(!binding)return {}
    const snap=task?JSON.parse(task.snapshot):null
    const historical=snap?.agents.find(a=>a.id===binding.agent)
    const signature=binding.signature?JSON.parse(binding.signature):[]
    const profiles=this.db.profiles()
    const live=profiles.find(a=>a.id===binding.agent)
    const name=historical?.name||signature[2]||live?.name
    if(!name)return {}
    const group=task?snap.kind==='team':['native-team','room','legacy'].includes(binding.scope)
    const speaker={id:binding.agent,name,avatar:this.db.portrait(binding.agent),
      isLeader:group&&(task?snap.leader===binding.agent:!!signature[0])}
    // Project sessions must not accidentally route project material into the shared room.
    const team=!task&&group&&profiles.find(a=>a.id===binding.owner&&a.kind==='team')
    if(!team)return {speaker}
    const members=this.db.snapshot(team.id).agents.map(a=>({
      id:a.id,name:a.name,enabled:a.enabled,model:a.model,isLeader:a.id===team.leader,avatar:this.db.portrait(a.id)
    }))
    return {speaker,team:team.id,name:team.name,members}
  }

  team(teamId) {
    return this.db.profiles().find(p => p.id === teamId && p.kind === 'team')
  }

  room(teamId) {
    return this.db.get('SELECT * FROM team_rooms WHERE team=?', teamId)
  }

  workspacePath(teamId) {
    return join(this.db.base, 'workspaces', 'rooms', teamId)
  }

  async ensureRoom(teamId, knownTeam) {
    const team = knownTeam || this.team(teamId)
    need(team, '团队不存在或已删除')
    const workspace = this.workspacePath(teamId)
    mkdirSync(join(workspace, 'shared'), { recursive: true })
    mkdirSync(join(workspace, 'deliverables'), { recursive: true })
    let row = this.room(teamId)
    if (!row) {
      const thread = randomUUID()
      const snap = this.db.snapshot(teamId)
      this.db.sql('INSERT INTO threads VALUES(?,?,?,?,?,?,?,?)',
        thread, teamId, team.name, Date.now(), JSON.stringify(snap), 'done', '', null)
      this.db.sql('INSERT INTO team_rooms(team,thread,workspace,workspaceId,created,updated) VALUES(?,?,?,?,?,?)',
        teamId, thread, workspace, null, Date.now(), Date.now())
      row = this.room(teamId)
    }
    need(!lstatSync(workspace).isSymbolicLink(),'工作区禁止使用链接')
    if(row.workspace!==workspace){
      this.db.sql('UPDATE team_rooms SET workspace=?, workspaceId=NULL WHERE team=?',workspace,teamId)
      row=this.room(teamId)
    }
    let workspaceId = row.workspaceId
    if (this.workspaces && (!workspaceId || !this.workspaces.get?.(workspaceId))) {
      try {
        const project = await this.workspaces.create(workspace, team.name)
        workspaceId = project?.id || null
        if (workspaceId) this.db.sql('UPDATE team_rooms SET workspaceId=?,updated=? WHERE team=?', workspaceId, Date.now(), teamId)
      } catch (error) {
        this.ctx.logger?.warn?.('智能体与团队：注册团队工作区失败：' + (error?.message || error))
      }
    }
    return { ...row, workspace, workspaceId, thread: row.thread }
  }

  async start() {
    for (const team of this.db.profiles().filter(p => p.kind === 'team')) {
      try { await this.ensureRoom(team.id, team) } catch (error) {
        this.ctx.logger?.warn?.('智能体与团队：准备团队工作区失败：' + (error?.message || error))
      }
    }
    this.recover()
  }

  recover() {
    const rows=this.db.all(`SELECT t.id FROM threads t JOIN team_rooms r ON r.thread=t.id
      LEFT JOIN jobs j ON j.run=t.run WHERE t.status='recovering' AND coalesce(json_extract(j.payload,'$.mode'),'')<>'lobby'`)
    for(const row of rows){
      this.db.sql("UPDATE threads SET status='blocked',pid=NULL WHERE id=?",row.id)
      this.db.log(row.id,{kind:'notice',text:'旧版会话已中断，请核对原会话。'})
    }
  }

  teamPrompt(teamId) {
    const team = this.team(teamId)
    if (!team) return ''
    const profiles = this.db.profiles()
    const leader = profiles.find(p => p.id === team.leader)
    const members = (team.members || []).map(m => {
      const profile = profiles.find(p => p.id === m.id)
      return profile ? { ...profile, duty: m.duty || '' } : null
    }).filter(Boolean)
    const lines = [
      `你是固定团队「${team.name}」的负责人${leader ? '「' + leader.name + '」' : ''}。`,
      ...(team.role ? ['团队职责：' + team.role] : []),
      '',
      '固定成员：',
      ...members.map(m => `- ${m.name}${m.id === team.leader ? '（负责人）' : ''}：${m.duty || m.role || '未填写分工'}（模型 ${m.provider}/${m.model}）`),
      '',
      '用户会直接与你对话。需要成员做事时调用 team_dispatch 工具：member 使用上面的成员名称，task 写清具体工作与交付要求。工具会等待并返回该成员的最终文字结果；多人协作请用 team_dispatch_batch 一次提交分工和依赖关系。只以本人身份发言。需要其他成员回复时实际派发，禁止代扮成员或编造其回复。若工具不可用，请引导用户在群聊里 @ 成员。',
      '团队对话共用房间目录。委派会新建独立项目，请写全资料，不能假定成员能读取房间文件。用户在任务记录里审批。',
      '用户消息以 @成员名 开头时，系统会直接发给该成员，不经过你。',
      '',
      '团队工作区：' + this.workspacePath(teamId),
    ]
    return lines.join('\n')
  }

  setMember(team, agent, session, state, activity) {
    this.db.sql(`INSERT INTO team_members(team,agent,session,state,activity,updated) VALUES(?,?,?,?,?,?)
      ON CONFLICT(team,agent) DO UPDATE SET session=COALESCE(excluded.session,session),state=excluded.state,activity=excluded.activity,updated=excluded.updated`,
      team, agent, session || null, state || 'idle', String(activity || '').slice(0, 500), Date.now())
  }

  members(teamId, team) {
    const snap = this.db.snapshot(teamId)
    const rows = this.db.all('SELECT * FROM team_members WHERE team=?', teamId)
    const byAgent = new Map(rows.map(row => [row.agent, row]))
    return snap.agents.map(a => {
      const row = byAgent.get(a.id)
      if(row?.session&&!this.valid(row.session,snap,a))row.session=null
      const live = row?.session ? this.ctx.agents?.get?.(row.session) : undefined
      const running = live?.status === 'running'
      const state = running ? 'running' : (row?.state === 'blocked' ? 'blocked' : (live?.status === 'idle' ? 'idle' : (row?.state || 'idle')))
      return {
        id: a.id, name: a.name, role: a.role || '', duty: a.duty || '',
        provider: a.provider, model: a.model, enabled: a.enabled !== false,
        channel: a.channel || 'web', vision: a.vision === true,
        isLeader: a.id === snap.leader,
        session: row?.session || null,
        state,
        activity: running ? (row?.activity || '执行中') : (row?.activity || ''),
        updated: row?.updated || null,
      }
    })
  }

  async info(teamId) {
    const team = this.team(teamId)
    need(team, '团队不存在或已删除')
    const room = await this.ensureRoom(teamId, team)
    const row = this.db.get('SELECT id,status,run,updated FROM threads WHERE id=?', room.thread)
    const detail = this.db.detail(room.thread)
    const members = this.members(teamId, team)
    const pending=this.db.all("SELECT d.thread,d.member,t.title FROM delegated d JOIN threads t ON d.thread=t.id WHERE d.room=? AND t.status IN ('approval','running','recovering')",room.thread)
    for(const m of members){
      const work=pending.find(x=>x.member===m.id)
      if(work){m.activity=work.title;m.state=this.db.get('SELECT status FROM threads WHERE id=?',work.thread).status}
    }
    return {
      id: team.id, name: team.name, role: team.role || '', leader: team.leader,
      workspace: room.workspace, workspaceId: room.workspaceId, thread: room.thread,
      status: row?.status || 'done', run: row?.run || '',
      waiting:detail.waiting,resumable:detail.resumable,files:files(this.db,detail),members,
      messages:detail.messages.map(m=>m.child?{...m,status:this.db.get('SELECT status FROM threads WHERE id=?',m.child)?.status}:m),
      leaderSession: members.find(m => m.isLeader)?.session || null,
    }
  }

  valid(id,snap,a){
    const b=this.db.get('SELECT * FROM bindings WHERE session=?',id)
    return b?.scope==='room'&&b.owner===snap.id&&b.signature===signature(snap,a)&&b.root===this.workspacePath(snap.id)
  }

  async leaderSession(teamId) {
    const snap=this.db.snapshot(teamId)
    const lead=snap.agents.find(a=>a.id===snap.leader)
    need(lead?.enabled,'当前团队负责人不可用，请先调整团队配置')
    return this.ensureSession(teamId,lead)
  }

  async ensureSession(teamId, profile) {
    const key=teamId+'/'+profile.id
    if(this.opening.has(key))return this.opening.get(key)
    const job=this.openSession(teamId,profile)
    this.opening.set(key,job)
    try{return await job}finally{this.opening.delete(key)}
  }

  async openSession(teamId,profile){
    const snap=this.db.snapshot(teamId)
    const a=snap.agents.find(m=>m.id===profile.id)
    need(a?.enabled&&a.model===profile.model&&a.provider===profile.provider,'成员或模型已变更，请重新打开团队')
    const existing=this.db.get('SELECT session FROM team_members WHERE team=? AND agent=?',teamId,a.id)
    const api=this.runtime.ctx.sessionController
    if(existing?.session&&this.valid(existing.session,snap,a)){
      const {agent}=await (this.runtime.branches?.resolve(existing.session)??api.resolveAgent(existing.session))
      need(agent,'原会话不可用，请先检查归档状态')
      return existing.session
    }
    const room=await this.ensureRoom(teamId)
    const preset=snap.leader===a.id?await this.presets.ensureTeamById(teamId):await this.presets.ensureAgentById(a.id)
    need(preset,'预设不可用，未创建默认会话')
    const {sessionId}=snap.leader===a.id?
      await api.create({cwd:room.workspace,agentPreset:preset}):
      await this.runtime.createBranch(await this.leaderSession(teamId),room.workspace,preset,a)
    this.db.tx(()=>{
      bindSession(this.db,sessionId,'room',snap,a,room.thread,room.workspace)
      this.setMember(teamId,a.id,sessionId,'idle','')
    })
    await api.rename({sessionId,title:(a.name+' · '+snap.name).slice(0,60)})
    return sessionId
  }

  async ensureMemberSession(teamId, agentId) {
    const team = this.team(teamId)
    need(team, '团队不存在或已删除')
    const snap = this.db.snapshot(teamId)
    need(snap.agents.some(a => a.id === agentId), '成员不在团队名单中')
    const profile = this.db.profiles().find(p => p.id === agentId && p.kind === 'agent')
    need(profile, '智能体不存在或已删除')
    need(profile.enabled !== false, profile.name + ' 已停用')
    const sessionId = await this.ensureSession(teamId, profile)
    return { sessionId }
  }

  async delegate(teamId,args,signal,session,callId,batch=false){
    need(!this.closing,'正在重载')
    const text=field(args?.task,16000)
    const name=batch?null:field(args?.member,80)
    const room=await this.ensureRoom(teamId)
    const models=await this.runtime.catalog()
    signal?.throwIfAborted()
    const link=access(this.ctx,this.db,session)
    need(canDelegate(link,teamId),'只有获得委派授权的当前负责人可以提交')
    const why=gate(this.db,link.snap,link.a)
    need(!why,why)
    const member=batch?link.a:link.snap.agents.find(a=>a.id!==link.agent&&a.name===name)
    const batchPlan=batch?plan(JSON.stringify({tasks:args?.tasks}),link.snap.agents.filter(a=>a.id!==link.agent))
      .map(s=>({member:s.agent.name,task:s.todo,after:s.after,writeScopes:s.writeScopes})):null
    if(batchPlan)need(batchPlan.length>=2,'多人协作至少需要两位执行成员')
    need(member,'成员不在团队名单中')
    const source=this.db.get('SELECT run,status FROM threads WHERE id=?',room.thread)
    const parentRun=link.scope==='room'&&source.status==='running'?source.run:'native-'+randomUUID()
    const turn=session.snapshotEvents().findLast(e=>e.type==='turn/start')?.seq
    const request=JSON.stringify([session.id,turn,callId||randomUUID()])
    const previous=this.db.get('SELECT thread FROM delegated WHERE request=?',request)
    if(!previous&&link.scope==='room'&&source.status==='running'){
      const duplicate=this.db.get("SELECT d.thread FROM delegated d JOIN threads t ON t.id=d.thread WHERE d.parentRun=? AND d.member=? AND t.status IN ('running','approval','recovering')",parentRun,member.id)
      if(duplicate)return '该成员已有待办，请查看任务 '+duplicate.thread
    }
    const id=previous?.thread||this.flow.start({owner:teamId,text,target:batch?undefined:member.id},models,null,
      {batchPlan,delegate:{room:room.thread,parentRun,request,parentSession:session.header?.origin==='side'?undefined:session.id}})
    const job=this.flow.active.get(id)
    const stop=()=>job?.controller.abort()
    signal?.addEventListener('abort',stop,{once:true})
    try{await job?.job}finally{signal?.removeEventListener('abort',stop)}
    const d=this.db.detail(id)
    if(d.status==='approval')return '任务已提交，等待用户审批。请勿重复派发。编号 '+id
    need(d.status==='done','任务未完成，请查看任务记录 '+id)
    return d.messages.filter(m=>m.run===d.run&&m.kind==='reply').at(-1)?.text||'已完成'
  }

  settle(id,run){
    const room=this.db.get('SELECT team FROM team_rooms WHERE thread=?',id)
    const child=this.db.get('SELECT * FROM delegated WHERE thread=?',id)
    if(!room&&!child)return
    const d=this.db.detail(id)
    const reply=d.messages.filter(m=>m.run===run&&m.kind==='reply').at(-1)
    if(room){
      this.db.sql("UPDATE team_members SET state=?,activity=?,updated=? WHERE team=? AND state='running'",
        d.status==='blocked'?'blocked':'idle',String(reply?.text||d.messages.at(-1)?.text||'').slice(0,240),Date.now(),room.team)
    }
    if(child&&d.status!=='approval'&&audit(this.db,child.room,'调度器','委派结果',d.status,run+'-'+d.status)){
      this.db.log(child.room,{kind:d.status==='done'?'reply':'notice',run:child.parentRun,child:id,
        agentId:child.member,isLeader:d.snapshot.leader===child.member,name:d.snapshot.agents.find(a=>a.id===child.member)?.name,phase:'执行任务',
        text:d.status==='done'?reply?.text:'委派未交付，请查看任务记录'})
    }
  }

  async post(teamId,p) {
    need(!this.closing,'正在重载')
    const room=await this.ensureRoom(teamId)
    const models=await this.runtime.catalog()
    const snap=this.db.snapshot(teamId)
    const {text,member,addressed}=address(snap,p)
    const target=member?.id||snap.leader
    const id=this.flow.start({owner:teamId,thread:room.thread,target,text,image:p.image,file:p.file},models,null,{lobby:true,addressed})
    return {thread:id,run:this.db.detail(id).run,target:snap.agents.find(a=>a.id===target).name}
  }

  async close(){
    this.closing=true
    await Promise.allSettled([...this.opening.values()])
  }
}
