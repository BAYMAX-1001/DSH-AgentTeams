import {need} from './store.js'

// Keep all unfinished delegations, including older parallel turns. When idle
// only show the last assignment and its siblings, never a prior failed run.
// Do not read transcripts, tools, prompts or snapshots of historical jobs.
const runs=`WITH work AS MATERIALIZED (
  SELECT s.rowid seq,s.run,s.member,t.status,d.state dispatch,
    coalesce(w.anchor,g.anchor,'r:'||p.root,'r:'||s.run) anchor,
    t.status IN ('queued','running','recovering','approval') live
  FROM team_session_runs s
  JOIN threads t ON t.id=s.thread AND t.run=s.run AND t.owner=s.team
  JOIN jobs j ON j.run=s.run AND j.thread=s.thread AND j.origin IS NULL
  LEFT JOIN group_jobs g ON g.run=s.run AND g.session=s.session
  LEFT JOIN group_dispatches d ON d.run=s.run AND d.session=s.session
  LEFT JOIN group_steps p ON p.run=s.run
  LEFT JOIN group_workflow_runs wr ON wr.run=s.run
  LEFT JOIN group_workflows w ON w.id=wr.workflow AND w.session=s.session
  WHERE s.session=? AND s.team=? AND (s.kind='mention' OR s.kind='group' AND g.run IS NOT NULL)
    AND coalesce(wr.current,1)=1 AND coalesce(p.current,1)=1 AND coalesce(p.skipped,0)=0
    AND NOT EXISTS(SELECT 1 FROM group_replacements WHERE previousRun=s.run)
), open AS (
  SELECT anchor FROM work WHERE live OR dispatch IN ('pending','sent')
)
SELECT a.*,p.name,c.stopped,
  json_extract(l.data,'$.warning') warning,json_extract(l.data,'$.expired') expired,
  json_extract(l.data,'$.resuming') resuming,json_extract(sample.data,'$.pending.phase') retry
FROM work a LEFT JOIN profiles p ON p.id=a.member
LEFT JOIN group_controls c ON c.run=a.run
LEFT JOIN group_execution_logs l ON l.run=a.run AND a.status='running'
LEFT JOIN group_samples sample ON sample.run=a.run AND sample.request=l.request
WHERE a.anchor IN (SELECT anchor FROM open) OR
  (NOT EXISTS(SELECT 1 FROM open) AND a.anchor=(SELECT anchor FROM work ORDER BY seq DESC LIMIT 1))
ORDER BY a.seq DESC`

const plans=`SELECT w.anchor,json_array_length(w.draft) draft,w.state,h.mode,
  json_array_length(w.tasks)-(SELECT count(*) FROM group_workflow_runs wr WHERE wr.workflow=w.id AND wr.current=1) remaining
  FROM group_workflows w LEFT JOIN group_holds h ON h.session=w.session AND h.anchor=w.anchor
  WHERE w.session=? AND w.team=? AND w.state!='discarded' AND (w.state='active' OR w.draft!='[]')`

const order=['approval','alert','running','summary','paused','waiting','failed','stopped','done']
function memberState(r){
  if(r.status==='approval')return ['approval','待审批']
  if(r.stopped||r.status==='cancelled')return ['stopped',r.live?'正在停止':'已停止']
  if(r.paused)return ['paused','已暂停后续步骤']
  if(r.status==='queued')return ['waiting','排队中']
  if(r.status==='recovering'||r.resuming)return ['alert','正在恢复']
  if(r.status==='running'){
    if(r.expired)return ['alert','已超时，正在收尾']
    if(r.warning)return ['alert','已达时限的 '+r.warning+'%']
    if(r.retry)return ['alert','等待重试']
    return ['running','执行中']
  }
  if(r.status==='done')return ['done','已交付']
  if(r.status==='rejected')return ['stopped','审批被拒绝']
  return ['failed',r.status==='interrupted'?'执行中断':'执行失败']
}

export function summarizeActivity(rows,workflows,leader){
  const items=[]
  const add=(name,state,detail)=>items.push({name,state,detail})
  const active=new Set(rows.filter(r=>r.live).map(r=>r.anchor))
  const ready=rows.filter(r=>['pending','sent'].includes(r.dispatch)&&!r.live&&!r.stopped&&!active.has(r.anchor))
  const pending=ready.some(r=>!r.held)
  const failed=rows.some(r=>r.dispatch==='failed')
  if(leader==='summary'||pending)add('负责人','summary',leader==='summary'?'正在汇总结果':'等待汇总回执')
  else if(leader==='running')add('负责人','running','正在处理')
  if(ready.some(r=>r.held))add('负责人','paused','已暂停汇总')
  if(failed)add('负责人','failed','汇总失败')
  for(const r of rows)add(r.name||'团队成员',...memberState(r))
  for(const w of workflows){
    if(w.draft)add('多步计划','approval',w.draft+' 步待确认')
    if(w.state!=='active'||w.mode==='halt')continue
    if(w.mode==='hold')add('多步计划','paused','已暂停后续步骤')
    else if(w.remaining>0&&!rows.some(r=>r.anchor===w.anchor&&!r.live&&r.status!=='done'))
      add('多步计划','waiting',w.remaining+' 步等待执行')
  }
  if(!items.length)return
  items.sort((a,b)=>order.indexOf(a.state)-order.indexOf(b.state))
  const state=items[0].state
  return {state,count:items.filter(i=>i.state===state).length,total:items.length,
    done:items.filter(i=>i.state==='done').length,items:items.slice(0,8)}
}

export function sessionActivity(room,sessions){
  need(Array.isArray(sessions)&&sessions.length<=80&&sessions.every(s=>typeof s==='string'&&s.length>0&&s.length<=128),'会话列表无效')
  const entries=[]
  if(!sessions.length||room.closing)return {entries}
  const {db,group}=room
  const routes=db.all("SELECT session FROM conversation_routes WHERE kind='team' AND state='ready' AND session IN ("+
    sessions.map(()=>'?').join(',')+')',...sessions)
  for(const {session} of routes){
    let route
    try{route=group.current(session)}catch{continue}
    const rows=db.all(runs,session,route.team)
    for(const row of rows){
      if(row.live){
        const flags=group.control.flags(session,row.run)
        const hold=group.control.work.flags(session,row.run)
        row.stopped=flags.stopped||hold?.stopped
        row.paused=flags.paused||hold?.paused
      }else if(row.dispatch==='pending')row.held=group.control.isWorkPaused(session,row.anchor)
    }
    const agent=room.ctx.agents?.get?.(session)
    const leader=agent?.status==='running'?(group.dispatch.summarizing(agent.session)?'summary':'running'):null
    const summary=summarizeActivity(rows,db.all(plans,session,route.team),leader)
    if(summary)entries.push({session,...summary})
  }
  return {entries}
}
