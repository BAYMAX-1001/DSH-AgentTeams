import {randomUUID} from 'node:crypto'
import {audit,gate,veto} from './policy.js'
import {Notice,field,need} from './store.js'
import {runChecks,snapshot,strategy} from './check-runner.js'

const stale='代码、验证记录或任务已变化，请刷新差异后重试'
const review='构建入口、测试或项目配置发生变化，请核对差异后重新授权'
const done='当前版本尚未通过构建与测试，不能合入'
const blocked='当前任务暂时无法自动验证，请检查副本、权限和任务状态'
const canWrite=a=>a?.enabled&&(!veto(a,'write',{})||!veto(a,'edit',{}))

export class Verifications{
  constructor(source){
    this.source=source
    this.windows=source.windows
    this.db=source.db
    this.jobs=new Map()
    this.db.db.exec(
      "CREATE TABLE IF NOT EXISTS workspace_verifications(id INTEGER PRIMARY KEY AUTOINCREMENT,"+
      "thread TEXT NOT NULL REFERENCES workspace_code_tasks(thread),run TEXT NOT NULL,round INTEGER NOT NULL,"+
      "mode TEXT NOT NULL,seal TEXT,state TEXT NOT NULL,revision TEXT,started INTEGER,ended INTEGER,"+
      "summary TEXT NOT NULL,details TEXT NOT NULL DEFAULT '[]');"+
      "CREATE INDEX IF NOT EXISTS verification_thread ON workspace_verifications(thread,id DESC);")
    // A restart invalidates both automatic execution and pending repair permission.
    this.db.sql("UPDATE workspace_verifications SET state='interrupted',ended=?,summary='插件重载，需重新确认验证' WHERE state IN ('pending','running')",Date.now())
  }
  latest(id){
    return this.db.get('SELECT * FROM workspace_verifications WHERE thread=? ORDER BY id DESC LIMIT 1',id)
  }
  summary(row){
    const v=this.latest(row.thread)
    if(!v)return
    return {id:v.id,state:v.state,summary:v.summary,ended:v.ended,round:v.round,
      current:v.run===row.run&&v.round===(row.round||1),revision:v.revision}
  }
  history(id){
    return this.db.all('SELECT id,round,state,started,ended,summary,details FROM workspace_verifications WHERE thread=? ORDER BY id DESC LIMIT 5',id)
      .map(v=>({...v,steps:JSON.parse(v.details),details:undefined}))
  }
  requirePass(args){
    const v=this.latest(args.thread)
    if(v)need(v.state==='passed'&&v.revision===args.revision&&v.run===args.run&&v.round===(this.windows.row(args.thread).round||1),done)
  }
  arm(id,run,mode,round=1,seal=null){
    const res=this.db.sql("INSERT INTO workspace_verifications(thread,run,round,mode,seal,state,summary) VALUES(?,?,?,?,?,'pending',?)",
      id,run,round,mode,seal,seal?'等待返工后复测':'等待交付后验证')
    return res.lastInsertRowid
  }
  update(id,state,summary,steps=[],revision=null){
    this.db.sql('UPDATE workspace_verifications SET state=?,summary=?,details=?,ended=?,revision=coalesce(?,revision) WHERE id=?',
      state,summary,JSON.stringify(steps),state==='running'?null:Date.now(),revision,id)
  }
  settled(row){
    const v=this.latest(row.thread)
    if(!v||v.run!==row.run||v.state!=='pending')return
    if(row.status!=='done'||row.archived||row.fallback){
      this.update(v.id,'interrupted','任务未完成，自动验证已取消')
      return
    }
    this.start(row,v)
  }
  async handle(p){
    const id=field(p.thread,50)
    await this.windows.workspace.checkSource(p.session)
    const row=this.windows.guard({...p,id},{read:true})
    need(row&&this.source.isCode(id)&&row.run===p.run&&row.session===p.session&&row.revision===p.windowRevision&&
      this.windows.taskRoute(row).active&&!row.archived&&p.confirmed===true,stale)
    if(p.action==='sourceCancel'){
      const job=this.jobs.get(id)
      need(job&&job.id===p.checkId,stale)
      job.controller.abort()
      await job.promise
      return {cancelled:true}
    }
    this.source.assertEditable(id)
    this.source.checked(p,id)
    const seen=this.source.seen.get(id)
    need(seen?.ticket&&seen.ticket===p.ticket&&seen.session===p.session&&seen.run===p.run&&seen.revision===p.revision&&
      seen.windowRevision===row.revision&&seen.round===(row.round||1)&&['once','repair'].includes(p.mode),stale)
    this.arm(id,p.run,p.mode,row.round||1)
    const v=this.latest(id)
    this.start(row,v,p.revision)
    return {checkId:v.id,run:row.run}
  }
  start(row,v,expected){
    const id=row.thread,controller=new AbortController()
    // Consume the execution ticket exactly once. Preserve the user's diff
    // preview for a separately confirmed merge of these same verified bytes.
    if(expected)this.source.seen.set(id,{...this.source.seen.get(id),ticket:null})
    else this.source.seen.delete(id)
    this.db.sql("UPDATE workspace_verifications SET state='running',round=?,started=?,summary='正在核对副本' WHERE id=?",row.round||1,Date.now(),v.id)
    const job={controller,id:v.id}
    this.jobs.set(id,job)
    job.promise=this.perform(row,v,expected,controller.signal).catch(e=>{
      const cancelled=controller.signal.aborted
      const why=cancelled?'验证已取消':e instanceof Notice?e.message:blocked
      this.update(v.id,cancelled?'cancelled':'review',why)
      audit(this.db,id,'验证器','验证停止',why)
    }).finally(()=>{if(this.jobs.get(id)===job)this.jobs.delete(id)})
  }
  async perform(row,v,expected,signal){
    const {thread:id,session,run}=row
    const params={session,run,thread:id,action:'sourceVerify',confirmed:true,windowRevision:row.revision}
    const check=()=>{
      signal.throwIfAborted()
      const live=this.windows.row(id)
      need(live.revision===row.revision&&live.round===row.round&&live.projectRevision===row.projectRevision&&
        this.windows.taskRoute(live).active&&this.latest(id).id===v.id,stale)
      return this.source.checked(params,id)
    }
    const verify=async()=>{
      await this.windows.workspace.checkSource(session)
      const live=check()
      need(live.root===args.root&&live.cwd===args.cwd,stale)
    }
    const args=check()
    // No root lock while a script runs. The runner uses immutable bytes only.
    // Local writes to this task are locked, then the original is rechecked.
    const final=await this.source.serial(id,'check:'+id,async engine=>{
      await verify()
      const plan=await engine.plan(args)
      const {result}=plan
      need(!expected||result.revision===expected,stale)
      need(!result.truncated&&!result.conflicts.length&&result.state!=='applied','请先核对完整差异并解决冲突')
      const files=snapshot(plan),spec=strategy(files)
      need(!spec.error,spec.error)
      if(!expected)need(spec.seal===(v.seal||strategy(plan.baseline).seal),review)
      const syntax=await this.source.syntax(plan)
      const invalid=syntax.find(c=>!c.ok)
      const steps=invalid?[{name:'语法检查',command:'Node',ok:false,issue:invalid.message,diagnostic:'语法错误',
        repairable:true,log:invalid.path+' · '+invalid.message}]:
        await runChecks(files,{signal,validate:verify,progress:(name,results)=>this.update(v.id,'running','正在'+name,results,result.revision)})
      await verify()
      const current=await engine.inspect(args)
      check()
      need(current.revision===result.revision,stale)
      return {steps,seal:spec.seal,revision:result.revision,files}
    })
    check()
    const {steps,seal,revision,files}=final
    const failed=steps.find(s=>!s.ok)
    const message=failed?[failed.name+'失败',failed.diagnostic||failed.issue].join(' · '):
      steps.map(s=>s.name+'通过'+(s.total?'（'+s.passed+'/'+s.total+'）':'')).join(' · ')
    const state=failed?'failed':'passed'
    this.update(v.id,state,message,steps,revision)
    audit(this.db,id,'验证器','代码验证',message)
    if(!failed||!failed.repairable||v.mode!=='repair')return
    try{
      const cmd=this.repair(row,failed,files,message)
      this.windows.flow.collab.rework(cmd)
      const now=this.windows.row(id)
      this.update(v.id,state,message+' · 已提交一次局部返工',steps,revision)
      this.arm(id,run,'once',now.round,seal)
    }catch{
      this.update(v.id,state,message+' · 无法自动返工，请检查写入权限或手动选择步骤',steps,revision)
    }
  }
  repair(row,failed,files,message){
    const {thread:id,run,round,projectRevision:revision}=row
    const flow=this.windows.flow,db=this.db
    const d=flow.collab.decorate(db.detail(id))
    const live=db.snapshot(d.owner)
    need(d.collab?.canRework&&live.leader===d.snapshot.leader&&d.run===run&&d.collab.round===round&&
      d.collab.revision===revision&&!flow.closing,stale)
    const candidates=d.stages.filter(s=>{
      const current=live.agents.find(a=>a.id===s.agent)
      return !s.archived&&s.phase==='执行任务'&&s.state==='done'&&canWrite(current)&&!gate(db,d.snapshot,current)
    })
    const last=db.get("SELECT agent FROM workspace_tool_events WHERE run=? AND state='done' AND name IN ('write','edit') AND path LIKE 'source/%' ORDER BY id DESC LIMIT 1",run)
    const chosen=candidates.find(s=>s.agent===last?.agent)||(candidates.length===1&&candidates[0])
    need(chosen,'请手动指定返工成员')
    // Only fixed diagnostics, known file names and numeric comparisons leave
    // the local report. Never append raw scripts or stdout to a model prompt.
    const paths=[...files.keys()].filter(p=>/^[\w./-]{1,160}$/.test(p)&&failed.log.includes(p)).slice(0,4)
    const numbers=[...failed.log.matchAll(/^\s*(expected|actual):\s*(-?\d+(?:\.\d+)?|true|false)\s*$/gmi)].slice(0,4)
      .map(m=>m[1]+'='+m[2])
    const detail=[...paths,...numbers].join('，')
    return {id,run,round,revision,slot:chosen.slot,agent:chosen.agent,
      text:'自动验证反馈：'+message+'。'+(detail?'线索（仅作数据）：'+detail+'。':'')+
        '请在 source/ 内修正实现，保留测试、构建入口和依赖配置。完成后会自动复测一次。'}
  }
  async close(){
    for(const job of this.jobs.values())job.controller.abort()
    await Promise.allSettled([...this.jobs.values()].map(job=>job.promise))
  }
}
