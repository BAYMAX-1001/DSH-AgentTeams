import {answeredSQL} from './prompt-replies.js'
import {createHash} from 'node:crypto'
import {setImmediate as yieldRead} from 'node:timers/promises'
import {field,need} from './store.js'
import {leaderInbox80} from './inbox-model.js'
import {taskSnapshot} from './task-snapshot.js'
import {nativeReviewState} from './native-plan-review.js'
import {pollVersions} from './poll-version.js'
import {sidebarHints,closeHints} from './sidebar-hints.js'

// A user label is independent of receipts, approvals and scheduler state.
// Recheck the live binding under the write lock after reading the host header.
export async function setSessionProgress(room,p){
  const sid=field(p.session,128),team=field(p.team,50),bindingId=field(p.bindingId,128)
  const {progress}=p
  need(['auto','ongoing','paused','done'].includes(progress),'请选择有效的主任务状态。')
  const {session}=await room.sessions.check(sid,team)
  return room.db.tx(()=>{
    const root=room.group.current(sid,bindingId)
    need(root.team===team&&room.sessions.current(room.sessions.binding(sid),session),'团队会话已变更，请刷新后再标记。')
    if(progress==='auto')room.db.sql('DELETE FROM team_session_progress WHERE session=? AND binding=? AND team=?',
      sid,bindingId,team)
    else room.db.sql(`INSERT INTO team_session_progress(session,binding,team,progress) VALUES(?,?,?,?)
      ON CONFLICT(session,binding,team) DO UPDATE SET progress=excluded.progress WHERE progress<>excluded.progress`,
      sid,bindingId,team,progress)
    return {session:sid,team,bindingId,manualProgress:progress}
  })
}

// Retain only the badge counts and a metadata revision. Never expose task
// text or archive keys to the sidebar. The normal room snapshot primes this
// cache even when the right hand panel is closed.
const byRoom=new WeakMap()
// Keep enough compact entries for multiple disjoint 80-row viewports.
// History pages, event payloads and leases never enter this cache.
const maxBadges=1024
// Reuse only a completed plan badge. Its key is the existing, bounded inbox
// entry, so replacing the feed also drops the old calculation. Relevant
// writes, external commits and a live leader invalidate this path.
const completedPlans=new WeakMap()
const activityCache=room=>{
  if(!byRoom.has(room))byRoom.set(room,new Map())
  return byRoom.get(room)
}
const activeStatus=status=>['running','approval','recovering'].includes(status)
export function pendingActivity(data){
  // Mirror the identity portion of teamRounds37. No chat rendering, excerpts
  // or inferred ownership are needed for the shared inbox projection.
  const messages=new Map(),runs=new Map(),rounds=new Map()
  for(const p of data.projects)runs.set(p.run,runs.has(p.run)?null:p)
  for(const m of data.group){
    messages.set(m.key,messages.has(m.key)?null:m)
    const key=m.key?.startsWith('u:')?m.key:m.mine&&m.kind==='user'&&m.run&&m.anchor==='r:'+m.run?m.anchor:null
    if(key&&!rounds.has(key))rounds.set(key,{anchor:key,prompt:m})
  }
  const {pending}=leaderInbox80(data,{messages,runs,rounds},activeStatus)
  const decisions=new Set((data.workflows||[]).filter(w=>w.focus?.following&&!w.held&&
    w.turns?.some(t=>t.phase===w.focus.phase&&t.decision)).map(w=>w.id))
  const choices=pending.flatMap(card=>card.choices||[])
  const kinds=new Set()
  if(choices.length)kinds.add('decision')
  for(const card of pending){
    if(card.ready)kinds.add('review')
    for(const row of card.rows){
      if(!row.attention)continue
      const p=row.p
      kinds.add(p.status==='approval'?'approval':p.execution?.leaderReview?.action==='ask'&&!p.execution.leaderReview.answered?'input':
        row.alert?'alert':p.dispatchState==='failed'||['failed','interrupted','rejected'].includes(p.status)?'failed':'attention')
    }
    for(const {plan,reason,todo} of card.plans){
      if(!reason)continue
      const f=plan.focus
      kinds.add(todo?badgeKind(todo.kind):plan.draft?.length?'approval':decisions.has(plan.id)?'decision':f?.ready&&f.notice!=='已归档'?
        !f.accepted?'review':plan.state==='done'&&!f.returning&&!f.next?.length?'archive':'advance':'attention')
    }
    if(card.follow.length)kinds.add('attention')
  }
  const checks=data.workflows?.filter(w=>w.progress?.blocked&&!w.held&&w.focus?.notice!=='已归档'&&
    !w.focus?.ready).map(w=>w.id)
  return {pending:pending.length,...decisions.size&&{decision:true},...choices.length&&{requirements:choices.length},
    ...checks?.length&&{checks},
    kind:kinds.size===1?[...kinds][0]:'attention'}
}

// All fields come from the plugin's indices. Changes to another room or to
// elapsed-time counters must not force the loading of historical messages.
const revisionSQL=`SELECT
  (SELECT max(rowid) FROM group_prompt_replies WHERE session=?1 AND binding=?3) replies,
  (SELECT json_group_array(json_array(s.run,t.status,t.updated,c.revision,d.state,v.action,v.nextRun,
     st.seq,st.state,receipt.sent,receipt.accepted,
     CASE WHEN d.state='done' THEN (SELECT version FROM group_summary_choices WHERE run=s.run) END,
     (SELECT max(version) FROM group_verdicts WHERE run=s.run)))
     FROM team_session_runs s JOIN threads t ON t.id=s.thread AND t.run=s.run
     LEFT JOIN stages st ON st.run=s.run AND st.agent=s.member
       AND st.seq=(SELECT max(seq) FROM stages WHERE run=s.run AND agent=s.member)
     LEFT JOIN group_deliveries receipt ON receipt.run=s.run AND receipt.request=st.request
     LEFT JOIN group_controls c ON c.run=s.run LEFT JOIN group_dispatches d ON d.run=s.run
     LEFT JOIN group_leader_reviews v ON v.run=s.run
     WHERE s.session=?1 AND s.team=?2) runs,
  (SELECT json_group_array(json_array(w.id,w.state,w.version,f.revision,
     (SELECT max(rowid) FROM group_workflow_wait WHERE workflow=w.id),
     (SELECT max(seq) FROM group_stage_changes WHERE workflow=w.id),
     (SELECT count(*) FROM group_change_reviews WHERE workflow=w.id AND state='kept')))
     FROM group_workflows w LEFT JOIN group_workflow_focus f ON f.workflow=w.id
     WHERE w.session=?1 AND w.binding=?3 AND w.team=?2) plans,
  (SELECT json_group_array(q.rowid) FROM group_step_questions q
     WHERE q.session=?1 AND q.binding=?3 AND q.team=?2 AND q.needsReview=1) changes,
  (SELECT json_group_array(q.receipt) FROM group_requirement_choices q
     WHERE q.session=?1 AND q.binding=?3 AND q.team=?2) choices,
  (SELECT sum(revision) FROM group_user_acceptance WHERE session=?1 AND binding=?3 AND team=?2) accepted,
  (SELECT sum(version) FROM group_marks WHERE session=?1) marks,
  (SELECT sum(revision) FROM group_holds WHERE session=?1) holds,
  (SELECT max(updatedAt) FROM group_intents WHERE session=?1 AND binding=?3) intent,
  (SELECT json_group_array(json_array(e.run,e.id))
     FROM team_session_runs s JOIN workspace_tool_events e ON e.run=s.run
     WHERE s.session=?1 AND s.team=?2 AND s.kind='group' AND e.ended IS NULL) outstanding,
  (SELECT json_group_array(json_array(state,nextRun)) FROM group_addenda WHERE session=?1 AND binding=?3) follow`
