import {createHash,randomUUID} from 'node:crypto'
import {relative} from 'node:path'
import {address,checkedImages} from './flow.js'
import {checkedFileName,upload} from './files.js'
import {access,gate,signature,veto} from './policy.js'
import {mainModel} from './group-model.js'
import {teamPresetId} from './presets.js'
import {initWriters,reserveWriter} from './group-writers.js'
import {mentionRecovery} from './mention-recovery.js'
import {normalizeScopes} from './control.js'
import {field,need,Notice,route as modelRoute} from './store.js'

const commandName='agentteams-mention'
const denied='当前会话不是可用的团队负责人会话，请从团队入口重新打开'
const maxAttachment=6*1024*1024
const active=new Set(['running','approval','recovering'])
const visible=new Set(['user','reply','step','notice','approval','plan','intervention'])
const samePath=(a,b)=>!!a&&!!b&&relative(a,b)===''
const leaderBinding=b=>b&&['native-team','room','ws-team','ws-task'].includes(b.scope)&&b.signature&&JSON.parse(b.signature)[0]===true

// DSH claims a message before appending user/message. During that gap it is
// absent from BOTH queues. A splice is evidence of submission even on a
// pre-upgrade session. Never resurrect a removed or interrupted message.
function submitted(agent,session,rpcId){
  const match=m=>m?.source?.rpcId===rpcId
  const queued=agent.inbox?.nextStep?.find(match)||agent.inbox?.nextTurn?.find(match)
  if(queued)return queued
  const history=session.snapshotEvents()
  for(let i=history.length-1;i>=0;i--){
    const {type,data}=history[i]
    if(type==='session/end-seed'&&data?.inherited)break
    if(type==='user/message'&&match(data))return data
    if(type==='agent/inbox/spliced'){
      const item=data?.inserted?.find(match)
      if(item)return item
    }
  }
}

// Store only digests. The receipt acknowledges delivery to DSH, not completion
// of the plan. Do not open histories or scan the ledger on plugin startup.
function reserveLeader(db,rpcId,stamp,prior,content){
  db.db.exec('CREATE TABLE IF NOT EXISTS group_leader_requests(rpc TEXT PRIMARY KEY,stamp TEXT NOT NULL) WITHOUT ROWID')
  const different='相同的发送编号对应不同内容，请核对原消息'
  const saved=db.get('SELECT stamp FROM group_leader_requests WHERE rpc=?',rpcId)
  if(saved){
    need(saved.stamp===stamp,different)
    need(prior,'原消息已登记，尚未核实送达。请先核对会话记录和计划，未重复发送。')
    return false
  }
  if(prior){
    need(prior.content?.[0]?.text===content[0].text&&prior.content.length===content.length&&
      prior.content.every((v,i)=>v.type===content[i].type&&v.attachment?.attachmentId===content[i].attachment?.attachmentId&&
        v.attachment?.name===content[i].attachment?.name),different)
    return false
  }
  // Another connection may win after the lookup. It alone may enqueue.
  need(db.sql('INSERT OR IGNORE INTO group_leader_requests VALUES(?,?)',rpcId,stamp).changes===1,
    '原消息正在提交，请核对原会话，未重复发送。')
  return true
}

// Commands receive DSH-admitted attachments, never arbitrary identifiers or
// filesystem paths supplied by the browser. Keep the project's upload limits.
export async function readAttachments(store,items,signal){
  const output={},pictures=[]
  let bytes=0
  for(const item of items){
    signal?.throwIfAborted()
    const ref=item.attachment
    need(store&&ref&&Number.isSafeInteger(ref.bytes)&&ref.bytes>=0&&ref.bytes<=maxAttachment,'附件不可用或超过 6 MB')
    need(item.type==='image'||(item.type==='file'&&!output.file),'每条点名消息最多支持一个普通文件')
    if(item.type==='image'){
      bytes+=ref.bytes
      need(pictures.length<8&&bytes<=maxAttachment,'点名每次最多 8 张图片，总计不超过 6 MB')
      const {data}=await store.readImage(ref,signal)
      need(data.byteLength===ref.bytes,'图片大小不符，请重试')
      pictures.push({name:ref.name||'image',mediaType:ref.mediaType,data:Buffer.from(data).toString('base64')})
    }else{
      const chunks=[]
      let size=0
      for await(const chunk of store.readFileStream(ref,signal)){
        size+=chunk.byteLength
        need(size<=ref.bytes,'文件大小不符，请重试')
        chunks.push(Buffer.from(chunk))
      }
      need(size===ref.bytes,'文件读取不完整，请重试')
      output.file={name:ref.name,data:Buffer.concat(chunks).toString('base64')}
    }
  }
  if(pictures.length)output.image=pictures.length===1?pictures[0]:pictures
  return output
}

