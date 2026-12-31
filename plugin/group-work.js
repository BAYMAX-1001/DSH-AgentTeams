import {createHash,randomUUID} from 'node:crypto'
import {need,field} from './store.js'
import {audit} from './policy.js'
import {command,human,prepare,heldNode,writeTask} from './work-intent.js'
import {operationScope} from './operation-scope.js'

const changed='本次分工已变化，请刷新后核对成员和进度'
const ops={hold:'暂停本次分工',release:'继续本次分工',wake:'单独继续',halt:'停止本次分工'}
const active=new Set(['running','approval','queued'])
const fingerprint=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex')
const failure='操作未生效，请核对当前分工，在团队面板重试。'
const label=(mode,scope,rule)=>mode==='halt'?'已停止本次分工':mode!=='hold'?'已恢复本次分工':
  scope==='step'&&rule?.step?'已暂停第 '+rule.step+' 步，其他步骤仍按依赖推进':
  scope!=='writes'?'已暂停本次分工，已拦住新派工':
  rule?.withdrawn?'已撤销自动修复，保留只读调查。请明确恢复修复后再写入':
  rule?.confirmation?'只读排查可继续，已暂停后续修改，等待你确认':'已拦住后续写入，允许只读调查回报'
const decision=row=>row?.choices&&JSON.parse(row.choices).find(c=>c.anchor===row.anchor)
const issuedWarning='，写入任务已发出，请核对实际结果'