function revision(room,session,team,binding){
  const row=room.db.get(revisionSQL,{'?1':session,'?2':team,'?3':binding})
  return createHash('sha256').update(JSON.stringify([team,binding,row])).digest('hex')
}
export function activityRevision(room,data){
  if(data?.kind==='team'&&data.active&&data.canPost&&data.bindingId)
    return revision(room,data.sessionId,data.team,data.bindingId)
}
export function rememberActivity(room,data,stamp,events){
  if(!data?.canPost||!data.group||data.kind!=='team'||!data.bindingId||!data.active)return
  const {sessionId,team,bindingId}=data
  const current=revision(room,sessionId,team,bindingId)
  if(stamp!==current)return
  const cache=activityCache(room)
  if(cache.size>=maxBadges&&!cache.has(sessionId))cache.delete(cache.keys().next().value)
  const plans=new Map(),hidden=new Set()
  for(const w of data.workflows||[]){
    if(!w.snapshot||w.archived||w.snapshot.state==='done')continue
    plans.set(w.id,planBadge(w.snapshot))
  }
  const failures=new Set(),archived=new Set()
  let after=0
  for(const p of data.projects){
    const key=p.anchor||'r:'+p.run
    if(p.workflow||!data.inboxArchive?.[key]?.archived)continue
    archived.add(p.run)
    after=Math.max(after,p.created,p.updated)
    if(p.status!=='done'||p.dispatchState==='failed'||p.receipt?.state==='unconfirmed')failures.add(key)
  }
  // Archive an entire question's reminder. Neither its failure nor a
  // successful sibling should become a new session result.
  for(const p of data.projects)if(!p.workflow&&failures.has(p.anchor||'r:'+p.run))hidden.add(p.run)
  cache.set(sessionId,{stamp:current,...pendingActivity(data),plans,hidden,archived,after})
  // Reuse the feed already read on a cold sidebar lookup. Retain no events.
  if(archived.size&&events&&!room.ctx.agents?.get?.(sessionId))
    rememberTurn(room,sessionId,stamp,terminalTurn(events,{after}))
}

// Keep all unfinished delegations, including older parallel turns. When idle
// only show the last assignment and its siblings, never a prior failed run.
// Do not read transcripts, tools, prompts or snapshots of historical jobs.
const runs=`WITH work AS MATERIALIZED (
  SELECT s.rowid seq,s.run,s.member,t.status,d.state dispatch,wr.workflow,p.run IS NOT NULL legacyStep,
    coalesce(w.anchor,g.anchor,'r:'||p.root,'r:'||s.run) anchor,
    t.status IN ('queued','running','recovering','approval') live
  FROM team_session_runs s
  JOIN threads t ON t.id=s.thread AND t.run=s.run AND t.owner=s.team
  JOIN jobs j ON j.run=s.run AND j.thread=s.thread AND j.origin IS NULL
  LEFT JOIN group_jobs g ON g.run=s.run AND g.session=s.session
  LEFT JOIN group_dispatches d ON d.run=s.run AND d.session=s.session AND d.binding=?3
  LEFT JOIN group_steps p ON p.run=s.run
  LEFT JOIN group_workflow_runs wr ON wr.run=s.run
  LEFT JOIN group_workflows w ON w.id=wr.workflow AND w.session=s.session AND w.team=s.team AND w.binding=?3
  WHERE s.session=?1 AND s.team=?2 AND (s.kind='mention' OR s.kind='group' AND g.run IS NOT NULL)
    AND (wr.workflow IS NULL OR w.state!='discarded')
    AND coalesce(wr.current,1)=1 AND coalesce(p.current,1)=1 AND coalesce(p.skipped,0)=0
    AND NOT EXISTS(SELECT 1 FROM group_replacements WHERE previousRun=s.run)
), open AS (
  SELECT anchor FROM work WHERE live OR dispatch IN ('pending','sent')
)
SELECT a.*,p.name,c.stopped,
  EXISTS(SELECT 1 FROM group_leader_reviews rev WHERE rev.run=a.run AND rev.action='ask' AND rev.nextRun IS NULL
    AND NOT ${answeredSQL('?1','?3','rev.run','rev.fingerprint')}) needsInput,
  json_extract(l.data,'$.warning') warning,json_extract(l.data,'$.expired') expired,
  CASE WHEN a.status='running' AND receipt.accepted IS NULL THEN 1
    WHEN a.status='done' AND receipt.sent IS NOT NULL AND receipt.accepted IS NULL THEN 1 ELSE 0 END unconfirmed,
  json_extract(l.data,'$.waiting')='等待模型响应' AND json_extract(l.data,'$.tools')='{}' modelWait,
  json_extract(l.data,'$.resuming') resuming,json_extract(sample.data,'$.pending.phase') retry
FROM work a LEFT JOIN profiles p ON p.id=a.member
LEFT JOIN group_controls c ON c.run=a.run
LEFT JOIN group_deliveries receipt ON receipt.run=a.run AND receipt.request=(
  SELECT s.request FROM stages s WHERE s.run=a.run AND s.agent=a.member ORDER BY s.seq DESC LIMIT 1)
LEFT JOIN group_execution_logs l ON l.run=a.run AND a.status='running'
LEFT JOIN group_samples sample ON sample.run=a.run AND sample.request=l.request
WHERE a.anchor IN (SELECT anchor FROM open) OR
  (NOT EXISTS(SELECT 1 FROM open) AND a.anchor=(SELECT anchor FROM work ORDER BY seq DESC LIMIT 1))
ORDER BY a.seq DESC`