// Only references to plugin-owned jobs are stored here. Never append a
// synthetic user/assistant turn, or copy a room transcript to a preset session.
export class SessionBridge {
  constructor(room){
    this.room=room
    this.db=room.db
    this.ctx=room.ctx
    this.commands=new WeakSet()
    this.db.db.exec(
      'CREATE TABLE IF NOT EXISTS team_session_runs('+
      'run TEXT PRIMARY KEY REFERENCES jobs(run),thread TEXT NOT NULL REFERENCES threads(id),'+
      'team TEXT NOT NULL,session TEXT NOT NULL,kind TEXT NOT NULL,member TEXT NOT NULL,'+
      'request TEXT NOT NULL,fingerprint TEXT,created INTEGER NOT NULL,UNIQUE(session,request));'+
      'CREATE INDEX IF NOT EXISTS session_runs_by_root ON team_session_runs(session,created);')
    initWriters(this.db)
    // 0.8 stored the actual initiating session in the tool request tuple.
    // Bind only its original run, never later continuations of that thread.
    this.db.sql(
      "INSERT OR IGNORE INTO team_session_runs "+
      "SELECT j.run,d.thread,r.team,b.session,'delegate',d.member,d.request,NULL,t.updated "+
      "FROM delegated d JOIN team_rooms r ON r.thread=d.room JOIN threads t ON t.id=d.thread AND t.owner=r.team "+
      "JOIN bindings b ON b.owner=r.team AND b.scope IN ('room','native-team') "+
      "AND b.session=CASE WHEN json_valid(d.request) THEN json_extract(d.request,'$[0]') END "+
      "JOIN jobs j ON j.rowid=(SELECT min(x.rowid) FROM jobs x WHERE x.thread=d.thread) WHERE j.origin IS NULL")
  }

  binding(id){
    return this.db.get('SELECT * FROM bindings WHERE session=? AND NOT EXISTS(SELECT 1 FROM links WHERE session=?)',id,id)
  }
  archived(id){
    return !!this.ctx.workspaceRegistry?.archivedSessionIds?.includes(id)
  }
  current(b,session){
    if(!leaderBinding(b)||this.archived(b.session)||this.room.closing)return false
    let route
    if(b.scope.startsWith('ws-')){
      route=this.room.workspace.route(session||b.session)
      if(!route||route.denied||route.pending||route.archived||route.sessionId!==b.session)return false
    }
    const h=session?.header
    if(h){
      if(session.id!==b.session||h.id!==b.session||['side','subagent'].includes(h.origin))return false
      if(!route?.presetRoot&&h.agentPreset!==teamPresetId(b.owner)||!samePath(b.root,h.cwd))return false
      // DSH permits a blank session to change its active preset while retaining
      // the original header. A changed composition must never inherit this role.
      const live=this.ctx.sessions?.get?.(b.session)||this.ctx.agents?.get?.(b.session)?.session
      if(live&&this.ctx.agentPresets?.presetForSession){
        try{if(this.ctx.agentPresets.presetForSession(live)!==teamPresetId(b.owner))return false}
        catch{return false}
      }
    }
    const link=access(this.ctx,this.db,session||{id:b.session})
    return !!(link&&!link.denied&&link.snap?.kind==='team'&&link.snap.leader===b.agent&&link.agent===b.agent&&link.owner===b.owner)
  }
  async inspect(id){
    const session=this.ctx.agents?.get?.(id)?.session||this.ctx.sessions?.get?.(id)
    if(session?.header)return session
    const query=this.ctx.sessionQuery
    if(!query?.observeSession)return
    const observation=await query.observeSession(id)
    try{
      const header=observation.header
      const preset=observation.projections?.values?.agentPreset
      if(preset!==undefined&&preset!==header.agentPreset){
        const r=this.room.workspace.route({id,header,observedPreset:preset})
        need(r?.presetRoot&&!r.denied&&preset===teamPresetId(r.team),denied)
      }
      return {id,header,observedPreset:preset}
    }finally{observation[Symbol.dispose]()}
  }
  async check(id,owner){
    const b=this.binding(id)
    need(leaderBinding(b)&&(!owner||owner===b.owner)&&!this.archived(id),denied)
    const session=await this.inspect(id).catch(()=>null)
    need(session&&this.current(b,session),denied)
    return {session,b}
  }

