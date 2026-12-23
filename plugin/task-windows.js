import {createHash,randomUUID} from 'node:crypto'
import {installEvidence} from './task-evidence.js'
import {SourceControl} from './source-control.js'
import {repository} from './browser-locations.js'
import {address} from './flow.js'
import {audit,gate} from './policy.js'
import {field,need,Notice} from './store.js'

const inaccessible='当前会话不属于这项工作区任务，请从原入口重新打开'
const stale='任务或轮次已变更，请刷新后重试'
const busy=new Set(['running','approval','recovering'])
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const requestKey=(session,request)=>digest(['workspace',session,request])
const rowSQL='SELECT w.*,t.owner,t.run,t.status,t.updated taskUpdated,p.round,p.phase,p.revision projectRevision,j.waiting '+
  'FROM workspace_tasks w JOIN threads t ON t.id=w.thread JOIN jobs j ON j.thread=w.thread AND j.run=t.run AND j.origin IS NULL '+
  'LEFT JOIN projects p ON p.run=t.run '
const reason={blocked:'任务暂未完成，请在任务窗口核对阻塞原因。',interrupted:'任务已中断，可在原任务窗口恢复。',rejected:'本轮审批未通过。'}

function schema(db){
  db.db.exec(`
    CREATE TABLE IF NOT EXISTS workspace_tasks(
      thread TEXT PRIMARY KEY REFERENCES threads(id),binding TEXT NOT NULL,source TEXT NOT NULL,
      session TEXT UNIQUE NOT NULL,title TEXT NOT NULL,archived INTEGER DEFAULT 0,revision INTEGER DEFAULT 1,
      created INTEGER NOT NULL,updated INTEGER NOT NULL,approval INTEGER NOT NULL,ready INTEGER DEFAULT 0,fallback INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS workspace_code_tasks(thread TEXT PRIMARY KEY REFERENCES workspace_tasks(thread));
    CREATE TABLE IF NOT EXISTS workspace_code_roots(thread TEXT PRIMARY KEY REFERENCES workspace_code_tasks(thread),root TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS workspace_task_source ON workspace_tasks(binding,source,updated);
    CREATE TABLE IF NOT EXISTS workspace_task_requests(
      session TEXT NOT NULL,request TEXT NOT NULL,fingerprint TEXT NOT NULL,thread TEXT NOT NULL REFERENCES workspace_tasks(thread),
      run TEXT NOT NULL REFERENCES jobs(run),round INTEGER,kind TEXT NOT NULL,target TEXT,body TEXT,state TEXT NOT NULL,
      mailId TEXT,created INTEGER NOT NULL,PRIMARY KEY(session,request)
    );
    CREATE INDEX IF NOT EXISTS workspace_task_queue ON workspace_task_requests(run,state);
    CREATE TABLE IF NOT EXISTS workspace_task_outbox(
      id INTEGER PRIMARY KEY,thread TEXT NOT NULL REFERENCES workspace_tasks(thread),run TEXT NOT NULL REFERENCES jobs(run),
      round INTEGER NOT NULL,source TEXT NOT NULL,status TEXT NOT NULL,text TEXT NOT NULL,created INTEGER NOT NULL,delivered INTEGER,
      UNIQUE(thread,run,round,source,status)
    );
    CREATE INDEX IF NOT EXISTS workspace_outbox_source ON workspace_task_outbox(source,id);
  `)
}