// Cold plan lists need only the current attempt and the gates. No transcript,
// file, prompt, old verdict or historical version is opened by this query.
const plans=`SELECT w.id,w.anchor,w.version,json_array_length(w.draft) draft,w.state,h.mode,
  f.phase,f.following,f.accepted IS NOT NULL accepted,f.notice='已归档' focusArchived,
  (SELECT json_extract(p.policy,'$.stepwise') FROM group_workflow_policy p
    WHERE p.workflow=w.id AND p.version<=w.version ORDER BY p.version DESC LIMIT 1) stepwise,
  EXISTS(SELECT 1 FROM group_step_cursor c WHERE c.workflow=w.id) cursor,
  EXISTS(SELECT 1 FROM group_step_returns r WHERE r.workflow=w.id) returningStep,
  EXISTS(SELECT 1 FROM group_step_questions q WHERE q.workflow=w.id AND q.phase=f.phase
    AND q.session=w.session AND q.binding=w.binding AND q.team=w.team AND q.needsReview=1
    AND NOT EXISTS(SELECT 1 FROM group_workflow_turns l
      WHERE l.session=q.session AND l.binding=q.binding AND l.team=q.team AND l.source=q.source)) decision,
  (SELECT json_group_array(DISTINCT q.source) FROM group_requirement_choices q
    WHERE q.workflow=w.id AND q.session=w.session AND q.binding=w.binding AND q.team=w.team) choices,
  (SELECT json_group_array(json_array(coalesce(json_extract(n.value,'$.phase'),json_extract(n.value,'$.stageId'),
      json_extract(n.value,'$.id')),t.status,wr.run,json_extract(n.value,'$.id'),
      CASE WHEN wr.run IS NULL THEN wait.reason END,
      (SELECT json_extract(v.report,'$.status') FROM group_verdicts v WHERE v.run=wr.run ORDER BY v.version DESC LIMIT 1),
      json_extract(n.value,'$.automatic')))
    FROM json_each(w.tasks) n
    LEFT JOIN group_workflow_runs wr ON wr.workflow=w.id AND wr.node=json_extract(n.value,'$.id') AND wr.current=1
    LEFT JOIN group_workflow_wait wait ON wait.workflow=w.id AND wait.node=json_extract(n.value,'$.id')
    LEFT JOIN team_session_runs sr ON sr.run=wr.run AND sr.team=w.team AND sr.session=w.session
    LEFT JOIN threads t ON t.id=sr.thread AND t.run=wr.run AND t.owner=w.team
    WHERE json_extract(n.value,'$.supersededBy') IS NULL
  ) stages
  FROM group_workflows w LEFT JOIN group_holds h ON h.session=w.session AND h.anchor=w.anchor
  LEFT JOIN group_workflow_focus f ON f.workflow=w.id AND f.session=w.session AND f.team=w.team AND f.binding=w.binding
  WHERE w.session=? AND w.team=? AND w.binding=? AND w.state!='discarded'
    AND (w.state='active' OR w.draft!='[]' OR f.phase IS NOT NULL AND f.notice!='已归档'
      OR EXISTS(SELECT 1 FROM group_requirement_choices q WHERE q.workflow=w.id))`

const badgeKind=kind=>kind==='failed'?'attention':kind==='draft'?'approval':kind
function planBadge(snapshot){
  const {state,step,todos}=snapshot
  return {state,step,kind:todos[0]?.kind}
}
function coldPlan(w,tasks,choices){
  const current=tasks.filter(t=>t.phase===w.phase)
  const ready=current.length>0&&current.every(t=>t.status==='done'&&(!t.quality||t.quality.status==='passed'))
  const unknown=w.stepwise===null&&!w.phase&&!w.cursor&&w.state==='active'&&tasks.length&&!tasks.some(t=>t.automatic)
  const focus=w.phase&&{phase:w.phase,following:!!w.following,ready,accepted:!!w.accepted,
    returning:w.returningStep,next:w.returningStep||w.state!=='done'?[{}]:[],notice:w.focusArchived?'已归档':''}
  return planBadge(taskSnapshot({...w,tasks,focus,policy:{stepwise:w.stepwise,unknown},draft:w.draft?[{}]:[],
    turns:w.decision?[{phase:w.phase,decision:true}]:[]},
    {hold:{mode:w.mode},choices:choices.map(source=>({source,target:{phase:w.phase}})),canPost:false}))
}
const badgeDetails={approval:'等待审批',decision:'等待确认变更',input:'等待你补充',attention:'交付待核对',
  failed:'当前步骤需处理',review:'核对当前交付',advance:'等待推进下一步',archive:'最后一步已验收'}
const order=['approval','decision','input','attention','review','advance','archive','alert','running','summary',
  'waiting','paused','draft','failed','stopped','done']
function memberState(r){
  if(r.stopped||r.status==='cancelled')return ['stopped',r.live?'正在停止':'已停止']
  if(r.paused)return ['paused','已暂停后续步骤']
  if(r.status==='approval')return ['approval','待审批']
  if(r.status==='queued')return ['waiting','排队中']
  if(r.status==='recovering')return ['alert','正在恢复']
  if(r.status==='running'){
    if(r.expired)return ['alert','已超时，正在收尾']
    if(r.warning)return ['alert','已达时限的 '+r.warning+'%']
    if(r.retry==='waiting')return ['alert','等待重试']
    if(r.retry==='retrying')return ['running','请求重试中']
    if(r.unconfirmed)return ['waiting','等待接单']
    // Accepted workflow and multi-mention steps alternate between inference
    // and tools. Only their detail changes until a real gate or interruption.
    if(r.modelWait)return [r.workflow||r.legacyStep?'running':'waiting','等待模型响应']
    return ['running',r.resuming?'自动续跑中':'执行中']
  }
  if(r.status==='done'&&r.unconfirmed)return ['attention','交付待核对']
  if(r.status==='done'&&r.needsInput)return ['input','等待你补充']
  if(r.status==='done')return ['done','已交付']
  if(r.status==='rejected')return ['stopped','审批被拒绝']
  return ['failed',r.status==='interrupted'?'执行中断':'执行失败']
}

export function summarizeActivity(rows,workflows,leader,inbox,askingPlan){
  if(inbox?.hidden?.size)rows=rows.filter(r=>r.live||!inbox.hidden.has(r.run))
  const items=[],drafts=new Set(),planned=new Map(),pendingPlans=new Set(),decisions=new Set()
  const add=(name,state,detail,step)=>{
    const item={name,state,detail,...step&&{step}}
    items.push(item)
    return item
  }
  for(const w of workflows){
    const tasks=JSON.parse(w.stages||'[]').map(([phase,status,run,id,reason,quality,automatic])=>
      ({phase,status:status||'queued',run,id,reason,automatic,...quality&&{quality:{status:quality}}}))
    const choices=JSON.parse(w.choices||'[]')
    const badge=inbox?.plans?.get(w.id)||coldPlan(w,tasks,choices)
    const phases=[...new Set(tasks.map(t=>t.phase))]
    const steps=new Map(tasks.map(t=>[t.run,(phases.indexOf(t.phase)+1)+'/'+phases.length]))
    planned.set(w.id,{...badge,steps,draft:w.draft})
    if(!inbox&&badge.kind){
      if(choices.length&&badge.kind==='decision')for(const key of choices)decisions.add(key)
      else pendingPlans.add(w.id)
    }
  }
  // A committed plan can become stale when a later check invalidates its
  // evidence. The room knows that even before the scheduler runs again.
  for(const [id,badge] of inbox?.plans||[])if(!planned.has(id))planned.set(id,badge)
  const active=new Set(rows.filter(r=>r.live).map(r=>r.anchor))
  const ready=rows.filter(r=>['pending','sent'].includes(r.dispatch)&&!r.live&&!r.stopped&&!active.has(r.anchor))
  const pending=ready.some(r=>!r.held)
  if(leader==='summary'||pending)add('负责人','summary',leader==='summary'?'正在汇总结果':'等待汇总回执')
  else if(leader==='running')add('负责人','running','正在处理')
  if(ready.some(r=>r.held))add('负责人','paused','已暂停汇总')
  const livePlans=new Set()
  for(const r of rows){
    const badge=planned.get(r.workflow)
    // A historical attempt never outranks the current result or its gate.
    if(badge&&(!r.live||badge.state==='paused'||badge.state==='stopped'||r.status==='approval'))continue
    if(r.dispatch==='failed')add('负责人','failed','汇总失败')
    const member=memberState(inbox&&r.needsInput?{...r,needsInput:false}:r)
    add(r.name||'团队成员',...member,badge?.steps?.get(r.run)||badge?.step)
    if(badge&&r.live)livePlans.add(r.workflow)
  }
  for(const [id,{state,kind,step,draft}] of planned){
    const name=step?'整体计划 · '+step:'多步计划'
    if(kind==='draft'){
      const item=add(name,'approval',(draft||1)+' 步待确认')
      if(id!==askingPlan)drafts.add(item)
    }
    else if(kind)add(name,badgeKind(kind),badgeDetails[kind],step)
    else if(state==='paused')add(name,'paused','已暂停',step)
    else if(state==='stopped')add(name,'stopped','已停止',step)
    else if(state==='done')add(name,'done','已完成',step)
    else if(!livePlans.has(id))add(name,'waiting',inbox?.checks?.includes(id)?'等待核对变更交付':'等待调度或核对交付',step)
  }
  const waiting=inbox?.pending??pendingPlans.size+decisions.size
  if(inbox?.requirements&&!items.some(i=>i.state==='decision'))add('多步计划','decision','等待确认补充要求')
  if(!items.length&&!waiting)return
  // Preserve single-assignment pause semantics. Across plans, normal queue
  // and dependency waits are execution, ahead of a paused plan and drafts.
  const rank=i=>!planned.size&&i.state==='waiting'?order.indexOf('paused')+1:
    order.indexOf(drafts.has(i)?'draft':i.state)
  items.sort((a,b)=>rank(a)-rank(b))
  const first=items[0]
  const state=waiting&&(!first||['done','stopped'].includes(first.state))?inbox.kind:first.state
  return {state,...first?.step?{step:first.step}:{},...waiting?{pending:waiting}:{},
    count:items.filter(i=>i.state===state).length||waiting,total:items.length,
    done:items.filter(i=>i.state==='done').length,items:items.slice(0,8)}
}