  async open(teamId,session){
    const team=this.room.team(teamId)
    need(team,'团队不存在或已删除')
    const route=session&&this.room.workspace.route(session)
    if(route){
      need(route.team===teamId&&route.kind==='team'&&!route.denied,denied)
      return this.room.workspace.activate(session)
    }
    const room=await this.room.ensureRoom(teamId,team)
    if(session){
      const id=field(session,128)
      const {b}=await this.check(id,teamId)
      return {sessionId:id,team:teamId,workspace:b.root,workspaceId:b.scope==='room'?room.workspaceId:null,thread:room.thread}
    }
    const sessionId=await this.room.leaderSession(teamId)
    return {sessionId,team:teamId,workspace:room.workspace,workspaceId:room.workspaceId,thread:room.thread}
  }

  // A room and two independently opened DSH preset conversations can all
  // share the same team. The receiving root, not the team, owns each feed.
  async info(id,run,unchanged){
    const sessionId=field(id,128)
    const b=this.binding(sessionId)
    need(leaderBinding(b),denied)
    const session=await this.inspect(sessionId).catch(()=>null)
    need(!['side','subagent'].includes(session?.header?.origin),denied)
    const route=this.room.workspace.route(session||sessionId)
    const canPost=!!session&&this.current(b,session)
    const team=this.room.team(b.owner)
    const room=!route&&this.room.room(b.owner)
    const task=route?.kind==='task'
    const legacy=b.scope==='room'&&!!room&&!!this.db.get('SELECT 1 FROM messages WHERE thread=?',room.thread)
    const windows=route&&session?.header&&!route.pending&&!route.denied&&this.room.flow?.windows?.listTasks({session:sessionId})
    const manualProgress=canPost&&route?.kind==='team'&&route.active&&this.db.get(
      'SELECT progress FROM team_session_progress WHERE session=? AND binding=? AND team=?',sessionId,route.bindingId,b.owner)?.progress
    const header={...route,...windows,sessionId,team:b.owner,name:team?.name||'历史团队',leader:b.agent,thread:route?.thread||room?.thread,approval:!!team?.approval,
      legacy,canPost,...manualProgress&&{manualProgress}}
    // Only a previously authorized, entirely idle view can skip materializing
    // database history. Always inspect the current owner and live windows first.
    if(unchanged&&run===undefined&&canPost&&route?.kind==='team'&&unchanged(header))return header
    const args=task?[sessionId,b.owner,route.leader,route.thread,sessionId,b.owner]:[sessionId,b.owner]
    const filter=run===undefined?'':' AND s.run=?'
    if(filter)args.push(field(run,128))
    // Task cards resolve against their own project, never the session that
    // created it. In particular an assistant transcript cannot be joined here.
    // Store.finish clears a completed job's payload. Only the original user
    // message identifies a directed run, never a later in-flight correction.
    const source=task?
      "(SELECT j.run,j.thread,? session,? team,coalesce(json_extract(first.data,'$.toId'),?) member,'work' kind,first.time created "+
      "FROM jobs j LEFT JOIN messages first ON first.seq=(SELECT m.seq FROM messages m WHERE m.thread=j.thread "+
      "AND json_extract(m.data,'$.run')=j.run AND json_extract(m.data,'$.kind')='user' ORDER BY m.seq LIMIT 1) WHERE j.thread=?)":
      'team_session_runs'
    const scope=' FROM '+source+' s JOIN threads t ON t.id=s.thread AND t.owner=s.team '+
      'JOIN jobs j ON j.run=s.run AND j.thread=s.thread AND j.origin IS NULL '
    const where=' WHERE s.session=? AND s.team=?'+filter+(route?.kind==='team'?" AND s.kind IN ('mention','group')":'')
    const rows=this.db.all('SELECT s.*,t.title,t.snapshot,t.run currentRun,t.status,t.updated,j.waiting,j.auto'+scope+where+' ORDER BY j.rowid',...args)
    need(!filter||rows.length,'当前会话没有这项任务，无法打开其他会话的结果')
    const byRun=new Map()
    const latest=new Map()
    const links=this.db.all('SELECT l.thread,l.agent,l.session,b.parent'+scope+
      'JOIN links l ON l.thread=s.thread LEFT JOIN managed_branches b ON b.session=l.session'+where,...args)
    for(const link of links)if(!link.parent||link.parent===sessionId)latest.set(link.thread+'/'+link.agent,link.session)
    const projects=rows.map(row=>{
      const snap=JSON.parse(row.snapshot)
      const actor=snap.agents.find(a=>a.id===row.member)
      const current=row.currentRun===row.run
      const status=current?row.status:row.auto?'history':'done'
      const project={thread:row.thread,run:row.run,kind:row.kind,member:row.member,name:actor?.name,model:actor?.model,
        title:row.title,status,isLeader:row.member===snap.leader,updated:current?row.updated:row.created,created:row.created,
        waiting:current&&row.waiting?JSON.parse(row.waiting):null,
        resumable:current&&['interrupted','blocked'].includes(status)&&!this.db.get("SELECT 1 FROM stages WHERE run=? AND state='blocked'",row.run),
        sessionId:latest.get(row.thread+'/'+row.member)}
      byRun.set(row.run,{snap,project})
      return project
    })
    const messages=[]
    const records=this.db.all('SELECT m.seq,m.time,m.data,s.run,s.thread,pm.state delivery'+scope+
      "JOIN messages m ON m.thread=s.thread AND json_extract(m.data,'$.run')=s.run "+
      "LEFT JOIN project_mail pm ON pm.run=s.run AND pm.id=json_extract(m.data,'$.mailId')"+where+' ORDER BY m.seq',...args)
    for(const row of records){
      const m=JSON.parse(row.data)
      if(!visible.has(m.kind)||m.mailId&&(!task||m.kind!=='user'))continue
      const {snap,project}=byRun.get(row.run)
      const actor=snap.agents.find(a=>a.id===m.agentId)
      const branch=actor&&latest.get(row.thread+'/'+actor.id)
      messages.push({kind:m.kind,seq:row.seq,time:row.time,run:row.run,thread:row.thread,
        status:project.status,text:m.text,name:actor?.name||m.name,agentId:actor?.id,isLeader:actor?.id===snap.leader,
        phase:m.phase,model:actor?.model,provider:actor?.provider,toId:m.toId,to:m.to,
        file:m.file,attachment:m.attachment,sessionId:branch,mailId:m.mailId,
        delivery:row.delivery==='done'?'已整合':row.delivery==='cancelled'?'已取消':row.delivery?'已排队':m.delivery})
    }
    const liveTeam=team&&this.db.snapshot(team.id)
    const roster=task&&rows.length?JSON.parse(rows[0].snapshot):liveTeam
    const members=team?roster.agents.map(a=>{
      const latestProject=projects.findLast(p=>p.member===a.id)
      const busy=projects.findLast(p=>p.member===a.id&&active.has(p.status))
      const lead=a.id===b.agent
      const branch=lead?sessionId:task?latest.get(route.thread+'/'+a.id):latestProject?.sessionId
      const running=branch&&this.ctx.agents?.get?.(branch)?.status==='running'
      return {id:a.id,revision:a.revision,name:a.name,avatar:this.db.portrait(a.id,a.model),model:a.model,provider:a.provider,
        enabled:canPost&&a.enabled&&!!liveTeam.agents.find(m=>m.id===a.id)?.enabled,isLeader:lead,duty:a.duty,session:branch||null,
        state:running?'running':busy?.status||'idle',updated:latestProject?.updated||null}
    }):[]
    return {...header,members,messages,projects}
  }

