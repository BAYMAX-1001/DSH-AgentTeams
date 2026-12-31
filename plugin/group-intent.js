import {initReplies,intentRevision,promptKey,replyTag,answeredSQL} from './prompt-replies.js'
import {createHash} from 'node:crypto'
import {field,need} from './store.js'
import {soloRequest,veto} from './policy.js'
import {sensitive} from './group-review.js'
import {followIntent} from './group-followups.js'
import {cycleIntent,impactTitle,impactReason} from './leader-cycle.js'

export const intentGuide='收到多步骤任务或追加要求时，用 group_intent 登记本轮用户的目标、范围、完成条件、禁止事项和后续动作。简单问答无需登记。登记不派发任务、不授予权限。核对现有分工后，本轮立即执行可做的部分或提交实际分工，不能只记下或承诺。回执到达时核对交付、追加要求和剩余步骤，按权限继续，不重复已完成工作。引述、假设、历史或成员建议不构成授权。原意不明填 unclear 和 question，只就缺少的决定询问用户。'
const kinds=['task','investigate','repair','question','note','hold','cancel','unclear']
const list=description=>({type:'array',maxItems:8,items:{type:'string',maxLength:300},description})
const schema={
  op:{type:'string',enum:['record','get'],description:'默认 record 登记，仅查本轮记录用 get'},
  kind:{type:'string',enum:kinds},goal:{type:'string',maxLength:500},
  scope:list('限定范围'),acceptance:list('可核对的完成条件'),prohibitions:list('明确禁止或要求暂停的事项'),
  next:list('用户明确要求的后续动作，按先后顺序'),question:{type:'string',maxLength:300,description:'意图不确定时需要向用户确认的问题。明确的选项写成 A. 方案一 B. 方案二，有依据时在该题末尾加「推荐 B，因为具体理由。」每题只推荐一项。'}
}
const stale='仅能登记本轮主会话中尚未撤回或变更的用户原话。'
const human=e=>e.type==='user/message'&&e.data?.source?.kind==='user'&&e.data.id
const humans=events=>new Map(events.filter(human).map(e=>['u:'+e.data.id,e.data]))
const textOf=m=>m?.content?.filter(b=>b.type==='text').map(b=>b.text).join('\n').trim()||''
const digest=m=>createHash('sha256').update(JSON.stringify([m.source.rpcId,m.content.map(b=>b.type),textOf(m)])).digest('hex')
const privateText=/(?:密码|口令|私钥|密钥|令牌|验证码|凭据|银行卡|身份证|password|credential|bearer\s|secret|api[_ -]?key|access[_ -]?token|sk-[a-zA-Z0-9_-]{8,})/iu
const summary=(s,n)=>{
  const text=field(s,n)
  need(!privateText.test(text)&&!/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/u.test(text),'请仅用普通文字概括要求，勿记录敏感资料。')
  return text
}
function extract(args){
  need(kinds.includes(args.kind),'请说明本轮任务类型。')
  const data={kind:args.kind,goal:summary(args.goal,500)}
  for(const key of ['scope','acceptance','prohibitions','next']){
    const values=args[key]
    need(Array.isArray(values)&&values.length<=8,'范围、完成条件、禁止事项和后续动作各限 8 项，没有时用空数组。')
    data[key]=values.map(value=>summary(value,300))
  }
  if(args.question)data.question=summary(args.question,300)
  return data
}
const labels={repair:'查明原因后修复并验证',question:'跟进追问',note:'补充排查要求',hold:'暂停后续操作',cancel:'取消后续操作',limit:'禁止发布'}
function parsed(rule){
  if(rule.check)return {kind:'investigate',check:true,goal:'只读核查'+rule.topic,scope:[rule.topic],
    acceptance:['给出结论、实际依据和未核实部分'],prohibitions:['不得修改或对外操作'],next:['只读核查'+rule.topic]}
  if(rule.impact)return {kind:'investigate',goal:'查明原因并核查影响范围',scope:[rule.topic,rule.impact].filter(Boolean),
    impact:rule.impact,conditional:rule.conditional,requires:rule.requires,similar:rule.similar,
    acceptance:[rule.requires==='change'?'核实之前修改是否为根因，给出对比或复现依据':'核实根因与复现依据','给出影响结论、依据及覆盖缺口'],
    prohibitions:['仅只读核查，不改代码或数据'],next:[...rule.topic?['定位根因']:[],
      (rule.requires==='change'?'确认由之前修改导致后':rule.requires==='cause'?'查明原因后':'')+impactTitle(rule.impact,rule.similar),
      ...rule.conditional?['有影响时确认处理范围']:[]]}
  const repair=rule.kind==='repair'
  return {kind:rule.kind,goal:labels[rule.kind],scope:rule.topic?[rule.topic]:[],regression:!!rule.regression,
    acceptance:repair?['核实根因与复现依据','提供实际修复和验证证据']:[],
    prohibitions:[...rule.noPublish?['禁止发布']:[],...rule.confirmation?['未经确认不得修改']:[]],
    next:repair?['定位根因','修复并验证',...rule.regression?['执行成员独立回归']:[]]:[]}
}

