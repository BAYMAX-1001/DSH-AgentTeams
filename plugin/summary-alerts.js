import {field,need} from './store.js'
import {createHash} from 'node:crypto'

const stale='汇总状态或负责人已变化，请在原会话刷新后重试'

// Keep only operational diagnostics. Never persist a task, worker output,
// provider error, or a second copy of the notice. The outbox still owns
// admission, approvals, retries and terminal states.
export class SummaryAlerts{
  constructor(dispatch){
    this.dispatch=dispatch
    this.db=dispatch.db
    this.resolving=new Set()
    this.db.db.exec(`CREATE TABLE IF NOT EXISTS group_dispatch_issues(
      run TEXT PRIMARY KEY REFERENCES group_dispatches(run) ON DELETE CASCADE,
      batch TEXT NOT NULL,code TEXT NOT NULL,reason TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS group_dispatch_issue_batch ON group_dispatch_issues(batch);
      CREATE TABLE IF NOT EXISTS group_summary_choices(
        run TEXT PRIMARY KEY REFERENCES group_dispatches(run) ON DELETE CASCADE,version TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS group_summary_history(
        run TEXT NOT NULL REFERENCES group_dispatches(run) ON DELETE CASCADE,message TEXT NOT NULL,PRIMARY KEY(run,message));
      CREATE TRIGGER IF NOT EXISTS clear_summary_choice AFTER UPDATE OF state,message ON group_dispatches
        BEGIN DELETE FROM group_summary_choices WHERE run=NEW.run; END;
      CREATE TRIGGER IF NOT EXISTS clear_dispatch_issue AFTER UPDATE OF state,message ON group_dispatches
        BEGIN DELETE FROM group_dispatch_issues WHERE run=NEW.run; END;`)
  }
  // Only settle the reminder for the exact reply, request and deliveries.
  // Keep summaryGap for the acceptance and completion checks.
  summaries(data){
    const gaps=data.projects.filter(p=>p.summaryGap&&p.dispatchState==='done'&&!p.workflow)
    if(!gaps.length)return
    const byKey=new Map(),answers=new Map(),extras=new Map(),runs=new Map()
    for(const m of data.group){
      byKey.set(m.key,m)
      if(m.replyTo&&m.key.startsWith('a:')&&!m.deleted&&m.text?.trim())answers.set(m.replyTo,m)
      const key=m.followup?.anchor
      if(key&&m.mine){
        if(!extras.has(key))extras.set(key,[])
        extras.get(key).push([m.key,m.version,m.followup.state,m.edited,m.deleted])
      }
    }
    for(const p of data.projects){
      if(!p.dispatchState||p.parent||!p.anchor||p.receipt?.nextRun||p.receipt?.state==='replaced')continue
      if(!runs.has(p.anchor))runs.set(p.anchor,[])
      runs.get(p.anchor).push(p)
    }
    const truncated=/截断|截短|仅读[取到]|只读[取到]了?前|未读[完到]|truncat(?:ed|ion)/iu
    for(const p of gaps){
      const jobs=runs.get(p.anchor),answer=answers.get(p.anchor),input=byKey.get(p.anchor)
      if(!jobs?.includes(p)||!answer||answer.edited||!input?.mine||input.deleted||input.edited||
        jobs.some(j=>j.status!=='done'||j.dispatchState!=='done'||j.sender!==data.leader||!j.receipt?.accepted||
          j.receipt.state!=='done'||j.receipt.paused||j.execution?.task===null))continue
      const replies=jobs.map(j=>byKey.get('m:'+j.receipt.replySeq))
      if(replies.some((m,i)=>!m||typeof m.text!=='string'||m.deleted||m.edited||
        m.run!==jobs[i].run||m.thread!==jobs[i].thread||m.agent!==jobs[i].member))continue
      const hash=createHash('sha256').update(JSON.stringify([data.sessionId,data.bindingId,data.team,data.leader,
        p.run,p.anchor,p.summaryGap,input.version,answer.key,answer.version,answer.text,extras.get(p.anchor),
        jobs.map((j,i)=>[j.run,j.thread,j.member,j.receipt.version,replies[i].key,replies[i].version,replies[i].text.length])]))
      for(const reply of replies)hash.update(reply.text)
      const version=hash.digest('hex')
      if(this.db.get('SELECT version FROM group_summary_choices WHERE run=?',p.run)?.version===version){
        p.summaryAdopted=true
        p.summaryReview=true
      }else p.summaryChoice={version,runs:jobs.map(j=>j.run),
        reread:truncated.test(p.summaryGap)||truncated.test(answer.text)||replies.some(m=>truncated.test(m.text))}
    }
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
    const choice=['adopt','summary','reread'].includes(p.op)
    need(!p.op||p.op==='wake'||p.op==='dismiss'||choice&&p.confirmed===true,stale)
    const source=await room.workspace.checkSource(sid)
    need(source.kind==='team'&&source.team===team&&source.bindingId===binding,stale)
    const {session}=await room.sessions.check(sid,team)
    const check=()=>{
      const current=group.current(sid,binding)
      need(!dispatch.stopped&&current.team===team&&current.leader===p.leader&&
        room.sessions.current(room.sessions.binding(sid),session),stale)
      return this.read(sid,binding,team)
    }
    if(choice){
      const validate=async()=>{
        const data=await room.sessionInfo(sid)
        check()
        const project=data.projects?.find(j=>j.run===run)
        const ticket=project?.summaryChoice
        need(data.canPost&&data.team===team&&data.bindingId===binding&&data.leader===p.leader&&ticket&&
          ticket.version===p.version&&(p.op!=='reread'||ticket.reread),stale)
        return {anchor:project.anchor,gap:project.summaryGap,runs:ticket.runs,reread:p.op==='reread'}
      }
      need(!this.resolving.has(sid),'正在处理本会话的汇总，请稍后再试')
      this.resolving.add(sid)
      try{
        if(p.op==='adopt'){
          await validate()
          db.sql('INSERT OR REPLACE INTO group_summary_choices VALUES(?,?)',run,p.version)
        }else need(await dispatch.drain(sid,validate),'负责人正在处理其他请求或汇总已变化，请稍后再试')
        return {ok:true}
      }finally{this.resolving.delete(sid)}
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