  record(task,session,kind,member,request,fingerprint=null,write={}){
    this.db.sql('INSERT INTO team_session_runs VALUES(?,?,?,?,?,?,?,?,?)',
      task.run,task.id,task.snap.id,session,kind,member,request,fingerprint,Date.now())
    if(kind==='mention'||kind==='group'){
      // Plans keep unlaunched nodes in their scheduler. Ordinary mentions
      // already have a stable run and can wait without asking for a new one.
      const queue=/^\["(?:user|group|group-plan)",/.test(request)
      // A synchronous child must return to its caller. It cannot queue
      // behind its own parent. Workflow nodes already use the plan gate.
      const schedule=queue&&(kind!=='group'||!JSON.parse(request)[2])
      reserveWriter(this.room,session,task.run,{...write,queue,schedule,workflow:request.startsWith('["workflow",')})
      const text=write.text??this.db.get("SELECT json_extract(payload,'$.text') text FROM jobs WHERE run=?",task.run)?.text
      this.room.group.baseline.capture(task.run,session,text,write.writeScopes)
    }
  }

  // A leader address belongs to the current DSH agent. Send a normal user
  // input through the native inbox. Never synthesize conversation events.
  async postLeader(sid,route,snap,actor,p,text,parts,invocation,admit){
    const {signal,attachments=[]}=invocation||{}
    const request=field(p.requestId??invocation?.commandId??randomUUID(),180)
    const rpcId='leader-'+createHash('sha256').update(JSON.stringify([sid,route.bindingId,request])).digest('hex')
    const store=this.ctx.get?.('attachments')
    const content=[{type:'text',text:'@'+actor.name+' '+text}]
    const catalog=parts.image||attachments.some(a=>a.type==='image')?await this.room.runtime.catalog():null
    if(attachments.length){
      for(const {type,attachment} of attachments)content.push({type,attachment})
    }else{
      const images=checkedImages(parts.image)
      const name=parts.file&&checkedFileName(parts.file)
      for(const image of [images||[]].flat()){
        need(store?.saveImage,'当前宿主没有图片存储服务')
        const attachment=await store.saveImage({name:image.name,mediaType:image.mediaType,data:Buffer.from(image.data,'base64')})
        content.push({type:'image',attachment})
      }
      if(parts.file){
        need(store?.saveFile,'当前宿主没有附件存储服务')
        const attachment=await store.saveFile({name,data:Buffer.from(parts.file.data,'base64')})
        content.push({type:'file',attachment})
      }
    }
    const agent=this.ctx.agents?.get?.(sid)||(await this.ctx.sessionController.resolveAgent(sid)).agent
    const {session}=await this.check(sid,snap.id)
    const current=this.db.snapshot(snap.id),leader=current.agents.find(a=>a.id===current.leader)
    const fresh=this.room.workspace.route(sid)
    need(!this.room.closing&&agent?.session===session&&fresh?.bindingId===route.bindingId&&fresh.kind==='team'&&
      !fresh.denied&&!fresh.pending&&leader?.enabled&&leader.id===actor.id&&signature(current,leader)===signature(snap,actor),denied)
    const model=mainModel(this.room,sid,leader)
    if(catalog)need(modelRoute(model,catalog).image,actor.name+' 的模型不支持图片，请点名视觉成员')
    const why=gate(this.db,current,leader,model)
    need(!why,why)
    if(p.quote)need((this.db.get('SELECT version FROM group_marks WHERE session=? AND item=?',sid,p.quote.key)?.version||0)===p.quote.version,'消息已经改变，请重新选择')
    signal?.throwIfAborted()
    const receipt={team:snap.id,mainSession:sid,target:leader.id,name:leader.name}
    // Fresh uploads may receive new attachment IDs on retries. Use their
    // validated bytes and names, or stable references for admitted media.
    const mediaKey=attachments.length?attachments.map(({type,attachment:a})=>[type,a.attachmentId,a.name,a.mediaType,a.bytes]):
      [...[parts.image||[]].flat(),...parts.file?[parts.file]:[]].map(a=>[a.name,a.mediaType,a.data])
    const stamp=createHash('sha256').update(JSON.stringify([snap.id,actor.id,content[0].text,mediaKey])).digest('hex')
    if(!reserveLeader(this.db,rpcId,stamp,submitted(agent,session,rpcId),content))return receipt
    const input=Object.freeze({role:'user',id:randomUUID(),source:Object.freeze({kind:'user',rpcId}),
      content:Object.freeze(content.map(part=>Object.freeze(part)))})
    // A prompt sent immediately after saving can race the previous turn's
    // final step. Queue it for the new leader, never steer the retiring one.
    let attempted=false
    const submit=()=>{
      attempted=true
      return agent.status==='running'&&!this.room.workspace.switching.has(agent)?agent.steer(input):agent.followup(input)
    }
    const media=this.room.group?.media
    const send=()=>media?.sendLeader?media.sendLeader(sid,route.bindingId,actor.id,input,parts,submit):submit()
    try{
      if(admit)admit(send,input)
      else send()
    }catch(error){
      // A rejected handoff before the inbox call is safe to retry. Once
      // submission began, its outcome can be unknown even on an exception.
      if(!attempted)this.db.sql('DELETE FROM group_leader_requests WHERE rpc=? AND stamp=?',rpcId,stamp)
      throw error
    }
    return receipt
  }