// Independent of group_addenda, the only source of repair grants. A model can
// annotate an existing order once, but can never set its key, target or grant.
export class GroupIntent{
  constructor(group){
    this.group=group
    this.db=group.db
    this.pending=new WeakMap()
    initReplies(this.db)
    this.db.db.exec('CREATE TABLE IF NOT EXISTS group_intents('+
      'session TEXT NOT NULL,binding TEXT NOT NULL,source TEXT NOT NULL,digest TEXT NOT NULL,'+
      'explicitRepair INTEGER NOT NULL,rule TEXT,proposal TEXT,cancelled INTEGER NOT NULL DEFAULT 0,'+
      'createdAt INTEGER NOT NULL,updatedAt INTEGER NOT NULL,PRIMARY KEY(session,source));'+
      'CREATE INDEX IF NOT EXISTS group_intent_binding ON group_intents(session,binding);')
  }
  install(add,agent){
    add('group_intent','仅登记本轮用户意图，不执行或授权。record 填 kind、goal、scope、acceptance、prohibitions、next，未提及项传空数组。不确定的修改、执行或目标先问清。',schema,[],
      (args,exec,signal,scope)=>this.record(agent,args,signal,scope))
  }
  claim(session,m,request){
    this.pending.delete(session)
    if(!session||session.header?.origin||m?.source?.kind!=='user'||!m.id||!textOf(m))return
    const route=this.group.room.workspace.route(session.id)
    if(route?.kind==='team'&&route.active&&route.bindingId&&!route.denied&&!route.archived&&!route.pending)
      this.pending.set(session,{binding:route.bindingId,source:'u:'+m.id,digest:digest(m),
        follow:followIntent(request),cycle:!!cycleIntent(request)})
  }
  observe(session,m){
    const pending=this.pending.get(session)
    if(!pending||pending.source!=='u:'+m?.id||m.source?.kind!=='user'||digest(m)!==pending.digest)return
    if(pending.follow||pending.cycle)pending.observed=!!this.ensure(session,pending.source)
  }
  flush(session){
    const pending=this.pending.get(session)
    if(pending&&!pending.observed&&(pending.follow||pending.cycle||this.group.scheduler?.readClaim(session,pending.source)))this.ensure(session,pending.source)
    this.pending.delete(session)
  }
  cancelled(sid,binding,source){
    return !!this.db.get('SELECT 1 FROM group_intents WHERE session=? AND binding=? AND source=? AND cancelled=1',sid,binding,source)
  }
  ensure(session,source,proposal){
    if(!session||session.header?.origin)return
    const sid=session.id,r=this.group.room.workspace.route(sid),pending=this.pending.get(session)
    if(r?.kind!=='team'||!r.active||!r.bindingId||r.denied||r.archived||r.pending||this.group.room.closing)return
    const binding=r.bindingId,events=session.snapshotEvents()
    if(pending?.source!==source||pending.binding!==binding)return this.current(sid,binding,source,events)
    const inputs=events.filter(e=>human(e)&&'u:'+e.data.id===source)
    const m=inputs[0]?.data
    if(inputs.length!==1||digest(m)!==pending.digest||!this.group.workflow.replay.unchanged(sid,source))return
    const cycle=this.group.followups.cycle(session,source)
    const extra=this.db.get('SELECT kind FROM group_addenda WHERE session=? AND binding=? AND source=?',sid,binding,source)
    const follow=pending.follow
    if(!extra&&!follow?.pin&&!follow?.regressionOnly&&['cancel','hold'].includes(follow?.kind)){
      // A stop can arrive before the leader has even created the first job.
      // It must also suppress reminders for that still-unassigned request.
      const prior=events.filter(human).at(-2)?.data,previous=prior?.id
      if(previous&&(!follow.stopTopic||textOf(prior).replace(/\s/g,'').includes(follow.stopTopic)))this.db.sql("UPDATE group_intents SET cancelled=1,updatedAt=? WHERE session=? AND binding=? AND source=? AND (explicitRepair=1 OR json_extract(rule,'$.kind')='investigate') AND cancelled=0 "+
        'AND NOT EXISTS (SELECT 1 FROM group_addenda WHERE session=? AND binding=? AND source=?)',
        Date.now(),sid,binding,'u:'+previous,sid,binding,'u:'+previous)
    }
    const rule=extra&&follow?.kind===extra.kind&&follow||cycle
    if(!proposal&&!rule)return this.current(sid,binding,source,events)
    const now=Date.now()
    const json=proposal?JSON.stringify(proposal):null
    this.db.sql('INSERT INTO group_intents(session,binding,source,digest,explicitRepair,rule,proposal,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?,?) '+
      'ON CONFLICT(session,source) DO UPDATE SET proposal=coalesce(proposal,excluded.proposal),rule=coalesce(rule,excluded.rule),updatedAt=excluded.updatedAt '+
      'WHERE binding=excluded.binding AND digest=excluded.digest AND cancelled=0 AND ((proposal IS NULL AND excluded.proposal IS NOT NULL) OR (rule IS NULL AND excluded.rule IS NOT NULL))',
      sid,binding,source,pending.digest,cycle?.kind==='repair'&&!soloRequest(session,source)?1:0,rule?JSON.stringify(parsed(rule)):null,json,now,now)
    return this.current(sid,binding,source,events)
  }
  record(agent,args,signal,scope){
    signal.throwIfAborted()
    const {sid,binding,actor,anchor,snap,direct,parent,notice}=scope
    const session=agent.session
    need(direct&&!parent&&!notice&&session.id===sid&&!session.header?.origin&&actor.id===snap.leader&&
      !veto(actor,'group_intent',{})&&!this.group.dispatch.summarizing(session)&&this.group.workflow.replay.unchanged(sid,anchor),stale)
    need(args&&typeof args==='object'&&Object.keys(args).every(key=>Object.hasOwn(schema,key)),'请只填写当前意图字段，原消息和会话由系统核对。')
    if(args.op==='get')return JSON.stringify(this.current(sid,binding,anchor,session.snapshotEvents())||null)
    need(args.op===undefined||args.op==='record','未知意图操作。')
    const proposal=extract(args)
    const result=this.ensure(session,anchor,proposal)
    need(result&&result.state!=='expired'&&(result.state!=='cancelled'||result.kind==='cancel')&&result.origin==='leader',stale)
    const saved=this.db.get('SELECT proposal FROM group_intents WHERE session=? AND binding=? AND source=?',sid,binding,anchor)
    need(saved.proposal===JSON.stringify(proposal),'此消息已有不同的意图记录，请用 get 核对。')
    return JSON.stringify({...result,result:result.requiresConfirmation?'先问用户确认，暂不执行。':
      ['started','done'].includes(result.state)?'已有分工，请核对任务进度，避免重复派发。':
      result.anchor!==anchor?'已关联原问题，请核对原分工，勿另派。':'已记录，未派发任务。请在本轮按原话、权限和当前模式落实可执行步骤。'})
  }
  assertReady({sid,binding,anchor},session,confirmAssignment){
    const row=this.rows(sid,binding,anchor)[0]
    if(!row||row.attached)return
    const events=session.snapshotEvents()
    const current=this.resolve(row,humans(events),'u:'+events.findLast(human)?.data.id)
    need(current&&current.state!=='cancelled','这条指令已撤回，请等待新的用户要求。')
    // A leader's summary may infer a generic confirmation from “发布” even
    // while the user is answering the native card for this very assignment.
    // An actual question, a hold, and plan review remain independent.
    if(current.requiresConfirmation&&!row.plan&&row.proposal&&!current.question&&
       ['task','repair'].includes(current.kind)&&confirmAssignment?.())return
    need(!current.requiresConfirmation&&!['expired','held','answered'].includes(current.state)&&
      !['cancel','hold','unclear'].includes(current.kind),'当前要求尚待确认或已暂停，先核对用户要求再继续。')
  }
  // Bind to the published user event, never to a composer draft or a
  // successful enqueue. Validate the whole batch before recording any reply.
  admit(session,message){
    if(session?.header?.origin||message?.source?.kind!=='user'||!message.id)return
    const keys=replyTag(textOf(message))
    if(!keys||new Set(keys).size!==keys.length)return
    const sid=session.id,route=this.group.current(sid),binding=route.bindingId
    const events=session.snapshotEvents(),reply='u:'+message.id
    const inputs=humans(events)
    if(!binding||!inputs.has(reply)||digest(inputs.get(reply))!==digest(message)||
       !this.group.workflow.replay.unchanged(sid,reply))return
    const before=new Map(),questions=new Map()
    let latest
    for(const e of events){
      if(!human(e))continue
      if(e.data.id===message.id)break
      latest='u:'+e.data.id
      before.set(latest,e.data)
    }
    const wanted=new Set(keys),answers=[]
    const add=(kind,target,revision)=>{
      if(wanted.delete(promptKey(sid,binding,kind,target,revision)))
        answers.push([sid,binding,kind,target,revision,reply])
    }
    for(const r of this.group.review.decisions(sid,route.team)){
      if(r.binding!==binding||r.action!=='ask'||r.nextRun||r.answered||
         !wanted.has(promptKey(sid,binding,'review',r.run,r.fingerprint)))continue
      const d=this.db.get('SELECT anchor FROM group_dispatches WHERE run=?',r.run)
      if(!d)continue
      if(!questions.has(d.anchor)){
        const rows=this.group.workflow.replay.unchanged(sid,d.anchor)
          ?this.group.review.awaitingUser(sid,d.anchor,{id:route.team,agents:[]}):[]
        questions.set(d.anchor,new Set(rows.map(i=>i.run)))
      }
      if(questions.get(d.anchor).has(r.run))add('review',r.run,r.fingerprint)
    }
    if(wanted.size)for(const row of this.rows(sid,binding)){
      if(row.plan||row.cancelled||!wanted.has(promptKey(sid,binding,'intent',row.source,intentRevision(row))))continue
      const current=this.resolve(row,before,latest)
      if(!current||['answered','held','cancelled'].includes(current.state))continue
      if(!current.requiresConfirmation&&!this.group.scheduler.blocked(sid,binding,row.source))continue
      add('intent',row.source,intentRevision(row))
    }
    if(wanted.size)return
    this.db.tx(()=>{
      for(const args of answers)this.db.sql('INSERT OR REPLACE INTO group_prompt_replies(session,binding,kind,target,revision,reply) VALUES(?,?,?,?,?,?)',...args)
    })
    return true
  }
  rows(sid,binding,source){
    return this.db.all('SELECT i.*,pr.revision AS answerVersion,pr.reply AS answerKey,a.anchor,a.state,a.nextRun,a.kind AS attached,'+
      'EXISTS(SELECT 1 FROM group_dispatches d WHERE d.session=i.session AND d.binding=i.binding AND d.anchor=i.source) AS sent,'+
      "(SELECT w.state FROM group_workflows w WHERE w.session=i.session AND w.binding=i.binding AND w.anchor=i.source AND w.state!='discarded') AS plan "+
      "FROM group_intents i LEFT JOIN group_prompt_replies pr ON pr.session=i.session AND pr.binding=i.binding AND pr.kind='intent' AND pr.target=i.source "+
      'LEFT JOIN group_addenda a ON a.session=i.session AND a.binding=i.binding AND a.source=i.source WHERE i.session=? AND i.binding=?'+(source?' AND i.source=?':''),
      sid,binding,...source?[source]:[])
  }
  resolve(row,inputs,latest){
    const {session:sid,binding,source,createdAt,updatedAt}=row
    const anchor=row.attached?row.anchor:source
    const input=inputs.get(source)
    if(!input||digest(input)!==row.digest||!this.group.workflow.replay.unchanged(sid,source)||
       anchor&&anchor!==source&&(!inputs.has(anchor)||!this.group.workflow.replay.unchanged(sid,anchor)))return
    const rule=row.rule&&JSON.parse(row.rule)
    const data=row.proposal?JSON.parse(row.proposal):rule
    if(row.proposal&&rule?.prohibitions?.length)
      data.prohibitions=[...new Set([...rule.prohibitions,...data.prohibitions])]
    const text=textOf(input)
    const explicitRepair=!!row.explicitRepair
    const ambiguous=data.kind==='unclear'||data.question||row.state==='choose'||(!rule||row.proposal&&rule.kind==='investigate')&&
      (data.kind==='repair'||sensitive.test(text)||/(?:修改|改好|修复|写入|运行|执行|发布|部署|删除|提交)/u.test([data.goal,...data.next].join(' ')))
    let state=row.cancelled?'cancelled':row.state==='choose'?'confirm':row.state==='regression-cancelled'?'started':
      row.state||(ambiguous?'confirm':'recorded')
    let reason,reviewRun
    if(!row.attached&&!row.cancelled&&latest!==source&&(explicitRepair||ambiguous||rule?.kind==='investigate')){
      state='expired'
      reason='用户已有新的输入，请重新核对当前要求。'
    }
    if(state==='confirm')reason=row.state==='choose'?'请选择这条追加指令所属的问题。':data.question||'请确认具体范围和是否需要执行。'
    if(row.attached==='investigate'&&impactReason(state)){
      reason=impactReason(state)
      state=state==='unmet'?'done':'confirm'
    }
    if(state==='pending'&&['hold','cancel'].includes(row.attached))state=row.attached==='cancel'?'cancelled':'held'
    // An ordinary assignment can also have an AI contract. Reconcile its
    // state with real receipts, including a plan awaiting manual approval.
    if(!row.attached&&!row.cancelled&&(row.sent||row.plan)){
      state=row.sent||row.plan==='active'?'started':row.plan==='done'?'done':'confirm'
      reason=state==='confirm'?'计划已生成，请在主会话核对分工后选择「确认并启动」。':undefined
    }
    if(row.attached&&(state==='pending'||state==='started')){
      const last=this.db.get('SELECT d.state,d.run,r.action,'+answeredSQL('d.session','d.binding','d.run','r.fingerprint')+' answered FROM group_dispatches d LEFT JOIN group_leader_reviews r ON r.run=d.run '+
        'WHERE d.session=? AND d.binding=? AND d.anchor=? ORDER BY d.rowid DESC LIMIT 1',sid,binding,anchor)
      if(last&&!['pending','sent'].includes(last.state)){
        const independent=rule?.regression&&row.state!=='regression-cancelled'
        const accepted=(row.nextRun||rule?.check)&&last.action==='accept'&&(!independent||this.group.review.spec(last.run)?.userRegression===source)
        state=last.state==='done'&&(!['repair','investigate'].includes(row.attached)||accepted)?'done':'expired'
        if(last.action==='ask'&&row.attached==='investigate'){
          reviewRun=last.run
          state=last.answered?'answered':'confirm'
          reason=last.answered?'已答复，等待负责人核对。':'请核对负责人提出的问题。'
        }
        if(state==='expired')reason='原任务已结束，后续动作未完成。'
      }
    }
    if(!row.plan&&!row.cancelled&&row.answerKey&&row.answerVersion===intentRevision(row)&&
       inputs.has(row.answerKey)&&this.group.workflow.replay.unchanged(sid,row.answerKey)&&
       !['started','held','cancelled','done'].includes(state)){
      state='answered'
      reason='已答复，等待负责人核对。'
    }
    return {source,anchor,origin:row.proposal?'leader':'rule',...data,explicitRepair,...reviewRun&&{reviewRun},...row.plan&&{plan:row.plan},state,requiresConfirmation:state==='confirm',createdAt,updatedAt,reason}
  }
  current(sid,binding,source,events){
    const row=this.rows(sid,binding,source)[0]
    if(row)return this.resolve(row,humans(events),'u:'+events.findLast(human)?.data.id)
  }
  view(data,events){
    const rows=this.rows(data.sessionId,data.bindingId)
    if(!rows.length)return
    const inputs=humans(events),latest='u:'+events.findLast(human)?.data.id
    const messages=new Map(data.group.map(m=>[m.key,m]))
    let reviewKeys
    for(const row of rows){
      const m=messages.get(row.source)
      if(!m||m.deleted||m.edited)continue
      const intent=this.resolve(row,inputs,latest)
      if(intent){
        m.intent=intent
        if(!row.plan&&intent.requiresConfirmation){
          if(intent.reviewRun)reviewKeys??=new Map((data.projects||[]).map(p=>[p.run,p.execution?.leaderReview?.replyKey144]))
          m.replyKey144=reviewKeys?.get(intent.reviewRun)||promptKey(data.sessionId,data.bindingId,'intent',row.source,intentRevision(row))
        }
      }
    }
  }
  async act(p){
    const sid=field(p.session,128),binding=field(p.bindingId,128),source=field(p.source,256)
    const {session}=await this.group.room.sessions.check(sid,p.team)
    const r=this.group.current(sid,binding)
    need(p.op==='cancel'&&p.confirmed===true&&r.team===p.team&&this.group.room.sessions.current(this.group.room.sessions.binding(sid),session),stale)
    const intent=this.current(sid,binding,source,session.snapshotEvents())
    need(intent,stale)
    if(intent.state==='cancelled')return {ok:true}
    const row=this.rows(sid,binding,source)[0]
    if(row.attached)return this.group.followups.act(p)
    need(!row.sent&&!row.plan&&['recorded','confirm'].includes(intent.state),stale)
    this.db.sql('UPDATE group_intents SET cancelled=1,updatedAt=? WHERE session=? AND binding=? AND source=?',Date.now(),sid,binding,source)
    return {ok:true}
  }
}
