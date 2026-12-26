import {field,need} from './store.js'

// Member-supplied milestones describe only this run. They do not complete
// workflow nodes, satisfy acceptance criteria or authorize another operation.
const states=['done','active','next','blocked']
export const progressFields={
  text:{type:'string',maxLength:400,description:'已核实的进展、下一步或等待原因'},
  steps:{type:'array',maxItems:16,description:'本分工截至当前的完整步骤，可随实际结果增删调整。按执行顺序填写，未开展的用 next。',
    items:{type:'object',additionalProperties:false,required:['title','state'],properties:{
      title:{type:'string',maxLength:80},state:{type:'string',enum:states},
      note:{type:'string',maxLength:100,description:'可选的公开成果或影响说明'}
    }}},
  blocker:{type:'string',maxLength:160,description:'当前阻塞原因及需要的条件，已解决则省略'}
}
export const progressGuide='多步或耗时任务在关键结果、阶段切换或阻塞时用 group_progress。text 简述已核实的成果和下一步。可用 steps 逐项报 title 和 state（done 已做、active 当前、next 后续、blocked 受阻），每次提交更新后的完整步骤。受阻说明 blocker，解除后省略。仅在内容变化时汇报，短时间内的变化请合并，不要轮询或发送心跳。简单任务直接交付。勿发思考过程、原始日志或敏感信息。'

