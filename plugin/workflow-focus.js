import {WorkflowStage,affectedPhases} from './workflow-stage.js'
import {createHash} from 'node:crypto'
import {field,need,Notice} from './store.js'

const phase=t=>t.phase||t.stageId||t.id
const stages=w=>[...new Set(w.tasks.map(phase))]
const title=t=>t.phaseTitle||t.task
const messageText=m=>(m.content||[]).filter(b=>b.type==='text').map(b=>b.text).join('\n').trim()
const command=text=>text?.trim().match(/^(?:请)?(?:现在)?(?:开始|进入|进行|推进到|转入)(?:下一步|下个阶段|需求确认|开发|修复|测试|验收|归档|步骤\s*[A-Za-z0-9_-]{1,32})[。！!]?$/u)?.[0]
const target=text=>text.replace(/^(?:请)?(?:现在)?(?:开始|进入|进行|推进到|转入)(?:步骤\s*)?/u,'').replace(/[。！!]$/u,'')
const kinds={开发:'develop',修复:'fix',测试:'verify',验收:'review'}
const stale='当前步骤或交付已经变化，请刷新后核对。'
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const scope=w=>[w.session,w.binding,w.team]
const done=t=>t.status==='done'&&!t.reason&&(!t.quality||t.quality.status==='passed'||t.supersededBy)
const stampOf=m=>[m.key,m.version,m.text,m.deleted,(m.media||[]).map(f=>[f.name,f.digest,f.bytes])]