// A reply can extend the visible tree but is a new user request. Controls
// follow the original dispatch id, not the rendering or a team-wide flag.
export class GroupWork{
  constructor(control){
    this.control=control
    this.db=control.db
    this.room=control.room
    this.pending=new Map()
    this.errors=new Map()
    // Keep the original five-column table compatible with older stores.
    // One row per decision identifies the sender and doubles as the
    // deduplication key. No pasted user text is retained.
    this.db.db.exec(`CREATE TABLE IF NOT EXISTS group_holds(
      session TEXT, anchor TEXT, revision INTEGER NOT NULL, mode TEXT NOT NULL, released TEXT NOT NULL,
      PRIMARY KEY(session,anchor));
      CREATE TABLE IF NOT EXISTS group_work_events(
        session TEXT, binding TEXT, team TEXT, source TEXT, anchor TEXT, op TEXT, scope TEXT,
        revision INTEGER, choices TEXT, state TEXT, actor TEXT, seq INTEGER, at INTEGER,
        PRIMARY KEY(session,binding,source));
      CREATE INDEX IF NOT EXISTS work_by_target ON group_work_events(session,anchor,revision);
      CREATE INDEX IF NOT EXISTS work_to_choose ON group_work_events(session,state);
      CREATE TABLE IF NOT EXISTS group_work_claims(
        run TEXT PRIMARY KEY REFERENCES team_session_runs(run), anchor TEXT NOT NULL, revision INTEGER NOT NULL)`)
  }
  key(session,run){
    const planned=this.room.group?.workflow?.step(run)
    if(planned?.session===session)return planned.anchor
    const view=this.room.group?.workflow?.projection
    const entry=view?.sid===session&&view.lookup?.get(run)
    if(entry&&!entry.previous)return entry.anchor
    const row=this.db.get(`WITH RECURSIVE original(run) AS (
      SELECT ? UNION SELECT r.previousRun FROM group_replacements r JOIN original o ON o.run=r.run)
      SELECT coalesce(g.anchor,'r:'||s.root,'r:'||t.run) anchor FROM original o
      JOIN team_session_runs t ON t.run=o.run AND t.session=?
      LEFT JOIN group_jobs g ON g.run=o.run AND g.session=t.session
      LEFT JOIN group_steps s ON s.run=o.run
      WHERE NOT EXISTS(SELECT 1 FROM group_replacements WHERE run=o.run)`,run,session)
    return row?.anchor
  }
  state(session,anchor){
    const view=this.room.group?.workflow?.projection
    if(view?.sid!==session)return this.readState(session,anchor)
    if(view.lookup){
      view.holdKeys??=new Set(this.db.all('SELECT anchor FROM group_holds WHERE session=?',session).map(r=>r.anchor))
      if(!view.holdKeys.has(anchor))return
    }
    const cache=view.holds
    if(!cache.has(anchor))cache.set(anchor,this.readState(session,anchor))
    return cache.get(anchor)
  }
  readState(session,anchor){
    const row=this.db.get(`SELECT h.revision,h.mode,h.released,coalesce(e.scope,'all') scope,e.seq,e.source,e.choices,e.anchor
      FROM group_holds h LEFT JOIN group_work_events e ON e.session=h.session AND e.anchor=h.anchor
      AND e.revision=h.revision AND e.state='applied' WHERE h.session=? AND h.anchor=?`,session,anchor)
    if(!row)return
    const rule=decision(row)
    delete row.choices
    delete row.anchor
    return {...row,...row.scope==='step'&&{step:rule.step,stepIds:rule.stepIds},
      ...rule?.withdrawn&&{withdrawn:true},...rule?.confirmation&&{confirmation:true},...rule?.issued&&{issued:true}}
  }
  // A pre-commit claim may only restrict. Removal never changes a durable
  // decision. An unresolved target holds new writes on its candidates only.
  effective(session,anchor){
    const view=this.room.group?.workflow?.projection
    if(view?.sid!==session)return this.readEffective(session,anchor)
    const cache=view.effective
    if(!cache.has(anchor))cache.set(anchor,this.readEffective(session,anchor))
    return cache.get(anchor)
  }
  readEffective(session,anchor){
    const row=this.state(session,anchor)
    if(row?.mode==='halt')return row
    const claim=this.pending.get(session)
    const temporary=claim&&!['release','scope'].includes(claim.op)&&claim.choices.some(c=>c.anchor===anchor)
    const view=this.room.group?.workflow?.projection
    if(view?.sid===session&&view.lookup)view.ambiguous??=new Set(this.db.all(`SELECT json_extract(c.value,'$.anchor') anchor
      FROM group_work_events e JOIN json_each(e.choices) c WHERE e.session=? AND e.state='choose' AND e.op NOT IN ('release','scope')`,session).map(r=>r.anchor))
    const ambiguous=view?.sid===session&&view.ambiguous?view.ambiguous.has(anchor):this.db.get(`SELECT 1 FROM group_work_events e JOIN json_each(e.choices) c
      WHERE e.session=? AND e.state='choose' AND e.op NOT IN ('release','scope') AND json_extract(c.value,'$.anchor')=?`,session,anchor)
    if(!temporary&&!ambiguous)return row
    const known=temporary&&!claim.choose&&claim.choices.length===1
    if(known&&claim.scope==='step'&&!ambiguous&&row?.mode!=='hold')
      return {mode:'hold',scope:'step',stepIds:claim.choices[0].stepIds,revision:row?.revision||0,released:'[]',pending:true}
    const whole=row?.mode==='hold'&&row.scope!=='writes'||known&&claim.scope!=='writes'
    return {mode:'hold',scope:whole?'all':'writes',revision:row?.revision||0,released:'[]',pending:true}
  }
  // A queued or ambiguous scope change can narrow an action immediately.
  // Permission never takes effect before a single target has been committed.
  pendingScope(sid,anchor){
    const claim=this.pending.get(sid)
    const view=this.room.group.workflow.projection
    const changes=view?.sid===sid&&view.scopeChanges||this.db.all("SELECT choices FROM group_work_events WHERE session=? AND op='scope' AND state='choose'",sid)
      .flatMap(r=>JSON.parse(r.choices))
    if(view?.sid===sid)view.scopeChanges=changes
    const limits={}
    for(const target of claim?[...changes,...claim.choices]:changes)if(target.anchor===anchor){
      // Even an apparent grant can replace an older target or add a test gate.
      for(const [key,state] of Object.entries(target.actions||{}))
        if(key==='publication')limits.publish='pending'
        else if(state!=='allow')limits[key]='pending'
    }
    return limits
  }
  reserved(sid,anchor){
    return this.pending.get(sid)?.source===anchor||this.errors.get(sid)?.source===anchor||
      !!this.db.get("SELECT 1 FROM group_work_events WHERE session=? AND source=? AND anchor IS NOT source",sid,anchor)||
      !!this.db.get("SELECT 1 FROM group_addenda WHERE session=? AND source=? AND kind IN ('hold','cancel')",sid,anchor)
  }
  revision(sid,run){
    const anchor=this.key(sid,run)
    const work=anchor&&this.state(sid,anchor)
    // Supplements and priority changes have their own branch version.
    return work?.revision||0
  }
  pin(sid,run){
    const anchor=this.key(sid,run)
    if(anchor&&this.db.sql('INSERT OR IGNORE INTO group_work_claims VALUES(?,?,?)',run,anchor,this.revision(sid,run)).changes)
      this.room.group.instructions?.pin(sid,run)
  }
  task(run){
    const node=this.room.group.workflow?.step(run)||
      this.db.get("SELECT json_extract(payload,'$.text') task FROM jobs WHERE run=?",run)||{}
    const claim=this.db.get("SELECT paths FROM group_writer_claims WHERE run=? AND paths!='[]'",run)
    return claim?{...node,writeScopes:JSON.parse(claim.paths)}:node
  }
  restricted(sid,run){
    const anchor=this.key(sid,run)
    const state=anchor&&this.effective(sid,anchor)
    return !!(state&&state.mode!=='release'&&!JSON.parse(state.released).includes(run)&&
      (state.scope!=='step'||heldNode(state,this.task(run)))||
      anchor&&this.room.group.followups?.restricted?.(sid,anchor))
  }
  flags(session,run){
    const anchor=this.key(session,run)
    const row=anchor&&this.effective(session,anchor)
    if(!row||row.mode==='release')return null
    const paused=row.mode==='hold'&&!JSON.parse(row.released).includes(run)&&heldNode(row,this.task(run))
    return {stopped:row.mode==='halt',paused,revision:row.revision}
  }
  rows(session,team){
    const groups=new Map()
    for(const r of this.db.all(`SELECT s.run,s.member,s.thread,s.request,t.status,c.revision,c.stopped
      FROM team_session_runs s JOIN threads t ON t.id=s.thread AND t.run=s.run AND t.owner=s.team
      JOIN jobs j ON j.run=s.run AND j.thread=s.thread AND j.origin IS NULL
      LEFT JOIN group_controls c ON c.run=s.run
      WHERE s.session=? AND s.team=? AND s.kind IN ('mention','group')
      AND NOT EXISTS(SELECT 1 FROM group_replacements WHERE previousRun=s.run)
      ORDER BY s.rowid`,session,team)){
      const key=this.key(session,r.run)
      if(!key)continue
      if(!groups.has(key))groups.set(key,[])
      groups.get(key).push(r)
    }
    if(this.room.group.workflow){
      for(const w of this.db.all("SELECT anchor FROM group_workflows WHERE session=? AND team=? AND state IN ('active','draft')",session,team))
        if(!groups.has(w.anchor))groups.set(w.anchor,[])
    }
    return groups
  }
  info(session,anchor,rows){
    const hold=this.state(session,anchor)
    const running=rows.filter(r=>active.has(r.status)&&!r.stopped)
    const released=JSON.parse(hold?.released||'[]')
    const view=this.room.group.workflow?.projection
    if(view?.sid===session&&view.lookup)view.activeAnchors??=new Set(this.db.all("SELECT anchor FROM group_workflows WHERE session=? AND state IN ('active','draft')",session).map(r=>r.anchor))
    const workflow=view?.sid===session&&view.activeAnchors&&!view.activeAnchors.has(anchor)?undefined:
      this.room.group.workflow&&this.db.get("SELECT id,version,state FROM group_workflows WHERE session=? AND anchor=? AND state IN ('active','draft')",session,anchor)
    const calls=hold?.mode==='hold'||hold?.mode==='halt'?rows.filter(r=>r.status==='running'&&
      !released.includes(r.run)&&this.inFlight(r.run)):[]
    const inFlight=calls.filter(r=>writeTask(this.task(r.run))).length
    const message=(hold?label(hold.mode,hold.scope,hold):'')+(calls.length?'，仍有 '+calls.length+' 项在途调用':'')+
      (inFlight?'，其中 '+inFlight+' 项在途写入需核对结果':hold?.issued?issuedWarning:'')
    return {anchor,mode:hold?.mode||'release',count:running.length,workflow:!!workflow,
      ...hold?.mode==='hold'&&hold.confirmation&&{confirmation:true},
      revision:hold?.revision||0,scope:hold?.scope||'all',message,inFlight,activeCalls:calls.length,
      runs:running.map(r=>r.run),allRuns:rows.map(r=>r.run),released,
      version:fingerprint([session,anchor,hold,rows,workflow])}
  }
  decorate(data){
    const {sessionId:sid,team}=data
    const groups=this.rows(sid,team)
    data.workControls=[]
    for(const [anchor,rows] of groups){
      const entry=this.info(sid,anchor,rows)
      if(entry.mode!=='release'||entry.count||entry.workflow)data.workControls.push(entry)
    }
    data.workNotices=[...(data.workNotices||[]),...this.notices(sid,team,data.bindingId)]
    for(const notice of data.workNotices){
      const control=data.workControls.find(c=>c.anchor===notice.anchor)
      if(control&&control.revision===notice.revision)
        Object.assign(notice,{message:control.message,inFlight:control.inFlight,activeCalls:control.activeCalls})
    }
  }
  inFlight(run){
    return !!this.db.get(`SELECT 1 FROM group_deliveries d JOIN stages s ON s.run=d.run AND s.request=d.request
      WHERE d.run=? AND s.state IN ('running','stopping')`,run)
  }
  claim(session,m,cmd=command(session,m)){
    if(this.pending.has(session?.id))this.flush(session)
    if(!cmd)return false
    if(this.reserved(session.id,cmd.source))return true
    const claim=prepare(this,session,cmd)
    if(!claim)return false
    this.pending.set(session.id,claim)
    return true
  }
  discard(session,m){
    const claim=this.pending.get(session?.id)
    if(!claim||m&&claim.source!=='u:'+m.id)return
    this.pending.delete(session.id)
    this.wake(session.id,claim.choices).catch(()=>{})
  }
  flush(session){
    const claim=this.pending.get(session?.id)
    if(!claim)return
    const m=session.snapshotEvents().findLast(e=>human(e)&&'u:'+e.data.id===claim.source)?.data
    if(m)return this.observe(session,m)
    this.discard(session)
  }
  validate(session,{sid,binding,team}){
    const {room}=this
    need(room.group.current(sid,binding).team===team&&room.sessions.current(room.sessions.binding(sid),session),changed)
  }
  event(sid,binding,source){
    return this.db.get('SELECT * FROM group_work_events WHERE session=? AND binding=? AND source=?',sid,binding,source)
  }
  record(p,state,anchor=null,revision=null){
    this.db.sql('INSERT INTO group_work_events VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
      p.sid,p.binding,p.team,p.source,anchor,p.op,p.scope,revision,JSON.stringify(p.choices||[]),state,
      p.source.startsWith('u:')?'用户消息':'用户面板',p.seq??-1,Date.now())
  }
  notice(row){
    const {session:sid,binding,team,source,anchor,revision,op,scope,state}=row
    const mode=op==='wake'?'hold':op
    const rule=decision(row)
    const result={source,anchor,revision,mode,scope,message:label(mode,scope,rule)+(rule?.issued?issuedWarning:'')}
    if(op==='scope'&&rule)result.message=operationScope([rule.actions])?.message+(rule.issued?issuedWarning:'')
    if(state==='choose'){
      result.message=op==='release'?'请选择要继续的工作，原暂停仍然有效。':op==='scope'?'请选择要调整操作范围的工作。':'请选择控制范围，已暂缓候选工作的新写入。'
      result.version=fingerprint([sid,binding,team,source,op,scope,row.choices])
      result.choices=JSON.parse(row.choices).map(({anchor})=>{
        const plan=this.db.get('SELECT goal title FROM group_workflows WHERE session=? AND binding=? AND anchor=?',sid,binding,anchor)
        const job=!plan&&this.db.get(`SELECT t.title FROM team_session_runs r JOIN threads t ON t.run=r.run AND t.id=r.thread
          LEFT JOIN group_jobs j ON j.run=r.run WHERE r.session=? AND r.team=? AND (j.anchor=? OR 'r:'||r.run=?) ORDER BY r.rowid LIMIT 1`,sid,team,anchor,anchor)
        return {anchor,op,title:(plan?.title||job?.title||'本次分工').slice(0,80)}
      })
      const titles=result.choices.map(c=>c.title)
      for(const [i,c] of result.choices.entries())if(titles.indexOf(c.title)!==titles.lastIndexOf(c.title))c.title+=' · 第 '+(i+1)+' 项'
    }
    return result
  }
  notices(sid,team,binding){
    if(!binding)return []
    const rows=this.db.all(`SELECT e.* FROM group_work_events e LEFT JOIN group_holds h
      ON h.session=e.session AND h.anchor=e.anchor WHERE e.session=? AND e.team=? AND e.binding=?
      AND e.source LIKE 'u:%' AND (e.state='choose' OR e.state='applied' AND (h.revision=e.revision OR e.op='scope'))
      ORDER BY e.rowid`,sid,team,binding)
    const notices=rows.map(r=>this.notice(r))
    const error=this.errors.get(sid)
    if(error?.binding===binding&&error.team===team)notices.push(error.notice)
    return notices
  }
  observe(session,m,cmd=command(session,m)){
    if(!cmd)return
    const sid=session.id,pending=this.pending.get(sid)
    const claim=pending?.source===cmd.source?pending:null
    let p,committed
    try{
      const events=session.snapshotEvents()
      const latest=events.findLast(human)
      committed=claim?events.findLast(e=>human(e)&&e.data.id===m.id):latest
      if(committed?.data.id!==m.id||command(session,committed.data)?.digest!==cmd.digest)return
      const live=this.room.ctx.agents?.get(sid)?.session||this.room.ctx.sessions?.get(sid)
      if(live!==session)return
      const binding=this.room.workspace.route(sid)?.bindingId
      const old=binding&&this.event(sid,binding,cmd.source)
      if(old)return this.notice(old)
      if(this.errors.get(sid)?.source===cmd.source)return this.errors.get(sid).notice
      // A historical turn must never issue a new control after restart.
      if(!claim&&events.lastIndexOf(committed)<events.findLastIndex(e=>e.type==='turn/end'||e.type==='turn/start'))return
      p=claim||prepare(this,session,cmd)
      if(!p)return
      need(p.digest===cmd.digest&&p.binding===binding,changed)
      p.seq=committed.seq??events.lastIndexOf(committed)
      need(p.op!=='release'||latest===committed,changed)
      const afterCommit=[]
      const result=this.db.tx(()=>{
        this.validate(session,p)
        need(this.room.group.workflow.replay.unchanged(sid,p.source),changed)
        if(p.choose||p.choices.length!==1){
          this.record(p,'choose')
          return this.notice(this.event(sid,binding,p.source))
        }
        return this.change(p,p.choices[0],afterCommit)
      })
      this.errors.delete(sid)
      this.after(p,afterCommit)
      return result
    }catch{
      const route=this.room.workspace.route(sid)
      const error={source:cmd.source,anchor:p?.choices?.length===1?p.choices[0].anchor:null,
        binding:route?.bindingId,team:route?.team,failed:true,message:p?.needsApproval?'修复仍需你批准，请明确发送“同意修复”或在主会话下方批准。':p?.needsRepair?'修复已撤销，请明确发送“恢复修复”或在主会话下方确认。':failure}
      if(!p?.needsRepair&&p?.seq!=null&&p.binding===error.binding&&p.team===error.team)error.version=fingerprint(p)
      this.errors.set(sid,{...error,notice:error,request:p})
      return error
    }finally{
      if(claim&&committed&&this.pending.get(sid)===claim){
        this.pending.delete(sid)
        this.wake(sid,claim.choices).catch(()=>{})
      }
    }
  }
  async wake(sid,choices,only){
    this.control.wakeWaiting(sid)
    const group=this.room.group
    for(const {anchor} of choices)if(anchor.startsWith('r:'))group.plan.settle(anchor.slice(2))
    group.dispatch?.wake(sid)
    await group.workflow?.wake(sid,only)
  }
  after(p,afterCommit){
    if(this.pending.get(p.sid)===p)this.pending.delete(p.sid)
    for(const apply of afterCommit)apply()
    return this.wake(p.sid,p.choices,p.only).catch(()=>this.room.ctx.logger?.warn?.('工作控制已生效，等待重新调度'))
  }
  // Chat and panel both enter here under the same BEGIN IMMEDIATE as
  // workflow claims. Never infer permission from assistant replies.
  change(p,target,afterCommit){
    const {room,db,control}=this,{sid,team,binding,op,source}=p,key=target.anchor
    const chat=source.startsWith('u:')
    const rows=this.rows(sid,team).get(key)
    need(rows,changed)
    const previous=this.state(sid,key)
    const info=this.info(sid,key,rows)
    const w=db.get('SELECT id,version,binding FROM group_workflows WHERE session=? AND team=? AND anchor=?',sid,team,key)
    need(!w||w.binding===binding,changed)
    if(chat){
      need((w?.version||0)===target.planVersion&&info.revision===target.revision,changed)
      need(!key.startsWith('u:')||room.group.workflow.replay.unchanged(sid,key),changed)
    }else need(info.version===p.version,changed)
    let released=[]
    const mode=op==='wake'?'hold':op
    if(op==='scope'){
      need(chat&&info.mode!=='halt'&&target.actions,changed)
      const instructions=room.group.instructions
      instructions.record(sid,binding,team,source,key,target.actions)
      const rules=instructions.list(sid,key,binding)
      for(const row of rows){
        if(!info.runs.includes(row.run)||!instructions.block(rules,this.task(row.run)))continue
        const job=room.flow.active.get(row.thread)
        if(this.inFlight(row.run)){
          target.issued=true
          if(job)afterCommit.push(()=>job.controller.abort())
        }
        audit(db,row.thread,'用户','更新操作范围',row.run)
      }
      this.record(p,'applied',key)
      if(w)db.sql('UPDATE group_workflows SET version=version+1,updated=? WHERE id=?',Date.now(),w.id)
      return this.notice(this.event(sid,binding,source))
    }else if(op==='wake'){
      need(!previous?.confirmation&&info.mode==='hold'&&info.runs.includes(p.run)&&!info.released.includes(p.run),changed)
      p.scope=info.scope
      if(info.scope==='step')Object.assign(target,{step:previous.step,stepIds:previous.stepIds})
      released=[...info.released,p.run]
    }else if(op==='release'){
      need(info.mode!=='release'&&!info.inFlight,changed)
      if(chat){
        need(info.mode==='hold'&&p.seq>(previous?.seq??-1),changed)
        if((previous?.withdrawn||previous?.confirmation)&&!target.repair){
          p.needsApproval=!!previous?.confirmation
          p.needsRepair=true
          need(false,changed)
        }
      }
    }else{
      const ordinary=chat&&db.get("SELECT 1 FROM group_dispatches WHERE session=? AND binding=? AND anchor=? AND state IN ('pending','sent')",sid,binding,key)
      need((info.count>0||info.workflow||ordinary)&&info.mode!=='halt',changed)
      // Repeating a narrower restriction cannot relax an existing hold.
      if(info.mode==='hold'&&(info.scope==='all'||(info.scope==='step'||p.scope==='step')&&
        (p.scope!==info.scope||target.step!==previous.step)))p.scope='all'
      need(chat||mode==='halt'||info.mode==='release'||info.released.length||info.scope==='writes',changed)
    }
    // Store only the reason and whether a write request had left the outbox.
    // An abort or restart cannot certify that external changes were undone.
    if(mode!=='release'){
      if(previous?.withdrawn)target.withdrawn=true
      if(previous?.confirmation)target.confirmation=true
      if(previous?.issued||rows.some(r=>writeTask(this.task(r.run))&&db.get('SELECT 1 FROM group_deliveries WHERE run=?',r.run)))target.issued=true
    }
    db.sql(`INSERT INTO group_holds VALUES(?,?,1,?,?)
      ON CONFLICT(session,anchor) DO UPDATE SET revision=revision+1,mode=excluded.mode,released=excluded.released`,
      sid,key,mode,JSON.stringify(released))
    const revision=info.revision+1
    this.record(p,'applied',key,revision)
    const actions={...target.actions,...target.noPublish&&{publish:'deny'}}
    if(mode==='release'&&(target.repair||previous?.scope==='writes'||previous?.confirmation))actions.repair='allow'
    if(op==='hold'&&(p.scope==='writes'||target.confirmation))actions.repair=target.confirmation?'pending':'deny'
    room.group.instructions.record(sid,binding,team,source,key,actions)
    if(w){
      if(mode==='release'&&info.mode!=='halt')room.group.workflow.beforeResume(w.id)
      // Invalidate stale plan and phase buttons without synthesizing a
      // requirement change or another round of work.
      db.sql('UPDATE group_workflows SET version=version+1,updated=? WHERE id=?',Date.now(),w.id)
      db.sql('UPDATE group_workflow_focus SET revision=revision+1 WHERE workflow=?',w.id)
    }
    if(mode==='halt')db.sql("UPDATE group_mail SET status='cancelled' WHERE session=? AND anchor=? AND status='queued'",sid,key)
    for(const {thread,run,status} of rows){
      if(!info.runs.includes(run)||op==='wake'&&p.run!==run)continue
      const row=control.row(sid,run)
      need(row?.team===team&&row.thread===thread,changed)
      const job=room.flow.active.get(thread)
      if(status==='running'&&job&&(mode==='halt'||op==='hold'&&this.inFlight(run)&&writeTask(this.task(run))&&
        heldNode({mode,scope:p.scope,stepIds:target.stepIds},this.task(run))))
        afterCommit.push(()=>job.controller.abort())
      if(mode==='halt'){
        if(status==='approval'){
          const wake=control.cancelApproval(run,JSON.parse(row.waiting).slot,'本次分工已停止')
          if(wake)afterCommit.push(wake)
        }
        if(status!=='running')db.sql("UPDATE threads SET status='cancelled',updated=?,pid=NULL WHERE id=? AND run=?",Date.now(),thread,run)
        db.sql(`INSERT INTO group_controls(run,stopped) VALUES(?,1) ON CONFLICT(run)
          DO UPDATE SET revision=revision+1,paused=0,stopped=1`,run)
        db.sql("UPDATE group_notes SET status='cancelled' WHERE run=? AND status='queued'",run)
      }
      audit(db,thread,'用户',ops[op],run)
    }
    const {message,inFlight,activeCalls}=this.info(sid,key,rows)
    return {source,anchor:key,revision,mode,scope:p.scope,affected:op==='wake'?1:info.count,message,inFlight,activeCalls}
  }
  async act(p){
    const sid=field(p.session,128),binding=field(p.bindingId,128),team=field(p.team,50)
    const selecting=['choose','dismiss'].includes(p.op)
    need((selecting||p.op==='retry'||Object.hasOwn(ops,p.op))&&p.confirmed===true,changed)
    const {room,db}=this
    const source=await room.workspace.checkSource(sid)
    need(source?.kind==='team'&&source.bindingId===binding&&source.team===team,changed)
    const {session}=await room.sessions.check(sid,team)
    const afterCommit=[],events=session.snapshotEvents?.()||[]
    const action={sid,binding,team,source:'panel:'+randomUUID(),op:p.op,scope:'all',version:p.version,run:p.run,
      choices:[],seq:events.findLast(human)?.seq??events.findLastIndex(human)}
    const result=db.tx(()=>{
      this.validate(session,action)
      if(p.op==='retry'){
        const error=this.errors.get(sid)
        need(error?.version&&error.version===p.version&&error.source===p.source&&error.team===team&&error.binding===binding,changed)
        const m=events.findLast(human)?.data,req=error.request
        need('u:'+m?.id===p.source&&command(session,m)?.digest===req.digest&&room.group.workflow.replay.unchanged(sid,p.source),changed)
        action.choices=req.choices
        if(!req.choose&&req.choices.length===1)return this.change(req,req.choices[0],afterCommit)
        this.record(req,'choose')
        return this.notice(this.event(sid,binding,p.source))
      }
      if(selecting){
        const row=this.event(sid,binding,field(p.source,256))
        need(row?.team===team&&row.state==='choose'&&this.notice(row).version===p.version,changed)
        action.choices=JSON.parse(row.choices)
        if(p.op==='dismiss'){
          db.sql("UPDATE group_work_events SET state='dismissed' WHERE session=? AND binding=? AND source=?",sid,binding,row.source)
          return {source:row.source,message:'已撤销范围选择，保留原有控制。'}
        }
        const target=action.choices.find(c=>c.anchor===p.anchor)
        need(target&&room.group.workflow.replay.unchanged(sid,row.source),changed)
        if(target.follow){
          const m=events.find(e=>human(e)&&'u:'+e.data.id===row.source)?.data
          const through=db.get('SELECT max(revision) n FROM group_directive_events WHERE session=? AND binding=? AND anchor=?',sid,binding,p.anchor).n
          need(through===target.through&&m,changed)
          room.group.followups.applyControl(session,m,p.anchor)
          db.sql("UPDATE group_work_events SET state='selected' WHERE session=? AND binding=? AND source=?",sid,binding,row.source)
          return {source:row.source,anchor:p.anchor,message:'已选定原问题。'}
        }
        db.sql("DELETE FROM group_work_events WHERE session=? AND binding=? AND source=? AND state='choose'",sid,binding,row.source)
        return this.change({...action,source:row.source,op:row.op,scope:row.scope,seq:row.seq},target,afterCommit)
      }
      const target={anchor:field(p.anchor,256)}
      action.choices.push(target)
      const result=this.change(action,target,afterCommit)
      if(p.op==='release'&&p.resumePlanId!=null){
        const flow=room.group.workflow,w=flow.read(field(p.resumePlanId,50))
        need(w?.anchor===target.anchor&&w.session===sid&&w.team===team&&w.binding===binding,changed)
        action.only={...flow.continuation(w),release:true}
        flow.pendingPlan(sid,action.only)
      }
      return result
    })
    this.errors.delete(sid)
    await this.after(action,afterCommit)
    return result
  }
}