// Keep the original four-column table and its message IDs intact on upgrade.
export function initProgress(db){
  db.db.exec('CREATE TABLE IF NOT EXISTS group_progress_details('+
    'run TEXT NOT NULL, request TEXT NOT NULL, details TEXT NOT NULL, PRIMARY KEY(run,request),'+
    'FOREIGN KEY(run,request) REFERENCES group_progress(run,request) ON DELETE CASCADE)')
  // A merged call has its own ID and receipt time, but never a second copy
  // of the message. Marks and deletion always belong to the original row.
  db.db.exec(`CREATE INDEX IF NOT EXISTS group_progress_time ON group_progress(run,ts);
    CREATE TABLE IF NOT EXISTS group_progress_merged(
      run TEXT NOT NULL,request TEXT NOT NULL,source TEXT NOT NULL,ts INTEGER NOT NULL,PRIMARY KEY(run,request),
      FOREIGN KEY(run,source) REFERENCES group_progress(run,request) ON DELETE CASCADE);
    CREATE VIEW IF NOT EXISTS group_progress_receipts AS
      SELECT run,request,request AS source,ts FROM group_progress
      UNION ALL SELECT run,request,source,ts FROM group_progress_merged`)
}
const privateData=/(?:[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]|<\/?(?:think|thinking|analysis|reasoning)\b|(?:token|password|passwd|cookie|credential|authorization|api[_ -]?key|secret|密码|密钥|私钥|令牌|验证码|口令|凭据)["']?\s*[:=]|bearer\s+\S+|\b(?:sk-|github_pat_|ghp_)[\w-]{8,}|-----BEGIN [\w ]*PRIVATE KEY|https?:\/\/\S+|[a-z]:[\\/]|\/(?:home|Users)\/)/iu
function summary(value,max){
  const s=field(value,max)
  need(!privateData.test(s.normalize('NFKC')),'请仅汇报可公开的进展，去除敏感信息和原始日志。')
  return s
}
function detailsOf(args){
  const result={}
  if(args.steps!==undefined){
    need(Array.isArray(args.steps)&&args.steps.length<=16,'每次最多汇报 16 项步骤。')
    if(args.steps.length)result.steps=args.steps.map(item=>{
      need(item&&states.includes(item.state),'请选择有效的步骤状态。')
      const step={title:summary(item.title,80),state:item.state}
      if(item.note!=null&&item.note!=='')step.note=summary(item.note,100)
      return step
    })
  }
  const blocked=result.steps?.find(s=>s.state==='blocked')
  if(args.blocker!=null&&args.blocker!=='')result.blocker=summary(args.blocker,160)
  else if(blocked)result.blocker=blocked.note||blocked.title
  return result
}
export function reportProgress(db,run,request,args){
  const text=summary(args.text,400),details=JSON.stringify(detailsOf(args))
  const same=row=>row?.body===text&&(row.details||'{}')===details
  const sent='已发送到当前群聊',merged='内容未变化，已合并到上次汇报。请在有新进展时再更新。'
  return db.tx(()=>{
    const prior=db.get(`SELECT c.source,p.body,d.details FROM group_progress_receipts c
      JOIN group_progress p ON p.run=c.run AND p.request=c.source
      LEFT JOIN group_progress_details d ON d.run=p.run AND d.request=p.request
      WHERE c.run=? AND c.request=?`,run,request)
    if(prior){
      need(same(prior),'重复请求内容不一致')
      return prior.source===request?sent:merged
    }
    const now=Date.now()
    const latest=db.get(`SELECT p.request,p.body,d.details FROM group_progress p
      LEFT JOIN group_progress_details d ON d.run=p.run AND d.request=p.request
      WHERE p.run=? ORDER BY p.ts DESC,p.rowid DESC LIMIT 1`,run)
    if(same(latest)){
      db.sql('INSERT INTO group_progress_merged VALUES(?,?,?,?)',run,request,latest.request,now)
      return merged
    }
    // Bound bursts per assignment, independent of its duration or retries.
    need(!db.get('SELECT 1 FROM group_progress WHERE run=? AND ts>? LIMIT 1 OFFSET 7',run,now-30000),
      '进度更新过于频繁，请合并变化，30 秒后有新进展再汇报。')
    db.sql('INSERT INTO group_progress VALUES(?,?,?,?)',run,request,text,now)
    if(details!=='{}')db.sql('INSERT INTO group_progress_details VALUES(?,?,?)',run,request,details)
    return sent
  })
}

// Derive both views from the same public message and its current marks.
// Never materialise step text in the host diagnostics or member transcript.
const reports='SELECT p.run,p.ts,p.body,m.data AS mark,d.details FROM group_progress p '+
  'JOIN team_session_runs s ON s.run=p.run '+
  'LEFT JOIN group_marks m ON m.session=s.session AND m.item=\'p:\'||p.rowid '+
  'LEFT JOIN group_progress_details d ON d.run=p.run AND d.request=p.request '+
  'WHERE s.session=? AND coalesce(json_extract(m.data,\'$.deleted\'),0)=0 '
function project(row){
  const mark=row.mark&&JSON.parse(row.mark)
  const out={text:mark?.text??row.body,time:row.ts}
  if(row.details&&!mark?.edited&&mark?.text==null){
    try{Object.assign(out,detailsOf(JSON.parse(row.details)))}catch{/* Old text remains available. */}
  }
  return out
}
export function attachProgress(db,sid,team,runs){
  for(const row of db.all(reports+'AND s.team=? ORDER BY p.ts,p.rowid',sid,team)){
    const p=runs.get(row.run)
    if(p)(p.progress??=[]).push(project(row))
  }
}
export function latestProgress(db,sid,run){
  const row=db.get(reports+'AND p.run=? ORDER BY p.ts DESC,p.rowid DESC LIMIT 1',sid,run)
  if(!row||row.mark&&JSON.parse(row.mark).edited)return
  const report=project(row)
  // Never re-inject a legacy report that would fail the current public guard.
  if(!privateData.test(report.text.normalize('NFKC')))return report
}

// A progress message is public output, not a general read operation. Match
// the DSH tool-call id to its original, unedited publication, successful
// tool receipt and admitted RPC on this exact member branch. A blocker
// is a request to stop for input, never a reason to automatically proceed.
export function confirmedProgress(db,task,member,session,request,block){
  try{
    const sid=task.parentSession,h=session.header
    if(!sid||!session.id||!request||h?.id!==session.id||h.origin!=='side'||h.parentSession!==sid||h.isSeeded||
       typeof block.id!=='string'||block.name!=='group_progress'||block.arguments.length>32768)return false
    const row=db.get(`SELECT p.body,d.details FROM group_progress_receipts c
      JOIN group_progress p ON p.run=c.run AND p.request=c.source
      JOIN team_session_runs s ON s.run=p.run AND s.session=? AND s.thread=? AND s.team=? AND s.member=?
      JOIN links l ON l.thread=s.thread AND l.agent=s.member AND l.session=?
      JOIN group_deliveries a ON a.run=p.run AND a.request=? AND a.branch=l.session AND a.accepted IS NOT NULL
      JOIN workspace_tool_events e ON e.run=p.run AND e.agent=s.member AND e.request=a.request
        AND e.name='group_progress' AND e.state='done' AND c.ts BETWEEN e.started AND e.ended
      LEFT JOIN group_progress_details d ON d.run=p.run AND d.request=p.request
      WHERE c.run=? AND c.request=? AND NOT EXISTS(
        SELECT 1 FROM group_marks m WHERE m.session=s.session AND m.item='p:'||p.rowid) LIMIT 1`,
      sid,task.id,task.snap.id,member.id,session.id,request,task.run,block.id)
    if(!row)return false
    const args=JSON.parse(block.arguments),details=detailsOf(args)
    return !details.blocker&&summary(args.text,400)===row.body&&JSON.stringify(details)===(row.details||'{}')
  }catch{return false}
}
