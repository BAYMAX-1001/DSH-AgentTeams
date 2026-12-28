import {createHash} from 'node:crypto'
import {field,need} from './store.js'
import {leaderInbox80} from './inbox-model.js'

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
  // At most one plan follows the conversation. Cache the boolean only,
  // after the room checked the exact version and original message.
  const decision=data.workflows?.some(w=>w.focus?.following&&!w.held&&
    w.turns?.some(t=>t.phase===w.focus.phase&&t.decision))
  // One ambiguous source can have several possible plans. Count it once,
  // without duplicating an existing review card or caching its contents.
  const choices=data.requirementChoices||[]
  const planned=new Set(pending.flatMap(card=>card.plans.map(row=>row.plan.id)))
  const additional=choices.filter(q=>!q.targets.some(t=>planned.has(t.id))).length
  const kinds=new Set()
  if(choices.length)kinds.add('decision')
  for(const card of pending){
    if(card.ready)kinds.add('review')
    for(const row of card.rows){
      if(!row.attention)continue
      const p=row.p
      kinds.add(p.status==='approval'?'approval':p.execution?.leaderReview?.action==='ask'?'input':
        row.alert?'alert':p.dispatchState==='failed'||['failed','interrupted','rejected'].includes(p.status)?'failed':'attention')
    }
    for(const {plan,reason} of card.plans){
      if(!reason)continue
      const f=plan.focus
      kinds.add(plan.draft?.length?'approval':f?.following&&decision?'decision':f?.following&&f.ready?
        !f.accepted?'review':plan.state==='done'&&!f.returning&&!f.next?.length?'archive':'advance':'attention')
    }
    if(card.follow.length)kinds.add('attention')
  }
  const checks=data.workflows?.filter(w=>w.progress?.blocked&&!w.held&&w.focus?.notice!=='已归档'&&
    !w.focus?.ready).map(w=>w.id)
  return {pending:pending.length+additional,...decision&&{decision:true},...choices.length&&{requirements:choices.length},
    ...checks?.length&&{checks},
    kind:kinds.size===1?[...kinds][0]:'attention'}
}