  // A user's command is the only source of supplementary file references.
  // A plain control RPC, model text, paths or synthetic JSON cannot introduce
  // uploads. Verify before reading and again inside the transaction.
  async supplement(sid,session,team,p,attachments,signal){
    need(p.op==='supplement'&&p.session===sid&&p.team===team&&p.confirmed===true&&p.member&&p.version&&attachments.length,denied)
    const control=this.room.group.control
    const route=await this.room.workspace.checkSource(sid)
    const fresh=await this.check(sid,team)
    need(fresh.session===session&&route?.kind==='team'&&route.team===team&&route.bindingId===p.bindingId,denied)
    const request=field(p.requestId,180)
    const refs=attachments.map(({type,attachment})=>({type,attachment}))
    const stamp=createHash('sha256').update(JSON.stringify([sid,p.bindingId,team,p.thread,p.run,p.member,p.version,p.text,refs])).digest('hex')
    const prior=this.db.get('SELECT note,stamp FROM group_note_media WHERE session=? AND request=?',sid,request)
    if(prior){
      need(prior.stamp===stamp,'该补充编号已经使用，请核对原任务。')
      return {run:p.run,thread:p.thread,member:p.member,noteId:prior.note}
    }
    const {row,snap}=control.validate(p,session)
    const actor=snap.agents.find(a=>a.id===row.member)
    const image=refs.some(a=>a.type==='image'),file=refs.some(a=>a.type==='file')
    const original=this.db.detail(row.thread).snapshot
    const before=original.agents.find(a=>a.id===row.member)
    need(actor?.enabled&&before&&signature(snap,actor)===signature(original,before)&&refs.every(a=>a.attachment?.attachmentId),denied)
    need(!image||!veto(actor,'read_image',{}),actor.name+' 未获读图权限')
    need(!file||!veto(actor,'read',{}),actor.name+' 未获文件读取权限')
    if(image)need(modelRoute(actor,await this.room.runtime.catalog()).image,actor.name+' 的模型不支持图片，请保留草稿并更换目标。')
    const parts=await readAttachments(this.ctx.get?.('attachments'),attachments,signal)
    if(parts.image)checkedImages(parts.image)
    const filename=parts.file&&checkedFileName(parts.file)
    signal?.throwIfAborted()
    const list=refs.map(a=>a.attachment.name||'图片').join('、')
    const text=field(p.text,4000)
    return control.intervene({...p,text},session,note=>{
      need(!this.room.closing&&this.ctx.agents.get(sid)?.session===session,denied)
      // A restricted member can read only files under this task's root.
      // Keep the path out of the public note and never overwrite a prior upload.
      const filePath=filename&&upload(this.db,{id:row.thread,snap},{...parts.file,
        name:'note-'+note.slice(0,12)+'-'+filename.slice(-128)})
      this.db.sql('INSERT INTO group_note_media VALUES(?,?,?,?,?)',note,sid,request,stamp,
        JSON.stringify({images:refs.filter(a=>a.type==='image'),filePath}))
    },'补充附件（仅本次分工）'+list)
  }