// A leader can answer without creating a thread. Only a completed host
// turn with a final public answer qualifies. Never retain message bodies.
function terminalTurn(events,scan={}){
  let {ended=false,answered=false,outcome}=scan
  scan.more=false
  for(let i=events.length-1;i>=0;i--){
    const {type,data,time}=events[i]
    // After an archive, even errors and stops must belong to a newer user
    // question. An automatic receipt or an older answer cannot revive it.
    if(scan.after!==undefined&&time<=scan.after)return
    if(type==='turn/end'){
      if(ended)return
      const kind=data?.reason?.kind
      if(kind==='aborted')outcome='stopped'
      else if(kind==='error'||kind==='blocked')outcome='failed'
      else if(kind!=='completed')return
      if(outcome&&scan.after===undefined)return outcome
      ended=true
    }else if(type==='assistant/message'){
      if(!ended)return
      const content=data?.message?.content
      if(!data?.interrupted&&!content?.some(b=>b.type==='tool-call')&&
        content?.some(b=>b.type==='text'&&b.text?.trim()))answered=true
    }else if(type==='turn/start')return
    else if(type==='user/message'&&data?.source?.kind==='user'){
      if(scan.after!==undefined&&!(Number.isSafeInteger(time)&&time>scan.after))return
      return outcome||(answered?'done':undefined)
    }
  }
  Object.assign(scan,{ended,answered,outcome,more:true})
}
const terminals=new WeakMap()
function terminalCache(room){
  if(!terminals.has(room))terminals.set(room,new Map())
  return terminals.get(room)
}
function rememberTurn(room,sid,stamp,state,ttl=60000,tier,proof){
  coldHints.get(room)?.delete(sid)
  const cache=terminalCache(room)
  if(cache.size>=maxBadges&&!cache.has(sid))cache.delete(cache.keys().next().value)
  cache.set(sid,{stamp,state,until:Date.now()+ttl,tier,proof})
  return state
}
// A plain @mention belongs to the plugin. Only questions/changes rooted
// in DSH need native events to establish pending, acceptance or archive.
const nativeRoots=`SELECT anchor AS key FROM group_jobs WHERE session=? AND anchor GLOB 'u:*'
  UNION SELECT source FROM group_addenda WHERE session=? AND binding=? AND source GLOB 'u:*'`
// Without any exceptions, every direct mention has a verified last stage,
// receipt and public reply. Check *all* assignments, not just the visible
// newest one, so an earlier failure cannot silently lose its reminder.
const needsInbox=`SELECT 1 FROM team_session_runs s
  JOIN threads t ON t.id=s.thread AND t.owner=s.team
  LEFT JOIN stages st ON st.run=s.run AND st.agent=s.member
    AND st.seq=(SELECT max(seq) FROM stages WHERE run=s.run AND agent=s.member)
  LEFT JOIN group_deliveries d ON d.run=st.run AND d.request=st.request
  WHERE s.session=?1 AND s.team=?2 AND (
    s.kind!='mention' OR t.status!='done' OR t.run!=s.run OR st.state IS NOT 'done' OR d.accepted IS NULL
    OR EXISTS(SELECT 1 FROM group_controls WHERE run=s.run AND (paused OR stopped))
    OR EXISTS(SELECT 1 FROM group_verdicts WHERE run=s.run)
    OR EXISTS(SELECT 1 FROM group_leader_reviews WHERE run=s.run)
    OR NOT EXISTS(SELECT 1 FROM messages m WHERE m.thread=s.thread AND json_extract(m.data,'$.run')=s.run
      AND json_extract(m.data,'$.kind')='reply' AND json_extract(m.data,'$.agentId')=s.member
      AND length(trim(json_extract(m.data,'$.text')))>0))
  UNION ALL SELECT 1 FROM group_marks WHERE session=?1
  UNION ALL SELECT 1 FROM group_holds WHERE session=?1
  UNION ALL SELECT 1 FROM group_addenda WHERE session=?1 LIMIT 1`
