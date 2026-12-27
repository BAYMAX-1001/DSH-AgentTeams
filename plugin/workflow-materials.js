import {stageReferences} from './project-references.js'
import {fingerprint} from './workspace-knowledge.js'
import {need} from './store.js'
import {audit} from './policy.js'
import {RequiredMaterials} from './required-materials.js'

const stale='资料版本、交付或计划已变化，请重新核对资料版本与下游影响。'

// Only a read by the actual assignee on an input run establishes a
// dependency. A supplied excerpt, a namesake or the latest run of a pinned
// predecessor cannot stand in for that input.
export class WorkflowMaterials extends RequiredMaterials{
  constructor(flow){
    super(flow)
    this.db.db.exec('CREATE TABLE IF NOT EXISTS group_material_choices('+
      'workflow TEXT,run TEXT,stamp TEXT,at INTEGER,PRIMARY KEY(workflow,run,stamp))')
  }
  parents(w,node,rows){
    const runs=new Map(),pending=new Set()
    const visit=(task,row)=>{
      if(!row&&pending.has(task.id))return
      if(!row)pending.add(task.id)
      const ids=row&&this.flow.replay.inputs(row.run)?.parents||this.flow.replay.parents(task,rows)
      for(const [index,id] of ids.entries()){
        // Still-unassigned nodes can have an upstream dependency. Include
        // them in the owner's affected list without guessing a run ID.
        if(!id&&!row){visit(w.tasks.find(t=>t.id===task.after[index]));continue}
        const parent=rows.find(r=>r.run===id)
        if(runs.has(id))continue
        need(parent&&parent.node===task.after[index],stale)
        runs.set(id,parent)
        visit(w.tasks.find(t=>t.id===parent.node),parent)
      }
    }
    visit(node,rows.find(r=>r.current&&r.node===node.id))
    return runs
  }
  references(w,assignments,group){
    const r=this.flow.group.current(w.session,w.binding)
    need(r.team===w.team,stale)
    return stageReferences(this.flow.group,r,[...assignments.keys()],[],group,assignments,w.anchor).items
  }
  // Review only the active attempts. A replacement needs its own receipt
  // even if the predecessor read a source with the exact same title.
  requiredEvidence(r,assignments,group){
    const required=[]
    for(const [run,row] of assignments){
      const assignment=this.assignment(r,run)
      if(assignment?.actor!==row.member)continue
      for(const item of this.reviewAssignment(r,assignment,group))required.push({node:row.node,...item})
    }
    return required
  }
  // A request to revise sends no document content and grants no read.
  // Recheck the selected versions at launch, including delayed approvals.
  refresh(w,node,rows){
    const expected=node.replay?.materials
    if(!expected?.length)return ''
    const assigned=new Map(rows.filter(r=>expected.some(x=>x.run===r.run)).map(r=>[r.run,r]))
    const member=rows.find(r=>r.current&&r.node===node.id)?.member||node.replay.member
    const refs=this.references(w,assigned)
    const names=expected.map(x=>{
      const ref=refs.find(item=>item.id===x.id&&item.proof===x.proof&&item.status!=='unavailable')
      need(ref,stale)
      // A replacement member does not inherit the former reader's access.
      if(assigned.get(x.run).member===member)return {source:ref.source,name:ref.name,version:ref.current}
      return {source:'请按本分工权限核对资料'}
    })
    return '按新版调整。先按现有权限重新读取以下资料，核对差异并修订受影响部分。无法核实时说明缺口，不要沿用旧结论或重复外部操作。'+JSON.stringify(names)
  }
  evaluate(w,rows,inputs,group){
    if(!inputs.size)return []
    const required=row=>row.current&&w.tasks.find(t=>t.id===row.node)?.replay?.materials||[]
    const assigned=new Map(inputs)
    for(const row of inputs.values())for(const x of required(row)){
      const original=rows.find(r=>r.run===x.run)
      if(original)assigned.set(x.run,original)
    }
    const refs=this.references(w,assigned,group)
    const latest=new Map()
    for(const item of refs){
      if(!latest.has(item.run))latest.set(item.run,new Map())
      const reads=latest.get(item.run)
      if(!reads.has(item.material))reads.set(item.material,item)
    }
    const issues=[]
    for(const row of inputs.values()){
      const reads=latest.get(row.run)||new Map()
      const changed=[...reads.values()].filter(item=>item.status!=='current')
      // A rerun based on changed material must actually re-read it. A text
      // claim of having checked a new version is not a tool receipt.
      for(const x of required(row))if(!reads.has(x.material)){
        const previous=refs.find(item=>item.id===x.id)
        changed.push({...previous,status:previous&&previous.status!=='unavailable'?'unread':'unavailable'})
      }
      if(!changed.length)continue
      const unavailable=changed.some(x=>x.status==='unavailable')
      const unread=changed.some(x=>x.status==='unread')
      let evidence
      if(!unavailable)try{evidence=this.flow.replay.evidence(row,false)}catch{}
      const stamp=evidence&&fingerprint([w.session,w.binding,w.team,w.id,w.anchor,row.run,row.member,evidence,
        changed.map(x=>[x.proof,x.status])])
      const kept=stamp&&!unread&&this.db.get('SELECT at FROM group_material_choices WHERE workflow=? AND run=? AND stamp=?',
        w.id,row.run,stamp)?.at
      issues.push({node:row.node,run:row.run,stamp,kept,unavailable,unread,changed})
    }
    return issues
  }
  check(w,node,rows){
    const refresh=this.refresh(w,node,rows)
    const issues=this.evaluate(w,rows,this.parents(w,node,rows))
    const issue=issues.find(x=>!x.kept)
    if(issue){
      const why=issue.unavailable?'已读资料已不可用':issue.unread?'新版资料尚未读取':'已读资料版本有变化'
      need(false,'前置分工 '+issue.node+' 的'+why+'，请在「资料版本与下游影响」核对。')
    }
    return [refresh,issues.length?'用户已选择沿用本次交付版本，勿把新版资料当作原验收依据。前置分工 '+issues.map(x=>x.node).join('、'):''].filter(Boolean).join('\n')
  }
  // Rebuild the same per-run scope at review and commit. Never use an
  // affected list, source name or version supplied by the browser.
  pending(w,group){
    const rows=this.flow.runs(w.id),inputs=new Map(),targets=new Map()
    const waiting=w.tasks.filter(t=>{
      if(t.supersededBy)return false
      const row=rows.find(r=>r.current&&r.node===t.id)
      // A sent request can still fail the required-input check at delivery.
      // Keep that blocked consumer visible even when it has no successor.
      return !row||row.status==='blocked'||row.status!=='done'&&!this.db.get('SELECT 1 FROM group_deliveries WHERE run=?',row.run)
    })
    for(const node of waiting){
      for(const [id,row] of this.parents(w,node,rows)){
        if(row.status!=='done')continue
        inputs.set(id,row)
        if(!targets.has(id))targets.set(id,[])
        targets.get(id).push(node.id)
      }
    }
    return this.evaluate(w,rows,inputs,group).map(x=>({...x,targets:targets.get(x.run)}))
  }
  reviews(w,group){
    return this.pending(w,group).map(({changed,...review})=>({...review,items:changed.map(({name,status,version,current})=>
      ({name:name||'资料已不可用',status,version,current}))}))
  }
  decision(w,p){
    need(w.state==='active'&&!this.flow.hold(w)&&!w.draft.length&&this.flow.replay.unchanged(w.session,w.anchor),stale)
    const row=this.pending(w).find(x=>x.run===p.run)
    need(row?.stamp&&row.stamp===p.materialStamp&&!row.kept,stale)
    return row
  }
  keep(w,p){
    const row=this.decision(w,p)
    need(p.confirmed===true&&!row.unread,stale)
    this.db.sql('INSERT INTO group_material_choices VALUES(?,?,?,?)',w.id,row.run,row.stamp,Date.now())
    audit(this.db,'','用户','沿用本次交付版本',w.id+' · '+row.node)
    return {id:w.id,version:w.version,state:w.state}
  }
  revision(w,p){
    const row=this.decision(w,p)
    need(p.includeSource===true&&this.flow.runs(w.id).some(r=>r.current&&r.run===row.run),stale)
    const focus=this.flow.focus.get(w),task=w.tasks.find(t=>t.id===row.node)
    need(!focus||focus.following&&focus.phase===(task.phase||task.stageId||task.id),'请先回到原分工所属步骤核对交付。')
    return row.changed.map(({id,run,proof,material})=>({id,run,proof,material}))
  }
}
