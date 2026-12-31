import {randomUUID} from 'node:crypto'
import {relative} from 'node:path'
import {audit,bindSession} from './policy.js'
import {restoreModel} from './group-model.js'
import {field,need,Notice} from './store.js'
import {teamPresetId} from './presets.js'
import {refreshTeamRoots,teamFork,workspaceRoot,workspaceRoute} from './workspace-access.js'
import {initLocations} from './browser-locations.js'

const stale='工作区绑定已变更，请刷新后再操作'
const missing='原工作区目录不可用，请先在 DSH 恢复该目录'
const changed='原会话身份无法核实，已保留历史，请检查 DSH 会话和工作区'
const key=value=>typeof value==='string'?value:value?.id

// DSH may reuse a persisted, never-started composer. Only its live turn
// projection and setup-only events can stand in for a creation event.
const setupEvents=new Set(['permission/preset','sandbox/mode','approval/policy','team/mode',
  'model/selection','agent-preset/selected'])
function unusedComposer(ctx,session,w,team){
  try{
    if(session.header.isSeeded!==false||session.inheritedEventCount||!w?.sessionIds?.includes(session.id)||
      ctx.workspaceRegistry.archivedSessionIds?.includes(session.id)||
      ctx.agentPresets?.presetForSession(session)!==teamPresetId(team))return false
    const boundary=ctx.agents?.turnBoundaryOf?.(session)
    if(boundary?.lastTurn!==0||boundary.openTurnStartSeq!==null)return false
    const events=session.snapshotEvents(0,513)
    return events.length<=512&&events.every((e,i)=>e.seq===i&&setupEvents.has(e.type))
  }catch{return false}
}

// The registry owns paths and DSH owns ordinary sessions. Persist a reservation
// before calling DSH so retries can reconcile the exact same session identity.
export class TeamWorkspaces {
  constructor(room){
    this.room=room
    this.db=room.db
    this.ctx=room.ctx
    this.opening=new Map()
    this.switching=new WeakSet()
    initLocations(this.db)
    this.db.db.exec(
      'CREATE TABLE IF NOT EXISTS workspace_bindings('+
      'id TEXT PRIMARY KEY,workspaceId TEXT NOT NULL,team TEXT NOT NULL,root TEXT NOT NULL,'+
      'revision INTEGER NOT NULL,active INTEGER NOT NULL,created INTEGER NOT NULL,UNIQUE(workspaceId,revision));'+
      'CREATE UNIQUE INDEX IF NOT EXISTS current_workspace_team ON workspace_bindings(workspaceId) WHERE active=1;'+
      'CREATE TABLE IF NOT EXISTS conversation_routes('+
      'session TEXT PRIMARY KEY,binding TEXT NOT NULL REFERENCES workspace_bindings(id),'+
      'kind TEXT NOT NULL,leader TEXT NOT NULL,thread TEXT REFERENCES threads(id),source TEXT,title TEXT NOT NULL,'+
      'generation INTEGER NOT NULL,current INTEGER NOT NULL,state TEXT NOT NULL,created INTEGER NOT NULL);'+
      'CREATE TABLE IF NOT EXISTS team_session_progress('+
      'session TEXT NOT NULL REFERENCES conversation_routes(session) ON DELETE CASCADE,'+
      'binding TEXT NOT NULL REFERENCES workspace_bindings(id) ON DELETE CASCADE,'+
      'team TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,'+
      "progress TEXT NOT NULL CHECK(progress IN ('ongoing','paused','done')),PRIMARY KEY(session,binding,team));"+
      "CREATE UNIQUE INDEX IF NOT EXISTS current_team_entry ON conversation_routes(binding,kind) WHERE current=1 AND kind<>'task';"+
      "CREATE UNIQUE INDEX IF NOT EXISTS task_window ON conversation_routes(thread) WHERE kind='task';")
    // A detached blank has no active route. Keep just the origin of its
    // choice so a new binding cannot import a different workspace's grant.
    this.db.db.exec('CREATE TABLE IF NOT EXISTS group_blank_grants('+
      'session TEXT PRIMARY KEY,binding TEXT NOT NULL,workspaceId TEXT NOT NULL,root TEXT NOT NULL)')
    this.db.tx(()=>refreshTeamRoots(this.db))
    this.db.onLeaderChange=sessions=>{
      for(const sid of sessions){
        const agent=this.ctx.agents?.get?.(sid)
        if(agent)this.syncLeader(agent)
        this.room.group?.dispatch?.wake(sid)
      }
    }
  }
  syncLeader(agent){
    // A turn started under the previous identity must not acquire the
    // replacement's tools. DSH selects the next model only on this session.
    if(agent.status==='running')this.switching.add(agent)
    else this.switching.delete(agent)
    try{
      const sid=agent.session.id,b=this.room.sessions.binding(sid)
      if(!['ws-team','native-team'].includes(b?.scope)||!this.room.sessions.current(b,agent.session))return
      const leader=this.db.snapshot(b.owner).agents.find(a=>a.id===b.agent)
      restoreModel(this.db,agent,leader)
    }catch(e){this.ctx.logger?.warn?.('智能体与团队：同步负责人模型失败：'+e.message)}
  }

