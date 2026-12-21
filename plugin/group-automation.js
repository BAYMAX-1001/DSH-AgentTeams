import {randomUUID} from 'node:crypto'
import {field,need,Notice} from './store.js'
import {audit,gate} from './policy.js'
import {automationScope} from './automation-scope.js'

const minute=60000
const stale='自动化或团队会话已变化，请刷新后重试'
const changed='团队、成员权限或时区已变化，请核对后重新保存规则'
const unavailable='暂时无法核实原会话或模型，请检查 DSH 后重试'
const busy='原会话有待处理的消息、分工或审批，本次跳过'
const zone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone
const dueLimit=5*minute
const intervals=[15,30,60,180,360,720]

// Use the host's wall clock. Construct the next calendar date from its
// components so a DST transition cannot drift every subsequent run.
export function nextOccurrence(spec,now,previous=0){
  if(spec.cadence==='interval'){
    const step=spec.minutes*minute
    return previous?previous+(1+Math.floor((now-previous)/step))*step:now+step
  }
  const [hour,mins]=spec.time.split(':').map(Number),d=new Date(now)
  for(let day=0;day<8;day++){
    const at=new Date(d.getFullYear(),d.getMonth(),d.getDate()+day,hour,mins)
    if(at<=now||spec.cadence==='weekdays'&&[0,6].includes(at.getDay()))continue
    return +at
  }
  throw new Notice('请核对 DSH 主机时间')
}

function settings(p,snap){
  const {cadence,minutes,time,members}=p
  need(['daily','weekdays','interval'].includes(cadence),'请选择执行频率')
  if(cadence==='interval')need(intervals.includes(minutes),'请选择支持的间隔')
  else need(typeof time==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(time),'请填写有效的执行时间')
  need(Array.isArray(members)&&members.length>=1&&members.length<=3&&new Set(members).size===members.length,
    '请选择 1 至 3 位执行成员')
  const targets=members.map(id=>{
    const member=snap.agents.find(a=>a.id===id)
    need(member?.enabled&&id!==snap.leader,'只能选择本群已启用的执行成员')
    return {id,name:member.name}
  })
  const title=field(p.title,48)
  need(!/[\r\n]/.test(title),'规则名称不能换行')
  return {title,text:field(p.text,4000),targets,cadence,zone:zone(),...(cadence==='interval'?{minutes}:{time})}
}

// Bound only the read-only preparation. A late response has no dispatch
// callback. The sole admission point is the transaction in fire().
async function bounded(read){
  let timer
  const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Notice(unavailable)),10000)})
  try{return await Promise.race([read(),timeout])}
  finally{clearTimeout(timer)}
}

