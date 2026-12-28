import {field,need} from './store.js'

// A human turn is a reference to a host message, never another job or a grant.
const phase=t=>t.phase||t.stageId||t.id
const valid=(w,id)=>w.tasks.some(t=>phase(t)===id)
const human=m=>m.mine&&!m.deleted&&m.key.startsWith('u:')
const stale='会话或步骤已经变化，请刷新后重新选择。'

export class WorkflowTurns{
  constructor(flow){
    this.flow=flow
    this.db=flow.db
    this.db.db.exec('CREATE TABLE IF NOT EXISTS group_workflow_turns('+
      'session TEXT NOT NULL,binding TEXT NOT NULL,team TEXT NOT NULL,source TEXT NOT NULL,'+
      'workflow TEXT,phase TEXT,PRIMARY KEY(session,binding,team,source))')
    // Display-only questions are not part of the stage's acceptance digest,
    // document, hand-off, permissions or the next member's context.
    this.db.db.exec('CREATE TABLE IF NOT EXISTS group_step_questions('+
      'session TEXT NOT NULL,binding TEXT NOT NULL,team TEXT NOT NULL,source TEXT NOT NULL,'+
      'workflow TEXT NOT NULL,phase TEXT NOT NULL,PRIMARY KEY(session,binding,team,source))')
    // Older questions remain read-only. Never infer a new action for them
    // by reclassifying text against a later revision of the plan.
    if(!this.db.all('PRAGMA table_info(group_step_questions)').some(c=>c.name==='proposal'))
      this.db.db.exec('ALTER TABLE group_step_questions ADD COLUMN proposal TEXT')
    if(!this.db.all('PRAGMA table_info(group_step_questions)').some(c=>c.name==='needsReview'))
      this.db.db.exec('ALTER TABLE group_step_questions ADD COLUMN needsReview INTEGER NOT NULL DEFAULT 0')
    this.db.db.exec('CREATE INDEX IF NOT EXISTS pending_step_questions ON group_step_questions(workflow,phase) WHERE needsReview=1')
    for(const table of ['group_step_questions','group_workflow_turns']){
      const names=new Set(this.db.all('PRAGMA table_info('+table+')').map(c=>c.name))
      if(!names.has('executionRound'))this.db.db.exec('ALTER TABLE '+table+' ADD COLUMN executionRound INTEGER')
      if(!names.has('position'))this.db.db.exec('ALTER TABLE '+table+' ADD COLUMN position INTEGER')
      if(table==='group_workflow_turns'&&!names.has('receipt'))this.db.db.exec('ALTER TABLE group_workflow_turns ADD COLUMN receipt TEXT')
    }
  }
  // Pin the execution round when the user speaks. The wall clock may be
  // shared by several turns or move backwards while the plan is running.
  observe(w,focus,source,kind,message,position,decision=false){
    const {session,binding,team,id}=w
    const at=[session,binding,team,source,id,focus.phase]
    const round=this.flow.revisions.rounds(w,this.flow.runs(id)).number({phase:focus.phase})
    const receipt=['proposal','change'].includes(kind)?this.flow.focus.proposal(w,focus.phase,message,focus.revision):null
    if(kind==='proposal'||kind==='discussion')
      this.db.sql('INSERT INTO group_step_questions(session,binding,team,source,workflow,phase,proposal,executionRound,position,needsReview) '+
        'VALUES(?,?,?,?,?,?,?,?,?,?)',...at,receipt,round,position,kind==='proposal'&&decision?1:0)
    else this.db.sql('INSERT INTO group_workflow_turns VALUES(?,?,?,?,?,?,?,?,?)',...at,round,position,receipt)
  }
  // Keep the acceptance digest stable for questions. Only a still-visible,
  // unclaimed edit on this version can suspend the step's next transition.
  actionable(w,source){
    return !this.flow.focus.otherTask(w,source)&&!this.db.get('SELECT 1 FROM group_workflows WHERE session=? AND anchor=?',w.session,source)
  }
  pending(w,focus,group){
    const rows=this.db.all(`SELECT q.source,q.proposal FROM group_step_questions q
      LEFT JOIN group_workflow_turns l USING(session,binding,team,source)
      WHERE q.workflow=? AND q.phase=? AND q.needsReview=1 AND q.session=? AND q.binding=? AND q.team=? AND l.source IS NULL`,
      w.id,focus.phase,w.session,w.binding,w.team)
    if(!rows.length)return []
    const messages=new Map(group.filter(m=>human(m)&&!m.edited).map(m=>[m.key,m]))
    return rows.flatMap(({source,proposal})=>{
      const m=messages.get(source)
      return m&&this.flow.focus.proposal(w,focus.phase,m,focus.revision)===proposal&&this.actionable(w,source)?[m]:[]
    })
  }
  resolve(sid,binding,team,plans,messages){
    const rows=this.db.all('SELECT * FROM group_workflow_turns WHERE session=? AND binding=? AND team=?',sid,binding,team)
    const manual=new Map(rows.map(r=>[r.source,r]))
    for(const q of this.db.all('SELECT * FROM group_step_questions WHERE session=? AND binding=? AND team=?',sid,binding,team)){
      if(!manual.has(q.source))manual.set(q.source,{...q,discussion:true})
    }
    const ids=new Map(plans.map(w=>[w.id,w]))
    const focuses=new Map(this.db.all('SELECT workflow,phase,revision FROM group_workflow_focus WHERE session=? AND binding=? AND team=? AND following=1',
      sid,binding,team).map(f=>[f.workflow,f]))
    const links=new Map()
    for(const m of messages){
      if(!human(m))continue
      const stored=manual.get(m.key),w=ids.get(stored?.workflow),id=stored?.phase
      if(!w||w.anchor===m.key||!valid(w,id))continue
      if(stored.discussion&&m.edited)continue
      const focus=focuses.get(w.id)
      const proposal=stored.proposal&&focus?.phase===id&&
        this.flow.focus.proposal(w,id,m,focus.revision)===stored.proposal
      const {position,executionRound}=stored
      links.set(m.key,{workflow:w.id,phase:id,source:m.key,created:m.time,...position!=null&&{position,executionRound},
        ...stored.discussion&&{discussion:true},...proposal&&{proposal:true},
        ...proposal&&stored.needsReview&&this.actionable(stored,m.key)&&{decision:true}})
    }
    return links
  }
  update(w,p,session,snap){
    const focus=this.flow.focus.get(w)
    need(focus?.notice!=='已归档','计划已归档，请查看历史轮次。')
    need(p.revision==null||p.revision===(focus?.revision||0),stale)
    const source=field(p.source,180),id=field(p.phase,32)
    need(p.confirmed===true&&valid(w,id)&&w.anchor!==source,stale)
    const messages=this.flow.group.timeline(w.session,snap,session.snapshotEvents())
    need(messages.some(m=>m.key===source&&human(m)),stale)
    const plans=this.db.all("SELECT * FROM group_workflows WHERE session=? AND binding=? AND team=? AND state!='discarded'",
      w.session,w.binding,w.team).map(row=>({...row,tasks:JSON.parse(row.tasks)}))
    const links=this.resolve(w.session,w.binding,w.team,plans,messages),old=links.get(source)
    const remove=p.op==='unlinkTurn'
    if(remove){
      need(old?.workflow===w.id&&old.phase===id,stale)
      this.db.sql('DELETE FROM group_requirement_choices WHERE workflow=? AND source=?',w.id,source)
      // A live requirement also affects dependent steps. Unlink it only
      // from the matching review, with the exact evidence the user saw.
      // Never mutate past sign-offs, dispatch records, or work controls.
      if(!old.discussion&&this.db.get('SELECT 1 FROM group_workflow_turns WHERE workflow=? AND phase=? AND source=? AND receipt IS NOT NULL',w.id,id,source)){
        need(focus?.following&&focus.phase===id&&p.revision===focus.revision,'请先回到原步骤核对最新变更。')
        const [plan]=this.flow.list(w.session,w.team,new Set([w.id]))
        need(plan&&p.stamp===this.flow.focus.snapshot(plan,focus,messages).stamp,stale)
      }
    }else{
      need(!old,'这条会话已归入其他步骤，请先从原步骤移出。')
      need(!this.flow.focus.requirements.has(w.session,w.binding,w.team,source),'请在原消息下确认变更。')
      need(!this.flow.focus.commandNotice(w.session,w.binding,w.team,source)&&!this.flow.focus.otherTask(w,source),stale)
      const owners=new Map(plans.map(row=>[row.id,row.anchor])),seen=new Set([source])
      for(let cursor=w.anchor;cursor;cursor=owners.get(links.get(cursor)?.workflow)){
        need(!seen.has(cursor),'不能把上级计划归入自己的下级步骤。')
        seen.add(cursor)
      }
    }
    this.db.sql('DELETE FROM group_step_questions WHERE session=? AND binding=? AND team=? AND source=?',w.session,w.binding,w.team,source)
    if(!old?.discussion&&focus?.phase===id)this.flow.focus.stage.invalidate(w)
    this.db.sql('INSERT INTO group_workflow_turns(session,binding,team,source,workflow,phase) VALUES(?,?,?,?,?,?) '+
      'ON CONFLICT(session,binding,team,source) DO UPDATE SET workflow=excluded.workflow,phase=excluded.phase,'+
      'receipt=NULL,executionRound=NULL,position=NULL',w.session,w.binding,w.team,source,remove?null:w.id,remove?null:id)
    return {id:w.id,version:w.version}
  }
  decorate(data){
    const {sessionId:sid,bindingId:binding,team}=data
    if(!binding||!data.group)return
    const records=this.db.all('SELECT id,session,team,binding,state,goal,version,updated FROM group_workflows WHERE session=? AND binding=? AND team=?',sid,binding,team)
    const rows=new Map(records.map(r=>[r.id,r]))
    const plans=data.workflows.filter(w=>rows.has(w.id))
    for(const w of plans)w.canLinkTurns=true
    const byId=new Map(plans.map(w=>[w.id,w]))
    for(const link of this.resolve(sid,binding,team,plans,data.group).values()){
      const w=byId.get(link.workflow)
      ;(w.turns??=[]).push(link)
    }
    for(const w of plans)if(w.turns){
      const index=this.flow.revisions.rounds(this.flow.read(w.id),this.flow.runs(w.id))
      const starts=new Map(this.db.all('SELECT r.run,s.created FROM group_workflow_runs r JOIN team_session_runs s ON s.run=r.run WHERE r.workflow=?',w.id)
        .map(row=>[row.run,row.created]))
      w.phaseTimes=index.entries.map(({phase,round,created,slots})=>{
        const times=slots.filter(slot=>slot.round===round&&starts.has(slot.run)).map(slot=>starts.get(slot.run))
        return {phase,round,created:times.length?Math.min(...times):created}
      })
    }
    // Older discarded drafts have no live tasks. Restore their last saved
    // graph for display only, without returning them to the scheduler.
    for(const w of records.filter(r=>r.state==='discarded')){
      const frame=this.db.get('SELECT nodes FROM group_workflow_frames WHERE workflow=? ORDER BY version DESC LIMIT 1',w.id)
      const nodes=frame?JSON.parse(frame.nodes):[]
      const tasks=nodes.map(t=>({...t,pending:false,displayState:['hold','未执行'],versions:[]}))
      ;(data.archivedPlans??=[]).push({id:w.id,goal:w.goal,version:w.version,updated:w.updated,
        state:'discarded',anchor:'discarded:'+w.id,tasks,draft:[],archived:true})
    }
  }
}