const liveSession=(room,sid)=>room.ctx.agents?.get?.(sid)?.session||room.ctx.sessions?.get?.(sid)
const pageSize=512,maxPages=4,maxScans=80,readBatch=10
const preparedPages=64,snapshotPages=256,sliceMs=40
// For exceptionally long turns, resume on the next poll at the same
// immutable host cut. Between polls keep only offsets, IDs and turn flags.
const scans=new WeakMap()
function scanCache(room){
  if(!scans.has(room))scans.set(room,new Map())
  return scans.get(room)
}
function indexTurns(scan,page,start,recent){
  // Index only windows with evidence. A very long turn can span many
  // pages of successful tool output that never need to be read again.
  let window
  for(let i=page.length-1;i>=0;i--){
    const {type,data}=page[i]
    const item=inboxEvent(page[i])
    if(item){
      recent.set(start+i,item)
      if(!window)scan.turn.push(window=[start+i,start+i+1])
      else window[0]=start+i
    }
    if(type==='user/message'){
      if(data?.source?.kind==='user'&&scan.remaining.delete('u:'+data.id))scan.keep=true
      if(data?.source?.kind==='agentteams-group-result')scan.keep=true
    }
    if(type==='turn/start'||start+i===0){
      if(scan.keep)for(const range of scan.turn)scan.ranges.push(range)
      window=null
      scan.turn=[]
      scan.keep=false
      if(!scan.remaining.size)return true
    }
  }
  return false
}
// Keep only inputs to the shared inbox rules. In particular, no tool
// arguments, output, model stream or retry payload spans a page boundary.
function inboxEvent(e){
  const {type,data,seq,time}=e
  if(type==='tool/result'){
    if(data?.error||data?.message?.isError)return {type,data:{error:true}}
  }else if(type==='tool/call')return {type,data:{name:data?.name}}
  else if(type==='assistant/message')return {type,time,seq,data:{message:data?.message,interrupted:data?.interrupted}}
  else if(['turn/start','turn/end','user/message','step/start','agent/inbox/spliced','session/end-seed','command/done'].includes(type))return e
}
function inboxPage(events,page,roots){
  for(let i=page.length-1;i>=0;i--){
    const entry=inboxEvent(page[i])
    if(!entry)continue
    const {type,data}=entry
    events.push(entry)
    if(roots&&type==='user/message'&&data?.source?.kind==='user')roots.delete('u:'+data.id)
    if(roots&&!roots.size&&type==='turn/start')return
  }
}
function projectInbox(room,route,stamp,events){
  const data=room.group.projectActivity(route,events)
  rememberActivity(room,data,stamp,events)
}
function currentRead(room,job){
  const {session,stamp,bindingId,team,signal}=job
  if(signal?.aborted||room.closing||liveSession(room,session))return
  // A panel or live session may have supplied newer evidence while a
  // background read was in flight, even without changing the SQLite stamp.
  if((job.roots?activityCache(room):terminalCache(room)).get(session)!==job.previous)return
  const route=room.group.current(session,bindingId)
  if(route.team===team&&revision(room,session,team,bindingId)===stamp)return route
}
// readEvents has no cancellation parameter. Break its link to the room
// and prior pages on abort, even when the underlying promise never settles.
function hostRead(job,result,opening=false){
  const {signal}=job
  const {promise,resolve,reject}=Promise.withResolvers()
  const cancel=()=>reject(signal.reason)
  signal.addEventListener('abort',cancel,{once:true})
  job.pending=Promise.resolve(result).then(value=>{
    if(!signal.aborted)resolve(value)
    else{
      // The host recovered. Allow a fresh read, never publish this stale one.
      if(job.retry?.tier===1&&(opening?value?.data?.readEvents:Array.isArray(value)))job.retry.retryAt=0
      if(opening)value?.[Symbol.dispose]?.()
    }
  },reject)
  return promise.finally(()=>signal.removeEventListener('abort',cancel))
}
function service(ctx,name){
  try{return ctx.get?ctx.get(name):ctx[name]}catch{}
}
// Use the same pair of keys as DSH's prepared observation cache. A service
// proxy can change on each access, but a provider's identity is stable.
function persistence(room){
  const store=service(room.ctx,'sessionPersistence')
  if(typeof store?.identity==='symbol'&&typeof store.stat==='function')return store
}
// SessionData.open(read) is the same validated, handle-free snapshot the
// query service uses on a miss. A one-shot inbox check needs no preliminary
// stat or reusable query cache entry. Never carry its offsets to a new cut.
async function openSnapshot(data,session,signal){
  const view=await data.open(session,{mode:'read',signal})
  return {data:view,header:view.header,cursor:view.seq-1}
}
async function readTail(room,job){
  const {session,stamp,after,roots,signal}=job
  const store=persistence(room),provider=store?.identity
  const previous=job.previous
  // Only on a cold, display-only request. The ordinary observation, on
  // the same bounded queue, still verifies the whole history. Give other
  // cold rows a turn before doing that more expensive work.
  if(job.quick){
    if(!provider){job.more=true;return}
    const {tailHint}=await import('./sidebar-tail.js')
    signal.throwIfAborted()
    const state=await hostRead(job,tailHint(store,session,signal,rows=>terminalTurn(rows,{after})))
    if(!currentRead(room,job)||persistence(room)?.identity!==provider)return
    if(state){
      let hints=coldHints.get(room)
      if(!hints)coldHints.set(room,hints=new Map())
      if(hints.size>=maxBadges)hints.delete(hints.keys().next().value)
      hints.set(session,{stamp,provider,after,state,until:Date.now()+30000})
    }
    // Never turn a spare preview slot into a third full decoder.
    job.more=true
    return
  }
  // A terminal badge is display-only. Never use this shortcut for inbox
  // decisions, projections, live sessions, or a changed archive boundary.
  if(!roots&&provider&&previous?.stamp===stamp&&previous.proof?.provider===provider&&
     previous.proof.after===after){
    let meta,checked=false
    try{meta=await hostRead(job,store.stat(session,{signal}));checked=true}
    catch{signal.throwIfAborted()}
    if(!currentRead(room,job))return
    if(meta?.header?.id===session&&!meta.header.origin&&!meta.header.parentSession&&
       meta.revision===previous.proof.revision&&persistence(room)?.identity===provider){
      rememberTurn(room,session,stamp,previous.state,60000,job.tier,previous.proof)
      return
    }
    // Once the host has contradicted a cached result, don't display it
    // even if the replacement history takes a long time to open.
    if(checked||persistence(room)?.identity!==provider)previous.changed=true
  }
  // Inbox reads need exactly one native projection to check the active
  // preset. Replaying every registered UI projection can dominate a long
  // transcript. Older hosts still supply the full snapshot on open.
  const registry=roots&&service(room.ctx,'sessionProjections')
  const select=typeof registry?.getProjections==='function'
  const cache=scanCache(room)
  const data=select&&provider&&!job.tier&&job.last==null&&!cache.has(session)&&service(room.ctx,'sessionData')
  const snapshot=typeof data?.open==='function'
  const ob=await hostRead(job,snapshot?openSnapshot(data,session,signal):
    room.ctx.sessionQuery.observeSession(session,{signal,projectionMode:roots&&!select?'all':'none'}),true)
  try{
    if(!currentRead(room,job))return
    need(ob?.header?.id===session&&!ob.header.origin&&!ob.header.parentSession&&
      Number.isSafeInteger(ob.cursor)&&ob.cursor>=-1&&ob.data?.readEvents,'历史不可用')
    if(roots){
      const projection=select?registry.getProjections(ob.data,['agentPreset']):ob.projections
      if(select)need(projection?.asOfSeq===ob.cursor&&!('error' in projection)&&
        typeof projection.values?.agentPreset==='string','无法核对会话预设')
      room.workspace.verify(job.bindingId,{id:session,header:ob.header,observedPreset:projection?.values?.agentPreset})
    }
    const prior=cache.get(session),{cursor,revision}=ob
    cache.delete(session)
    const prepared=ob.source==='prepared'&&typeof revision==='string'&&revision.length>0
    const scan=prior?.stamp===stamp&&prior.cursor===cursor&&prior.revision===revision&&prior.provider===provider&&
      prior.after===after&&!!roots===!!prior.remaining?
      prior:{stamp,cursor,revision,provider,after,end:cursor+1,turn:[],keep:true,ranges:[],remaining:roots&&new Set(roots)}
    const checkpoint=()=>{
      job.more=true
      // The next pass uses a revisioned observation and starts afresh.
      if(snapshot)return
      if(cache.size>=maxScans)cache.delete(cache.keys().next().value)
      cache.set(session,scan)
    }
    // Charge synchronous page access and indexing, not time asleep on
    // disk or yielded to another window. The job deadline still bounds
    // wall time, and the page limit bounds the lifetime of the snapshot.
    let budget=sliceMs
    const read=async(start,end)=>{
      const begin=performance.now()
      const result=ob.data.readEvents(start,end)
      budget-=performance.now()-begin
      const page=await hostRead(job,result)
      signal.throwIfAborted()
      need(!room.closing&&!liveSession(room,session)&&page.length===end-start,'历史不完整')
      return page
    }
    // On a normal one-page hit reuse this page. For older inbox prompts,
    // revisit only their turns and the latest turn, skipping unrelated chat.
    const events=[],recent=new Map()
    let state,complete=false,upper=scan.end
    // A prepared DSH observation already owns the validated, immutable
    // log. Continue in small slices instead of re-opening (and sometimes
    // re-decoding) the same log every four pages. Limit time and work;
    // release on every exit and never retain a lease between polls.
    const limit=snapshot?snapshotPages:prepared?preparedPages:maxPages
    for(let i=0;scan.end>0;i++){
      if(i&&i%maxPages===0){
        if(i>=limit||budget<=0)break
        recent.clear()
        upper=scan.end
        await yieldRead()
        if(signal.aborted&&job.retry)checkpoint()
        signal.throwIfAborted()
        if(room.closing||liveSession(room,session))return
      }
      const start=Math.max(0,scan.end-pageSize)
      let page
      try{page=await read(start,scan.end)}
      catch(error){
        // Resume only fully indexed pages from the same immutable cut.
        if(job.retry&&revision!=null&&scan.end<cursor+1)checkpoint()
        throw error
      }
      const begin=performance.now()
      scan.end=start
      if(roots){
        complete=indexTurns(scan,page,start,recent)
      }else{
        state=terminalTurn(page,scan)
        complete=!scan.more
      }
      budget-=performance.now()-begin
      if(complete)break
    }
    if(!complete&&scan.end){
      checkpoint()
      return
    }
    if(roots){
      need(!scan.remaining.size,'待办缺少原始记录')
      for(const [a,b] of scan.ranges){
        if(a>=upper)inboxPage(events,await read(a,b))
        else for(let i=b-1;i>=a;i--)if(recent.has(i))events.push(recent.get(i))
      }
    }
    const route=currentRead(room,job)
    if(!route||provider&&persistence(room)?.identity!==provider)return
    if(roots)projectInbox(room,route,stamp,events.reverse())
    else rememberTurn(room,session,stamp,state,60000,job.tier,
      prepared&&provider?{provider,revision,after}:undefined)
  }finally{ob?.[Symbol.dispose]?.()}
}
// A different conversation using this team cannot make an idle transcript
// or sidebar live. Unknown owners still require a full read. No history or
// job array is retained, and database versions are checked independently.
export function sessionHasWork(room,sid){
  const active=room.flow?.active
  if(!active?.size)return false
  if(typeof active.values!=='function')return true
  for(const job of active.values())if(job?.parentSession===undefined||job.parentSession===sid)return true
  return false
}

