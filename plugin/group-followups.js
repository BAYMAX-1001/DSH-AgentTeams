import {createHash} from 'node:crypto'
import {field,need,Notice} from './store.js'
import {signature,soloRequest,veto} from './policy.js'
import {sensitive} from './group-review.js'
import {cycleIntent,cyclePlan,explicitRepair,impactIntent,impactTitle,impactGate,impactReason,nextStep,diagnosis,readIntent} from './leader-cycle.js'

const hash=text=>createHash('sha256').update(text).digest('hex')
const stale='原问题、追加要求或执行进度已变化，请核对当前任务。'
const human=e=>e?.type==='user/message'&&e.data?.source?.kind==='user'&&e.data.id
const textOf=m=>m.content?.filter(b=>b.type==='text').map(b=>b.text).join('\n').trim()||''
const requestOf=m=>m.source?.rpcId?.startsWith?.('leader-')?textOf(m).replace(/^@\S+\s+/,''):textOf(m)
const humanInputs=events=>new Map(events.filter(human).map(e=>['u:'+e.data.id,e.data]))
const labels={repair:'查明原因后修复并验证',investigate:'核查影响范围',hold:'暂停后续操作',cancel:'取消后续操作',question:'跟进追问',note:'补充排查要求'}
// The native editor can submit files and inline images with an explicit
// issue chip. Bind the *admitted* parts, not just the text, to that receipt.
// Never derive write permissions, a repair, or a worker target from files.
const mediaOf=m=>m.content?.filter(b=>b.type==='image'||b.type==='file')||[]
const digestOf=m=>{
  const refs=mediaOf(m).map(({type,attachment:a})=>[type,a?.attachmentId,a?.name,a?.bytes,a?.mediaType])
  return hash(refs.length?JSON.stringify([textOf(m),refs]):textOf(m))
}
const followOf=m=>{
  const intent=followIntent(requestOf(m)),media=mediaOf(m)
  if(!media.length)return intent
  if(!intent?.pin||media.some(b=>!b.attachment?.attachmentId))return
  return ['cancel','hold'].includes(intent.kind)?intent:{kind:'question',pin:intent.pin,question:true}
}
const impactFields=i=>i?.impact?{impact:i.impact,conditional:i.conditional,similar:i.similar,requires:i.requires}:{}
const eligibleImpact=i=>!!i&&(!i.requires||i.gate==='met')
const sameImpact=(a,b)=>a?.impact&&a.impact===b?.impact&&a.similar===b.similar&&a.requires===b.requires
const intentOf=(row,m)=>row.anchor===row.source?cycleIntent(requestOf(m))||readIntent(requestOf(m)):followOf(m)
// Deliberately narrow. Similar topics, pasted examples and member output never
// authorize a change. Issue IDs are routing hints, not permission tokens.
export function followIntent(raw){
  if(!raw||raw.length>2000)return
  const pin=raw.match(/^【追加 #([a-f0-9]{10})】\s*/u)
  const text=raw.slice(pin?.[0].length||0).trim()
  if(!text||!pin&&/^(?:另一个问题|另外(?:一个)?问题|新任务|新问题|另外帮我|换个话题)/.test(text))return
  const impact=impactIntent(text)
  if(impact)return {...impact,pin:pin?.[1]}
  // A question about a similar case is a question for the leader, not
  // authorization for another investigation. Only the full imperative above
  // may request a read-only investigation.
  if(/[?？]$/u.test(text)&&impactIntent(text.slice(0,-1)))return {kind:'question',pin:pin?.[1],question:true}
  // Split follow-up questions only after attempting a full instruction.
  // “查明后修复。再跑一遍测试” is one order, not an unattended second step.
  const direct=explicitRepair(text)
  if(direct)return {kind:'repair',pin:pin?.[1],question:false,...direct.regression&&{regression:true}}
  const clauses=text.split(/[。！!；;\n]+|[，,](?=顺便|另外还|同时|还有|再确认)/u).map(s=>s.trim()).filter(Boolean)
  const compact=clauses[0]?.replace(/[\s，,]/g,'')||''
  // Only a complete imperative suffix grants a second hand-off. Do not
  // interpret a question, arbitrary assignee, or quoted example as approval.
  const regression=/(?:修复|修好)(?:完成)?(?:后)?(?:并|然后|再|接着|并且)(?:交给|让|由)(?:另一名成员|另一位成员)(?:进行|做|执行|跑一轮|跑)?回归(?:测试|验证)?$/u
  const explicit=explicitRepair(clauses[0])
  const separate=regression.test(compact)||!!explicit?.regression
  const command=separate?compact.replace(regression,'修复'):compact
  const stop=/(?:别|不必|不用|不要|无需|取消|暂停|撤销|撤回|停止|停一下|先停|先不|暂不|等我|确认后|先问我|先确认|禁止|只查|只排查|只分析|不允许|不修|不改)/
  const repair=/^(?:请)?(?:你)?(?:等(?:你|他|她|成员)?|待)?(?:查到|查明|查清楚?|排查完(?:成)?|查完|定位(?:到)?|找到|确认|弄清|分析完(?:成)?)(?:了)?(?:对应的?|具体的?|这个|该|上述|相关的?)?(?:问题|原因|根因|异常|故障|问题原因|问题的原因)?(?:了)?(?:(?:之|以)?后|就)(?:请|就|你|再|直接|立即|马上|自动|帮我|去)*(?:(?:启动|进入|开启|执行|走|运行|开始)(?:自动)?修复(?:工作流|流程)(?:去修复)?|(?:开始|进行)?修复?(?:该问题|这个问题|它|一下)?|修好(?:它)?)$/u
  const question=s=>/^(?:顺便|同时|也请|再确认|还有|另外还|查(?:到|完|明).{0,12}后.{0,4}顺便)/.test(s)&&
    /[？?]|吗$|是否|有没有|受不受|告诉我|影响范围|哪些|多少|什么|怎么|为什么/.test(s)
  let kind
  const halt=/^(?:算了[，,]?)?(?:请)?(?:刚才的)?(?:先)?(?:暂停|取消|停止|停一下|撤销|撤回|别|不要)(?:后续)?(?:执行|任务|分工|接续|操作|处理|动|继续|排查|核查|推进|做|一下)?(?:了)?(?:[，,。！!]|$)/u
  if(stop.test(text)&&(halt.test(text)||/(?:修复|改代码|改好|自动修|修了|修一下|动代码|修好|只查|只排查|只分析|别修|不修|别改|不改|取消刚才的指令|回归测试|回归验证|后续回归|自动接续)/.test(text)))
    kind=/(?:取消|撤销|撤回|不用|停止|无需|不必)/.test(text)?'cancel':'hold'
  else if((repair.test(command)||explicit)&&clauses.slice(1).every(question)&&
    !sensitive.test(text)&&!stop.test(text)&&!/[“”「」‘’"'〈〉《》\x60]|示例|举例|比如|假设|引用|讨论|是否修复|能否修复|[勿禁]|仅分析|只读|等确认|不许|不可|不得|不能改|不要改/.test(text))kind='repair'
  else if(/^(?:排查时|查的时候|排查的时候|补充要求[：:]|重点(?:查|检查|排查|看)|排查重点)/.test(text)&&!sensitive.test(text))kind='note'
  else if(question(text)||/^(?:追问[：:]|再问一下|这个问题|刚才那个问题|上面那个问题|查到后|查完后|排查完后|查明后|定位后)/.test(text))kind='question'
  else if(pin)kind=/[？?]|吗$|是否|有没有|为什么|怎么|哪些|多少|什么|修复/.test(text)||sensitive.test(text)?'question':'note'
  if(kind)return {kind,pin:pin?.[1],question:kind==='question'||kind==='repair'&&clauses.length>1,
    ...kind==='repair'&&separate?{regression:true}:{},
    ...['cancel','hold'].includes(kind)&&/回归/.test(text)&&!/修复/.test(text)?{regressionOnly:true}:{}}
}

export class GroupFollowups{
  constructor(group){
    this.group=group
    this.db=group.db
    this.claims=new WeakMap()
    this.db.db.exec('CREATE TABLE IF NOT EXISTS group_addenda('+
      'session TEXT NOT NULL,binding TEXT NOT NULL,source TEXT NOT NULL,digest TEXT NOT NULL,kind TEXT NOT NULL,'+
      'anchor TEXT,choices TEXT NOT NULL,state TEXT NOT NULL,nextRun TEXT,note TEXT,PRIMARY KEY(session,binding,source));'+
      'CREATE INDEX IF NOT EXISTS group_addenda_anchor ON group_addenda(session,binding,anchor);')
  }
  active(sid,binding){
    return this.db.all("SELECT DISTINCT anchor FROM group_dispatches WHERE session=? AND binding=? AND state IN ('pending','sent')",sid,binding)
      .map(r=>r.anchor).filter(a=>this.group.workflow.replay.unchanged(sid,a)&&!this.group.control.isWorkStopped(sid,a))
  }
  // Reading the committed user event again avoids granting a repair from
  // tool arguments, the most recent unrelated message or a quoted handoff.
  cycle(session,anchor){
    const input=session.snapshotEvents().find(e=>human(e)&&'u:'+e.data.id===anchor)?.data
    if(input?.content?.length!==1||input.content[0].type!=='text'||session.header?.origin)return
    const intent=cycleIntent(requestOf(input))||this.group.scheduler?.readClaim(session,anchor)
    if(intent){
      if(intent.impact&&this.reserved(session.id,this.group.room.workspace.route(session.id)?.bindingId,anchor))return
      return {...intent,digest:hash(textOf(input))}
    }
  }
  automatic(sid,binding,snap){
    const {mode,autoPlan}=this.group.workflow.policy(sid,binding,snap)
    return autoPlan&&mode==='direct'&&!this.group.workflow.focus.active(sid)
  }
  stage(from,tasks,intent){
    const {sid,binding,snap,anchor}=from
    if(!intent)return
    need(!this.group.intents?.cancelled(sid,binding,anchor),'这条指令已撤回，请等待新的用户要求。')
    const {mode,autoPlan,stepwise}=this.group.workflow.policy(sid,binding,snap)
    if(!autoPlan)return
    need(mode==='direct','本会话要求委派前确认，请用 group_plan 提交计划草案。')
    need(!this.group.workflow.focus.active(sid),'逐步验收正在进行，先确认当前步骤。')
    need(tasks.length===1&&!tasks[0].source,'只派一位成员只读排查原问题，核实后按授权接续。')
    const [task]=tasks
    // A conditional fix uses a read-only investigation instead of a workflow.
    // Retain the user's sign-off choice on its receipt across policy changes.
    if(stepwise)task.spec.stepwise=true
    if(intent.kind==='repair')need(!veto(task.member,'write',{})||!veto(task.member,'edit',{}),'该成员没有本地修复权限。请选择有权限的开发成员，或向用户说明限制。')
    need(!this.db.get('SELECT 1 FROM group_jobs g JOIN team_session_runs s ON g.run=s.run WHERE g.session=? AND g.anchor=? AND s.request<>?',sid,anchor,task.request),'此问题已登记排查，请等待原分工回执。')
    need(task.spec.acceptance.length<8||task.spec.acceptance.includes(diagnosis),'请为根因验收预留一个条件。')
    if(intent.check){
      task.spec.acceptance.push('给出实际核查依据和结论，无法核实的项目明确标为未通过')
      task.spec.cycle='inspect'
      task.text=field('仅只读核查「'+from.userText+'」。本轮禁止修改、运行命令、转派或对外操作。'+task.text,4000)
      return
    }
    if(!task.spec.acceptance.includes(diagnosis))task.spec.acceptance.push(diagnosis)
    task.spec.cycle='diagnose'
    const cause=intent.requires==='change'?'请明确是否由之前修改导致，并给出修改前后比对或复现依据。':''
    task.text=field('仅只读排查「'+intent.topic+'」，核实根因并报告依据。'+cause+'本轮禁止修改、转派或对外操作。排查范围：'+task.text,4000)
  }
  register({sid,binding,anchor},intent){
    need(this.db.sql("INSERT OR IGNORE INTO group_addenda VALUES(?,?,?,?,?,?,?,'pending',NULL,NULL)",
      sid,binding,anchor,intent.digest,intent.kind,anchor,JSON.stringify([anchor])).changes,stale)
  }
  prepare(session,m){
    if(!session||session.header?.origin||m?.source?.kind!=='user'||!m.id||!m.content?.every(b=>['text','image','file'].includes(b.type)))return
    const text=textOf(m)
    if(!text||text.length>2100||text.includes('\n\n'))return
    const intent=followOf(m)
    if(!intent)return
    const sid=session.id,source='u:'+m.id,r=this.group.room.workspace.route(sid)
    if(!r?.bindingId||r.kind!=='team'||r.denied||!r.active||r.archived||r.pending)return
    const binding=r.bindingId
    const candidates=this.active(sid,binding)
    if(!candidates.length&&!intent.pin)return
    const inputs=humanInputs(session.snapshotEvents())
    inputs.delete(source)
    const choices=candidates.filter(a=>inputs.has(a))
    if(!choices.length&&!intent.pin)return
    const previous=[...inputs.keys()].at(-1)
    const prior=this.db.get('SELECT anchor FROM group_addenda WHERE session=? AND binding=? AND source=?',sid,binding,previous)
    const matches=intent.pin?choices.filter(a=>hash(a).startsWith(intent.pin)):choices
    const original=textOf(inputs.get(matches[0])||{})
    const topic=intent.topic?.replace(/^(?:这个|那个|该)/u,'').replace(/的?问题$/u,'')
    // Never silently attach a named independent investigation to whichever
    // job happened to be active. Deictic follow-ups require a unique target.
    if(intent.topic&&!intent.pin&&!/^(?:这个|那个|该)/u.test(intent.topic)&&
      (!topic||!choices.some(a=>textOf(inputs.get(a)).includes(topic))))return
    const safeTopic=(!topic||original.includes(topic))&&(!['repair','investigate'].includes(intent.kind)||
      /查|定位|原因|分析|排除|问题|故障|异常|调查|核实|诊断|漏数据|漏单|缺失|报错|失败/.test(original)||
      intent.kind==='investigate'&&!!readIntent(requestOf(inputs.get(matches[0])||{})))
    const selected=matches.length===1&&!!(intent.pin||safeTopic&&(matches[0]===previous||matches[0]===prior?.anchor))
    const anchor=selected?matches[0]:null
    return {sid,binding,source,choices:intent.pin?matches:choices,anchor,kind:intent.kind,digest:digestOf(m),regressionOnly:intent.regressionOnly,media:mediaOf(m).length>0}
  }
  claim(session,m){
    this.group.intents?.claim(session,m,requestOf(m))
    const row=this.prepare(session,m)
    if(row)this.claims.set(session,row)
    else this.claims.delete(session)
  }
  // DSH builds runtime context before publishing the user event. A claim
  // can guide this turn, but cannot start work until the input is committed.
  hint(session,source){
    const row=this.claims.get(session)
    if(!row||row.source!==source)return ''
    if(!row.choices.length)return '所选原任务已结束或已变更，本次追加未送达。请用户重新选择目标，不能猜测、派单或声称已安排。'
    if(!row.anchor)return '这条追加消息的目标不唯一。请用户在消息下选择原问题，不能猜测、派单或声称已安排。'
    if(row.media&&row.kind==='question')return '用户补充的附件属于 '+row.anchor+'，由你核对本次材料，不要改派或据此自动执行修复。'
    const action=row.kind==='repair'?'已识别查明后直接修复。交付核实后由调度器接续修复和验证，先说明等待排查，不能声称已启动。':
      row.kind==='investigate'?'原分工验收后接续只读影响核查。后续处理范围不明时不得擅自修改。':
      row.regressionOnly?'用户已叫停后续独立回归。已派发的修复保留。':
      row.kind==='note'?'补充将按实际成员接收状态显示。':labels[row.kind]+'。'
    return '本条追加属于 '+row.anchor+'。'+action+' 简短回复，不重复新建分工。'
  }
  observe(session,m){
    const row=this.claims.get(session)
    if(!row||row.source!=='u:'+m?.id||m.source?.kind!=='user'||digestOf(m)!==row.digest)
      return this.group.intents?.observe(session,m)
    const {sid,binding,anchor,choices,kind,source,digest}=row
    if(this.group.intents?.cancelled(sid,binding,source))return
    if(!this.db.sql('INSERT OR IGNORE INTO group_addenda VALUES(?,?,?,?,?,?,?,?,NULL,NULL)',
      sid,binding,source,digest,kind,anchor,JSON.stringify(choices),anchor?'pending':'choose').changes)return
    this.attach(session,row,m)
    this.group.intents?.observe(session,m)
  }
  flush(session){
    const row=this.claims.get(session)
    if(row)this.observe(session,session.snapshotEvents().findLast(e=>human(e)&&'u:'+e.data.id===row.source)?.data)
    this.group.intents?.flush(session)
    this.claims.delete(session)
  }
  reserved(sid,binding,source){
    const session=this.group.ctx.agents.get(sid)?.session
    const claimed=this.claims.get(session)
    if(claimed?.source===source&&claimed?.binding===binding)return true
    return this.db.get("SELECT 1 FROM group_addenda WHERE session=? AND binding=? AND source=? AND anchor IS NOT source AND state IN ('pending','choose','held')",sid,binding,source)
  }
  attach(session,{sid,binding,anchor,source,kind,choices},m){
    const db=this.db
    const regressionOnly=followOf(m)?.regressionOnly
    if(!anchor){
      // An ambiguous stop puts candidate continuations on hold rather than
      // letting an irreversible action win a race with the user's choice.
      if(!regressionOnly&&['hold','cancel'].includes(kind))for(const a of choices)
        db.sql("UPDATE group_addenda SET state='held' WHERE session=? AND binding=? AND anchor=? AND kind IN ('repair','investigate') AND state='pending'",sid,binding,a)
      return
    }
    if(!regressionOnly&&['repair','cancel','hold'].includes(kind)){
      db.sql("UPDATE group_addenda SET state=? WHERE session=? AND binding=? AND anchor=? AND (kind='repair' OR kind='investigate' AND ?!='repair') AND state IN ('pending','held') AND source<>?",
        kind==='hold'?'held':'cancelled',sid,binding,anchor,kind,source)
    }
    if(kind==='investigate'){
      // Repeating an already running check does not create another job.
      const target=followIntent(requestOf(m)),inputs=humanInputs(session.snapshotEvents())
      const prior=this.rows(sid,binding,anchor).find(r=>r.kind==='investigate'&&r.state==='started'&&r.nextRun&&
        this.valid(r,inputs)&&sameImpact(intentOf(r,inputs.get(r.source)),target))
      if(prior)this.started({sid,binding,anchor},source,prior.nextRun)
    }
    if(kind!=='note')return
    const g=this.group,targets=db.all("SELECT run FROM group_dispatches WHERE session=? AND binding=? AND anchor=? AND state='pending'",sid,binding,anchor)
    if(targets.length!==1)return
    const row=g.control.row(sid,targets[0].run)
    if(!row||row.status!=='running'||g.control.isStopped(sid,row.run))return
    const receipt=g.control.receipt(row,db.snapshot(row.team))
    if(!receipt.actions.includes('supplement'))return
    try{
      g.control.intervene({op:'supplement',run:row.run,member:row.member,thread:row.thread,confirmed:true,
        session:sid,team:row.team,bindingId:binding,version:receipt.version,text:requestOf(m).replace(/^【追加 #[a-f0-9]{10}】\s*/u,'')},session,id=>{
        db.sql('UPDATE group_addenda SET note=? WHERE session=? AND binding=? AND source=?',id,sid,binding,source)
      })
    }catch{ /* A finished worker cannot take a note. Keep it in the leader's receipt. */ }
  }
  rows(sid,binding,anchor){
    return this.db.all('SELECT rowid AS ordinal,* FROM group_addenda WHERE session=? AND binding=?'+
      (anchor?' AND anchor=?':'')+' ORDER BY rowid',sid,binding,...anchor?[anchor]:[])
  }
  valid(row,inputs){
    const m=inputs.get(row.source)
    return m&&digestOf(m)===row.digest&&this.group.workflow.replay.unchanged(row.session,row.source)&&
      (!row.anchor||inputs.has(row.anchor)&&this.group.workflow.replay.unchanged(row.session,row.anchor))
  }
  current(sid,binding,anchor,events,includeQuestions=false){
    const inputs=humanInputs(events)
    return this.rows(sid,binding,anchor).filter(r=>this.valid(r,inputs)&&
      (r.state==='pending'||includeQuestions&&r.kind==='repair'&&['started','regression-cancelled'].includes(r.state)&&
        intentOf(r,inputs.get(r.source))?.question)&&
      (!['repair','investigate'].includes(r.kind)||intentOf(r,inputs.get(r.source))?.kind===r.kind)).map(r=>{
      const text=textOf(inputs.get(r.source)),intent=intentOf(r,inputs.get(r.source))
      // Starting a fix consumes its authorization, not the accompanying
      // question. Only the question survives into later review notices.
      if(r.state!=='pending')return {source:r.source,kind:'question',text,question:true}
      const attachmentCount=mediaOf(inputs.get(r.source)).length
      return {source:r.source,kind:r.kind,text,...attachmentCount?{attachmentCount}:{},question:intent?.question||undefined,regression:intent?.regression,
        ...intent?.regressionOnly?{regressionOnly:true}:{},
        ...impactFields(intent),
        ...intent?.regression&&this.regressionStopped(r)?{regressionCancelled:true}:{}}
    })
  }
  // The original request remains immutable. Only genuine additional inputs
  // from this binding are supplied alongside it, separate from evidence.
  // A request for another reader only routes when both assignments are unambiguous.
  owners(sid,runs,snap,regression){
    const assigned=runs.map(run=>({run,id:this.group.control.row(sid,run)?.member}))
    const writers=assigned.filter(row=>{
      const m=snap.agents.find(a=>a.id===row.id&&a.enabled)
      return m&&(!veto(m,'write',{})||!veto(m,'edit',{}))
    })
    const owner=assigned.length===1?assigned[0]:regression&&writers.length===1?writers[0]:null
    const others=regression&&owner?snap.agents.filter(a=>a.enabled&&a.id!==snap.leader&&a.id!==owner.id&&a.policy!=='none'):[]
    let tester=others.length===1?others[0]:null
    if(tester){
      // Adding a tester or widening their role after the investigation
      // started does not retroactively authorize an independent test.
      const thread=this.group.control.row(sid,owner.run).thread
      const original=JSON.parse(this.db.get('SELECT snapshot FROM threads WHERE id=? AND run=?',thread,owner.run).snapshot)
      const before=original.agents.find(a=>a.id===tester.id)
      if(!before?.enabled||before.revision!==tester.revision||signature(snap,tester)!==signature(original,before))tester=null
    }
    return {owner:owner?.run,tester}
  }
  original(run){
    const spec=this.group.review.spec(run)
    return (spec?.round===0||['diagnose','inspect','impact'].includes(spec?.cycle))&&!spec.stepwise&&!spec.userRepair&&!spec.userRegression&&!spec.reviewOf&&
      !this.db.get("SELECT 1 FROM team_session_runs WHERE run=? AND request LIKE '[\"verify-only\",%' UNION ALL SELECT 1 FROM group_replacements WHERE run=? AND op='verify'",run,run)
  }
  regressionStopped(row){
    // Keep an issued repair intact. A later stop can still prevent the
    // independent test, including while the leader is reviewing the fix.
    return row.state==='regression-cancelled'||this.db.all("SELECT anchor,choices FROM group_addenda WHERE session=? AND binding=? AND rowid>? AND kind IN ('cancel','hold') AND state IN ('pending','choose') AND (anchor=? OR anchor IS NULL)",
      row.session,row.binding,row.ordinal,row.anchor).some(r=>r.anchor||JSON.parse(r.choices).includes(row.anchor))
  }
  regressionStatus(row){
    const fix=row.nextRun&&this.group.review.spec(row.nextRun)
    if(!fix&&row.state==='pending'&&this.regressionStopped(row))return {regressionCancelled:true}
    if(!fix||fix.userRepair!==row.source)return {}
    const review=this.db.get('SELECT nextRun FROM group_leader_reviews WHERE run=?',row.nextRun)
    const next=review?.nextRun
    if(next&&this.group.review.spec(next)?.userRegression===row.source)return {regressionRun:next}
    if(this.regressionStopped(row))return {regressionCancelled:true}
    const blockedReason=!fix.tester?'未找到唯一可独立回归的其他成员，请明确指定分工。':
      fix.cycle&&review&&!next?'独立回归尚未派发，请核对修复验收、权限和执行成员。':undefined
    const active=!review&&this.db.get("SELECT 1 FROM group_dispatches WHERE session=? AND binding=? AND anchor=? AND run=? AND state IN ('pending','sent')",
      row.session,row.binding,row.anchor,row.nextRun)
    return {blockedReason,canCancelRegression:!!(active||blockedReason)}
  }
  regression(sid,binding,anchor,events,run){
    const spec=this.group.review.spec(run)
    if(!spec?.userRepair||!spec.tester)return
    const row=this.db.get("SELECT rowid AS ordinal,* FROM group_addenda WHERE session=? AND binding=? AND anchor=? AND source=? AND state='started' AND nextRun=?",
      sid,binding,anchor,spec.userRepair,run)
    const inputs=humanInputs(events)
    if(!row||this.regressionStopped(row)||!this.valid(row,inputs)||!intentOf(row,inputs.get(row.source))?.regression)return
    return {source:row.source,owner:run,testing:true,tester:spec.tester}
  }
  // A later check or revision may itself mention another change. Follow the
  // verified review links back to the diagnosis, never gate on that new text.
  impactEvidence(sid,run,snap){
    const {review,control,plan}=this.group
    for(let depth=0;depth<=3;depth++){
      const spec=review.spec(run),row=control.row(sid,run)
      if(!spec||row?.status!=='done')return
      if(!spec.userImpact){
        const answer=plan.answer(row)
        if(answer&&!answer.deleted&&this.group.workflow.replay.unchanged(sid,'m:'+answer.seq))return answer.text
        return
      }
      try{
        const refs=review.sources({run,parentSession:sid,snap},spec)
        if(refs.length!==1)return
        run=refs[0].id
      }catch(e){if(e instanceof Notice)return;throw e}
    }
  }
  // The notice supplies only a route. Re-read the committed human request
  // on each side of the catalogue lookup and again in the reservation.
  impact(sid,binding,anchor,items,runs,snap){
    const next=items.find(r=>r.kind==='investigate'&&r.impact)
    if(!next||!runs.every(run=>this.original(run)))return
    const workers=runs.filter(run=>{
      const member=this.group.control.row(sid,run)?.member
      return snap.agents.some(m=>m.id===member&&m.enabled&&m.policy!=='none')
    })
    const owner=workers.length===1&&workers[0]
    if(!owner||!this.automatic(sid,binding,snap))return
    const matching=items.filter(r=>sameImpact(r,next))
    const gate=next.requires&&impactGate(next.requires,this.impactEvidence(sid,owner,snap))
    return {source:next.source,owner,target:next.impact,similar:next.similar,requires:next.requires,gate,
      conditional:matching.some(r=>r.conditional),sources:matching.map(r=>r.source)}
  }
  // A free-form continuation cannot replace a cancelled user instruction.
  // A later explicit repair/check still follows its own source and grant.
  continuationHeld(items,sid,binding,anchor,events){
    // A stop with several possible targets must also hold ordinary review
    // branches. A regression-only cancellation leaves its upstream fix alone.
    const inputs=humanInputs(events)
    for(const row of this.rows(sid,binding)){
      if(row.state!=='choose'||!['hold','cancel'].includes(row.kind)||!JSON.parse(row.choices).includes(anchor))continue
      if(this.valid(row,inputs)&&!followOf(inputs.get(row.source))?.regressionOnly)return true
    }
    const latest=items.findLast(i=>!i.regressionOnly&&['hold','cancel','repair','investigate'].includes(i.kind))
    return latest?.kind==='hold'||latest?.kind==='cancel'
  }
  decorate(payload,sid,binding,events,snap){
    const {anchor,results}=payload
    const valid=!sensitive.test(payload.request)&&results.every(r=>r.status==='done'&&r.actions.includes('relay')&&!r.reviewOf)
    const regression=results.length===1&&this.regression(sid,binding,anchor,events,results[0].run)
    if(regression){
      const member=snap.agents.find(a=>a.id===regression.tester&&a.enabled&&a.policy!=='none')
      payload.regression={source:regression.source,member:member?.name,eligible:valid&&!!member&&this.automatic(sid,binding,snap)}
    }
    const items=this.current(sid,binding,payload.anchor,events,true)
    const extras=items.filter(r=>r.source!==anchor)
    if(extras.length)payload.followups=extras
    const pending=items.find(r=>r.kind==='investigate'&&r.impact)
    const impact=pending&&this.impact(sid,binding,anchor,items,results.map(r=>r.run),snap)
    if(pending&&!regression)payload.impact={source:pending.source,target:pending.impact,similar:pending.similar,gate:impact?.gate,
      conditional:impact?.conditional??pending.conditional,eligible:eligibleImpact(impact)&&valid}
    const repair=items.findLast(r=>r.kind==='repair')
    if(repair&&!regression&&!pending){
      const {owner,tester}=this.owners(sid,results.map(r=>r.run),snap,repair.regression)
      const who=owner&&this.group.control.row(sid,owner)?.member
      const member=snap.agents.find(m=>m.id===who)
      const readOnly=!!member&&!!veto(member,'write',{})&&!!veto(member,'edit',{})
      // A legacy follow-up may request a proposed fix from its original
      // read-only author. It retains that profile. A staged local edit must
      // have a writable developer at admission and again upon review.
      const eligible=valid&&!!member&&(!this.group.review.spec(owner)?.cycle||!readOnly)&&
        this.automatic(sid,binding,snap)&&results.every(r=>this.original(r.run))
      payload.repair={source:repair.source,eligible,owner,
        ...readOnly?{readOnly:true}:{},
        ...repair.regression&&!repair.regressionCancelled?{regression:true,tester:tester?.name}:{}}
    }
    const spec=this.group.review.spec(results[0].run)
    if(spec?.cycle||payload.impact){
      // A model cannot replace an anchored continuation with a free-form relay.
      for(const result of results)result.actions=result.actions.filter(a=>a!=='relay')
      payload.leaderPlan=cyclePlan(spec?.cycle?spec:{cycle:'diagnose'},nextStep(payload))
      if(spec?.stepwise)payload.leaderPlan.next='本次为逐步验收。只汇总当前排查结果，等待用户确认后再安排后续步骤。'
      if(spec?.conditional&&!payload.impact&&!payload.repair&&results.every(r=>r.actions.includes('accept')))
        payload.leaderPlan.next='未发现影响则验收并说明依据，有影响则说明处理范围并请用户确认，禁止自行修改。'
    }else if(!payload.repair&&!payload.regression&&this.automatic(sid,binding,snap)&&
      results.some(r=>!r.actions.includes('accept')&&r.actions.some(a=>a==='retry'||a==='rework'))){
      // A failed ordinary assignment also needs a decision, even if its
      // siblings passed. Reuse the outbox's one bounded review reminder.
      payload.leaderPlan={stage:'review',title:'核对未完成分工',
        next:'逐项验收，保留已通过交付。缺证据退回原成员补齐，仅符合安全重试条件的临时失败可重试一次。'}
    }
    if(this.continuationHeld(extras,sid,binding,anchor,events)){
      payload.held=true
      for(const result of results)result.actions=result.actions.filter(a=>a==='accept'||a==='ask')
      for(const step of [payload.regression,payload.repair,payload.impact])if(step)step.eligible=false
      if(payload.leaderPlan)payload.leaderPlan.next='用户已暂停或取消后续操作，只核对已有交付。'
    }
  }
  // Same live check for the notice, admission, and the final reservation.
  reviewedImpact({sid,binding,anchor,notice,actor,snap},decisions,session){
    const source=notice.source
    if(!source?.cycle||source.repairSource||source.regressionSource||!session||!decisions.length||!decisions.every(d=>d.action==='accept'))return
    const items=this.current(sid,binding,anchor,session.snapshotEvents())
    const impact=this.impact(sid,binding,anchor,items,decisions.map(d=>d.run),snap)
    if(!impact||impact.sources.some(s=>s!==anchor&&!source.followups?.includes(s)||soloRequest(session,s))||
      veto(actor,'team_dispatch',{})||veto(actor,'group_mention',{}))return
    return impact
  }
  settleImpact(from,decisions){
    const {sid,binding,anchor}=from
    const impact=this.reviewedImpact(from,decisions,this.group.ctx.agents.get(sid)?.session)
    if(!impactReason(impact?.gate))return
    for(const source of impact.sources)need(this.db.sql(
      "UPDATE group_addenda SET state=? WHERE session=? AND binding=? AND anchor=? AND source=? AND state='pending' AND kind='investigate'",
      impact.gate,sid,binding,anchor,source).changes,stale)
  }
  repair(from,decisions){
    if(!decisions.length||!decisions.every(d=>d.action==='accept'))return
    const {sid,anchor,binding,notice,actor,snap}=from
    const session=this.group.ctx.agents.get(sid)?.session
    if(!session)return
    const events=session.snapshotEvents()
    if(!notice.source?.repairSource&&!notice.source?.regressionSource){
      const impact=this.reviewedImpact(from,decisions,session)
      if(eligibleImpact(impact))return {...impact,impact:true}
      return
    }
    const testing=notice.source.regressionSource
    const row=testing?decisions.length===1&&this.regression(sid,binding,anchor,events,decisions[0].run):
      this.current(sid,binding,anchor,events).findLast(r=>r.kind==='repair')
    if(!row||row.source!==(testing||notice.source.repairSource))return
    need(this.automatic(sid,binding,snap)&&!soloRequest(session,row.source)&&!veto(actor,'team_dispatch',{})&&!veto(actor,'group_mention',{}),stale)
    if(testing)return row
    const {owner,tester}=this.owners(sid,decisions.map(r=>r.run),snap,row.regression)
    need(owner&&decisions.every(d=>this.original(d.run))&&(!notice.source.repairRun||notice.source.repairRun===owner),stale)
    return {...row,owner,tester:row.regression?tester?.id:undefined}
  }
  started(from,source,run){
    need(this.db.sql("UPDATE group_addenda SET state='started',nextRun=? WHERE session=? AND binding=? AND source=? AND anchor=? AND state='pending'",
      run,from.sid,from.binding,source,from.anchor).changes===1,stale)
  }
  restorable(row){
    const {session:sid,binding,anchor,ordinal}=row
    if(row.kind!=='repair'||!anchor||row.nextRun||!['cancelled','held'].includes(row.state))return false
    // A replacement instruction, a stop, or an already-issued receipt may
    // never be bypassed by clicking an old card.
    return this.active(sid,binding).includes(anchor)&&!this.db.get("SELECT 1 FROM group_dispatches WHERE session=? AND binding=? AND anchor=? AND state='sent'",sid,binding,anchor)&&
      !this.db.get("SELECT 1 FROM group_addenda WHERE session=? AND binding=? AND (anchor=? OR anchor IS NULL) AND kind IN ('repair','cancel','hold') AND rowid>?",sid,binding,anchor,ordinal)
  }
  async act(p){
    const sid=field(p.session,128),binding=field(p.bindingId,128),source=field(p.source,256)
    const {session}=await this.group.room.sessions.check(sid,p.team)
    const r=this.group.current(sid,binding)
    need(r.team===p.team&&r.bindingId===binding&&p.confirmed===true&&this.group.room.sessions.current(this.group.room.sessions.binding(sid),session),stale)
    const row=this.rows(sid,binding).find(x=>x.source===source)
    const inputs=humanInputs(session.snapshotEvents())
    need(row&&this.valid(row,inputs),stale)
    if(p.op==='restore'){
      need(this.restorable(row),stale)
      this.db.sql("UPDATE group_addenda SET state='pending' WHERE session=? AND binding=? AND source=?",sid,binding,source)
    }else if(p.op==='cancelRegression'){
      need(row.state==='started'&&intentOf(row,inputs.get(source))?.regression&&this.regressionStatus(row).canCancelRegression,stale)
      need(this.db.sql("UPDATE group_addenda SET state='regression-cancelled' WHERE session=? AND binding=? AND source=? AND state='started'",
        sid,binding,source).changes===1,stale)
    }else if(p.op==='cancel'){
      need(['pending','held','choose'].includes(row.state)&&!row.note,stale)
      if(row.state==='pending'&&['question','note'].includes(row.kind)){
        // A question already included in the reviewer's notice cannot be
        // withdrawn from that notice by a stale button in another tab.
        const open=this.db.all("SELECT state FROM group_dispatches WHERE session=? AND binding=? AND anchor=? AND state IN ('pending','sent')",sid,binding,row.anchor)
        need(open.length>0&&open.every(d=>d.state==='pending'),stale)
      }
      this.db.sql("UPDATE group_addenda SET state='cancelled' WHERE session=? AND binding=? AND source=?",sid,binding,source)
    }else{
      need(p.op==='select'&&row.state==='choose'&&JSON.parse(row.choices).includes(p.anchor)&&inputs.has(p.anchor)&&
        this.active(sid,binding).includes(p.anchor)&&!this.db.get("SELECT 1 FROM group_dispatches WHERE session=? AND anchor=? AND state='sent'",sid,p.anchor),stale)
      this.db.sql("UPDATE group_addenda SET state='pending',anchor=? WHERE session=? AND binding=? AND source=?",p.anchor,sid,binding,source)
      this.attach(session,{...row,sid,anchor:p.anchor},inputs.get(source))
    }
    return {ok:true}
  }
  view(data,events){
    this.group.intents?.view(data,events)
    const {sessionId:sid,bindingId:binding}=data
    const messages=new Map(data.group.map(m=>[m.key,m]))
    const inputs=humanInputs(events)
    for(const p of data.projects)if(p.dispatchState&&p.anchor&&messages.has(p.anchor))
      messages.get(p.anchor).issueCode=hash(p.anchor).slice(0,10)
    const rows=this.rows(sid,binding)
    // Don't offer a stale target that the admission check will refuse.
    const selectable=rows.some(r=>r.state==='choose')?new Set(this.active(sid,binding)):null
    if(selectable)for(const p of data.projects)if(p.dispatchState==='sent')selectable.delete(p.anchor)
    const plans=new Map(rows.filter(r=>r.anchor&&['repair','investigate'].includes(r.kind)).map(r=>[r.anchor,r]))
    for(const p of data.projects){
      const row=plans.get(p.anchor)
      if(!row||!messages.has(p.anchor)||!p.execution||!p.dispatchState||!this.valid(row,inputs))continue
      const spec=this.group.review.spec(p.run)
      if(!spec?.cycle)continue
      const review=p.execution.leaderReview,stopped=['cancelled','held'].includes(row.state)
      const next=review?.nextRun?'已提交后续分工':review?.action==='ask'?'等待用户确认':
        stopped?'已暂停或撤销后续操作':p.status==='approval'?'等待用户审批':
        ['running','queued','recovering'].includes(p.status)?'等待成员交付':
        p.status!=='done'?'核对未完成的分工':review?.action!=='accept'?
          (p.dispatchState==='done'?'负责人未提交验收判断，请核对交付':'等待负责人验收'):
        p.dispatchState==='done'?'查看负责人汇总':'等待负责人汇总'
      const plan=p.execution.leaderPlan=cyclePlan(spec,next)
      if(!review?.nextRun&&!p.receipt?.nextRun)messages.get(p.anchor).leaderPlan={...plan,run:p.run,accepted:review?.action==='accept'}
    }
    for(const row of rows){
      const m=messages.get(row.source)
      if(!m||!this.valid(row,inputs))continue
      const note=row.note&&this.db.get('SELECT status FROM group_notes WHERE id=?',row.note)?.status
      const intent=intentOf(row,inputs.get(row.source))
      const state=row.state==='regression-cancelled'?'started':row.state
      m.followup={anchor:row.anchor,kind:row.kind,label:labels[row.kind],state,nextRun:row.nextRun,note,
        ...intent?.check?{check:true,label:'只读核查'}:{},
        ...impactFields(intent),
        ...intent?.impact&&{label:impactTitle(intent.impact,intent.similar)},
        ...['unmet','unknown'].includes(state)&&{label:impactReason(state)},
        question:intent?.question,regression:intent?.regression,regressionOnly:intent?.regressionOnly,
        ...intent?.regression?this.regressionStatus(row):{},
        restorable:this.restorable(row)||undefined,
        choices:row.state==='choose'?JSON.parse(row.choices).filter(a=>selectable.has(a)&&messages.has(a)&&!messages.get(a).deleted&&!messages.get(a).edited):undefined}
    }
  }
}
