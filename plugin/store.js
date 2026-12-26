import {settings,schema,audit,memo,note} from './policy.js'
import {refreshTeamRoots} from './workspace-access.js'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

export class Notice extends Error {}
export function need(ok, text) { if (!ok) throw new Notice(text) }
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
  constructor(base) {
    this.base = base
    mkdirSync(base, { recursive: true })
    this.db = new DatabaseSync(join(base, 'teams.sqlite'))
    this.db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 3000;
      PRAGMA journal_mode = WAL;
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
  sql(q, ...args) { return this.db.prepare(q).run(...args) }
  tx(fn) {
    this.db.exec('BEGIN IMMEDIATE')
    try { const result = fn(); this.db.exec('COMMIT'); return result }
    catch (err) { this.db.exec('ROLLBACK'); throw err }
  }
  // Display-only data must stay out of runtime snapshots, prompts and preset signatures.
  portrait(id) {
    return this.get('SELECT value FROM portraits WHERE agent=?',id)?.value || ''
  }
  setPortrait(id,value) {
    need(typeof value==='string' && value.length<=65536,'头像过大或格式错误')
    if(!value)return this.sql('DELETE FROM portraits WHERE agent=?',id)
    if(!/^face-[0-9]$/.test(value)){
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
      this.sql("UPDATE profiles SET data=json_set(data,'$.leader',?),revision=revision+1 WHERE id=?",next.id,team.id)
      if(removing)this.sql('DELETE FROM roster WHERE team=? AND agent=?',team.id,id)
      audit(this,'','Web','负责人交接',team.name+' · '+rows.find(a=>a.id===id).name+' → '+next.name)
      changed.push(...refreshTeamRoots(this,team.id))
    }
    return changed
  }
  save(p, models, choices=[], checkCurrent) {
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
        data = {role:field(p.role ?? '', 5000, true), provider:field(p.provider, 180), model:field(p.model, 240),
          effort:field(p.effort ?? '', 100, true), enabled:p.enabled !== false, vision:p.vision === true,
          channel:p.channel === 'qq' ? 'qq' : 'web'}
        if(old?.testerFor)data.testerFor=old.testerFor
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
        const dispatchMode=p.dispatchMode??old?.dispatchMode??'direct'
        const autoPlan=p.autoPlan??old?.autoPlan??true
        need(['direct','confirm'].includes(dispatchMode)&&typeof autoPlan==='boolean','请选择有效的委派方式')
        const reviewEnabled=p.reviewEnabled??old?.reviewEnabled??false
        const testerEnabled=p.testerEnabled??old?.testerEnabled
        need(typeof reviewEnabled==='boolean'&&(testerEnabled===undefined||typeof testerEnabled==='boolean'),'团队内置角色设置无效')
        data = {leader:p.leader,role:field(p.role ?? '', 3000, true),dispatchMode,autoPlan,reviewEnabled,testerEnabled}
        // Provision only on an explicit request. Never change permissions on
        // a shared profile, or recreate a tester removed by the user.
        const canTest=a=>a.id!==p.leader&&a.enabled&&a.acceptance&&a.policy!=='none'
        if(p.provisionTester===true&&testerEnabled===true&&!rows.some(a=>canTest(a)&&p.members.some(m=>m.id===a.id))){
          need(p.members.length<20,'团队成员已满，请先为已有成员开启验收权限')
          let tester=rows.find(a=>a.testerFor===id&&canTest(a))
          if(!tester){
            route(lead,models)
            const stem='测试工程师'
            let label=stem,n=1
            while(rows.some(a=>a.kind==='agent'&&a.name===label))label=stem+' '+(++n)
            tester={id:randomUUID(),name:label}
            const profile={testerFor:id,provider:lead.provider,model:lead.model,effort:lead.effort||'',enabled:true,channel:'web',vision:false,
              role:'按验收手册核对范围、生成测试用例，执行已授权的浏览器与接口验收，报告证据、覆盖缺口和风险。',
              ...settings({kind:'agent',acceptance:true,policy:'read',allowDelegate:false})}
            this.sql('INSERT INTO profiles VALUES(?,?,?,?,?)',tester.id,'agent',label,1,JSON.stringify(profile))
            audit(this,'','Web','启用内置测试智能体',name+' · '+label)
          }
          p={...p,members:[...p.members,{id:tester.id,duty:'测试与验收'}]}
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
      if(p.kind==='agent' && p.avatar!==undefined)this.setPortrait(id,p.avatar)
      if (p.kind === 'team') {
        this.sql('DELETE FROM roster WHERE team=?', id)
        for (const m of p.members) this.sql('INSERT INTO roster VALUES(?,?,?)', id, m.id, field(m.duty ?? '', 500, true))
      }
      changed.push(...refreshTeamRoots(this,id))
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
  snapshot(id) {
    const all = this.profiles().map(({memory,...profile})=>profile)
    const p = all.find(a => a.id === id)
    need(p, '未找到智能体或团队')
    const limits={timeout:p.timeout,idleTimeout:p.idleTimeout,totalTimeout:p.totalTimeout,retries:p.retries}
    if (p.kind === 'agent') return {kind:p.kind, id, name:p.name, leader:p.id, role:'', agents:[p], ...limits}
    const agents = p.members.map(m => ({...all.find(a => a.id === m.id), duty:m.duty}))
    if(p.testerEnabled===false)for(const a of agents)delete a.acceptance
    return {kind:p.kind, id, name:p.name, revision:p.revision, leader:p.leader, role:p.role, agents,approval:p.approval,
      reviewEnabled:p.reviewEnabled===true,testerEnabled:p.testerEnabled!==false&&agents.some(a=>a.enabled&&a.acceptance),
      dispatchMode:p.dispatchMode??'direct',autoPlan:p.autoPlan!==false,...limits}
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
