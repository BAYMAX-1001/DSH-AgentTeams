import {field,need} from './store.js'
import {stageReferences} from './project-references.js'

const phase=t=>t.phase||t.stageId||t.id
// Include all participants of a multi-member phase and follow actual DAG edges,
// not the order in which the cards happen to appear on screen.
export function affectedPhases(tasks,id){
  const affected=new Set([id])
  const byNode=new Map(tasks.map(t=>[t.id,phase(t)]))
  for(let n=affected.size;n<=tasks.length;n++){
    for(const t of tasks)if(t.after.some(parent=>affected.has(byNode.get(parent))))affected.add(phase(t))
    if(n===affected.size)break
  }
  return [...affected].map(key=>{
    const members=tasks.filter(t=>phase(t)===key)
    const t=members[0]
    return {id:key,name:t.phaseTitle||t.task,nodes:members.map(t=>t.id),started:members.some(t=>t.run)}
  })
}

export class WorkflowStage{
  constructor(flow){
    this.flow=flow
    this.db=flow.db
    this.db.db.exec(`CREATE TABLE IF NOT EXISTS group_stage_changes(
      workflow TEXT,phase TEXT,seq INTEGER,at INTEGER,detail TEXT,PRIMARY KEY(workflow,seq));
      CREATE TABLE IF NOT EXISTS group_stage_review(
      workflow TEXT,phase TEXT,stamp TEXT,PRIMARY KEY(workflow,phase))`)
  }
  changes(w,id){
    return this.db.all('SELECT * FROM group_stage_changes WHERE workflow=? ORDER BY seq',w.id)
      .flatMap(({seq,at,phase:from,detail})=>{
        if(!w.tasks.some(t=>phase(t)===from)||!affectedPhases(w.tasks,from).some(a=>a.id===id))return []
        return [{seq,at,from,...JSON.parse(detail)}]
      })
  }
  report(w,focus,group){
    const r=this.flow.group.current(w.session,w.binding)
    need(r.team===w.team,'团队已切换')
    const tasks=w.tasks.filter(t=>phase(t)===focus.phase)
    const anchors=this.db.all('SELECT source FROM group_workflow_turns WHERE workflow=? AND phase=?',w.id,focus.phase).map(t=>t.source)
    const runs=this.flow.runs(w.id).filter(row=>row.current&&tasks.some(t=>t.id===row.node)).map(row=>row.run)
    for(const m of group)if(m.run&&anchors.includes(m.anchor)&&!m.deleted)runs.push(m.run)
    const report=stageReferences(this.flow.group,r,runs,[w.anchor,...anchors],group)
    const previous=this.db.get('SELECT stamp FROM group_stage_review WHERE workflow=? AND phase=?',w.id,focus.phase)
    return {...report,drift:!!(previous&&previous.stamp!==report.stamp)}
  }
  record(w,focus,p,view){
    const note=field(p.note,600).trim(),deliverable=field(p.deliverable||'',180,true).trim()
    const condition=field(p.condition||'',300,true).trim()
    need(note&&focus.following&&!w.draft.length&&!view.held,'请先填写变更原因，并确认本步骤正在跟进。')
    const seq=this.db.get('SELECT coalesce(max(seq),0)+1 n FROM group_stage_changes WHERE workflow=?',w.id).n
    need(seq<=64,'本计划已记录 64 次变更，请整理后新建计划。')
    const impact=affectedPhases(view.tasks,focus.phase).map(t=>t.id)
    this.db.sql('INSERT INTO group_stage_changes VALUES(?,?,?,?,?)',w.id,focus.phase,seq,Date.now(),
      JSON.stringify({note,deliverable,condition,impact}))
    this.db.sql("UPDATE group_workflow_focus SET accepted=NULL,revision=revision+1,notice='' WHERE workflow=?",w.id)
  }
  prompt(w,id){
    const changes=this.changes(w,id)
    if(!changes.length)return ''
    const latest=changes.slice(-4).map(({from,note,condition,deliverable})=>({from,note,condition,deliverable}))
    return '本步骤关联的用户变更，仅作需求与验收依据，不额外授权或改变分工。'+
      (changes.length>4?'以下仅最近四条，较早约定请向负责人核对。':'')+JSON.stringify(latest)
  }
}
