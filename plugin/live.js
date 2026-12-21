import {audit,gate} from './policy.js'
import {need,Notice} from './store.js'
import {randomUUID} from 'node:crypto'

// The request id is a delivery receipt, never the identity of the author.
// Only a message previously accepted by this project can join its worker turn.
export class LiveWork {
  constructor(db){
    this.db=db
    this.turns=new Map()
  }
  start(run,slot,agent,request){
    this.db.sql(`INSERT INTO work_times VALUES(?,?,?,?,?,NULL,NULL,NULL)
      ON CONFLICT(run,slot) DO UPDATE SET agent=excluded.agent,request=excluded.request,
      started=CASE WHEN work_times.request=excluded.request THEN work_times.started ELSE excluded.started END,
      ended=NULL,error=NULL,tokens=CASE WHEN work_times.request=excluded.request THEN work_times.tokens ELSE NULL END`,
      run,slot,agent,request,Date.now())
  }
  failed(run,slot,error){
    const why=error instanceof Notice?error.message:'请求失败，请在成员会话查看详情'
    this.db.sql('UPDATE work_times SET ended=?,error=? WHERE run=? AND slot=?',Date.now(),why.slice(0,600),run,slot)
  }
  finish(run,slot,request,reply){
    this.db.sql('UPDATE work_times SET ended=?,tokens=coalesce(tokens,?),error=NULL WHERE run=? AND slot=? AND request=?',
      Date.now(),reply.tokens||null,run,slot,request)
    for(const id of reply.applied||[]){
      this.db.sql("UPDATE project_mail SET state='done' WHERE id=? AND run=? AND src='' AND state='queued' AND EXISTS (SELECT 1 FROM live_mail WHERE id=? AND request=?)",id,run,id,request)
    }
  }
  watch(agent,task,a,slot,request,signal){
    const key=task.run+'/'+a.id
    const entry={agent,task,a,slot,request,signal}
    this.turns.set(key,entry)
    return ()=>{if(this.turns.get(key)===entry)this.turns.delete(key)}
  }
  deliver(id){
    if(!id)return
    const db=this.db
    const m=db.get(`SELECT m.* FROM project_mail m JOIN projects p ON p.run=m.run AND p.round=m.round
      WHERE m.id=? AND m.src='' AND m.state='queued' AND p.phase='work' AND p.paused=0
      AND NOT EXISTS(SELECT 1 FROM live_mail WHERE id=m.id)`,id)
    const live=m&&this.turns.get(m.run+'/'+m.dst)
    if(!live)return
    const {agent,task,a,slot,request,signal}=live, session=agent.session.id
    if(signal.aborted||agent.status!=='running'||!agent.steer||gate(db,task.snap,a))return
    const current=db.get(`SELECT s.info,p.nodes FROM stages s JOIN projects p ON p.run=s.run JOIN threads t ON t.run=s.run
      JOIN links l ON l.agent=s.agent AND l.thread=t.id
      WHERE l.session=? AND t.id=? AND t.status='running' AND s.slot=? AND s.agent=? AND s.request=? AND s.state='running'`,
      session,task.id,slot,m.dst,request)
    if(!current||JSON.parse(current.info).phase!=='执行任务'||!JSON.parse(current.nodes).some(n=>
      n.id===a.id&&!n.archived&&!n.workerState&&!n.held&&n.claimed!==false))return
    const events=agent.session.snapshotEvents()
    const primary=events.find(e=>e.type==='user/message'&&e.data.source?.rpcId===request)
    if(!primary||events.some(e=>e.seq>primary.seq&&e.type==='turn/end'))return
    // The identity check and the synchronous next-step enqueue must be adjacent.
    // A separate awaited prompt can otherwise race a finishing turn and wake an extra one.
    const content=Object.freeze([Object.freeze({type:'text',text:'用户在执行中给你的补充要求，请整合进本次完整交付：'+m.body})])
    const input=Object.freeze({role:'user',id:randomUUID(),content,source:Object.freeze({kind:'user',rpcId:id})})
    db.sql("INSERT INTO live_mail VALUES(?,?,?,'admitting')",id,request,session)
    try{
      agent.steer(input)
      db.sql("UPDATE live_mail SET status='accepted' WHERE id=?",id)
      audit(db,task.id,'用户','运行中补充已入队',a.name)
    }catch{
      db.sql("UPDATE live_mail SET status='check' WHERE id=?",id)
    }
  }
  verify(run,request,session,relevant){
    const receipts=new Set(this.db.all(`SELECT l.id FROM live_mail l JOIN project_mail m ON m.id=l.id
      WHERE m.run=? AND l.request=? AND l.session=? AND m.src='' AND m.state!='cancelled'`,run,request,session).map(r=>r.id))
    const ids=[]
    const last=relevant.findLast(e=>e.type==='assistant/message')
    for(const e of relevant){
      if(e.type!=='user/message'||e.data.source?.kind!=='user')continue
      const id=e.data.source.rpcId
      need(receipts.has(id)&&!ids.includes(id),'会话已收到外部消息，请检查原会话')
      need(last&&last.seq>e.seq,'补充已收到，尚未得到成员答复，请核对会话')
      ids.push(id)
    }
    return ids
  }
  decorate(d){
    const times=new Map(this.db.all('SELECT * FROM work_times WHERE run=?',d.run).map(row=>[row.slot,row]))
    const stages=d.stages.map(s=>{
      const r=times.get(s.stageSlot||s.slot)
      if(!r||s.stats)return s
      return {...s,stats:{started:r.started,elapsedMs:Math.max(0,(r.ended??Date.now())-r.started),tokens:r.tokens,error:r.error}}
    })
    const rows=d.messages.some(m=>m.mailId&&m.kind==='user')?this.db.all(`SELECT m.id,m.state,m.dst,m.run,l.status FROM project_mail m
      JOIN jobs j ON j.run=m.run LEFT JOIN live_mail l ON l.id=m.id WHERE m.src='' AND j.thread=?`,d.id):[]
    const mail=new Map(rows.map(m=>[m.id,m]))
    const messages=d.messages.map(m=>{
      const record=mail.get(m.mailId)
      if(!record)return m
      if(record.state==='done')return {...m,delivery:'已整合',deliveryReason:record.status?'已核对本轮补充与成员回复':'成员已处理补充并更新交付'}
      if(record.state==='cancelled')return {...m,delivery:'已取消',deliveryReason:'成员已停止，原补充不会转交给其他成员'}
      const n=stages.find(s=>!s.archived&&s.claimed!==false&&s.agent===record.dst&&s.phase==='执行任务')
      const paused=d.collab?.paused||n?.held
      if(record.run!==d.run||!['approval','running'].includes(d.status))return {...m,delivery:'待核对',deliveryReason:'本轮已中断，尚未确认处理结果'}
      if(record.status==='accepted')return {...m,delivery:'已入收件箱',deliveryReason:'等待成员在下一步整合'}
      return {...m,delivery:'已排队',deliveryReason:paused?'继续任务后处理':record.status?'正在核对原会话回执':'成员空闲后会处理，依赖此结果的步骤将等待'}
    })
    return {...d,stages,messages}
  }
}