  async post(id,p,invocation){
    const sessionId=field(id,128)
    const route=this.room.workspace.route(sessionId)
    if(route){
      need(!route.denied&&!route.pending&&!route.archived,route.denied||'请先恢复任务会话')
      need(p.mode==null,'如需独立处理新任务，请在 DSH 新建会话并选择团队预设')
      need((p.bindingId==null||p.bindingId===route.bindingId)&&(p.bindingRevision==null||p.bindingRevision===route.bindingRevision)&&
        (p.workspaceId==null||p.workspaceId===route.workspaceId)&&(p.team==null||p.team===route.team)&&
        (p.owner==null||p.owner===route.team)&&(p.session==null||p.session===sessionId),'工作区绑定已变更，请刷新后再操作')
      need((p.thread==null||p.thread===route.thread)&&(p.run==null||p.run===route.run),'任务已更新，请刷新后重试')
    }
    const {b}=await this.check(sessionId,invocation?.team)
    const snap=route?.kind==='task'?JSON.parse(this.db.get('SELECT snapshot FROM threads WHERE id=?',route.thread).snapshot):this.db.snapshot(b.owner)
    const work=p.mode==='work'
    let leaderPlan
    if(route?.kind==='team'&&!p.quote){
      const plan=this.room.group.plan.parse(snap,p)
      if(plan?.steps.some(step=>step.member.id===snap.leader))leaderPlan=plan
      else if(plan){
        const parts=invocation?await readAttachments(this.ctx.get?.('attachments'),invocation.attachments,invocation.signal):
          {image:p.image,file:p.file}
        return this.room.group.plan.post(sessionId,route,snap,p,plan,parts,invocation)
      }
    }
    let {text,member}=leaderPlan?{text:leaderPlan.text,member:snap.agents.find(m=>m.id===snap.leader)}:address(snap,p)
    if(p.quote){
      need(route?.kind==='team'&&member&&route.bindingId===p.bindingId&&route.team===p.team&&
        ['hand','forward','relay','reply'].includes(p.quote.kind),'请从原团队会话选择消息')
      const m=(await this.room.group.feed(sessionId,route.bindingId)).find(x=>x.key===p.quote.key)
      need(m&&!m.deleted&&m.version===p.quote.version,'引用的消息已改变，请重新选择')
      const kind={hand:'交给负责人',forward:'转发',reply:'回复',relay:'接力'}[p.quote.kind]
      need(p.quote.kind!=='hand'||member.id===snap.leader,'只能交给本群负责人')
      let edition=''
      if(p.quote.ordinal!==undefined){
        const {indices,ordinal}=p.quote
        const file=Array.isArray(indices)&&indices.length===1&&m.media?.find(f=>f.index===indices[0])
        need(file&&Number.isSafeInteger(ordinal)&&ordinal>0&&m.fileVersions?.[file.index]===ordinal,'所选文件版本已失效，请重新选择')
        edition=' · 「'+file.name+'」第 '+ordinal+' 版'
      }
      text=field(text,3600)+'\n\n'+kind+' · '+m.name+edition+'\n> '+m.text.slice(0,9600).replaceAll('\n','\n> ')
      text=field(text,16000)
    }
    need(work?!member:!!member,work?'团队协作项目不能同时指定个人':'请用 @ 点名一位团队成员')
    const actor=member||snap.agents.find(a=>a.id===snap.leader)
    let parts=invocation?await readAttachments(this.ctx.get?.('attachments'),invocation.attachments,invocation.signal):
      {image:p.image,file:p.file}
    if(p.quote?.indices!=null){
      need(!parts.image&&!parts.file&&Array.isArray(p.quote.indices)&&p.quote.indices.length>0,'请单独选择要转交的原消息附件')
      parts=await this.room.group.media.parts(sessionId,p.quote.key,actor,{
        indices:p.quote.indices,version:p.quote.version,signal:invocation?.signal,mainTarget:actor.id===snap.leader,catalog:await this.room.runtime.catalog()})
    }
    if(route?.kind==='team'&&member?.id===snap.leader){
      if(leaderPlan&&text.slice(1).startsWith(actor.name))text=text.slice(actor.name.length+1).trimStart()
      return this.postLeader(sessionId,route,snap,actor,p,text,parts,invocation)
    }
    if(route?.kind==='task'){
      const models=await this.room.runtime.catalog()
      invocation?.signal?.throwIfAborted()
      const fresh=this.room.workspace.verify(route.bindingId,sessionId)
      need(fresh.run===route.run&&!fresh.archived&&fresh.thread===route.thread,'任务已更新，请刷新后重试')
      const result=await this.room.flow.windows.followTask({session:sessionId,thread:route.thread,run:route.run,text,
        target:actor.id,targetName:actor.name,requestId:p.requestId??invocation?.commandId??randomUUID(),
        windowRevision:p.windowRevision??route.revision,revision:p.revision,round:p.round,...parts},models)
      return {...result,team:b.owner}
    }
    const kind=work?'work':'mention'
    const writeScopes=normalizeScopes(p.writeScopes)
    const request=JSON.stringify(['user',field(p.requestId??invocation?.commandId??randomUUID(),180)])
    const fingerprint=createHash('sha256').update(JSON.stringify([kind,text,actor.id,!!p.approval,parts.image,parts.file,
      ...(p.quote?.indices?[p.quote.key,p.quote.version,p.quote.indices]:[]),...writeScopes.length?[{writeScopes}]:[]])).digest('hex')
    const lookup=()=>{
      const old=this.db.get('SELECT * FROM team_session_runs WHERE session=? AND request=?',sessionId,request)
      if(!old)return
      need(old.team===snap.id&&old.fingerprint===fingerprint,'相同的发送编号对应不同内容，请核对原任务')
      return {team:old.team,thread:old.thread,run:old.run,target:actor.id,name:actor.name}
    }
    const previous=lookup()
    if(previous)return previous
    const direct=kind==='mention'&&route?.kind==='team'&&(!invocation||invocation.userCommand)
    const agent=direct&&this.ctx.agents?.get?.(sessionId)
    const attempt=async recheckFile=>{
      const models=await this.room.runtime.catalog()
      const {session}=await this.check(sessionId,b.owner)
      invocation?.signal?.throwIfAborted()
      const again=lookup()
      if(again)return again
      if(recheckFile){
        const live=this.room.workspace.route(sessionId)
        need(live?.bindingId===route.bindingId&&live?.bindingRevision===route.bindingRevision&&
          live?.generation===route.generation&&(!agent||this.ctx.agents.get(sessionId)===agent),denied)
      }
      const current=this.db.snapshot(b.owner)
      const target=current.agents.find(a=>a.id===actor.id)
      need(target&&signature(current,target)===signature(snap,actor)&&this.current(this.binding(sessionId),session),denied)
      const why=gate(this.db,current,target)
      need(!why,why)
      if(p.quote)need((this.db.get('SELECT version FROM group_marks WHERE session=? AND item=?',sessionId,p.quote.key)?.version||0)===p.quote.version,'消息已经改变，请重新选择')
      const thread=this.room.flow.start({owner:b.owner,text,target:member?.id,targetName:member?.name,approval:!!p.approval,...parts},models,null,{
        parentSession:sessionId,groupTarget:!!p.quote,
        onBegin:task=>{
          this.record(task,sessionId,kind,actor.id,request,fingerprint,{text,writeScopes,recheckFile})
          if(route?.kind==='team'&&kind==='mention')this.room.group.workflow.materials.direct(route,task.run,task.run,text)
          if(route?.kind==='team')this.room.group.media.record(task,sessionId,parts,invocation?.attachments)
          if(p.quote)this.db.sql('INSERT INTO group_references VALUES(?,?,?,?)',task.run,sessionId,p.quote.key,p.quote.kind)
        }
      })
      return {team:b.owner,thread,run:this.db.get('SELECT run FROM threads WHERE id=?',thread).run,target:actor.id,name:actor.name}
    }
    return direct?mentionRecovery(this.room,sessionId,agent,invocation?.signal,actor,{text,writeScopes},attempt):attempt()
  }

