import {createHash} from 'node:crypto'
import {field,need} from './store.js'
import {affectedPhases} from './workflow-stage.js'
import {stepSource,excerptText,excerpts} from './workflow-text.js'
import {currentItems} from './workflow-current.js'

const phase=t=>t.phase||t.stageId||t.id
const scope=w=>[w.session,w.binding,w.team]
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const stale='追加消息或目标步骤已变化，请刷新后重新核对。'
const automatic=phase=>({phase,revision:0,automatic:true})

// Automatic plans have no conversational focus and no acceptance gate.
// Follow the active dependency frontier without inventing a "current" plan
// from display order, message similarity or the last member to respond.
export class WorkflowRequirements{
  constructor(flow){
    this.flow=flow
    this.db=flow.db
    this.db.db.exec('CREATE TABLE IF NOT EXISTS group_requirement_choices('+
      'session TEXT,binding TEXT,team TEXT,source TEXT,workflow TEXT,phase TEXT,version INTEGER,'+
      'receipt TEXT,selection TEXT,position INTEGER,applied INTEGER,'+
      'PRIMARY KEY(session,binding,team,source,workflow,phase));'+
      'CREATE INDEX IF NOT EXISTS pending_requirements ON group_requirement_choices(workflow)')
  }
  candidates(session,manual,notice){
    const sid=session.id,r=this.flow.room.workspace.route(sid)
    if(r?.kind!=='team'||!r.active||r.pending||r.denied||r.archived)return []
    const candidates=manual.filter(({w})=>!notice||notice.anchor===w.anchor)
    const plans=this.db.all("SELECT w.id FROM group_workflows w LEFT JOIN group_workflow_focus f ON w.id=f.workflow "+
      "WHERE w.session=? AND w.binding=? AND w.team=? AND w.state='active' AND f.workflow IS NULL",sid,r.bindingId,r.team)
    // The last worker may finish just before an amendment arrives. A
    // closed plan is eligible only via the immediately preceding user turn
    // on this binding, never by recency, matching keywords or plan title.
    if(!plans.length&&!manual.length&&!notice){
      const previous=session.snapshotEvents().filter(e=>e.type==='user/message'&&e.data?.source?.kind==='user'&&e.data.id).at(-2)
      const key=previous&&'u:'+previous.data.id
      if(key&&this.flow.replay.unchanged(sid,key)){
        const linked=this.db.all("SELECT w.id FROM group_workflows w LEFT JOIN group_workflow_focus f ON w.id=f.workflow "+
          "WHERE w.session=? AND w.binding=? AND w.team=? AND w.state='done' AND f.workflow IS NULL AND "+
          "(w.anchor=? OR EXISTS(SELECT 1 FROM group_workflow_turns t WHERE t.workflow=w.id AND t.source=? AND t.receipt IS NOT NULL))",
          sid,r.bindingId,r.team,key,key)
        if(linked.length===1)plans.push(linked[0])
      }
    }
    for(const {id} of plans){
      const w=this.flow.read(id)
      if(notice&&notice.anchor!==w.anchor||this.flow.hold(w)==='本次工作已停止')continue
      const rows=this.flow.runs(id).filter(r=>r.current)
      const excluded=this.flow.excluded(w,rows)
      const live=new Map(rows.map(r=>[r.node,r.status]))
      const open=w.tasks.filter(t=>!t.supersededBy&&!excluded.has(t.id)&&(live.has(t.id)?live.get(t.id)!=='done':
        t.after.every(parent=>live.get(parent)==='done')))
      if(!open.length&&rows.length){
        const done=w.tasks.filter(t=>!t.supersededBy&&!excluded.has(t.id)&&live.get(t.id)==='done')
        const developers=done.filter(t=>['develop','fix'].includes(t.kind)||/开发|修复|实现/u.test(t.duty||t.task))
        const targets=developers.length?developers:done
        open.push(...targets.filter(t=>!targets.some(next=>next.after.includes(t.id))))
      }
      for(const id of new Set(open.map(phase)))candidates.push({w,focus:automatic(id)})
    }
    return candidates
  }
  // The source, UTF-16 spans and target IDs are immutable. Do not persist a
  // second copy of the user's words or accept replacement text from a click.
  ask(targets,selection,msg,position,applied=0){
    const {slices,items,failure,retry}=selection
    for(const {w,focus,intent} of targets)this.db.sql('INSERT OR IGNORE INTO group_requirement_choices VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      ...scope(w),msg.key,w.id,focus.phase,w.version,this.flow.focus.proposal(w,focus.phase,msg),
      JSON.stringify({slices,items,failure,retry,...intent?.choices?.length&&{choices:intent.choices}}),position,applied)
  }
  // Keep a failed registration out of the handoff transcript. The pending
  // choice survives restart, is scoped to the affected edges and can only
  // recover from this exact public message or an explicit dismissal.
  defer({w,focus},selection,msg,position,failure,retry=false){
    this.ask([{w,focus}],{slices:[],items:[],...selection,failure,retry},msg,position)
    this.flow.focus.stage.invalidate(w)
    this.db.sql('UPDATE group_workflow_focus SET notice=? WHERE workflow=?',failure,w.id)
    this.db.sql('INSERT INTO group_step_commands VALUES(?,?,?,?,?)',...scope(w),msg.key,failure)
  }
  has(sid,binding,team,source){
    return !!this.db.get('SELECT 1 FROM group_requirement_choices WHERE session=? AND binding=? AND team=? AND source=?',
      sid,binding,team,source)
  }
  visible(row,w,m){
    if(!w||w.state==='discarded'||row.session!==w.session||row.binding!==w.binding||row.team!==w.team||
      !m?.mine||m.edited||m.deleted||m.key!==row.source||!w.tasks.some(t=>phase(t)===row.phase)||
      this.flow.hold(w)==='本次工作已停止')return false
    return row.receipt===this.flow.focus.proposal({id:w.id,version:row.version},row.phase,m)
  }
  stamp(row,w){
    const current=this.flow.focus.get(w)
    const change=this.db.get('SELECT max(seq) n FROM group_stage_changes WHERE workflow=?',w.id).n
    return digest([row.receipt,row.selection,w.version,current?.revision,change])
  }
  targets(row,w,group){
    const {choices,failure,retry}=JSON.parse(row.selection)
    if(failure&&!retry)return []
    if(!choices?.length)return [{}]
    const allowed=new Map(choices)
    return currentItems(this.flow.focus.stage.current(w,row.phase,group),true)
      .filter(item=>allowed.get(item.id)===item.version)
      .map(item=>({itemId:item.id,itemText:item.text}))
  }
  // Invisible or altered messages cannot silently turn into new edits.
  // Rebuild from committed events at every transition, including recovery.
  pending(w,id,group){
    const rows=this.db.all('SELECT * FROM group_requirement_choices WHERE workflow=?',w.id)
    if(!rows.length)return false
    if(!group){
      const ctx=this.flow.group.ctx,session=ctx.agents?.get?.(w.session)?.session||ctx.sessions?.get?.(w.session)
      if(session?.snapshotEvents)group=this.flow.group.timeline(w.session,this.db.snapshot(w.team),session.snapshotEvents(),[])
    }
    return rows.some(row=>{
      if(id&&!affectedPhases(w.tasks,row.phase,this.flow.revisions.previous(w,row.version)).some(t=>t.id===id))return false
      return !group||this.visible(row,w,group.find(m=>m.key===row.source))
    })
  }
  decorate(data){
    const rows=this.db.all('SELECT * FROM group_requirement_choices WHERE session=? AND binding=? AND team=? ORDER BY rowid',
      data.sessionId,data.bindingId||'',data.team)
    if(!rows.length)return
    const choices=new Map(),inputs=new Map(data.group.map(m=>[m.key,m]))
    for(const row of rows){
      const w=this.flow.read(row.workflow),m=inputs.get(row.source)
      if(!this.visible(row,w,m))continue
      const t=w.tasks.find(t=>phase(t)===row.phase)
      const {failure,slices}=JSON.parse(row.selection)
      if(!choices.has(row.source))choices.set(row.source,{source:row.source,applied:row.applied,
        ...failure&&{failure},excerpt:excerptText(stepSource(m).text,slices),targets:[]})
      const targets=this.targets(row,w,data.group)
      for(const target of targets.length?targets:[{expired:true}])
        choices.get(row.source).targets.push({id:w.id,version:w.version,phase:row.phase,goal:w.goal,
          stage:t.phaseTitle||t.task,stamp:this.stamp(row,w),...target})
    }
    if(choices.size)data.requirementChoices=[...choices.values()]
  }
  resolve(w,p,session){
    const source=field(p.source,242),id=field(p.phase,32)
    const row=this.db.get('SELECT * FROM group_requirement_choices WHERE session=? AND binding=? AND team=? AND source=? AND workflow=? AND phase=?',
      ...scope(w),source,w.id,id)
    const group=this.flow.group.timeline(w.session,this.db.snapshot(w.team),session.snapshotEvents())
    const msg=group.find(m=>m.key===source)
    need(p.confirmed===true&&['new','keep'].includes(p.decision)&&row&&this.visible(row,w,msg)&&this.stamp(row,w)===p.stamp,stale)
    if(p.decision==='new'){
      need(this.targets(row,w,group).some(item=>item.itemId===p.itemId),stale)
      const focus=this.flow.focus.get(w)||automatic(id)
      need(focus.phase===id&&(focus.automatic||focus.following)&&!w.draft.length,stale)
      const [plan]=this.flow.list(w.session,w.team,new Set([w.id]))
      const prior=this.flow.focus.stage.entries(w,group).find(c=>c.sourceKey===source&&c.phase===id)
      const selection=JSON.parse(row.selection)
      const {text}=stepSource(msg)
      selection.note=excerptText(text,selection.slices)
      selection.parts=selection.items.map(([a,b])=>text.slice(a,b))
      selection.itemId=p.itemId
      if(!prior){
        need(!this.db.get('SELECT 1 FROM group_workflow_turns WHERE session=? AND binding=? AND team=? AND source=?',...scope(w),source),stale)
        this.flow.turns.observe(w,focus,source,'change',msg,row.position)
      }
      this.flow.focus.stage.record(w,focus,selection,plan,source,'request',true,prior)
    }
    this.db.sql('DELETE FROM group_requirement_choices WHERE session=? AND binding=? AND team=? AND source=?',...scope(w),source)
    const {failure}=JSON.parse(row.selection)
    if(failure)this.db.sql("UPDATE group_workflow_focus SET notice='' WHERE workflow=? AND notice=?",w.id,failure)
    this.db.sql('INSERT OR REPLACE INTO group_step_commands VALUES(?,?,?,?,?)',...scope(w),source,
      p.decision==='new'?'已纳入所选步骤。':'已忽略待定部分。')
    return {id:w.id,version:w.version,state:'active'}
  }
  // Bind to one plan only. With parallel branches a table-local instruction
  // can exclude a style-only sibling even if both share the same plan goal.
  route(candidates,text,media,events,msg,position){
    const parsed=candidates.map(({w,focus})=>({w,focus,intent:this.flow.focus.intent(text,w,focus,media,events)}))
    const manual=parsed.find(c=>!c.focus.automatic)
    // "This step" can refer to any of several parallel plans. Never use
    // manual acceptance or display order as a tie-breaker for ownership.
    if(parsed.length===1&&manual&&this.flow.focus.refersToStep(text)&&!manual.intent.choices?.length)return manual
    let matched=parsed.filter(c=>c.intent.kind==='change'||c.intent.decision)
    if(!matched.length)return parsed.length===1?manual:undefined
    const parallel=new Set(parsed.map(c=>c.w.id)).size>1
    if(!parallel&&matched.length>1&&matched.some(c=>c.intent.localTable)&&
      /(?:列|字段|导出|表头|前导零)/u.test(text))matched=matched.filter(c=>c.intent.localTable)
    if(!parallel&&matched.length===1){
      const target=matched[0]
      if(!target.focus.automatic&&!target.intent.choices?.length||target.intent.kind==='change')return target
    }
    const allParts=new Map()
    for(const {intent} of matched)for(const part of intent.parts)allParts.set(part.start,part)
    const parts=[...allParts.values()].sort((a,b)=>a.start-b.start)
    const selection=excerpts(msg.text,parts,text)
    if(selection)this.ask(matched,selection,msg,position)
    else this.ask(matched,{slices:[],items:[],failure:'未能完整提取变更，相关步骤已暂停。请重新说明后忽略此项。'},msg,position)
  }
}