  get(binding){
    const row=this.db.get('SELECT * FROM workspace_bindings WHERE id=?',key(binding))
    if(!row)return
    const main=this.db.get("SELECT session FROM conversation_routes WHERE binding=? AND current=1 AND kind='team'",row.id)
    return {...row,bindingId:row.id,active:!!row.active,workspace:row.root,session:main?.session||null}
  }
  route(session){
    return workspaceRoute(this.ctx,this.db,session)
  }
  verify(binding,session){
    const route=this.route(session)
    need(route&&route.bindingId===key(binding),stale)
    need(!route.denied,route.denied)
    need(!route.pending,'会话仍在恢复，请稍后刷新')
    return route
  }
  // For a user request from a cold tab, verify the host's current preset
  // projection as well. This is deliberately a read, never a model wake-up.
  // TaskWindows separately checks whether an archived task can be restored.
  async checkSource(sessionId){
    const id=field(sessionId,128)
    const route=this.route(id)
    need(route&&!route.denied&&!route.pending,route?.denied||changed)
    const source=await this.room.sessions.inspect(id).catch(()=>null)
    need(source?.id===id&&source.header,changed)
    return this.verify(route.bindingId,source)
  }
  info(p={}){
    const id=p.workspaceId&&field(p.workspaceId,128)
    const workspaces=(this.ctx.workspaceRegistry?.list?.()||[]).filter(w=>!id||w.id===id)
      .map(w=>({id:w.id,name:w.title,path:w.path}))
    const names=new Map(this.db.all("SELECT id,name FROM profiles WHERE kind='team'").map(row=>[row.id,row.name]))
    const bindings=this.db.all('SELECT id,workspaceId FROM workspace_bindings WHERE active=1 ORDER BY created DESC')
      .filter(b=>!id||b.workspaceId===id)
      .map(b=>this.get(b.id)).map(b=>({...b,name:names.get(b.team)||'历史团队',teamMissing:!names.has(b.team)}))
    return {workspaces,bindings}
  }
  // Explicit defaults outrank the team's automatically created room. A retired
  // default must not reappear via that room. Never promote per-chat routes.
  pairs(){
    const result=[],seen=new Set()
    const add=({workspaceId,team,root})=>{
      if(!workspaceId||seen.has(workspaceId))return
      seen.add(workspaceId)
      const w=this.ctx.workspaceRegistry?.get(workspaceId)
      const actual=workspaceRoot(w)
      if(!actual||!root||relative(actual,root)!=='')return
      try{this.roster(team)}catch{return}
      result.push({workspaceId,preset:teamPresetId(team)})
    }
    for(const row of this.db.all('SELECT * FROM workspace_bindings WHERE active=1 ORDER BY created DESC,rowid DESC'))add(row)
    for(const row of this.db.all('SELECT workspaceId FROM workspace_bindings WHERE active=0 AND revision>0'))seen.add(row.workspaceId)
    for(const row of this.db.all('SELECT workspaceId,team,workspace AS root FROM team_rooms'))add(row)
    return result
  }
  entry(workspaceId){
    const w=this.ctx.workspaceRegistry?.get?.(workspaceId)
    need(w?.id===workspaceId,'请先在 DSH 中选择已登记的工作区')
    const root=workspaceRoot(w)
    need(root,missing)
    return {w,root}
  }
  roster(team){
    const snap=this.db.snapshot(team)
    const leader=snap.agents.find(a=>a.id===snap.leader)
    need(snap.kind==='team'&&leader?.enabled,'团队或负责人不可用，请先检查成员设置')
    return {snap,leader}
  }
  restoreBlankChoice(session,w,root,binding,snap,leader,switched=false){
    const {db}=this,id=session.id
    if(leader.policy==='none'||
       db.get('SELECT 1 FROM team_session_runs WHERE session=? UNION SELECT 1 FROM workspace_tasks WHERE binding=?',id,binding))return
    const prior=db.get('SELECT binding,enabled FROM group_session_grants WHERE session=?',id)
    const isDefault=()=>{
      const home=db.get('SELECT team,root FROM workspace_bindings WHERE workspaceId=? AND active=1',w.id)??
        (!db.get('SELECT 1 FROM workspace_bindings WHERE workspaceId=? AND active=0 AND revision>0',w.id)&&
         db.get('SELECT team,workspace AS root FROM team_rooms WHERE workspaceId=? AND team=?',w.id,snap.id))
      return home?.team===snap.id&&home.root&&relative(home.root,root)===''
    }
    if(prior){
      if(prior.binding===binding||!db.sessionGrant(id,prior.binding,snap,leader))return
      const origin=db.get('SELECT * FROM group_blank_grants WHERE session=?',id)
      if(origin){
        if(origin.binding!==prior.binding||origin.workspaceId!==w.id||relative(origin.root,root)!=='')return
      }else{
        // A pre-fix blank may still reference a removed binding. Require
        // the same enabled choice, intact revisions and current default.
        if(switched||!prior.enabled||!isDefault()||db.get('SELECT 1 FROM workspace_bindings WHERE id=?',prior.binding))return
      }
      db.sql('UPDATE group_session_grants SET binding=?,revision=revision+1 WHERE session=? AND binding=?',binding,id,prior.binding)
      db.sql('DELETE FROM group_blank_grants WHERE session=?',id)
      return
    }
    // Creation can be skipped for a blank reused after restart. Only the
    // workspace's actual default qualifies, never a foreign preset or fork.
    if(!switched&&isDefault())db.initSessionGrant(id,binding,snap,leader)
  }
  // A preset is local to a single DSH chat. active=1 remains the workspace
  // default, active=2 is an explicit chat, with its own negative revision.
  // DSH creates the agent just before it attaches a new session to the
  // workspace. Every later access still checks the actual membership.
  usePreset(session,team,fresh=false){
    const {id,header:h}=session
    if(!id||!h||h.id!==id||h.origin||h.parentSession||h.isSeeded&&!teamFork(session,team)||this.room.closing)return
    const old=this.db.get("SELECT r.binding,b.team,b.workspaceId,b.root FROM conversation_routes r JOIN workspace_bindings b ON b.id=r.binding WHERE r.session=? AND r.kind='team' AND b.active=2",id)
    if(old&&old.team===team){
      if(!h.isSeeded&&!this.db.get('SELECT 1 FROM group_session_grants WHERE session=? AND binding=?',id,old.binding)){
        const w=this.ctx.workspaceRegistry?.get?.(old.workspaceId)
        if(w&&unusedComposer(this.ctx,session,w,team)&&workspaceRoot(w)===old.root&&workspaceRoot({path:h.cwd})===old.root){
          const {snap,leader}=this.roster(team)
          this.db.tx(()=>this.restoreBlankChoice(session,w,old.root,old.binding,snap,leader))
        }
      }
      return
    }
    if(old){
      // DSH only permits changing the composition before the first turn.
      // A command or another window can already have used a blank chat.
      if(session.snapshotEvents?.().some(e=>['turn/start','user/message','command/run'].includes(e.type))||
        this.db.get('SELECT 1 FROM team_session_runs WHERE session=? UNION SELECT 1 FROM conversation_routes WHERE binding=? AND session<>? UNION SELECT 1 FROM workspace_tasks WHERE binding=?',id,old.binding,id,old.binding))return
      this.db.tx(()=>{
        this.db.sql('INSERT OR REPLACE INTO group_blank_grants SELECT session,binding,?,? FROM group_session_grants WHERE session=? AND binding=?',
          old.workspaceId,old.root,id,old.binding)
        this.db.sql('DELETE FROM conversation_routes WHERE session=? AND binding=?',id,old.binding)
        this.db.sql("DELETE FROM bindings WHERE session=? AND scope='ws-team'",id)
        this.db.sql('DELETE FROM workspace_bindings WHERE id=? AND active=2',old.binding)
        this.db.sql('DELETE FROM workspace_member_checks WHERE session=?',id)
        this.db.sql('DELETE FROM group_model_state WHERE session=?',id)
        this.db.sql('DELETE FROM group_answer_modes WHERE session=?',id)
      })
    }
    if(!team||this.db.get('SELECT 1 FROM links WHERE session=? UNION SELECT 1 FROM conversation_routes WHERE session=?',id,id))return
    const legacy=this.db.get('SELECT * FROM bindings WHERE session=?',id)
    // Older versions registered manual forks as native-team before the
    // workspace attached them. Only upgrade that exact, task-free identity.
    if(legacy&&(!h.isSeeded||legacy.scope!=='native-team'||legacy.owner!==team||legacy.thread||!legacy.root||
      this.db.get('SELECT 1 FROM team_session_runs WHERE session=?',id)))return
    const root=workspaceRoot({path:h.cwd})
    if(!root||this.room.roomCreations.has(id))return
    const entries=(this.ctx.workspaceRegistry?.list?.()||[]).filter(w=>w.path&&relative(w.path,root)==='')
    const w=entries.find(w=>w.sessionIds?.includes(id))||(entries.length===1?entries[0]:null)
    if(!w||!workspaceRoot(w))return
    if(legacy&&(!w.sessionIds?.includes(id)||relative(legacy.root,root)!==''))return
    const {snap,leader}=this.roster(team)
    this.db.tx(()=>{
      const binding=randomUUID(),now=Date.now()
      const revision=this.db.get('SELECT coalesce(min(revision),0)-1 n FROM workspace_bindings WHERE workspaceId=? AND revision<0',w.id).n
      this.db.sql('INSERT INTO workspace_bindings VALUES(?,?,?,?,?,2,?)',binding,w.id,team,root,revision,now)
      this.db.sql("INSERT INTO conversation_routes VALUES(?,?,'team',?,NULL,NULL,?,1,1,'ready',?)",id,binding,snap.leader,'团队会话 · '+snap.name,now)
      bindSession(this.db,id,'ws-team',snap,leader,'',root)
      if(fresh&&!old&&!legacy&&!h.isSeeded)this.db.initSessionGrant(id,binding,snap,leader)
      else if(!legacy&&unusedComposer(this.ctx,session,w,team))this.restoreBlankChoice(session,w,root,binding,snap,leader,!!old)
    })
  }
  async bind(p){
    const workspaceId=field(p.workspaceId,128),team=field(p.team,50)
    const {root}=this.entry(workspaceId)
    this.roster(team)
    const binding=this.db.tx(()=>{
      const active=this.db.get('SELECT * FROM workspace_bindings WHERE workspaceId=? AND active=1',workspaceId)
      if(active?.team===team){
        need(relative(active.root,root)==='',missing)
        return active.id
      }
      need(active?p.revision===active.revision:p.revision==null||p.revision===0,stale)
      // Retired bindings keep their revisions, including after an explicit removal.
      const id=randomUUID(),revision=this.db.get('SELECT coalesce(max(revision),0)+1 n FROM workspace_bindings WHERE workspaceId=? AND revision>0',workspaceId).n
      if(active)this.db.sql('UPDATE workspace_bindings SET active=0 WHERE id=?',active.id)
      this.db.sql('INSERT INTO workspace_bindings VALUES(?,?,?,?,?,1,?)',id,workspaceId,team,root,revision,Date.now())
      audit(this.db,'','用户',active?'更换工作区团队':'绑定工作区团队',workspaceId+' · '+team)
      return id
    })
    return this.open({workspaceId,kind:'team',bindingId:binding})
  }
  assertIdle(binding){
    const busy='此工作区还有会话或任务正在处理，请先结束相关操作再移除绑定'
    const {flow,runtime}=this.room,windows=flow?.windows
    need(!this.room.closing&&!flow?.closing,busy)
    const check=session=>{
      const agent=this.ctx.agents?.get?.(session)
      need(!this.opening.has(session)&&!runtime?.branches?.locks?.has(session)&&
        (!agent||agent.status==='idle'&&!agent.inbox?.nextTurn?.length&&!agent.inbox?.nextStep?.length),busy)
    }
    for(const {session} of this.db.all('SELECT session FROM conversation_routes WHERE binding=?',binding))check(session)
    // Both task windows and group calls can have workers in their own sessions.
    const work=this.db.all(`SELECT t.id,t.status,l.session FROM threads t LEFT JOIN links l ON l.thread=t.id
      WHERE t.id IN (SELECT thread FROM conversation_routes WHERE binding=?
        UNION SELECT s.thread FROM team_session_runs s JOIN conversation_routes r ON r.session=s.session WHERE r.binding=?)`,binding,binding)
    for(const {id,status,session} of work){
      need(!['running','queued','approval','recovering'].includes(status)&&!flow?.active.has(id)&&
        !windows?.opening.has(id)&&!windows?.source.busy.has(id)&&!windows?.source.verify.jobs.has(id),busy)
      if(session)check(session)
    }
  }
  unbind(p){
    const workspaceId=field(p.workspaceId,128),bindingId=field(p.bindingId,128),team=field(p.team,50)
    need(p.confirmed===true,'请先确认移除工作区绑定')
    // The original directory or registry entry may be gone. Only retire this
    // exact default binding, without touching the host, routes or transcripts.
    return this.db.tx(()=>{
      const row=this.db.get('SELECT * FROM workspace_bindings WHERE workspaceId=? AND active=1',workspaceId)
      need(row&&row.id===bindingId&&row.team===team&&row.revision===p.revision,stale)
      need(!this.db.get("SELECT 1 FROM profiles WHERE id=? AND kind='team'",team),'原团队仍然存在，请刷新工作区')
      this.assertIdle(bindingId)
      this.db.sql('UPDATE workspace_bindings SET active=0 WHERE id=?',bindingId)
      audit(this.db,'','用户','移除工作区绑定',workspaceId+' · '+team+' · '+bindingId)
      return {workspaceId,bindingId,removed:true}
    })
  }
  async open(p){
    const workspaceId=field(p.workspaceId,128),kind=p.kind??'team'
    need(kind==='team','仅可打开团队会话')
    const {root}=this.entry(workspaceId)
    const row=p.bindingId?this.db.get('SELECT * FROM workspace_bindings WHERE workspaceId=? AND id=? AND active IN (1,2)',workspaceId,p.bindingId):
      this.db.get('SELECT * FROM workspace_bindings WHERE workspaceId=? AND active=1',workspaceId)
    need(row&&(!p.bindingId||p.bindingId===row.id)&&(p.revision==null||p.revision===row.revision)&&
      (!p.team||p.team===row.team)&&relative(row.root,root)==='',stale)
    const main=this.db.tx(()=>{
      need(this.get(row.id).active,stale)
      const {snap,leader}=this.roster(row.team)
      const previous=this.db.get('SELECT session FROM conversation_routes WHERE binding=? AND kind=? AND current=1',row.id,kind)
      return previous?.session||this.reserve(row,snap,leader,kind,'团队会话 · '+snap.name)
    })
    return this.activate(main)
  }
  reserve(binding,snap,actor,kind,title,thread=null,source=null,session='session-'+randomUUID()){
    need(kind==='team'||kind==='task','无效的会话类型')
    need(!this.room.closing&&!!session&&!this.db.get('SELECT 1 FROM bindings WHERE session=? UNION SELECT 1 FROM links WHERE session=?',session,session),changed)
    need(!this.ctx.sessions?.get?.(session)&&!this.ctx.agents?.get?.(session),changed)
    const generation=this.db.get('SELECT coalesce(max(generation),0)+1 n FROM conversation_routes WHERE binding=? AND kind=?',binding.id,kind).n
    this.db.sql("INSERT INTO conversation_routes VALUES(?,?,?,?,?,?,?,?,1,'reserved',?)",
      session,binding.id,kind,snap.leader,thread,source,title.slice(0,100),generation,Date.now())
    bindSession(this.db,session,'ws-'+kind,snap,actor,thread||'',binding.root)
    if(kind==='team')this.db.initSessionGrant(session,binding.id,snap,actor)
    return session
  }
  // Called inside Store.begin so the task, request and window share a commit.
  reserveTask(binding,thread,title,sourceSession,reservedId){
    const b=this.get(binding)
    need(b?.active,stale)
    const source=this.verify(b,sourceSession)
    need(source.kind==='team','请从团队会话创建任务')
    const prior=this.db.get("SELECT * FROM conversation_routes WHERE thread=? AND kind='task'",thread)
    if(prior){
      need(prior.binding===b.id&&prior.source===sourceSession,stale)
      return {session:prior.session,sessionId:prior.session}
    }
    const row=this.db.get('SELECT owner,snapshot FROM threads WHERE id=?',thread)
    need(row?.owner===b.team,stale)
    const snap=JSON.parse(row.snapshot),leader=snap.agents.find(a=>a.id===snap.leader)
    need(leader?.enabled&&leader.id===source.leader,stale)
    const session=this.reserve(b,snap,leader,'task',field(title,300),thread,sourceSession,reservedId)
    return {session,sessionId:session}
  }
  async taskSession(binding,thread,title,sourceSession){
    const row=this.db.get("SELECT * FROM conversation_routes WHERE thread=? AND kind='task'",thread)
    need(row&&row.binding===key(binding)&&(!sourceSession||row.source===sourceSession),stale)
    return this.activate(row.session)
  }
  async activate(id){
    if(this.opening.has(id))return this.opening.get(id)
    const job=this.restore(id)
    this.opening.set(id,job)
    try{return await job}finally{this.opening.delete(id)}
  }
  async restore(id){
    const check=()=>{
      const route=this.route(id)
      need(!this.room.closing&&route&&!route.denied,route?.denied||changed)
      return route
    }
    const route=check()
    const api=this.ctx.sessionController
    const preset=await this.room.presets.ensureTeamById(route.team)
    need(preset===teamPresetId(route.team),'团队预设不可用，未创建替代会话')
    const row=this.db.get('SELECT * FROM conversation_routes WHERE session=?',id)
    const entry=this.ctx.workspaceRegistry.get(route.workspaceId)
    check()
    let existing=this.ctx.sessions?.get?.(id)||this.ctx.agents?.get?.(id)?.session
    if(!existing&&(row.state!=='reserved'||entry.sessionIds.includes(id))){
      try{existing=await this.room.sessions.inspect(id)}
      catch(error){
        // An uncertain creation may only retry on an authoritative miss.
        need(row.state==='creating'&&error?.code==='SESSION_QUERY_SESSION_NOT_FOUND',changed)
      }
    }
    check()
    try{
      if(!existing){
        need(row.state!=='ready'&&!route.archived,changed)
        this.db.sql("UPDATE conversation_routes SET state='creating' WHERE session=?",id)
        const result=await api.create({sessionId:id,workspaceId:route.workspaceId,agentPreset:preset})
        need(result.sessionId===id&&(!result.agentPreset||result.agentPreset===preset),changed)
      }else{
        need(existing.header&&!this.route(existing)?.denied,changed)
      }
      const handle=this.ctx.agents?.get?.(id)|| (await api.resolveAgent(id)).agent
      need(handle?.session?.id===id&&handle.session.header&&!this.route(handle.session)?.denied,changed)
      if(!entry.sessionIds.includes(id)){
        need(route.pending&&entry.attachSession,changed)
        await entry.attachSession(id)
      }
      if(route.pending){
        await api.rename({sessionId:id,title:row.title})
        await this.ctx.sessions.flush(handle.session)
        check()
        need(entry.sessionIds.includes(id),changed)
        this.db.sql("UPDATE conversation_routes SET state='ready' WHERE session=?",id)
      }
      return this.verify(route.binding,id)
    }catch(error){
      if(error instanceof Notice)throw error
      const current=check()
      const notice=new Notice('DSH 未确认会话打开，已保留原编号，请稍后重试')
      if(current.kind==='task'&&!current.archived&&['session/agent-busy','session/writer-held','TIMEOUT'].includes(error?.code))
        notice.allowWorkspaceFallback=true
      throw notice
    }
  }
}
