import {createHash} from 'node:crypto'
import {need} from './store.js'
import {publicationTargets,taskOperations} from './operation-scope.js'
import {environmentName,passedTests,publicationRule} from './publication.js'

const digest=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex')
const stale='交付或要求已变化，请核对当前版本后重新批准发布'
const issued='本次发布已发出，请先核对执行结果，不要重复发布'
const missing='尚无本次交付的有效测试通过结果'
const phase=node=>node.phase||node.stageId||node.id

// Permission follows the human anchor. Evidence follows the actual DAG
// edges, not the most recent message, unrelated runs or the plan version
// (a pause/resume alone also changes the plan version).
export class PublicationChecks{
  constructor(group){
    this.group=group
    this.db=group.db
    this.db.db.exec('CREATE TABLE IF NOT EXISTS group_publication_claims('+
      'run TEXT PRIMARY KEY,session TEXT,binding TEXT,team TEXT,anchor TEXT,source TEXT,target TEXT,stamp TEXT,'+
      'UNIQUE(session,binding,team,anchor,source,target));'+
      'CREATE TABLE IF NOT EXISTS group_publication_calls('+
      'session TEXT,binding TEXT,team TEXT,anchor TEXT,source TEXT,target TEXT,run TEXT,at INTEGER,'+
      'PRIMARY KEY(session,binding,team,anchor,source,target))')
  }
  workflow({sid,binding,team,anchor}){
    const ref=this.db.get("SELECT id FROM group_workflows WHERE session=? AND binding=? AND team=? AND anchor=? AND state!='discarded'",
      sid,binding,team,anchor)
    return ref&&this.group.workflow.read(ref.id)
  }
  // A short approval is meaningful only against one existing destination.
  // Replaying, editing or replacing that delivery invalidates the approval.
  approve(context,rules,prior){
    const w=this.workflow(context)
    if(!w)return rules
    const candidates=w.tasks.filter(n=>!n.supersededBy&&taskOperations(n).includes('publish'))
    return rules.map(rule=>{
      if(rule.state!=='allow'||!rule.approved)return rule
      const options=prior?.filter(r=>r.state!=='deny')||[]
      const inherited=options.length===1?options[0].target:null
      const only=candidates.length===1&&publicationTargets(candidates[0])
      const target=rule.target||inherited||(!prior?.some(r=>r.target)&&only?.length===1?only[0]:'')
      const nodes=candidates.filter(n=>publicationTargets(n).includes(target))
      if(nodes.length!==1)return {...rule,target,state:'pending',confirmation:true}
      const result=this.delivery(w,nodes[0])
      return {...rule,target,approval:result.stamp||'unavailable'}
    })
  }
  delivery(w,node){
    const flow=this.group.workflow,stage=flow.focus.stage
    const rows=flow.runs(w.id)
    const changes=stage.current(w,phase(node))
    const inputs=changes.map(c=>[c.seq,c.items,c.revoked])
    const proof=[],answers=[]
    for(const run of flow.replay.parents(node,rows)){
      const row=rows.find(r=>r.run===run&&r.current)
      if(!row||row.status!=='done')return {reason:'等待当前前置交付完成'}
      const answer=this.group.plan.answer(row)
      if(!answer?.text||answer.deleted||!flow.replay.unchanged(w.session,'m:'+answer.seq))return {reason:stale}
      try{proof.push([run,flow.replay.evidence(row)])}
      catch{return {reason:stale}}
      const step=w.tasks.find(n=>n.id===row.node)
      const received=this.db.all('SELECT DISTINCT i.seq FROM group_stage_inputs i JOIN group_deliveries d '+
        'ON i.run=d.run AND i.request=d.request WHERE i.workflow=? AND i.run=? AND d.accepted IS NOT NULL',w.id,run)
      const current=changes.every(c=>received.some(r=>r.seq===c.seq))
      answers.push({text:answer.text,verification:step.kind==='verify',current})
    }
    const stamp=digest([w.id,node.id,node.task,node.acceptance,node.replay?.revision,inputs,proof])
    return {stamp,answers}
  }
  key({sid,binding,team,anchor},rule){
    return [sid,binding,team,anchor,rule.source,rule.target]
  }
  check(context,rule,node,otherAction=false){
    const w=this.workflow(context)
    let stamp=''
    if(w){
      const step=w.tasks.find(n=>n.id===(node?.node||node?.id))
      if(!step&&node?.id&&w.draft.some(n=>n.id===node.id))return {}
      if(!step)return {reason:'发布须使用本次计划中的对应分工'}
      const result=this.delivery(w,step)
      if(result.reason)return result
      stamp=result.stamp
      if(rule.approval&&rule.approval!==stamp)return {reason:stale}
      if(rule.tests&&(!result.answers.length||result.answers.some(a=>
        !a.current||!passedTests(a.text,rule.testTarget,a.verification))))
        return {reason:(rule.testTarget?environmentName(rule.testTarget)+' · ':'')+missing}
      if(this.group.workflow.progress.inspect(w).blocked)
        return {reason:'前置交付仍有未核对的要求，暂缓发布'}
    }else if(rule.tests||rule.approval)return {reason:rule.tests?missing:stale}
    const key=this.key(context,rule)
    const run=context.run||node?.run||w&&this.db.get('SELECT run FROM group_workflow_runs WHERE workflow=? AND node=? AND current=1',
      w.id,node?.node||node?.id)?.run
    const prior=this.db.get('SELECT run,stamp FROM group_publication_claims WHERE session=? AND binding=? AND team=? AND anchor=? AND source=? AND target=?',...key)
    if(prior&&prior.run!==run)return {reason:issued}
    if(prior&&prior.stamp!==stamp)return {reason:stale}
    if(run&&!prior&&this.db.get('SELECT 1 FROM group_publication_claims WHERE run=?',run))return {reason:stale}
    // A completed publication in this exact run must not consume another
    // separately approved action. All evidence and run checks still apply.
    if(!(otherAction&&run&&prior?.run===run)&&
      this.db.get('SELECT 1 FROM group_publication_calls WHERE session=? AND binding=? AND team=? AND anchor=? AND source=? AND target=?',...key))
      return {reason:issued}
    return {stamp}
  }
  pin(context,scope,node){
    const targets=publicationTargets(node)
    if(!targets.length&&scope?.chosenTarget)targets.push(scope.chosenTarget)
    if(targets.length!==1)return
    const rule=publicationRule(scope?.publication,targets[0])
    if(rule?.state!=='allow')return
    const result=this.check(context,rule,node)
    need(!result.reason,result.reason)
    this.db.sql('INSERT OR IGNORE INTO group_publication_claims VALUES(?,?,?,?,?,?,?,?)',
      context.run,...this.key(context,rule),result.stamp)
  }
  // Only the real guard, after all plugin checks, may consume a grant.
  // A dry run or viewing the permissions panel never spends it.
  issue(context,rule){
    if(!this.db.sql('INSERT OR IGNORE INTO group_publication_calls VALUES(?,?,?,?,?,?,?,?)',
      ...this.key(context,rule),context.run||null,Date.now()).changes)return issued
  }
}
