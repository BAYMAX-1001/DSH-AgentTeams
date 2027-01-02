import {MemberToolGrants,localEscalation} from './member-tool-grants.js'
import {promptKey} from './prompt-replies.js'
import {audit,charge,gate,signature,veto} from './policy.js'
import {installEvidence} from './task-evidence.js'
import {ExecutionLog,publicToolName} from './execution-log.js'
import {extendDeadline,markDeadlineProgress} from './deadline.js'
import {field,need,Notice,route,routeKey} from './store.js'
import {agentPresetId} from './presets.js'
import {mainModel} from './group-model.js'
import {workSummary} from './group-work-summary.js'
import {CompressionStats} from './compaction-policy.js'

const stale='原群、分支或成员已变化，请回到原群刷新后核对'
const unsupported='当前 DSH 未提供手动压缩服务，群历史保持不变'
const busy='仅能压缩已结束任务的空闲分支，请先处理待办和新消息'
const live=new Set(['queued','running','recovering','approval'])
const count=n=>Number.isSafeInteger(n)&&n>=0?n:null
const short=(s,n=120)=>typeof s==='string'?s.trim().slice(0,n)||null:null
const pageSize=20
const retryReasons={RATE_LIMIT:'限流',TIMEOUT:'超时',UNAVAILABLE:'暂不可用',NETWORK:'网络异常',
  SERVER:'服务异常',SERVER_ERROR:'服务异常',STREAM_CLOSED:'连接关闭',TRANSPORT:'传输异常'}
const compactErrors={busy,changed:'分支历史已变化，请刷新后核对',cancelled:'本次压缩已取消',
  summary:'未生成有效摘要，请查看原始会话',commit:'压缩未完整提交，请核对原始会话后再试',
  persistence:'已生成摘要但保存失败，请核对原始会话'}
const offsetOf=p=>{
  const n=p.offset??0
  need(count(n)!==null,'请提供有效的起始位置')
  return n
}

// DSH's append-only log uses zero-based, half-open ranges. Reading the
// entire frozen snapshot after each append would copy all prior events.
// Older adapters without a sequence cursor expose only an array.
function approvalEvents(session){
  const length=count(session.seq)
  if(length===null)return session.snapshotEvents()
  let start=length,page
  return {length,at(i){
    if(i<start){
      start=Math.max(0,i-31)
      page=session.snapshotEvents(start,i+1)
      if(page.length===length)start=0
      else need(page.length===i+1-start,stale)
    }
    return page[i-start]
  }}
}

// The host owns its retry policy. Persist only counters and route facts from
// committed events, never the provider payload, arguments or reasoning.
function update(sample,event){
  const d=event.data||{}
  switch(event.type){
    case 'request/header':
    case 'assistant/message': {
      const reply=event.type==='assistant/message'
      const route=reply?d.message?.source:d.header?.config
      if(route?.model){
        sample.model=short(route.model,200)
        sample.provider=short(route.provider)
        sample.modelSource=reply?'response':'request'
      }
      if(reply){
        const u=d.usage
        if(count(u?.inputTokens)!==null)
          sample.pressureTokens=count(u.inputTokens+(u.cacheReadTokens??0)+(u.cacheWriteTokens??0))
        sample.pending=null
      }
      break
    }
    case 'request/context':
      sample.contextWindow=count(d.contextWindow)||null
      break
    case 'llm/retry':
      if(!count(d.retry))return false
      sample.scheduled++
      sample.pending={phase:'waiting',retry:d.retry,maxRetries:count(d.maxRetries),
        mode:d.mode==='always'?'always':d.mode==='normal'?'normal':null,
        delayMs:Number.isFinite(d.delayMs)&&d.delayMs>=0?Math.round(d.delayMs):null,
        reason:Object.hasOwn(retryReasons,d.failure?.code)?retryReasons[d.failure.code]:null}
      break
    case 'llm/retry-started':
      if(!count(d.retry))return false
      sample.started++
      sample.pending={...sample.pending,phase:'retrying',retry:d.retry}
      break
    case 'step/start':
    case 'turn/end':
      sample.pending=null
      break
    default:return false
  }
  return true
}

