import {redact} from './team-generation.js'
import {field} from './store.js'

// One small journal per submission. No uploaded bytes, model output, command
// arguments or unredacted feedback belong in the room's polling snapshots.
const initialized=new WeakSet()
const scope=r=>JSON.stringify([r.session,r.bindingId,r.team])
const projectKey=r=>JSON.stringify([r.workspaceId,r.workspace,r.team])
const clip=v=>redact(v||'').replace(/\s+/g,' ').slice(0,160)
const warn=browser=>browser.room.ctx?.logger?.warn?.('验收进度记录暂未同步，请核对原始执行记录。')
function store(browser){
  const db=browser.db
  if(!initialized.has(db)){
    db.db.exec(`CREATE TABLE IF NOT EXISTS qa_progress(
      scope TEXT NOT NULL,id TEXT NOT NULL,content TEXT NOT NULL,PRIMARY KEY(scope,id)
    );
    CREATE TABLE IF NOT EXISTS qa_submissions(
      scope TEXT NOT NULL, id TEXT NOT NULL, anchor TEXT NOT NULL, tester TEXT NOT NULL,
      content TEXT NOT NULL, PRIMARY KEY(scope,id)
    );
    CREATE INDEX IF NOT EXISTS qa_submissions_command ON qa_submissions(scope,anchor,tester)`)
    initialized.add(db)
  }
  return db
}
function get(browser,r,id){
  const entry=store(browser).get('SELECT content FROM qa_progress WHERE scope=? AND id=?',scope(r),id)
  if(entry)return JSON.parse(entry.content)
}
function put(browser,r,item){
  store(browser).sql('INSERT INTO qa_progress VALUES(?,?,?) ON CONFLICT(scope,id) DO UPDATE SET content=excluded.content',
    scope(r),item.id,JSON.stringify(item))
}
// Keep attachment labels out of room polling. Only the originating command
// can request its confirmed list, even after it leaves the recent 16 tasks.
const display=value=>redact(value||'').replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,' ')
  .replace(/^(?:[a-z]:[\\/]|[\\/]).*[\\/]/i,'')
function remember(browser,r,id,options){
  if(!options.submission)return {}
  const {repo,files,automaticDesign}=options.submission
  const summary={repo:display(repo),requirement:redact(options.requirement||''),automaticDesign,
    files:files.map(({name,source,kind})=>({name:display(name),source:display(source),kind}))}
  store(browser).sql('INSERT OR IGNORE INTO qa_submissions VALUES(?,?,?,?,?)',
    scope(r),id,options.anchor,options.tester,JSON.stringify(summary))
  return {submitted:true,materials:summary.files.length}
}
export function qaSubmission(browser,r,p){
  const row=store(browser).get(`SELECT a.content,p.content AS progress FROM qa_submissions a
    JOIN qa_progress p ON p.scope=a.scope AND p.id=a.id
    WHERE a.scope=? AND a.anchor=? AND a.tester=? ORDER BY a.rowid DESC LIMIT 1`,
    scope(r),field(p.anchor,182),field(p.tester,128))
  if(!row)return {}
  return {submission:JSON.parse(row.content),progress:present(browser,r,JSON.parse(row.progress))}
}
function base(id,options){
  return {id,anchor:options.anchor,name:clip(options.name),tester:options.tester,requirement:clip(options.requirement),
    plan:options.plan!==false,casesOnly:!!options.casesOnly,created:Date.now(),versions:[]}
}
function updateDraft(row,job){
  if(job.state.error)return {...row,phase:'failure',issue:clip(job.state.error)}
  const design=job.plan?.design
  if(!design)return row
  const version={hash:job.plan.hash,automatic:design.cases.length,manual:design.manual?.length||0}
  const prior=row.versions.at(-1)
  if(!prior||prior.hash!==version.hash)row.versions.push(version)
  return {...row,...version,phase:'review',automaticRun:!!job.launch.autoExecute,
    issue:clip(job.revisionError?.message||job.launch.autoError)}
}
export function trackQa(browser,r,job,options={}){
  const {launch}=job
  const row=get(browser,r,job.id)||{...base(job.id,{...options,name:launch.name,tester:launch.config.tester,
    requirement:launch.config.requirement}),phase:'generate',preparation:launch.run,materials:launch.materials?.length||0,
    ...remember(browser,r,job.id,options)}
  const adjusting=!!job.revising
  put(browser,r,adjusting?{...row,phase:'revise'}:updateDraft(row,job))
  const done=job.done
  done.then(()=>{
    if(browser.closed||job.ctrl.signal.aborted||job.done!==done)return
    const now=get(browser,r,job.id)
    if(now&&['generate','revise'].includes(now.phase))put(browser,r,updateDraft(now,job))
  }).catch(()=>warn(browser))
}
export function dispatchQa(browser,r,id,run,options={}){
  const project=browser.project(projectKey(r))
  const existing=get(browser,r,id)
  if(existing?.run)return
  const row=existing||{...base(id,options),reuse:true,...remember(browser,r,id,options),
    automatic:project?.approved?.design.cases.length,manual:project?.approved?.design.manual?.length||0}
  if(!run){
    put(browser,r,{...row,phase:'failure',issue:clip(options.error||'未取得执行任务，请重新核对。')})
    return
  }
  put(browser,r,{...row,phase:'dispatch',run,project:projectKey(r),issue:'',version:project?.version,tester:row.tester||project?.config.tester})
}
export function dismissQa(browser,r,id){
  const row=get(browser,r,id)
  if(row&&!row.run&&row.phase!=='complete')put(browser,r,{...row,phase:'cancel'})
}
export function completeQa(browser,r,id){
  const row=get(browser,r,id)
  if(row?.casesOnly&&!row.run)put(browser,r,{...row,phase:'complete',issue:''})
}

