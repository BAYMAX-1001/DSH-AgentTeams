import {field,need} from './store.js'
import {stageReferences} from './project-references.js'
import {veto} from './policy.js'
import {redact} from './team-generation.js'
import {stepSource,excerptText} from './workflow-text.js'
import {bindItems,effectiveChanges} from './workflow-current.js'

export const changeLimit=1024
export const changeTextLimit=16000
const phase=t=>t.phase||t.stageId||t.id
const stale='需求、步骤或分工已经变化，请重新核对。'
// Include all participants of a multi-member phase and follow actual DAG edges,
// not the order in which the cards happen to appear on screen.
export function affectedPhases(tasks,id,...prior){
  // Traverse the union, including paths that use one old and one new edge.
  // A removed edge cannot silently clear a requirement on an existing output.
  const edges=new Map()
  const connect=(from,to)=>{
    if(!edges.has(from))edges.set(from,new Set())
    edges.get(from).add(to)
  }
  const current=new Map(tasks.map(t=>[t.id,phase(t)]))
  for(const graph of [...prior,tasks]){
    const ids=new Map(graph.map(t=>[t.id,phase(t)]))
    for(const t of graph){
      for(const parent of t.after)if(ids.has(parent))connect(ids.get(parent),phase(t))
      if(current.has(t.id)){
        connect(phase(t),current.get(t.id))
        connect(current.get(t.id),phase(t))
      }
    }
  }
  const affected=new Set([id])
  for(const key of affected)for(const next of edges.get(key)||[])affected.add(next)
  return [...affected].filter(key=>tasks.some(t=>phase(t)===key)).map(key=>{
    const members=tasks.filter(t=>phase(t)===key)
    const t=members[0]
    return {id:key,name:t.phaseTitle||t.task,nodes:members.map(t=>t.id),started:members.some(t=>t.run)}
  })
}

// A material warning follows the actual inputs, not every member of a phase.
// For work already started, a pinned earlier attempt remains a distinct input.
function downstream(tasks,ids){
  const found=new Set(ids)
  for(let i=0;i<tasks.length;i++){
    const size=found.size
    for(const t of tasks)if(t.after.some(parent=>found.has(parent)))found.add(t.id)
    if(size===found.size)break
  }
  return tasks.filter(t=>found.has(t.id)&&!ids.includes(t.id)).map(t=>t.id)
}

export function materialVersions(tasks,{items,partial}){
  const byNode=new Map(tasks.map(t=>[t.id,t])),sources=new Map()
  for(const x of items){
    const task=byNode.get(x.node)
    if(!task)continue
    const key=x.material||x.id
    if(!sources.has(key))sources.set(key,{name:x.name,source:x.source,ordinal:x.ordinal,producer:x.producer,
      status:x.status,current:x.current,uses:[],direct:[]})
    const source=sources.get(key)
    if(x.status==='changed')source.status='changed'
    if(x.status!=='current'&&(x.dependency??x.read)&&!source.direct.includes(x.node))source.direct.push(x.node)
    source.uses.push({node:task.id,phase:phase(task),kind:task.kind,version:x.version,status:x.status,
      read:x.read,provided:x.provided,partial:x.partial})
  }
  const affected=new Set()
  for(const source of sources.values()){
    // A provided excerpt is a useful lead, never evidence of a tool read.
    // A withdrawn reference can only identify the duty to check.
    source.downstream=downstream(tasks,source.direct)
    for(const id of [...source.direct,...source.downstream])affected.add(id)
    if(source.status!=='current'||partial)continue
    const read=source.uses.filter(u=>u.read)
    const authors=new Set(read.filter(u=>['develop','fix'].includes(u.kind)).map(u=>u.node))
    if(source.producer)authors.add(source.producer)
    source.aligned=read.filter(u=>['verify','review'].includes(u.kind)&&[...authors].some(id=>
      byNode.get(id)?.member!==byNode.get(u.node).member&&downstream(tasks,[id]).includes(u.node))).map(u=>u.node)
  }
  return {partial,sources:[...sources.values()].sort((a,b)=>Number(a.status==='current')-Number(b.status==='current')),
    affected:[...affected]}
}