export class GroupMonitor{
  constructor(group){
    this.group=group
    this.room=group.room
    this.db=group.db
    this.ctx=group.ctx
    this.active=new WeakMap()
    this.stop=new AbortController()
    this.compacting=new Map()
    this.compression=new CompressionStats(this.ctx,this.db)
    this.toolGrants=new MemberToolGrants(this)
    installEvidence(this.db)
    this.log=new ExecutionLog(this.db,markDeadlineProgress)
    this.db.db.exec(`CREATE TABLE IF NOT EXISTS group_samples(
      run TEXT NOT NULL,request TEXT NOT NULL,seq INTEGER NOT NULL,data TEXT NOT NULL,
      PRIMARY KEY(run,request),FOREIGN KEY(run,request) REFERENCES group_deliveries(run,request));
      CREATE INDEX IF NOT EXISTS group_delivery_branch ON group_deliveries(branch,request);
      CREATE INDEX IF NOT EXISTS group_runs_kind ON team_session_runs(kind,created);`)
  }
  close(){this.stop.abort();this.toolGrants.pending.clear();this.log.close()}
  deadline(event){
    if(!this.stop.signal.aborted)this.log.deadline(event)
  }
  stream({agent,frame}){
    if(this.stop.signal.aborted)return
    try{this.log.stream(this.active.get(agent?.session),frame)}catch{}
  }
  observe(session,event){
    if(!this.stop.signal.aborted&&(event.type.startsWith('compaction/')||
      event.type==='user/message'&&event.data?.source?.kind==='compact-checkpoint')){
      try{this.compression.observe(session,event,this.active.get(session)?.request)}
      catch{this.ctx.logger?.warn?.('未记录本次上下文用量')}
    }
    if(this.stop.signal.aborted||session?.header?.origin!=='side'||count(event?.seq)===null||
      session.header.id&&session.header.id!==session.id)return
    try{
      const id=session.id,parent=session.header.parentSession
      if(event.type==='approval/decided')this.toolGrants.decided(session,event.data)
      if(event.type==='turn/end')this.toolGrants.withdraw(session)
      if(event.type==='compaction/summary'){
        const link=this.compacting.get(session)
        const {provider,model,usage}=event.data
        if(link&&usage)charge(this.db,id,{seq:event.seq,time:event.time,data:{usage,message:{source:{provider,model}}}},link)
        return
      }
      if(event.type==='user/message'&&event.data?.source?.rpcId){
        const request=event.data.source.rpcId
        // A replayed acknowledgement must not rewind the observed sequence,
        // discard a live stream cursor or replace the current waiting phase.
        const current=this.active.get(session)
        if(current&&(current.request===request||event.seq<=current.seq))return
        const row=this.db.get(`SELECT d.run,r.thread FROM group_deliveries d
          JOIN team_session_runs r ON r.run=d.run AND r.session=? AND r.kind IN ('mention','group')
          JOIN links l ON l.thread=r.thread AND l.agent=r.member AND l.session=d.branch
          JOIN stages s ON s.run=d.run AND s.agent=r.member AND s.request=d.request AND s.state='running'
          JOIN threads t ON t.id=r.thread AND t.owner=r.team AND t.run=r.run AND t.status='running'
          WHERE d.branch=? AND d.request=?`,parent,id,request)
        if(row){
          // DSH may not resolve prompt() until the whole turn has finished.
          // The committed input on the bound branch is the first real receipt.
          this.group.control?.received(row.run,request,session,event)
          const previous=this.db.get('SELECT seq,data FROM group_samples WHERE run=? AND request=?',row.run,request)
          this.active.set(session,{run:row.run,thread:row.thread,request,seq:previous?.seq??event.seq,
            approvalRange:count(session.seq)!==null?{input:event.seq,end:event.seq+1}:null,
            sample:previous?JSON.parse(previous.data):{scheduled:0,started:0,pending:null}})
          if(!previous)this.log.event(this.active.get(session),event.type,Date.now())
        }
        return
      }
      const active=this.active.get(session)
      if(!active||event.seq<=active.seq)return
      active.seq=event.seq
      // Never advance over a publication gap. The next lookup must inspect
      // that suffix for another request or a turn boundary before skipping it.
      if(active.approvalRange?.end===event.seq&&count(session.seq)!==null)active.approvalRange.end++
      // A request belongs to its live branch, even if another DSH window is
      // handling the approval. Never restore an old prompt from persisted data.
      if(event.type==='approval/asked'&&event.data?.id)(active.permissions??=new Set()).add(event.data.id)
      if(event.type==='approval/decided')active.permissions?.delete(event.data?.id)
      if(event.type==='turn/end')this.active.delete(session)
      const finished=event.type==='compaction/end'
      if(event.type!=='user/message')this.log.event(active,finished&&event.data?.error?'compaction/failed':event.type,Date.now())
      if(finished)active.sample.compression=this.compression.view(id,active.request)
      if(!update(active.sample,event)&&!finished)return
      // A disconnected driver may still emit a late retry or model response.
      // Only the live request may change the persisted sample for this run.
      this.db.sql(`INSERT INTO group_samples SELECT ?,?,?,? WHERE EXISTS(
          SELECT 1 FROM stages s JOIN threads t ON t.run=s.run AND t.id=?
          WHERE s.run=? AND s.request=? AND s.state='running' AND t.status='running')
        ON CONFLICT(run,request) DO UPDATE
        SET seq=excluded.seq,data=excluded.data WHERE excluded.seq>group_samples.seq`,
        active.run,active.request,event.seq,JSON.stringify(active.sample),active.thread,active.run,active.request)
    }catch{
      // A missing optional measurement must never break host event publication.
      this.active.delete(session)
    }
  }
  // Both the owner view and group_status use these exact, bounded public
  // records. No additional lookups per tool, token or model response.
  decorate(data){
    if(!data.projects.length)return
    const args=[data.sessionId,data.team]
    const attachLog=this.log.views(...args,data.bindingId)
    const phases=new Map()
    for(const w of data.workflows||[]){
      const order=new Map()
      for(const t of w.tasks){
        const id=t.phase||t.stageId||t.id
        if(!order.has(id))order.set(id,order.size+1)
      }
      for(const t of w.tasks)if(t.run&&!t.supersededBy){
        const position=order.get(t.phase||t.stageId||t.id)
        phases.set(t.run,{workflow:w.id,node:t.id,position,total:order.size,title:short(t.phaseTitle,60)})
      }
    }
    const samples=new Map(),tools=new Map(),nodes=new Map(),waiting=new Map(),attempts=new Map()
    const projects=new Map(data.projects.map(p=>[p.run,p]))
    const decisions=new Map(),previous=new Map()
    for(const {run,action,reason,nextRun,answered,binding,fingerprint} of this.group.review.decisions(...args)){
      const ask=action==='ask'&&!nextRun&&binding===data.bindingId
      decisions.set(run,{action,reason,nextRun,...ask&&(answered?{answered:true}:
        {replyKey144:promptKey(data.sessionId,binding,'review',run,fingerprint)})})
      if(nextRun)previous.set(nextRun,run)
    }
    for(const chain of data.callChains)for(const node of chain.nodes){
      nodes.set(node.run,{...node,goal:chain.key,source:chain.source})
      if(node.via==='delegate'&&projects.get(node.run)?.status==='running'){
        if(!waiting.has(node.parent))waiting.set(node.parent,[])
        waiting.get(node.parent).push(node.run)
      }
    }
    for(const row of this.db.all(`SELECT r.run,s.request,s.attempt,z.data FROM team_session_runs r
      JOIN stages s ON s.run=r.run AND s.agent=r.member
      LEFT JOIN group_samples z ON z.run=s.run AND z.request=s.request
      WHERE r.session=? AND r.team=? ORDER BY s.seq`,...args)){
      const sample=row.data&&JSON.parse(row.data)
      const entry=samples.get(row.run)||{calls:0,attempts:1,scheduled:0,started:0,complete:true}
      entry.calls+=row.attempt
      entry.attempts+=Math.max(0,row.attempt-1)
      if(!sample)entry.complete=false
      entry.scheduled+=sample?.scheduled||0
      entry.started+=sample?.started||0
      entry.latest=sample
      samples.set(row.run,entry)
    }
    for(const t of this.db.all(`SELECT e.run,e.name,e.state,e.started,e.ended,e.request FROM team_session_runs r
      JOIN workspace_tool_events e ON e.id IN (SELECT x.id FROM workspace_tool_events x
        WHERE x.run=r.run AND x.agent=r.member ORDER BY x.id DESC LIMIT 3)
      WHERE r.session=? AND r.team=? ORDER BY e.id DESC`,...args)){
      if(!tools.has(t.run))tools.set(t.run,[])
      const p=projects.get(t.run)
      const interrupted=t.state==='running'&&(p?.status!=='running'||p.receipt?.request!==t.request)
      tools.get(t.run).push({name:publicToolName(t.name),state:interrupted?'interrupted':t.state,
        elapsedMs:interrupted?null:Math.max(0,(t.ended??Date.now())-t.started)})
    }
    let snapshot
    const message=new Map(data.group.map(m=>[m.key,m]))
    const input=new Map(data.group.filter(m=>m.kind==='user').map(m=>[m.run,m]))
    for(const p of data.projects){
      const r=p.receipt,node=nodes.get(p.run)
      if(!r||!node)continue
      const record=samples.get(p.run),s=record?.latest
      // A replacement gets a fresh run. Supplements on the same run are
      // distinct turns and must not increase the retry/attempt ordinal.
      const branchAttempts=(attempts.get(r.previousRun)||0)+(record?.calls?record.attempts:0)
      attempts.set(p.run,branchAttempts)
      const pending=p.status==='running'?s?.pending:null
      const upstream=(p.parents?.length?p.parents:node.parent?[node.parent]:[]).filter(id=>projects.has(id))
      const children=waiting.get(p.run)||[]
      const title=input.get(p.run),source=message.get(node.source)
      const task=title?.deleted||source?.deleted?null:short(title?.edited?title.text:p.todo||title?.text||source?.text,180)
      const quality=p.quality
      const branch=p.status==='running'&&p.sessionId&&this.active.get(this.ctx.agents?.get?.(p.sessionId)?.session)
      const permission=!!(branch&&branch.run===p.run&&branch.request===r.request&&branch.permissions?.size)
      const label=['stopping','paused'].includes(r.state)?r.label:permission?'待工具授权':pending?.phase==='waiting'?'等待请求重试':
        pending?.phase==='retrying'?'请求重试中':children.length?'等待回复':r.label
      const parentNames=upstream.map(id=>projects.get(id)?.name).filter(Boolean)
      const reason=label==='待工具授权'?'请在主会话核对成员申请的工具操作，若由其他 DSH 窗口接收，请到接收窗口处理。':
        ['writer_wait','member_wait'].includes(r.code)?short(r.detail):
        label===r.label&&r.state==='queued'&&parentNames.length?'等待 '+parentNames.join('、')+' 交付':
        label==='等待回复'?'等待 '+children.map(id=>projects.get(id)?.name).join('、')+' 回复':
        pending?.reason||short(r.detail)
      p.execution={run:p.run,goal:node.goal,task,member:p.member,name:p.name,status:p.status,state:r.state,
        label,reason,accepted:r.accepted,delivered:r.state==='done',approval:p.status==='approval'?
          (p.waiting?.slot==='final'?'待确认交付':'待审批'):null,
        upstream,waitingFor:children,progress:short(p.progress?.at(-1)?.text,240),
        actualModel:s?.model??null,provider:s?.provider??null,modelSource:s?.modelSource??null,
        branchAttempts,turns:record?.calls??0,previousRun:r.previousRun||null,nextRun:r.nextRun||null,
        llmRetry:record?.complete?{scheduled:record.scheduled,started:record.started,current:pending??null}:null,
        elapsedMs:r.started!=null?r.elapsedMs:null,tokens:r.tokens??null,
        toolCount:r.toolCount,tools:tools.get(p.run)||[],
        context:{pressureTokens:s?.pressureTokens??null,contextWindow:s?.contextWindow??null,
          ...s?.compression&&{compression:s.compression}},
        quality:quality?{status:quality.status,label:short(quality.label),issue:short(quality.issues?.[0])}:null,
        leaderReview:decisions.get(p.run),followupOf:previous.get(p.run),actions:[...r.actions]}
      attachLog(p.execution,p.progress?.at(-1))
      if(task!==null&&r.request&&r.started&&r.ended&&!p.execution.monitor?.events?.length)
        p.execution.historyMissing=true
      const phase=phases.get(p.run),activity=p.execution.monitor?.activity
      if(p.status==='running'&&!['paused','stopping','replaced'].includes(r.state)){
        const wait=['writer_wait','member_wait'].includes(r.code)?r.label:pending?.phase==='waiting'||!pending&&children.length?label:
          !r.accepted?'等待接单':activity?.phase==='等待模型'?'等待模型响应':null
        if(wait)Object.assign(p.execution,{waiting:true,label:wait})
      }
      if(activity&&phase&&phase.workflow===p.workflow&&phase.node===p.node){
        activity.stage='计划第 '+phase.position+' / '+phase.total+' 步'+(phase.title?' · '+phase.title:'')
      }
      // Only a currently available review action can move a failure out
      // of the user's inbox. Recompute from the same receipt as group_review.
      const request=message.get(p.anchor)
      if(p.status==='blocked'&&['pending','sent'].includes(p.dispatchState)&&r.actions.includes('retry')&&
        !r.toolCount&&!r.paused&&task&&!request?.edited&&!request?.deleted&&request?.text){
        const row=this.group.control.row(data.sessionId,p.run),spec=this.group.review.spec(p.run)
        if(row&&spec){
          snapshot??=this.db.snapshot(data.team)
          if(this.group.review.options(row,p,snapshot,spec,request.text).includes('retry'))p.execution.leaderCanRetry=true
        }
      }
      p.workStatus=workSummary(p,message,projects,!title?.edited&&!source?.edited&&!request?.edited)
      // The compaction capability, version and branch ID are owner-only.
      p.compact=this.capability(p)
    }
  }
  async status(sid,args={},anchor){
    const offset=offsetOf(args)
    const run=args.run==null?null:field(args.run,128)
    const source=this.group.current(sid)
    const data=await this.room.sessionInfo(sid)
    const catalog=await this.room.runtime.catalog()
    this.group.current(sid,source.bindingId)
    need(data.canPost&&data.team===source.team&&data.sessionId===sid,stale)
    const roster=this.room.flow.health.roster(sid,source.bindingId)
    const snap=this.db.snapshot(source.team,sid,source.bindingId)
    // Count every active job in this root, independent of the details page.
    // A result turn may see aggregate load but only its own task details.
    const load=new Map(roster.map(m=>[m.id,{running:0,queued:0,approval:0,recovering:0}]))
    for(const p of data.projects)if(live.has(p.status)&&load.has(p.member))load.get(p.member)[p.status]++
    const entries=data.projects.filter(p=>p.execution&&(!run||run===p.run)&&(!anchor||p.anchor===anchor))
      .sort((a,b)=>Number(live.has(b.status))-Number(live.has(a.status))||b.created-a.created)
    const visible=entries.slice(offset,offset+pageSize)
    if(run)need(visible.length,'本群找不到该任务号')
    for(const p of visible){
      const x=p.execution
      // The model cannot grant itself extra time or see Web control tickets.
      if(x.monitor)delete x.monitor.extension
      // File verification is an owner diagnostic. Tool status never grants
      // access to another member's write evidence or a reason to replay it.
      if(x.monitor?.checkpoint){
        for(const field of ['writes','writeIssue','recheckedAt','revision'])delete x.monitor.checkpoint[field]
      }
      const report=p.progress?.at(-1)
      if(x.task!==null&&report&&(report.steps?.length||report.blocker)){
        x.lastReport={time:report.time,steps:report.steps||[],blocker:report.blocker||null}
      }
      if(!x.quality&&p.workflow&&this.group.quality){
        const q=this.group.quality.result(p.run)
        if(q)x.quality={status:q.status,label:short(q.label),issue:short(q.issues?.[0])}
      }
    }
    return roster.map(member=>{
      const actor=snap.agents.find(a=>a.id===member.id)
      const selected=member.leader?mainModel(this.room,sid,actor):actor
      const effort=member.leader?selected.reasoningEffort:actor.effort
      let model
      try{model=route({...selected,effort},catalog)}catch(error){if(!(error instanceof Notice))throw error}
      const available=actor.enabled&&!!model&&(!actor.vision||!!model.image)&&!gate(this.db,snap,actor,selected)
      const tools=['read','read_image','glob','grep','write','edit','web_search','web_fetch','pwsh','bash']
      return {...member,role:short(actor.role,500),duty:short(actor.duty,500),provider:selected.provider,model:selected.model,
        effort:effort||null,enabled:actor.enabled,modelAvailable:!!model,vision:!!model?.image,
        policy:actor.policy,permittedTools:tools.filter(name=>!veto(actor,name,{})),load:load.get(actor.id),
        assignable:available&&!member.leader&&!veto(snap.agents.find(a=>a.id===snap.leader),'team_dispatch',{}),
        executions:visible.filter(p=>p.member===member.id).map(p=>p.execution),
        nextOffset:entries.length>offset+pageSize?offset+pageSize:null}
    })
  }
  service(agent){
    // An isolated preset may not export its service to the root. Cordis
    // rejects reading an undeclared property even when get() returned nothing.
    return agent?.ctx?.get?.('compaction')??(this.ctx.get?this.ctx.get('compaction'):this.ctx.compaction)
  }
  // Owner Web endpoints only. They are never injected into a prompt, the
  // per-session cache, an export or the model's group_status tool.
  async extend(p){
    const sid=field(p.session,128),run=field(p.run,128),request=field(p.request,128)
    need([15,30,60].includes(p.minutes)&&count(p.revision)!==null,'请选择延长 15、30 或 60 分钟')
    const source=await this.room.workspace.checkSource(sid)
    need(source.kind==='team'&&source.bindingId===p.bindingId&&source.team===p.team,stale)
    const {session}=await this.room.sessions.check(sid,p.team)
    const root=this.group.current(sid,p.bindingId)
    need(!this.stop.signal.aborted&&root.team===p.team&&this.room.sessions.current(this.room.sessions.binding(sid),session),stale)
    const row=this.group.control.row(sid,run)
    const ended='本轮执行已结束或已换轮，请刷新查看当前状态。已超时的分工请先核对执行结果。'
    need(row&&row.team===p.team&&row.status==='running'&&!this.group.control.isStopped(sid,run),ended)
    const snap=this.db.snapshot(row.team),member=snap.agents.find(m=>m.id===row.member)
    need(member?.enabled,stale)
    const reason=gate(this.db,snap,member)
    need(!reason,reason)
    const receipt=this.group.control.receipt(row,snap)
    need(receipt.request===request&&!receipt.nextRun&&receipt.actions.includes('stop')&&
      this.db.get("SELECT 1 FROM stages WHERE run=? AND request=? AND agent=? AND state='running'",run,request,row.member),ended)
    const grant=extendDeadline(run,request,p.revision,p.minutes)
    need(grant,'当前时限已变化或已到期，请刷新后核对，未重复延长。')
    audit(this.db,row.thread,'用户','延长分工时限',member.name+' · '+p.minutes+' 分钟 · '+new Date(grant.deadlineAt).toISOString())
    return grant
  }
  async overview(p){
    const offset=offsetOf(p),history=p.history===true
    const origin=await this.room.workspace.checkSource(field(p.session,128))
    need(origin.kind==='team'&&origin.bindingId===p.bindingId&&origin.team===p.team,stale)
    const rows=this.db.all(`SELECT r.session,r.team,r.run,r.thread,r.member,r.created,c.binding,
      t.status,t.updated,g.parent,b.name teamName,
      CASE WHEN g.parent IS NOT NULL THEN (SELECT json_extract(a.value,'$.name') FROM json_each(t.snapshot,'$.agents') a
        WHERE json_extract(a.value,'$.id')=g.sender LIMIT 1) END parentName,
      (SELECT json_extract(a.value,'$.name') FROM json_each(t.snapshot,'$.agents') a
        WHERE json_extract(a.value,'$.id')=r.member LIMIT 1) name
      FROM team_session_runs r JOIN threads t ON t.id=r.thread AND t.owner=r.team AND t.run=r.run
      JOIN jobs j ON j.run=r.run AND j.thread=r.thread AND j.origin IS NULL
      JOIN conversation_routes c ON c.session=r.session AND c.current=1 AND c.kind='team' AND c.state='ready'
      JOIN workspace_bindings w ON w.id=c.binding AND w.team=r.team AND w.active<>0
      JOIN profiles b ON b.id=r.team AND b.kind='team'
      LEFT JOIN group_jobs g ON g.run=r.run AND g.session=r.session
      WHERE (r.kind='mention' OR r.kind='group' AND g.run IS NOT NULL)
      AND (t.status IN ('running','approval','queued','recovering'))=?
      ORDER BY t.updated DESC,r.rowid DESC LIMIT ? OFFSET ?`,history?0:1,pageSize+1,offset)
    const page=rows.slice(0,pageSize)
    const checked=new Map()
    await Promise.all([...new Set(page.map(r=>r.session))].map(async id=>{
      try{checked.set(id,await this.room.workspace.checkSource(id))}catch{}
    }))
    this.group.current(p.session,p.bindingId)
    const items=[]
    for(const item of page){
      const {session,team,run,thread,binding}=item,source=checked.get(session)
      if(!source||source.kind!=='team'||source.bindingId!==binding||source.team!==team)continue
      const row=this.group.control.row(session,run)
      if(!row||row.team!==team||row.thread!==thread||live.has(row.status)===history)continue
      const receipt=this.group.control.receipt(row,this.db.snapshot(team))
      const input=this.db.get(`SELECT substr(coalesce(json_extract(k.data,'$.text'),json_extract(m.data,'$.text')),1,100) title,
        json_extract(k.data,'$.deleted') deleted FROM messages m
        LEFT JOIN group_marks k ON k.session=? AND k.item='m:'||m.seq
        WHERE m.thread=? AND json_extract(m.data,'$.run')=? AND json_extract(m.data,'$.kind')='user'
        ORDER BY m.seq LIMIT 1`,session,thread,run)
      const sample=this.db.get('SELECT data FROM group_samples WHERE run=? AND request=?',run,receipt.request??null)
      const retry=sample&&JSON.parse(sample.data).pending
      const child=row.status==='running'&&this.db.get(`SELECT 1 FROM group_jobs g JOIN threads t ON t.run=g.run
        WHERE g.session=? AND g.parent=? AND t.status='running' LIMIT 1`,session,run)
      const label=receipt.state==='accepted'&&retry?retry.phase==='waiting'?'等待请求重试':'请求重试中':
        receipt.state==='accepted'&&child?'等待回复':receipt.label
      items.push({session,team,bindingId:binding,run,thread,name:item.name,workspace:short(source.workspaceName),
        ...item.parent&&{parent:item.parent,parentName:item.parentName,replica:row.member===row.sender},
        teamName:item.teamName,updated:row.updated,status:row.status,label,
        reason:label===receipt.label?short(receipt.detail):short(retry?.reason),
        title:input?.deleted?'此消息已移除':input?.title||'群内任务'})
    }
    return {items,offset,nextOffset:rows.length>pageSize?offset+pageSize:null}
  }
  async locate(p){
    const session=field(p.session,128),run=field(p.run,128)
    const source=await this.room.workspace.checkSource(session)
    need(source.kind==='team'&&source.bindingId===p.bindingId&&source.team===p.team,stale)
    const row=this.group.control.row(session,run)
    need(row&&row.team===p.team&&row.thread===p.thread,stale)
    return {sessionId:session,thread:row.thread,run}
  }
  capability(p,locked=false){
    const pool=this.room.runtime.branches,id=p.sessionId
    if(typeof this.service(this.ctx.agents?.get?.(id))?.compactNow!=='function')return {reason:unsupported}
    if(!id||live.has(p.status)||this.room.flow.active.has(p.thread)||p.receipt?.nextRun)return {reason:busy}
    const agent=this.ctx.agents?.get?.(id)
    if(!pool||pool.closed||!agent||pool.owned.get(id)?.agent!==agent)
      return {reason:'分支已休眠或由其他入口管理，当前无法压缩'}
    if(!locked&&pool.locks.has(id)||agent.status!=='idle'||agent.inbox?.nextStep?.length||agent.inbox?.nextTurn?.length||
      this.ctx.workspaceRegistry?.archivedSessionIds?.includes(id))return {reason:busy}
    return {allowed:true,seq:agent.session.seq}
  }
  // Owner-only, read-only preview. The DSH pending interaction remains the
  // only authority that can answer. Do not persist command text in team data.
  toolApproval(p,internal=false){
    const sid=field(p.session,128),run=field(p.run,128)
    const source=this.group.current(sid,field(p.bindingId,128))
    need(source.team===p.team&&p.branch!==sid&&!this.stop.signal.aborted,stale)
    const row=this.db.get(`SELECT d.request FROM group_deliveries d
      JOIN team_session_runs r ON r.run=d.run AND r.session=? AND r.team=? AND r.member=?
      JOIN links l ON l.thread=r.thread AND l.agent=r.member AND l.session=d.branch
      JOIN stages s ON s.run=d.run AND s.agent=r.member AND s.request=d.request AND s.state='running'
      JOIN threads t ON t.id=r.thread AND t.owner=r.team AND t.run=r.run AND t.status='running'
      WHERE d.run=? AND d.branch=? AND d.accepted IS NOT NULL`,sid,p.team,field(p.member,128),run,field(p.branch,128))
    const session=row&&this.ctx.agents?.get(p.branch)?.session,h=session?.header
    need(h?.origin==='side'&&!h.isSeeded&&h.id===p.branch&&h.parentSession===sid&&session.id===p.branch,stale)
    const events=approvalEvents(session),active=this.active.get(session)
    const current=active?.request===row.request&&active.run===run?active:null
    const range=current?.approvalRange
    const decided=new Set()
    let ask,call
    for(let i=events.length-1;i>=0;i--){
      // Only the interval known to contain no intervening RPC or turn end
      // can be skipped. Re-read the input, latest live ask and its actual
      // tool call every time, including previews and acknowledgements.
      if(ask&&call&&range?.end<=events.length&&i<range.end&&i>range.input)i=range.input
      const {type,data}=events.at(i)
      if(type==='turn/end')break
      if(type==='approval/decided'&&!ask)decided.add(data.id)
      if(type==='approval/asked'&&!decided.has(data.id)&&data.toolName===p.tool&&
        (data.callId??null)===(p.callId??null)&&!ask)ask=data
      if(type==='tool/call'&&ask?.callId&&data.callId===ask.callId&&data.name===p.tool&&!call)call=data
      if(type!=='user/message'||!data.source?.rpcId)continue
      need(data.source.rpcId===row.request&&ask&&typeof ask.id==='string',stale)
      if(current)current.approvalRange={input:i,end:events.length}
      let args=call?.arguments
      if(typeof args==='string')try{args=JSON.parse(args)}catch{args=null}
      const value=p.tool==='terminal_send'?args?.text:args?.command??args?.file_path
      // Never display a truncated command as the basis for a grant.
      const detail=typeof value==='string'&&value.length<=8192?value:''
      const preview={ticket:ask.id,detail,needsOriginal:!detail&&/^(?:bash|pwsh|powershell|shell|exec|terminal_send|write|edit|read)$/i.test(p.tool)}
      const mode=detail&&localEscalation(p.tool,args,ask)
      if(internal)return {...preview,reason:ask.reason,mode}
      return this.toolGrants.offer(p,preview,mode,ask.reason)
    }
    throw new Notice(stale)
  }
  async compact(p){
    need(p.confirmed===true&&count(p.seq)!==null,'请确认压缩本次成员分支')
    const sid=field(p.session,128),run=field(p.run,128)
    const source=await this.room.workspace.checkSource(sid)
    need(source.kind==='team'&&source.bindingId===p.bindingId&&source.team===p.team,stale)
    const {session}=await this.room.sessions.check(sid,p.team)
    const pool=this.room.runtime.branches
    const verify=locked=>{
      this.group.current(sid,p.bindingId)
      need(!this.stop.signal.aborted&&this.room.sessions.current(this.room.sessions.binding(sid),session),stale)
      const row=this.group.control.row(sid,run)
      need(row&&row.team===p.team&&row.thread===p.thread&&row.session===sid,stale)
      const snap=this.db.snapshot(row.team),receipt=this.group.control.receipt(row,snap)
      need(receipt.version===p.version&&!receipt.nextRun,stale)
      const link=this.db.get(`SELECT b.session,b.preset,b.cwd,t.snapshot FROM managed_branches b
        JOIN links l ON l.session=b.session AND l.agent=b.agent JOIN threads t ON t.id=l.thread
        WHERE b.parent=? AND b.agent=? AND l.thread=? AND t.run=?`,sid,row.member,row.thread,run)
      need(link&&link.session===p.branch,stale)
      const cap=this.capability({...row,sessionId:link.session,receipt},locked)
      need(cap.allowed,cap.reason)
      const agent=this.ctx.agents.get(link.session),h=agent.session.header
      const member=snap.agents.find(m=>m.id===row.member),original=JSON.parse(link.snapshot)
      const before=original.agents.find(m=>m.id===row.member)
      need(member?.enabled&&before&&signature(snap,member)===signature(original,before)&&
        agent.session.id===link.session&&h.id===link.session&&h.parentSession===sid&&h.origin==='side'&&!h.isSeeded&&
        h.agentPreset===agentPresetId(member.id)&&link.preset===h.agentPreset&&link.cwd===h.cwd&&
        (this.ctx.agentPresets?.presetForSession?.(agent.session)??h.agentPreset)===h.agentPreset&&
        routeKey(agent.model.current())===routeKey(member)&&agent.session.seq===p.seq,stale)
      const reason=gate(this.db,snap,member)
      need(!reason,reason)
      return {row,agent}
    }
    verify(false)
    return pool.locked(p.branch,async()=>{
      const {row,agent}=verify(true)
      this.compacting.set(agent.session,{thread:row.thread,agent:row.member,owner:row.team})
      try{
        const result=await this.service(agent).compactNow(agent,this.stop.signal)
        const n=result?.shadowedSeqs?.length
        need(result===null||count(n)!==null,'未能确认压缩结果，请核对原始会话')
        audit(this.db,row.thread,'用户','压缩成员上下文',result===null?'没有可压缩的历史':n+' 项')
        const compression=this.compression.view(agent.session.id)
        return {count:n??0,tokens:count(result?.shadowedTokenCount),...result&&compression&&{compression}}
      }catch(e){
        if(e instanceof Notice)throw e
        throw new Notice(Object.hasOwn(compactErrors,e?.code)?compactErrors[e.code]:'压缩未完成，请核对原始会话')
      }finally{this.compacting.delete(agent.session)}
    })
  }
}
