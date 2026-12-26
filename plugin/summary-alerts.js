import {field,need} from './store.js'

const stale='汇总状态或负责人已变化，请在原会话刷新后重试'

// Keep only operational diagnostics. Never persist a task, worker output,
// provider error, or a second copy of the notice. The outbox still owns
// admission, approvals, retries and terminal states.
export class SummaryAlerts{
  constructor(dispatch){
    this.dispatch=dispatch
    this.db=dispatch.db
    this.db.db.exec(`CREATE TABLE IF NOT EXISTS group_dispatch_issues(
      run TEXT PRIMARY KEY REFERENCES group_dispatches(run) ON DELETE CASCADE,
      batch TEXT NOT NULL,code TEXT NOT NULL,reason TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS group_dispatch_issue_batch ON group_dispatch_issues(batch);
      CREATE TRIGGER IF NOT EXISTS clear_dispatch_issue AFTER UPDATE OF state,message ON group_dispatches
        BEGIN DELETE FROM group_dispatch_issues WHERE run=NEW.run; END;`)
  }
  record(batch,code,reason){
    if(!batch.length)return
    for(const {run} of batch)this.db.sql('INSERT OR REPLACE INTO group_dispatch_issues VALUES(?,?,?,?)',
      run,batch[0].run,code,reason)
  }
  read(sid,binding,team,projects){
    const rows=this.db.all(`SELECT i.*,d.anchor,d.state FROM group_dispatch_issues i
      JOIN group_dispatches d ON d.run=i.run JOIN team_session_runs s ON s.run=d.run AND s.session=d.session
      JOIN group_jobs j ON j.run=d.run AND j.session=d.session AND j.anchor=d.anchor AND j.parent IS NULL
      JOIN threads t ON t.id=s.thread AND t.run=d.run AND t.owner=s.team
      WHERE d.session=? AND d.binding=? AND s.team=? AND s.kind='group' AND d.state IN ('pending','sent','failed')
      ORDER BY s.rowid DESC`,sid,binding,team)
    const groups=new Map()
    let ready
    for(const {batch,run,anchor,code,reason,state} of rows){
      const retryable=state!=='failed'
      if(retryable){
        ready??=new Set(this.dispatch.pending(sid,true).flat().map(r=>r.run))
        if(!ready.has(run))continue
      }
      const project=projects?.get(run)
      if(project)project.dispatchIssue={code,reason,retryable}
      if(!groups.has(batch))groups.set(batch,{run:batch,anchor,code,reason,retryable,count:0})
      groups.get(batch).count++
    }
    return [...groups.values()]
  }
  recheckBudget(id=null){
    if(this.dispatch.stopped)return
    for(const {session} of this.db.all(`SELECT DISTINCT d.session FROM group_dispatch_issues i
      JOIN group_dispatches d ON d.run=i.run JOIN team_session_runs s ON s.run=d.run
      JOIN group_jobs j ON j.run=d.run WHERE i.code='budget' AND d.state IN ('pending','sent')
      AND (? IS NULL OR s.team=? OR j.sender=?)`,id,id,id))this.dispatch.wake(session)
  }
  async act(p){
    const {dispatch,db}=this,{room,group}=dispatch
    const sid=field(p.session,128),binding=field(p.bindingId,128),team=field(p.team,50),run=field(p.run,128)
    need(!p.op||p.op==='wake'||p.op==='dismiss',stale)
    const source=await room.workspace.checkSource(sid)
    need(source.kind==='team'&&source.team===team&&source.bindingId===binding,stale)
    const {session}=await room.sessions.check(sid,team)
    const check=()=>{
      const current=group.current(sid,binding)
      need(!dispatch.stopped&&current.team===team&&current.leader===p.leader&&
        room.sessions.current(room.sessions.binding(sid),session),stale)
      return this.read(sid,binding,team)
    }
    const alert=check().find(row=>row.run===run)
    need(alert&&alert.retryable===(p.op!=='dismiss'),stale)
    if(p.op==='dismiss'){
      // An immutable first run identifies exactly one failed batch, even
      // when a newer dispatch has the same human request as its anchor.
      db.tx(()=>{
        const result=db.sql(`DELETE FROM group_dispatch_issues WHERE batch=? AND run IN (
          SELECT d.run FROM group_dispatches d JOIN team_session_runs s ON s.run=d.run AND s.session=d.session
          WHERE d.session=? AND d.binding=? AND s.team=? AND d.state='failed')`,run,sid,binding,team)
        need(result.changes===alert.count,stale)
      })
    }else await dispatch.wake(sid)
    return {ok:true,summaryAlerts:check()}
  }
}
