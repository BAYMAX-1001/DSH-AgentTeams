import {createHash} from 'node:crypto'
import {need,field} from './store.js'
import {audit} from './policy.js'

const changed='本次分工已变化，请刷新后核对成员和进度'
const ops={hold:'暂停本次分工',release:'继续本次分工',wake:'单独继续',halt:'停止本次分工'}
const active=new Set(['running','approval','queued'])
const fingerprint=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex')

// A reply can extend the visible tree but is a new user request. Controls
// follow the original dispatch id, not the rendering or a team-wide flag.
export class GroupWork{
  constructor(control){
    this.control=control
    this.db=control.db
    this.room=control.room
    this.db.db.exec(`CREATE TABLE IF NOT EXISTS group_holds(
      session TEXT, anchor TEXT, revision INTEGER NOT NULL, mode TEXT NOT NULL, released TEXT NOT NULL,
      PRIMARY KEY(session,anchor))`)
  }
  key(session,run){
    const planned=this.room.group?.workflow?.step(run)
    if(planned?.session===session)return planned.anchor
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
    return this.db.get('SELECT revision,mode,released FROM group_holds WHERE session=? AND anchor=?',session,anchor)
  }
  flags(session,run){
    const anchor=this.key(session,run)
    const row=anchor&&this.state(session,anchor)
    if(!row||row.mode==='release')return null
    return {stopped:row.mode==='halt',paused:row.mode==='hold'&&!JSON.parse(row.released).includes(run),revision:row.revision}
  }
  rows(session,team){
    const groups=new Map()
    for(const r of this.db.all(`SELECT s.run,s.member,s.thread,t.status,c.revision,c.stopped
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
      for(const w of this.db.all("SELECT anchor FROM group_workflows WHERE session=? AND team=? AND state='active'",session,team))
        if(!groups.has(w.anchor))groups.set(w.anchor,[])
    }
    return groups
  }
  info(session,anchor,rows){
    const hold=this.state(session,anchor)
    const running=rows.filter(r=>active.has(r.status)&&!r.stopped)
    const released=JSON.parse(hold?.released||'[]')
    const workflow=this.room.group.workflow&&this.db.get("SELECT id,version FROM group_workflows WHERE session=? AND anchor=? AND state='active'",session,anchor)
    return {anchor,mode:hold?.mode||'release',count:running.length,workflow:!!workflow,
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
  }
  async act(p){
    const sid=field(p.session,128),key=field(p.anchor,256)
    need(Object.hasOwn(ops,p.op)&&p.confirmed===true,changed)
    const {room,db,control}=this
    const source=await room.workspace.checkSource(sid)
    need(source?.kind==='team'&&source.bindingId===p.bindingId&&source.team===p.team,changed)
    const {session}=await room.sessions.check(sid,p.team)
    const abort=[],runs=[]
    const result=db.tx(()=>{
      need(room.group.current(sid,p.bindingId).team===p.team&&room.sessions.current(room.sessions.binding(sid),session),changed)
      const rows=this.rows(sid,p.team).get(key)
      need(rows,changed)
      const info=this.info(sid,key,rows)
      need(info.version===p.version,changed)
      let released=[]
      const mode=p.op==='wake'?'hold':p.op
      if(p.op==='wake'){
        need(info.mode==='hold'&&info.runs.includes(p.run)&&!info.released.includes(p.run),changed)
        released=[...info.released,p.run]
      }else if(p.op==='release')need(info.mode!=='release',changed)
      else need((info.count>0||info.workflow)&&info.mode!=='halt'&&(mode==='halt'||info.mode==='release'||info.released.length),changed)
      db.sql(`INSERT INTO group_holds VALUES(?,?,1,?,?)
        ON CONFLICT(session,anchor) DO UPDATE SET revision=revision+1,mode=excluded.mode,released=excluded.released`,
        sid,key,mode,JSON.stringify(released))
      if(mode==='halt')db.sql("UPDATE group_mail SET status='cancelled' WHERE session=? AND anchor=? AND status='queued'",sid,key)
      for(const {thread,run,status} of rows){
        if(!info.runs.includes(run)||p.op==='wake'&&p.run!==run)continue
        const row=control.row(sid,run)
        need(row?.team===p.team&&row.thread===thread,changed)
        runs.push(run)
        if(mode==='halt'){
          const job=room.flow.active.get(thread)
          if(status==='running'){need(job,changed);abort.push(job.controller)}
          if(status==='approval'){
            db.sql("INSERT INTO decisions VALUES(?,?,?,?)",run,JSON.parse(row.waiting).slot,'reject','本次分工已停止')
            db.sql("UPDATE jobs SET waiting=NULL WHERE run=?",run)
          }
          if(status!=='running')db.sql("UPDATE threads SET status='cancelled',updated=?,pid=NULL WHERE id=? AND run=?",Date.now(),thread,run)
          db.sql(`INSERT INTO group_controls(run,stopped) VALUES(?,1) ON CONFLICT(run)
            DO UPDATE SET revision=revision+1,paused=0,stopped=1`,run)
          db.sql("UPDATE group_notes SET status='cancelled' WHERE run=? AND status='queued'",run)
        }
        audit(db,thread,'用户',ops[p.op],run)
      }
      return {anchor:key,mode,affected:runs.length}
    })
    for(const controller of abort)controller.abort()
    for(const wake of [...control.waiters])wake()
    for(const run of runs)room.group.plan.settle(run)
    room.group.dispatch?.wake(sid)
    await room.group.workflow?.wake(sid)
    return result
  }
}
