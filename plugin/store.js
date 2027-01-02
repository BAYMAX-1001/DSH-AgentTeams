import {cleanupWorkspaces} from './isolated-cleanup.js'
import {settings,schema,audit,memo,note} from './policy.js'
import {refreshTeamRoots} from './workspace-access.js'
import {recordProgress} from './poll-version.js'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import {fixedPortrait,modelPortrait} from './model-portraits.js'

import {Notice,need} from './notice.js'
export {Notice,need}
export function field(s, max, optional = false) {
  need(typeof s === 'string' && s.trim().length <= max && (optional || s.trim()), '请填写必填项，且不超过 ' + max + ' 个字符')
  return s.trim()
}
export const routeKey = a => JSON.stringify([a.provider, a.model])
export function route(a, models) {
  const found = models.find(m => routeKey(m) === routeKey(a))
  need(found, '模型未在 DSH 中启用，请检查模型配置：' + a.model)
  if (a.effort) need(found.efforts.some(e => e.id === a.effort), '该模型不支持所选推理强度')
  return found
}

export class Store {
  constructor(base,database=base) {
    this.base = base
    mkdirSync(base, { recursive: true })
    cleanupWorkspaces(base)
    this.db = new DatabaseSync(join(database, 'teams.sqlite'))
    this.db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 3000;
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS compact_policies(
        route TEXT PRIMARY KEY,percent INTEGER NOT NULL,revision INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS compact_actions(
        scope TEXT NOT NULL,operation TEXT NOT NULL,receipt TEXT NOT NULL,confirmed INTEGER NOT NULL,
        PRIMARY KEY(scope,operation)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS compact_scopes(
        session TEXT NOT NULL,scope TEXT NOT NULL,anchor INTEGER NOT NULL,
        PRIMARY KEY(session,scope)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS compact_measurements(
        session TEXT NOT NULL,identity TEXT NOT NULL,beforeTokens INTEGER,afterTokens INTEGER,
        request TEXT,success INTEGER NOT NULL,summaryTokens INTEGER,elapsed INTEGER,
        PRIMARY KEY(session,identity));
      CREATE INDEX IF NOT EXISTS compact_stats_request ON compact_measurements(session,request);
      CREATE TABLE IF NOT EXISTS profiles(
        id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT COLLATE NOCASE NOT NULL,
        revision INTEGER NOT NULL, data TEXT NOT NULL, UNIQUE(kind, name)
      );
      CREATE TABLE IF NOT EXISTS group_leader_history(
        session TEXT NOT NULL,through INTEGER NOT NULL,agent TEXT NOT NULL,name TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS group_leader_times ON group_leader_history(session,through);
      CREATE TABLE IF NOT EXISTS portraits(
        agent TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE, value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS model_portrait_defaults(
        agent TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS roster(
        team TEXT REFERENCES profiles(id) ON DELETE CASCADE,
        agent TEXT REFERENCES profiles(id) ON DELETE RESTRICT,
        duty TEXT NOT NULL, PRIMARY KEY(team, agent)
      );
      CREATE TABLE IF NOT EXISTS threads(
        id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL, updated INTEGER NOT NULL,
        snapshot TEXT NOT NULL, status TEXT NOT NULL, run TEXT NOT NULL, pid INTEGER
      );
      CREATE INDEX IF NOT EXISTS thread_list ON threads(owner, updated DESC);
      CREATE TABLE IF NOT EXISTS links(
        thread TEXT REFERENCES threads(id), agent TEXT, session TEXT UNIQUE NOT NULL,
        PRIMARY KEY(thread, agent)
      );
      CREATE TABLE IF NOT EXISTS messages(
        seq INTEGER PRIMARY KEY, thread TEXT REFERENCES threads(id), time INTEGER,
        data TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS messages_by_thread ON messages(thread,seq);
    `)
    schema(this.db)
    for (const row of this.all("SELECT id, pid, run FROM threads WHERE status='running'")) {
      if (row.pid !== process.pid) {
        try { process.kill(row.pid, 0); continue } catch (e) { if (e.code !== 'ESRCH') continue }
      }
      this.finish(row.id, row.run, 'recovering', '上次进程中断，正在检查已完成步骤。')
    }
  }
  // Snapshot assembly repeats the same reads across all team members. Reuse
  // only positional read statements, never query results or bound values.
  reads=new Map()
  readStatement(q,n){
    if(q.length>4096||!/^\s*(?:SELECT|WITH)\b/i.test(q))return this.db.prepare(q)
    const key=n+' '+q
    const saved=this.reads.get(key)
    if(saved){this.reads.delete(key);this.reads.set(key,saved);return saved}
    const stmt=this.db.prepare(q)
    if(this.reads.size>=192)this.reads.delete(this.reads.keys().next().value)
    this.reads.set(key,stmt)
    return stmt
  }
  all(q, ...args) { return this.readStatement(q,args.length).all(...args) }
  get(q, ...args) { return this.readStatement(q,args.length).get(...args) }
  // Attribute only single-row writes with a known scope. All other SQL,
  // including trigger side effects and writes by other connections, still
  // invalidates every idle snapshot. Never retain note bodies or values.
  localChanges=0
  marksBySession=new Map()
  sql(q,...args) {
    const result=this.db.prepare(q).run(...args)
    recordProgress(this,q,args,result)
    if(result.changes===1){
      if(/^INSERT OR REPLACE INTO notes VALUES\((?:\?|'[^']*'),\?,\?\)$/i.test(q))this.localChanges++
      else if(typeof args[0]==='string'&&(
        /^INSERT OR (?:REPLACE|IGNORE) INTO group_marks(?:\(session,item,(?:version,)?data\))? VALUES\(\?,\?,\?(?:,\?)?\)$/i.test(q)||
        q==='INSERT OR REPLACE INTO group_user_acceptance(session,binding,team,anchor,version,revision,closedAt) VALUES(?,?,?,?,?,?,?)')){
        this.localChanges++
        if(this.marksBySession.size>=512&&!this.marksBySession.has(args[0])){
          // Eviction must also invalidate any proof referring to the old epoch.
          this.marksBySession.clear()
          this.localChanges=0
        }
        this.marksBySession.set(args[0],(this.marksBySession.get(args[0])||0)+1)
      }
    }
    return result
  }
  tx(fn) {
    this.db.exec('BEGIN IMMEDIATE')
    try { const result = fn(); this.db.exec('COMMIT'); return result }
    catch (err) {
      // SQLITE_FULL can already have rolled back this transaction.
      if(this.db.isTransaction!==false){
        try{this.db.exec('ROLLBACK')}catch(rollback){
          if(this.db.isTransaction)throw new AggregateError([err,rollback],err.message,{cause:err})
        }
      }
      throw err
    }
  }
  // Display-only data must stay out of runtime snapshots, prompts and preset signatures.
  appearance(id) {
    const row=this.get('SELECT (SELECT value FROM portraits WHERE agent=?) avatar, EXISTS(SELECT 1 FROM model_portrait_defaults WHERE agent=?) useModel',id,id)
    return {avatar:row.avatar||'',modelAvatar:!!row.useModel}
  }
  portrait(id,model) {
    const {avatar,modelAvatar}=this.appearance(id)
    if(avatar||!modelAvatar||!model)return avatar
    const item=modelPortrait(model)
    return item?'model-'+item.id:''
  }
  setPortrait(id,value) {
    need(typeof value==='string' && value.length<=65536,'头像过大或格式错误')
    if(!value)return this.sql('DELETE FROM portraits WHERE agent=?',id)
    if(!/^face-[0-9]$/.test(value)&&!fixedPortrait(value)){
      need(/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(value),'请使用头像上传功能选择图片')
      const bytes=Buffer.from(value.slice(23),'base64')
      need(bytes.length>32 && bytes.subarray(0,3).toString('hex')==='ffd8ff' &&
        bytes.subarray(-2).toString('hex')==='ffd9','头像数据无效')
    }
    this.sql('INSERT OR REPLACE INTO portraits VALUES(?,?)',id,value)
  }
  profiles() {
    const roster = this.all('SELECT team, agent, duty FROM roster ORDER BY rowid')
    return this.all('SELECT * FROM profiles ORDER BY rowid').map(({data,...p})=>{
      const profile=JSON.parse(data)
      // Ignore legacy assignments without changing stored records on upgrade.
      delete profile.assistant
      // Obsolete role switches never grant permissions on upgrade.
      for(const key of ['acceptance','testerFor','testerEnabled','reviewEnabled','teamGrant','sessionGrant'])delete profile[key]
      return {...p,...settings(profile),...profile,memory:note(this,p.id),
        ...(p.kind==='team'?{members:roster.filter(r=>r.team===p.id).map(r=>({id:r.agent,duty:r.duty}))}:{})}
    })
  }
  // Run under the profile write transaction. An agent may lead several
  // teams. A stale choice in any one of them rolls back the whole edit.
  handover(id, rows, choices, removing, models) {
    const teams=rows.filter(t=>t.kind==='team'&&t.leader===id)
    need(Array.isArray(choices)&&teams.length===choices.length,
      teams.length?'请为以下团队逐一指定接任者：'+teams.map(t=>t.name).join('、'):'团队负责人已变更，请刷新')
    const changed=[]
    for(const team of teams){
      const pick=choices.find(v=>v?.team===team.id)
      need(pick?.revision===team.revision,team.name+' 的成员或配置已变更，请刷新后重新指定接任者')
      const next=rows.find(a=>a.kind==='agent'&&a.id===pick.successor)
      need(next?.enabled&&next.id!==id&&team.members.some(m=>m.id===next.id),
        '请为「'+team.name+'」指定另一名已启用的团队成员接任')
      route(next,models)
      this.sql("UPDATE profiles SET data=json_remove(json_set(data,'$.leader',?),'$.leaderGrant'),revision=revision+1 WHERE id=?",next.id,team.id)
      this.sql('DELETE FROM group_dispatch_alerts WHERE team=?',team.id)
      if(removing)this.sql('DELETE FROM roster WHERE team=? AND agent=?',team.id,id)
      audit(this,'','Web','负责人交接',team.name+' · '+rows.find(a=>a.id===id).name+' → '+next.name)
      changed.push(...refreshTeamRoots(this,team.id,id))
    }
    return changed
  }
  save(p, models, choices=[], checkCurrent, leaderGrant) {
    need(p && ['agent', 'team'].includes(p.kind), '无效的档案类型')
    const name = field(p.name, 48)
    need(!/[\r\n]/.test(name), '名称不能包含换行')
    const changed=[]
    const saved=this.tx(() => {
      checkCurrent?.()
      const id = p.id ? field(p.id, 48) : randomUUID()
      const rows = this.profiles()
      const old = rows.find(a => a.id === id)
      if (p.id) need(old?.kind === p.kind && old.revision === p.revision, '档案已变更，请刷新后再保存')
      need(!rows.some(a => a.id !== id && a.kind === p.kind && a.name.toLowerCase() === name.toLowerCase()), '名称已存在，请换一个名称')
      const revision = (old?.revision ?? 0) + 1
      let data
      if (p.kind === 'agent') {
        if(old)this.sql("DELETE FROM group_dispatch_alerts WHERE leader=? AND reason IN ('grant','conversation')",id)
        data = {role:field(p.role ?? '', 5000, true), provider:field(p.provider, 180), model:field(p.model, 240),
          effort:field(p.effort ?? '', 100, true), enabled:p.enabled !== false, vision:p.vision === true,
          channel:p.channel === 'qq' ? 'qq' : 'web'}
        if (data.enabled) {
          const info = route(data, models)
          need(!data.vision || info.image, '需要选择支持图片输入的模型')
        } else if(old) {
          changed.push(...this.handover(id,rows,choices,false,models))
        }
      } else {
        need(Array.isArray(p.members) && p.members.length > 0 && p.members.length <= 20, '每支团队请选择 1 至 20 名成员')
        need(new Set(p.members.map(m => m.id)).size === p.members.length, '不能重复添加同一成员')
        need(p.members.some(m => m.id === p.leader), '请选择团队内的一名负责人')
        for (const m of p.members) need(rows.some(a => a.kind === 'agent' && a.id === m.id), '成员不存在')
        const lead=rows.find(a=>a.id===p.leader)
        need(lead?.enabled,'请选择已启用的成员担任负责人')
        if(old?.leader!==lead.id)route(lead,models)
        // Older profiles without a stored mode used direct dispatch.
        const dispatchMode=p.dispatchMode??old?.dispatchMode??(old?'direct':'confirm')
        const autoPlan=p.autoPlan??old?.autoPlan??true
        const stepwise=p.stepwise??old?.stepwise??false
        need(['direct','confirm'].includes(dispatchMode)&&typeof autoPlan==='boolean'&&typeof stepwise==='boolean','请选择有效的委派方式')
        data = {leader:p.leader,role:field(p.role ?? '', 3000, true),dispatchMode,autoPlan,stepwise}
        // Never accept a grant from a generic profile import/save. Bind the
        // explicit team-settings confirmation to this exact leader revision.
        const prior=old?.leaderGrant
        if(leaderGrant===true||leaderGrant===undefined&&old?.leader===lead.id&&
          prior?.id===lead.id&&prior.revision===lead.revision){
          need(lead.policy!=='none','请先在负责人档案中退出仅对话模式。')
          data.leaderGrant={id:lead.id,revision:lead.revision}
        }
        if(old&&old.leader!==lead.id)this.sql('DELETE FROM group_dispatch_alerts WHERE team=?',id)
        if(leaderGrant!==undefined){
          this.sql("DELETE FROM group_dispatch_alerts WHERE team=? AND reason IN ('grant','conversation')",id)
          audit(this,'','用户',leaderGrant?'授权本团队负责人委派':'撤销团队委派授权',name+' · '+lead.name)
        }
      }
      data = {...data,...settings(p)}
      if(p.memory!==undefined) {
        const memory=field(p.memory,12000,true)
        if(memory!==note(this,id))memo(this,id,memory)
      }
      audit(this,'','Web',old?'编辑档案':'创建档案',name+' · '+(p.kind==='team'?'团队':data.provider+' / '+data.model))
      this.sql('INSERT INTO profiles VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, data=excluded.data, revision=excluded.revision',
        id, p.kind, name, revision, JSON.stringify(data))
      // Absence of a custom avatar also describes legacy agents. Only creation
      // opts in, independently of uploads, edits and restore-default actions.
      if(p.kind==='agent'&&!old)this.sql('INSERT INTO model_portrait_defaults(agent) VALUES(?)',id)
      if(p.kind==='agent' && p.avatar!==undefined)this.setPortrait(id,p.avatar)
      if (p.kind === 'team') {
        this.sql('DELETE FROM roster WHERE team=?', id)
        for (const m of p.members) this.sql('INSERT INTO roster VALUES(?,?,?)', id, m.id, field(m.duty ?? '', 500, true))
      }
      changed.push(...refreshTeamRoots(this,id,old?.leader??id))
      return id
    })
    // Host model selection appends a session event. Only publish after commit.
    if(changed.length)this.onLeaderChange?.(changed)
    return saved
  }
  remove(p, choices=[], models=[]) {
    const changed=this.tx(()=>{
      need(!this.all("SELECT snapshot FROM threads WHERE status IN ('running','approval','recovering','queued')").some(r=>{const s=JSON.parse(r.snapshot);return s.id===p.id||s.agents.some(a=>a.id===p.id)}),'该档案正在执行或等待审批，请先停止关联任务')
      const rows=this.profiles(),old=rows.find(a=>a.id===p.id)
      need(old&&old.revision===p.revision,'档案已变更，请刷新')
      const sessions=old.kind==='agent'?this.handover(p.id,rows,choices,true,models):[]
      const teams = this.all('SELECT name FROM profiles JOIN roster ON profiles.id=roster.team WHERE roster.agent=?', p.id)
      need(!teams.length, '请先从以下团队移出该成员：' + teams.map(t => t.name).join('、'))
      need(this.sql('DELETE FROM profiles WHERE id=? AND revision=?', p.id, p.revision).changes, '档案已变更，请刷新')
      this.sql('DELETE FROM notes WHERE scope=?',p.id)
      this.sql('DELETE FROM shares WHERE owner=?',p.id)
      this.sql('DELETE FROM pins WHERE owner=?',p.id)
      for (const table of ['qq_accounts','qq_targets'])this.sql('DELETE FROM '+table+' WHERE peer IN (SELECT peer FROM peers WHERE owner=?)',p.id)
      this.sql('DELETE FROM peers WHERE owner=?',p.id)
      audit(this,'','Web','删除档案',p.id)
      return sessions
    })
    if(changed.length)this.onLeaderChange?.(changed)
  }
  // Only callers with an exact team root may see a session grant. A generic
  // snapshot (including saved task snapshots) never carries this capability.
  sessionGrant(sid,binding,snap,leader) {
    return this.get('SELECT enabled,revision FROM group_session_grants WHERE session=? AND binding=? AND team=? AND teamRevision=? AND leader=? AND leaderRevision=?',
      sid,binding,snap.id,snap.revision,leader.id,leader.revision)
  }
  // Called only inside creation of a new team root. Never overwrite a
  // revocation or reissue an expired grant on resume or a roster change.
  initSessionGrant(sid,binding,snap,leader) {
    if(!leader?.enabled||leader.policy==='none')return
    need(this.db.isTransaction&&snap.kind==='team'&&leader.id===snap.leader,'请核对新会话的负责人。')
    const result=this.sql('INSERT INTO group_session_grants VALUES(?,?,?,?,?,?,1,1) ON CONFLICT(session) DO NOTHING',
      sid,binding,snap.id,snap.revision,leader.id,leader.revision)
    if(result.changes)audit(this,'','系统','新会话默认允许负责人委派',sid+' · '+snap.name+' · '+leader.name)
  }
  setSessionGrant(sid,binding,snap,enabled) {
    const leader=snap.agents.find(a=>a.id===snap.leader)
    need(this.db.isTransaction&&leader?.enabled&&(!enabled||leader.policy!=='none'),'负责人设置已变化，请重新核对。')
    this.sql('INSERT INTO group_session_grants VALUES(?,?,?,?,?,?,?,1) ON CONFLICT(session) DO UPDATE SET '+
      'binding=excluded.binding,team=excluded.team,teamRevision=excluded.teamRevision,leader=excluded.leader,'+
      'leaderRevision=excluded.leaderRevision,enabled=excluded.enabled,revision=revision+1',
      sid,binding,snap.id,snap.revision,leader.id,leader.revision,Number(enabled))
    this.sql("DELETE FROM group_dispatch_alerts WHERE session=? AND binding=? AND team=? AND leader=? AND reason IN ('grant','conversation')",
      sid,binding,snap.id,leader.id)
    audit(this,'','用户',enabled?'本会话默认允许负责人委派':'撤销本会话默认委派授权',sid+' · '+snap.name+' · '+leader.name)
  }
  snapshot(id,sid,binding) {
    const all = this.profiles().map(({memory,...profile})=>profile)
    const p = all.find(a => a.id === id)
    need(p, '未找到智能体或团队')
    const limits={timeout:p.timeout,idleTimeout:p.idleTimeout,totalTimeout:p.totalTimeout,retries:p.retries}
    if (p.kind === 'agent') return {kind:p.kind, id, name:p.name, leader:p.id, role:'', agents:[p], ...limits}
    const agents = p.members.map(m => ({...all.find(a => a.id === m.id), duty:m.duty}))
    const leader=agents.find(a=>a.id===p.leader)
    if(leader?.enabled&&leader.policy!=='none'&&p.leaderGrant?.id===leader.id&&p.leaderGrant.revision===leader.revision)
      leader.teamGrant=true
    const snap={kind:p.kind, id, name:p.name, revision:p.revision, leader:p.leader, role:p.role, agents,approval:p.approval,
      dispatchMode:p.dispatchMode??'direct',autoPlan:p.autoPlan!==false,stepwise:p.stepwise===true,...limits}
    if(sid&&binding&&leader?.enabled&&leader.policy!=='none'){
      const grant=this.sessionGrant(sid,binding,snap,leader)
      if(grant?.enabled)leader.sessionGrant=true
      if(grant)snap.sessionGrantRevision=grant.revision
    }
    return snap
  }
  list() {
    return this.all('SELECT id, owner, title, updated, status FROM threads ORDER BY updated DESC')
  }
  detail(id) {
    const row = this.get('SELECT id,title,owner,updated,status,snapshot,run FROM threads WHERE id=?', id)
    need(row, '找不到任务')
    const snapshot = JSON.parse(row.snapshot)
    const cwd = this.get('SELECT workspace FROM team_rooms WHERE thread=?',id)?.workspace||join(this.base,'workspaces',snapshot.kind === 'team' ? 'teams' : 'agents',snapshot.id,id)
    const job=this.get('SELECT waiting,heartbeat,origin FROM jobs WHERE run=?',row.run)
    const stages=this.all('SELECT slot,agent,state,attempt,ts,info FROM stages WHERE run=? ORDER BY seq',row.run).map(s=>({...s,...JSON.parse(s.info),info:undefined}))
    return {...row, snapshot, cwd, stages, memory:note(this,id),waiting:job?.waiting?JSON.parse(job.waiting):null,heartbeat:job?.heartbeat,
      origin:job?.origin?'QQ':'Web', resumable:!!job&&!stages.some(x=>x.state==='blocked')&&['interrupted','blocked'].includes(row.status),
      audit:this.all('SELECT * FROM events WHERE thread=? ORDER BY id DESC LIMIT 100',id),links:this.all('SELECT agent,session FROM links WHERE thread=?',id),
      messages:this.all('SELECT seq,time,data FROM messages WHERE thread=? ORDER BY seq', id).map(m => ({seq:m.seq, time:m.time,...JSON.parse(m.data)}))}
  }
  begin(snap, existing, msg, payload={}, origin=null, initialize, inTransaction=false) {
    const id = existing || randomUUID(), run = randomUUID()
    const submit=() => {
      if (!existing) {
        this.sql('INSERT INTO threads VALUES(?,?,?,?,?,?,?,?)',id,snap.id,msg.text.slice(0,60),Date.now(),JSON.stringify(snap),'running',run,process.pid)
      } else {
        need(this.sql("UPDATE threads SET status='running',updated=?,run=?,pid=? WHERE id=? AND owner=? AND status NOT IN ('running','approval','recovering','queued')",Date.now(),run,process.pid,id,snap.id).changes, '当前任务仍在运行')
      }
      this.sql('INSERT INTO jobs(run,thread,payload,heartbeat,origin) VALUES(?,?,?,?,?)',run,id,JSON.stringify(payload),Date.now(),origin)
      initialize?.({id,run,snap})
      this.log(id,{kind:'user',run,...msg})
      audit(this,id,origin?'QQ':'Web','提交任务',snap.name,run+'-submit')
    }
    // Group mentions reserve all jobs in one outer transaction before launch.
    if(inTransaction){
      need(this.db.isTransaction,'需要在同一事务内提交分工')
      submit()
    }else this.tx(submit)
    return {id,run}
  }
  log(id,msg) {
    this.sql('INSERT INTO messages(thread,time,data) VALUES(?,?,?)',id,Date.now(),JSON.stringify(msg))
  }
  finish(id, run, status, reason) {
    this.tx(() => {
      const result = this.sql("UPDATE threads SET status=?,updated=?,pid=NULL WHERE id=? AND run=? AND status='running'",status,Date.now(),id,run)
      if(result.changes) {
        if(status==='done')this.sql("UPDATE jobs SET payload='{}', auto=0 WHERE run=?",run)
        audit(this,id,'调度器',status,reason||'')
      }
      if (result.changes && reason) this.log(id,{kind:'notice',run,text:reason})
    })
  }
  close() { this.reads.clear(); this.db.close() }
}