export class WorkflowStage{
  constructor(flow){
    this.flow=flow
    this.db=flow.db
    this.db.db.exec(`CREATE TABLE IF NOT EXISTS group_stage_changes(
      workflow TEXT,phase TEXT,seq INTEGER,at INTEGER,detail TEXT,PRIMARY KEY(workflow,seq));
      CREATE TABLE IF NOT EXISTS group_stage_inputs(
      workflow TEXT,run TEXT,request TEXT,version INTEGER,seq INTEGER,PRIMARY KEY(workflow,seq,run,request));
      CREATE TABLE IF NOT EXISTS group_stage_review(
      workflow TEXT,phase TEXT,stamp TEXT,PRIMARY KEY(workflow,phase));
      CREATE TABLE IF NOT EXISTS group_stage_signoffs(
      workflow TEXT,phase TEXT,revision INTEGER,at INTEGER,planVersion INTEGER,stamp TEXT,refs TEXT,
      PRIMARY KEY(workflow,revision));
      CREATE TABLE IF NOT EXISTS group_stage_actions(
      workflow TEXT NOT NULL,seq INTEGER NOT NULL,run TEXT NOT NULL,kind TEXT NOT NULL,at INTEGER NOT NULL,
      evidence TEXT,proof TEXT,note TEXT UNIQUE,PRIMARY KEY(workflow,seq,run,kind));
      CREATE TABLE IF NOT EXISTS group_plan_advice(
      workflow TEXT NOT NULL,token TEXT NOT NULL,version INTEGER NOT NULL,at INTEGER NOT NULL,
      feedback TEXT NOT NULL,summary TEXT NOT NULL,applied INTEGER,PRIMARY KEY(workflow,token))`)
  }
  // A promoted question is a reference, not a second copy of chat text.
  // Only its original, still-linked public message can supply a requirement.
  entries(w,group){
    const rows=this.db.all('SELECT seq,phase,at,detail FROM group_stage_changes WHERE workflow=? ORDER BY seq',w.id)
      .map(({seq,phase,at,detail})=>({seq,phase,at,...JSON.parse(detail)}))
    if(!rows.some(c=>c.sourceKey))return rows
    const index=this.flow.projection?.messages
    // The fallback feed below excludes worker rows. Reuse the full display
    // feed in that case only for sources in the native user namespace.
    if(!group&&index&&this.flow.projection.byId.has(w.id)&&rows.every(c=>!c.sourceKey||c.sourceKey.startsWith('u:')))group=index.group
    if(!group){
      const {session:sid,team}=this.flow.read(w.id)
      const ctx=this.flow.group.ctx,session=ctx.agents?.get?.(sid)?.session||ctx.sessions?.get?.(sid)
      group=session?.snapshotEvents?this.flow.group.timeline(sid,this.db.snapshot(team),session.snapshotEvents(),[]):[]
    }
    const inputs=index?.group===group?index.inputs:new Map(group.filter(m=>m.mine&&!m.deleted&&!m.edited).map(m=>[m.key,m]))
    const links=new Map(this.db.all('SELECT source,coalesce(receipt,proposal) receipt FROM group_workflow_turns LEFT JOIN group_step_questions '+
      'USING(session,binding,team,workflow,phase,source) WHERE workflow=?',w.id).map(r=>[r.source,r.receipt]))
    return rows.filter(c=>{
      if(!c.sourceKey)return true
      const m=inputs.get(c.sourceKey)
      if(!m||links.get(c.sourceKey)!==this.flow.focus.proposal({id:w.id,version:c.sourceVersion??c.planVersion},c.phase,m,c.sourceRevision))return false
      const {text}=stepSource(m)
      c.note=(c.sourceKind==='request'?'用户明确变更（原话）':'用户已纳入本步的要求（原话）')+excerptText(text,c.slices)
      if(c.items)c.items=c.items.map(([start,end])=>({start,end,text:text.slice(start,end)}))
      delete c.slices
      return true
    })
  }
  scope(w,id){
    const base=this.db.get('SELECT revision,planVersion FROM group_stage_signoffs WHERE workflow=? AND phase=? ORDER BY revision DESC LIMIT 1',w.id,id)
    const impact=affectedPhases(w.tasks,id,this.flow.revisions.previous(w,base?.planVersion))
    return {base,impact}
  }
  changes(w,id,group,entries=this.entries(w,group)){
    const prior=new Map(),impacts=new Map()
    const graph=version=>{
      if(!prior.has(version))prior.set(version,this.flow.revisions.previous(w,version))
      return prior.get(version)
    }
    return entries.flatMap(({seq,at,phase:from,...detail})=>{
      // Amendments often share the same two dependency graphs. Reuse the
      // traversal only within this projection, never across edits or reads.
      const key=JSON.stringify([from,detail.baseVersion,detail.planVersion])
      if(!impacts.has(key))impacts.set(key,affectedPhases(w.tasks,from,graph(detail.baseVersion),graph(detail.planVersion)).map(a=>a.id))
      const impact=impacts.get(key)
      return id==null||impact.includes(id)?[{seq,at,from,...detail,impact}]:[]
    })
  }
  current(w,id,group){
    return effectiveChanges(this.changes(w,id,group))
  }
  // A note applies through actual dependency edges. Preserve the run keys
  // present when it was recorded so a later assignment isn't called stale.
  impact(w,changes){
    if(!changes.length)return []
    const byPhase=new Map()
    const active=changes.some(c=>c.operations)?effectiveChanges(changes):changes
    for(const c of active)for(const id of c.impact)byPhase.set(id,c)
    const actions=new Map()
    for(const row of this.db.all(`SELECT a.seq,a.run,a.kind,a.at,a.evidence,a.proof,n.status FROM group_stage_actions a
      LEFT JOIN group_notes n ON n.id=a.note AND n.run=a.run WHERE a.workflow=? ORDER BY a.rowid`,w.id)){
      const key=row.seq+':'+row.run
      if(!actions.has(key))actions.set(key,{})
      if(row.kind==='notify')actions.get(key).notice=row.status||'unknown'
      else actions.get(key).decision=row
    }
    for(const row of this.flow.progress?.notices(w.id)||[]){
      const key=row.seq+':'+row.run
      if(!actions.has(key))actions.set(key,{notice:row.status})
    }
    // A claim can predate a change while the host still awaits approval.
    // Only a receipt for the exact version proves the member received it.
    const received=new Set(this.db.all('SELECT i.seq,i.run FROM group_stage_inputs i JOIN group_deliveries d '+
      'ON d.run=i.run AND d.request=i.request WHERE i.workflow=? AND d.accepted IS NOT NULL',w.id)
      .map(r=>r.seq+':'+r.run))
    let runs
    return w.tasks.filter(t=>!t.supersededBy).map(t=>{
      const id=phase(t),change=byPhase.get(id)
      const item={id:t.id,phase:id,run:t.run}
      if(!change)return {...item,state:'unaffected'}
      const {seq,assigned}=change
      let {decision,notice}=actions.get(seq+':'+t.run)||{}
      // A run ID alone does not pin the public reply or the published bytes.
      // Reuse the same file, upstream and approval checks as explicit replay.
      let staleProof=false,proof
      if(decision?.kind==='kept'||t.status==='done'&&(!assigned||assigned.includes(t.run))){
        runs??=new Map(this.flow.runs(w.id).filter(r=>r.current).map(r=>[r.run,r]))
        const row=runs.get(t.run)
        try{if(row?.node===t.id)proof=this.flow.replay.evidence(row)}
        catch{proof=undefined}
        staleProof=decision?.kind==='kept'&&(!proof||proof!==decision.proof)
        if(staleProof)decision=null
      }
      const state=!t.run?'pending':received.has(seq+':'+t.run)?'included':
        t.status==='done'&&!t.reason&&(!t.quality||t.quality.status==='passed')?decision?.kind||'recheck':
        ['running','queued','approval'].includes(t.status)?'notify':'blocked'
      return {...item,seq,state,notice,proof,...staleProof?{staleProof}: {},...decision?{evidence:decision.evidence,at:decision.at}:{}}
    })
  }
  // Owner view only. Never splice a proposed change into a worker prompt.
  history(w,group){
    const advice=this.db.all('SELECT version,at,feedback,summary,applied FROM group_plan_advice WHERE workflow=? ORDER BY rowid DESC LIMIT 8',w.id)
    const changes=this.entries(w,group).reverse()
    if(!advice.length&&!changes.length&&!w.focus)return
    const acceptances=this.db.all('SELECT phase,revision,at,planVersion,stamp,refs FROM group_stage_signoffs WHERE workflow=? ORDER BY revision DESC',w.id)
      .map(({refs,...item})=>({...item,...JSON.parse(refs)}))
    const index=this.flow.projection?.messages
    const original=index?.group===group?index.originals.get(w.anchor):group.find(m=>m.key===w.anchor&&m.mine&&!m.deleted&&!m.edited)
    const base=this.db.get(`SELECT version,nodes FROM group_workflow_frames WHERE workflow=?
      AND json_extract(nodes,'$[0].pending')=0 ORDER BY version LIMIT 1`,w.id)
    const tasks=(base?JSON.parse(base.nodes):w.tasks).filter(t=>!t.pending)
      .map(({id,task,acceptance})=>({id,task,acceptance}))
    const version=Math.min(base?.version||w.version,acceptances.at(-1)?.planVersion||w.version)
    // Only runs that acknowledged the exact amended input may report
    // a per-clause verdict. Keep reply text in its original public message.
    if(changes.some(c=>c.items?.length)){
      const bySeq=new Map(changes.filter(c=>c.items?.length).map(c=>[c.seq,c]))
      for(const {seq,run} of this.db.all('SELECT DISTINCT i.seq,i.run FROM group_stage_inputs i JOIN group_deliveries d '+
        'ON d.run=i.run AND d.request=i.request JOIN group_workflow_runs r ON r.run=i.run AND r.workflow=i.workflow '+
        'WHERE i.workflow=? AND r.current=1 AND d.accepted IS NOT NULL',w.id)){
        const change=bySeq.get(seq)
        if(change)(change.receivedBy??=[]).push(run)
      }
    }
    const current=effectiveChanges(this.changes(w,null,group,[...changes].reverse()),true)
    for(const change of changes){
      delete change.operations
      delete change.last
    }
    const changeImpact=!w.focus&&current.length?this.impact(w,current):null
    return {original:original?.key,version,tasks,changes,current,advice,acceptances,...changeImpact&&{changeImpact}}
  }
  // Keep immutable version and run references only. Old records can be
  // inspected after rollback but are never consulted as a live approval.
  sign(w,focus,plan,view){
    const tasks=plan.tasks.filter(t=>phase(t)===focus.phase)
    const refs={round:tasks[0].phaseRound,runs:tasks.map(t=>t.run),sources:view.keys}
    this.db.sql('INSERT INTO group_stage_signoffs VALUES(?,?,?,?,?,?,?)',w.id,focus.phase,focus.revision+1,
      Date.now(),w.version,view.stamp,JSON.stringify(refs))
  }
  // A keep/adjust decision concerns one delivered version. It never creates
  // a quality verdict or a phase sign-off, and it cannot dispatch work.
  decide(w,focus,p,view){
    const item=view.changeImpact.find(row=>row.run===p.run&&row.id===p.node&&row.seq===p.seq)
    const row=this.flow.runs(w.id).find(r=>r.current&&r.node===p.node&&r.run===p.run)
    need(focus.following&&row&&item&&['recheck','adjust'].includes(item.state)&&
      (p.choice==='kept'||p.choice==='adjust'&&item.state==='recheck'),stale)
    const evidence=field(p.evidence,300).trim()
    need(evidence,'请填写核对依据或待调整内容。')
    const proof=this.flow.replay.evidence(row)
    need(item.proof===proof,stale)
    this.db.sql('INSERT OR REPLACE INTO group_stage_actions VALUES(?,?,?,?,?,?,?,NULL)',w.id,p.seq,p.run,p.choice,Date.now(),evidence,proof)
    this.invalidate(w)
  }
  invalidate(w){
    this.db.sql("UPDATE group_workflow_focus SET accepted=NULL,revision=revision+1,notice='' WHERE workflow=?",w.id)
  }
  // The existing intervention transaction revalidates the exact receipt,
  // member, grants, activity and budget. Save the link atomically with the
  // queued supplement. A queued message is not a delivery receipt.
  notify(p,session){
    const w=this.flow.read(field(p.id,50)),{group,room}=this.flow
    need(p.confirmed===true&&w?.id&&w.state==='active'&&w.session===p.session&&w.team===p.team&&
      w.binding===p.bindingId&&w.version===p.version&&!w.draft.length&&!this.flow.hold(w)&&
      room.sessions.current(room.sessions.binding(w.session),session),stale)
    const snap=this.flow.verify(w),focus=this.flow.focus.get(w)
    need(focus?.following&&focus.phase===p.phase&&focus.revision===p.revision,stale)
    const [plan]=this.flow.list(w.session,w.team,new Set([w.id]))
    const view=this.flow.focus.snapshot(plan,focus,group.timeline(w.session,snap,session.snapshotEvents()))
    const row=plan.tasks.find(t=>t.run===p.run&&t.id===p.node&&t.member===p.member&&t.thread===p.thread)
    const impact=view.changeImpact.find(t=>t.seq===p.seq&&t.id===p.node&&t.run===p.run)
    const c=this.current(w,focus.phase).find(c=>c.seq===p.seq)
    need(c&&row&&view.stamp===p.stamp&&impact?.state==='notify'&&!impact.notice&&
      !group.control.isPaused(w.session,p.run)&&!veto(snap.agents.find(a=>a.id===row.member),'group_history',{}),stale)
    const text=['用户变更 #'+c.seq+'，只核对本分工受影响部分，勿重复执行或扩大授权。',c.note,
      c.deliverable&&'交付物 '+c.deliverable,c.condition&&'补充验收条件 '+c.condition].filter(Boolean).join('\n')
    need(redact(text)===text,'变更可能包含敏感信息，请先移除再通知成员。')
    return group.control.intervene({session:w.session,team:w.team,bindingId:w.binding,member:row.member,run:row.run,
      thread:row.thread,op:'supplement',confirmed:true,version:p.receiptVersion,text},session,note=>{
      this.db.sql("INSERT INTO group_stage_actions VALUES(?,?,?,'notify',?,NULL,NULL,?)",w.id,c.seq,row.run,Date.now(),note)
      this.invalidate(w)
    })
  }
  // Only surface change notes on their bound question or a deliberately
  // linked supplement. An affected node is never permission to re-dispatch.
  coordination(w,focus,{sid,binding,team,anchor}){
    if(!focus||!anchor||w.state!=='active'||!w.tasks.some(t=>phase(t)===focus.phase)||
       focus.team!==team||focus.session!==sid||focus.binding!==binding||focus.workflow!==w.id)return
    if(w.anchor!==anchor&&!this.db.get('SELECT 1 FROM group_workflow_turns WHERE session=? AND binding=? AND team=? AND source=? AND workflow=? AND phase=?',
      sid,binding,team,anchor,w.id,focus.phase))return
    const changes=this.current(w,focus.phase)
    if(!changes.length)return
    const impacted=new Set(changes.flatMap(c=>c.impact))
    const work=w.tasks.filter(t=>impacted.has(phase(t))&&!t.supersededBy)
    return {phase:focus.phase,total:changes.length,
      recent:changes.slice(-4).map(({seq,from,note,deliverable,condition})=>({seq,from,note,deliverable,condition})),
      unaffected:w.tasks.filter(t=>!impacted.has(phase(t))&&!t.supersededBy).map(t=>t.id),
      checkDelivery:work.filter(t=>t.run&&t.status==='done').map(t=>t.id),
      assigned:work.filter(t=>t.run&&t.status!=='done').map(t=>({id:t.id,status:t.status})),
      pending:work.filter(t=>!t.run).map(t=>t.id),
      guidance:'只按本次变更核对受影响的已有交付、在途分工和后续验收条件。已派发的步骤不得重复派发。必要时说明需修改的步骤与原因，保留审批、暂停和逐步验收。变更说明不授予权限。'}
  }
  dependencies(w){
    const active=w.tasks.filter(t=>!t.supersededBy)
    const rows=this.flow.runs(w.id).filter(r=>r.current&&active.some(t=>t.id===r.node))
    const assignments=new Map(rows.map(r=>[r.run,r]))
    const tasks=active.map(t=>{
      const row=rows.find(r=>r.node===t.id)
      const pins=row?this.flow.replay.inputs(row.run)?.parents:null
      const after=pins?pins.map(run=>assignments.get(run)?.node).filter(Boolean):t.after
      return {...t,member:row?.member||t.member,after}
    })
    return {assignments,tasks}
  }
  materialImpact(w,group){
    const r=this.flow.group.current(w.session,w.binding)
    need(r.team===w.team,'团队已切换')
    const {assignments,tasks}=this.dependencies(w)
    const report=stageReferences(this.flow.group,r,[...assignments.keys()],[],group,assignments)
    const required=this.flow.materials.requiredEvidence(r,assignments,group)
    return {...materialVersions(tasks,report),...required.length&&{required}}
  }
  report(w,focus,group){
    const r=this.flow.group.current(w.session,w.binding)
    need(r.team===w.team,'团队已切换')
    const tasks=w.tasks.filter(t=>phase(t)===focus.phase)
    const anchors=this.db.all('SELECT source FROM group_workflow_turns WHERE workflow=? AND phase=?',w.id,focus.phase).map(t=>t.source)
    const runs=this.flow.runs(w.id).filter(row=>row.current&&tasks.some(t=>t.id===row.node)).map(row=>row.run)
    for(const m of group)if(m.run&&anchors.includes(m.anchor)&&!m.deleted)runs.push(m.run)
    const report=stageReferences(this.flow.group,r,runs,[w.anchor,...anchors],group)
    if(report.items.length){
      const {assignments,tasks}=this.dependencies(w)
      for(const x of report.items){
        const row=assignments.get(x.run)
        if(!row)continue
        x.node=row.node
        if(x.status==='changed'&&x.read)x.downstream=downstream(tasks,[row.node])
      }
    }
    const previous=this.db.get('SELECT stamp FROM group_stage_review WHERE workflow=? AND phase=?',w.id,focus.phase)
    return {...report,drift:!!(previous&&previous.stamp!==report.stamp)}
  }
  record(w,focus,p,view,sourceKey,sourceKind='question',heldRequest=false,prior){
    const note=field(p.note,changeTextLimit).trim(),deliverable=field(p.deliverable||'',180,true).trim()
    const condition=field(p.condition||'',300,true).trim()
    need(note&&(focus.following||focus.automatic)&&(!w.draft.length||sourceKind==='request')&&
      (!view.held||heldRequest&&sourceKey&&sourceKind==='request'),'请先填写变更原因，并确认本步骤正在跟进。')
    const previous=this.db.get('SELECT seq,detail FROM group_stage_changes WHERE workflow=? ORDER BY seq DESC LIMIT 1',w.id)
    const seq=(previous?.seq||0)+1
    need(seq<=changeLimit,'本计划已记录 '+changeLimit+' 次变更，请整理后新建计划。')
    const {base,impact:affected}=this.scope(view,focus.phase)
    const impact=affected.map(t=>t.id)
    const assigned=view.tasks.filter(t=>t.run&&!t.supersededBy&&impact.includes(phase(t))).map(t=>t.run)
    const last=previous?JSON.parse(previous.detail).last||0:0
    const binding=sourceKey&&p.parts?.length?bindItems(p.parts,this.current(w,focus.phase),last,
      p.itemId??(prior?null:undefined)):{last}
    this.db.sql('INSERT INTO group_stage_changes VALUES(?,?,?,?,?)',w.id,focus.phase,seq,Date.now(),
      JSON.stringify({...binding,...sourceKey?{sourceKey,sourceKind,sourceRevision:prior?.sourceRevision??focus.revision,slices:p.slices,items:p.items,
        ...prior&&{sourceVersion:prior.sourceVersion??prior.planVersion}}:{note},
        deliverable,condition,impact,assigned,source:'user',planVersion:w.version,
        ...base&&{baseRevision:base.revision,baseVersion:base.planVersion}}))
    this.invalidate(w)
    this.flow.progress?.changed(w.id)
  }

