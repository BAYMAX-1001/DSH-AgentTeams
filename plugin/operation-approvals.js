import {createHash,randomUUID} from 'node:crypto'
import {need,Notice} from './notice.js'
import {taskOperations,publicationTargets,operationOrder} from './operation-scope.js'
import {environmentName,publicationRule} from './publication.js'
import {audit} from './policy.js'

const names={commit:'提交',push:'推送',publish:'发布',share:'外发'}
const targets=['test','development','staging','production']
const labels=['本次允许','本会话默认允许，之后不再提醒','本团队默认允许，之后不再提醒','拒绝']
const stale='操作、原请求或授权范围已变化，请核对后重新申请。'
const refused='已拒绝本次操作。'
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
    this.offered=new Map()
    this.db.db.exec(
      'CREATE TABLE IF NOT EXISTS group_operation_defaults('+
      'id TEXT PRIMARY KEY,owner TEXT,scope TEXT,identity TEXT,action TEXT,target TEXT,UNIQUE(owner,scope,identity,action,target));'+
      'CREATE TABLE IF NOT EXISTS group_operation_answers('+
      'id TEXT PRIMARY KEY,session TEXT,binding TEXT,team TEXT,anchor TEXT,subject TEXT,identity TEXT,limits TEXT,decision TEXT);'+
      'CREATE INDEX IF NOT EXISTS operation_answers_by_task ON group_operation_answers(session,binding,team,anchor,subject);'+
      'CREATE TABLE IF NOT EXISTS group_operation_uses(answer TEXT,action TEXT,PRIMARY KEY(answer,action))')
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
  subject(node){
    if(node.operationCall)return digest(['tool',node.operationCall])
    if(node.id)return digest(['plan',node.id,node.task,node.duty,node.acceptance,node.member,node.replay?.revision,node.after,
      node.phase,node.stageId,node.writeScopes,node.tools])
    return digest(['assignment',node.member?.id||node.member,node.task||node.text,node.hash])
  }
  lookup(context,node){
    const {sid,binding,team,anchor,limits}=context
    const row=this.db.get('SELECT * FROM group_operation_answers WHERE session=? AND binding=? AND team=? AND anchor=? AND subject=? AND limits=? ORDER BY rowid DESC LIMIT 1',
      sid,binding,team,anchor,this.subject(node),limits)
    if(!row||!this.group.workflow.replay.unchanged(sid,anchor))return
    if(this.identity(this.db.snapshot(team))!==row.identity)return
    const decision=JSON.parse(row.decision)
    if(decision.defaults?.some(id=>!this.db.get('SELECT 1 FROM group_operation_defaults WHERE id=?',id)))return
    return {...decision,id:row.id}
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
    return {actions,publication,chosenTarget,native:permit,message:permit.reject?refused:'本次已获准'+permit.items.map(title).join('、')}
  }
  issue(scope,action){
    const permit=scope?.native
    if(!permit?.items.some(item=>item.action===action))return
    if(!this.db.sql('INSERT OR IGNORE INTO group_operation_uses VALUES(?,?)',permit.id,action).changes)
      return '本次操作已发出，请先核对执行结果，不要重复执行。'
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
        const validate=()=>parts.map(p=>p.validate())
        return this.request({sid,binding,anchor,signal,validate,nodes:parts.flatMap(p=>p.nodes)})
      })
      this.tools.set(key,batch={parts,job})
    }
    batch.parts.push(part)
    return batch.job
  }
  async request({sid,binding,anchor,nodes,signal,validate,manual=false,plan=false}){
    const {group,db}=this
    if(!nodes.length||group.room.closing)return false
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
      const state=validate?.()
      const stamp=digest([sid,binding,anchor,identity,ctx.limits,defaults.version,state,batch.map(x=>[this.subject(x.node),x.items])])
      return {stamp,batch,defaults,identity,ctx,r,snap}
    }
    const first=read()
    if(!first)return false
    const {stamp,batch,defaults,identity,ctx,r,snap}=first
    if(this.active.has(stamp))return this.active.get(stamp)
    if(!manual&&this.offered.get(sid)===stamp){
      if(!plan)throw new Notice('本次操作尚未获准。')
      return false
    }
    const present=async()=>{
      const ask=new Map(),used=new Map()
      for(const {items} of batch)for(const item of items){
        const key=keyOf(item)
        const prior=!item.confirm&&defaults.entries.find(e=>keyOf(e)===key)
        if(prior)used.set(key,prior.id)
        else ask.set(key,item)
      }
      let mode=0,target
      if(ask.size){
        const host=getHost(group.ctx)
        if(!host?.ask)return false
        const list=[...ask.values()],missing=list.some(a=>a.action==='publish'&&!a.target)
        const id=randomUUID(),envId=randomUUID()
        const detail=['团队 · '+plain(snap.name),...batch.map(({node,items})=>{
          const member=snap.agents.find(a=>a.id===(node.member?.id||node.member))?.name
          const pub=items.find(a=>a.action==='publish')
          const destination=pub?.target?' · '+environmentName(pub.target):''
          return plain(member||node.operationCall&&'当前工具'||'计划分工')+' · '+plain(node.task||node.text)+
            (destination&&!(node.task||node.text).includes(environmentName(pub.target))?destination:'')
        })].join('  \n')
        need(detail.length<=30000,'涉及操作的分工内容过长，请拆成较小的批次。')
        const question='该操作涉及“'+[...new Set(list.map(a=>names[a.action]))].join('、')+'”，是否允许？'
        const questions=[{id,header:'操作授权',question,detail,options:labels.map(label=>({label}))}]
        const environments=[...targets.map(environmentName),'不发布，拒绝本批操作']
        if(missing)questions.push({id:envId,header:'发布目标',question:'本批未注明环境的发布发往哪里？',options:environments.map(label=>({label}))})
        const stop=AbortSignal.any([signal,group.monitor?.stop?.signal,group.room.flow?.health?.shutdown?.signal].filter(Boolean))
        let reply
        this.offered.set(sid,stamp)
        let abort
        try{
          stop.throwIfAborted()
          const cancelled=new Promise((_,reject)=>{
            abort=()=>reject(new Notice(stale))
            stop.addEventListener('abort',abort,{once:true})
          })
          reply=await Promise.race([host.ask({agent,questions,signal:stop}),cancelled])
        }
        catch{if(!plan)throw new Notice('操作未获授权，已取消或原生问答不可用。');return false}
        finally{if(abort)stop.removeEventListener('abort',abort)}
        need(!stop.aborted&&Array.isArray(reply?.answers)&&reply.answers.length===questions.length,stale)
        mode=answer(reply,id,labels)
        if(missing){
          const selected=answer(reply,envId,environments)
          if(selected===targets.length)mode=3
          else target=targets[selected]
        }
        need(mode>=0&&(!missing||mode===3||target),'请通过原生选项确认操作与目标，自由输入不会授予权限。')
      }
      const reject=mode===3
      db.tx(()=>{
        need(read()?.stamp===stamp,stale)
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
          const decision={reject,defaults:reject?[]:items.map(item=>ids.get(keyOf(item))).filter(Boolean),
            items:items.map(a=>({action:a.action,target:a.action==='publish'?a.target||target||'':''})),stamp:approval?.stamp}
          db.sql('INSERT INTO group_operation_answers VALUES(?,?,?,?,?,?,?,?,?)',randomUUID(),sid,binding,r.team,anchor,this.subject(node),identity,ctx.limits,JSON.stringify(decision))
        }
        audit(db,'','用户',reject?'拒绝操作':'批准操作',r.team+' · '+(ask.size?labels[mode]:'沿用默认')+' · '+batch.flatMap(x=>x.items.map(title)).join('、'))
      })
      if(reject&&!plan)throw new Notice(refused)
      return true
    }
    const job=Promise.resolve().then(present)
    this.active.set(stamp,job)
    try{return await job}finally{this.active.delete(stamp)}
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
    need(this.db.all('SELECT reason FROM group_workflow_wait WHERE workflow=?',w.id).some(row=>this.waiting(row.reason)),stale)
    return {answered:await this.plan(w,true,signal)}
  }
  async plan(w,manual=false,signal){
    const flow=this.group.workflow
    const current=flow.runs(w.id).filter(r=>r.current),excluded=flow.excluded(w,current)
    // Include later steps of this confirmed plan in the same question.
    // Evidence-dependent releases still wait for their real test results.
    const nodes=w.tasks.filter(n=>!n.supersededBy&&!current.some(r=>r.node===n.id)&&!excluded.has(n.id)&&taskOperations(n).length)
    const validate=()=>{
      const live=flow.read(w.id)
      need(live&&live.version===w.version&&live.session===w.session&&live.binding===w.binding&&live.state==='active'&&
        !live.draft.length&&!flow.hold(live)&&!flow.focus.requirements.pending(live)&&!flow.progress.inspect(live).blocked,stale)
      flow.verify(live)
      const rows=flow.runs(w.id).filter(r=>r.current)
      need(!nodes.some(n=>rows.some(r=>r.node===n.id)),stale)
      return [live.version,flow.focus.get(live)?.revision,nodes.map(n=>this.delivery(live,n)?.stamp)]
    }
    if(await this.request({sid:w.session,binding:w.binding,anchor:w.anchor,nodes,signal,validate,manual,plan:w.id})){
      await flow.wake(w.session)
      return true
    }
    return false
  }
}
