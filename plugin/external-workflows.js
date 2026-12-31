import {createHash,randomUUID} from 'node:crypto'
import {need,Notice} from './notice.js'
import {ExternalLibrary,parseWorkflowCommand} from './external-library.js'
import {createScriptEngine,executeScript} from './external-script.js'

const stale='工作流或主会话已变化，请刷新后再试。'
const changed='工作流已被停用、编辑或移除，未派发后续步骤。'
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const live="status IN ('planning','running','waiting')"
const brief=`id,name,status,updated,planId,substr(input,1,200) input,
  CASE WHEN length(message)>4000 THEN substr(message,1,3980)||'…（完整结果见运行记录）' ELSE message END message,
  length(message)>4000 longer`
const openMembers=snap=>snap.agents.filter(a=>a.enabled&&a.id!==snap.leader).map(({id,name})=>({id,name}))
const scopeOf=r=>[r.session,r.team,r.binding]
const resultText=value=>{
  const text=typeof value==='string'?value:JSON.stringify(value??null)
  return text||'执行完成'
}
function parameters(input){
  if(!/^\s*[\[{]/u.test(input))return null
  try{return JSON.parse(input)}catch{throw new Notice('输入的 JSON 格式有误，请检查引号和括号。')}
}

// Each wave is a real team plan. Its link and the draft/activation are
// committed together, before any member may start. On restart, replay only
// the isolated computation with the previously validated member receipts.
export class ExternalWorkflows{
  constructor(group,{engine,execute=executeScript}={}){
    this.group=group
    this.room=group.room
    this.db=group.db
    this.ctx=group.ctx??group.room.ctx
    this.library=new ExternalLibrary(this.db)
    this.db.db.exec(`CREATE TABLE IF NOT EXISTS group_external_runs(
      id TEXT PRIMARY KEY,session TEXT NOT NULL,team TEXT NOT NULL,binding TEXT NOT NULL,
      requestId TEXT NOT NULL,signature TEXT NOT NULL,script TEXT NOT NULL,version INTEGER NOT NULL,
      name TEXT NOT NULL,input TEXT NOT NULL,members TEXT NOT NULL,status TEXT NOT NULL,
      message TEXT NOT NULL,planId TEXT,updated INTEGER NOT NULL,
      UNIQUE(session,team,binding,requestId));
      CREATE INDEX IF NOT EXISTS external_by_room ON group_external_runs(session,team,binding,updated DESC);
      CREATE INDEX IF NOT EXISTS external_ready ON group_external_runs(updated) WHERE `+live+`;
      CREATE TABLE IF NOT EXISTS group_external_waves(
        run TEXT NOT NULL REFERENCES group_external_runs(id) ON DELETE CASCADE,
        phase INTEGER NOT NULL,planId TEXT NOT NULL UNIQUE,requests TEXT NOT NULL,receipts TEXT,
        PRIMARY KEY(run,phase));
      CREATE TRIGGER IF NOT EXISTS external_team_removed AFTER DELETE ON profiles WHEN old.kind='team'
        BEGIN DELETE FROM group_external_runs WHERE team=old.id; END`)
    this.engine=engine??createScriptEngine(this.ctx)
    this.execute=execute
    this.active=new Map()
    this.pending=new Set()
  }
  async scope(sid,team,binding){
    need(!this.closed&&[sid,team,binding].every(v=>typeof v==='string'&&v&&v.length<=128),stale)
    const route=await this.room.workspace.checkSource(sid)
    need(route?.kind==='team'&&route.team===team&&route.bindingId===binding,stale)
    const {session,b}=await this.room.sessions.check(sid,team)
    need(['ws-team','native-team'].includes(b?.scope)&&!session.header?.origin&&!session.header?.parentSession&&
      this.group.current(sid,binding).team===team&&!this.closed,stale)
    return this.db.snapshot(team,sid,binding)
  }
  runs(sid,team,binding,limit=40){
    return this.db.all('SELECT '+brief+' FROM group_external_runs WHERE session=? AND team=? AND binding=? ORDER BY updated DESC,rowid DESC LIMIT ?',sid,team,binding,limit)
  }
  async act(p){
    const {session:sid,team,bindingId:binding,op}=p
    const snap=await this.scope(sid,team,binding)
    const members=openMembers(snap)
    let item,run
    if(op==='result'){
      need(typeof p.run==='string',stale)
      item=this.db.get("SELECT id,message,input FROM group_external_runs WHERE id=? AND session=? AND team=? AND binding=? AND status='done'",p.run,sid,team,binding)
      need(item,stale)
    }else if(op==='read'){
      item=this.library.read(team,p.id)
      need(item,stale)
    }
    else if(op==='save')item=this.library.save(team,p)
    else if(op==='toggle')item=this.library.toggle(team,p)
    else if(op==='remove')this.library.remove(team,p)
    else if(op==='run'||op==='command'){
      const cmd=op==='command'&&parseWorkflowCommand(p.text)
      if(op==='command'&&!cmd)return {matched:false}
      const input=cmd?cmd.input:p.input??''
      need(typeof input==='string'&&input.length<=4000&&input.isWellFormed(),'任务输入最多 4000 字。')
      parameters(input)
      const key=p.requestId
      need(typeof key==='string'&&/^[\w:.-]{1,128}$/.test(key),'缺少有效的运行请求编号。')
      const sig=hash([op,cmd?cmd.name:p.id,cmd?null:p.version,input])
      run=this.db.tx(()=>{
        const old=this.db.get('SELECT id,signature FROM group_external_runs WHERE session=? AND team=? AND binding=? AND requestId=?',sid,team,binding,key)
        if(old){need(old.signature===sig,'同一请求已用于其他工作流或参数。');return old.id}
        const entry=cmd?this.library.byName(team,cmd.name):this.library.read(team,p.id)
        need(entry,'本团队没有这个工作流，请先在「工具 → 工作流」导入。')
        need(cmd||entry.version===p.version,stale)
        need(entry.enabled,'工作流尚未启用，请先在「工具 → 工作流」查看并启用。')
        need(this.db.get("SELECT count(*) n FROM group_external_runs WHERE session=? AND "+live,sid).n<16,'当前会话同时最多运行 16 个工作流。')
        const id=randomUUID()
        this.db.sql('INSERT INTO group_external_runs VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
          id,sid,team,binding,key,sig,entry.id,entry.version,entry.name,input,JSON.stringify(members),'planning','准备运行',null,Date.now())
        return id
      })
      this.enqueue(run)
    }else if(op==='stop'||op==='resume'){
      need(typeof p.run==='string',stale)
      run=p.run
      const r=this.db.get('SELECT * FROM group_external_runs WHERE id=? AND session=? AND team=? AND binding=?',run,sid,team,binding)
      need(r&&!['stopped','done'].includes(r.status),stale)
      if(op==='stop'){
        this.update(r,'stopped','已停止后续步骤，已创建的分工仍由原计划管理。')
        this.active.get(run)?.controller.abort()
        this.pending.delete(run)
      }else{
        this.checked(r)
        if(r.status==='failed')this.update(r,r.planId?'running':'planning','正在核对工作流进度')
        this.enqueue(run)
      }
    }else need(op==='list','未知的工作流操作。')
    const runs=this.runs(sid,team,binding)
    if(op==='command')return {matched:true,run,runs}
    return {items:this.library.list(team),runs,names:members.map(a=>a.name),item,run}
  }
  checked(r){
    const entry=this.library.read(r.team,r.script)
    need(entry?.enabled&&entry.version===r.version,changed)
    return entry
  }
  update(r,status,message){
    if(r.status===status&&r.message===message)return
    this.db.sql('UPDATE group_external_runs SET status=?,message=?,updated=? WHERE id=? AND status NOT IN (\'done\',\'stopped\')',
      status,message,Date.now(),r.id)
  }
  // Only active runs have a timer. A cold session with an outstanding
  // approval can be inspected without opening an agent or reading history.
  recover(){
    if(this.closed)return
    const rows=this.db.all('SELECT id FROM group_external_runs WHERE '+live+' ORDER BY updated')
    for(const row of rows)this.enqueue(row.id)
    this.arm()
  }
  arm(){
    if(this.closed||this.timer||!this.db.get('SELECT 1 FROM group_external_runs WHERE '+live+' LIMIT 1'))return
    this.timer=setTimeout(()=>{this.timer=null;this.recover()},2500)
    this.timer.unref?.()
  }
  enqueue(id){
    if(this.closed||this.active.has(id))return
    this.pending.add(id)
    this.pump()
  }
  pump(){
    while(!this.closed&&this.pending.size&&this.active.size<4){
      const id=this.pending.values().next().value
      this.pending.delete(id)
      const controller=new AbortController()
      const job=Promise.resolve().then(()=>this.advance(id,controller.signal)).catch(error=>{
        if(this.closed||controller.signal.aborted)return
        const message=error instanceof Notice?error.message:'工作流未完成，请检查脚本和运行环境。'
        this.update({id},'failed',message.slice(0,1000))
      }).finally(()=>{
        this.active.delete(id)
        if(!this.closed){this.arm();this.pump()}
      })
      this.active.set(id,{controller,job})
    }
  }
  async close(){
    this.closed=true
    clearTimeout(this.timer)
    this.pending.clear()
    for(const {controller} of this.active.values())controller.abort()
    await Promise.allSettled([...this.active.values()].map(({job})=>job))
    await this.engine?.close?.()
  }
  // Never infer success from the last message or a stale job. A receipt is
  // tied to the exact run, member, request text and public, verified reply.
  collect(r,wave){
    const wf=this.group.workflow,w=wf.read(wave.planId)
    need(w&&w.session===r.session&&w.team===r.team&&w.binding===r.binding,stale)
    need(w.state!=='discarded','本阶段的计划已撤销。')
    if(w.state==='draft'||w.draft.length)return {wait:'请在主会话确认计划。'}
    const requests=JSON.parse(wave.requests)
    need(requests.length===w.tasks.length&&requests.every(req=>w.tasks.some(t=>
      t.id===req.id&&t.member===req.actor&&t.task===req.task)),'原计划的成员或任务已修改，已停止自动推进。')
    if(w.state!=='done'){
      const blocked=this.db.get(`SELECT t.status FROM group_workflow_runs a JOIN team_session_runs b ON b.run=a.run
        JOIN threads t ON t.id=b.thread AND t.run=b.run WHERE a.workflow=? AND a.current=1 AND t.status NOT IN ('done','running','queued') LIMIT 1`,w.id)
      return blocked?{wait:'分工正在等待处理，请在主会话查看原计划。'}:{working:true}
    }
    const focus=wf.focus.get(w)
    if(focus&&focus.notice!=='已归档')return {wait:'请在主会话验收并完成当前阶段。'}
    const rows=wf.runs(w.id).filter(row=>row.current)
    const receipts=requests.map(({actor,...req})=>{
      const row=rows.find(v=>v.node===req.id)
      const answer=row?.status==='done'&&row.member===actor&&this.group.plan.answer(row)
      need(answer?.text?.trim()&&!answer.deleted&&(!this.group.quality||this.group.quality.passed(row.run)),
        '成员交付缺失或仍待核对，请检查原计划。')
      return {...req,result:answer.text,run:row.run,seq:answer.seq}
    })
    return {receipts}
  }
  evidence(r){
    const waves=this.db.all('SELECT * FROM group_external_waves WHERE run=? ORDER BY phase',r.id)
    const receipts=[]
    for(const wave of waves){
      const packet=this.collect(r,wave)
      need(packet.receipts,'前序交付或验收状态已变化，请检查原计划。')
      const stamp=hash(packet.receipts)
      if(wave.receipts)need(wave.receipts===stamp,'原交付内容已变化，请回到原计划核对。')
      else this.db.sql('UPDATE group_external_waves SET receipts=? WHERE run=? AND phase=?',stamp,r.id,wave.phase)
      receipts.push(...packet.receipts)
    }
    return {receipts,phase:waves.length+1}
  }
  async advance(id,signal){
    const r=this.db.get('SELECT * FROM group_external_runs WHERE id=? AND '+live,id)
    if(!r||this.closed)return
    const enabled=this.db.get('SELECT version,enabled FROM group_external_scripts WHERE id=? AND team=?',r.script,r.team)
    need(enabled?.enabled&&enabled.version===r.version,changed)
    if(r.planId){
      const wave=this.db.get('SELECT * FROM group_external_waves WHERE planId=? AND run=?',r.planId,id)
      need(wave,stale)
      const state=this.collect(r,wave)
      if(state.wait||state.working){
        const title='第 '+wave.phase+' 阶段 · '
        this.update(r,state.wait?'waiting':'running',title+(state.wait||'计划执行中'))
        return
      }
    }
    const script=this.checked(r)
    const {receipts,phase}=this.evidence(r)
    const entries=JSON.parse(r.members)
    const roster=()=>openMembers(this.db.snapshot(r.team,r.session,r.binding))
    const check=(revalidate=false)=>{
      signal.throwIfAborted()
      need(!this.closed&&this.db.get('SELECT 1 FROM group_external_runs WHERE id=? AND '+live+' AND planId IS ?',id,r.planId),stale)
      this.checked(r)
      need(hash(entries)===hash(roster()),'团队固定成员已变更，请核对后再运行。')
      need(this.group.current(r.session,r.binding).team===r.team,stale)
      if(revalidate&&phase>1)need(hash(this.evidence(r).receipts)===hash(receipts),'原交付已变化，未启动后续步骤。')
    }
    await this.scope(...scopeOf(r))
    signal.throwIfAborted()
    if(!this.ctx.agents.get(r.session))await this.ctx.sessionController?.resolveAgent(r.session)
    const parent=this.ctx.agents.get(r.session)
    check()
    need(parent&&parent.session?.id===r.session&&!parent.session.header?.origin,'请打开原团队主会话后再继续。')
    const packet=await this.execute({engine:this.engine.get(),parent,source:script.source,input:r.input,
      params:parameters(r.input),members:entries.map(m=>m.name),receipts,signal,name:r.name})
    check(!packet.requests.length)
    need(this.ctx.agents.get(r.session)===parent,stale)
    if(!packet.requests.length){
      this.update(r,'done',resultText(packet.value))
      return
    }
    need(receipts.length+packet.requests.length<=128,'一个工作流最多 128 项分工。')
    const requests=packet.requests.map(({id,member,task})=>{
      const matches=entries.filter(e=>e.name===member)
      need(matches.length===1,'找不到唯一的固定成员，请核对名称。')
      return {id,member,task,actor:matches[0].id}
    })
    // The hook is a private argument, never a route parameter. The same
    // transaction persists both the wave index and the normal plan record.
    const hook=w=>{
      check(true)
      need(this.ctx.agents.get(r.session)===parent,stale)
      this.db.sql('INSERT INTO group_external_waves VALUES(?,?,?,?,NULL)',id,phase,w.id,JSON.stringify(requests))
      const pending=w.state==='draft'
      this.db.sql('UPDATE group_external_runs SET status=?,planId=?,message=?,updated=? WHERE id=?',
        pending?'waiting':'running',w.id,'第 '+phase+' 阶段 · '+(pending?'请在主会话确认计划。':'计划执行中'),Date.now(),id)
    }
    await this.group.workflow.act({session:r.session,bindingId:r.binding,team:r.team,op:'draft',
      goal:'工作流「'+r.name+'」 · 第 '+phase+' 阶段'+(r.input?' · '+r.input.slice(0,500):''),
      tasks:requests.map(t=>({id:t.id,member:t.actor,task:t.task,after:[],phase:'batch_'+phase,phaseTitle:r.name}))
    },undefined,signal,hook)
  }
}