// Scheduled work belongs to one explicitly authorized native team root.
export class GroupAutomation{
  constructor(room,clock=Date.now){
    this.room=room
    this.db=room.db
    this.now=clock
    this.closed=false
    this.db.db.exec(`
      CREATE TABLE IF NOT EXISTS group_automations(
        id TEXT PRIMARY KEY,session TEXT NOT NULL,bindingId TEXT NOT NULL,team TEXT NOT NULL,
        scope TEXT NOT NULL,spec TEXT NOT NULL,revision INTEGER NOT NULL,enabled INTEGER NOT NULL,
        next INTEGER,lastSlot INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS group_automation_due ON group_automations(enabled,next);
      CREATE INDEX IF NOT EXISTS group_automation_source ON group_automations(session,bindingId);
      CREATE TABLE IF NOT EXISTS group_automation_log(
        rule TEXT NOT NULL REFERENCES group_automations(id) ON DELETE CASCADE,
        slot TEXT NOT NULL,planned INTEGER,created INTEGER NOT NULL,state TEXT NOT NULL,
        reason TEXT NOT NULL,runs TEXT NOT NULL,PRIMARY KEY(rule,slot));
      CREATE TABLE IF NOT EXISTS group_automation_pending(
        rule TEXT PRIMARY KEY REFERENCES group_automations(id) ON DELETE CASCADE,
        slot TEXT NOT NULL,runs TEXT NOT NULL);`)
  }
  close(){this.closed=true}
  get stopped(){return this.closed||this.room.closing||this.room.flow?.closing}
  current(p,session){
    need(!this.stopped&&p.session&&p.bindingId&&p.team,stale)
    const r=this.room.group.current(p.session,p.bindingId)
    need(r.team===p.team&&this.room.sessions.current(this.room.sessions.binding(p.session),session),stale)
    return r
  }
  rule(p){
    const row=this.db.get('SELECT * FROM group_automations WHERE id=? AND session=? AND bindingId=? AND team=?',
      field(p.id,64),p.session,p.bindingId,p.team)
    need(row&&p.revision===row.revision,stale)
    return row
  }
  history(row){
    // Resolve only public, acknowledged reply ids. The panel renders those
    // from the original group's feed, never a stale copy of a deleted reply.
    const logs=new Map()
    const entries=this.db.all(`SELECT l.slot,l.planned,l.created,l.state,l.reason,i.value requested,
      j.run,t.id thread,t.status,
      (SELECT json_extract(m.data,'$.to') FROM messages m WHERE m.thread=t.id
        AND json_extract(m.data,'$.kind')='user' ORDER BY m.seq LIMIT 1) name,
      (SELECT m.seq FROM messages m WHERE m.thread=t.id AND json_extract(m.data,'$.kind')='reply'
        AND json_extract(m.data,'$.run')=s.run AND json_extract(m.data,'$.agentId')=s.member
        AND json_extract(m.data,'$.mailId') IS NULL ORDER BY m.seq DESC LIMIT 1) reply,
      EXISTS(SELECT 1 FROM group_deliveries d WHERE d.run=s.run AND d.accepted IS NOT NULL) accepted
      FROM group_automation_log l LEFT JOIN json_each(l.runs) i
      LEFT JOIN team_session_runs s ON s.run=i.value AND s.kind='mention' AND s.session=? AND s.team=?
        AND s.request LIKE '["automation",%' AND json_extract(s.request,'$[1]')=l.rule
      LEFT JOIN threads t ON t.id=s.thread AND t.run=s.run AND t.owner=s.team
      LEFT JOIN jobs j ON j.thread=t.id AND j.run=t.run AND j.origin IS NULL
      WHERE l.rule=? ORDER BY l.rowid DESC,i.key`,row.session,row.team,row.id)
    for(const {slot,planned,created,state,reason,requested,run,thread,status,name,reply,accepted} of entries){
      if(!logs.has(slot))logs.set(slot,{planned,created,state,reason,jobs:[]})
      const {jobs}=logs.get(slot)
      if(!requested)continue
      if(!run){jobs.push({label:'原分工不可用'});continue}
      if(status==='done'){
        const visible=accepted&&reply&&!this.room.group.dispatch.withdrawn(row.session,'m:'+reply)
        jobs.push({run,thread,status,name,label:visible?'已交付':'交付不可用',reply:visible?'m:'+reply:undefined})
      }else{
        const {label,detail,advice}=this.room.group.control.summary(row.session,run)
        jobs.push({run,thread,status,name,label,detail,advice})
      }
    }
    return [...logs.values()]
  }
  list(p,session){
    const r=this.current(p,session),snap=this.db.snapshot(r.team),scope=automationScope(this.db,r)
    const rules=this.db.all('SELECT * FROM group_automations WHERE session=? AND bindingId=? AND team=? ORDER BY rowid DESC',
      r.session,r.bindingId,r.team).map(row=>{
      const spec=JSON.parse(row.spec)
      return {...spec,id:row.id,revision:row.revision,enabled:!!row.enabled,next:row.next,
        needsReview:row.scope!==scope||spec.zone!==zone(),history:this.history(row)}
    })
    return {session:r.session,team:r.team,bindingId:r.bindingId,scope,zone:zone(),intervals,approval:!!snap.approval,
      members:snap.agents.filter(a=>a.enabled&&a.id!==snap.leader).map(({id,name,model})=>({id,name,model})),rules}
  }
  async handle(p){
    field(p.session,128);field(p.team,50);field(p.bindingId,128)
    const {session}=await this.room.sessions.check(p.session,p.team)
    const r=this.current(p,session)
    if(p.op==='list')return this.list(p,session)
    need(['create','edit','enable','disable','run','delete'].includes(p.op),'未知的自动化操作')
    if(['enable','run','delete'].includes(p.op))need(p.confirmed===true,'请先确认自动化操作')
    if(p.op==='run'){
      const row=this.rule(p)
      need(p.scope===row.scope&&row.scope===automationScope(this.db,r)&&JSON.parse(row.spec).zone===zone(),changed)
      await this.fire(row,true)
    }else this.db.tx(()=>{
      const {op}=p,db=this.db
      const row=op==='create'?null:this.rule(p),id=row?.id||randomUUID()
      const scope=automationScope(db,r)
      if(row)db.sql('DELETE FROM group_automation_pending WHERE rule=?',id)
      if(op==='create'||op==='edit'){
        need(p.scope===scope,changed)
        const spec=settings(p,this.db.snapshot(r.team))
        if(!row){
          need(db.get('SELECT count(*) n FROM group_automations WHERE session=? AND bindingId=?',r.session,r.bindingId).n<12,
            '每个会话最多保存 12 条规则')
          db.sql('INSERT INTO group_automations(id,session,bindingId,team,scope,spec,revision,enabled) VALUES(?,?,?,?,?,?,1,0)',
            id,r.session,r.bindingId,r.team,scope,JSON.stringify(spec))
        }else db.sql('UPDATE group_automations SET scope=?,spec=?,revision=revision+1,enabled=0,next=NULL WHERE id=?',
          scope,JSON.stringify(spec),id)
      }else if(op==='delete')db.sql('DELETE FROM group_automations WHERE id=?',id)
      else{
        const spec=JSON.parse(row.spec),enable=op==='enable'
        need(!!row.enabled!==enable,stale)
        if(enable)need(p.scope===scope&&row.scope===scope&&spec.zone===zone(),changed)
        db.sql('UPDATE group_automations SET enabled=?,next=?,revision=revision+1 WHERE id=?',Number(enable),
          enable?nextOccurrence(spec,Math.max(this.now(),row.lastSlot)):null,id)
      }
      audit(db,'','用户',({create:'创建',edit:'修改',enable:'启用',disable:'停用',delete:'删除'})[op]+'团队自动化',id)
    })
    return this.list(p,session)
  }
  busy(sid){
    const agent=this.room.ctx.agents?.get?.(sid)
    if(agent&&(agent.status!=='idle'||agent.lifetimeSignal?.aborted||agent.inbox?.nextTurn?.length||agent.inbox?.nextStep?.length))return true
    return !!this.db.get(`SELECT 1 FROM threads WHERE status IN ('running','queued','approval','recovering')
      AND id IN (SELECT thread FROM team_session_runs WHERE session=? UNION SELECT thread FROM workspace_tasks WHERE source=?)
      UNION ALL SELECT 1 FROM group_dispatches WHERE session=? AND state IN ('sent','pending') LIMIT 1`,sid,sid,sid)
  }
  // Keep a durable high-water mark even when the last twelve log entries
  // have rolled over. A manual trigger never shifts the scheduled time.
  record(row,manual,state,reason='',runs=[],pause=false){
    const now=this.now(),spec=JSON.parse(row.spec)
    const planned=manual?null:row.next
    const slot=manual?'manual:'+row.revision:'timer:'+planned
    this.db.sql('INSERT INTO group_automation_log VALUES(?,?,?,?,?,?,?)',row.id,slot,planned,now,state,reason,JSON.stringify(runs))
    if(pause)this.db.sql('DELETE FROM group_automation_pending WHERE rule=?',row.id)
    if(row.enabled&&runs.length)this.db.sql('INSERT OR REPLACE INTO group_automation_pending VALUES(?,?,?)',row.id,slot,JSON.stringify(runs))
    this.db.sql(`DELETE FROM group_automation_log WHERE rule=? AND rowid NOT IN
      (SELECT rowid FROM group_automation_log WHERE rule=? ORDER BY rowid DESC LIMIT 12)`,row.id,row.id)
    const next=pause?null:manual?row.next:nextOccurrence(spec,Math.max(now,planned),planned)
    this.db.sql('UPDATE group_automations SET lastSlot=?,enabled=?,next=?,revision=revision+? WHERE id=?',
      planned??row.lastSlot,pause?0:row.enabled,next,Number(manual||pause),row.id)
    audit(this.db,'',manual?'用户':'调度器','团队自动化'+({started:'已提交',skipped:'已跳过',failed:'未启动'})[state],row.id+' '+reason)
  }
  // Check the last admitted batch independently of its display history.
  // Uncertain delivery, rejection and explicit stops must not keep spending.
  settle(){
    const {db}=this
    const pending=db.all(`SELECT p.rule,p.slot,
      max(CASE WHEN t.status IN ('running','approval','recovering','queued') THEN 1 ELSE 0 END) working,
      max(CASE WHEN t.status IN ('running','approval','recovering','queued','done') THEN 0 ELSE 1 END) failed
      FROM group_automation_pending p JOIN json_each(p.runs) i
      JOIN team_session_runs s ON s.run=i.value LEFT JOIN threads t ON t.id=s.thread AND t.run=s.run
      GROUP BY p.rule,p.slot`)
    for(const {rule,slot,working,failed} of pending){
      if(working&&!failed)continue
      db.tx(()=>{
        if(!db.sql('DELETE FROM group_automation_pending WHERE rule=? AND slot=?',rule,slot).changes||!failed)return
        db.sql('UPDATE group_automations SET enabled=0,next=NULL,revision=revision+1 WHERE id=?',rule)
        db.sql('UPDATE group_automation_log SET reason=? WHERE rule=? AND slot=?','本轮未完成，已停用定时执行。请核对后再启用。',rule,slot)
        audit(db,'','调度器','暂停未完成的团队自动化',rule)
      })
    }
  }
  reserve(row,spec,models,launches){
    const {room,db}=this,snap=db.snapshot(row.team)
    const targets=spec.targets.map(({id,name})=>{
      const actor=snap.agents.find(a=>a.id===id)
      need(actor?.enabled&&actor.id!==snap.leader&&actor.name===name,changed)
      const why=gate(db,snap,actor)
      need(!why,why)
      return actor
    })
    const text='【团队自动化 · '+spec.title+'】\n'+spec.text
    const batch=randomUUID()
    let root
    for(const [slot,member] of targets.entries()){
      let task
      const thread=room.flow.start({owner:snap.id,target:member.id,targetName:member.name,text,approval:!!member.approval},
        models,null,{parentSession:row.session,groupTarget:true,defer:true,onBegin:t=>{
          task={...t,title:text.slice(0,60)}
          root??=t.run
          room.sessions.record(t,row.session,'mention',member.id,JSON.stringify(['automation',row.id,batch,slot]),row.scope)
          if(targets.length>1){
            if(!slot)db.sql('INSERT INTO group_plans VALUES(?,?,?,?,?)',root,row.session,row.team,row.bindingId,text)
            db.sql('INSERT INTO group_steps(run,root,slot,stage,todo) VALUES(?,?,?,1,?)',t.run,root,slot,text)
          }
        }})
      const input=JSON.parse(db.get('SELECT payload FROM jobs WHERE run=? AND thread=?',task.run,thread).payload)
      need(db.sql("UPDATE threads SET status='running',pid=? WHERE id=? AND run=? AND status='queued'",process.pid,thread,task.run).changes,stale)
      launches.push({task,input})
    }
  }
  async fire(row,manual=false){
    const {db,room}=this
    const eligible=()=>{
      const fresh=db.get('SELECT * FROM group_automations WHERE id=?',row.id)
      const same=fresh&&fresh.revision===row.revision&&fresh.scope===row.scope
      if(manual)need(same&&fresh.next===row.next,stale)
      return same&&(manual||fresh.enabled&&fresh.next===row.next&&row.next<=this.now())
    }
    const launches=[]
    try{
      const {session,models}=await bounded(async()=>{
        const models=await room.runtime.catalog()
        if(this.stopped)throw new Notice(stale)
        const {session}=await room.sessions.check(row.session,row.team)
        return {session,models}
      })
      if(this.stopped)return
      db.tx(()=>{
        if(!eligible())return
        const r=this.current(row,session),spec=JSON.parse(row.spec)
        need(row.scope===automationScope(db,r)&&spec.zone===zone(),changed)
        if(!manual&&this.now()-row.next>dueLimit)
          return this.record(row,false,'skipped','错过执行时间超过 5 分钟，未补发')
        if(this.busy(row.session))return this.record(row,manual,'skipped',busy)
        this.reserve(row,spec,models,launches)
        this.record(row,manual,'started','',launches.map(l=>l.task.run))
      })
    }catch(e){
      if(this.stopped)return
      // Any partially reserved batch was rolled back. Never pass the
      // remaining array to launch(), even when the last member failed.
      db.tx(()=>{
        if(eligible())this.record(row,manual,'failed',e instanceof Notice?e.message:unavailable,[],true)
      })
      return
    }
    for(const {task,input} of launches)room.flow.launch(task,input)
  }
  tick(){
    if(this.stopped)return
    if(this.ticking)return this.ticking
    const work=async()=>{
      if(this.stopped)return
      this.settle()
      const due=this.db.all('SELECT * FROM group_automations WHERE enabled=1 AND next<=? ORDER BY next,rowid LIMIT 16',this.now())
      for(const row of due){
        if(this.stopped)return
        try{await this.fire(row)}
        catch{if(!this.stopped)this.room.ctx.logger?.warn?.('团队自动化检查失败，请核对本地数据库。')}
      }
    }
    const {agents}=this.room.ctx
    this.ticking=Promise.resolve().then(()=>agents?.withoutInitiator?agents.withoutInitiator(work):work())
      .finally(()=>{this.ticking=null})
    return this.ticking
  }
}
