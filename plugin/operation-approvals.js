import {createHash,randomUUID} from 'node:crypto'
import {need,Notice} from './notice.js'
import {taskOperations,publicationTargets,operationOrder} from './operation-scope.js'
import {environmentName,publicationRule} from './publication.js'
import {audit} from './policy.js'
import {stable,normalizeTask} from './compaction-actions.js'

const names={commit:'提交',push:'推送',publish:'发布',share:'外发'}
const targets=['test','development','staging','production']
const labels=['本次允许','本会话默认允许，之后不再提醒','本团队默认允许，之后不再提醒','拒绝']
const stale='操作、原请求或授权范围已变化，请核对后重新申请。'
const refused='已拒绝本次操作。'
const repeated='本次操作已发出，请先核对执行结果，不要重复执行。'
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const plain=v=>String(v??'').replace(/[\r\n\t\u202a-\u202e\u2066-\u2069]/g,' ').replace(/[\\\x60*_[\]{}<>#!|~]/g,'\\$&')
const title=({action,target})=>names[action]+(action==='publish'?'（'+environmentName(target)+'）':'')
const keyOf=({action,target})=>action+'/'+(target||'')
const getHost=ctx=>{try{return ctx.get?.('userQuestions')}catch{}}
const scopeOf=rules=>rules.find(r=>r.operations)?.operations
function answer(result,id,options){
  const entry=result?.answers?.find(a=>a?.id===id)
  if(entry&&!entry.custom&&Array.isArray(entry.selected)&&entry.selected.length===1)
    return options.indexOf(entry.selected[0])
  return -1
}

// The model never supplies an approval. Keep native decisions separate from
// the human instruction log and re-check both at the point of use.
export class OperationApprovals{
  constructor(instructions){
    this.i=instructions
    this.group=instructions.group
    this.db=instructions.db
    this.active=new Map()
    this.tools=new Map()
    this.db.db.exec(
      'CREATE TABLE IF NOT EXISTS group_operation_defaults('+
      'id TEXT PRIMARY KEY,owner TEXT,scope TEXT,identity TEXT,action TEXT,target TEXT,UNIQUE(owner,scope,identity,action,target));'+
      'CREATE TABLE IF NOT EXISTS group_operation_answers('+
      'id TEXT PRIMARY KEY,session TEXT,binding TEXT,team TEXT,anchor TEXT,subject TEXT,identity TEXT,limits TEXT,decision TEXT);'+
      'CREATE INDEX IF NOT EXISTS operation_answers_by_task ON group_operation_answers(session,binding,team,anchor,subject);'+
      'CREATE TABLE IF NOT EXISTS group_operation_uses(answer TEXT,action TEXT,PRIMARY KEY(answer,action));'+
      'CREATE TABLE IF NOT EXISTS group_operation_receipts(id TEXT PRIMARY KEY);'+
      'CREATE TABLE IF NOT EXISTS group_operation_pending(id TEXT PRIMARY KEY,ticket TEXT,requested TEXT,status TEXT)')
  }
  identity(snap){
    return digest([snap.id,snap.revision,snap.leader,snap.agents.map(a=>[a.id,a.revision,a.enabled])])
  }
  defaults(r,snap){
    const identity=this.identity(snap)
    const rows=this.db.all("SELECT * FROM group_operation_defaults WHERE identity=? AND ((scope='team' AND owner=?) OR (scope='session' AND owner=?)) ORDER BY id",
      identity,snap.id,digest([r.session,r.bindingId]))
    return {version:digest([r.session,r.bindingId,identity,rows]),entries:rows.map(row=>({
      id:row.id,scope:row.scope,action:row.action,target:row.target,label:title(row)}))}
  }
  revoke(p){
    const {group,db}=this
    return db.tx(()=>{
      const r=group.current(p.session,p.bindingId)
      need(r.team===p.team&&r.bindingId===p.bindingId&&p.confirmed===true,stale)
      const snap=db.snapshot(r.team,r.session,r.bindingId),list=this.defaults(r,snap)
      const item=list.entries.find(e=>e.id===p.id)
      need(item&&list.version===p.version,stale)
      db.sql('DELETE FROM group_operation_defaults WHERE id=?',item.id)
      audit(db,'','用户','撤销操作默认授权',item.scope+' · '+item.label+' · '+r.team)
      return this.defaults(r,snap)
    })
  }
  subject(node,legacy=false){
    if(node.operationCall)return digest(['tool',legacy?node.operationCall:stable(node.operationCall)])
    if(node.id)return digest(['plan',node.id,node.task,node.duty,node.acceptance,node.member,node.replay?.revision,node.after,
      node.phase,node.stageId,node.writeScopes,node.tools])
    const text=node.task||node.text
    return digest(['assignment',node.member?.id||node.member,legacy?text:normalizeTask(text),node.hash])
  }
  // Only a real, interactive response for this batch can resolve a
  // matching implicit intent check. Defaults alone are not such a response.
  confirmedDispatch(rules,tasks){
    const ctx=this.i.context.get(rules)
    if(!ctx?.answers||!tasks.length)return false
    const subjects=tasks.map(t=>this.subject(t))
    return tasks.some(t=>{
      const permit=this.lookup(ctx,t)
      return permit&&!permit.reject&&subjects.every(key=>permit.dispatch?.includes(key))
    })
  }
  lookup(context,node){
    const {sid,binding,team,anchor,limits}=context
    const subject=this.subject(node)
    const find=key=>this.db.get('SELECT * FROM group_operation_answers WHERE session=? AND binding=? AND team=? AND anchor=? AND subject=? AND limits=? ORDER BY rowid DESC LIMIT 1',
      sid,binding,team,anchor,key,limits)
    let row=find(subject)
    if(!row){
      const old=this.subject(node,true)
      if(old!==subject)row=find(old)
    }
    if(!row||!this.group.workflow.replay.unchanged(sid,anchor))return
    if(this.identity(this.db.snapshot(team))!==row.identity)return
    const decision=JSON.parse(row.decision)
    if(decision.defaults?.some(id=>!this.db.get('SELECT 1 FROM group_operation_defaults WHERE id=?',id))){
      // Revocation removes authority, never an already spent operation.
      if(!node.operationCall||!this.db.get('SELECT 1 FROM group_operation_uses WHERE answer=?',row.id)&&
        !this.db.get('SELECT 1 FROM group_publication_calls WHERE session=? AND binding=? AND team=? AND anchor=? AND source=?',
          sid,binding,team,anchor,'native:'+row.id))return
      return {...decision,id:row.id,reject:true,spent:true}
    }
    // Two independent members can receive the same direct task. Keep their
    // permissions separate, but suppress identical effects for this request.
    const work=node.operationCall||node.id?subject:['direct',normalizeTask(node.task||node.text),node.hash]
    return {...decision,id:row.id,work:digest([sid,binding,team,anchor,work])}
  }
  // Apply a ticket only to this specific proposed assignment or tool. A
  // different user message, edited scope, team change or new task cannot use it.
  effective(rules,node){
    const base=scopeOf(rules),context=this.i.context.get(rules)
    if(!context||!node||base?.native||!context.answers)return base
    const permit=this.lookup(context,node)
    if(!permit)return base
    const actions={...base?.actions}
    let publication=base?.publication,chosenTarget
    for(const item of permit.items){
      const {action,target}=item
      if(actions[action]==='deny')continue
      actions[action]=permit.reject?'deny':'allow'
      if(action==='publish'&&!permit.reject){
        const prev=publicationRule(publication,target)||publication?.find(r=>!r.target)
        if(prev?.state==='deny')return base
        const rule={...prev,target,source:'native:'+permit.id,state:'allow',approved:true,
          ...permit.stamp&&{approval:permit.stamp}}
        publication=[rule]
        chosenTarget=target
      }
    }
    return {actions,publication,chosenTarget,native:permit,message:permit.spent?repeated:permit.reject?refused:'本次已获准'+permit.items.map(title).join('、')}
  }
  issue(scope,action,exec,publish){
    const permit=scope?.native
    if(!permit?.items.some(item=>item.action===action))return publish?.()
    const receipt=digest([permit.work,action,exec.name,stable(exec.arguments)])
    const record=()=>{
      if(this.db.get('SELECT 1 FROM group_operation_receipts WHERE id=?',receipt))return repeated
      if(publish){
        const reason=publish()
        if(reason)return reason
      }else if(!this.db.sql('INSERT OR IGNORE INTO group_operation_uses VALUES(?,?)',permit.id,action).changes)return repeated
      this.db.sql('INSERT INTO group_operation_receipts VALUES(?)',receipt)
    }
    return this.db.db.isTransaction?record():this.db.tx(record)
  }
  // Only collect missing approvals. Explicit vetoes, narrowed targets,
  // unresolved changes and evidence requirements never become defaults.
  collect(rules,nodes){
    const base=scopeOf(rules),context=this.i.context.get(rules)
    if(!context||context.pending||rules.some(r=>r.noPublish||r.readOnly||r.scope==='read'||r.scope==='choose'))return []
    const unique=new Map()
    for(const node of nodes){
      const ops=node.operations||taskOperations(node)
      if(!ops.length||context.answers&&this.lookup(context,node)||ops.some(k=>base?.actions[k]==='deny'))continue
      if(!base&&!ops.includes('publish')&&!node.operationCall)continue
      if(!node.operationCall&&(rules.some(r=>r.scope==='solo')||node.member&&!this.i.allowed(rules,node.member.id||node.member)))continue
      const items=[]
      for(const action of ops){
        if(!Object.hasOwn(names,action)||base?.actions[action]==='deny')continue
        if(action!=='publish'){
          if(base?.actions[action]!=='allow')items.push({action,target:'',confirm:context.explicit.includes(action)})
          continue
        }
        const declared=node.targets||publicationTargets(node)
        if(declared.length>1)continue
        const choices=base?.publication||[]
        const known=[...new Set(choices.map(r=>r.target).filter(Boolean))]
        const target=declared[0]||(!declared.length&&known.length===1?known[0]:'')
        const rule=publicationRule(choices,target)||choices.find(r=>!r.target)
        if(rule?.state==='deny'||rule?.ambiguous||rule?.deferred||choices.length&&!rule||known.length&&!known.includes(target))continue
        if(rule?.state==='allow'&&rule.target&&declared.length===1)continue
        if(rule?.tests&&this.i.publications.check(context,rule,node.operationCall?undefined:node).reason)continue
        items.push({action,target,confirm:!!rule?.confirmation||!!rule?.ceiling||!target})
      }
      if(items.length)unique.set(this.subject(node),{node,items})
    }
    return [...unique.values()]
  }
  // DSH can enter the pre-execution hook concurrently for several tool
  // calls. Collect only siblings already issued in this same human turn.
  enqueueTool(part){
    const {sid,binding,anchor}=part,key=JSON.stringify([sid,binding,anchor])
    let batch=this.tools.get(key)
    if(!batch){
      const parts=[]
      const job=new Promise(resolve=>setImmediate(resolve)).then(()=>{
        this.tools.delete(key)
        const signal=AbortSignal.any(parts.map(p=>p.signal))
        // Every call must still match its live tool. Multiplicity and arrival
        // order are not part of the user's decision.
        const validate=batch=>{
          const remaining=new Set(batch.map(x=>this.subject(x.node)))
          for(const p of parts)if(p.nodes.some(n=>remaining.has(this.subject(n))))p.validate()
          return anchor
        }
        return this.request({sid,binding,anchor,signal,validate,nodes:parts.flatMap(p=>p.nodes)})
      })
      this.tools.set(key,batch={parts,job})
    }
    batch.parts.push(part)
    return batch.job
  }
  pendingId(ctx,node){
    return digest([ctx.sid,ctx.binding,ctx.team,ctx.anchor,this.subject(node)])
  }
  pending(id){
    return this.db.get('SELECT * FROM group_operation_pending WHERE id=?',id)
  }
  async request({sid,binding,anchor,nodes,signal,validate,manual=false,plan=false,previous,dispatch}){
    const {group,db}=this
    if(!nodes.length||group.room.closing)return false
    const subjects=dispatch?.tasks.map(t=>this.subject(t)).sort()
    const agent=group.ctx.agents?.get(sid)
    if(!agent||agent.session.header?.origin)return false
    const read=()=>{
      need(!group.room.closing&&!signal?.aborted&&agent===group.ctx.agents.get(sid)&&
        group.workflow.replay.unchanged(sid,anchor)&&!group.control.work.reserved(sid,anchor),stale)
      const r=group.current(sid,binding)
      need(r.bindingId===binding&&group.room.sessions.current(group.room.sessions.binding(sid),agent.session),stale)
      const rules=this.i.list(sid,anchor,binding),ctx=this.i.context.get(rules)
      const batch=this.collect(rules,nodes)
      if(!batch.length)return
      const snap=db.snapshot(r.team,sid,binding),identity=this.identity(snap)
      const defaults=this.defaults(r,snap)
      const state=validate?.(batch)
      const parts=batch.map(x=>[this.pendingId(ctx,x.node),x.items]).sort(([a],[b])=>a.localeCompare(b))
      const stamp=digest([sid,binding,anchor,identity,ctx.limits,state,parts,
        dispatch?.tasks.map(t=>this.subject(t)).sort()])
      return {stamp,batch,defaults,identity,ctx,r,snap}
    }
    const first=read()
    if(!first)return false
    const {stamp,batch,defaults,identity,ctx,r,snap}=first
    const keys=batch.map(x=>this.pendingId(ctx,x.node))
    const running=keys.map(k=>this.active.get(k)).find(Boolean)
    if(running){
      if(running.stamp===stamp)return running.job
      // An overlapping batch must never spend another card's defaults.
      // Re-evaluate remaining work after the first decision.
      await running.job
      return this.request({sid,binding,anchor,nodes,signal,validate,manual,plan,previous,dispatch})
    }
    const pending=keys.map(k=>this.pending(k))
    if(plan&&!manual&&pending.some(p=>p?.status==='skipped'))return false
    const present=async()=>{
      const ask=new Map(),used=new Map()
      const required=new Set(pending.flatMap(p=>p?JSON.parse(p.requested):[]))
      // A v0.144.30 queue can have a waiting reason but no stored card.
      // Never infer consent to this old task from a later grant.
      for(const [i,{node,items}] of batch.entries())
        if(!pending[i]&&previous?.has(node.id))for(const item of items)required.add(keyOf(item))
      for(const {items} of batch)for(const item of items){
        const key=keyOf(item)
        const prior=!dispatch?.required&&!item.confirm&&!required.has(key)&&defaults.entries.find(e=>keyOf(e)===key)
        if(prior)used.set(key,prior.id)
        else ask.set(key,item)
      }
      let mode=0,target,ticket
      if(ask.size){
        const host=getHost(group.ctx)
        // Pin the exact unanswered operations before handing the card to DSH.
        // A restart, another plan, or a new team default cannot answer it.
        ticket=randomUUID()
        db.tx(()=>{
          const requested=JSON.stringify([...ask.keys()])
          for(const key of keys)db.sql('INSERT OR REPLACE INTO group_operation_pending VALUES(?,?,?,?)',key,ticket,requested,'open')
        })
        if(!host?.ask){
          if(dispatch)throw new Notice('操作未获授权，原生问答不可用。')
          return false
        }
        const list=[...ask.values()],missing=list.some(a=>a.action==='publish'&&!a.target)
        const id=randomUUID(),envId=randomUUID()
        const shown=dispatch?dispatch.tasks.map(node=>({node,items:batch.find(x=>x.node===node)?.items||[]})):batch
        const detail=['团队 · '+plain(snap.name),...shown.map(({node,items})=>{
          const member=snap.agents.find(a=>a.id===(node.member?.id||node.member))?.name
          const pub=items.find(a=>a.action==='publish')
          const destination=pub?.target?' · '+environmentName(pub.target):''
          return plain(member||node.operationCall&&'当前工具'||'计划分工')+' · '+plain(node.task||node.text)+
            (destination&&!(node.task||node.text).includes(environmentName(pub.target))?destination:'')+
            (dispatch&&node.writeScopes?.length?' · 写入范围 '+plain(node.writeScopes):'')+
            (dispatch&&node.spec?.acceptance?.length?' · 验收 '+plain(node.spec.acceptance):'')+
            (dispatch&&(node.source||node.image)?' · 含附件或图片':'')
        })].join('  \n')
        // The native question supports a scrollable detail. Keep every task
        // visible and one batch choice even when the plan exceeds 30k.
        const question='该操作涉及“'+[...new Set(list.map(a=>names[a.action]))].join('、')+'”，是否允许？'
        const questions=[{id,header:'操作授权',question,detail:dispatch?'允许后将按以下分工派单。默认授权仅适用于所选操作和环境。  \n'+detail:detail,options:labels.map(label=>({label}))}]
        const environments=[...targets.map(environmentName),'不发布，拒绝本批操作']
        if(missing)questions.push({id:envId,header:'发布目标',question:'本批未注明环境的发布发往哪里？',options:environments.map(label=>({label}))})
        const stop=AbortSignal.any([signal,group.monitor?.stop?.signal,group.room.flow?.health?.shutdown?.signal].filter(Boolean))
        const mark=status=>{
          if(plan&&!stop.aborted&&!group.room.closing)
            for(const key of keys)db.sql('UPDATE group_operation_pending SET status=? WHERE id=? AND ticket=?',status,key,ticket)
        }
        let reply
        let abort
        try{
          stop.throwIfAborted()
          const cancelled=new Promise((_,reject)=>{
            abort=()=>reject(new Notice(stale))
            stop.addEventListener('abort',abort,{once:true})
          })
          reply=await Promise.race([host.ask({agent,questions,signal:stop}),cancelled])
        }
        catch(e){
          mark(e?.code==='ASK_CANCELLED'||/^(?:skip|ask skipped)$/i.test(e?.message)?'skipped':'failed')
          if(dispatch&&!stop.aborted&&['ASK_CANCELLED','ASK_SKIPPED'].includes(e?.code))
            throw new Notice('已跳过操作授权。')
          if(!plan)throw new Notice('操作未获授权，已取消或原生问答不可用。')
          return false
        }
        finally{if(abort)stop.removeEventListener('abort',abort)}
        need(!stop.aborted&&Array.isArray(reply?.answers)&&reply.answers.length===questions.length,stale)
        mode=answer(reply,id,labels)
        if(missing){
          const selected=answer(reply,envId,environments)
          if(selected===targets.length)mode=3
          else target=targets[selected]
        }
        // Web sends a successful answer with an empty selection for Skip.
        // A rejection is final even if the environment page was skipped.
        if(mode!==3&&reply.answers.some(a=>questions.some(q=>q.id===a?.id)&&!a.custom&&Array.isArray(a.selected)&&!a.selected.length)){
          mark('skipped')
          if(!plan)throw new Notice('已跳过操作授权。')
          return false
        }
        need(mode>=0&&(!missing||mode===3||target),'请通过原生选项确认操作与目标，自由输入不会授予权限。')
      }
      const reject=mode===3
      db.tx(()=>{
        const live=read()
        need(live?.stamp===stamp,stale)
        for(const key of keys)need(this.pending(key)?.ticket===ticket,stale)
        // Unrelated additions do not invalidate a refusal or an explicit
        // grant. A revoked prerequisite can never be silently reinstated.
        if(!reject)for(const id of used.values())need(live.defaults.entries.some(e=>e.id===id),stale)
        const ids=new Map(used)
        if(mode===1||mode===2)for(const item of ask.values()){
          const id=randomUUID(),scope=mode===1?'session':'team'
          const owner=mode===1?digest([sid,binding]):r.team
          const env=item.action==='publish'?item.target||target:''
          db.sql('INSERT OR IGNORE INTO group_operation_defaults VALUES(?,?,?,?,?,?)',id,owner,scope,identity,item.action,env)
          ids.set(keyOf(item),db.get('SELECT id FROM group_operation_defaults WHERE owner=? AND scope=? AND identity=? AND action=? AND target=?',
            owner,scope,identity,item.action,env).id)
        }
        for(const {node,items} of batch){
          const pub=items.find(a=>a.action==='publish')
          const approval=pub&&plan&&!reject&&this.delivery(group.workflow.read(plan),node)
          if(approval)need(approval.stamp,approval.reason||stale)
          const decision={reject,...!reject&&ticket&&subjects&&{dispatch:subjects},defaults:reject?[]:items.map(item=>ids.get(keyOf(item))).filter(Boolean),
            items:items.map(a=>({action:a.action,target:a.action==='publish'?a.target||target||'':''})),stamp:approval?.stamp}
          db.sql('INSERT INTO group_operation_answers VALUES(?,?,?,?,?,?,?,?,?)',randomUUID(),sid,binding,r.team,anchor,this.subject(node),identity,ctx.limits,JSON.stringify(decision))
        }
        if(ticket)for(const key of keys)db.sql('DELETE FROM group_operation_pending WHERE id=? AND ticket=?',key,ticket)
        audit(db,'','用户',reject?'拒绝操作':'批准操作',r.team+' · '+(ask.size?labels[mode]:'沿用默认')+' · '+batch.flatMap(x=>x.items.map(title)).join('、'))
      })
      if(reject&&!plan)throw new Notice(refused)
      return true
    }
    const job=Promise.resolve().then(present)
    for(const key of keys)this.active.set(key,{stamp,job})
    try{return await job}finally{for(const key of keys)this.active.delete(key)}
  }
  delivery(w,node){
    const rows=this.group.workflow.runs(w.id).filter(r=>r.current)
    if(node.after.some(id=>!rows.some(r=>r.node===id&&r.status==='done')))return
    return this.i.publications.delivery(w,node)
  }
  async mentioned(task,member,signal){
    const {group,db}=this,sid=task.parentSession
    const anchor=group.control.work.key(sid,task.run)
    if(!anchor?.startsWith('r:'))return
    const binding=group.current(sid).bindingId
    const collect=()=>{
      const rows=group.plan.rows(anchor.slice(2))
      const steps=rows.length?rows.filter(r=>!r.skipped):[{session:sid,thread:task.id,run:task.run,member:member.id}]
      need(steps.some(s=>s.run===task.run&&s.member===member.id),stale)
      return steps.map(row=>({member:row.member,task:group.workflow.replay.original(row),
        hash:db.get('SELECT fingerprint FROM team_session_runs WHERE run=?',row.run)?.fingerprint}))
    }
    const nodes=collect()
    if(!nodes.some(n=>taskOperations(n).includes('publish')))return
    // Named work has no leader input event. Import only constraints from
    // its text. A forwarded or quoted instruction is never a positive grant.
    for(const [slot,node] of nodes.entries()){
      const order=operationOrder(node.task)
      if(!order)continue
      const limits=Object.fromEntries(Object.entries(order).filter(([,state])=>state==='deny'||state==='pending'))
      if(order.publication?.some(rule=>rule.tests||rule.state!=='allow')){
        limits.publish='pending'
        limits.publication=order.publication.map(rule=>({...rule,state:rule.state==='deny'?'deny':'pending'}))
      }
      this.i.record(sid,binding,task.snap.id,anchor+':'+slot,anchor,limits)
    }
    const validate=()=>{
      need(!group.control.isStopped(sid,task.run)&&!group.control.isPaused(sid,task.run),stale)
      return collect()
    }
    await this.request({sid,binding,anchor,nodes,signal,validate})
    const live=group.current(sid,binding)
    const rules=this.i.list(sid,anchor,live.bindingId)
    for(const node of nodes)if(node.member===member.id&&node.task===group.control.work.task(task.run).task)
      this.i.assert(rules,member.id,node)
  }
  waiting(reason){
    return /尚未获准|发布前等待你确认|发布目标不明确/u.test(reason)
  }
  async retry(p,signal){
    const r=this.group.current(p.session,p.bindingId),w=this.group.workflow.read(p.id)
    need(r.team===p.team&&r.bindingId===p.bindingId&&w?.session===p.session&&w.binding===r.bindingId&&w.version===p.version,stale)
    const previous=new Set(this.db.all('SELECT node,reason FROM group_workflow_wait WHERE workflow=?',w.id).filter(row=>this.waiting(row.reason)).map(row=>row.node))
    need(previous.size,stale)
    return {answered:await this.plan(w,p.resume!==true,signal,previous)}
  }
  view(w,node){
    const id=this.pendingId({sid:w.session,binding:w.binding,team:w.team,anchor:w.anchor},node)
    const status=this.pending(id)?.status
    return {operationApproval:true,...!this.active.has(id)&&status!=='skipped'&&{restoreApproval:true},
      ...status==='failed'&&{approvalError:'原生问答暂不可用，请点击“确认操作授权”重试。'}}
  }
  async plan(w,manual=false,signal,previous){
    const flow=this.group.workflow
    const current=flow.runs(w.id).filter(r=>r.current),excluded=flow.excluded(w,current)
    // Include later steps of this confirmed plan in the same question.
    // Evidence-dependent releases still wait for their real test results.
    const nodes=w.tasks.filter(n=>!n.supersededBy&&!current.some(r=>r.node===n.id)&&!excluded.has(n.id)&&taskOperations(n).length)
    const proof=nodes.map(n=>this.delivery(w,n)?.stamp)
    const validate=()=>{
      const live=flow.read(w.id)
      need(live&&live.version===w.version&&live.session===w.session&&live.binding===w.binding&&live.state==='active'&&
        !live.draft.length&&!flow.hold(live)&&!flow.focus.requirements.pending(live)&&!flow.progress.inspect(live).blocked,stale)
      flow.verify(live)
      const rows=flow.runs(w.id).filter(r=>r.current)
      need(!nodes.some(n=>rows.some(r=>r.node===n.id)),stale)
      // A prerequisite becoming ready adds evidence. Evidence already shown
      // at the time of the request must still match at commit.
      need(proof.every((stamp,i)=>!stamp||this.delivery(live,nodes[i])?.stamp===stamp),stale)
      return [live.version,flow.focus.get(live)?.revision]
    }
    if(await this.request({sid:w.session,binding:w.binding,anchor:w.anchor,nodes,signal,validate,manual,plan:w.id,previous})){
      await flow.wake(w.session)
      return true
    }
    return false
  }
}
