import {need,field} from './store.js'
import {permitsApproval} from './acceptance-settings.js'
import {testDesigner,redact} from './team-generation.js'
import {acceptanceReview} from './workspace-knowledge.js'

import {handbook,draftFor,proposalFor,launchAction} from './acceptance-launch.js'
export const acceptanceGuide=handbook||'验收手册未加载，请修复插件安装后再执行。'
const scopeOf=r=>JSON.stringify([r.workspaceId,r.workspace,r.team])
const identity=r=>({session:r.session,bindingId:r.bindingId,team:r.team})
const clean=v=>redact(v||'').slice(0,220)
const basis=(config,names=[])=>({requirement:clean(config.requirement),materialCount:names.length,
  materials:names.slice(0,24).map(clean)})
export function installAcceptance(room,browser){
  room.browser=browser
  room.db.db.exec(`CREATE TABLE IF NOT EXISTS qa_assignments(
    scope TEXT, session TEXT, binding TEXT, task TEXT, anchor TEXT, actor TEXT, version TEXT, id TEXT, created INTEGER,
    PRIMARY KEY(scope,session,binding,task,anchor,actor,version));
    CREATE INDEX IF NOT EXISTS qa_assignments_id ON qa_assignments(id);
    CREATE TABLE IF NOT EXISTS qa_retests(
    session TEXT,binding TEXT,request TEXT,version TEXT,trace TEXT,PRIMARY KEY(session,binding,request));
    CREATE TABLE IF NOT EXISTS qa_quick_retests(
    session TEXT,binding TEXT,source TEXT,request TEXT,stamp TEXT,PRIMARY KEY(session,source),UNIQUE(session,binding,request));
    CREATE TABLE IF NOT EXISTS qa_documents(
    id TEXT PRIMARY KEY,scope TEXT,session TEXT,binding TEXT,cases_md TEXT,design_md TEXT);
    CREATE TABLE IF NOT EXISTS qa_deliveries(
    id TEXT PRIMARY KEY,scope TEXT,session TEXT,binding TEXT,checked INTEGER,content TEXT);
    CREATE INDEX IF NOT EXISTS qa_deliveries_session ON qa_deliveries(session,binding,checked)`)
  room.publishAcceptance=async(r,run,project)=>{
    const last=run.rounds.at(-1)
    const entry={id:run.id,status:run.status,note:clean(run.note),started:run.started,rounds:run.rounds.length,
      version:run.plan?.hash,mode:run.mode,tester:project.config.tester,coverage:last?.coverage,diagnosis:run.diagnosis?.label,
      cleanup:last?.uncertain||last?.remaining?.length?'需人工核对':last?.uncertain===false&&last.remaining?.length===0?'已核实无遗留':'未核实'}
    room.db.sql('INSERT OR REPLACE INTO qa_deliveries VALUES(?,?,?,?,?,?)',run.id,scopeOf(r),r.session,r.bindingId,Date.now(),JSON.stringify(entry))
    if(project.config.autoLearn!==false&&project.config.permissions?.allowReports!==false)acceptanceReview(room.db,r,project.config,run)
  }
}

// Files remain in the reporting store. The delivery centre links the original
// receipts, never importing screenshots as shared or model-readable uploads.
export async function acceptanceLibrary(room,p){
  const r=await room.workspace.checkSource(p.session)
  need(r?.kind==='team'&&r.active&&!r.pending&&!r.archived&&!r.denied&&r.bindingId===p.bindingId&&r.team===p.team,'请从当前团队主会话查看验收交付')
  const args=[scopeOf(r),r.session,r.bindingId]
  const page=Number.isSafeInteger(p.page)&&p.page>=0&&p.page<100000?p.page:0
  let filter=''
  if(p.run||p.anchor){
    filter=' AND id IN (SELECT id FROM qa_assignments WHERE scope=? AND session=? AND binding=? AND '+(p.run?'task':'anchor')+'=?)'
    args.push(...args,field(p.run||p.anchor,256))
  }
  const rows=room.db.all('SELECT content FROM qa_deliveries WHERE scope=? AND session=? AND binding=?'+filter+
    ' ORDER BY checked DESC,id DESC LIMIT 11 OFFSET ?',...args,page*10)
  return {items:rows.slice(0,10).map(x=>JSON.parse(x.content)),more:rows.length>10}
}

export function testerAuthorized(room,r,project){
  if(!permitsApproval(room,r,project.config))return false
  if(!project?.config.tester)return true
  try{
    const a=testDesigner(room,r,project.config.tester)
    return project.approved?.ai?.tester===a.id&&project.approved.ai.testerRevision===a.revision&&
      project.bindingId===r.bindingId&&project.session===r.session
  }catch{return false}
}