// Exactly one conversational focus per binding. Suspending collection never
// releases a gate or cancels work. The scheduler still checks each dependency.
export class WorkflowFocus{
  constructor(flow){
    this.flow=flow
    this.stage=new WorkflowStage(flow)
    this.db=flow.db
    this.db.db.exec(`CREATE TABLE IF NOT EXISTS group_workflow_focus(
      workflow TEXT PRIMARY KEY,session TEXT,binding TEXT,team TEXT,phase TEXT,following INTEGER,
      accepted TEXT,notice TEXT,revision INTEGER);
      CREATE UNIQUE INDEX IF NOT EXISTS focus_by_binding ON group_workflow_focus(session,binding,team) WHERE following=1;
      CREATE TABLE IF NOT EXISTS group_step_commands(session TEXT,binding TEXT,team TEXT,source TEXT,notice TEXT,
        PRIMARY KEY(session,binding,team,source));
      CREATE TABLE IF NOT EXISTS group_step_returns(workflow TEXT,phase TEXT,PRIMARY KEY(workflow,phase));
      CREATE TABLE IF NOT EXISTS group_step_handoffs(workflow TEXT,phase TEXT,source TEXT,stamp TEXT,refs TEXT,
        PRIMARY KEY(workflow,phase))`)
  }
  get(w){return this.db.get('SELECT * FROM group_workflow_focus WHERE workflow=? AND session=? AND binding=? AND team=?',w.id,...scope(w))}
  active(sid){
    const r=this.flow.room.workspace.route(sid)
    if(r?.kind!=='team'||!r.active||r.pending||r.denied||r.archived)return
    const focus=this.db.get('SELECT * FROM group_workflow_focus WHERE session=? AND binding=? AND team=? AND following=1',sid,r.bindingId,r.team)
    if(!focus)return
    const w=this.flow.read(focus.workflow)
    if(!w||w.state==='discarded'||this.flow.hold(w)==='本次工作已停止'||!stages(w).includes(focus.phase))return
    return {w,focus}
  }
  start(w,id){
    need(stages(w).includes(id)&&!this.flow.hold(w),stale)
    this.db.sql('UPDATE group_workflow_focus SET following=0,revision=revision+1 WHERE session=? AND binding=? AND team=? AND following=1',...scope(w))
    this.db.sql(`INSERT INTO group_workflow_focus VALUES(?,?,?,?,?,1,NULL,'',1) ON CONFLICT(workflow)
      DO UPDATE SET phase=excluded.phase,following=1,accepted=NULL,notice='',revision=revision+1`,w.id,...scope(w),id)
  }
  lifecycle(tasks){
    const ids=stages({tasks})
    // Only recognise an actual phased lifecycle. An ordinary one-off DAG
    // (including a repair + verification pair) retains direct execution.
    const labels=ids.map(id=>tasks.find(t=>phase(t)===id)?.phaseTitle||'')
    return ids.length>=3&&labels.some(x=>/需求|分析|定位/.test(x))&&
      labels.some(x=>/开发|修复/.test(x))&&labels.some(x=>/测试|验收|归档/.test(x))
  }
  initial(w,explicit){
    if(!w.tasks.length||this.get(w)||!(explicit??this.lifecycle(w.tasks)))return false
    need(!this.active(w.session),'本会话正在跟进其他计划。请先暂停原步骤归入，再启动新的逐步验收计划。')
    const first=w.tasks.find(t=>!t.after.length)
    if(first)this.start(w,phase(first))
    return !!first
  }
  targets(w,focus){
    const completed=new Set(w.tasks.filter(done).map(t=>t.id))
    const actions=w.tasks.filter(t=>!t.run&&phase(t)!==focus.phase)
    return [...new Set(actions.map(phase))].filter(id=>actions.filter(t=>phase(t)===id).every(t=>t.after.every(dep=>
      completed.has(dep)||w.tasks.some(row=>row.id===dep&&phase(row)===id))))
  }
  // All document contents are projected from the current public timeline.
  // Save only the approval digest, not a copy of private text or attachments.
  snapshot(plan,focus,group){
    const tasks=plan.tasks.filter(t=>phase(t)===focus.phase)
    const inputs=this.db.all('SELECT source FROM group_workflow_turns WHERE workflow=? AND phase=? ORDER BY rowid',plan.id,focus.phase)
    const anchors=new Set(inputs.map(t=>t.source))
    const runs=new Set(tasks.map(t=>t.run).filter(Boolean))
    for(const m of group)if(m.run&&anchors.has(m.anchor))runs.add(m.run)
    const messages=group.filter(m=>!m.deleted&&(runs.has(m.run)&&m.kind==='reply'||anchors.has(m.key)||anchors.has(m.originKey)||anchors.has(m.replyTo)))
    const visible=messages.map(stampOf)
    // A clarification may itself have a running plan. Its workers are stored
    // in group_workflow_runs, not in the ordinary group_jobs collection.
    const related=inputs.length?this.db.all(`SELECT r.run,t.status FROM group_workflow_turns l
      JOIN group_workflows w ON w.session=l.session AND w.binding=l.binding AND w.team=l.team AND w.anchor=l.source
      JOIN group_workflow_runs r ON r.workflow=w.id AND r.current=1
      JOIN team_session_runs s ON s.run=r.run JOIN threads t ON t.id=s.thread AND t.run=s.run
      WHERE l.workflow=? AND l.phase=? AND w.state!='discarded' ORDER BY r.run`,plan.id,focus.phase):[]
    const inflight=related.some(r=>['running','approval','queued','recovering'].includes(r.status))||inputs.length&&
      this.db.get(`SELECT 1 FROM group_workflow_turns l JOIN group_jobs g ON g.session=l.session AND g.anchor=l.source
      JOIN team_session_runs s ON s.run=g.run JOIN threads t ON t.id=s.thread AND t.run=s.run
      WHERE l.workflow=? AND l.phase=? AND t.status IN ('running','approval','queued','recovering') LIMIT 1`,plan.id,focus.phase)
    const changes=this.stage.changes(plan,focus.phase)
    const stamp=digest([plan.id,plan.version,focus.phase,...changes,tasks.map(t=>[t.id,t.run,t.status,t.quality?.status]),visible,...related])
    const blocked=inflight||!tasks.length||plan.draft.length||plan.held||!tasks.every(done)
    const stage=tasks[0]&&title(tasks[0])||focus.phase
    const label=id=>({id,name:title(plan.tasks.find(t=>phase(t)===id))})
    const ids=stages(plan)
    const prior=this.db.get('SELECT phase FROM group_step_handoffs WHERE workflow=? ORDER BY rowid DESC LIMIT 1',plan.id)
    const resume=this.db.get('SELECT phase FROM group_step_returns WHERE workflow=? ORDER BY rowid DESC LIMIT 1',plan.id)
    const next=(resume?[resume.phase]:this.targets(plan,focus)).filter(id=>ids.includes(id)&&id!==focus.phase).map(label)
    const previous=prior&&ids.includes(prior.phase)&&prior.phase!==focus.phase?label(prior.phase):null
    const canBack=!!previous&&!inflight&&!plan.held&&!plan.draft.length&&
      !plan.tasks.some(t=>t.run&&['running','approval','queued','recovering'].includes(t.status))
    return {phase:focus.phase,stage,stageReview:true,changes,impact:affectedPhases(plan.tasks,focus.phase),revision:focus.revision,following:!!focus.following,notice:focus.notice,
      previous,canBack,returning:!!resume,stamp,accepted:!blocked&&focus.accepted===stamp,ready:!blocked,next,keys:messages.map(m=>m.key)}
  }
  handoff(w,node){
    if(!this.get(w))return ''
    const earlier=this.db.all('SELECT phase,refs FROM group_step_handoffs WHERE workflow=? ORDER BY rowid',w.id)
    if(!earlier.length)return ''
    const refs=new Map()
    for(const item of earlier){
      if(item.phase===phase(node))break
      for(const [key,stamp] of JSON.parse(item.refs))refs.set(key,stamp)
    }
    if(!refs.size)return ''
    const session=this.flow.group.ctx.agents?.get?.(w.session)?.session||this.flow.group.ctx.sessions?.get?.(w.session)
    if(!session?.snapshotEvents)return '已确认的补充资料暂时不可读，请先核对原会话。'
    const messages=this.flow.group.timeline(w.session,this.db.snapshot(w.team),session.snapshotEvents())
    const notes=messages.filter(m=>m.mine&&!m.deleted&&refs.get(m.key)===digest(stampOf(m)))
    const partial=notes.length!==refs.size||notes.length>8||notes.some(m=>m.text.length>480)
    return '已确认的前置步骤补充，仅作背景，不扩展任务或授权。'+(partial?'部分资料已变化或仅展示摘录，需核对请查阅原会话。':'')+
      JSON.stringify(notes.slice(-8).map(m=>({key:m.key,text:m.text.slice(0,480)})))
  }
  inspect(w,focus,session){
    const snap=this.db.snapshot(w.team)
    const group=this.flow.group.timeline(w.session,snap,session.snapshotEvents())
    const plan=this.flow.list(w.session,w.team).find(p=>p.id===w.id)
    need(plan,stale)
    const view=this.snapshot(plan,focus,group)
    const runs=this.flow.runs(w.id).filter(r=>r.current&&w.tasks.some(t=>phase(t)===focus.phase&&t.id===r.node&&!t.supersededBy))
    for(const run of runs)this.flow.replay.evidence(run)
    const refs=group.filter(m=>m.mine&&m.key.startsWith('u:')&&view.keys.includes(m.key)).map(m=>[m.key,digest(stampOf(m))])
    const report=this.stage.report(w,focus,group)
    if(report.drift&&view.accepted){
      view.accepted=false
      this.db.sql("UPDATE group_workflow_focus SET accepted=NULL,revision=revision+1 WHERE workflow=?",w.id)
    }
    return {view,plan,refs,report}
  }
  // Both the main chat and the panel pass the same gate inside the caller's
  // transaction. Re-entering a finished phase never replays its side effects.
  advance(w,focus,view,refs,id,source){
    need(view.accepted,'请先核对并确认当前步骤的最新交付。')
    if(id==null){
      need(w.state==='done'&&!view.next.length&&!view.returning,'还有步骤未完成，暂不能归档。')
      this.db.sql("UPDATE group_workflow_focus SET following=0,notice='已归档',revision=revision+1 WHERE workflow=?",w.id)
    }else{
      need(view.next.some(n=>n.id===id),'目标步骤暂不能推进，请核对依赖和当前进度。')
      this.start(w,id)
      this.db.sql('DELETE FROM group_step_returns WHERE workflow=? AND phase=?',w.id,id)
    }
    this.db.sql('INSERT OR REPLACE INTO group_step_handoffs VALUES(?,?,?,?,?)',w.id,focus.phase,source,view.stamp,JSON.stringify(refs))
  }
  act(w,p,session){
    const focus=this.get(w)
    need(p.confirmed===true&&(focus?.revision||0)===p.revision,stale)
    need(focus?.notice!=='已归档','计划已归档，请查看历史轮次。')
    if(['stageReport','stageChange'].includes(p.op)){
      need(focus&&focus.phase===p.phase,stale)
      const plan=this.flow.list(w.session,w.team).find(plan=>plan.id===w.id)
      const group=this.flow.group.timeline(w.session,this.db.snapshot(w.team),session.snapshotEvents())
      need(this.snapshot(plan,focus,group).stamp===p.stamp,stale)
      if(p.op==='stageReport')return this.stage.report(w,focus,group)
      this.stage.record(w,focus,p,plan)
    }else if(p.op==='followStep'){
      const id=field(p.phase,32)
      const active=this.active(w.session)
      need(!active||active.w.id===w.id,'请先暂停另一计划的步骤归入。')
      need(!focus||focus.phase===id,'请先确认当前步骤交付，再推进到其他步骤。')
      const plan=this.flow.list(w.session,w.team).find(row=>row.id===w.id)
      need(plan&&plan.tasks.some(t=>phase(t)===id)&&(focus||plan.tasks.some(t=>t.run&&phase(t)===id)||
        this.targets(plan,{phase:null}).includes(id)),stale)
      if(focus)this.db.sql("UPDATE group_workflow_focus SET following=1,revision=revision+1 WHERE workflow=?",w.id)
      else this.start(w,id)
    }else{
      need(focus?.phase===p.phase,stale)
      if(p.op==='pauseStep')this.db.sql("UPDATE group_workflow_focus SET following=0,revision=revision+1,notice='' WHERE workflow=?",w.id)
      else{
        need(focus.following,stale)
        const {view,refs,report}=this.inspect(w,focus,session)
        need(view.stamp===p.stamp,stale)
        if(p.op==='backStep'){
          need(view.canBack&&view.previous.id===p.target,'请先处理进行中的任务、审批或计划调整，再回退。')
          this.db.sql('INSERT OR REPLACE INTO group_step_returns VALUES(?,?)',w.id,focus.phase)
          this.db.sql('DELETE FROM group_step_handoffs WHERE workflow=? AND phase=?',w.id,p.target)
          this.start(w,p.target)
        }else if(p.op==='advanceStep'||p.op==='finishStep'){
          if(report.drift){
            this.db.sql("UPDATE group_workflow_focus SET accepted=NULL,notice='阶段资料版本有变化，请重新核对资料并确认交付。' WHERE workflow=?",w.id)
            return {id:w.id,version:w.version}
          }
          this.advance(w,focus,view,refs,p.op==='finishStep'?null:field(p.target,32),'panel:'+focus.revision)
          return {id:w.id,version:w.version,state:w.state}
        }else{
          need(p.op==='acceptStep'&&view.ready,stale)
          need(!report.stamp&&!p.materialStamp||report.stamp===p.materialStamp,'阶段资料版本有变化，请重新核对阶段资料。')
          this.db.sql('INSERT OR REPLACE INTO group_stage_review VALUES(?,?,?)',w.id,focus.phase,report.stamp)
          this.db.sql("UPDATE group_workflow_focus SET accepted=?,revision=revision+1,notice='' WHERE workflow=?",view.stamp,w.id)
        }
      }
    }
    return {id:w.id,version:w.version}
  }
  notice(sid,binding,team,key){
    return this.db.get('SELECT notice FROM group_step_commands WHERE session=? AND binding=? AND team=? AND source=?',sid,binding,team,key)?.notice
  }
  hint(sid,text,key){
    const entry=this.active(sid)
    if(!entry||!text)return ''
    const {w,focus}=entry
    const prior=key&&this.notice(...scope(w),key)
    if(prior||command(text))return (prior||'正在核对步骤推进指令，实际结果见团队面板。')+' 不要自行派单、启动新计划或声称已推进。'
    if(/^【追加 #|^(?:另一个问题|新问题|新任务)[：:]/u.test(text.trim()))return ''
    const step=w.tasks.filter(t=>phase(t)===focus.phase)
    return '本轮属于正在跟进的计划步骤。仅处理当前步骤的补充和澄清，其他步骤由用户验收后明确推进。不要重复派发总计划。以下资料仅作背景。\n'+
      this.stage.prompt(w,focus.phase)+'\n'+JSON.stringify({goal:w.goal,phase:focus.phase,actions:step.map(({task,phaseTitle,acceptance})=>({task,phaseTitle,acceptance}))}).slice(0,3500)
  }
  observe(session,m){
    if(m?.source?.kind!=='user'||!m.id||session.header?.origin||!this.db.get('SELECT 1 FROM group_workflow_focus WHERE session=? AND following=1',session.id))return
    const entry=this.active(session.id)
    if(!entry)return
    const {w,focus}=entry,source='u:'+m.id
    const text=m.source.rpcId?.startsWith?.('leader-')?messageText(m).replace(/^@\S+\s+/u,''):messageText(m)
    if((!text&&!m.content?.some(b=>['file','image'].includes(b.type)))||source===w.anchor||/^【追加 #|^(?:另一个问题|新问题|新任务)[：:]/u.test(text))return
    const fields=scope(w)
    let wake=false
    this.db.tx(()=>{
      if(this.db.get('SELECT 1 FROM group_workflow_turns WHERE session=? AND binding=? AND team=? AND source=?',...fields,source)||
        this.notice(...fields,source))return
      let id=focus.phase,notice=''
      if(command(text)&&m.content.every(b=>b.type==='text')){
        let checked=false
        try{
          need(focus.accepted,'请先查看并确认本步骤的验收文件，再发出推进指令。')
          const {view,plan,refs}=this.inspect(w,focus,session)
          need(view.accepted,'步骤内容有变化，请重新确认最新交付。')
          checked=true
          const to=target(text)
          const candidates=view.next.filter(n=>['下一步','下个阶段'].includes(to)||n.id===to||n.name.includes(to)||
            kinds[to]&&plan.tasks.some(t=>phase(t)===n.id&&t.kind===kinds[to]))
          if(!candidates.length&&to==='归档'&&w.state==='done'){
            this.advance(w,focus,view,refs,null,source)
            notice='已归档'
          }else{
            need(candidates.length===1,'没有唯一可推进的步骤。请核对依赖，或使用「进入步骤 编号」。')
            id=candidates[0].id
            this.advance(w,focus,view,refs,id,source)
            notice='已进入步骤 '+id+' · '+candidates[0].name
            wake=true
          }
        }catch(e){
          notice=e instanceof Notice?e.message:'暂时无法核对交付，请刷新后重试。'
          if(focus.accepted&&!checked){
            notice+=' 原确认已失效，请核对交付文件并重新验收。'
            this.db.sql('UPDATE group_workflow_focus SET accepted=NULL,revision=revision+1 WHERE workflow=?',w.id)
          }
          this.db.sql('UPDATE group_workflow_focus SET notice=? WHERE workflow=?',notice,w.id)
        }
        this.db.sql('INSERT INTO group_step_commands VALUES(?,?,?,?,?)',...fields,source,notice)
        // A control message does not also create an empty clarification round.
        return
      }
      this.db.sql('INSERT INTO group_workflow_turns VALUES(?,?,?,?,?,?)',...fields,source,w.id,id)
      this.db.sql("UPDATE group_workflow_focus SET accepted=NULL,notice='',revision=revision+1 WHERE workflow=?",w.id)
    })
    if(wake)this.flow.wake(session.id).catch(()=>this.flow.group.ctx?.logger?.warn?.('步骤已切换，请重新检查待办'))
  }
}