  install(agent,team){
    const {session}=agent
    if(!session?.id||['side','subagent'].includes(session.header?.origin)||this.commands.has(agent)||
      this.binding(session.id)?.scope==='ws-assistant')return
    const definition={
      name:commandName,description:'在团队群内点名成员，并行处理或按顺序接力。',
      input:{hint:'@成员 具体要求，然后 @另一位成员 接着处理',attachments:true},
      handler:async({agent:sender,rawInput,commandId,attachments=[],signal,source})=>{
        try{
          need(sender===agent&&sender.session===session&&!this.room.closing,denied)
          signal?.throwIfAborted()
          const value=field(rawInput,20000)
          const p=value.startsWith('{')?JSON.parse(value):{text:value}
          need(p&&typeof p.text==='string'&&!p.mode,'请用 @ 点名一位团队成员')
          if(p.op==='supplement'){
            need(!source||source.kind==='user',denied)
            const result=await this.supplement(session.id,session,team,p,attachments,signal)
            return {kind:'success',text:JSON.stringify(result)}
          }
          const result=await this.post(session.id,p,{team,commandId,attachments,signal,userCommand:!source||source.kind==='user'})
          // Only DSH-admitted references belong in the command receipt, never image bytes.
          const pictures=attachments.filter(a=>a.type==='image').map(a=>a.attachment)
          return {kind:'success',text:JSON.stringify(pictures.length?{...result,pictures}:result)}
        }catch(error){
          return {kind:'error',text:error instanceof Notice?error.message:'点名未确认，请检查本会话中的团队任务后重试'}
        }
      }
    }
    const register=ctx=>{
      // A command is a log-only interaction. Acknowledgements on a blank
      // leader have no subsequent turn-end checkpoint to make them durable.
      const pending=new Set()
      ctx.on?.('session/event',(owner,event)=>{
        if(owner!==session)return
        if(event.type==='command/run'&&event.data.name===commandName)pending.add(event.data.commandId)
        if(event.type!=='command/done'||!pending.delete(event.data.commandId))return
        queueMicrotask(async()=>{
          if(this.room.closing)return
          try{await this.ctx.sessions?.flush?.(owner)}
          catch{this.ctx.logger?.warn?.('智能体与团队：点名记录暂未确认保存，可在团队任务中核对结果')}
        })
      })
      return ctx.commands.register(definition)
    }
    const dispose=agent.ctx.inject?agent.ctx.inject(['commands'],register):register(agent.ctx)
    this.commands.add(agent)
    return ()=>{
      this.commands.delete(agent)
      return typeof dispose==='function'?dispose():dispose?.dispose?.()
    }
  }
}
