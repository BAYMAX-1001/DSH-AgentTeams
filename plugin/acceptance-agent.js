import {need,field} from './store.js'
import {testDesigner,redact} from './team-generation.js'
import {acceptanceReview} from './workspace-knowledge.js'

export const acceptanceGuide='收到明确验收任务时先用 group_acceptance 的 status 和 cases 核对授权用例与范围。仅在本轮要求执行且范围匹配时用 run，使用 status 返回的 version。若仍在执行可用 wait 等待回执。只报告实际断言、人工项和失败步骤，禁止凭场景描述判断通过。不得自行更换环境、调用外部接口、重放写入或替用户确认。'
const scopeOf=r=>JSON.stringify([r.workspaceId,r.workspace,r.team])
const identity=r=>({session:r.session,bindingId:r.bindingId,team:r.team})
const clean=v=>redact(v||'').slice(0,220)
export function installAcceptance(room,browser){
  room.browser=browser
  room.db.db.exec(`CREATE TABLE IF NOT EXISTS qa_assignments(
    scope TEXT, session TEXT, binding TEXT, task TEXT, anchor TEXT, actor TEXT, version TEXT, id TEXT, created INTEGER,
    PRIMARY KEY(scope,session,binding,task,anchor,actor,version));
    CREATE INDEX IF NOT EXISTS qa_assignments_id ON qa_assignments(id);
    CREATE TABLE IF NOT EXISTS qa_deliveries(
    id TEXT PRIMARY KEY,scope TEXT,session TEXT,binding TEXT,checked INTEGER,content TEXT);
    CREATE INDEX IF NOT EXISTS qa_deliveries_session ON qa_deliveries(session,binding,checked)`)
  room.publishAcceptance=async(r,run,project)=>{
    const last=run.rounds.at(-1)
    const entry={id:run.id,status:run.status,note:clean(run.note),started:run.started,rounds:run.rounds.length,
      version:run.plan?.hash,mode:run.mode,tester:project.config.tester,coverage:last?.coverage,diagnosis:run.diagnosis?.label}
    room.db.sql('INSERT OR REPLACE INTO qa_deliveries VALUES(?,?,?,?,?,?)',run.id,scopeOf(r),r.session,r.bindingId,Date.now(),JSON.stringify(entry))
    acceptanceReview(room.db,r,project.config,run)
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
  need(['status','cases','run','wait','result'].includes(op),'不支持的验收操作')
  if(!p?.approved||p.session!==sid||p.config.tester!==actor.id||!testerAuthorized(room,r,p)){
    need(op==='status','请用户在本会话选定测试智能体，生成并确认用例')
    return JSON.stringify({approved:false,next:'请用户在团队面板的浏览器验收中选择本成员，核对项目资料、环境及用例并确认保存。'})
  }
  const {version,approved:plan,config}=p
  const status=async()=>{
    const state=await browser.handle({...who,op:'status'})
    const live=check()
    need(!state.foreign&&state.version===version&&testerAuthorized(room,live,p),'项目授权已变更')
    return state
  }
  let st=await status()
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
    return JSON.stringify({version,hash:plan.hash,manual:plan.design.manual?.length||0,total:list.length,
      cases:list.slice(offset,offset+24).map(c=>({id:c.id,layer:c.layer,root:c.root,label:clean(c.label),assertion:clean(c.expected)})),
      next:offset+24<list.length?offset+24:undefined})
  }
  if(op==='run'){
    need(args.version===version,'用例授权已变化，请先核对当前版本')
    if(!id){
      need(!st.running&&!st.paused&&!st.barrier,'正在运行或需用户核对上一次验收')
      // Claim before awaiting to prevent concurrent duplicate tool calls.
      need(db.sql("INSERT OR IGNORE INTO qa_assignments VALUES(?,?,?,?,?,?,?,'',?)",...keys,Date.now()).changes,'本分工已发起验收，请查看进度')
      try{
        st=await browser.handle({...who,op:'run',version})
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
  const result={approved:true,version,hash:plan.hash,browser:config.mode,environment:config.profile.environment,access:config.profile.access,
    automatic:plan.design.cases.length,manual:plan.design.manual?.length||0,paused:!!st.paused,needsCleanup:!!st.barrier,
    running:ownProgress?st.running:undefined,occupied:!!st.running&&!ownProgress,assignment:id||undefined,
    progress:ownProgress?describe(st.progress):null,last:describe(latest)}
  if(id&&!ownProgress&&(op==='result'||op==='run'||op==='wait')){
    const trace=await browser.handle({...who,op:'trace',id})
    await status()
    result.last=describe(trace)
    const receipt=db.get('SELECT content FROM qa_deliveries WHERE id=? AND scope=? AND session=? AND binding=?',id,key,sid,binding)
    if(receipt){
      result.coverage=JSON.parse(receipt.content).coverage?.rows
      result.delivery='当前会话 → 交付中心 → 验收报告'
    }else result.delivery='当前会话 → 浏览器验收 → 验收流程'
    result.failures=trace.steps.filter(s=>!s.ok).slice(-8).map(s=>({round:s.round,layer:s.layer,step:clean(s.label),reason:clean(s.error)}))
  }
  return JSON.stringify(result)
}