const coldHints=new WeakMap()
export function sessionActivity(room,sessions,missing,includeIdle=false,sidebar=false,showDetached=false){
  need(Array.isArray(sessions)&&sessions.length<=80&&sessions.every(s=>typeof s==='string'&&s.length>0&&s.length<=128),'会话列表无效')
  const entries=[]
  if(!sessions.length||room.closing)return {entries}
  const {db,group}=room
  // Read labels in the batch lookup, outside the expensive inbox cache.
  // A change is visible on the next poll without reloading any transcript.
  const routes=db.all(`SELECT r.session,r.binding bindingId,w.team,w.workspaceId,p.progress manualProgress,
    EXISTS(SELECT 1 FROM team_session_runs s WHERE s.session=r.session AND s.team=w.team) hasRuns,
    EXISTS(SELECT 1 FROM group_workflows g WHERE g.session=r.session AND g.team=w.team
      AND g.binding=r.binding AND g.state!='discarded') hasPlans
    FROM conversation_routes r JOIN workspace_bindings w ON w.id=r.binding
    LEFT JOIN team_session_progress p ON p.session=r.session AND p.binding=r.binding AND p.team=w.team
    WHERE r.kind='team' AND r.state='ready' AND r.session IN (${sessions.map(()=>'?').join(',')})`,...sessions)
  for(const {session,bindingId,team,workspaceId,manualProgress,hasRuns,hasPlans} of routes){
    let route
    try{route=group.current(session,bindingId)}catch{
      // For a removed team/workspace disclose no previous badge, routing
      // metadata or actions. Other denials, including archives, stay hidden.
      const registry=room.ctx.workspaceRegistry
      if(sidebar&&showDetached&&registry?.get&&!registry.archivedSessionIds?.includes(session)&&
         (!registry.get(workspaceId)||!db.get('SELECT 1 FROM profiles WHERE id=?',team)))
        entries.push({session,state:'detached',items:[]})
      continue
    }
    if(route.team!==team)continue
    const scope={session,bindingId,team,...manualProgress&&{manualProgress}}
    const agent=room.ctx.agents?.get?.(session)
    const cache=activityCache(room),stored=cache.get(session)
    const version=stored&&!stored.until&&agent?.status!=='running'&&!sessionHasWork(room,session)&&
      !group.control?.work?.pending?.has(session)&&pollVersions(db,session,true)?.completed
    const cached=version&&completedPlans.get(stored)
    if(cached&&cached.version===version&&cached.team===team&&cached.bindingId===bindingId){
      entries.push({...scope,...cached.summary,items:cached.summary.items.map(item=>({...item}))})
      continue
    }
    const rows=hasRuns?db.all(runs,{'?1':session,'?2':team,'?3':bindingId}):[]
    for(const row of rows){
      if(row.live){
        const flags=group.control.flags(session,row.run)
        const hold=group.control.work.flags(session,row.run)
        row.stopped=flags.stopped||hold?.stopped
        row.paused=flags.paused||hold?.paused
      }else if(row.dispatch==='pending')row.held=group.control.isWorkPaused(session,row.anchor)
    }
    const leader=agent?.status==='running'?(group.dispatch.summarizing(agent.session)?'summary':'running'):null
    const workflows=hasPlans?db.all(plans,session,route.team,route.bindingId):[]
    const stamp=revision(room,session,route.team,route.bindingId)
    // A display hint may be looked up only after checking the current
    // binding and task revision. The browser never supplies a state to us.
    if(sidebar&&!workflows.length)scope.badgeVersion=createHash('sha256').update(JSON.stringify([session,stamp])).digest('hex')
    let inbox=stored?.stamp===stamp&&(!stored.until||stored.until>Date.now())?stored:null
    const live=liveSession(room,session)
    const needsProjection=!inbox&&missing&&!workflows.length&&rows.some(r=>!r.workflow)
    if(needsProjection){
      const roots=new Set(db.all(nativeRoots,session,session,bindingId).map(r=>r.key))
      if(!roots.size&&!db.get(needsInbox,{'?1':session,'?2':team})){
        if(cache.size>=maxBadges&&!cache.has(session))cache.delete(cache.keys().next().value)
        cache.set(session,inbox={stamp,pending:0})
      }
      else if(roots.size&&!live?.snapshotEvents)missing.push({session,stamp,team,bindingId,roots})
      else try{
        let events
        if(roots.size){
          events=[]
          inboxPage(events,live.snapshotEvents(),roots)
          need(!roots.size,'待办超出最近记录')
          events.reverse()
        }
        projectInbox(room,route,stamp,events)
        if(cache.get(session)?.stamp===stamp)inbox=cache.get(session)
      }catch{
        cache.set(session,inbox={stamp,unavailable:true,until:Date.now()+4000})
      }
    }
    // DSH keeps the leader's tool call running until the user responds.
    // Only this exact live proposal takes priority over active work.
    const review=agent&&nativeReviewState(room.ctx,{sessionId:session,team,bindingId,workflows})
    const asking=review?.state==='asking'?review.id:null
    const summary=summarizeActivity(rows,workflows,asking?null:leader,inbox,asking)
    if(inbox?.unavailable&&summary?.state==='done')summary.state='alert'
    // Native archive and reply evidence can hide a historical failure or
    // resolve an input request. Don't flash an unverified member outcome
    // as the session's current state while fetching that evidence.
    if(sidebar&&!inbox&&needsProjection&&!leader&&
        ['done','failed','stopped','input','attention'].includes(summary?.state)&&
        rows.every(r=>!r.live&&r.dispatch!=='pending'&&r.dispatch!=='sent')){
      entries.push({...scope,state:'checking',count:0,total:0,done:0,items:[]})
      continue
    }
    if(!inbox&&needsProjection&&summary?.state==='done')summary.state='checking'
    // Only a fully archived, inactive question can yield to a newer direct
    // turn. Active members, unresolved gates and unarchived results win.
    const archived=rows.length&&!workflows.length&&inbox?.archived?.size&&
      (!summary||summary.state==='done')&&rows.every(r=>!r.live&&inbox.archived.has(r.run))
    if(archived||(!summary&&!rows.length&&!workflows.length)){
      const after=archived?inbox.after:undefined
      const saved=terminalCache(room).get(session)
      let state
      if(live?.snapshotEvents)state=rememberTurn(room,session,stamp,terminalTurn(live.snapshotEvents(),{after}))
      else{
        const changed=saved?.changed||saved?.proof&&saved.proof.provider!==persistence(room)?.identity
        if(changed&&sidebar)scope.discardBadge=true
        const until=!changed&&saved?.stamp===stamp?saved.until:0
        if(until>Date.now()){
          if(sidebar&&saved.unavailable){
            entries.push({...scope,state:'checking',historyUnavailable:true,count:0,total:0,done:0,items:[]})
            continue
          }
          state=saved.state
        }
        if(missing&&room.ctx.sessionQuery?.observeSession&&
          (until<=Date.now()||(sidebar||sessions.length>16)&&saved?.state&&until-Date.now()<15000)){
          // A periodic refresh of a known slow history can go straight
          // to the background. A different binding or revision starts cold.
          missing.push({session,stamp,team,bindingId,until,after,tier:until?saved.tier:undefined})
          if(includeIdle&&until<=Date.now()){
            const hint=sidebar&&!changed&&coldHints.get(room)?.get(session)
            const preview=hint?.stamp===stamp&&hint.after===after&&hint.until>Date.now()&&
              hint.provider===persistence(room)?.identity?{state:hint.state,pending:0,provisional:true}:undefined
            entries.push({...scope,state:'checking',count:0,total:0,done:0,items:[],...preview&&{preview}})
            continue
          }
        }
      }
      if(state){
        const detail={done:'已完成',failed:'执行失败',stopped:'已停止'}[state]
        entries.push({...scope,state,count:1,total:1,done:Number(state==='done'),items:[{state,name:'负责人',detail}]})
        continue
      }
    }
    if(summary){
      if(version&&inbox===stored&&summary.state==='done'&&!summary.pending&&summary.total===summary.done&&
         rows.length&&rows.every(r=>r.workflow&&r.status==='done')&&workflows.every(w=>w.state==='done'&&!w.draft)&&
         version===pollVersions(db,session,true)?.completed){
        completedPlans.set(stored,{version,bindingId,team,summary:{...summary,items:summary.items.map(item=>({...item}))}})
      }
      entries.push({...scope,...summary})
    }
    else if(includeIdle||manualProgress)entries.push({...scope,state:'idle',count:0,total:0,done:0,items:[]})
    if(leader)terminalCache(room).delete(session)
  }
  return {entries}
}

