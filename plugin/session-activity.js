import {answeredSQL} from './prompt-replies.js'
import {createHash} from 'node:crypto'
import {field,need} from './store.js'
import {leaderInbox80} from './inbox-model.js'
import {taskSnapshot} from './task-snapshot.js'
import {nativeReviewState} from './native-plan-review.js'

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
     CASE WHEN d.state='done' THEN (SELECT version FROM group_summary_choices WHERE run=s.run) END,
     (SELECT max(version) FROM group_verdicts WHERE run=s.run)))
     FROM team_session_runs s JOIN threads t ON t.id=s.thread AND t.run=s.run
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
  if(cache.size>=512&&!cache.has(sessionId))cache.delete(cache.keys().next().value)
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
function rememberTurn(room,sid,stamp,state,ttl=60000){
  const cache=terminalCache(room)
  if(cache.size>=512&&!cache.has(sid))cache.delete(cache.keys().next().value)
  cache.set(sid,{stamp,state,until:Date.now()+ttl})
  return state
}
async function readTerminal(room,sid,stamp,after){
  const ob=await room.ctx.sessionQuery.observeSession(sid)
  try{
    if(ob?.header?.id!==sid||!Number.isSafeInteger(ob.cursor)||!ob.data?.readEvents)
      return rememberTurn(room,sid,stamp,undefined,4000)
    // A single tool-heavy turn can exceed a page. Carry two flags across
    // reads, never retain messages or cross an earlier turn boundary.
    let end=ob.cursor+1,state
    const scan={after}
    while(end>0&&!room.closing&&!room.ctx.agents?.get?.(sid)){
      const start=Math.max(0,end-512)
      const page=await ob.data.readEvents(start,end)
      if(page.length!==end-start)return rememberTurn(room,sid,stamp,undefined,4000)
      state=terminalTurn(page,scan)
      if(!scan.more)break
      end=start
    }
    if(!room.closing&&!room.ctx.agents?.get?.(sid))rememberTurn(room,sid,stamp,state)
  }finally{ob?.[Symbol.dispose]?.()}
}
export function sessionActivity(room,sessions,missing,includeIdle=false){
  need(Array.isArray(sessions)&&sessions.length<=80&&sessions.every(s=>typeof s==='string'&&s.length>0&&s.length<=128),'会话列表无效')
  const entries=[]
  if(!sessions.length||room.closing)return {entries}
  const {db,group}=room
  // Read labels in the batch lookup, outside the expensive inbox cache.
  // A change is visible on the next poll without reloading any transcript.
  const routes=db.all(`SELECT r.session,r.binding bindingId,w.team,p.progress manualProgress
    FROM conversation_routes r JOIN workspace_bindings w ON w.id=r.binding
    LEFT JOIN team_session_progress p ON p.session=r.session AND p.binding=r.binding AND p.team=w.team
    WHERE r.kind='team' AND r.state='ready' AND r.session IN (${sessions.map(()=>'?').join(',')})`,...sessions)
  for(const {session,bindingId,team,manualProgress} of routes){
    let route
    try{route=group.current(session,bindingId)}catch{continue}
    if(route.team!==team)continue
    const scope={session,bindingId,team,...manualProgress&&{manualProgress}}
    const rows=db.all(runs,{'?1':session,'?2':team,'?3':bindingId})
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
    const workflows=db.all(plans,session,route.team,route.bindingId)
    const cache=activityCache(room),stored=cache.get(session)
    const stamp=revision(room,session,route.team,route.bindingId)
    const inbox=stored?.stamp===stamp&&(!stored.until||stored.until>Date.now())?stored:null
    // DSH keeps the leader's tool call running until the user responds.
    // Only this exact live proposal takes priority over active work.
    const review=agent&&nativeReviewState(room.ctx,{sessionId:session,team,bindingId,workflows})
    const asking=review?.state==='asking'?review.id:null
    const summary=summarizeActivity(rows,workflows,asking?null:leader,inbox,asking)
    if(inbox?.unavailable&&summary?.state==='done')summary.state='alert'
    // A plan's current gates are in SQLite. Rebuild the legacy projection
    // only for conversational deliveries that depend on a host reply.
    if(!inbox&&missing&&!workflows.length&&rows.some(r=>!r.workflow)){
      missing.push({session,stamp})
      if(summary?.state==='done')summary.state='checking'
    }
    // Only a fully archived, inactive question can yield to a newer direct
    // turn. Active members, unresolved gates and unarchived results win.
    const archived=rows.length&&!workflows.length&&inbox?.archived?.size&&
      (!summary||summary.state==='done')&&rows.every(r=>!r.live&&inbox.archived.has(r.run))
    if(archived||(!summary&&!rows.length&&!workflows.length)){
      const after=archived?inbox.after:undefined
      const live=agent?.session||room.ctx.sessions?.get?.(session)
      const saved=terminalCache(room).get(session)
      let state
      if(live?.snapshotEvents)state=rememberTurn(room,session,stamp,terminalTurn(live.snapshotEvents(),{after}))
      else{
        const until=saved?.stamp===stamp?saved.until:0
        if(until>Date.now())state=saved.state
        if(missing&&room.ctx.sessionQuery?.observeSession&&
          (until<=Date.now()||sessions.length>16&&saved?.state&&until-Date.now()<15000))
          missing.push({session,stamp,terminal:true,until,after})
      }
      if(state){
        const detail={done:'已完成',failed:'执行失败',stopped:'已停止'}[state]
        entries.push({...scope,state,count:1,total:1,done:Number(state==='done'),items:[{state,name:'负责人',detail}]})
        continue
      }
    }
    if(summary)entries.push({...scope,...summary})
    else if(includeIdle||manualProgress)entries.push({...scope,state:'idle',count:0,total:0,done:0,items:[]})
    if(leader)terminalCache(room).delete(session)
  }
  return {entries}
}

