import {field,need} from './store.js'

const stale='原群聊、分工或消息已变化，请刷新后重新查看执行日志。'

// A replacement, nested call or plan step can outlive the message that
// initiated it. Check just its lineage, never rebuild a session snapshot
// or fetch branch transcripts when opening a page.
function checkSources(db,sid,team,binding,run){
  const sources=new Set([run])
  for(const id of sources){
    const row=db.get(`SELECT g.parent,g.anchor,r.previousRun,p.root,w.anchor workflowAnchor,q.source,
        coalesce(json_extract(ref.data,'$.run'),progress.run) referencedRun
      FROM team_session_runs s
      LEFT JOIN group_jobs g ON g.run=s.run AND g.session=s.session
      LEFT JOIN group_dispatches d ON d.run=s.run
      LEFT JOIN group_replacements r ON r.run=s.run
      LEFT JOIN group_references q ON q.run=s.run
      LEFT JOIN messages ref ON ref.seq=CAST(substr(q.source,3) AS INTEGER) AND q.source='m:'||ref.seq
      LEFT JOIN group_progress progress ON progress.rowid=CAST(substr(q.source,3) AS INTEGER) AND q.source='p:'||progress.rowid
      LEFT JOIN group_steps p ON p.run=s.run LEFT JOIN group_plans plan ON plan.root=p.root
      LEFT JOIN group_workflow_runs n ON n.run=s.run LEFT JOIN group_workflows w ON w.id=n.workflow
      WHERE s.run=? AND s.session=? AND s.team=?
        AND (d.run IS NULL OR d.session=s.session AND d.binding=? AND d.anchor=g.anchor)
        AND (q.run IS NULL OR q.session=s.session)
        AND (p.run IS NULL OR plan.session=s.session AND plan.team=s.team AND plan.binding=?)
        AND (n.run IS NULL OR w.session=s.session AND w.team=s.team AND w.binding=?)
        AND EXISTS(SELECT 1 FROM messages m WHERE m.thread=s.thread AND json_extract(m.data,'$.run')=s.run
          AND json_extract(m.data,'$.kind')='user' AND json_extract(m.data,'$.mailId') IS NULL)
        AND NOT EXISTS(SELECT 1 FROM messages m JOIN group_marks k ON k.session=s.session AND k.item='m:'||m.seq
          WHERE m.thread=s.thread AND json_extract(m.data,'$.run')=s.run AND json_extract(k.data,'$.deleted')=1
          AND json_extract(m.data,'$.kind') IN ('user','reply') AND json_extract(m.data,'$.mailId') IS NULL)
        AND NOT EXISTS(SELECT 1 FROM group_marks k WHERE k.session=s.session
          AND k.item IN (g.anchor,w.anchor,q.source) AND json_extract(k.data,'$.deleted')=1)`,
      id,sid,team,binding,binding,binding)
    need(row,stale)
    for(const parent of [row.parent,row.previousRun,row.root,row.referencedRun])if(parent)sources.add(parent)
    for(const key of [row.anchor,row.workflowAnchor])if(key?.startsWith('r:'))sources.add(key.slice(2))
  }
}

// Owner Web API only. Re-authorize after all asynchronous checks, even
// when the caller already holds a cursor issued by a previous request.
export async function groupExecutionLog(group,p){
  const {room,control,monitor}=group
  const sid=field(p.session,128),run=field(p.run,128),thread=field(p.thread,50)
  const source=await room.workspace.checkSource(sid)
  need(source.kind==='team'&&source.bindingId===p.bindingId&&source.team===p.team,stale)
  const {session}=await room.sessions.check(sid,p.team)
  const root=group.current(sid,p.bindingId)
  need(!monitor.stop.signal.aborted&&root.team===p.team&&room.sessions.current(room.sessions.binding(sid),session),stale)
  const row=control.row(sid,run)
  need(row&&row.team===p.team&&row.thread===thread,stale)
  checkSources(group.db,sid,p.team,p.bindingId,run)
  return monitor.log.page(run,p.before)
}
