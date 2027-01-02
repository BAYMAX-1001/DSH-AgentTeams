import {currentDeadline} from './deadline.js'
import {resumeReason} from './group-resume.js'
import {writeCheckpoint,writeIssue} from './write-proof.js'
import {need} from './notice.js'

// Replayable owner-facing diagnostics. Never store arguments, source text,
// assistant content, raw errors or identifiers supplied by a model.
const tools=new Map(Object.entries({
  read:'读取文件',read_image:'读取图片',grep:'检索内容',glob:'查找文件',write:'写入文件',edit:'编辑文件',
  bash:'运行命令',pwsh:'运行命令',web_search:'联网检索',web_fetch:'读取网页',
  group_mention:'派发分工',group_history:'读取群历史',group_read_attachment:'读取附件',
  group_knowledge:'查询知识库',group_progress:'上报进度',group_inbox:'查收消息',group_reply:'回复成员',
  group_project:'查阅代码仓库',group_status:'查看分工状态',group_plan:'更新计划',group_send:'发送协作消息',group_permissions:'检查权限',skill:'调用技能'
}))
// Only constant labels leave this function. Never copy file names, shell
// arguments, URLs, page content or tool output into a team's log.
export function publicOperation(name,args){
  if(name==='group_project'){
    if(args?.op==='locate')return '定位项目文件'
    if(args?.op==='impact')return '分析代码影响'
    if(args?.op==='read')return '读取项目文件'
  }
  if(['read','write','edit'].includes(name)&&typeof args?.file_path==='string'){
    const path=args.file_path.slice(-320)
    const target=/(?:^|[\\/])deliverables[\\/]/i.test(path)?'交付文件':
      /(?:^|[\\/])(?:tests?|__tests__|specs?)[\\/]|\.(?:spec|test)\.[\w]+$/i.test(path)?'测试文件':
      /\.(?:md|mdx|rst|pdf|docx?)$/i.test(path)?'文档':
      /\.(?:[cm]?[jt]sx?|vue|svelte|py|java|go|rs|php|rb|cs|c|cpp|h|html|css|sql)$/i.test(path)?'源码':''
    if(target)return ({read:'读取',edit:'编辑',write:'写入'})[name]+target
  }
  if(name==='bash'||name==='pwsh'){
    const cmd=typeof args?.command==='string'?args.command.trim():''
    if(cmd.length<=1024&&!/[|&;<>$`\r\n]/.test(cmd)){
      if(/^(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test|node\s+--test|pytest|python(?:3)?\s+-m\s+(?:pytest|unittest)|go\s+test|cargo\s+test|dotnet\s+test)(?:\s|$)/i.test(cmd))return '运行测试'
      if(/^(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?build|dotnet\s+build|go\s+build|cargo\s+build)(?:\s|$)/i.test(cmd))return '构建项目'
      if(/^git\s+(diff|status|show|log)(?:\s|$)/i.test(cmd))return '检查 Git 记录'
    }
  }
  return tools.get(name)||(/^browser[_-]/.test(name)?'浏览器操作':'调用工具')
}
const reporting=new Set(['group_status','group_permissions','group_inbox','group_progress'])
export const publicToolName=name=>tools.has(name)?name:/^browser[_-]/.test(name)?'browser':'other'
// Only add a hint when the name alone doesn't distinguish the operation.
// The receipt authorizes a count of calls, never a count of distinct files
// or a claim that a test passed or that a change survived later writes.
const hints=new Map([['读取项目文件','read'],['运行测试','verify'],['构建项目','build'],['检查 Git 记录','query']])
export const operationHint=label=>hints.get(label)
const categories=new Map([
  ['read','读取'],['write','修改操作'],['query','查询'],['verify','验证命令'],['build','构建命令'],
  ['command','命令'],['browser','浏览器操作'],['collab','协作']
])
function category(name,hint){
  if(categories.has(hint))return hint
  if(['read','read_image','group_read_attachment','web_fetch'].includes(name))return 'read'
  if(['write','edit'].includes(name))return 'write'
  if(['group_knowledge','group_project','group_history','grep','glob','web_search'].includes(name))return 'query'
  if(['bash','pwsh'].includes(name))return 'command'
  if(['group_mention','group_send','group_reply','group_plan'].includes(name))return 'collab'
  if(/^browser[_-]/.test(name))return 'browser'
}
// One grouped ledger read across all attempts, including receipts persisted
// just before a crash. Never reconstruct totals from the clipped event list.
function operationViews(db,sid,team){
  const runs=new Map()
  for(const row of db.all(`SELECT e.run,e.name,h.kind,e.state,count(*) n,max(e.ended) at
    FROM team_session_runs r JOIN workspace_tool_events e ON e.run=r.run AND e.agent=r.member
    JOIN group_deliveries d ON d.run=e.run AND d.request=e.request AND d.accepted IS NOT NULL
    JOIN links l ON l.thread=r.thread AND l.agent=r.member AND l.session=d.branch
    LEFT JOIN workspace_operation_hints h ON h.event=e.id
    WHERE r.session=? AND r.team=? AND e.state IN ('done','failed','denied') AND e.ended>=e.started
    GROUP BY e.run,e.name,h.kind,e.state ORDER BY at,max(e.id)`,sid,team)){
    const kind=category(row.name,row.kind)
    if(!kind)continue
    if(!runs.has(row.run))runs.set(row.run,{counts:new Map(),lastEffectiveAt:null,lastReceiptAt:null})
    const totals=runs.get(row.run)
    if(!totals.counts.has(kind))totals.counts.set(kind,{kind,label:categories.get(kind),done:0,failed:0,denied:0})
    totals.counts.get(kind)[row.state]+=row.n
    totals.lastReceiptAt=Math.max(totals.lastReceiptAt||0,row.at)
    if(row.state==='done'){
      totals.lastEffectiveAt=row.at
      totals.lastOperation=categories.get(kind)
    }
  }
  for(const [run,{counts,lastEffectiveAt,lastReceiptAt,lastOperation}] of runs)
    runs.set(run,{operations:[...categories.keys()].filter(k=>counts.has(k)).map(k=>counts.get(k)),lastEffectiveAt,lastReceiptAt,lastOperation})
  return runs
}
const reasons={idle:'无进展超时',total:'分工总时限已到',step:'单步超时'}
const blockers={
  disabled:'团队或成员已关闭重试。请先核对原会话和已有成果。',
  exhausted:'自动续跑次数已用完。请核对原会话，只安排剩余工作。',
  total:'分工总时限已到。请核对已有交付，再安排剩余工作。',
  approval:'仍有审批待处理。请查看原审批卡。',
  held:'分工已暂停或停止。请在原任务核对执行状态。',
  scope:'该分工不适用原会话续跑。请回到所属任务查看安排。',
  identity:'成员、授权或会话无法确认。请检查当前团队配置和原分支。',
  input:'原任务内容需要人工核对。请检查原问题和验收要求。',
  handoff:'已有补充、交接或关联分工。请核对最新要求和成员进度。',
  receipt:'缺少匹配的接单回执。请打开原会话，确认是否已执行。',
  unconfirmed:'有工具缺少成功回执，请先核对结果，避免重复执行。',
  sideEffects:'已有非只读操作。请核对写入、命令或外发结果，避免重复执行。',
  readChanged:'文件版本待核对。请比对原会话的读取记录和当前文件。',
  evidence:'无法确认安全的续跑条件。请检查原会话的结束原因和工具回执。'
}
const interruptions=new Map([
  ['writer_required','必改文件待核对'],['merge_business','合并业务待核对'],
  ['permission','当前成员、模型授权或预算已变更'],['auth','模型授权失败'],['quota','模型额度不足'],
  ['aborted','原请求被中止'],['INTERRUPTED','服务重启，原请求已中断']
])
function recoveryInfo(log,e){
  const c=log.checkpoint,code=e.interruption
  c.reason=reasons[log.expired]||interruptions.get(code)||resumeReason(code)||
    (c.blocked==='readChanged'?'已读文件版本无法确认':c.blocked==='identity'?'成员或授权已变化':'执行中断，未取得完整回执')
  // The owner sees only a fixed category, never exception text or a model's
  // claim that it completed a step. The latest tool receipt outranks a later
  // stream or partial model message.
  if(c.writes?.drifted)c.next='核对变动文件与已有交付，确认保留的版本后再决定剩余工作。'
  else if(code==='writer_required')c.next='在原会话核对必改文件的写入和当前版本，只补齐漏项。'
  else if(code==='merge_business')c.next='重新读取合并文件，按验收条件核对并修正。'
  else if(c.blocked==='sideEffects'||c.blocked==='unconfirmed')c.next='先核对原会话中的工具结果，避免重复执行。'
  else if(code==='auth'||code==='quota'||code==='permission')c.next='核对成员的模型授权、可用额度和团队预算。'
  else if(c.blocked==='approval')c.next='处理原审批请求后再继续。'
  else if(c.blocked==='held')c.next='核对用户暂停或停止请求。'
  else if(c.blocked==='readChanged')c.next='先核对已读文件的新版本和受影响的结论。'
  else if(code==='NETWORK'||code==='STREAM_CLOSED'||code==='SERVER')c.next='检查模型服务连接，核对已完成操作后只安排剩余工作。'
  else if(code==='RATE_LIMIT')c.next='等待模型限流解除后按需安排剩余工作。'
  else c.next='核对原分支的最后成功记录和交付，只安排剩余工作。'
}
function savedWrites(db,run,checked){
  const saved=writeCheckpoint(db,run)
  if(!saved.changed&&!saved.unchanged&&!saved.unconfirmed)return
  // Never persist auxiliary tool fields, paths or arguments. Only pair
  // a point-in-time attestation with the matching terminal ledger totals.
  if(checked&&['changed','unchanged','unconfirmed'].every(k=>checked[k]===saved[k])&&
    Number.isSafeInteger(checked.checked)&&checked.checked>0&&checked.checked<=saved.changed+saved.unchanged&&
    Number.isSafeInteger(checked.drifted)&&checked.drifted>=0&&checked.drifted<=checked.checked){
    if(checked.shared===true)saved.shared=true
    saved.checked=checked.checked
    saved.drifted=checked.drifted
    saved.verified=checked.verified===true&&!saved.drifted&&!saved.unconfirmed
  }
  return saved
}
const terminal=new Set(['finished','failed','cancelled'])
const cap=64
const pageSize=50
const pendingEvents=Symbol('pendingEvents')
const traces=new WeakMap()
const asTime=(n,fallback)=>Number.isSafeInteger(n)&&n>0?n:fallback
const timeLabel=n=>n>=60000?Math.floor(n/60000)+' 分 '+Math.floor(n/1000%60)+' 秒':Math.floor(n/1000)+' 秒'
// Only the public event fields cross the history boundary. In particular,
// never copy the live tool map, request IDs or checkpoint into a page.
function publicEvent({at,label,detail,level,attempt,elapsedMs}){
  return {at,label,detail,level,attempt,...Number.isSafeInteger(elapsedMs)&&elapsedMs>=0&&{elapsedMs}}
}
function append(log,at,label,detail='',level='info'){
  // Sequence numbers survive clipping and distinguish equal timestamps.
  // A legacy, already clipped prefix remains unknown.
  const seq=(log.history?.total??log.events.length)+1
  log.events.push({at,label,detail,level,attempt:log.attempt,seq})
  if(log.events.length>cap){
    // Short runs need no second copy. At first overflow seed the archive
    // before clipping. A pre-upgrade gap stays visible across every retry.
    if(!log.history){
      log.history={total:log.events.length,truncated:!!log.truncated}
      log[pendingEvents]=log.events.slice()
    }else{
      log.history.total++
      log[pendingEvents]??=[]
      log[pendingEvents].push(log.events.at(-1))
    }
    // Retain prior attempt boundaries ahead of routine intermediate activity.
    const drop=log.events.findIndex((e,i)=>i>0&&e.level==='info'&&!['开始计时','已核对检查点'].includes(e.label))
    log.events.splice(drop>0&&drop<cap?drop:1,1)
    log.truncated=true
  }
}
function activity(log,at,label,detail='',progress=false,success=false){
  if(log.expired||log.end)return
  if(progress)log.lastProgressAt=at
  if(success){
    log.lastSuccess=detail||label
    log.lastSuccessAt=at
  }
  log.waitingSince=at
  log.waiting=label
  append(log,at,label,detail)
}
function pending(log){
  const list=Object.values(log.tools)
  if(list.length)return [...new Set(list)].join('、')+' 尚无完成回执'
  return log.waiting||'尚未收到成员接单回执'
}
function activityView(log,execution,receipts,report){
  const operations=Object.entries(log.tools)
  const live=!log.end&&!log.expired&&['running','recovering'].includes(execution.status)&&
    !execution.delivered&&!execution.approval&&!['stopping','stopped','paused','replaced'].includes(execution.state)
  const waiting=execution.waitingFor?.length||execution.llmRetry?.current
  const action=!live?null:waiting?execution.reason||execution.label:operations.length?
    '正在'+[...new Set(operations.map(([,label])=>label))].slice(0,3).join('、')+(operations.length>1?'（并行 '+operations.length+' 项）':''):
    log.waiting||'等待成员接单'
  const since=live&&!waiting&&(operations.length?log.toolStarts?.[operations[0][0]]:log.waitingSince||log.startedAt)
  const lastSignalAt=live&&!waiting&&Math.max(log.lastProgressAt||0,log.waitingSince||0,log.startedAt||0)
  const a={action,since:since||null,lastSignalAt:lastSignalAt||null,steps:log.steps||0,recent:log.recent||[],
    operations:receipts?.operations||[],lastEffectiveAt:receipts?.lastEffectiveAt||null,
    ...receipts?.lastOperation&&{lastOperation:receipts.lastOperation},
    lastReceiptAt:receipts?.lastReceiptAt||null,lastReportAt:report?.time||null,failureStreak:log.failureStreak||0}
  if(!live)return a
  const can=op=>execution.actions?.includes(op)
  const from=Math.max(log.startedAt,a.lastEffectiveAt||0)
  // Phase is based on observed activity only. Long waits are a prompt to
  // inspect; only an explicit report can mark the member as blocked.
  const retry=execution.llmRetry?.current
  if(retry||!waiting&&!operations.length&&/重试/.test(action)){
    a.phase='请求重试'
    a.next='等待模型服务返回本次重试结果。'
  }else if(waiting){
    a.phase='等待依赖'
    a.next='收到关联分工回复后继续。'
  }else if(operations.length){
    a.phase='工具执行'
    a.next='等待工具回执，尚未确认操作结果。'
  }else if(action==='等待模型响应'){
    a.phase='等待模型'
    a.next='等待模型返回首段内容或工具请求。'
  }else if(action==='模型正在生成'){
    a.phase='模型生成'
    a.next='等待模型提交回复或工具请求。'
  }
  if(['请求重试','工具执行','等待依赖'].includes(a.phase))a.headline=a.phase+' · '+action
  if(!waiting&&Date.now()-from>=90000)a.stalledSince=from
  if(report?.blocker){
    a.blocked=true
    a.phase='成员汇报受阻'
    a.notice='成员汇报受阻'
    a.advice=can('supplement')?'请核对阻塞原因，用「补充要求」提供所需信息。':'请核对成员汇报中的阻塞原因。'
  }else if(a.failureStreak>=2){
    a.notice='连续 '+a.failureStreak+' 次操作未成功'
    a.advice=(a.recent.at(-1)?.state==='denied'?'请检查成员权限。':'请查看执行日志，核对失败的操作。')+
      (can('pause')?'可先「暂停后续」，避免重复执行。':'')
  }else if(a.stalledSince){
    a.notice='长时间未收到有效操作回执'
    a.advice='请查看执行日志，核对模型或工具是否仍在运行。'+(can('supplement')?'需要调整时可「补充要求」。':'')
  }
  return a
}
function display(log,execution,receipts,report){
  const {attempt,startedAt,deadlineAt,lastSuccess,events,truncated}=log
  // The host's idle clock can renew on a real stream delta. A stream or
  // progress message alone is never evidence of a completed operation.
  const lastProgressAt=receipts?.lastEffectiveAt||null
  const out={attempt,startedAt,lastProgressAt,deadlineAt,lastSuccess,events,truncated,
    ...log.waitsClipped&&{waitsClipped:true},
    ...execution.task!==null&&log.declarationWaits?.length&&{declarationWaits:log.declarationWaits},
    ...execution.task!==null&&log.fileWaits?.length&&{
      fileWaits:log.fileWaits.map(({from,to})=>({from,to}))},
    level:'info',title:'执行日志',detail:pending(log),advice:'',
    autoExtensions:log.autoExtensions||0,manualMinutes:log.manualMinutes||0}
  if(execution.task!==null)out.activity=activityView(log,execution,receipts,report)
  if(log.checkpoint)out.checkpoint={...log.checkpoint,lastSuccessAt:log.lastSuccessAt,
    phase:log.end==='finished'?'已收到交付':log.atTimeout||pending(log)}
  if(execution.delivered||log.end==='finished'){
    const recovered=log.retried
    return {...out,level:recovered?'recovered':'info',title:recovered?'续跑已恢复':'已完成',
      detail:log.collected?'已从原会话取回交付，没有再次发出请求。':'已收到成员交付。'}
  }
  if(log.end==='cancelled'||['stopped','replaced'].includes(execution.state))
    return {...out,title:'已停止原分工',detail:'请核对停止前已执行的操作。'}
  if((log.end==='failed'||log.expired)&&(log.unconfirmed||log.risky||Object.keys(log.tools||{}).length))
    out.checkResults=true
  const blocked=log.checkpoint?.blocked
  const advice=blocked&&Object.hasOwn(blockers,blocked)?'未自动续跑。'+blockers[blocked]:''
  if(log.expired){
    const title=reasons[log.expired]||'已超时'
    const detail='超时前记录为「'+log.atTimeout+'」。'+
      (lastProgressAt?'距上次操作成功 '+timeLabel(Math.max(0,log.expiredAt-lastProgressAt))+'。':'')
    return {...out,level:'danger',title,detail,advice:advice||(log.end==='failed'?
      (log.unconfirmed?'未自动续跑。有工具缺少成功回执，请先核对结果，避免重复执行。':
       log.risky?'未自动续跑。已有写入、命令或外部操作，请先核对结果，避免重复执行。':
       '未自动续跑。请检查原会话、剩余时限和重试次数，再决定是否重试或改派。'):
      '已请求中止，正在核对执行回执。请勿重复提交。')}
  }
  if(log.end==='failed'||['failed','interrupted'].includes(execution.state))
    return {...out,level:'danger',title:execution.label||'执行中断',detail:execution.reason||out.detail,advice:advice||'请先核对原会话中的执行结果。'}
  if(execution.approval)return {...out,level:'warning',title:execution.approval,detail:'请查看原审批请求。'}
  if(log.warning){
    return {...out,level:'warning',title:log.warning===90?'即将达到时限':'执行较久',
      advice:'已达到当前时限的 '+log.warning+'%。暂无回执不代表操作已失败。'}
  }
  if(log.resuming)return {...out,title:'自动续跑中',advice:'原会话正在继续处理，请勿重复派发。'}
  return out
}

// The tool hook also handles work outside native group sessions. Correlate
// both IDs and the open attempt before allowing a sample to affect its clock.
export function recordTool(db,row,state,at){
  try{traces.get(db)?.tool(row,state,at)}catch{} // diagnostics cannot fail tools
}

// No stage log exists before admission. Keep bounded, process-local
// timings only, never a dispatch ticket or a claim. Adopt them on start.
export function observeDeclaration(db,run,code){
  try{
    const trace=traces.get(db)
    if(!trace)return
    if(code==='cancel'){trace.declarations?.delete(run);return}
    const pending=trace.declarations??=new Map()
    let waits=pending.get(run)
    if(!waits){
      if(!code)return
      if(pending.size>=512)pending.delete(pending.keys().next().value)
      pending.set(run,waits=[])
    }
    const last=waits.at(-1),now=Date.now()
    if(last&&last.to==null){
      if(last.code===code)return
      last.to=Math.max(last.from,now)
    }
    if(code){
      if(waits.length>=cap)waits.shift()
      waits.push({code,from:now})
    }
  }catch{/* Queue diagnostics must never affect admission. */}
}

// One interval per blocked native operation, not one per wake-up. This
// observer never acquires a writer claim, extends a deadline or grants a retry.
export function observeFileWait(db,run,request){
  if(!run||!request)return
  try{
    const trace=traces.get(db),log=trace?.read(run,request)
    if(!log||log.end||log.expired)return
    const waits=log.fileWaits??=[]
    const id=(waits.at(-1)?.id||0)+1
    waits.push({id,from:Date.now()})
    if(waits.length>cap){waits.shift();log.waitsClipped=true}
    trace.save(run,request,log)
    return ()=>{
      try{
        if(traces.get(db)!==trace)return
        const current=trace.read(run,request)
        const interval=current?.fileWaits?.find(w=>w.id===id)
        if(!interval||interval.to!=null||current.end||current.expired)return
        interval.to=Math.max(interval.from,Date.now())
        trace.save(run,request,current)
      }catch{/* An optional timing sample cannot change the outcome of a write. */}
    }
  }catch{/* The task or its execution log may already have closed. */}
}

export class ExecutionLog{
  constructor(db,progress){
    this.db=db
    this.progress=progress
    db.db.exec(`CREATE TABLE IF NOT EXISTS group_execution_logs(
      run TEXT PRIMARY KEY REFERENCES team_session_runs(run) ON DELETE CASCADE,
      request TEXT NOT NULL, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS group_execution_events(
        run TEXT NOT NULL REFERENCES group_execution_logs(run) ON DELETE CASCADE,
        seq INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(run,seq)) WITHOUT ROWID`)
    traces.set(db,this)
  }
  close(){if(traces.get(this.db)===this)traces.delete(this.db)}
  interrupted(run,blocked){
    const row=this.db.get('SELECT request FROM group_execution_logs WHERE run=?',run)
    if(row)this.deadline({run,request:row.request,kind:'failed',blocked,interruption:'INTERRUPTED'})
  }
  read(run,request){
    const row=this.db.get('SELECT request,data FROM group_execution_logs WHERE run=?',run)
    if(row&&(!request||row.request===request))return JSON.parse(row.data)
  }
  recheckWrites(run,request,checked,issue){
    const log=this.read(run,request),c=log?.checkpoint
    if(log?.end!=='failed'||log.unconfirmed||!c||c.writes?.drifted)return
    const writes=savedWrites(this.db,run,checked)
    if(!writes||writes.unconfirmed)return
    c.writes=writes
    c.writeIssue=writeIssue(writes,issue)
    c.recheckedAt=Date.now()
    c.revision=(c.revision||0)+1
    if(writes.drifted)c.next='核对变动文件与已有交付，确认保留的版本后再决定剩余工作。'
    this.save(run,request,log)
    return {verified:writes.verified,checked:writes.checked,reason:c.writeIssue}
  }
  save(run,request,log){
    const saveLog=()=>this.db.sql(`INSERT INTO group_execution_logs VALUES(?,?,?)
      ON CONFLICT(run) DO UPDATE SET request=excluded.request,data=excluded.data`,run,request,JSON.stringify(log))
    const events=log[pendingEvents]
    if(!events)return saveLog()
    // Some hooks already run in a transaction and catch diagnostic errors.
    // Commit the cursor and its events together even inside those hooks.
    this.db.db.exec('SAVEPOINT execution_history')
    try{
      saveLog()
      this.db.sql(`INSERT INTO group_execution_events(run,seq,data)
        SELECT ?,?+key,value FROM json_each(?)`,run,log.history.total-events.length+1,JSON.stringify(events.map(publicEvent)))
      this.db.db.exec('RELEASE execution_history')
      delete log[pendingEvents]
    }catch(error){
      this.db.db.exec('ROLLBACK TO execution_history; RELEASE execution_history')
      throw error
    }
  }
  page(run,before){
    const log=this.read(run),history=log?.history
    const total=history?.total??log?.events?.length??0
    need(before==null||Number.isSafeInteger(before)&&before>=2&&before<=total,'执行日志位置已变化，请刷新后重试。')
    // An exclusive per-run sequence cursor survives equal timestamps, new
    // arrivals, a restart, and the transition from inline to archived rows.
    const end=before==null?total:before-1,start=Math.max(0,end-pageSize)
    const events=history?this.db.all(`SELECT data FROM group_execution_events
      WHERE run=? AND seq>? AND seq<=? ORDER BY seq DESC LIMIT ?`,run,start,end,pageSize)
      .map(row=>publicEvent(JSON.parse(row.data))):(log?.events||[]).slice(start,end).reverse().map(publicEvent)
    need(events.length===end-start,'部分执行日志不可用，请刷新后重试。')
    return {events,before:start?start+1:null,total,truncated:!!(history?.truncated??log?.truncated)}
  }
  views(sid,team,bindingId){
    const receipts=operationViews(this.db,sid,team)
    const entries=new Map(this.db.all(`SELECT r.run,l.request,l.data FROM team_session_runs r
      JOIN group_execution_logs l ON l.run=r.run WHERE r.session=? AND r.team=?`,sid,team)
      .map(row=>[row.run,row]))
    return (execution,report)=>{
      const row=entries.get(execution.run)
      if(!row&&execution.task!==null&&execution.status==='running'){
        const queued=this.declarations?.get(execution.run)
        if(queued?.length)execution.declarationWaits=queued.map(w=>({...w}))
      }
      if(row)try{
        const log=JSON.parse(row.data),clock=currentDeadline(row.run,row.request)
        if(clock&&!log.end&&!log.expired)log.deadlineAt=clock.deadline
        execution.monitor=display(log,execution,receipts.get(row.run),report)
        if(bindingId&&clock&&clock.deadline>Date.now()&&!log.end&&!log.expired&&execution.status==='running'&&
          !['stopping','stopped','replaced'].includes(execution.state)){
          execution.monitor.extension={session:sid,bindingId,team,run:row.run,request:row.request,revision:clock.revision}
        }
      }catch{}
    }
  }
  deadline(e){
    const {run,request,kind,reason}=e
    if(!run||!request)return
    const at=asTime(e.ts,Date.now())
    let log=this.read(run,kind==='start'?null:request)
    if(kind==='start'){
      const stage=this.db.get(`SELECT 1 FROM stages s JOIN team_session_runs r ON r.run=s.run AND r.member=s.agent
        WHERE s.run=? AND s.request=? AND s.state='running'`,run,request)
      if(!stage||log&&this.read(run,request))return
      // Never join an unfinished wait across attempts or a process restart.
      const closed=log?.fileWaits?.filter(w=>w.to!=null)
      const declarations=log?.declarationWaits||this.declarations?.get(run)?.filter(w=>w.to!=null)
      this.declarations?.delete(run)
      log={...declarations?.length&&{declarationWaits:declarations},
        ...closed?.length&&{fileWaits:closed},
        ...(log?.waitsClipped||closed?.length<log?.fileWaits?.length)&&{waitsClipped:true},
        events:log?.events||[],truncated:!!log?.truncated,history:log?.history,attempt:e.attempt,tools:{},
        startedAt:asTime(e.attemptStarted,at),deadlineAt:asTime(e.deadline,null),lastProgressAt:null,
        lastSuccess:log?.lastSuccess||null,lastSuccessAt:log?.lastSuccessAt,
        checkpoint:{completedTools:log?.checkpoint?.completedTools||0,verified:log?.checkpoint?.verified,
          completed:log?.checkpoint?.completed,at:log?.checkpoint?.at,
          remaining:Number.isInteger(e.retryLimit)?Math.max(0,e.retryLimit-e.attempt+1):null},
        retried:!!log?.retried,hardUntil:log?.hardUntil||0}
      append(log,at,'开始计时','单步 '+e.timeout+' 秒'+(e.idleTimeout?' · 无进展 '+e.idleTimeout+' 秒':'')+
        (e.totalTimeout?' · 总时限 '+e.totalTimeout+' 秒':''))
    }else{
      if(!log||log.end)return
      log.checkpoint??={remaining:null}
      // A crash can separate the tool receipt from its optional log hook.
      // Reconcile with the ledger at boundaries, never per streamed token.
      if(terminal.has(kind)||kind==='checkpoint'||kind==='inspecting')
        log.checkpoint.completedTools=this.db.get("SELECT count(*) n FROM workspace_tool_events WHERE run=? AND state='done'",run).n
      if(e.deadline)log.deadlineAt=e.deadline
      if(e.lastProgress>log.startedAt)log.lastProgressAt=Math.max(log.lastProgressAt||0,e.lastProgress)
      if(terminal.has(kind)){
        log.end=kind
        if(e.sideEffects)log.risky=true
        if(e.unconfirmed)log.unconfirmed=true
        if(kind==='failed'){
          const blocked=log.unconfirmed?'unconfirmed':log.risky?'sideEffects':e.blocked
          log.checkpoint.blocked=Object.hasOwn(blockers,blocked)?blocked:'evidence'
          try{
            log.checkpoint.writes=savedWrites(this.db,run,e.writes)
            log.checkpoint.writeIssue=writeIssue(log.checkpoint.writes,e.writes?.issue)
          }catch{/* An old ledger may predate file proofs. */}
          recoveryInfo(log,e)
        }
        if(e.collected)log.collected=true
        append(log,at,{finished:'收到交付',failed:'执行结束，未完成',cancelled:'本次已停止'}[kind],
          kind==='failed'?'未自动续跑。'+blockers[log.checkpoint.blocked]:e.collected?'已取回原会话交付，没有重发。':'',kind==='failed'?'danger':'info')
      }else if(kind==='inspecting'){
        append(log,at,'服务恢复','正在原会话只读核对上次请求。')
      }else if(kind==='checkpoint'){
        const reason=resumeReason(e.reason)
        if(!reason||!Number.isSafeInteger(e.steps)||!Number.isSafeInteger(e.reads))return
        const reports=Number.isSafeInteger(e.reports)&&e.reports>0?e.reports:0
        log.checkpoint.verified={at,reason,steps:e.steps,reads:e.reads,...reports&&{reports}}
        append(log,at,'已核对检查点',reason+' · 本轮 '+e.steps+' 步 · '+e.reads+' 次只读操作'+(reports?' · '+reports+' 次进度上报':''))
      }else if(kind==='resuming'){
        log.retried=log.resuming=true
        append(log,at,'自动续跑','沿用原成员会话，重新核对任务授权。','warning')
      }else if(kind==='warning75'||kind==='warning90'){
        const pct=kind==='warning75'?75:90
        if(log.warning>=pct||log.expired)return
        log.warning=pct
        append(log,at,'达到时限的 '+pct+'%',pending(log),'warning')
      }else if(kind==='renewed'){
        log.warning=0
      }else if(kind==='extended'){
        log.autoExtensions=(log.autoExtensions||0)+1
        log.warning=0
        append(log,at,'已延长单步时限',e.totalTimeout?'最近确认有新进展，仍受总时限约束。':'近期有新进展，默认单步最多自动延长两次。')
      }else if(kind==='manualExtension'){
        log.manualMinutes=(log.manualMinutes||0)+e.minutes
        log.warning=0
        log.hardUntil=e.hardUntil
        append(log,at,'用户延长时限','本次增加 '+e.minutes+' 分钟，原分工继续执行。')
      }else if(kind==='expired'&&!log.expired){
        log.expired=Object.hasOwn(reasons,reason)?reason:'step'
        log.expiredAt=at
        log.atTimeout=pending(log)
        append(log,at,reasons[log.expired],log.atTimeout+'。已请求中止。','danger')
      }else return
    }
    this.save(run,request,log)
  }
  tool(row,state,at){
    const {run,request,name,id}=row
    const useful=state==='done'&&!!category(name)
    if(useful)this.progress(run,request,at)
    const log=this.read(run,request)
    if(!log||log.end||log.expired)return
    const label=row.label||publicOperation(name)
    log.toolStarts??={}
    if(state==='running'){
      log.tools[id]=label
      log.toolStarts[id]=at
      if(['write','edit','pwsh','bash','group_send','group_reply'].includes(name))log.risky=true
      activity(log,at,'开始操作',label)
    }else{
      const started=log.toolStarts[id]
      delete log.tools[id]
      delete log.toolStarts[id]
      if(!reporting.has(name)){
        const recent=log.recent??=[],last=recent.at(-1)
        if(category(name)&&state!=='unconfirmed')log.failureStreak=state==='done'?0:(log.failureStreak||0)+1
        if(last?.label===label&&last.state===state){last.count++;last.at=at}
        else recent.push({label,state,at,count:1})
        if(recent.length>5)recent.shift()
      }
      if(state==='denied')activity(log,at,'未获授权',label)
      else if(state==='done'){
        if(log.checkpoint){
          log.checkpoint.completedTools=(log.checkpoint.completedTools||0)+1
          if(useful)Object.assign(log.checkpoint,{completed:label,at})
        }
        activity(log,at,'操作完成',label,useful,useful)
        log.waiting='上一步操作已完成，等待下一步'
      }else activity(log,at,state==='unconfirmed'?'回执待核对':'操作未成功',label)
      if(started&&at>=started)log.events.at(-1).elapsedMs=at-started
    }
    this.save(run,request,log)
  }
  event(active,type,at){
    const {run,request}=active
    const labels={
      'user/message':'成员已接单','step/start':'准备下一步','request/header':'等待模型响应',
      'request/context':'等待模型响应','stream/start':'等待模型响应','assistant/message':'模型已响应','compaction/start':'正在整理历史',
      'compaction/end':'历史整理完成','compaction/failed':'历史整理失败','llm/retry':'等待模型重试','llm/retry-started':'正在重试模型请求',
      'stream':'模型正在生成','turn/end':'当前回合结束'}
    if(!Object.hasOwn(labels,type))return
    const label=labels[type],progress=['assistant/message','compaction/end','stream'].includes(type)
    if(progress)this.progress(run,request,at)
    const log=this.read(run,request)
    if(!log||log.end||log.expired)return
    if(type==='step/start')log.steps=(log.steps||0)+1
    if(type==='turn/end'){
      // Closing a cancelled turn is not evidence that its pending tool
      // succeeded. Keep the last known waiting phase for a timeout report.
      append(log,at,label)
    }else if(log.waiting===label){
      if(!progress&&type!=='step/start')return
      if(progress)log.lastProgressAt=at
    }else activity(log,at,label,'',progress)
    this.save(run,request,log)
  }
  stream(active,frame){
    if(!active||!frame)return
    if(frame.type==='start'){
      active.streamId=frame.attemptId
      active.index=-1
      active.sampleAt=0
      // DSH can reuse a request header across steps. Each stream still starts independently.
      this.event(active,'stream/start',Date.now())
      return
    }
    if(active.streamId!==frame.attemptId||frame.type!=='chunk'||!(frame.index>active.index))return
    active.index=frame.index
    const chunk=frame.chunk
    if(!(chunk?.type==='tool-call-delta'?chunk.argumentsDelta:
      (chunk?.type==='text-delta'||chunk?.type==='reasoning-delta')&&chunk.text))return
    const now=Date.now()
    // Observe real deltas in memory, never write their text or one row per token.
    if(now-active.sampleAt<10000){this.progress(active.run,active.request,now);return}
    active.sampleAt=now
    this.event(active,'stream',now)
  }
}