// A cold list may include rooms that have never been opened in this tab.
// Materialize only changed snapshots with owner access through the same
// read-only path as the panel. Do not bind a room or wake a dormant agent.
const reading=new WeakMap()
export async function listActivity(room,sessions,includeIdle=false){
  const missing=[]
  const first=sessionActivity(room,sessions,missing,includeIdle)
  if(!missing.length)return first
  if(!reading.has(room))reading.set(room,new Map())
  const loads=reading.get(room),waiting=[]
  // Prioritize uncached rooms. A batch can contain 80 rows, so resolve
  // up to ten small tails per poll without ever opening more than two at
  // once. Full team projections retain their two-per-request limit.
  // SQLite IN does not preserve sidebar order. Keep the selected row at
  // the head of each class, without starving older terminal refreshes.
  const order=new Map(sessions.map((id,i)=>[id,i]))
  const queue=[...new Map(missing.map(x=>[x.session,x])).values()]
    .sort((a,b)=>Number(!!a.terminal)-Number(!!b.terminal)||a.until-b.until||order.get(a.session)-order.get(b.session))
  const deferred=[]
  let full=0,started=0
  for(const {session,stamp,terminal,after,until} of queue){
    if(started>=10||!terminal&&full++>=2){
      // Do not accelerate refreshes of still-valid results. Only pending
      // IDs from this request can be returned, never transcript data.
      if(includeIdle&&!(until>Date.now()))deferred.push([session,terminal?'tail':'room'])
      continue
    }
    if(loads.has(session)){waiting.push(loads.get(session));continue}
    if(loads.size>=2&&terminal&&waiting.length)await Promise.all(waiting.splice(0))
    if(loads.size>=2||room.closing)break
    started++
    const data=activityCache(room)
    const request=(terminal?readTerminal(room,session,stamp,after).catch(()=>rememberTurn(room,session,stamp,undefined,4000)):
      room.sessionInfo(session).then(snapshot=>{
      if(!snapshot.canPost||snapshot.kind!=='team'||!snapshot.active)
        data.set(session,{stamp,pending:0})
    }).catch(()=>{
      // A failed lookup is not evidence of completion. Avoid starving
      // other sessions if the host cannot open this one.
      data.set(session,{stamp,unavailable:true,until:Date.now()+15000})
    })).finally(()=>loads.delete(session))
    loads.set(session,request)
    waiting.push(request)
  }
  await Promise.all(waiting)
  const result=sessionActivity(room,sessions,[],includeIdle)
  if(started&&deferred.length)result.deferred=deferred
  return result
}