// A task keeps its original recipient and its own reserved DSH session. The
// local request, task, route reservation and job commit in Store.begin together.
export class TaskWindows{
  constructor(flow,workspace){
    this.flow=flow
    this.db=flow.db
    this.workspace=workspace
    this.opening=new Map()
    schema(this.db)
    installEvidence(this.db)
    this.source=new SourceControl(this)
    // Closing between finish() and notification must not lose the result.
    for(const row of this.db.all(rowSQL+"WHERE t.status IN ('done','interrupted','rejected','blocked') AND NOT EXISTS "+
      '(SELECT 1 FROM workspace_task_outbox o WHERE o.thread=w.thread AND o.run=t.run AND o.round=coalesce(p.round,1) AND o.status=t.status)'))
      this.onSettled(row.thread,row.run)
  }
  bindingForThread(thread){
    return thread?this.db.get('SELECT binding FROM workspace_tasks WHERE thread=?',thread)?.binding:undefined
  }
  row(thread){
    const row=this.db.get(rowSQL+'WHERE w.thread=?',field(thread,50))
    need(row,inaccessible)
    return row
  }
  route(session,binding){
    const id=field(session,128)
    const route=this.workspace.route(id)
    const key=binding||route?.bindingId||route?.binding
    need(route&&key&&(route.bindingId||route.binding)===key,inaccessible)
    const checked=this.workspace.verify(key,id)
    need(checked&&!checked.denied&&(checked.sessionId||checked.session)===id&&!checked.pending,inaccessible)
    return checked
  }
  checkScope(p,r){
    need((p.bindingId==null||p.bindingId===r.bindingId)&&(p.bindingRevision==null||p.bindingRevision===r.bindingRevision)&&
      (p.workspaceId==null||p.workspaceId===r.workspaceId)&&(p.team==null||p.team===r.team)&&
      (p.owner==null||p.owner===r.team),stale)
  }
  taskRoute(row){
    const route=this.workspace.route(row.session)
    need(route&&!route.denied&&route.kind==='task'&&route.thread===row.thread&&route.run===row.run&&
      route.team===row.owner&&route.bindingId===row.binding&&route.sourceSession===row.source&&
      (!row.ready||!route.pending),route?.denied||inaccessible)
    return route
  }
  guard(p,{read=false}={}){
    const id=field(p.id??p.thread,50)
    if(!this.bindingForThread(id))return
    const row=this.row(id)
    const r=this.route(p.session,row.binding)
    this.checkScope(p,r)
    const task=r.kind==='task'
    need(row.owner===r.team&&(task?r.thread===row.thread&&p.session===row.session:
      r.kind==='team'&&row.source===p.session),inaccessible)
    if(!read){
      this.source.assertFree(id)
      need(row.run===p.run&&(p.windowRevision==null||p.windowRevision===row.revision)&&
        (p.round==null||p.round===(row.round||1)),stale)
      need(!row.archived&&!r.archived,'任务已归档，请先恢复窗口')
      need(task||r.active,inaccessible)
      if(!task)this.taskRoute(row)
    }
    return row
  }
  summary(row,workspaceId=this.workspace.get(row.binding)?.workspaceId){
    const session=row.ready?row.session:null
    const queue=this.flow.queueState?.(row.thread)||{queued:false,position:0,paused:false,limit:2}
    const code=this.source.isCode(row.thread)
    return {id:row.thread,thread:row.thread,title:row.title,owner:row.owner,team:row.owner,run:row.run,status:row.status,
      revision:row.revision,windowRevision:row.revision,round:row.round||1,projectRevision:row.projectRevision,
      workspaceId,code,...code?{validation:this.source.verify.summary(row)}:{},bindingId:row.binding,sourceSession:row.source,
      session,sessionId:session,archived:!!row.archived,fallback:!!row.fallback,created:row.created,
      updated:Math.max(row.updated,row.taskUpdated),...queue}
  }
  decorate(d){
    if(this.bindingForThread(d.id))d.window=this.summary(this.row(d.id))
    return d
  }
  listTasks(p){
    const route=this.route(p.session)
    this.checkScope(p,route)
    const binding=route.bindingId||route.binding
    const task=route.kind==='task'
    need(task||route.kind==='team',inaccessible)
    const rows=this.db.all(rowSQL+'WHERE w.binding=? AND t.owner=? AND '+(task?'w.thread=? AND w.session=?':'w.source=?')+
      ' ORDER BY max(w.updated,t.updated) DESC,w.rowid DESC',binding,route.team,...(task?[route.thread,p.session]:[p.session]))
    const tasks=rows.map(row=>this.summary(row,route.workspaceId))
    const receipts=task?[]:this.db.all('SELECT o.id,o.thread,o.run,o.round,o.status,o.text,o.created,w.title,'+
      'CASE WHEN w.ready THEN w.session END session FROM workspace_task_outbox o JOIN workspace_tasks w ON w.thread=o.thread '+
      'WHERE w.binding=? AND w.source=? AND o.source=w.source ORDER BY o.id DESC',binding,p.session)
    if(receipts.length)this.db.sql('UPDATE workspace_task_outbox SET delivered=? WHERE source=? AND delivered IS NULL AND id<=?',Date.now(),p.session,receipts[0].id)
    return {tasks,receipts,currentTask:task?tasks[0]||null:null}
  }
  rejectPending(row){
    const pending=this.db.all("SELECT * FROM workspace_task_requests WHERE run=? AND state='queued' ORDER BY rowid",row.run)
    if(!pending.length)return
    const agents=JSON.parse(this.db.get('SELECT snapshot FROM threads WHERE id=?',row.thread).snapshot).agents
    for(const req of pending){
      const name=agents.find(a=>a.id===req.target)?.name||'该成员'
      this.db.sql("UPDATE workspace_task_requests SET state='rejected' WHERE session=? AND request=?",req.session,req.request)
      this.db.log(row.thread,{kind:'notice',run:row.run,text:name+' 的补充未送达，本轮已结束。原文：'+req.body})
    }
  }
  onSettled(id,run){
    if(!this.bindingForThread(id))return
    const row=this.row(id)
    if(row.run!==run||busy.has(row.status))return
    const round=row.round||1
    if(this.source.isCode(id))this.source.verify.settled(row)
    let text=reason[row.status]
    if(row.status==='done'){
      // Only a real final response goes into the source's result card. Do not
      // send planning transcripts, raw tool output or attachments to a room.
      const last=this.db.get("SELECT data FROM messages WHERE thread=? AND json_extract(data,'$.run')=? AND json_extract(data,'$.kind')='reply' ORDER BY seq DESC LIMIT 1",id,run)
      const reply=last&&JSON.parse(last.data)
      text=reply?.text?.trim().slice(0,1800)||'任务已完成，请打开任务查看交付记录。'
    }
    if(!text)return
    // A blocked or interrupted job can resume. Keep its queued instructions
    // until it resumes or a new run explicitly supersedes it.
    if(row.status==='done'||row.status==='rejected')this.db.tx(()=>this.rejectPending(row))
    const written=this.db.sql('INSERT OR IGNORE INTO workspace_task_outbox(thread,run,round,source,status,text,created) VALUES(?,?,?,?,?,?,?)',
      id,run,round,row.source,row.status,text,row.taskUpdated).changes
    if(written)audit(this.db,id,'工作区','已为原会话保存任务结果',row.status)
  }
  // Concurrent clicks and the executor share a single open operation. Only
  // an explicitly classified host failure may use the in-panel fallback.
  ensure(row){
    const key=row.thread
    if(this.opening.has(key))return this.opening.get(key)
    const open=Promise.resolve().then(async()=>{
      const current=this.row(key)
      const {binding,thread,title,source,session}=current
      need(current.binding===row.binding&&session===row.session,inaccessible)
      let value
      try{value=await this.workspace.taskSession(binding,thread,title,source)}
      catch(e){
        if(e?.allowWorkspaceFallback!==true)throw e
        const origin=this.route(source,binding)
        need(origin.active&&origin.team===current.owner,inaccessible)
        this.db.sql('UPDATE workspace_tasks SET ready=0,fallback=1 WHERE thread=? AND session=?',thread,session)
        audit(this.db,thread,'工作区','使用主窗口内的任务标签','原生会话暂不可用',thread+'-workspace-fallback')
        return null
      }
      need((value.session||value.sessionId)===session,inaccessible)
      const r=this.route(session,binding)
      need(r.kind==='task'&&r.thread===thread&&r.team===current.owner&&r.sourceSession===source,inaccessible)
      this.db.sql('UPDATE workspace_tasks SET ready=1,fallback=0 WHERE thread=? AND session=?',thread,session)
      return session
    }).finally(()=>{if(this.opening.get(key)===open)this.opening.delete(key)})
    this.opening.set(key,open)
    return open
  }
  async prepareRun(task,signal){
    signal.throwIfAborted()
    const row=this.row(task.id)
    need(row.run===task.run&&row.binding===task.workspaceBinding&&row.owner===task.snap.id&&!row.archived,stale)
    const session=await this.ensure(row)
    signal.throwIfAborted()
    const current=this.row(task.id)
    need(current.run===task.run&&!current.archived&&current.status==='running',stale)
    const binding=this.workspace.get(row.binding)
    task.parentSession=session||binding?.session
    const r=this.route(task.parentSession,row.binding)
    need(r.team===task.snap.id&&(session?r.kind==='task'&&r.thread===task.id:r.kind==='team'&&r.active),inaccessible)
    const live=this.db.snapshot(task.snap.id)
    need(live.leader===task.snap.leader&&task.snap.agents.every(a=>live.agents.some(m=>m.id===a.id)),'负责人或成员授权已改变，请核对原任务')
    task.title=row.title
    if(this.source.isCode(task.id))await this.source.prepare(task,current,signal)
  }
  response(row,request){
    const task=this.summary(row)
    const data={id:row.thread,thread:row.thread,team:row.owner,run:request?.run||row.run,task,
      session:task.session,sessionId:task.session,workspaceId:task.workspaceId,sourceSession:row.source,fallback:task.fallback}
    if(request){
      const mail=request.mailId&&this.db.get('SELECT state FROM project_mail WHERE id=?',request.mailId)
      const actor=request.target&&JSON.parse(this.db.get('SELECT snapshot FROM threads WHERE id=?',row.thread).snapshot).agents.find(a=>a.id===request.target)
      Object.assign(data,{requestId:request.request,target:request.target,name:actor?.name,mailId:request.mailId,
        delivery:mail?.state==='cancelled'?'已取消':mail?.state==='done'?'已整合':request.state==='queued'||mail?'已排队':request.state==='submitted'?'已提交':request.state==='rejected'?'未送达':'已记录'})
    }
    return data
  }
  async openTask(p){
    const row=this.guard({...p,id:field(p.thread||p.id,50)},{read:true})
    need(row,inaccessible)
    if(!row.archived)await this.ensure(row)
    return this.response(this.guard({...p,id:row.thread},{read:true}))
  }
  archiveTask(p){
    const id=field(p.thread||p.id,50)
    this.source.assertFree(id)
    need(typeof p.archived==='boolean','请选择归档或恢复')
    this.db.tx(()=>{
      const row=this.guard({...p,id},{read:true})
      need(row&&row.run===p.run&&row.revision===p.windowRevision,stale)
      need(!busy.has(row.status)&&!this.flow.active.has(id),'请先结束或停止任务再归档')
      if(!!row.archived===p.archived)return
      need(this.db.sql('UPDATE workspace_tasks SET archived=?,revision=revision+1,updated=? WHERE thread=? AND revision=?',
        Number(p.archived),Date.now(),id,row.revision).changes,stale)
      audit(this.db,id,'用户',p.archived?'归档任务窗口':'恢复任务窗口')
    })
    return this.response(this.row(id))
  }
  request(p,kind){
    const session=field(p.session,128),request=field(p.requestId,180)
    const text=field(p.text,16000)
    const title=kind==='create'?field(p.title||text.slice(0,60),100).replace(/\s+/g,' '):''
    const acceptance=kind==='create'?field(p.acceptance??'',4000,true):''
    const fingerprint=digest([kind,p.thread||'',p.run||'',text,title,acceptance,p.target||'',!!p.approval,
      p.file&&[p.file.name,p.file.data],Array.isArray(p.image)?p.image.map(i=>[i.name,i.mediaType,i.data]):p.image&&[p.image.name,p.image.mediaType,p.image.data],...(p.code===true?['code']:[]),...(p.verify?[p.verify]:[])])
    const prior=this.db.get('SELECT * FROM workspace_task_requests WHERE session=? AND request=?',session,request)
    need(!prior||prior.fingerprint===fingerprint,'相同发送编号对应不同的任务或内容')
    return {session,request,text:acceptance?field(text+'\n验收要求：'+acceptance,16000):text,title,fingerprint,prior}
  }
  record(req,row,kind,target,state,body=null,mailId=null){
    this.db.sql('INSERT INTO workspace_task_requests VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
      req.session,req.request,req.fingerprint,row.thread,row.run,row.round||1,kind,target||null,body,state,mailId,Date.now())
  }
  result(req){
    const request=this.db.get('SELECT * FROM workspace_task_requests WHERE session=? AND request=?',req.session,req.request)
    const row=this.guard({id:request.thread,session:req.session},{read:true})
    need(row,inaccessible)
    return this.response(row,request)
  }
  async createTask(p,models){
    need(p.confirmed===true&&!p.thread,'请确认任务说明后再创建主任务')
    need(p.code===undefined||typeof p.code==='boolean','请选择是否创建代码副本')
    need(p.verify===undefined||p.code===true&&['once','repair'].includes(p.verify),'请在代码任务中确认自动验证选项')
    const req=this.request(p,'create')
    const route=this.route(req.session)
    need(route.active&&route.kind==='team','请从当前团队会话确认新任务')
    this.checkScope(p,route)
    if(req.prior){
      const row=this.guard({id:req.prior.thread,session:req.session},{read:true})
      if(!row.archived&&!row.ready)await this.ensure(row)
      return this.result(req)
    }
    const binding=route.bindingId||route.binding
    const session='session-'+randomUUID()
    const id=this.flow.start({owner:route.team,text:req.text,approval:!!p.approval,file:p.file,image:p.image,target:p.target,targetName:p.targetName},models,null,{
      workspaceBinding:binding,parentSession:session,
      onBegin:task=>{
        const current=this.route(req.session,binding)
        need(current.active&&current.team===task.snap.id,inaccessible)
        const now=Date.now()
        this.db.sql('INSERT INTO workspace_tasks(thread,binding,source,session,title,created,updated,approval) VALUES(?,?,?,?,?,?,?,?)',
          task.id,binding,req.session,session,req.title,now,now,Number(!!p.approval))
        if(p.code===true){
          // The exact source chosen at creation remains the destination for
          // review, apply and rollback, even after the chat is rebound.
          const root=repository({db:this.db,workspace:this.workspace},current)
          this.db.sql('INSERT INTO workspace_code_tasks VALUES(?)',task.id)
          this.db.sql('INSERT INTO workspace_code_roots VALUES(?,?)',task.id,root)
        }
        if(p.verify)this.source.verify.arm(task.id,task.run,p.verify)
        this.db.sql('UPDATE threads SET title=? WHERE id=?',req.title,task.id)
        const reserved=this.workspace.reserveTask(binding,task.id,req.title,req.session,session)
        need((reserved.session||reserved.sessionId)===session,inaccessible)
        this.record(req,{thread:task.id,run:task.run},'create',p.target,'submitted')
        audit(this.db,task.id,'用户','新建工作区主任务',req.title)
      }
    })
    await this.ensure(this.row(id))
    return this.result(req)
  }
  async followTask(p,models){
    const id=field(p.thread||p.id,50)
    const req=this.request({...p,thread:id},'follow')
    if(req.prior)return this.result(req)
    const row=this.guard({...p,id})
    need(row,inaccessible)
    const detail=this.db.detail(id)
    const {text,member}=address(detail.snapshot,p)
    const leader=detail.snapshot.leader
    const target=member?.id||leader
    const actor=detail.snapshot.agents.find(m=>m.id===target)
    const why=gate(this.db,detail.snapshot,actor)
    need(!why,why)
    need(this.db.snapshot(row.owner).agents.some(m=>m.id===target),'该成员已移出团队')
    if(!busy.has(row.status)){
      this.source.assertEditable(id)
      this.onSettled(id,row.run)
      this.flow.start({thread:id,owner:row.owner,text,target,targetName:actor.name,approval:!!(row.approval||p.approval),file:p.file,image:p.image},models,null,{
        workspaceBinding:row.binding,parentSession:row.session,
        onBegin:task=>{
          this.rejectPending(row)
          need(this.db.sql('UPDATE workspace_tasks SET revision=revision+1,updated=? WHERE thread=? AND revision=? AND archived=0',
            Date.now(),id,row.revision).changes,stale)
          this.record(req,{thread:id,run:task.run},'follow',target,'submitted')
        }
      })
      return this.result(req)
    }
    need(row.status!=='recovering'&&!p.file&&!p.image,'执行中仅可补充文字，附件请在任务窗口单独上传')
    need(p.revision==null||p.revision===row.projectRevision,stale)
    need(!detail.waiting?.slot?.startsWith('final')&&row.phase!=='review','当前交付已进入验收，请处理验收后继续')
    const body=field(text,4000)
    const job=JSON.parse(this.db.get('SELECT payload FROM jobs WHERE run=?',row.run).payload)
    const direct=job.target||(!job.collaboration?leader:null)
    if(!member||direct){
      need(!member||member.id===direct,'本轮仅执行指定成员的任务，请在本轮结束后联系其他成员')
      this.db.tx(()=>{
        this.flow.intervene(id,body)
        this.record(req,row,'follow',member?.id,'recorded')
      })
    }else if(member.id===leader){
      this.db.tx(()=>{
        const mailId='window-'+requestKey(req.session,req.request)
        this.record(req,row,'leader',target,'recorded',body,mailId)
        this.db.log(id,{kind:'user',run:row.run,text:body,toId:target,to:member.name,
          mailId,delivery:'已记录'})
        audit(this.db,id,'用户','向本任务负责人补充要求')
      })
    }else if(row.phase==='work'){
      const mailId=this.flow.collab.direct({id,run:row.run,round:row.round,revision:p.revision,agent:target,text:body,requestId:requestKey(req.session,req.request)})
      this.record(req,row,'member',target,'submitted',null,mailId)
      this.flow.live?.deliver(mailId)
    }else{
      this.db.tx(()=>{
        const pending=this.db.get("SELECT count(*) n FROM workspace_task_requests WHERE run=? AND round=? AND state='queued'",row.run,row.round||1)
        need(pending.n<6,'本轮消息已达上限，请等待验收')
        this.record(req,row,'member',target,'queued',body)
        this.db.log(id,{kind:'notice',run:row.run,text:'已保存给 '+member.name+' 的补充，待本轮分工确认后投递。'})
        audit(this.db,id,'用户','保存待分工补充',member.name)
      })
    }
    return this.result(req)
  }
  memberInstructions(task,a){
    if(!task.workspaceBinding)return
    const row=this.row(task.id)
    need(row.binding===task.workspaceBinding&&row.run===task.run&&row.status==='running'&&!row.archived,stale)
    this.taskRoute(row)
    need(this.db.get('SELECT 1 FROM roster WHERE team=? AND agent=?',row.owner,a.id),'该成员已移出团队')
    if(a.id!==task.snap.leader)return
    const entries=this.db.all("SELECT body FROM workspace_task_requests WHERE run=? AND round=? AND kind='leader' AND target=? ORDER BY rowid",
      task.run,row.round||1,a.id)
    if(entries.length)return '用户定向给本轮负责人的要求：\n'+entries.map(x=>x.body).join('\n')
  }
  flushPending(task){
    if(!task.workspaceBinding)return
    const row=this.row(task.id)
    need(row.binding===task.workspaceBinding&&task.run===row.run&&!row.archived,stale)
    const db=this.db
    const requests=db.all("SELECT * FROM workspace_task_requests WHERE thread=? AND run=? AND state='queued' ORDER BY rowid",task.id,task.run)
    for(const req of requests){
      try{
        need(req.round===row.round,stale)
        const mailId=this.flow.collab.direct({id:task.id,run:task.run,round:req.round,agent:req.target,text:req.body,requestId:requestKey(req.session,req.request)})
        db.sql("UPDATE workspace_task_requests SET state='submitted',body=NULL,mailId=? WHERE session=? AND request=?",mailId,req.session,req.request)
        this.flow.live?.deliver(mailId)
      }catch(e){
        if(!(e instanceof Notice))throw e
        db.tx(()=>{
          db.sql("UPDATE workspace_task_requests SET state='rejected' WHERE session=? AND request=?",req.session,req.request)
          const member=task.snap.agents.find(a=>a.id===req.target)
          db.log(task.id,{kind:'notice',run:task.run,text:(member?.name||'该成员')+' 的补充未送达：'+e.message+'。原文：'+req.body})
        })
      }
    }
  }
}