// All fields come from the plugin's indices. Changes to another room or to
// elapsed-time counters must not force the loading of historical messages.
const revisionSQL=`SELECT
  (SELECT json_group_array(json_array(s.run,t.status,t.updated,c.revision,d.state,v.action,v.nextRun))
     FROM team_session_runs s JOIN threads t ON t.id=s.thread AND t.run=s.run
     LEFT JOIN group_controls c ON c.run=s.run LEFT JOIN group_dispatches d ON d.run=s.run
     LEFT JOIN group_leader_reviews v ON v.run=s.run
     WHERE s.session=?1 AND s.team=?2) runs,
  (SELECT json_group_array(json_array(w.id,w.state,w.version,f.revision,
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
export function rememberActivity(room,data,stamp){
  if(!data?.canPost||!data.group||data.kind!=='team'||!data.bindingId||!data.active)return
  const {sessionId,team,bindingId}=data
  const current=revision(room,sessionId,team,bindingId)
  if(stamp!==current)return
  const cache=activityCache(room)
  if(cache.size>=512&&!cache.has(sessionId))cache.delete(cache.keys().next().value)
  cache.set(sessionId,{stamp:current,...pendingActivity(data)})
}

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
  EXISTS(SELECT 1 FROM group_leader_reviews rev WHERE rev.run=a.run AND rev.action='ask' AND rev.nextRun IS NULL) needsInput,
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

// Read phase IDs and execution flags only. In particular, a finished run
// is not a finished plan while the user still owns a phase gate.
const plans=`SELECT w.id,w.anchor,json_array_length(w.draft) draft,w.state,h.mode,
  json_array_length(w.tasks)-(SELECT count(*) FROM group_workflow_runs wr WHERE wr.workflow=w.id AND wr.current=1) remaining,
  f.phase,f.following,f.accepted IS NOT NULL accepted,f.notice='已归档' archived,
  EXISTS(SELECT 1 FROM group_step_returns r WHERE r.workflow=w.id) returningStep,
  CASE WHEN f.phase IS NOT NULL OR w.state='active' THEN (
    SELECT json_group_array(json_array(coalesce(json_extract(n.value,'$.phase'),json_extract(n.value,'$.stageId'),json_extract(n.value,'$.id')),t.status,wr.run))
    FROM json_each(w.tasks) n
    LEFT JOIN group_workflow_runs wr ON wr.workflow=w.id AND wr.node=json_extract(n.value,'$.id') AND wr.current=1
    LEFT JOIN team_session_runs sr ON sr.run=wr.run AND sr.team=w.team AND sr.session=w.session
    LEFT JOIN threads t ON t.id=sr.thread AND t.run=wr.run
  ) END stages
  FROM group_workflows w LEFT JOIN group_holds h ON h.session=w.session AND h.anchor=w.anchor
  LEFT JOIN group_workflow_focus f ON f.workflow=w.id AND f.session=w.session AND f.team=w.team AND f.binding=w.binding
  WHERE w.session=? AND w.team=? AND w.binding=? AND w.state!='discarded'
    AND (w.state='active' OR w.draft!='[]' OR f.phase IS NOT NULL AND f.notice!='已归档')`

const order=['approval','alert','running','summary','input','paused','decision','review','advance','archive','attention','waiting','failed','stopped','done']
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
    if(r.modelWait)return ['waiting','等待模型响应']
    return ['running',r.resuming?'自动续跑中':'执行中']
  }
  if(r.status==='done'&&r.unconfirmed)return ['attention','交付待核对']
  if(r.status==='done'&&r.needsInput)return ['input','等待你补充']
  if(r.status==='done')return ['done','已交付']
  if(r.status==='rejected')return ['stopped','审批被拒绝']
  return ['failed',r.status==='interrupted'?'执行中断':'执行失败']
}

export function summarizeActivity(rows,workflows,leader,inbox){
  const items=[]
  const add=(name,state,detail)=>items.push({name,state,detail})
  if(inbox?.requirements)add('多步计划','decision','等待确认补充要求')
  const active=new Set(rows.filter(r=>r.live).map(r=>r.anchor))
  const ready=rows.filter(r=>['pending','sent'].includes(r.dispatch)&&!r.live&&!r.stopped&&!active.has(r.anchor))
  const pending=ready.some(r=>!r.held)
  const failed=rows.some(r=>r.dispatch==='failed')
  if(leader==='summary'||pending)add('负责人','summary',leader==='summary'?'正在汇总结果':'等待汇总回执')
  else if(leader==='running')add('负责人','running','正在处理')
  if(ready.some(r=>r.held))add('负责人','paused','已暂停汇总')
  if(failed)add('负责人','failed','汇总失败')
  const liveItems=new Map()
  for(const r of rows){
    add(r.name||'团队成员',...memberState(inbox&&r.needsInput?{...r,needsInput:false}:r))
    if(r.live)liveItems.set(r,items.at(-1))
  }
  for(const w of workflows){
    if(w.draft)add('多步计划','approval',w.draft+' 步待确认')
    if(w.mode==='halt'){add('多步计划','stopped','已停止');continue}
    if(inbox?.checks?.includes(w.id)&&w.mode!=='hold'&&(!w.phase||w.following)){
      add('负责人','waiting','等待核对变更交付')
      if(w.phase)continue
    }
    if(w.phase&&!w.archived&&!w.draft){
      const nodes=JSON.parse(w.stages),ids=[...new Set(nodes.map(n=>n[0]))]
      const stage=nodes.filter(n=>n[0]===w.phase)
      const step=(ids.indexOf(w.phase)+1)+'/'+ids.length
      const mark=(state,detail)=>items.push({state,detail,step,name:'整体计划 · '+step})
      if(!w.following||w.mode==='hold')mark('paused','已暂停')
      else if(!stage.length)mark('alert','步骤已变化')
      else if(stage.some(([,s])=>['failed','interrupted','rejected','cancelled'].includes(s)))mark('alert','当前步骤需处理')
      else if(stage.every(([,s])=>s==='done')){
        if(inbox?.decision)mark('decision','等待确认本步变更')
        else if(!w.accepted)mark('review','核对当前交付')
        else if(w.state==='done'&&!w.returningStep)mark('archive','最后一步已验收')
        else mark('advance','等待推进下一步')
      }else if(!rows.some(r=>r.anchor===w.anchor&&r.live))mark('waiting','等待当前步骤执行')
      else for(const [r,item] of liveItems)if(r.anchor===w.anchor)item.step=step
      continue
    }
    if(w.state!=='active')continue
    // There is no single focus for an automatic plan. Label each live run
    // with its own phase, including when independent phases run in parallel.
    if(!w.phase&&w.stages){
      const nodes=JSON.parse(w.stages),ids=[...new Set(nodes.map(n=>n[0]))]
      for(const [r,item] of liveItems)if(r.anchor===w.anchor){
        const node=nodes.find(n=>n[2]===r.run)
        if(node)item.step=(ids.indexOf(node[0])+1)+'/'+ids.length
      }
    }
    if(w.mode==='hold')add('多步计划','paused','已暂停后续步骤')
    else if(w.remaining>0&&!rows.some(r=>r.anchor===w.anchor&&!r.live&&r.status!=='done'))
      add('多步计划','waiting',w.remaining+' 步等待执行')
    else if(w.remaining===0&&!active.has(w.anchor)&&!inbox?.checks?.includes(w.id)&&
      !rows.some(r=>r.anchor===w.anchor&&r.status!=='done'))add('多步计划','waiting','等待核对交付')
  }
  if(inbox?.checks?.some(id=>!workflows.some(w=>w.id===id)))add('负责人','waiting','等待核对变更交付')
  if(!items.length&&!inbox?.pending)return
  items.sort((a,b)=>order.indexOf(a.state)-order.indexOf(b.state))
  const first=items[0]
  const waiting=inbox?.pending||0
  const state=waiting&&(!first||first.state==='done')?inbox.kind:first.state
  return {state,...first?.step?{step:first.step}:{},...waiting?{pending:waiting}:{},
    count:items.filter(i=>i.state===state).length||waiting,total:items.length,
    done:items.filter(i=>i.state==='done').length,items:items.slice(0,8)}
}

// A leader can answer without creating a thread. Only a completed host
// turn with a final public answer qualifies. Never retain message bodies.
function terminalTurn(events,scan={}){
  let {ended=false,answered=false}=scan
  scan.more=false
  for(let i=events.length-1;i>=0;i--){
    const {type,data}=events[i]
    if(type==='turn/end'){
      if(ended)return
      const kind=data?.reason?.kind
      if(kind==='aborted')return 'stopped'
      if(kind==='error'||kind==='blocked')return 'failed'
      if(kind!=='completed')return
      ended=true
    }else if(type==='assistant/message'){
      if(!ended)return
      const content=data?.message?.content
      if(!data?.interrupted&&!content?.some(b=>b.type==='tool-call')&&
        content?.some(b=>b.type==='text'&&b.text?.trim()))answered=true
    }else if(type==='turn/start')return
    else if(type==='user/message'&&data?.source?.kind==='user')return answered?'done':undefined
  }
  Object.assign(scan,{ended,answered,more:true})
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
async function readTerminal(room,sid,stamp){
  const ob=await room.ctx.sessionQuery.observeSession(sid)
  try{
    if(ob?.header?.id!==sid||!Number.isSafeInteger(ob.cursor)||!ob.data?.readEvents)
      return rememberTurn(room,sid,stamp,undefined,4000)
    // A single tool-heavy turn can exceed a page. Carry two flags across
    // reads, never retain messages or cross an earlier turn boundary.
    let end=ob.cursor+1,state
    const scan={}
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
    const workflows=db.all(plans,session,route.team,route.bindingId)
    const cache=activityCache(room),stored=cache.get(session)
    const stamp=revision(room,session,route.team,route.bindingId)
    const inbox=stored?.stamp===stamp&&(!stored.until||stored.until>Date.now())?stored:null
    const summary=summarizeActivity(rows,workflows,leader,inbox)
    if(inbox?.unavailable&&summary?.state==='done')summary.state='alert'
    if(!inbox&&missing&&(rows.length||workflows.length||stored?.pending)){
      missing.push({session,stamp})
      if(summary?.state==='done')summary.state='checking'
    }
    if(summary)entries.push({...scope,...summary})
    else if(!rows.length&&!workflows.length){
      const live=agent?.session||room.ctx.sessions?.get?.(session)
      const saved=terminalCache(room).get(session)
      let state
      if(live?.snapshotEvents)state=rememberTurn(room,session,stamp,terminalTurn(live.snapshotEvents()))
      else{
        const until=saved?.stamp===stamp?saved.until:0
        if(until>Date.now())state=saved.state
        if(missing&&room.ctx.sessionQuery?.observeSession&&
          (until<=Date.now()||sessions.length>16&&saved?.state&&until-Date.now()<15000))
          missing.push({session,stamp,terminal:true,until})
      }
      if(state){
        const detail={done:'已完成',failed:'执行失败',stopped:'已停止'}[state]
        entries.push({...scope,state,count:1,total:1,done:Number(state==='done'),items:[{state,name:'负责人',detail}]})
      }else if(includeIdle||manualProgress)entries.push({...scope,state:'idle',count:0,total:0,done:0,items:[]})
    }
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
  const queue=[...new Map(missing.map(x=>[x.session,x])).values()]
    .sort((a,b)=>Number(!!a.terminal)-Number(!!b.terminal)||a.until-b.until)
  let full=0
  for(const {session,stamp,terminal} of queue.slice(0,10)){
    if(!terminal&&full++>=2)continue
    if(loads.has(session)){waiting.push(loads.get(session));continue}
    if(loads.size>=2&&terminal&&waiting.length)await Promise.all(waiting.splice(0))
    if(loads.size>=2||room.closing)break
    const data=activityCache(room)
    const request=(terminal?readTerminal(room,session,stamp).catch(()=>rememberTurn(room,session,stamp,undefined,4000)):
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
  return sessionActivity(room,sessions,[],includeIdle)
}
