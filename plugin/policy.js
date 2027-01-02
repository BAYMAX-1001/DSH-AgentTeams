import {need,Notice} from './notice.js'
import {sharePath,lockPath} from './network-publish.js'
import {isTeamWorkflow,teamWorkflow} from './team-workflow-tool.js'
import {askDispatch,dispatchChoice,dispatchTool,expireDispatch,forgetChoice,hasDispatchChoice} from './dispatch-confirm.js'
import {isBackground} from './compaction-context.js'
import {dispatchReason,dispatchReasons as alertMessages} from './dispatch-reason.js'
import {withToolProgress} from './poll-version.js'
import {toolEvents} from './task-evidence.js'
import {delegation,userInstruction} from './delegation-scope.js'
import {taskOperations,publicationTargets} from './operation-scope.js'
import {toolEnvironment,publicationRule,environmentName} from './publication.js'
import {readTask} from './work-intent.js'
import {resumeReadOnly} from './resume-runtime.js'
import {readStamp} from './read-proof.js'
import {automationAllowed,automationJob,automationTool} from './automation-scope.js'
import {dshMode,resultTurn} from './group-dispatch.js'
import {rememberRejection,stepModelReason} from './group-model.js'
import {defaultSearchLimit,effortGuard,effortNotice} from './group-effort.js'
import {nativeAccess} from './native-access.js'
import {workspaceRoute} from './workspace-access.js'
import {codeToolVeto} from './source-policy.js'
import {commandWrites} from './command-writes.js'
import {actionGuard} from './compaction-actions.js'
import {writerGuard,writerRoot} from './group-writers.js'
import {installSkillCache,skillReadQueue} from './skill-cache.js'
import {documentReads} from './document-read.js'
import {createHash} from 'node:crypto'
import {existsSync,lstatSync,realpathSync} from 'node:fs'
import {join,resolve,relative,isAbsolute,sep} from 'node:path'
import {AGENT_PRESET_PREFIX,TEAM_PRESET_PREFIX} from './state.js'
// Policy is additive to DSH. A plugin can veto a tool, never grant a DSH permission.
export function limit(n,max=1e12) {
  n=Number(n || 0)
  return Number.isFinite(n) && n>=0 ? Math.min(n,max) : 0
}
const entries=s=>[...new Set((Array.isArray(s)?s:String(s||'').split(/[,，\s]+/)).map(x=>String(x).trim()).filter(Boolean))].slice(0,150)
function optionalTimeout(value){
  const seconds=limit(value,86400)
  return seconds>0?Math.max(15,Math.round(seconds)):0
}
export function settings(p) {
  return {
    allowDelegate:p.allowDelegate??(p.policy==='inherit'),budget:Math.floor(limit(p.budget)),costLimit:limit(p.costLimit),approval:!!p.approval,
    timeout:Math.round(Math.max(15,limit(p.timeout || 900,86400))),retries:Math.floor(limit(p.retries??1,3)),
    idleTimeout:optionalTimeout(p.idleTimeout),totalTimeout:optionalTimeout(p.totalTimeout),
    groupSearchLimit:Math.floor(limit(p.groupSearchLimit??defaultSearchLimit,10000)),groupTokenLimit:Math.floor(limit(p.groupTokenLimit)),
    policy:['none','read','custom','inherit'].includes(p.policy)?p.policy:'read',
    tools:entries(p.tools),skills:entries(p.skills),mcp:entries(p.mcp),skillMode:p.skillMode||'selected',
    mcpMode:p.mcpMode||'selected'}
}
export function schema(d) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS notes(scope TEXT PRIMARY KEY,body TEXT NOT NULL,updated INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS jobs(run TEXT PRIMARY KEY,thread TEXT,payload TEXT,heartbeat INTEGER,auto INTEGER DEFAULT 1, waiting TEXT, origin TEXT);
    CREATE TABLE IF NOT EXISTS stages(run TEXT,slot TEXT,agent TEXT,seq INTEGER,state TEXT,request TEXT,attempt INTEGER,ts INTEGER,info TEXT,result TEXT,PRIMARY KEY(run,slot));
    CREATE TABLE IF NOT EXISTS work_times(run TEXT,slot TEXT,agent TEXT,request TEXT,started INTEGER,ended INTEGER,tokens INTEGER,error TEXT,PRIMARY KEY(run,slot));
    CREATE TABLE IF NOT EXISTS live_mail(id TEXT PRIMARY KEY,request TEXT,session TEXT,status TEXT);
    CREATE INDEX IF NOT EXISTS live_mail_req ON live_mail(request,session);
    CREATE TABLE IF NOT EXISTS managed_branches(session TEXT PRIMARY KEY,agent TEXT,preset TEXT,parent TEXT,cwd TEXT,updated INTEGER);
    CREATE TABLE IF NOT EXISTS projects(run TEXT PRIMARY KEY REFERENCES jobs(run),context TEXT,approval INTEGER,nodes TEXT,round INTEGER DEFAULT 1,paused INTEGER DEFAULT 0,phase TEXT DEFAULT 'plan',revised INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS project_mail(id TEXT PRIMARY KEY,run TEXT REFERENCES projects(run),round INTEGER,src TEXT,dst TEXT,body TEXT,answer TEXT,state TEXT,request TEXT UNIQUE);
    CREATE INDEX IF NOT EXISTS mail_project ON project_mail(run,round,state);
    CREATE TABLE IF NOT EXISTS decisions(run TEXT,slot TEXT,answer TEXT,note TEXT,PRIMARY KEY(run,slot));
    CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,ts INTEGER,thread TEXT,actor TEXT,action TEXT,detail TEXT,uniqueKey TEXT UNIQUE);
    CREATE TABLE IF NOT EXISTS prices(provider TEXT,model TEXT,inRate REAL,outRate REAL,budget INTEGER,costLimit REAL,PRIMARY KEY(provider,model));
    CREATE TABLE IF NOT EXISTS meter(session TEXT,seq INTEGER,ts INTEGER,thread TEXT,owner TEXT,agent TEXT,provider TEXT,model TEXT,inTok INTEGER,outTok INTEGER,tokens INTEGER,fee REAL,PRIMARY KEY(session,seq));
    CREATE TABLE IF NOT EXISTS meter_cache(session TEXT,seq INTEGER,cacheRead INTEGER,cacheWrite INTEGER,PRIMARY KEY(session,seq),
      FOREIGN KEY(session,seq) REFERENCES meter(session,seq) ON DELETE CASCADE);
    CREATE INDEX IF NOT EXISTS usage_owner ON meter(owner,agent);
    CREATE INDEX IF NOT EXISTS events_thread ON events(thread,id);
    CREATE TABLE IF NOT EXISTS peers(peer TEXT PRIMARY KEY,owner TEXT,thread TEXT,alias TEXT,scope TEXT,updated INTEGER);
    CREATE TABLE IF NOT EXISTS pins(code TEXT PRIMARY KEY,owner TEXT,expires INTEGER);
    CREATE TABLE IF NOT EXISTS received(peer TEXT,msg TEXT,ts INTEGER,PRIMARY KEY(peer,msg));
    CREATE TABLE IF NOT EXISTS shares(peer TEXT,owner TEXT,PRIMARY KEY(peer,owner));
    CREATE TABLE IF NOT EXISTS qq_accounts(peer TEXT PRIMARY KEY,account TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS qq_targets(peer TEXT PRIMARY KEY,scope TEXT NOT NULL,targetId TEXT NOT NULL,updated INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS bindings(session TEXT PRIMARY KEY,scope TEXT NOT NULL,owner TEXT,agent TEXT,thread TEXT,root TEXT,signature TEXT);
    CREATE TABLE IF NOT EXISTS group_model_state(session TEXT PRIMARY KEY,team TEXT NOT NULL,leader TEXT NOT NULL,selection TEXT,rejection TEXT);
    CREATE TABLE IF NOT EXISTS group_dispatch_alerts(session TEXT,tool TEXT,binding TEXT,team TEXT,leader TEXT,reason TEXT,ts INTEGER,
      PRIMARY KEY(session,binding,team,leader,tool));
    CREATE TABLE IF NOT EXISTS group_session_grants(session TEXT PRIMARY KEY,binding TEXT NOT NULL,team TEXT NOT NULL,
      teamRevision INTEGER NOT NULL,leader TEXT NOT NULL,leaderRevision INTEGER NOT NULL,enabled INTEGER NOT NULL,revision INTEGER NOT NULL);
    UPDATE stages SET state='blocked' WHERE state='invalid' AND
      CASE WHEN json_valid(result) THEN json_extract(result,'$.decision')='blocked' ELSE 0 END;
    CREATE TABLE IF NOT EXISTS delegated(thread TEXT PRIMARY KEY,room TEXT,parentRun TEXT,member TEXT,request TEXT UNIQUE);
    CREATE INDEX IF NOT EXISTS delegated_room ON delegated(room);
    CREATE TABLE IF NOT EXISTS team_rooms(team TEXT PRIMARY KEY,thread TEXT NOT NULL,workspace TEXT NOT NULL,workspaceId TEXT,created INTEGER,updated INTEGER);
    CREATE TABLE IF NOT EXISTS team_members(team TEXT,agent TEXT,session TEXT,state TEXT,activity TEXT,updated INTEGER,PRIMARY KEY(team,agent));
    INSERT OR IGNORE INTO bindings(session,scope,owner,agent,thread,root,signature)
      SELECT m.session,'legacy',m.team,m.agent,r.thread,r.workspace,'' FROM team_members m JOIN team_rooms r ON r.team=m.team WHERE m.session IS NOT NULL;
    UPDATE meter SET owner=(SELECT owner FROM bindings WHERE session=meter.session),
      thread=(SELECT thread FROM bindings WHERE session=meter.session)
      WHERE thread='' AND session IN (SELECT session FROM bindings WHERE scope IN ('legacy','room'));
  `)
  const cols=d.prepare('PRAGMA table_info(projects)').all()
  const alertCols=d.prepare('PRAGMA table_info(group_dispatch_alerts)').all()
  if(!alertCols.some(c=>c.name==='turnKey'))d.exec('ALTER TABLE group_dispatch_alerts ADD COLUMN turnKey TEXT')
  if(!alertCols.some(c=>c.name==='dismissed'))d.exec('ALTER TABLE group_dispatch_alerts ADD COLUMN dismissed INTEGER NOT NULL DEFAULT 0')
  for(const name of ['revision','planRevision'])if(!cols.some(c=>c.name===name))d.exec('ALTER TABLE projects ADD COLUMN '+name+' INTEGER NOT NULL DEFAULT 1')
}
export function audit(db,thread,actor,action,detail='',key=null) {
  return !!db.sql('INSERT OR IGNORE INTO events(ts,thread,actor,action,detail,uniqueKey) VALUES(?,?,?,?,?,?)',
    Date.now(),thread||'',actor||'Web',action,String(detail).slice(0,800),key).changes
}
export function note(db,scope) {return db.get('SELECT body FROM notes WHERE scope=?',scope)?.body||''}
export function memo(db,scope,body) {
  if(typeof body!=='string'||body.length>12000)throw Error('Invalid note length')
  db.sql('INSERT OR REPLACE INTO notes VALUES(?,?,?)',scope,body.trim(),Date.now())
  audit(db,scope,'Web','更新记忆',body.length+' 字')
}
export function pricing(db,p) {
  db.sql('INSERT OR REPLACE INTO prices VALUES(?,?,?,?,?,?)',p.provider,p.model,
    limit(p.inRate),limit(p.outRate),limit(p.budget),limit(p.costLimit))
  audit(db,'','Web','修改模型计价和预算',p.provider+' / '+p.model)
}
export function stats(db) {
  const by=(group,select)=>db.all('SELECT '+select+',sum(tokens) tokens,sum(inTok) input,sum(outTok) output,sum(fee) fee,sum(fee IS NULL) unpriced,count(*) calls FROM meter GROUP BY '+group+' ORDER BY tokens DESC')
  return {agents:by('agent','agent id'),owners:by('owner','owner id'),models:by('provider,model','provider,model'),
    prices:db.all('SELECT * FROM prices'),events:db.all('SELECT * FROM events ORDER BY id DESC LIMIT 200')}
}
export function charge(db,session,ev,link) {
  const usage=ev.data.usage, source=ev.data.message?.source
  if(!usage || !source?.provider || !source.model)return
  const input=limit(usage.inputTokens)+limit(usage.cacheReadTokens)+limit(usage.cacheWriteTokens)
  const output=limit(usage.outputTokens), total=usage.totalTokens??input+output
  const p=db.get('SELECT * FROM prices WHERE provider=? AND model=?',source.provider,source.model)
  const fee=p&&(p.inRate||p.outRate)?(p.inRate*input+p.outRate*output)/1000000:null
  const entry=db.sql('INSERT OR IGNORE INTO meter VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',session,ev.seq,ev.time||Date.now(),link.thread,link.owner,link.agent,source.provider,source.model,input,output,total,fee)
  if(entry.changes&&Number.isSafeInteger(usage.cacheReadTokens)&&usage.cacheReadTokens>=0)
    db.sql('INSERT OR IGNORE INTO meter_cache VALUES(?,?,?,?)',session,ev.seq,usage.cacheReadTokens,limit(usage.cacheWriteTokens))
  if(entry.changes&&link.thread&&!link.native)db.sql(`UPDATE work_times SET tokens=coalesce(tokens,0)+?
    WHERE run=(SELECT run FROM threads WHERE id=?) AND agent=? AND ended IS NULL
    AND EXISTS(SELECT 1 FROM stages s WHERE s.run=work_times.run AND s.request=work_times.request AND s.state IN ('running','stopping'))`,total,link.thread,link.agent)
}
// The actor's grants and cumulative budgets always come from the profile.
// A main session can use a different model's price and model-wide budget.
export function gate(db,snap,a,model=a) {
  const p=db.profiles()
  const agent=p.find(m=>m.id===a.id), owner=p.find(m=>m.id===snap.id)
  if(!agent?.enabled||!owner)return '成员已停用或档案已删除'
  const checks=[[agent,'agent=?',[a.id],a.name]]
  if(snap.kind==='team')checks.push([owner,'owner=?',[owner.id],owner.name])
  const rates=db.get('SELECT * FROM prices WHERE provider=? AND model=?',model.provider,model.model)
  if(rates)checks.push([rates,'provider=? AND model=?',[model.provider,model.model],model.model])
  for(const [policy,where,params,name] of checks) {
    if(!policy.budget&&!policy.costLimit)continue
    const usage=db.get('SELECT sum(tokens) tokens,sum(fee) fee FROM meter WHERE '+where,...params)
    if(policy.budget && usage.tokens>=policy.budget)return name+' 已达到 Token 预算'
    if(policy.costLimit && !(rates?.inRate||rates?.outRate))return name+' 设置了费用预算，请先填写该模型单价'
    if(policy.costLimit && usage.fee>=policy.costLimit)return name+' 已达到费用预算'
  }
  return ''
}
const reads=new Set(['read','read_image','glob','grep','web_search','web_fetch','todo_write','ask_user_question'])
const localFiles=new Set(['read','read_image','write','edit','glob','grep'])
const outsideTeam=/^(?:subagent|spawn_agent|session_|plugin_manager|cordis_|workflow|schedule|team_dispatch|list_agents|send_message|resume_agent)/i
const isLeader=link=>link?.scope==='ws-team'&&link.workspace?.kind==='team'&&link.agent===link.snap?.leader
export function soloRequest(session,anchor){
  const latest=session.snapshotEvents?.().findLast(e=>e.type==='user/message'&&e.data?.source?.kind==='user'&&
    (!anchor||'u:'+e.data.id===anchor))
  return delegation(userInstruction(latest?.data))?.scope==='solo'
}
export function fileVeto(root,cwd,args={}){
  const denied='仅可访问当前任务工作目录中的本地文件'
  try{
    const path=args.file_path??args.path??'.'
    if(typeof path!=='string'||lockPath(path)||/^[/\\]{2}/.test(path)&&!(sharePath(root)&&sharePath(path))||
      /^~|^[A-Za-z]:[^/\\]|[\x00-\x1f]/.test(path)||path.replace(/^[A-Za-z]:/,'').includes(':'))return denied
    if(!cwd||relative(realpathSync(root),realpathSync(cwd))!==''||lstatSync(root).isSymbolicLink())return denied
    const rel=relative(root,resolve(cwd,path))
    if(isAbsolute(rel)||rel==='..'||rel.startsWith('..'+sep))return denied
    let entry=root
    for(const part of rel.split(sep).filter(Boolean)){
      if(/[. ]$/.test(part)||/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part))return denied
      entry=join(entry,part)
      const meta=lstatSync(entry,{throwIfNoEntry:false})
      if(!meta)break
      if(meta.isSymbolicLink()||meta.isFile()&&meta.nlink!==1)return denied
    }
  }catch{return denied}
}
export function veto(p,name,args) {
  if(!p?.enabled)return '该智能体已停用'
  if(name==='group_permissions')return
  if(/^send_message$/i.test(name))return '固定团队请用 @ 点名，项目内请用 team_send；通用发信工具无法核验收件范围'
  if(/^(?:qqbot_send|qq_send|gain_qq_tools|mcp__[^_]*qq[^_]*__.*send)/i.test(name))return '外发须由用户在 QQ 面板确认目标和内容'
  if(['group_plan','group_review','group_self_check','team_dispatch','team_dispatch_batch'].includes(name)){
    const profile=(p.allowDelegate??(p.policy==='inherit'))===true
    const team=(p.teamGrant===true||p.sessionGrant===true)&&name!=='team_dispatch_batch'
    if(p.policy!=='none'&&(profile||team))return
    return '负责人未授权委派。请在「智能体与团队 → 我的智能体 → 编辑负责人 → 工具和技能权限」'+
      (p.policy==='none'?'先退出仅文本和图片对话模式，再':'')+'启用「允许负责人委派或成员在工作流中安排子任务」并保存。'
  }
  if(!p.policy)p={...settings(p),enabled:true}
  if(p.policy==='none')return '仅允许文本和图片对话'
  if(name==='group_repository'){
    if(args?.op==='status')return
    return p.policy==='inherit'||p.policy==='custom'&&p.tools?.includes(name)?undefined:'负责人未授权同步代码仓库'
  }
  // A bound repository may be outside a restricted member's task directory.
  // Merely allowing the group tool cannot widen a local read/glob grant.
  if(name==='group_project')return p.policy==='inherit'?undefined:'当前权限不允许检索绑定仓库'
  if(p.policy==='read'&&['team_send','team_inbox','team_reply','group_send','group_inbox','group_reply'].includes(name))return
  if(['group_intent','group_mention','group_history','group_progress','group_status','group_read_attachment','group_knowledge'].includes(name))return
  if(name==='run_code')return // The DSH PTC dispatcher checks its inner calls individually.
  if(name==='skill'){
    if(p.skillMode==='inherit')return
    if(!Array.isArray(p.skills)||!p.skills.length)
      return '此技能未授权。该智能体只允许指定技能，当前清单为空。请在「我的智能体 → 编辑 → 工具和技能权限」中配置。'
    if(!p.skills.includes(args?.name))
      return '此技能未授权。请求的技能名称与该智能体的允许清单不匹配，请核对 DSH 技能名称。'
    return
  }
  if(name.startsWith('mcp__'))return p.mcpMode==='inherit'||p.mcp?.some(n=>name===n||name.startsWith('mcp__'+n+'__'))?undefined:'此 MCP 工具未授权'
  if(p.policy==='read'&&!reads.has(name))return '该工具不在基础只读清单内'
  if(p.policy==='custom'&&!p.tools?.includes(name))return '该工具未加入智能体的允许清单'
  if(p.policy!=='inherit'&&/^(subagent|send_message|session_|plugin_manager|cordis_|workflow|schedule)/.test(name))return '受限模式不允许跨会话、委派或宿主管理'
}

// Room sessions are role-specific. Task links retain their immutable launch snapshot.
export function signature(snap,a){
  return JSON.stringify([snap.leader===a.id,a.id,a.name,a.role,a.duty,a.provider,a.model,a.effort])
}
export function bindSession(db,id,scope,snap,a,thread,root){
  db.sql('INSERT OR REPLACE INTO bindings VALUES(?,?,?,?,?,?,?)',id,scope,snap.id,a.id,thread,root,signature(snap,a))
}
export function access(ctx,db,session,{wake=false}={}){
  if(!session?.id)return
  const id=session.id
  const native=nativeAccess(ctx,db,session)
  if(native)return native
  const task=db.get('SELECT l.agent,l.thread,t.owner,t.status,t.run,t.snapshot FROM links l JOIN threads t ON t.id=l.thread WHERE l.session=?',id)
  const binding=task||db.get('SELECT * FROM bindings WHERE session=?',id)
  const denied='当前会话的身份已失效，请从团队页或预设重新打开'
  if(!binding){
    if(db.get('SELECT 1 FROM managed_branches WHERE session=?',id))return {denied}
    const preset=session.observedPreset??ctx.get?.('agentPresets')?.presetForSession?.(session)??session.header?.agentPreset??''
    if(preset.startsWith(AGENT_PRESET_PREFIX)||preset.startsWith(TEAM_PRESET_PREFIX))return {denied}
    return
  }
  if(session.header?.origin==='subagent')return {denied}
  let workspace
  if(binding.scope?.startsWith('ws-')){
    workspace=workspaceRoute(ctx,db,session)
    if(!workspace||workspace.denied||workspace.pending||workspace.archived||workspace.team!==binding.owner)
      return {...binding,denied:workspace?.denied||denied}
  }
  const profiles=db.profiles()
  const who=profiles.find(a=>a.id===binding.agent)
  const owner=profiles.find(a=>a.id===binding.owner)
  if(!who||!owner)return {...binding,denied}
  const snap=task?JSON.parse(task.snapshot):binding.scope==='ws-team'?db.snapshot(owner.id,id,workspace.bindingId):db.snapshot(owner.id)
  const a=snap.agents.find(m=>m.id===binding.agent)
  // A cancelled or reassigned branch cannot act on the next member's
  // behalf, even if DSH drains a queued tool call after cancellation.
  // Waking a dormant branch restores the model only. Every subsequent
  // turn and tool invocation must still pass the execution check.
  if(!wake&&task&&task.agent!==snap.leader&&db.get('SELECT 1 FROM projects WHERE run=?',task.run)&&
     (task.status!=='running'||!db.get("SELECT 1 FROM stages WHERE run=? AND agent=? AND state='running'",task.run,task.agent)))
    return {...binding,denied:'该成员已不在执行此任务，请从当前任务重新指派'}
  const root=task?join(db.base,'workspaces',snap.kind==='team'?'teams':'agents',snap.id,task.thread):binding.root
  // Recheck the parent when a worker starts a turn or invokes a tool. A
  // stale managed branch may still be open in DSH after its project changed.
  let project,automation,leaf
  if(task&&snap.kind==='team'&&db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='workspace_tasks'")){
    const row=db.get('SELECT session,binding,archived,fallback FROM workspace_tasks WHERE thread=?',task.thread)
    const parent=session.header?.parentSession
    const route=parent&&workspaceRoute(ctx,db,parent)
    automation=automationJob(db,task.run)
    if(automation&&!automationAllowed(db,automation,route,binding.agent))return {...binding,denied}
    if(row||route){
      if(!route||route.pending||route.archived||route.denied||route.team!==owner.id||
        task.status!=='running'||session.header.origin!=='side'||!owner.members.some(m=>m.id===binding.agent)||
        session.header.agentPreset!==AGENT_PRESET_PREFIX+binding.agent||
        ctx.workspaceRegistry?.archivedSessionIds?.includes(id))return {...binding,denied}
      if(row){
        if(row.archived||row.binding!==route.bindingId||(row.fallback?route.kind!=='team':
          row.session!==parent||route.kind!=='task'||route.thread!==task.thread))return {...binding,denied}
      }else{
        const origin=db.get("SELECT request FROM team_session_runs WHERE session=? AND thread=? AND run=? AND kind IN ('mention','group')",parent,task.thread,task.run)
        if(route.kind!=='team'||!origin)return {...binding,denied}
        if(origin.request.startsWith('["group",')){
          const parts=JSON.parse(origin.request)
          if(parts[4]==='workflow-child'){
            const upstream=db.get(`SELECT j.sender,j.parent,t.status FROM group_jobs j
              JOIN threads t ON t.run=j.parent JOIN team_session_runs a ON a.run=j.parent AND a.thread=t.id
              WHERE j.run=? AND j.session=? AND a.session=j.session AND a.team=? AND a.member=j.sender`,task.run,parent,snap.id)
            if(!upstream||upstream.parent!==parts[2]||upstream.sender!==parts[3]||upstream.status!=='running')return {...binding,denied}
            const source=snap.agents.find(a=>a.id===upstream.sender),leader=snap.agents.find(a=>a.id===snap.leader)
            if(owner.leader!==snap.leader||owner.revision!==snap.revision||[source,leader,a].some(m=>!m?.enabled||
              !profiles.some(p=>p.id===m.id&&p.enabled&&p.revision===m.revision)||!owner.members.some(x=>x.id===m.id))||
              source.allowDelegate===false||veto(source,'workflow',{})||
              veto(leader,'team_dispatch',{})&&!db.sessionGrant(parent,route.bindingId,snap,leader)?.enabled)
              return {...binding,denied}
            leaf={source,leader}
          }
        }
      }
      project=route
    }
  }
  const stale=!a||a.id!==binding.agent||(!task&&(binding.signature!==signature(snap,a)||binding.scope==='legacy'||
    binding.scope==='native-team'&&snap.leader!==binding.agent||
    binding.scope==='room'&&!db.get('SELECT 1 FROM team_members WHERE team=? AND agent=? AND session=?',owner.id,a.id,id)))
  if(binding.scope==='ws-team'&&!stale&&snap.leader===who.id&&a.revision===who.revision){
    if(a.teamGrant)who.teamGrant=true
    if(a.sessionGrant)who.sessionGrant=true
  }
  return {...binding,root,who,a,snap,workspace,project,leaf,automation:!!automation,denied:stale?denied:!who.enabled?'成员已停用':null}
}
export function canDelegate(link,team){
  return link&&!link.denied&&link.owner===team&&link.snap.kind==='team'&&link.snap.leader===link.agent&&
    ['room','native-team'].includes(link.scope)&&!veto(link.who,'team_dispatch',{})
}
// A model's decision on a receipt cannot grant a fresh branch broad access.
// Only a relay or a revision may write a new file in its own deliverables/.
function reviewVeto(ctx,db,link,exec){
  const spec=db.get("SELECT json_extract(data,'$.cycle') stage,json_extract(data,'$.proofOnly') proof FROM group_dispatch_specs WHERE run=?",link.run)
  if(spec?.proof){
    if(!exec.host&&!exec.parent?.host){
      if(['group_history','group_read_attachment'].includes(exec.name))return
      if(['read','read_image','glob','grep'].includes(exec.name))
        return fileVeto(link.root,ctx.workingDirectory?.get?.(exec.agent.session),exec.arguments)
    }
    return '补证仅允许查阅已有资料，不能写入、执行命令、外发或转派。'
  }
  const cycle=spec?.stage
  if(cycle){
    // The source order allows a local repair, not a new shell, network or
    // delegation grant. Browser QA also checks the existing assignment.
    if(!exec.host&&!exec.parent?.host){
      if(['group_history','group_read_attachment','group_progress','group_project','group_knowledge'].includes(exec.name))return
      if(['read','read_image','glob','grep'].includes(exec.name))
        return fileVeto(link.root,ctx.workingDirectory?.get?.(exec.agent.session),exec.arguments)
      const path=exec.arguments?.file_path
      if(cycle==='repair'&&['write','edit'].includes(exec.name)&&typeof path==='string'&&
        !fileVeto(link.root,ctx.workingDirectory?.get?.(exec.agent.session),{file_path:path})&&
        ['deliverables','source'].includes(relative(link.root,resolve(link.root,path)).split(sep)[0]))return
    }
    return '本次分步排查仅可读取已授权资料，修复阶段仅可在分支 source/ 或 deliverables/ 中交付。禁止外部操作、命令或转派。'
  }
  const job=db.get("SELECT request FROM team_session_runs WHERE run=? AND request LIKE '[\"leader-review\",%'",link.run)
  if(!job)return
  const action=JSON.parse(job.request)[1]
  if(!exec.host&&!exec.parent?.host){
    if(['group_history','group_read_attachment','read','read_image','glob','grep'].includes(exec.name))return
    const path=exec.arguments?.file_path
    if(['relay','rework'].includes(action)&&['write','edit'].includes(exec.name)&&typeof path==='string'&&
      relative(link.root,resolve(link.root,path)).startsWith('deliverables'+sep)&&
      !fileVeto(link.root,ctx.workingDirectory.get(exec.agent.session),{path}))return
  }
  return '负责人回执的后续分工仅限核对原资料，接力和返工只能在本分支 deliverables/ 中交付新文件。其他操作请用户确认。'
}
// Resolve authority from the active dispatch and its original human event.
// Do not parse any fields in the model's answer or the notice body.
function receiptScope(ctx,db,link,session,notice){
  const {anchor,runs}=notice.source
  if(!notice.id||!anchor?.startsWith('u:')||!Array.isArray(runs)||!runs.length)return
  const events=session.snapshotEvents()
  const current=events.findLastIndex(e=>e.type==='user/message'&&e.data.id===notice.id)
  if(current<0||current<=events.findLastIndex(e=>e.type==='turn/start'||e.type==='turn/end'))return
  const rows=db.all(`SELECT d.run,g.mode,g.leader FROM group_dispatches d
    JOIN group_receipt_grants g ON g.run=d.run
    JOIN group_jobs j ON j.run=d.run AND j.session=d.session AND j.anchor=d.anchor
    JOIN team_session_runs s ON s.run=d.run AND s.session=d.session AND s.kind='group'
    JOIN threads t ON t.id=s.thread AND t.run=d.run AND t.owner=s.team
    WHERE d.session=? AND d.binding=? AND d.message=? AND d.anchor=? AND d.state='sent'
      AND j.sender=? AND j.parent IS NULL AND s.team=? AND t.status='done'`,
    session.id,link.workspace.bindingId,notice.id,anchor,link.agent,link.owner)
  const mode=dshMode(ctx,session)
  if(rows.length!==runs.length||rows.some(r=>!runs.includes(r.run)||r.mode!==mode||!/^[-a-z0-9]+$/i.test(r.run)))return
  const grants=rows.map(r=>JSON.parse(r.leader))
  if(grants.some(a=>a.id!==link.agent||!a.enabled||!a.policy))return
  const input=events.find(e=>e.type==='user/message'&&e.data.source?.kind==='user'&&'u:'+e.data.id===anchor)
  if(!input||db.get(`SELECT 1 FROM group_marks WHERE session=? AND item=?
    AND (json_extract(data,'$.deleted') OR json_extract(data,'$.edited'))`,session.id,anchor))return
  const files=[]
  // Explicit relative targets must be at the beginning of the user's message.
  for(const line of (input.data.content?.[0]?.text||'').split(/\r?\n/).slice(0,12)){
    const match=/^回执(读写|读取)\s*[:：]\s*(.{1,260})$/.exec(line)
    if(!match)break
    const path=match[2].trim()
    if(!path||isAbsolute(path)||path.split(/[\\/]/).some(p=>!p||p.startsWith('.')||/[<>:"|?*]/.test(p)))continue
    files.push({path,write:match[1]==='读写'})
  }
  return {grants,files,outputs:rows.map(r=>'deliverables/'+r.run+'/')}
}
function receiptDenial(ctx,db,link,exec,notice){
  if(exec.name==='group_mention'||exec.name==='group_plan')
    return '当前正在核验成员回执。请通过 group_review 按本批回执列出的操作处理，不能在回执中重新派单。新任务请从主会话的用户消息发起。'
  const denied='团队回执仅可核验原交付，并在原请求授权的文件范围内继续。可查询本轮权限。'
  const name=exec.name,file=exec.arguments?.file_path
  if(!['read','read_image','write','edit'].includes(name)||!file||typeof file!=='string'||
    file.split(/[\\/]/).includes('..')||exec.host||exec.parent?.host)return denied
  const session=exec.agent.session
  const scope=receiptScope(ctx,db,link,session,notice)
  if(!scope||scope.grants.some(p=>veto(p,name,exec.arguments)))return denied
  const cwd=ctx.workingDirectory?.get(session)
  if(fileVeto(link.root,cwd,{file_path:file}))return denied
  const path=relative(link.root,resolve(cwd,file))
  if(path.split(sep).some(part=>!part||part.startsWith('.')))return denied
  const writing=name==='write'||name==='edit'
  if(scope.files.some(f=>(!writing||f.write)&&relative(resolve(link.root,f.path),resolve(cwd,file))===''))return
  if(!scope.outputs.some(dir=>path.split(sep).join('/').startsWith(dir)))return denied
}

function toolDenial(ctx,db,link,exec,switching){
  const who=link.who
  let reason=link.denied||switching||(exec.signal?.aborted?'当前操作已取消':veto(who,exec.name,exec.arguments))
  if(exec.name==='group_permissions')
    return reason||(!isLeader(link)&&link.project?.kind!=='team'?'仅限当前团队群':undefined)
  // A running task may lose a permission, but cannot gain one from a profile edit.
  if(!reason&&link.project)reason=veto(link.a,exec.name,exec.arguments)
  if(link.leaf&&!reason){
    if(exec.host||exec.parent?.host||!['read','read_image','glob','grep','edit','write','workflow','group_progress'].includes(exec.name))
      return '团队委派最多两级，子任务只能执行工作流计算、受控读写和进度报告。'
    for(const role of [link.leaf.source,link.leaf.leader]){
      const block=veto(role,exec.name,exec.arguments)
      if(block)return block
      if(localFiles.has(exec.name)&&role.policy!=='inherit'){
        const denied=fileVeto(link.root,ctx.workingDirectory.get(exec.agent.session),exec.arguments)
        if(denied)return denied
      }
    }
  }
  if(link.automation&&(!automationTool(exec.name)||exec.host||exec.parent?.host))
    reason='团队自动化仅可查阅本群已授权的记录、附件和知识'
  if(!reason&&link.project&&link.thread)reason=codeToolVeto(ctx,db,link,exec)
  if(!reason&&link.project?.kind==='team')reason=reviewVeto(ctx,db,link,exec)||effortGuard(db,link,exec)
  if(!reason&&link.project?.kind==='team'&&(exec.host||exec.parent?.host||
    !resumeReadOnly(exec.name)&&exec.name!=='group_progress')&&db.get(
    "SELECT 1 FROM stages s JOIN group_workflow_runs w ON w.run=s.run WHERE s.run=? AND s.state='running' AND json_extract(s.info,'$.resume') IS NOT NULL",link.run))
    reason='本次计划步骤从已核实的只读检查点继续，仅可查阅原资料并回报进度。'
  if(link.project?.kind==='team'&&db.get("SELECT 1 FROM team_session_runs WHERE run=? AND request LIKE '[\"self-check\",%'",link.run))
    reason='自测仅允许直接回复'
  if(link.project?.kind==='team'&&db.get("SELECT 1 FROM team_session_runs WHERE run=? AND request LIKE '[\"verify-only\",%'",link.run)){
    if(!['read','read_image','glob','grep'].includes(exec.name)||exec.host||exec.parent?.host)
      reason='中断核对仅允许本地只读检查，不能重复写入、执行命令或派发任务'
    else reason=reason||fileVeto(link.root,ctx.workingDirectory?.get?.(exec.agent.session),exec.arguments)
  }
  if(!reason&&link.project?.kind==='team'){
    const source=db.get(`SELECT t.snapshot,s.member FROM group_replacements r JOIN team_session_runs s ON s.run=r.previousRun
      JOIN threads t ON t.run=s.run AND t.id=s.thread WHERE r.run=? AND r.op='remaining'`,link.run)
    if(source){
      const previous=JSON.parse(source.snapshot),profiles=db.profiles(),name=exec.name
      const denied='剩余工作仅限核对本分支资料、汇报进度及在 deliverables/remaining/ 新建交付，禁止重放原操作、外发和转派。'
      // The replacement cannot regain a revoked permission or borrow a
      // stronger one from the recipient. Its copied inputs stay read-only.
      for(const id of new Set([source.member,link.agent])){
        const before=previous.agents.find(m=>m.id===id),current=profiles.find(m=>m.id===id)
        if(!before?.enabled||!current?.enabled||before.revision!==current.revision||
          veto(before,name,exec.arguments)||veto(current,name,exec.arguments))reason=denied
      }
      if(exec.host||exec.parent?.host||!localFiles.has(name)&&name!=='group_progress')reason=denied
      else if(localFiles.has(name)){
        const cwd=ctx.workingDirectory?.get?.(exec.agent.session)
        reason=reason||fileVeto(link.root,cwd,exec.arguments)
        if(!reason&&['write','edit'].includes(name)){
          const file=exec.arguments?.file_path
          if(typeof file!=='string'||!relative(link.root,resolve(cwd,file)).startsWith('deliverables'+sep+'remaining'+sep))
            reason=denied
        }
      }
    }
  }
  const groupTool=['group_intent','group_plan','group_review','group_mention','group_history','group_progress','group_status','group_self_check','group_read_attachment','group_knowledge','group_project','group_send','group_inbox','group_reply'].includes(exec.name)
  if(exec.name==='group_intent'&&(link.scope!=='ws-team'||link.snap?.leader!==link.agent||resultTurn(exec.agent.session)))
    reason='仅限团队主会话负责人登记当前用户指令'
  if(exec.name==='group_review'&&(link.scope!=='ws-team'||link.snap?.leader!==link.agent||!resultTurn(exec.agent.session)))
    reason='仅本群主会话负责人可以在当前任务回执中验收'
  if(exec.name==='group_plan'&&(link.scope!=='ws-team'||link.snap?.leader!==link.agent))reason='多步计划仅限本群负责人'
  if(exec.name==='group_repository'&&(link.scope!=='ws-team'||link.snap?.leader!==link.agent||resultTurn(exec.agent.session)))reason='仅限团队主会话负责人处理当前请求'
  if(groupTool&&link.workspace?.kind!=='team'&&link.project?.kind!=='team')reason='仅限当前团队群'
  if(link.project?.kind==='team'&&outsideTeam.test(exec.name)&&!isTeamWorkflow(exec))
    reason='群内仅可 @ 固定成员，不能创建或引入新智能体'
  if(link.workspace){
    const main=isLeader(link)
    const receipt=main&&resultTurn(exec.agent.session)
    if(receipt?.source?.summaryOnly&&!['group_history','group_status','group_read_attachment'].includes(exec.name)&&
      !(receipt.source.manualSummary&&receipt.source.reread&&exec.name==='read'))
      reason='补齐汇总只能核对本次交付，不得修改状态或重新执行'
    if(receipt&&!['group_history','group_status','group_read_attachment','group_review'].includes(exec.name))
      reason=reason||receiptDenial(ctx,db,link,exec,receipt)
    if(link.workspace.kind==='team'&&groupTool){
      if(link.scope!=='ws-team'||exec.name==='group_progress')reason='仅限当前团队群'
      if(exec.name==='group_mention')reason=reason||veto(who,'team_dispatch',{})
      if(main&&['group_mention','group_self_check','group_plan','group_send','group_review'].includes(exec.name)&&soloRequest(exec.agent.session,receipt?.source.anchor))
        reason='用户要求你亲自处理，请在主会话完成，不要转派或请求其他成员协助'
    }
    else if(link.workspace.kind==='team'&&exec.name==='list_agents')reason='查看固定成员用 group_status，实际委派自测用 group_self_check'
    else if(main){
      // Normal work uses the profile and DSH. Keep membership, channel
      // delivery, host administration and scheduling behind their own gates.
      if(!receipt&&/^(?:subagent|spawn_agent|team_dispatch|resume_agent)/i.test(exec.name))
        reason=(reason?reason+'。':'')+'请使用 group_mention 委派本群固定成员，用 group_status 查询成员。此会话不支持直接调用宿主子智能体。'
      else if(outsideTeam.test(exec.name)&&!isTeamWorkflow(exec))reason=reason||'请使用固定团队成员与本群调度，宿主管理及自动化需单独授权'
    }else if(!['read','read_image','glob','grep'].includes(exec.name))reason='此任务记录窗口只能查阅资料，请返回团队主会话执行操作'
  }
  if(link.native&&!['read','read_image','glob','grep'].includes(exec.name))reason='原生项目仅允许读取本地项目资料'
  if(!reason&&['team_dispatch','team_dispatch_batch'].includes(exec.name)&&!canDelegate(link,link.owner))reason='仅当前团队负责人可委派'
  if(!reason&&(who.policy!=='inherit'||link.workspace||link.project&&link.a.policy!=='inherit')){
    if(exec.host||exec.parent?.host)reason='受限模式禁止切换远程执行主机'
    else if(localFiles.has(exec.name)&&!(link.scope==='ws-team'&&link.agent===link.snap?.leader&&who.policy==='inherit')){
      reason=fileVeto(link.root,ctx.workingDirectory.get(exec.agent.session),exec.arguments)
    }
  }
  return reason||undefined
}

const turnKey=anchor=>anchor?createHash('sha256').update(String(anchor)).digest('hex'):''
function dispatchTurn(session){
  try{
    const id=session.snapshotEvents?.().findLast(e=>e.type==='user/message'&&e.data?.source?.kind==='user')?.data?.id
    return id&&'u:'+id
  }catch{return undefined}
}
export function dispatchAlert(db,sid,binding,team,leader,tool,reason,support=false,anchor){
  if(!sid||!binding||!team||!leader||!(['group_mention','group_plan','group_review','group_self_check',
    'team_dispatch','team_dispatch_batch'].includes(tool)||tool==='group_send'&&support))return
  // Only store a diagnostic code. A tool argument, host error or model
  // response must never become the content of an authorization prompt.
  // These already have a scoped decision in the main chat. A second alert
  // would have no action that could resolve that decision.
  if(/^(?:变更还有待确认的部分|计划有待确认的草案)/.test(reason))return
  let code=dispatchReason(reason)
  if(['duplicate','planned','draft','refused','cancelled','pending'].includes(code))return
  try{
    // Review deliberately collapses stale receipt and authority checks into
    // one refusal. A revocation during its async lookup still needs a notice.
    if(!code&&tool==='group_review'){
      const snap=db.snapshot(team,sid,binding)
      const actor=snap.leader===leader&&snap.agents.find(a=>a.id===leader)
      if(actor?.enabled&&veto(actor,'group_review',{}))code=actor.policy==='none'?'conversation':'grant'
    }
    if(!code&&tool==='group_mention')code='dispatchFailed'
    if(!code)return
    db.sql(`INSERT INTO group_dispatch_alerts(session,tool,binding,team,leader,reason,ts,turnKey,dismissed)
      VALUES(?,?,?,?,?,?,?,?,0) ON CONFLICT(session,binding,team,leader,tool) DO UPDATE SET
      reason=excluded.reason,ts=max(excluded.ts,group_dispatch_alerts.ts+1),turnKey=excluded.turnKey,dismissed=0
      WHERE reason!=excluded.reason OR turnKey IS NOT excluded.turnKey OR
        (ts<=excluded.ts-600000 AND (dismissed=0 OR turnKey=''))`,
      sid,tool,binding,team,leader,code,Date.now(),turnKey(anchor))
  }catch{/* Diagnostics can never relax or replace a denial. */}
}
export function clearDispatchAlert(db,scope,tool){
  db.sql(`UPDATE group_dispatch_alerts SET dismissed=1 WHERE session=? AND binding=? AND team=? AND leader=?
    AND tool=? AND turnKey=? AND dismissed=0`,scope.sid,scope.binding,scope.snap.id,scope.actor.id,tool,turnKey(scope.anchor))
}
// A rejected tool attempt may be corrected in the same leader turn. Retain
// the diagnostic until a real submission clears it. Decisions, access denials
// and file safety warnings must remain actionable while the leader is busy.
const correctable=new Set(['incomplete','member','designated','disabled','model','vision','limit','dispatchFailed'])
function pendingDispatchKey(events){
  const e=events.findLast(e=>e.type==='turn/start'||e.type==='turn/end'||e.type==='user/message'&&!isBackground(e))
  if(e?.type==='user/message'&&e.data?.source?.kind==='user'&&e.data.id)return turnKey('u:'+e.data.id)
}
export function dispatchAlerts(db,{sessionId,bindingId,team,leader,groupDelegate,canGrant},liveEvents){
  const rows=db.all('SELECT tool,reason,ts,turnKey FROM group_dispatch_alerts WHERE session=? AND binding=? AND team=? AND leader=? AND dismissed=0 AND ts>? ORDER BY ts',
    sessionId,bindingId,team,leader??null,Date.now()-600000)
  const pending=liveEvents&&rows.length?pendingDispatchKey(liveEvents):undefined
  return rows
    .filter(a=>Object.hasOwn(alertMessages,a.reason)&&(!groupDelegate||!['conversation','grant','unavailable'].includes(a.reason)))
    .filter(a=>!pending||a.turnKey!==pending||!correctable.has(a.reason))
    .map(({tool,ts,reason:code})=>({tool,ts,code,reason:alertMessages[code],
      canGrant:!!canGrant&&['grant','unavailable'].includes(code),confirmation:['confirmation','direct','scope'].includes(code)}))
}
// Dry run only: reuse the actual guard, without writing audit or usage records.
// DSH and other guards retain the final decision, including interactive approval.
export function permissionView(ctx,db,agent,args={},control){
  const link=access(ctx,db,agent.session)
  if(!link||link.denied||!link.who)throw Error(link?.denied||'团队会话身份已失效')
  let registered
  try{registered=agent.ctx.tools.getAll(agent).map(t=>t.name)}catch{}
  const receipt=isLeader(link)&&resultTurn(agent.session)
  const scope=receipt&&receiptScope(ctx,db,link,agent.session,receipt)
  const common=['read','read_image','write','edit','apply_patch','pwsh','bash','web_search','web_fetch','group_mention','group_review','group_read_attachment']
  const names=args.tool?[args.tool]:[...new Set([...common,...(registered||[])])].slice(0,90)
  const checks=names.map(name=>{
    const file=args.file??(scope?.outputs?.[0]||'deliverables/')+'summary.md'
    const parameters={name:args.skill,file_path:file,path:args.file}
    const exec={name,agent,arguments:parameters}
    const reason=toolDenial(ctx,db,link,exec)||workToolDenial(control,link,exec)
    if(isLeader(link)&&!receipt&&!link.automation&&['group_mention','group_plan'].includes(name)&&
        dispatchReason(reason)==='grant'&&link.who.policy!=='none')
      return {name,registered:registered?registered.includes(name):null,permitted:false,canRequest:true,
        reason:'未开启默认委派。收到本轮明确任务时可提交分工或计划，系统会询问用户，确认前不得声明已派单。'}
    return {name,registered:registered?registered.includes(name):null,permitted:!reason,reason:reason||undefined}
  })
  return {member:link.who.name,policy:link.who.policy,dshMode:dshMode(ctx,agent.session),
    phase:link.automation?'automation':receipt?'receipt':isLeader(link)?'leader':'member',
    ...(receipt?{files:scope?.files||[],outputs:scope?.outputs||[]}:{}),
    checks,note:'registered 表示 DSH 注册情况，null 表示未知。permitted 仅代表通过插件检查。文件默认按本次交付目录的 summary.md 试算，技能请提供确切名称。实际写入前另查文件占用，命令等未核实写入目标的操作不保证隔离。最终遵守 DSH 当前授权和审批。'}
}

// Evidence is local to an authorized team branch. Neither the recorder nor a
// later recheck may turn permission to write into permission to inspect.
function writeTarget(ctx,link,exec,writers){
  if(link.project?.kind!=='team'||!['write','edit'].includes(exec.name))return
  const name=exec.name,file=exec.arguments?.file_path??exec.arguments?.path
  if(typeof file!=='string'||!file||file.length>4096)return
  let shared
  const authorized=current=>{
    if(!current||current.denied||current.project?.kind!=='team'||current.run!==link.run||exec.name!==name||
      current.agent!==link.agent||current.root!==link.root||exec.host||exec.parent?.host||exec.signal?.aborted||
      (exec.arguments?.file_path??exec.arguments?.path)!==file)return false
    if(veto(current.who,'read',{})||veto(current.a,'read',{})||veto(current.who,exec.name,exec.arguments))return false
    if(shared)return shared.valid(current)
    return !fileVeto(link.root,ctx.workingDirectory?.get?.(exec.agent.session),{file_path:file})
  }
  try{
    if(authorized(link))return {root:link.root,file,guard:fileVeto,authorized}
    if(!exec.host&&!exec.parent?.host&&!exec.signal?.aborted&&!link.denied&&
       !veto(link.who,'read',{})&&!veto(link.a,'read',{})&&!veto(link.who,name,exec.arguments)){
      shared=writers.evidence(link,exec)
      if(shared)return {root:shared.root,file:shared.file,guard:fileVeto,authorized,shared:true,parent:shared.parent,receipt:shared.receipt}
    }
  }catch{}
}
const safeDuringHold=new Set(['read','read_image','glob','grep','group_history','group_status',
  'group_read_attachment','group_progress','group_knowledge','group_project','group_permissions'])

// A restricted repair can use local file tools under the existing DSH
// permission checks. An opaque shell, host tool or remote action cannot be
// verified as local and must not be used to publish on its behalf.
function externalAction(exec){
  if(exec.host||exec.parent?.host)return
  const command=exec.arguments?.command
  const exact=typeof command==='string'&&/^(?:bash|pwsh|exec|shell|powershell)$/iu.test(exec.name)&&
    /^(?:git (commit|push)|(deploy|publish|release|upload)|npm (publish))(?: [a-zA-Z0-9_./:@=-]+| "[\p{L}0-9 _.:-]+")*$/u.exec(command)
  const name=exact?exact[1]||exact[2]||exact[3]:exec.name
  const action=/^(?:git[_-])?commit$/iu.test(name)?'commit':/^(?:git[_-])?push$/iu.test(name)?'push':
    /^(?:deploy|publish|release)$/iu.test(name)?'publish':/^(?:upload|send_email|share)$/iu.test(name)?'share':null
  if(action)return {action,command:exact&&command}
}
function operationDenial(instructions,rules,exec,node,onPublish,onAsk){
  let scope=rules.find(r=>r.operations)?.operations
  const {action,command}=externalAction(exec)||{}
  if(action&&!node&&exec.callId&&instructions.approvals&&(scope||action==='publish')){
    const context=instructions.context.get(rules)
    const target=action==='publish'&&toolEnvironment(exec.arguments,command)
    const bare=command?/^(?:deploy|publish|release|npm publish)$/u.test(command)&&Object.keys(exec.arguments).length===1:
      !Object.keys(exec.arguments||{}).length
    if(context&&!context.run&&(action!=='publish'||target||bare)&&!rules.some(r=>r.noPublish)){
      const family=command&&/^(?:deploy|publish|release|npm publish)/u.exec(command)?.[0]
      const tool={operationCall:[exec.name,action==='publish'?[family,target||'']:exec.arguments],operations:[action],targets:target?[target]:[],
        task:'负责人调用 '+exec.name}
      scope=instructions.approvals.effective(rules,tool)
      if(target&&!scope?.native&&context.answers){
        const prior=instructions.approvals.effective(rules,{operationCall:[exec.name,[family,'']]})
        if(prior?.native)scope=prior
      }
      if(scope?.native?.reject)return scope.message
      if(action==='publish'&&!target&&scope?.chosenTarget)
        return '已选'+environmentName(scope.chosenTarget)+'，请在工具参数中明确指定此环境。当前调用未执行。'
      if(!scope?.native&&onAsk&&instructions.approvals.collect(rules,[tool]).length)
        onAsk({sid:context.sid,binding:context.binding,anchor:context.anchor,nodes:[tool]})
    }
  }
  const publishTool=/^(?:deploy|publish|release)$/iu.test(exec.name)||
    /^(?:deploy|publish|release|npm publish)(?:\s|$)/u.test(exec.arguments?.command||'')
  if(!scope&&!rules.some(rule=>rule.noPublish))return publishTool?'发布尚未获准，等待明确授权和目标环境':undefined
  if(node&&readTask(node))return '本步只读排查，不能执行写入、提交或对外操作。'
  const remote=exec.host||exec.parent?.host
  if(!remote&&localFiles.has(exec.name))return
  if(scope&&!remote){
    // A named external action must be both requested and assigned. Do
    // not guess an opaque command's effects from keywords in its payload.
    if(action&&scope.actions[action]==='allow'&&(!node||taskOperations(node).includes(action))){
      if(action!=='publish'){
        if(scope.native)onPublish?.(()=>instructions.approvals.issue(scope,action,exec))
        return
      }
      const targets=node&&publicationTargets(node)
      if(targets&&!targets.length&&scope.chosenTarget)targets.push(scope.chosenTarget)
      const target=toolEnvironment(exec.arguments,command,targets?.length===1&&targets[0])
      const rule=target&&publicationRule(scope.publication,target)
      if(rule?.state!=='allow'||node&&(targets.length!==1||targets[0]!==target))
        return '发布目标环境不明确或与授权、分工不符。'
      const context=instructions.context.get(rules)
      if(!context)return '无法核对本次发布授权。'
      if(!node){
        const result=instructions.publications.check(context,rule)
        if(result.reason)return result.reason
      }
      const publish=()=>instructions.publications.issue(context,rule)
      onPublish?.(scope.native?()=>instructions.approvals.issue(scope,action,exec,publish):publish)
      return
    }
  }
  return (!scope||scope.actions.publish==='deny'?'用户已禁止发布。':'')+'不能执行未获准的对外操作、提交或无法核实的命令。'
}
// Each tool call crosses this guard, including a worker that was already
// running when the user froze writes. This never grants new permissions.
export function workToolDenial(control,link,exec,onPublish,onAsk){
  if(!control?.work||(!exec.host&&!exec.parent?.host&&safeDuringHold.has(exec.name)))return
  const session=exec.agent?.session
  const instructions=control.room?.group?.instructions
  if(link.project?.kind==='team'&&link.run){
    const sid=session?.header?.parentSession
    if(sid&&instructions){
      const rules=instructions.forRun(sid,link.run)
      const node=rules.length&&control.work.task(link.run)
      const block=instructions.block(rules,node,externalAction(exec)?.action)
      if(block)return block.message
      const restricted=operationDenial(instructions,rules,exec,node,onPublish)
      if(restricted)return restricted
      if(!instructions.allowed(rules,link.agent)||rules.some(rule=>rule.readOnly||rule.scope==='read'))
        return '用户已限制执行成员或指定只读排查，不能写入、运行命令、转派或对外操作。'
    }
    if(sid&&(control.work.restricted(sid,link.run)||control.isPaused(sid,link.run)||control.isStopped(sid,link.run)))
      return '本次分工已受限，不能进行新的写入或派工。可返回已有证据。'
  }else if(isLeader(link)&&session){
    const events=session.snapshotEvents?.()||[]
    const receipt=resultTurn(session,events)
    const input=!receipt&&events.findLast(e=>e.type==='user/message'&&e.data?.source?.kind==='user')?.data
    const source=receipt?.source?.anchor||input?.id
    if(!source)return
    if(input)instructions?.capture?.(session,input)
    const key=receipt?source:'u:'+source
    const held=control.work.effective(session.id,key)
    if(control.work.reserved(session.id,key)||held&&held.mode!=='release')
      return '这是控制消息或受限工作，只可查阅进度和已有资料。'
    // Dispatch tools validate the recipient and action again at reservation.
    // A leader must not perform a restricted member's work via a direct tool.
    if(instructions&&!['group_plan','group_review','group_mention','group_self_check','group_send','group_intent'].includes(exec.name)){
      const rules=instructions.list(session.id,key)
      const restricted=operationDenial(instructions,rules,exec,undefined,onPublish,
        !receipt&&!link.automation&&rules.every(rule=>rule.scope==='solo'||!rule.readOnly&&!rule.approval&&
          (rule.scope==='approval'||rule.scope==='member'&&rule.members.some(a=>a.id===link.agent)))?onAsk:undefined)
      if(restricted)return restricted
      if(rules.some(rule=>rule.scope!=='solo'&&(rule.scope!=='approval'&&!rule.members.some(a=>a.id===link.agent)||
        rule.readOnly||rule.scope==='read'||rule.approval&&held?.mode!=='release')))
        return '用户已限定执行成员或要求先批准修改，本轮只能查阅资料并按限制协调分工。'
    }
  }
}
export function installPolicy(ctx,db,health) {
  const identity=session=>access(ctx,db,session)
  const billing=new WeakMap()
  const handoff=agent=>health?.team?.workspace?.switching?.has(agent)?'负责人配置已更新，请在下一轮继续':null
  const trace=toolEvents(db,session=>ctx.workingDirectory?.get?.(session))
  const room=health?.team??{db,workspace:{route:sid=>workspaceRoute(ctx,db,sid)}}
  const commands=commandWrites(room,identity)
  const replay=actionGuard(db,(exec,outer)=>writers.rebaseOf(exec,outer))
  // No cache directories, databases, timers or skill discovery at startup.
  const cacheAccess=(exec,...also)=>{
    const link=identity(exec.agent?.session)
    if(link&&[exec,...also].every(call=>!toolDenial(ctx,db,link,call,handoff(exec.agent))&&
      !workToolDenial(health?.team?.group?.control,link,call)))return link
  }
  const cache=db.base&&existsSync(join(db.base,'skill-cache.json'))&&installSkillCache(ctx,db,cacheAccess,(...args)=>writers.checkCache(...args))
  let legacy
  const writers=writerGuard(room,session=>ctx.workingDirectory?.get?.(session),ctx,(p,exec)=>{
    const link=identity(p.session)
    if(!link||link.denied)return false
    if(p.main?(!isLeader(link)||p.owner!=='main:'+p.session.id):link.run!==p.owner)return false
    const read={...exec,name:'read',arguments:{file_path:p.target}}
    return !toolDenial(ctx,db,link,read,handoff(exec.agent))&&!workToolDenial(health?.team?.group?.control,link,read)
  },fileVeto)
  const documents=documentReads(ctx,fileVeto,sid=>health?.team&&writerRoot(health.team,sid),exec=>{
    const link=identity(exec.agent.session)
    if(link&&!toolDenial(ctx,db,link,exec,handoff(exec.agent))&&
       !workToolDenial(health?.team?.group?.control,link,exec))return link
  })
  ctx.on('tools/execute',(exec,next)=>commands.execute(exec,()=>replay.execute(exec,()=>{
    if(exec.name==='workflow'){
      const current=identity(exec.agent?.session)
      if(isTeamWorkflow(exec)||isLeader(current)||current?.project?.kind==='team')
        return teamWorkflow(room,exec,()=>{
          const link=identity(exec.agent.session)
          return (isLeader(link)||link?.project?.kind==='team')&&!exec.host&&!exec.parent?.host&&
            !toolDenial(ctx,db,link,exec,handoff(exec.agent))&&!workToolDenial(room.group.control,link,exec)
        },trace.computed)
    }
    const run=()=>writers.execute(exec,exec.name==='read'?()=>documents.read(exec,next):next)
    return cache&&cache.managed(exec)?cache.execute(exec,run):run()
  })),{global:true})
  ctx.on('tools/pre-execute',async(exec,next)=>{
    const decision=await next()
    if(!['allow','ask'].includes(decision.kind)||exec.host||exec.parent?.host)return decision
    if(room.group&&exec.signal&&exec.callId&&externalAction(exec)){
      const inspect=()=>{
        const link=identity(exec.agent?.session)
        if(!isLeader(link)||link.denied||toolDenial(ctx,db,link,exec,handoff(exec.agent)))return
        let batch
        const reason=workToolDenial(room.group.control,link,exec,undefined,b=>{batch=b})
        if(reason&&batch)return batch
      }
      const batch=inspect()
      if(batch)try{
        const validate=()=>{
          need(JSON.stringify(inspect())===JSON.stringify(batch),'当前操作已变化。')
          return batch.anchor
        }
        await room.group.instructions.approvals.enqueueTool({...batch,signal:exec.signal,validate})
      }catch(e){return {kind:'deny',reason:e instanceof Notice?e.message:'操作授权已失效。'}}
    }
    if(room.group&&exec.signal&&exec.callId&&dispatchTool(exec)){
      const link=identity(exec.agent?.session)
      if(!isLeader(link)||link.denied||link.who?.policy==='none'||!veto(link.who,'team_dispatch',{}))return decision
      // All independent vetoes remain in force. DSH still processes its
      // original allow/ask decision and every guard after this question.
      if(toolDenial(ctx,db,{...link,who:{...link.who,sessionGrant:true}},exec,handoff(exec.agent))||
         workToolDenial(room.group.control,link,exec))return decision
      let host
      try{host=ctx.get?.('userQuestions')}catch{}
      if(!host?.ask)return decision
      let scope
      try{
        scope=room.group.scope(exec.agent)
        if(scope.notice||scope.parent)return decision
        need(scope.direct,'仅可按本轮用户的明确请求派发任务')
        await askDispatch(room.group,exec,scope,host)
        return decision
      }catch(error){
        const reason=error instanceof Notice?error.message:alertMessages.dispatchFailed
        const anchor=dispatchTurn(exec.agent.session)
        if(!scope||scope.anchor===anchor)
          dispatchAlert(db,exec.agent.session.id,link.workspace.bindingId,link.owner,link.agent,exec.name,reason,false,anchor)
        return {kind:'deny',reason}
      }
    }
    if((cache||legacy)&&['read','write','edit'].includes(exec.name)){
      if(cache){
        const reason=await cache.prepare(exec)
        if(reason)return {kind:'deny',reason}
      }
      if(legacy&&!(cache&&cache.managed(exec))){
        const reason=await legacy.prepare(exec)
        if(reason)return {kind:'deny',reason}
        if(exec.signal?.aborted)return {kind:'cancel'}
      }
    }
    if(!['write','edit'].includes(exec.name))return decision
    if(exec.signal?.aborted)return {kind:'cancel'}
    const authorized=()=>{
      const link=identity(exec.agent?.session)
      if(link&&!toolDenial(ctx,db,link,exec,handoff(exec.agent))&&
        !workToolDenial(health?.team?.group?.control,link,exec))return link
    }
    const link=authorized()
    if(!link)return decision // Existing guard records the policy denial.
    // An already completed operation needs no writer slot or wait queue.
    const reason=replay.check(link,exec,true)||await writers.prepare(link,exec,authorized,decision.kind==='allow',cache&&cache.ticket(exec))
    if(exec.signal?.aborted||health?.team?.closing||health?.team?.flow?.closing||db.db.isOpen===false)return {kind:'cancel'}
    if(!reason)return decision // In particular, preserve every DSH approval.
    audit(db,link.thread||'',link.who?.name||'已删除','拒绝工具',exec.name+' · '+reason)
    return {kind:'deny',reason}
  },{global:true})
  ctx.tools.guard(exec=>{
    const link=identity(exec.agent?.session)
    if(!link)return
    const who=link.who
    let issue
    let checked=link
    if(room.group&&hasDispatchChoice(exec)){
      try{
        if(dispatchChoice(room.group,exec,room.group.scope(exec.agent)))checked={...link,who:{...who,sessionGrant:true}}
      }catch{return '本次授权确认已失效，请在主会话核对。'}
    }
    const reason=toolDenial(ctx,db,checked,exec,handoff(exec.agent))||
      workToolDenial(health?.team?.group?.control,link,exec,record=>{issue=record})||replay.check(link,exec)||commands.check(link,exec)||
      (['write','edit'].includes(exec.name)?withToolProgress(db,link,exec,()=>writers.begin(link,exec)):writers.begin(link,exec))||issue?.()
    let local=''
    if(!reason&&link.project?.kind==='task'&&localFiles.has(exec.name)){
      const target=['glob','grep'].includes(exec.name)?exec.arguments?.path??'.':exec.arguments?.file_path
      const cwd=ctx.workingDirectory.get(exec.agent.session)
      if(typeof target==='string'&&!fileVeto(link.root,cwd,{path:target}))local=relative(link.root,resolve(cwd,target)).split(sep).join('/').slice(0,700)
    }
    if(!reason&&exec.name==='read')documents.begin(exec,link)
    let probe
    if(!reason&&link.project?.kind==='team'&&!exec.host&&!exec.parent?.host&&['read','read_image'].includes(exec.name)){
      const cwd=ctx.workingDirectory?.get?.(exec.agent.session)
      if(!fileVeto(link.root,cwd,exec.arguments))probe=metadata=>readStamp(link.root,exec.arguments,fileVeto,metadata)
    }
    if(reason&&link.scope==='ws-team'&&!link.denied&&link.agent===link.snap?.leader&&
      !(exec.name==='group_plan'&&exec.arguments?.op==='list'))
      dispatchAlert(db,exec.agent.session.id,link.workspace?.bindingId,link.owner,link.agent,exec.name,reason,exec.arguments?.intent==='support',
        dispatchTurn(exec.agent.session))
    withToolProgress(db,reason?undefined:link,exec,()=>{
      const recorded=trace.begin(exec,link,reason,local,probe,!reason&&writeTarget(ctx,link,exec,writers))
      const sub=exec.name==='skill'&&link.scope!=='ws-assistant'?' '+String(exec.arguments?.name||''):''
      audit(db,link.thread||'',who?.name||'已删除',reason?'拒绝工具':recorded==='merge-child'?'合并写入复核':'调用工具',exec.name+sub+(reason?' · '+reason:''))
    })
    return reason||undefined
  })
  ctx.on('tools/post-execute',async(exec,result,next)=>writers.present(exec,result,await next()),{global:true})
  ctx.on('tools/result',(exec,result)=>{
    try{replay.finish(exec,result,writers.unsent?.(exec))}catch{ctx.logger?.warn?.('工具确认记录未更新，请核对原回执')}
    forgetChoice(exec)
    const link=identity(exec.agent?.session)
    // Record the native proof while its reservation is live. Peer delivery
    // may only advance after this exact tool has a completed receipt.
    if(cache)cache.end(exec,result,link)
    if(!legacy&&exec.name==='skill'&&link?.run&&!result.isError)legacy=skillReadQueue(ctx,db,cacheAccess)
    legacy?.end(exec,result,link)
    withToolProgress(db,link,exec,()=>{
      try{trace.end(exec,result.isError,link)}
      finally{writers.end(exec,result,link)}
      if(link?.agent)audit(db,link.thread,link.agent,result.isError?'工具未成功':'工具完成',exec.name)
    })
  },{global:true})
  ctx.on('session/event',(session,event)=>{
    if(event.type==='turn/start'||event.type==='turn/end'||event.type==='user/message'&&event.data?.source?.kind==='user'){
      const agent=ctx.agents?.get?.(session.id)
      if(agent?.session===session)expireDispatch(agent)
    }
    writers.event(session,event)
    if(event.type==='turn/end'||event.type==='turn/start'){
      if(cache)cache.close(session)
      legacy?.close(session)
    }
    if(event.type==='turn/end')billing.delete(session)
    if(event.type==='turn/end'||event.type==='turn/start')replay.closed(session,event)
    if(event.type!=='assistant/message')return
    const link=billing.get(session)||identity(session)
    if(link?.agent)charge(db,session.id,event,link)
  },{global:true})
  ctx.on('agent/pre-step', async (step,next)=>{
    const {agent,modelSelection}=step
    const link=identity(agent.session)
    legacy?.progress(agent.session,link)
    if(link){
      const a=link.a
      const reject=reason=>{
        rememberRejection(db,link,step,reason)
        audit(db,link.thread,a?.name,'拦截请求',reason)
        return {kind:'reject'}
      }
      const reason=link.denied||handoff(agent)||(!a?'会话模型与档案不一致':
        await stepModelReason(ctx,health?.team,link,step)||handoff(agent)||gate(db,link.snap,a,modelSelection))
      if(reason)return reject(reason)
      if(isLeader(link)&&health?.team?.group?.dispatch?.admits(link,step.messages)===false)
        return reject('原回执、负责人或审批状态已变化，请核对原交付。')
      // A handover during a request cannot move the previous leader's
      // charges to the new one. The model itself comes from the receipt.
      if(isLeader(link)||link.scope==='native-team')billing.set(agent.session,{owner:link.owner,agent:link.agent,thread:link.thread})
      if(health&&(link.workspace?.kind==='team'||link.project?.kind==='team')){
        const decision=await next()
        try{
          const view=link.workspace?await health.annotate(step,decision,link.workspace):decision
          return effortNotice(db,link,agent.session,health.team?.group?.mail?.inject(step,view)??view)
        }
        catch{return reject('团队上下文核验失败，请刷新原会话后重试')}
      }
    }
    return next()
  },{global:true})
}
