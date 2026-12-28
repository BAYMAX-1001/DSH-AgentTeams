import {createHash} from 'node:crypto'
import {need,Notice} from './store.js'
import {gate,veto} from './policy.js'
import {redact} from './team-generation.js'
import {taskOperations} from './operation-scope.js'
import {ancestors,canResolve,clauseVerdicts,optional,phase,purpose} from './workflow-evidence.js'
import {ChangeReview} from './workflow-change-review.js'

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const key=(seq,run)=>seq+':'+run
const noIssues=()=>({blocked:false,issues:[],reports:[],resolved:[]})
const keep=(row,proof,source)=>({...row,state:'已复核',proof,source})
const label=issue=>'变更 #'+issue.id+' '+issue.state
const explicit=issue=>['未通过','未验证','需核对'].includes(issue.state)
const message=issues=>!issues.length?'':label(issues[0])+(issues.length>1?'等 '+issues.length+' 项':'')+'，等待负责人核对。'

// The change log is the only source of requirement text. These indices pin
// notifications and retries to the exact version and assignment, never to a
// member name or a mutable "latest" message.
export class WorkflowProgress{
  constructor(flow){
    this.flow=flow
    this.db=flow.db
    this.db.db.exec('CREATE TABLE IF NOT EXISTS group_stage_notifications('+
      'workflow TEXT,run TEXT,seq INTEGER,status TEXT,PRIMARY KEY(workflow,run,seq));'+
      'CREATE INDEX IF NOT EXISTS group_notifications_run ON group_stage_notifications(run,status);'+
      'CREATE TABLE IF NOT EXISTS group_change_signoffs('+
      'workflow TEXT,run TEXT,seq INTEGER,proof TEXT,PRIMARY KEY(workflow,run,seq));'+
      'CREATE TABLE IF NOT EXISTS group_change_replays('+
      'workflow TEXT,node TEXT,seq INTEGER,reason TEXT,source TEXT,PRIMARY KEY(workflow,node,seq,reason))')
    this.review=new ChangeReview(this)
  }
  changed(id){
    const w=this.flow.read(id)
    if(!w||!['active','done'].includes(w.state))return
    this.db.sql("UPDATE group_workflows SET state='active',updated=? WHERE id=?",Date.now(),id)
    // record() can precede linking the source message in this transaction.
    // Schedule only after commit, then re-read the latest version.
    queueMicrotask(()=>{
      if(!this.flow.room.closing&&!this.flow.room.flow.closing)
        this.flow.wake(w.session).catch(()=>this.flow.room.ctx.logger?.warn?.('变更已登记，等待重新调度'))
    })
  }
  notices(id){
    return this.db.all('SELECT run,seq,status FROM group_stage_notifications WHERE workflow=?',id)
  }
  // Explicit phase acceptance covers the delivery the user actually saw.
  // Keep it independent of worker receipts. A new run, changed bytes or
  // later amendment cannot inherit a previous acceptance.
  sign(w,id){
    const changes=this.flow.focus.stage.current(w,id)
    if(!changes.length)return
    for(const row of this.flow.runs(w.id)){
      if(!row.current||row.status!=='done'||!w.tasks.some(t=>t.id===row.node&&phase(t)===id&&!t.supersededBy))continue
      const proof=this.flow.replay.evidence(row)
      for(const c of changes)this.db.sql('INSERT OR REPLACE INTO group_change_signoffs VALUES(?,?,?,?)',w.id,row.run,c.seq,proof)
    }
  }
  received(id){
    return new Set(this.db.all('SELECT i.seq,i.run FROM group_stage_inputs i JOIN group_deliveries d '+
      'ON d.run=i.run AND d.request=i.request WHERE i.workflow=? AND d.accepted IS NOT NULL',id).map(r=>key(r.seq,r.run)))
  }
  notify(w,rows){
    if(this.flow.hold(w)||w.draft.length||!this.db.get('SELECT 1 FROM group_stage_changes WHERE workflow=?',w.id))return
    const focus=this.flow.focus.get(w)
    if(focus&&!focus.following)return
    const active=rows.filter(r=>r.current&&r.status==='running')
    if(!active.length)return
    const changes=this.flow.focus.stage.current(w)
    const received=this.received(w.id)
    for(const row of active){
      const node=w.tasks.find(t=>t.id===row.node)
      if(!node||node.supersededBy||this.flow.group.control.isPaused(w.session,row.run))continue
      // If a first request is still preparing it must include the latest
      // prompt. No supplement is needed until the host has a request.
      if(!this.db.get('SELECT 1 FROM group_deliveries WHERE run=?',row.run))continue
      for(const c of changes){
        if(c.sourceKind!=='request'||!c.impact.includes(phase(node))||received.has(key(c.seq,row.run)))continue
        this.db.sql("INSERT OR IGNORE INTO group_stage_notifications VALUES(?,?,?,'queued')",w.id,row.run,c.seq)
      }
    }
  }
  // Called only inside an admitted group-mail pre-step transaction. A queued
  // reminder never creates another worker request or a fictitious receipt.
  inject(ctx,from,branch){
    const {request,task}=ctx,{actor,parent:run}=from
    const queued=this.db.all("SELECT * FROM group_stage_notifications WHERE run=? AND status='queued'",run)
    if(!queued.length||veto(actor,'group_history',{}))return
    const w=this.flow.read(queued[0].workflow)
    const row=this.flow.runs(w.id).find(r=>r.current&&r.run===run&&r.status==='running')
    const node=row&&w.tasks.find(t=>t.id===row.node)
    if(!node||node.supersededBy||w.state!=='active'||w.draft.length||this.flow.hold(w)||
      this.flow.focus.get(w)?.following===0||this.flow.focus.requirements.pending(w,phase(node))||
      !this.db.get('SELECT 1 FROM group_deliveries WHERE run=? AND request=? AND branch=? AND accepted IS NOT NULL',
        run,request,branch))return
    try{this.flow.group.validateExecution(task,actor)}
    catch(e){if(e instanceof Notice)return;throw e}
    const changes=this.flow.focus.stage.current(w,phase(node)),received=this.received(w.id)
    const pending=queued.filter(r=>changes.some(c=>c.seq===r.seq)&&!received.has(key(r.seq,run)))
    if(!pending.length)return
    let bind
    const text=this.flow.focus.stage.prompt(w,phase(node),fn=>{bind=fn})
    if(!text||!bind||redact(text)!==text)return
    bind(run,request)
    for(const r of pending)this.db.sql("UPDATE group_stage_notifications SET status='delivered' WHERE workflow=? AND run=? AND seq=?",
      w.id,run,r.seq)
    return '用户在执行中更新了要求。仅核对本分工受影响的部分，勿重复已有操作或扩大授权。\n'+text
  }
  // A phase can contain siblings with different responsibilities. Evidence
  // from a later verifier must trace back to the actual attempt it verified.
  descendants(rows,run){
    const found=new Set([run])
    for(const id of found)for(const row of rows)
      if(this.flow.replay.inputs(row.run)?.parents.includes(id))found.add(row.run)
    found.delete(run)
    return found
  }
  inspect(w,rows,group){
    const result=noIssues()
    if(!w?.tasks?.length)return result
    const view=this.flow.projection
    if(!(view?.byId.has(w.id)?view.changes.has(w.id):
      this.db.get('SELECT 1 FROM group_stage_changes WHERE workflow=?',w.id)))return result
    const {flow}=this
    const changes=flow.focus.stage.current(w,null,group)
    if(!changes.length)return result
    result.seq=changes.at(-1).seq
    const current=(rows||flow.runs(w.id)).filter(r=>r.current&&r.status==='done')
    const received=this.received(w.id)
    const decisions=this.db.all("SELECT * FROM group_stage_actions WHERE workflow=? AND kind='kept'",w.id)
    const signed=new Map()
    for(const ref of this.db.all('SELECT * FROM group_change_signoffs WHERE workflow=?',w.id)){
      const row=current.find(r=>r.run===ref.run)
      if(!row)continue
      if(!signed.has(row.run)){
        let proof
        try{proof=flow.replay.evidence(row)}catch(e){if(!(e instanceof Notice))throw e}
        signed.set(row.run,{proof,seq:new Set()})
      }
      if(signed.get(row.run).proof===ref.proof)signed.get(row.run).seq.add(ref.seq)
    }
    const checks=this.review.checks(w)
    const byId=new Map(w.tasks.map(t=>[t.id,t]))
    const pending=[]
    for(const row of current){
      const node=byId.get(row.node)
      if(!node||node.supersededBy)continue
      const relevant=changes.filter(c=>c.impact.includes(phase(node)))
      if(!relevant.length)continue
      const reply=flow.group.plan.answer(row)
      const visible=reply?.text?.trim()&&!reply.deleted&&flow.replay.unchanged(w.session,'m:'+reply.seq)
      const reports=visible?clauseVerdicts(reply.text):new Map()
      const kept=decisions.find(a=>a.run===row.run&&a.seq===relevant.at(-1).seq)
      let proof
      if(kept||checks.has(row.run)){
        try{proof=flow.replay.evidence(row)}catch(e){if(!(e instanceof Notice))throw e}
      }
      for(const c of relevant){
        const acknowledged=received.has(key(c.seq,row.run))
        const items=c.items?.length?c.items:[{text:c.note,index:0}]
        for(const [i,item] of items.entries()){
          const index=item.index??i+1,id=c.seq+(index?'.'+index:'')
          const base={node:node.id,run:row.run,seq:c.seq,index,id,text:item.text,optional:optional(item.text)}
          const reported=visible&&acknowledged&&reports.get(id)
          const entry={...base,...visible&&{replySeq:reply.seq},...reported||
            {state:!visible?'需核对':!acknowledged?'未签收':index?'未逐项说明':'已签收',proof:''}}
          if(acknowledged&&visible&&index)result.reports.push(entry)
          if(entry.optional||entry.state==='已签收'||entry.state==='通过')continue
          if(!explicit(entry)&&signed.get(row.run)?.seq.has(c.seq)){
            result.resolved.push(keep(entry,'用户已核对当前版本的阶段交付','逐步验收'))
            continue
          }
          // A downstream member who received an already accepted item
          // need not repeat the same report. Explicit gaps still block.
          if(entry.state==='未逐项说明'&&flow.replay.inputs(row.run)?.parents.some(id=>signed.get(id)?.seq.has(c.seq)))continue
          if(!explicit(entry)&&proof){
            if(kept?.proof===proof){result.resolved.push(keep(entry,kept.evidence,'用户核对'));continue}
            const check=checks.get(row.run)?.find(a=>a.proof===proof&&a.id===id&&a.seq===c.seq&&a.digest===hash(item.text))
            if(check){
              result.resolved.push(keep(entry,reply.text.slice(check.start,check.end),'负责人复核'))
              continue
            }
          }
          // Consumers need the current input and may report a defect, but
          // do not owe a second verification of an upstream passing detail.
          if(entry.state==='未逐项说明'&&purpose(node)==='consume'&&node.after.length&&c.from!==phase(node))continue
          pending.push(entry)
        }
      }
    }
    const downstream=new Map()
    for(const entry of pending){
      if(!downstream.has(entry.run))downstream.set(entry.run,this.descendants(current,entry.run))
      const source=byId.get(entry.node)
      const evidence=result.reports.find(r=>r.state==='通过'&&r.id===entry.id&&downstream.get(entry.run).has(r.run)&&
        canResolve(byId.get(r.node),source)&&
        (entry.state!=='未通过'||purpose(byId.get(r.node))==='fix'||purpose(source)==='verify'&&!source.after.length)&&
        flow.group.quality.passed(r.run))
      if(evidence)result.resolved.push(keep(entry,evidence.proof,'分工 '+evidence.node+' 复核'))
      else result.issues.push(entry)
    }
    result.blocked=!!result.issues.length
    result.message=message(result.issues)
    result.owner='leader'
    return result
  }
  // Retired replies are available to the history viewer only. Add their
  // reports after all scheduling decisions, with their original reply IDs.
  history(w,requirements){
    const progress=w.progress
    if(!progress)return
    for(const item of requirements.changeImpact||[]){
      if(item.state!=='recheck'||progress.issues.some(i=>i.run===item.run))continue
      const resolved=progress.resolved.filter(r=>r.run===item.run)
      if(resolved.length){
        item.state='kept'
        item.evidence=resolved.map(r=>r.source+' · '+r.proof).join('；').slice(0,600)
      }
    }
    if(!w.tasks.some(t=>t.versions.length>1))return
    const received=this.received(w.id)
    for(const row of this.flow.runs(w.id)){
      if(row.current||row.status!=='done')continue
      const reply=this.flow.group.plan.answer(row)
      if(!reply?.text||reply.deleted||!this.flow.replay.unchanged(row.session,'m:'+reply.seq))continue
      const reports=clauseVerdicts(reply.text)
      for(const c of requirements.current||[]){
        if(!received.has(key(c.seq,row.run)))continue
        for(const {index,text} of c.items||[]){
          const id=c.seq+'.'+index
          progress.reports.push({id,node:row.node,run:row.run,replySeq:reply.seq,historical:true,
            seq:c.seq,index,text,optional:optional(text),...reports.get(id)||{state:'未逐项说明',proof:''}})
        }
      }
    }
  }
  assert(w,node,rows){
    if(!node.after.length&&!taskOperations(node).length)return
    const progress=this.inspect(w,rows)
    if(!progress.blocked)return
    const prior=ancestors(w,node)
    for(const issue of progress.issues){
      if(taskOperations(node).length||prior.has(issue.node)&&!canResolve(node,w.tasks.find(t=>t.id===issue.node)))
        need(false,'等待'+label(issue)+'的处理结果，暂不使用未核实的交付。')
    }
  }
  // A local revision reuses the existing replay validator. Never repeat a
  // publication, an explicitly held action or an independent branch. One
  // missed notification and one evidenced defect are bounded independently.
  repair(w,rows,progress,excluded,catalog){
    if(!progress.blocked||this.flow.focus.get(w)||w.draft.length||this.flow.hold(w)||
      this.flow.focus.requirements.pending(w))return false
    const {flow,db}=this
    const find=id=>w.tasks.find(n=>n.id===id)
    const current=id=>rows.find(r=>r.current&&r.node===id)
    const planned=node=>!excluded.has(node.id)&&!node.supersededBy
    const producers=node=>['develop','fix'].includes(purpose(node))
    for(const issue of progress.issues){
      const source=find(issue.node)
      if(!planned(source)||!issue.replySeq)continue
      const remedial=w.tasks.filter(t=>planned(t)&&ancestors(w,t).has(source.id)&&canResolve(t,source))
      if(remedial.some(t=>current(t.id)?.status!=='done'))continue
      const producer=producers(source)
      const failure=issue.state==='未通过'
      const outdated=issue.state==='未签收'
      const parent=w.tasks.filter(t=>ancestors(w,source).has(t.id)&&producers(t)&&planned(t))
      const target=!producer&&failure&&purpose(source)==='verify'&&parent.length===1?parent[0]:source
      if(!producers(target)&&purpose(target)!=='verify'||!outdated&&!failure||
        !producer&&target===source&&remedial.length||!target.automatic&&!w.autoRepair)continue
      const row=current(target.id)
      if(!row||row.status!=='done'||row.run!==issue.run&&!this.received(w.id).has(key(issue.seq,row.run)))continue
      const reason=outdated?'receipt':'defect'
      const args=[w.id,target.id,issue.seq,reason]
      if(db.get('SELECT 1 FROM group_change_replays WHERE workflow=? AND node=? AND seq=? AND reason=?',...args))continue
      try{
        const ok=db.tx(()=>{
          const live=flow.read(w.id),snap=flow.verify(live)
          if(live.version!==w.version||live.state!=='active'||flow.hold(live)||flow.policy(w.session,w.binding,snap).mode!=='direct'&&!w.autoRepair)return false
          const p={run:row.run,includeSource:true}
          const {result}=flow.replay.plan(live,p,snap)
          if(result.blocked||result.approval||!result.token||result.affected.some(r=>{
            const t=find(r.id)
            return r.status!=='done'||taskOperations(t).length||purpose(t)==='consume'||
              /删除|清空|重置|付款|转账|外发|通知客户|迁移|执行命令|写入数据库/u.test(t.task)||!flow.group.quality.passed(r.run)
          }))return false
          const rules=flow.group.instructions.list(w.session,w.anchor,w.binding)
          for(const r of result.affected){
            const t=find(r.id),actor=snap.agents.find(a=>a.id===current(r.id).member)
            flow.group.instructions.assert(rules,actor.id,t)
            if(veto(actor,'group_history',{})||gate(db,snap,actor))return false
          }
          const note='仅复核变更 #'+issue.id+' 的受影响部分，已满足时给出依据。若需调整，限原分工内补正并重新验证。不得扩大授权或重复已执行的操作。'
          flow.replay.act(live,{...p,op:'rerun',confirmed:true,token:result.token,note},snap,catalog,true)
          db.sql('INSERT INTO group_change_replays VALUES(?,?,?,?,?)',...args,issue.run)
          return true
        })
        if(ok)return true
      }catch(e){if(!(e instanceof Notice))throw e}
    }
    return false
  }
}
