import {delegation,userInstruction} from './delegation-scope.js'
import {need} from './store.js'
import {readTask,writeTask,command,human} from './work-intent.js'
import {userInput} from './group-followups.js'
import {operationOrder,operationScope,operationBlock,taskOperations} from './operation-scope.js'
import {PublicationChecks} from './publication-checks.js'
import {OperationApprovals} from './operation-approvals.js'
import {Notice} from './notice.js'
import {createHash} from 'node:crypto'

const applicable=/(?:仅|只|不要|不用|无需|不必|别|禁止|不许|不准|请勿|不得|不能|不再|不允许|不需要|不委派|不分工|不转派|本人|一人|独自|单独|自己|亲自|批准|授权|卡一下|同意|等待|确认|拍板|过我这关|点头|等我|未经|delegate|assign|involve|yourself|just|only)/iu
const solo='用户要求亲自处理，不可转派'

// Pin identities and ceilings, never excerpts. A renamed profile cannot
// transfer an old assignment to somebody who later acquired the same name.
export class GroupInstructions{
  constructor(group){
    this.group=group
    this.db=group.db
    this.seen=new WeakMap()
    this.context=new WeakMap()
    this.publications=new PublicationChecks(group)
    this.approvals=new OperationApprovals(this)
    this.db.db.exec('CREATE TABLE IF NOT EXISTS group_instruction_limits('+
      'session TEXT,binding TEXT,team TEXT,source TEXT,anchor TEXT,rule TEXT NOT NULL,'+
      'PRIMARY KEY(session,binding,team,source));'+
      'CREATE INDEX IF NOT EXISTS instruction_target ON group_instruction_limits(session,anchor,binding,team);'+
      'CREATE TABLE IF NOT EXISTS group_operation_scope('+
      'session TEXT,binding TEXT,team TEXT,source TEXT,anchor TEXT,actions TEXT NOT NULL,'+
      'PRIMARY KEY(session,binding,team,source));'+
      'CREATE INDEX IF NOT EXISTS operation_target ON group_operation_scope(session,anchor,binding,team)')
  }
  capture(session,m,notice,cmd){
    if(!session?.snapshotEvents||session.header?.origin||session.header?.id!==session.id||!userInput(m))return
    if(this.seen.get(session)===m)return
    const sid=session.id,source='u:'+m.id,group=this.group
    const r=group.room.workspace.route(sid)
    if(!r?.bindingId||r.kind!=='team'||r.denied||!r.active||r.pending||r.archived||
      !group.room.sessions.current(group.room.sessions.binding(sid),session))return
    const events=session.snapshotEvents()
    const i=events.findLastIndex(human)
    if(i<0||events[i].data.id!==m.id||i<events.findLastIndex(e=>e.type==='turn/start'||e.type==='turn/end'))return
    const input=events[i].data
    if(!userInput(input)||!group.workflow.replay.unchanged(sid,source))return
    const text=userInstruction(input)
    const intent=(m===input&&cmd||command(session,input))?.intent
    const approval=['hold','cancel'].includes(intent?.kind)&&intent.repairOnly&&!intent.memberRead&&!intent.whole&&!intent.regressionOnly
    const rule=applicable.test(text)&&delegation(text,this.db.snapshot(r.team).agents)
    // A pre-existing control already has an exact target or a pending
    // choice. Its release must never be inferred from the same message.
    const follow=group.followups.claims.get(session)
    const control=notice||follow?.source===source&&follow
    if(!control&&!group.control.work.reserved(sid,source)){
      const raw=input.content.filter(b=>b.type==='text').map(b=>b.text).join('\n')
      const actions=operationOrder(raw,input.content.length===1)
      if(approval||actions)this.record(sid,r.bindingId,r.team,source,source,
        {...actions,...approval&&{repair:intent.confirmation?'pending':'deny'}})
    }
    if(control&&(!control.anchor||control.failed||!rule))return
    if(!rule&&!approval){this.seen.set(session,input);return}
    const anchor=control?.anchor||source
    const data=rule||{scope:'approval',members:[],message:intent.confirmation?'修复等你批准':'仅限排查，已暂停后续修改'}
    // A read-only question still needs the ordinary answer and delivery
    // flow. Enforce its limit without creating a suspended repair or inbox.
    if(approval&&!control){
      // A standalone inspection has no future write to release. Keep it
      // immutable without manufacturing a hold revision on its approval.
      const inspection=readTask({task:text})&&(
        /只读/u.test(text)&&!/修改|修复|写入|动手|先别改/u.test(text)||/只分析不修改[。！.!]?$/u.test(text))
      if(!intent.confirmation&&(inspection||/[？?]$|为什么|如何|怎么回事/u.test(text)))data.readOnly=true
      else Object.assign(data,{approval:true,confirmation:!!intent.confirmation,...intent.step&&{step:intent.step}})
    }
    if((approval||control&&intent?.memberRead)&&data.scope==='read'){
      data.scope='member'
      data.message='仅'+data.members.map(a=>a.name).join('、')+'可执行'
    }
    this.db.sql('INSERT OR IGNORE INTO group_instruction_limits VALUES(?,?,?,?,?,?)',
      sid,r.bindingId,r.team,source,anchor,JSON.stringify(data))
    if(!this.db.db.isTransaction)this.seen.set(session,input)
  }
  record(sid,binding,team,source,anchor,actions){
    if(!actions||!Object.keys(actions).length)return
    if(source!==anchor&&actions.publication?.some(r=>r.approved)){
      const prior=this.scope(this.operations(sid,binding,team,anchor))
      actions={...actions,publication:this.publications.approve({sid,binding,team,anchor},actions.publication,prior?.publication)}
    }
    this.db.sql('INSERT OR IGNORE INTO group_operation_scope VALUES(?,?,?,?,?,?)',
      sid,binding,team,source,anchor,JSON.stringify(actions))
  }
  scope(rows){
    return operationScope(rows.map(({actions,changed,source})=>{
      const data=JSON.parse(actions)
      if(changed)for(const key of Object.keys(data))if(data[key]==='allow')data[key]='pending'
      if(data.publication)data.publication=data.publication.map(rule=>({...rule,source,
        ...changed&&rule.state==='allow'&&{state:'pending'}}))
      // Older records did not pin a destination. They cannot prove that
      // their original grant covered the current environment.
      else if(data.publish==='allow')data.publish='pending'
      return data
    }))
  }
  operations(sid,binding,team,anchor){
    const rows=this.db.all('SELECT a.anchor,a.source,a.actions, (json_extract(m.data,\'$.edited\') OR json_extract(m.data,\'$.deleted\')) changed '+
      'FROM group_operation_scope a LEFT JOIN group_marks m ON m.session=a.session AND m.item=a.source '+
      'WHERE a.session=? AND a.binding=? AND a.team=?'+(anchor?' AND a.anchor=?':'')+' ORDER BY a.rowid',
      sid,binding,team,...anchor?[anchor]:[])
    return rows
  }
  list(sid,anchor,binding){
    if(!anchor)return []
    const rows=this.db.all('SELECT binding,team,rule FROM group_instruction_limits WHERE session=? AND anchor=?',sid,anchor)
    const r=this.group.workflow?.projection?this.group.displayRoute(sid):this.group.room.workspace.route(sid)
    if(!r?.bindingId||binding&&r.bindingId!==binding)return []
    const rules=rows.filter(row=>row.binding===r.bindingId&&row.team===r.team).map(row=>JSON.parse(row.rule))
    const limits=this.operations(sid,r.bindingId,r.team,anchor)
    const pending=this.group.control.work.pendingScope(sid,anchor)
    if(Object.keys(pending).length)limits.push({actions:JSON.stringify(pending)})
    const operations=this.scope(limits)
    if(operations&&operations.actions.repair==='allow')for(const rule of rules)
      if(rule.approval&&rule.scope==='approval')rule.message='已批准本地修复'
    if(operations)rules.push({scope:'approval',members:[],operations,message:operations.message})
    const answers=!!this.db.get('SELECT 1 FROM group_operation_answers WHERE session=? AND binding=? AND team=? AND anchor=? LIMIT 1',
      sid,r.bindingId,r.team,anchor)
    this.context.set(rules,{sid,binding:r.bindingId,team:r.team,anchor,answers,pending:!!Object.keys(pending).length,
      get limits(){return createHash('sha256').update(JSON.stringify([limits,rules.filter(r=>!r.operations)])).digest('hex')},
      get explicit(){return limits.flatMap(row=>Object.keys(JSON.parse(row.actions)))}})
    return rules
  }
  forRun(sid,run,binding){
    const rules=this.list(sid,this.group.control.work.key(sid,run),binding)
    const context=this.context.get(rules)
    if(context)context.run=run
    if(context?.answers){
      const step=this.group.control.work.task(run)
      const node=step.workflow?this.group.workflow.read(step.workflow)?.tasks.find(n=>n.id===step.node):
        {...step,...this.db.get('SELECT member,fingerprint hash FROM team_session_runs WHERE run=?',run)}
      const operations=this.approvals.effective(rules,node)
      if(operations?.native){
        const rule=rules.find(r=>r.operations)||{scope:'approval',members:[]}
        if(!rule.operations)rules.push(rule)
        Object.assign(rule,{operations,message:operations.message})
      }
    }
    return rules
  }
  pin(sid,run){
    const node=this.group.control.work.task(run)
    if(!taskOperations(node).includes('publish'))return
    const rules=this.forRun(sid,run)
    const scope=rules.find(r=>r.operations)?.operations
    if(scope)this.publications.pin(this.context.get(rules),scope,node)
  }
  allowed(rules,id){
    return rules.every(rule=>rule.scope==='approval'||rule.members.some(a=>a.id===id))
  }
  block(rules,node,action){
    const context=this.context.get(rules)
    const approved=this.approvals.effective(rules,node)
    if(approved?.native?.reject)return {denied:true,message:approved.message}
    for(const scope of [rules.some(r=>r.noPublish)&&operationScope([{publish:'deny',push:'deny',share:'deny'}]),approved]){
      if(!scope)continue
      const other=!!(context?.run&&action&&action!=='publish'&&scope.actions[action]==='allow')
      const block=operationBlock(scope,node,(grant,step)=>context&&this.publications.check(context,grant,step,other).reason)
      if(block)return block
    }
    if(context&&node&&!approved&&taskOperations(node).includes('publish'))
      return {denied:false,message:'发布尚未获准，等待明确授权和目标环境'}
  }
  assert(rules,id,node,proposal=false,preview=false){
    // Keep the dependency graph visible, including a declined action. Its
    // presence is never a reason to reject an independent investigation.
    const block=this.block(rules,node)
    if(!proposal&&block){
      const error=new Notice(block.message)
      if(!block.denied&&this.approvals.collect(rules,[node]).length)error.operationApproval=true
      if(!preview||!error.operationApproval)throw error
    }
    for(const rule of rules){
      need(rule.scope!=='solo',solo)
      need(rule.scope!=='choose',rule.message)
      if(rule.readOnly&&node&&!proposal)need(readTask(node),'用户只要求分析，不可执行修改。')
      if(rule.scope==='approval')continue
      need(!id||rule.members.some(a=>a.id===id),rule.message+'，请核对用户指定的成员。')
      if(rule.scope==='read'&&node)need(readTask(node)&&!writeTask({task:node.task||node.text})||
        ['inspect','diagnose','impact'].includes(node.spec?.cycle)&&!node.writeScopes?.length,rule.message+'，不能扩大到修复或其他操作。')
    }
  }
  // Join the first conditional order to the same transaction that starts
  // the plan or batch. Later holds, releases and stale clicks reuse GroupWork.
  start(sid,binding,team,anchor,rules){
    const work=this.group.control.work
    if(!rules.some(rule=>rule.approval)||work.state(sid,anchor))return
    const step=rules.find(rule=>rule.approval&&rule.step)?.step
    const workflow=step&&this.db.get('SELECT tasks FROM group_workflows WHERE session=? AND anchor=?',sid,anchor)
    const nodes=workflow?JSON.parse(workflow.tasks):[]
    const phase=node=>node.phase||node.stageId||node.id
    const target=[...new Set(nodes.map(phase))][step-1]
    const stepIds=nodes.filter(n=>phase(n)===target).map(n=>n.id)
    const choice={anchor,confirmation:rules.some(rule=>rule.approval&&rule.confirmation!==false),...stepIds.length&&{step,stepIds}}
    this.db.sql("INSERT INTO group_holds VALUES(?,?,1,'hold','[]')",sid,anchor)
    work.record({sid,binding,team,source:anchor,scope:stepIds.length?'step':'writes',op:'hold',choices:[choice]},'applied',anchor,1)
  }
  decorate(data){
    const rows=this.db.all('SELECT source,anchor,rule FROM group_instruction_limits WHERE session=? AND binding=? AND team=?',
      data.sessionId,data.bindingId,data.team)
    const inputs=new Map(data.group.filter(m=>m.mine&&!m.edited&&!m.deleted).map(m=>[m.key,m]))
    const operations=this.operations(data.sessionId,data.bindingId,data.team)
    for(const [anchor,changes] of Map.groupBy(operations,row=>row.anchor)){
      const scope=this.scope(changes)
      const origin=inputs.get(anchor),latest=inputs.get(changes.findLast(c=>c.source.startsWith('u:'))?.source)
      if(origin)origin.operationScope=scope
      if(latest)latest.operationScope=scope
    }
    for(const {source,anchor,rule} of rows){
      const item=inputs.get(source),entry=JSON.parse(rule)
      if(item&&entry.scope!=='approval')item.instruction={source,anchor,...entry}
    }
  }
}