// Some host versions do not cancel a pending page
// read, so retain a separate hard cap on *all* unresolved host calls.
// A timed-out call owns no observer or waiting poll. Its late completion
// only releases the outstanding slot. Never start a duplicate for it.
const reading=new WeakMap()
// Rotate incomplete reads behind untouched rows. Keep only the revision,
// retry tier and timestamps, never an observer, event page or job.
const attempts=new WeakMap()
const queues=new WeakMap()
// A native question or answer need not touch a single plugin table.
// Discard only this session's derived reads, including a read that was
// started before the turn and might finish after the live agent is gone.
export function invalidateActivity(room,id){
  coldHints.get(room)?.delete(id)
  byRoom.get(room)?.delete(id)
  const cache=terminals.get(room)
  if(cache?.has(id))cache.set(id,{changed:true})
  scans.get(room)?.delete(id)
  queues.get(room)?.pending.delete(id)
  attempts.get(room)?.delete(id)
  reading.get(room)?.get(id)?.cancel()
}
export function closeActivity(room){
  coldHints.delete(room)
  const queue=queues.get(room)
  if(queue){
    clearTimeout(queue.timer)
    clearImmediate(queue.wake)
    queue.pending.clear()
    queues.delete(room)
  }
  for(const job of reading.get(room)?.values()||[])job.cancel()
  attempts.delete(room)
  return closeHints(room)
}
// Foreground queries retain their one-second deadline. The sidebar has
// already returned, so its first background read can use the retry budget
// without cancelling an almost-complete read and starting over.
const budgets=[1000,4000,12000,30000]
function createRead(request,previous){
  const {promise,resolve}=Promise.withResolvers()
  const controller=new AbortController()
  const tier=request.tier||0
  const done=()=>{clearTimeout(timer);clearTimeout(yieldTimer);resolve()}
  const job={...request,previous,started:Date.now(),signal:controller.signal,ready:promise,done,cancel(){controller.abort()}}
  const yieldTimer=tier?setTimeout(()=>{job.background=true;resolve()},60):undefined
  const timer=setTimeout(()=>{
    const now=Date.now()
    job.retry={tier:Math.min(tier+1,budgets.length-1),since:request.since??now,
      retryAt:now+Math.min(30000,4000*2**tier)}
    job.cancel()
  },budgets[request.sidebar?Math.min(tier+1,budgets.length-1):tier])
  return job
}
function startRead(room,loads,request,previous){
  const {session,stamp,roots}=request
  const job=createRead(request,previous)
  loads.set(session,job)
  readTail(room,job).catch(()=>{
    try{if(!currentRead(room,job))return}catch{return}
    // A host failure cannot verify a completed delivery. Retry on the
    // normal polling interval, keeping later sessions eligible.
    if(roots){
      const cache=activityCache(room)
      if(cache.size>=maxBadges&&!cache.has(session))cache.delete(cache.keys().next().value)
      cache.set(session,{stamp,unavailable:true,until:Date.now()+4000})
    }
    else{
      rememberTurn(room,session,stamp,undefined,4000)
      terminalCache(room).get(session).unavailable=true
    }
  }).finally(()=>{
    if(!room.closing&&(job.more||job.retry)){
      let recent=attempts.get(room)
      if(!recent)attempts.set(room,recent=new Map())
      recent.delete(session)
      if(recent.size>=maxBadges)recent.delete(recent.keys().next().value)
      const at=performance.now()
      recent.set(session,Object.assign(job.retry||{tier:request.tier},{stamp,at}))
      if(request.sidebar&&job.more&&!job.retry&&request.expires>Date.now()){
        const queue=queues.get(room)
        if(queue&&queue.pending.size<maxBadges)queue.pending.set(session,{...request,last:at,resume:1,quick:false})
      }
    }
    if(job.signal.aborted&&job.pending){
      job.previous=job.roots=undefined
      // A provider which never settles must not retain the whole room.
      // The next subscribed poll wakes the queue after this slot clears.
      const forget=loads.delete.bind(loads,session)
      job.pending.then(forget,forget)
    }else loads.delete(session)
    job.done()
    wakeQueue(room)
  })
  return job
}
// All sidebars share one queue per backend. Never await disk in a row
// request. Queued work expires when its subscribers stop polling.
function wakeQueue(room){
  const queue=queues.get(room)
  if(!queue?.pending.size||queue.wake||room.closing)return
  queue.wake=setImmediate(()=>{
    queue.wake=null
    if(!room.closing&&queues.get(room)===queue)pumpQueue(room,queue)
  })
}
function pumpQueue(room,queue){
  const loads=reading.get(room),now=Date.now()
  clearTimeout(queue.timer)
  // Up to two new full decoders. Bounded tail previews can fill spare
  // slots immediately. Even an uncancellable host call owns its slot.
  const busy=[...loads.values()].filter(job=>!job.signal.aborted)
  let fresh=busy.filter(job=>!job.quick&&now-job.started<200).length
  const drain=scans.get(room)?.size>=maxScans/2
  // A browser expands a long list a page at a time. Full validation of
  // previously painted rows must not queue ahead of each new visible page.
  // Preserve FIFO inside each class and stop demoting a job after 3 s.
  const hints=coldHints.get(room)
  const priority=([id,req])=>drain?-(req.resume||0):
    hints?.get(id)?.until>now+27000?1:0
  const candidates=drain||hints?.size?[...queue.pending].sort((a,b)=>priority(a)-priority(b)):queue.pending
  for(const [id,request] of candidates){
    if(loads.size>=4)break
    if(fresh>=2&&!request.quick)continue
    queue.pending.delete(id)
    if(loads.has(id)||request.expires<=now)continue
    const prior=attempts.get(room)?.get(id)
    if(prior?.stamp===request.stamp&&(prior.retryAt>now||prior.at>(request.last||0)))continue
    try{if(!currentRead(room,request))continue}catch{continue}
    attempts.get(room)?.delete(id)
    startRead(room,loads,request,request.previous)
    if(!request.quick)fresh++
  }
  if(queue.pending.size&&loads.size<4&&fresh>=2){
    queue.timer=setTimeout(()=>wakeQueue(room),200)
    queue.timer.unref?.()
  }
}
function enqueueSidebar(room,loads,missing,now){
  let queue=queues.get(room)
  if(!queue)queues.set(room,queue={pending:new Map()})
  for(const request of missing){
    const id=request.session
    const prior=attempts.get(room)?.get(id)
    if(loads.has(id)||prior?.stamp===request.stamp&&prior.retryAt>now)continue
    if(queue.pending.size>=maxBadges&&!queue.pending.has(id))continue
    const previous=(request.roots?activityCache(room):terminalCache(room)).get(id)
    const quick=!request.roots&&!previous&&request.last==null&&/^session-[a-f0-9-]{36}$/i.test(id)&&
      typeof persistence(room)?.root==='string'
    queue.pending.set(id,{...request,previous,expires:now+6000,sidebar:true,quick})
  }
  wakeQueue(room)
}
export async function listActivity(room,sessions,includeIdle=false,background=false,showDetached=false){
  const sidebar=background&&includeIdle
  const missing=[]
  const first=sessionActivity(room,sessions,missing,includeIdle,sidebar,showDetached)
  if(sidebar)first.background=true
  if(!missing.length)return sidebar?sidebarHints(room,first):first
  if(!reading.has(room))reading.set(room,new Map())
  const loads=reading.get(room),waiting=[]
  // Prefer the selected cold row over a refresh of a still-valid result.
  // SQLite IN does not preserve sidebar order.
  const order=new Map(sessions.map((id,i)=>[id,i]))
  const recent=attempts.get(room)
  // Multiple windows can rotate through more long histories than the
  // cursor cache fits. Concurrent polls all choose their order before the
  // first read returns. Leave half the cache for that next wave of new
  // scans. Under pressure, advance existing cursors of this revision first.
  const cursors=scans.get(room)
  const drain=cursors?.size>=maxScans/2
  if(recent)for(const request of missing){
    const prior=recent.get(request.session)
    if(prior?.stamp===request.stamp){
      request.last=prior.at
      request.tier=prior.tier
      request.since=prior.since
    }
    if(drain&&cursors.get(request.session)?.stamp===request.stamp)request.resume=1
  }
  // Expired results need the same turn as never-read rows. Only a
  // still-usable result is safe to refresh after the entire cold queue.
  const now=Date.now(),refresh=r=>r.until>now?r.until:0
  missing.sort((a,b)=>refresh(a)-refresh(b)||(b.resume||0)-(a.resume||0)||
    (a.last||0)-(b.last||0)||order.get(a.session)-order.get(b.session))
  if(sidebar){
    enqueueSidebar(room,loads,missing,now)
    return sidebarHints(room,markPending(room,loads,first,missing,includeIdle))
  }
  const deadline=performance.now()+1600
  let count=0
  for(const request of missing){
    if(count===readBatch)break
    while(!room.closing&&performance.now()<deadline){
      const active=loads.get(request.session)
      if(active){
        if(active.signal.aborted)break
        count++
        waiting.push(active.ready)
        break
      }
      const last=attempts.get(room)?.get(request.session)
      if(last?.stamp===request.stamp&&(last.retryAt>Date.now()||last.at>(request.last||0)))break
      const busy=[...loads.values()].filter(job=>!job.signal.aborted)
      const retry=request.tier&&busy.find(job=>job.tier)
      if(retry){
        if(retry.background)break
        await retry.ready
        continue
      }
      if(busy.length>=2){
        const waiting=busy.filter(job=>!job.background&&!job.sidebar)
        if(!waiting.length)break
        await Promise.race(waiting.map(job=>job.ready))
        continue
      }
      if(loads.size>=4)break
      // Another poll or an opened panel can have completed this lookup
      // while we were waiting for capacity.
      const cache=request.roots?activityCache(room):terminalCache(room)
      const saved=cache.get(request.session)
      if(!saved?.changed&&saved?.stamp===request.stamp&&(!saved.until||saved.until>Math.max(Date.now(),request.until||0)))break
      attempts.get(room)?.delete(request.session)
      count++
      waiting.push(startRead(room,loads,request,saved).ready)
      break
    }
  }
  await Promise.all(waiting)
  const pending=[]
  const result=sessionActivity(room,sessions,pending,includeIdle)
  return markPending(room,loads,result,pending,includeIdle)
}
function markPending(room,loads,result,pending,includeIdle){
  const deferred=pending.filter(x=>!(x.until>Date.now())).map(x=>[x.session,'tail'])
  if(includeIdle&&deferred.length){
    result.deferred=deferred
    const outstanding=[...loads.values()]
    const blocked=loads.size>=4&&outstanding.every(job=>job.retry)
    const blockedSince=blocked?Math.max(...outstanding.map(job=>job.retry.since)):undefined
    const byId=new Map(pending.map(r=>[r.session,r.stamp]))
    for(const row of result.entries){
      if(row.state!=='checking')continue
      const id=row.session,active=loads.get(id)
      const prior=active||attempts.get(room)?.get(id)
      const since=(prior?.stamp===byId.get(id)?prior?.retry?.since??prior?.since:undefined)??blockedSince
      if(since==null)continue
      if(Date.now()-since>=30000)row.historyUnavailable=true
      else row.historySlow=true
    }
  }
  return result
}