  // A generated prompt alone does not count. Join only the exact host
  // receipt and re-check public references when the user asks to see them.
  recipients(w,group,seq){
    need(Number.isSafeInteger(seq)&&this.entries(w,group).some(c=>c.seq===seq),stale)
    const rows=this.db.all(`SELECT i.run,i.version,r.node,d.accepted FROM group_stage_inputs i
      JOIN group_workflow_runs r ON r.run=i.run AND r.workflow=i.workflow
      JOIN group_deliveries d ON d.run=i.run AND d.request=i.request
      WHERE i.workflow=? AND i.seq=? AND d.accepted IS NOT NULL ORDER BY d.accepted DESC`,w.id,seq)
    const visible=new Set(rows.map(row=>row.run))
    const assignments=new Map(this.flow.runs(w.id).filter(row=>visible.has(row.run)).map(row=>[row.run,row]))
    if(!assignments.size)return {items:[]}
    const route=this.flow.group.current(w.session,w.binding)
    need(route.team===w.team,stale)
    const refs=stageReferences(this.flow.group,route,[...assignments.keys()],[],group,assignments)
    const seen=new Set()
    const items=[]
    for(const {run,version,node,accepted} of rows){
      if(!assignments.has(run)||seen.has(run))continue
      seen.add(run)
      const files=refs.items.filter(x=>x.run===run&&(x.read||x.provided)).map(({name,version,current,status,read})=>
        ({name,version,current,status,read}))
      items.push({node,version,accepted,files})
    }
    return {items,partial:refs.partial}
  }
  // Preparing the prompt and handing it to the host can be separated by
  // an approval or pause. The first send must still carry the exact active
  // set. A run already acknowledged remains eligible to report old work.
  beforeSend(run,request){
    const row=this.db.get('SELECT workflow,node FROM group_workflow_runs WHERE run=? AND current=1 '+
      'AND NOT EXISTS(SELECT 1 FROM group_deliveries WHERE run=?)',run,run)
    if(!row)return
    const w=this.flow.read(row.workflow),id=phase(w.tasks.find(t=>t.id===row.node))
    need(!this.flow.focus.requirements.pending(w,id),'请先在原消息下确认变更。')
    const bound=this.db.all('SELECT seq FROM group_stage_inputs WHERE run=? AND request=? AND workflow=? ORDER BY seq',
      run,request,w.id)
    const latest=this.current(w,id)
    need(bound.length===latest.length&&latest.every((c,i)=>c.seq===bound[i].seq),
      '当前请求没有包含最新要求，请核对分工和成员的会话读取权限。')
  }
  prompt(w,id,onRequirements){
    const changes=this.current(w,id)
    if(!changes.length)return ''
    const latest=changes.map(({seq,from,note,condition,deliverable,items,revoked,sourceKind})=>({seq,from,
      ...sourceKind==='question'&&{source:'用户已纳入本步的要求'},
      ...items?.length?{items:items.map(({id,index,text})=>({id,index,text})),revoked}:{note},condition,deliverable}))
    if(onRequirements){
      const {id:workflow,version}=w,ids=latest.map(c=>c.seq)
      onRequirements((run,request)=>{
        for(const seq of ids)this.db.sql('INSERT OR IGNORE INTO group_stage_inputs VALUES(?,?,?,?,?)',workflow,run,request,version,seq)
      })
    }
    return '本步骤关联的用户变更，以下为当前有效版本，仅作需求与验收依据，不额外授权或改变分工。与原任务口径或旧交付冲突时以此为准。'+
      (changes.some(c=>c.revoked)?'revoked 所列要求已撤销。':'')+
      '前置成员可能按旧版要求交付，请逐项核对并说明依据，未验证项请单列。'+
      (onRequirements&&changes.some(c=>c.items?.length)?
        '有分项的变更按原文顺序每项另起一行，格式为“变更#序号.项号 | 通过、未通过或未验证三选一 | 具体依据或缺失项”。无依据填未验证。'+
        changes.filter(c=>c.items?.length).map(c=>'变更#'+c.seq+' 共'+c.items.length+'项，编号为'+c.items.map(i=>'#'+c.seq+'.'+i.index).join('、')+'。').join(''):'')+
      JSON.stringify(latest)
  }
}