function describe(row){
  if(!row)return null
  return {id:row.id,status:row.status,stage:row.stage,rounds:row.rounds,completed:row.completed,failed:row.failed,
    note:clean(row.note),diagnosis:row.diagnosis?.label,next:clean(row.diagnosis?.hint),last:clean(row.lastStep)}
}

export async function acceptanceAction(group,agent,ctx,args,signal,source){
  const {room,db}=group,{browser}=room
  const {sid,actor,parent,anchor,binding}=source
  const check=()=>{
    signal.throwIfAborted()
    const now=group.scope(agent,ctx)
    need(!now.notice&&now.sid===sid&&now.binding===binding&&now.actor.id===actor.id&&now.parent===parent&&now.anchor===anchor&&
      now.actor.acceptance&&now.actor.policy!=='none'&&(!ctx||ctx.task.snap.agents.some(a=>a.id===actor.id&&a.acceptance)),
      '本轮任务或验收权限已变化')
    return group.current(sid,binding)
  }
  const r=check(),key=scopeOf(r),who=identity(r)
  const p=browser.project(key)
  const op=args.op
  need(['status','history','ask','cases','run','wait','result'].includes(op),'不支持的验收操作')
  if(op==='history'){
    // This is an inquiry, never an authorization. Only expose this member's
    // summaries for this specific chat, without request bodies or screenshots.
    const reports=db.all(`SELECT content FROM qa_deliveries
      WHERE scope=? AND session=? AND binding=? AND json_extract(content,'$.tester')=?
      AND json_extract(content,'$.documentOnly') IS NULL ORDER BY checked DESC LIMIT 5`,
      key,sid,binding,actor.id).map(({content})=>{
        const x=JSON.parse(content)
        return {id:x.id,started:x.started,status:x.status,rounds:x.rounds,note:clean(x.note),diagnosis:clean(x.diagnosis),
          cleanup:x.cleanup,missing:x.coverage?.missing,manual:x.coverage?.manual?.length}
      })
    return JSON.stringify({reports,source:'本会话本人最近的验收报告，未启动测试'})
  }
  if(op==='ask'&&!proposalFor(browser,r)){
    need(!draftFor(browser,r),'请先处理主会话的验收草案')
    await launchAction(browser,r,{op:'launch'},{id:actor.id,anchor,check})
    check()
  }
  const project=proposalFor(browser,r)
  if(project){
    need(op==='status'||op==='ask','用户尚未确认本次项目和测试范围')
    return JSON.stringify({approved:false,awaitingProject:true,summary:project.summary,
      next:'请主动询问本次测试范围、代码仓库和首页、设计文档及原测试用例。请用户在主会话点「选择验收资料」勾选或上传，无资料也可明确跳过。等待确认，不要执行。'})
  }
  const draft=draftFor(browser,r)
  if(draft&&draft.launch.config.tester===actor.id&&(op==='status'||op==='run')){
    need(op==='status','本次用例尚未确认')
    return JSON.stringify({approved:false,preparing:true,...basis(draft.launch.config,draft.launch.materials),percent:draft.state.percent,
      automatic:draft.plan?.design.cases.length,manual:draft.plan?.design.manual?.length,
      next:draft.state.error?'生成未完成，请在主会话查看原因':'请在主会话预览并确认用例，准备阶段不执行。'})
  }
  if(!p?.approved||p.session!==sid||p.config.tester!==actor.id||!testerAuthorized(room,r,p)){
    need(op==='status','请用户在本会话选定测试智能体，生成并确认用例')
    const status=await browser.handle({...who,op:'status'})
    check()
    return JSON.stringify({approved:false,hasHomepage:!!status.homeUrl,needsCleanup:!!status.barrier,
      next:'新验收请先调用 ask，主动询问范围和资料，引导用户在主会话选择或上传。'})
  }
  const {version,approved:plan,config}=p
  const status=async()=>{
    const state=await browser.handle({...who,op:'status'})
    const live=check()
    need(!state.foreign&&state.version===version&&testerAuthorized(room,live,p),'项目授权已变更')
    return state
  }
  let st=await status()
  // Only the owner's confirmation can bind this specific assignment to a
  // partial retest. The model cannot supply an arbitrary trace or widen it.
  const retry=parent&&db.get(`SELECT q.version,q.trace FROM qa_retests q JOIN team_session_runs s
    ON q.session=s.session AND q.request=s.request WHERE s.run=? AND q.session=? AND q.binding=?`,parent,sid,binding)
  if(retry)need(retry.version===version,'复测授权已变化，请重新选择')
  const quick=parent&&db.get(`SELECT q.stamp FROM qa_quick_retests q JOIN team_session_runs s
    ON q.session=s.session AND q.request=s.request WHERE s.run=? AND q.session=? AND q.binding=?`,parent,sid,binding)
  if(st.needsReview){
    need(op==='status','项目资源已变化，请重新生成并确认用例')
    return JSON.stringify({approved:false,next:'请用户重新核对工作区资源，生成并确认用例。'})
  }
  const keys=[key,sid,binding,parent||'',anchor,actor.id,version]
  const find=()=>db.get('SELECT id FROM qa_assignments WHERE scope=? AND session=? AND binding=? AND task=? AND anchor=? AND actor=? AND version=?',...keys)
  let id=find()?.id
  if(op==='cases'){
    const offset=Number.isSafeInteger(args.offset)&&args.offset>=0?args.offset:0
    const list=plan.design.cases
    const manual=plan.design.manual||[]
    return JSON.stringify({version,hash:plan.hash,manual:manual.length,total:list.length,
      manualCases:manual.slice(offset,offset+24).map(c=>({label:clean(c.title),reason:clean(c.reason),expected:clean(c.expected)})),
      cases:list.slice(offset,offset+24).map(c=>({id:c.id,layer:c.layer,root:c.root,label:clean(c.label),assertion:clean(c.expected)})),
      next:offset+24<Math.max(list.length,manual.length)?offset+24:undefined})
  }
  if(op==='run'){
    need(args.version===version,'用例授权已变化，请先核对当前版本')
    if(!id){
      need(!st.running&&!st.paused&&!st.barrier,'正在运行或需用户核对上一次验收')
      // Claim before awaiting to prevent concurrent duplicate tool calls.
      need(db.sql("INSERT OR IGNORE INTO qa_assignments VALUES(?,?,?,?,?,?,?,'',?)",...keys,Date.now()).changes,'本分工已发起验收，请查看进度')
      try{
        if(retry)need(st.history[0]?.id===retry.trace&&st.history[0].resumable,'未通过模块已变化，请重新核对复测范围')
        st=await browser.handle({...who,version,...retry?{op:'resume',id:retry.trace,confirmed:true}:{op:'run'}},quick?.stamp)
        id=st.progress?.id||browser.jobs.get(key)?.id
        need(id,'未取得执行编号，请先核实执行状态')
        db.sql('UPDATE qa_assignments SET id=? WHERE scope=? AND session=? AND binding=? AND task=? AND anchor=? AND actor=? AND version=?',id,...keys)
      }catch(e){
        if(!browser.jobs.has(key))db.sql("DELETE FROM qa_assignments WHERE id='' AND scope=? AND session=? AND binding=? AND task=? AND anchor=? AND actor=? AND version=?",...keys)
        throw e
      }
      check()
    }
  }
  if(id&&(op==='wait'||op==='run')){
    const job=browser.jobs.get(key)
    if(job?.id===id){
      let timer
      const stop=()=>job.ctrl.abort()
      signal.addEventListener('abort',stop,{once:true})
      try{await Promise.race([job.done,new Promise(done=>{timer=setTimeout(done,15000)})])}
      finally{clearTimeout(timer);signal.removeEventListener('abort',stop)}
    }
    st=await status()
  }
  // Never present another assignment's success as this task's result.
  const latest=id&&st.history.find(x=>x.id===id)
  const ownProgress=id&&st.progress?.id===id
  const result={approved:true,...basis(config,plan.ai?.meta?.map(m=>m.name)),version,hash:plan.hash,browser:config.mode,environment:config.profile.environment,access:config.profile.access,
    ...retry&&{retryOf:retry.trace,retryModules:st.history.find(x=>x.id===retry.trace)?.retryRoots},
    automatic:plan.design.cases.length,manual:plan.design.manual?.length||0,paused:!!st.paused,needsCleanup:!!st.barrier,
    running:ownProgress?st.running:undefined,occupied:!!st.running&&!ownProgress,assignment:id||undefined,
    progress:ownProgress?describe(st.progress):null,last:describe(latest)}
  if(id&&!ownProgress&&(op==='result'||op==='run'||op==='wait')){
    const trace=await browser.handle({...who,op:'trace',id})
    await status()
    result.last=describe(trace)
    const receipt=db.get('SELECT content FROM qa_deliveries WHERE id=? AND scope=? AND session=? AND binding=?',id,key,sid,binding)
    if(receipt){
      const evidence=JSON.parse(receipt.content)
      result.coverage=evidence.coverage?.rows
      result.unverified=evidence.coverage?.manual?.map(clean)
      result.missing=evidence.coverage?.missing
      result.cleanup=evidence.cleanup||'未核实'
      result.delivery='当前会话 → 交付中心 → 验收报告'
    }else result.delivery='当前会话 → 调用链 → 验收流程'
    result.failures=trace.steps.filter(s=>!s.ok).slice(-8).map(s=>({round:s.round,layer:s.layer,step:clean(s.label),reason:clean(s.error)}))
    result.rounds=trace.rounds
    result.steps=trace.steps.length
    result.screenshots=trace.steps.filter(s=>s.screenshot).length
  }
  return JSON.stringify(result)
}