// A member completion alone is never evidence that tests ran. Look up the
// exact run assigned by our dispatcher and require the same approved version,
// tester and binding. Late receipts from another command stay on that command.
function resolveTrace(db,r,row){
  if(!row.run||!row.version||!row.tester)return
  const assigned=db.get(`SELECT c.summary FROM qa_assignments a JOIN browser_checks c ON c.scope=a.scope AND c.id=a.id
    WHERE a.scope=? AND a.session=? AND a.binding=? AND a.task=? AND a.actor=? AND a.version=?`,
    row.project,r.session,r.bindingId,row.run,row.tester,row.version)
  if(!assigned)return
  const s=JSON.parse(assigned.summary)
  if(s.version!==row.version||s.session!==r.session||s.bindingId!==r.bindingId)return
  return {id:s.id,stage:clip(s.stage),status:s.status,open:s.open,completed:s.completed,total:s.total,failed:s.failed,
    lastStep:clip(s.lastStep),rounds:s.rounds,design:!!s.design,diagnosis:s.diagnosis?.label,reason:clip(s.note)}
}
export function runQa(browser,r,job){
  // Headless callers without the group tools have no assignment to link.
  if(browser.room?.browser!==browser||!initialized.has(browser.db))return
  job.done.then(()=>{
    if(browser.closed)return
    const entry=browser.db.get(`SELECT p.content FROM qa_assignments a JOIN qa_progress p
      ON p.scope=? AND json_extract(p.content,'$.run')=a.task
      WHERE a.id=? AND a.scope=? AND a.session=? AND a.binding=?`,scope(r),job.id,projectKey(r),r.session,r.bindingId)
    if(!entry)return
    const row=JSON.parse(entry.content)
    const trace=resolveTrace(browser.db,r,row)
    if(trace?.id===job.id&&!trace.open)put(browser,r,{...row,trace})
  }).catch(()=>warn(browser))
}
function present(browser,r,row){
  const live=browser.generations?.jobs.get(JSON.stringify([r.session,r.bindingId]))
  const draft=live?.id===row.id&&live.launch?.team===r.team?live:null
  if(draft&&!row.run&&['generate','revise','review'].includes(row.phase)&&!draft.revising)row=updateDraft(row,draft)
  const {project,version,versions,...item}=row
  item.versions=versions.slice(-8).map(({automatic,manual})=>({automatic,manual}))
  item.editions=versions.length
  const show=(stage,label,tone,detail='')=>({...item,stage,label,tone,detail,active:tone==='running'})
  if(row.phase==='cancel')return show(row.automatic==null?'generate':'review','已取消','hold','未启动自动测试')
  if(row.phase==='complete')return show('deliver','用例已交付','done')
  if(row.phase==='failure')return show(row.automatic==null?'generate':'execute','验收未完成','error',row.issue)
  if(!row.run){
    if(!draft&&row.phase==='review'&&browser.launching.has(JSON.stringify([r.session,r.bindingId])))
      return show('review','正在提交用例','running')
    if(!draft)return show(row.phase==='review'?'review':'generate','准备已中断','error','草稿已过期或服务已重启，请重新发起。')
    const state=draft.revising?.state||draft.state
    if(draft.revising||!draft.plan){
      item.percent=Number(state.percent)||0
      return show('generate',draft.revising?'修订用例中':'生成用例中','running',clip(state.message))
    }
    if(item.issue)return show('review','用例待核对','hold',item.issue)
    if(row.casesOnly)return show('review','用例待交付','hold','请预览并保存本次用例')
    return row.automaticRun?show('review','正在提交用例','running'):show('review','等待用例审核','hold','可提出修改意见或确认执行')
  }
  let trace=row.trace||resolveTrace(browser.db,r,row)
  if(!trace){
    const task=browser.db.get(`SELECT t.status FROM team_session_runs s JOIN threads t ON t.id=s.thread AND t.run=s.run
      WHERE s.session=? AND s.team=? AND s.run=?`,r.session,r.team,row.run)
    if(task?.status==='approval')return show('execute','分工待审批','hold')
    if(['queued','running','recovering'].includes(task?.status))return show('execute','已委派测试','running','等待测试成员启动浏览器')
    return show('execute','未收到验收回执','error','请核对成员执行记录，尚未确认浏览器已启动。')
  }
  if(trace.open&&browser.jobs.get(project)?.id!==trace.id)trace={...trace,open:false,status:'已中断'}
  item.trace=trace
  if(!trace.open)return show(trace.design?'deliver':'execute',trace.status,trace.status==='通过'?'done':'error',
    trace.diagnosis||trace.reason||trace.lastStep)
  return show(trace.stage==='生成报告'?'deliver':'execute',trace.stage||'执行中','running',trace.lastStep)
}
export function qaProgress(browser,r){
  if(!browser?.db?.db)return
  const rows=store(browser).all('SELECT content FROM qa_progress WHERE scope=? ORDER BY rowid DESC LIMIT 16',scope(r))
  if(!rows.length)return
  const [recent,...history]=rows.map(({content})=>present(browser,r,JSON.parse(content)))
  return {...recent,history}
}
