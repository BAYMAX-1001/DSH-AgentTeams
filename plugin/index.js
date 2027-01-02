import {workflowPacket,watchWorkflow,closeWorkflowWatch} from './workflow-watch.js'
import {ExternalWorkflows} from './external-workflows.js'
import {parseWorkflowCommand} from './external-library.js'
import {nativePlanRunner} from './native-workflow.js'
import {recoverNativeAudit} from './native-audit.js'
import {observeTeamInput} from './group-input.js'
import {storageRoots} from './storage.js'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { writeFileSync,renameSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import {checkPath,uiCheck} from './ui-check.js'
import {modelPortraits} from './model-portraits.js'
import {archiveInbox} from './inbox-archive.js'
import {confirmDelivery} from './delivery-close.js'
import {archiveAdvice} from './native-archive.js'
import {projectReview} from './project-review.js'
import {sampleAction,sampleRequest} from './review-stats.js'
import {setContextMode} from './workspace-efficiency.js'
import manifest from './package.json' with {type:'json'}
import { Store, need, Notice, field } from './store.js'
import { DshRuntime } from './runtime.js'
import { Flow } from './flow.js'
import {bindSession,installPolicy,pricing,stats,memo} from './policy.js'
import {groupModelCheck,profileModel,rememberModel} from './group-model.js'
import {files,upload,download} from './files.js'
import {QQ} from './qq.js'
import {qqSessions,qqStatus,watchQQRoutes,qqRouteStatus} from './qq-sessions.js'
import {channelSessions} from './channels.js'
import {sessionPacket} from './group-snapshot.js'
import {groupExecutionLog} from './execution-history.js'
import {Presets,personaPrefix} from './presets.js'
import {TeamRoom} from './teamroom.js'
import {MemberHealth} from './member-health.js'
import {generateAgent} from './agent-draft.js'
import {Attention} from './attention.js'
import {GroupAutomation} from './group-automation.js'
import {acceptanceLibrary,projectLookup} from './report-archive.js'
import {workspaceResources} from './workspace-resources.js'
import {projectReferences} from './project-references.js'
import {teamSettings} from './team-settings.js'
import {deliveryAction} from './main-delivery.js'
import {repositoryBinding} from './repository-binding.js'
import {listActivity,setSessionProgress,invalidateActivity} from './session-activity.js'
import {evidence} from './task-evidence.js'
import {TaskWindows} from './task-windows.js'
import {installTeamContext} from './team-context.js'
import {installTeamTool} from './team-tool.js'
import {AGENT_PRESET_PREFIX,TEAM_PRESET_PREFIX,setTeamsState,getTeamsState,activeTeamsVersion} from './state.js'

const path = '/plugins/dsh-agent-teams-local/api'
export const inject = ['webServer','llm','sessionController','sessions','tools','skills','workingDirectory','agents','agentPresets','workspaceRegistry','sessionQuery']

const taskChanges=new Set(['worker','approve','resume','control','stop','hold','rework','intervene','direct','upload','memo','retryNative','followNative'])
export async function dispatch(db,flow,runtime,p,env={},signal) {
  const write=taskChanges.has(p.action)
  if(['listTasks','openTask','archiveTask','createTask','followTask','sourcePreview','sourceApply','sourceRollback'].includes(p.action))
    await env.team.workspace.checkSource(p.session)
  if(flow.windows&&(write||p.action==='detail'||p.action==='download'||p.action==='previewqq'&&p.thread)){
    const id=field(p.action==='previewqq'?p.thread:p.id,50)
    if(flow.windows.bindingForThread(id)){
      const source=await env.team.workspace.checkSource(p.session)
      if(write)need((p.thread==null||p.thread===id)&&!source.denied,'请核对原任务窗口')
      if(p.action==='worker')need(source.active&&source.kind==='task'&&source.thread===id&&
        p.run&&Number.isInteger(p.round)&&Number.isInteger(p.revision)&&p.slot&&p.agent,'请选择当前任务的执行步骤')
    }
    if(!flow.windows.guard({...p,id},{read:!write})){
      const quick=db.get('SELECT c.session,t.run FROM team_session_runs s JOIN conversation_routes c ON c.session=s.session JOIN threads t ON t.id=s.thread WHERE s.thread=?',id)
      if(quick){
        need(quick.session===p.session,'只能从原工作区会话查看点名记录')
        const origin=await env.team.workspace.checkSource(p.session)
        need(origin&&!origin.denied&&!origin.archived&&!origin.pending,'请从原工作区重新打开')
        if(write){
          need(quick.run===p.run,'操作已过期，请刷新任务')
          if(origin.kind==='team')need(p.action==='approve','请在群聊调用链中选择对应的成员和操作')
        }
      }
    }
  }
  const afterSave=async id=>{
    env.team?.group?.dispatch?.alerts?.recheckBudget(id)
    try{ await env.presets?.serialize(()=>env.presets.syncAll()) }catch(e){ env.ctx?.logger?.warn?.('智能体与团队：同步预设失败：'+(e?.message||e)) }
    const saved=db.profiles().find(x=>x.id===id)
    if(saved?.kind==='team')try{ await env.team?.ensureRoom?.(id,saved) }catch(e){ env.ctx?.logger?.warn?.('智能体与团队：准备团队工作区失败：'+(e?.message||e)) }
  }
  switch (p.action) {
    case 'generateAgent': return generateAgent(runtime,p,signal)
    case 'projectLookup': return projectLookup(env.team,p)
    case 'teamSettings': return teamSettings(env.team,p,afterSave)
    case 'groupDelivery': return deliveryAction(env.team.group,p)
    case 'workspaceResources': return workspaceResources(env.team,p)
    case 'projectReferences': return projectReferences(env.team,p)
    case 'acceptanceLibrary': return acceptanceLibrary(env.team,p)
    case 'repositoryBinding': return repositoryBinding(env.team,p)
    case 'sessionActivity': return listActivity(env.team,p.sessions,p.includeIdle===true,p.background===true,p.showDetached===true)
    case 'setSessionProgress': return setSessionProgress(env.team,p)
    case 'projectReview': return projectReview(env.team,p)
    case 'contextMode': return setContextMode(env.team,p)
    case 'teamDirectory': return {teams:db.profiles().filter(p=>p.kind==='team').map(({id,name})=>({id,name}))}
    case 'list': {
      // Workspaces have their own session-specific list. Keep private task titles
      // out of the legacy team's history and its "continue latest" shortcut.
      const hidden=new Set(db.all('SELECT thread FROM team_rooms').map(r=>r.thread))
      if(flow.windows){
        for(const item of db.all("SELECT thread FROM workspace_tasks UNION SELECT s.thread FROM team_session_runs s JOIN conversation_routes c ON c.session=s.session"))hidden.add(item.thread)
      }
      return {profiles:db.profiles().map(a=>a.kind==='agent'?{...a,...db.appearance(a.id)}:a),
        threads:db.list().filter(t=>!hidden.has(t.id)),models:await runtime.catalog(),...await runtime.capabilities(),
        native:flow.native.capabilities(),peers:flow.qq.list(),usage:stats(db)}
    }
    case 'save': {
      const id=db.save(p.profile,await runtime.catalog(),p.successors)
      await afterSave(id)
      return {id}
    }
    case 'remove': {
      const id=p.profile?.id
      db.remove(p.profile,p.successors,p.successors?.length?await runtime.catalog():[])
      if(p.successors?.length)await afterSave(id)
      else try{ await env.presets?.syncById?.(id) }catch(e){ env.ctx?.logger?.warn?.('智能体与团队：同步预设失败：'+(e?.message||e)) }
      return {}
    }
    case 'detail': {
      const d=db.detail(field(p.id,50))
      const workspace=flow.windows?.bindingForThread(d.id)
      const traced=workspace?evidence(db,flow.live.decorate(d)):null
      const result=flow.live.decorate(flow.native.decorate(flow.collab.decorate(traced?{...traced,stages:traced.stageHistory}:d)))
      if(result.waiting){
        result.waiting={...result.waiting,...flow.approvalControl(d.run)}
        const option=!result.waiting.controlHeld&&flow.sessionPlan(d,p.session)
        if(option)result.waiting.sessionGrantVersion=option.version
      }
      if(flow.windows)flow.windows.decorate(result)
      if(result.window?.code&&result.window.session===p.session)
        result.verifications=flow.windows.source.verify.history(d.id)
      return {...result,links:result.links.map(l=>({...l,...runtime.branches?.state(l.session)})),files:files(db,d)}
    }
    case 'sourceVerify': case 'sourceCancel': return flow.windows.source.verify.handle(p)
    case 'sourcePreview': case 'sourceApply': case 'sourceRollback': return flow.windows.source.handle(p)
    case 'attention': case 'attentionOpen': case 'attentionRead': case 'watchSettings': return flow.attention.handle(p)
    case 'groupAutomation': return flow.automation.handle(p)
    case 'groupMark': return env.team.group.mark(p)
    case 'dismissDispatchAlert': return env.team.group.dismissDispatchAlert(p)
    case 'groupFile': return env.team.group.media.download(p)
    case 'groupSharedFile': return env.team.group.media.downloadShared(p)
    case 'groupFileLocation': return env.team.group.media.location(p)
    case 'qqSessions': return qqSessions(env,db)
    case 'switchQQSession': return channelSessions(env,db,{...p,type:'qq'})
    case 'channelSessions': return channelSessions(env,db)
    case 'channelGuide': return {text:await readFile(new URL('./CHANNEL_ADAPTER.md',import.meta.url),'utf8')}
    case 'qqRouteStatus': return qqRouteStatus(env.ctx,p)
    case 'switchChannelSession': return channelSessions(env,db,p)
    case 'groupToolDefault': return env.team.group.monitor.toolGrants.change(p)
    case 'operationDefault': return env.team.group.instructions.approvals.revoke(p)
    case 'operationApproval': return env.team.group.instructions.approvals.retry(p,signal)
    case 'groupToolApproval': return env.team.group.monitor.toolApproval(p)
    case 'groupCompact': return env.team.group.monitor.compact(p)
    case 'groupExecutionLog': return groupExecutionLog(env.team.group,p)
    case 'groupExtendDeadline': return env.team.group.monitor.extend(p)
    case 'groupAnswerMode': return env.team.group.answer.change(p)
    case 'groupModelCheck': return groupModelCheck(env.team,p,signal)
    case 'groupSummaryWake': return env.team.group.dispatch.alerts.act(p)
    case 'groupCompactMain': return env.team.group.answer.compact(p)
    case 'groupCompactPolicy': return env.team.group.answer.setPolicy(p)
    case 'groupOverview': return env.team.group.monitor.overview(p)
    case 'groupLocate': return env.team.group.monitor.locate(p)
    case 'groupControl': return env.team.group.control.act(p)
    case 'groupFollowup': return env.team.group.followups.act(p)
    case 'groupIntent': return env.team.group.intents.act(p)
    case 'archiveInbox': return archiveInbox(env.team.group,p)
    case 'confirmDelivery': return confirmDelivery(env.team.group,p)
    case 'archiveAdvice': return archiveAdvice(env.team,p,signal)
    case 'groupWork': return env.team.group.control.work.act(p)
    case 'groupQuality': return env.team.group.quality.confirm(p,signal)
    case 'externalWorkflow': return env.team.group.external.act(p)
    case 'groupWorkflow': return env.team.group.workflow.act(p,undefined,signal)
    case 'groupMemory': return env.team.group.memory.act(p)
    case 'groupNotes': {
      const source=await env.team.workspace.checkSource(field(p.session,128))
      need(source.kind==='team'&&source.team===p.team&&source.bindingId===p.bindingId,'请返回原团队会话')
      await env.team.sessions.check(p.session,p.team)
      return {items:env.team.group.memory.list(p.session,p.bindingId,p.query)}
    }
    case 'checkMembers': return flow.health.panel(p)
    case 'workspacePairs': return {pairs:env.team.workspace.pairs()}
    case 'workspaceInfo': {
      const info=env.team.workspaceInfo(p)
      if(flow.attention)for(const b of info.bindings){
        b.unread=b.session?flow.attention.badge(b.session):0
      }
      return info
    }
    case 'bindWorkspace': return env.team.bindWorkspace(p)
    case 'unbindWorkspace': return env.team.unbindWorkspace(p)
    case 'openWorkspace': return env.team.openWorkspace(p)
    case 'listTasks': case 'archiveTask': case 'openTask': return flow.windows[p.action](p)
    case 'createTask': case 'followTask': return flow.windows[p.action](p,await runtime.catalog())
    case 'identity': return env.team.identity(field(p.session,128))
    case 'openTeam': return env.team.openTeam(field(p.id,50),p.session?field(p.session,128):undefined)
    case 'watchWorkflow': return watchWorkflow(env.team,p,signal)
    case 'sessionInfo': {
      const sid=field(p.session,128)
      const read=()=>sessionPacket(env,flow,sid,p.run?field(p.run,128):undefined,p)
      return p.watchWorkflow===true&&p.protocol===1&&!p.run?workflowPacket(db,sid,read):read()
    }
    case 'sessionPost': {
      const sid=field(p.session,128)
      if(env.team.group?.external&&typeof p.text==='string'&&parseWorkflowCommand(p.text)&&
        p.team&&p.bindingId&&p.target===db.snapshot(p.team,sid,p.bindingId).leader){
        need(!p.attachments?.length&&!p.attachmentIds?.length,'请将附件存入工作区并在工作流参数中指定路径。')
        return env.team.group.external.act({...p,op:'command'})
      }
      return env.team.sessionPost(sid,p)
    }
    case 'team': {
      const room=await env.team.info(field(p.id,50))
      return {...room,members:room.members.map(m=>({...m,...runtime.branches?.state(m.session)}))}
    }
    case 'teamchat': return env.team.post(field(p.id,50),p)
    case 'teamsession': return env.team.ensureMemberSession(field(p.id,50),field(p.agent,50))
    case 'presets': return {presets: await env.ctx.agentPresets.list()}
    case 'worker':
      need(flow.windows?.bindingForThread(p.id),'请从工作区任务窗口操作')
      flow.windows.source.assertEditable(p.id)
      await flow.collab.worker(p)
      return {}
    case 'control': flow.collab.control(p);return {}
    case 'hold': flow.collab.hold(p);return {}
    case 'retryNative': return flow.native.retry(p)
    case 'followNative': return flow.native.follow(p)
    case 'power': return runtime.branches.power(field(p.session,128),p.op)
    case 'direct': {
      const mailId=flow.collab.direct(p)
      flow.live.deliver(mailId)
      return {mailId}
    }
    case 'rework':
      if(flow.windows?.bindingForThread(p.id))flow.windows.source.assertEditable(p.id)
      flow.collab.rework(p);return {}
    case 'intervene': flow.intervene(field(p.id,50),p.text);return {}
    case 'resume': flow.resume(field(p.id,50));return {}
    case 'approve': {
      const remember=p.sessionGrant!==undefined||p.sessionGrantVersion!==undefined
      if(remember){
        need(p.sessionGrant===true&&p.yes===true&&p.slot==='plan','仅能在批准负责人委派时设置本会话默认允许。')
        const root=await env.team.workspace.checkSource(p.session)
        need(root?.kind==='team'&&root.team===p.team&&root.bindingId===p.bindingId,'请从原团队会话核对授权。')
      }
      flow.approve(field(p.id,50),p.run,p.slot,p.yes===true,p.note,'Web',p.controlRevision,remember?p:undefined)
      return {}
    }
    case 'memo': {
      const d=db.detail(field(p.id,50))
      memo(db,d.id,field(p.text,12000,true));return {}
    }
    case 'price': {
      need((await runtime.catalog()).some(m=>m.provider===p.provider&&m.model===p.model),'请选择已注册模型')
      pricing(db,p)
      env.team?.group?.dispatch?.alerts?.recheckBudget()
      return {}
    }
    case 'upload': {
      const d=db.detail(field(p.id,50))
      return {name:upload(db,{id:d.id,snap:d.snapshot},p.file)}
    }
    case 'download': return download(db,p.id,p.path)
    case 'bind': return flow.qq.bind(p.code,p.owner)
    case 'unlink': flow.qq.unlink(field(p.peer,100));return {}
    case 'previewqq': return flow.qq.preview(field(p.id,50),field(p.peer,100),p.text,field(p.thread,50),p.path)
    case 'sendqq': return flow.qq.confirm(field(p.ticket,60))
    case 'start': return {id:flow.start(p,await runtime.catalog())}
    case 'stop': {
      const id=field(p.id,50)
      const row=db.get('SELECT t.run,p.revision FROM threads t LEFT JOIN projects p ON p.run=t.run WHERE t.id=?',id)
      need(row&&(p.run==null||row.run===p.run)&&(p.revision==null||p.revision===row.revision),'任务已更新，请刷新后再停止')
      flow.stop(id);return {}
    }
    default: throw new Notice('未知操作')
  }
}

export function handler(call) {
  return async (req,res,peer) => {
    function send(status,data) {
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
      res.end(JSON.stringify(data))
    }
    if (peer?.principal?.kind !== 'owner') return send(403,{error:'需要 DSH 所有者权限'})
    if (req.method !== 'POST' || req.headers['x-dsh-teams'] !== '1' || !/^application\/json\b/i.test(req.headers['content-type'] || '')) return send(400,{error:'请求格式错误'})
    if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') return send(403,{error:'仅允许同源请求'})
    try {
      let bytes = 0
      const chunks = []
      for await (const chunk of req) {
        bytes += chunk.length
        need(bytes <= 17*1024*1024,'请求超过大小限制')
        chunks.push(chunk)
      }
      const params = JSON.parse(Buffer.concat(chunks).toString())
      need(params && typeof params.action === 'string','参数错误')
      if(params.action==='approve'&&params.sessionGrant===true||
        ['projectLookup','teamSettings','groupToolDefault','operationDefault','groupIntent','repositoryBinding','workspaceResources','projectReferences','acceptanceLibrary'].includes(params.action)){
        const origin=URL.parse(req.headers.origin)
        need(['127.0.0.1','::ffff:127.0.0.1','::1'].includes(req.socket?.remoteAddress)&&
          origin&&origin.host===req.headers.host&&['localhost','127.0.0.1','[::1]'].includes(origin.hostname),
          params.action==='operationDefault'?'撤销操作默认授权需在本机 DSH 中操作':
          params.action==='groupToolDefault'?'修改工具默认授权需在本机 DSH 中操作':
          params.action==='repositoryBinding'?'仓库绑定仅向本机 DSH 所有者开放':'项目资料仅向本机 DSH 所有者开放')
      }
      if(params.action==='watchWorkflow'||params.action==='operationApproval'||params.action==='archiveAdvice'||params.action==='groupQuality'&&params.decision==='recheck'||params.action==='generateAgent'||params.action==='groupModelCheck'||params.action==='groupWorkflow'&&params.op==='suggest'){
        const controller=new AbortController()
        const abort=()=>controller.abort()
        res.once('close',abort)
        try{
          const result=await call(params,controller.signal)
          if(!res.destroyed)send(200,result)
        }finally{res.off('close',abort)}
        return
      }
      send(200,await call(params))
    } catch (e) {
      if(res.destroyed)return
      send(e instanceof Notice ? 400 : 500, {error:e instanceof Notice ? e.message : '操作失败，请检查数据并刷新页面。'})
    }
  }
}

// Serve only packaged artwork. Nothing is read at plugin load or on list calls.
export async function portraitImage(req,res,peer){
  const headers={'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'}
  const fail=status=>{res.writeHead(status,{...headers,'Cache-Control':'no-store'});res.end()}
  if(peer?.principal?.kind!=='owner')return fail(403)
  if(req.method!=='GET')return fail(405)
  const id=URL.parse(req.url,'http://localhost')?.searchParams.get('id')
  const item=modelPortraits.find(p=>p.id===id)
  if(!item)return fail(404)
  const data=await readFile(new URL('./avatars/'+item.id+'.webp',import.meta.url)).catch(()=>null)
  if(!data)return fail(404)
  res.writeHead(200,{...headers,'Content-Type':'image/webp','Cache-Control':'private, max-age=604800, immutable'})
  res.end(data)
}

export function apply(ctx) {
  // DSH can resolve the same bundle under another entry id or install path.
  // The shared state also exists in older versions. Never replace a live owner.
  const active=activeTeamsVersion()
  if(active){
    ctx.logger?.warn?.('智能体与团队已加载（'+(active.version||'旧版本')+'），跳过重复启动。请检查 Web 配置，升级后完整重启服务。')
    return
  }
  // Reserve the exact route before opening SQLite, starting timers or publishing state.
  let serve
  ctx.effect(()=>ctx.webServer.register({kind:'exact',path,auth:'required',
    handler:handler((p,signal)=>{need(serve,'团队服务正在初始化');return serve(p,signal)})}),'teams.api')
  ctx.effect(()=>ctx.webServer.register({kind:'exact',path:'/plugins/dsh-agent-teams-local/portrait',
    auth:'required',handler:portraitImage}),'teams.portraits')
  const storage=storageRoots(process.env.DSH_HOME||join(homedir(),'.dsh'))
  const db=new Store(storage.files,storage.database)
  try{storage.pin?.()}catch(err){db.close();throw err}
  const presets = new Presets(ctx,db)
  const runtime = new DshRuntime(ctx,db,presets)
  const flow = new Flow(db,runtime)
  flow.qq=new QQ(db,flow,runtime,()=>ctx.bail(ctx,'agent-teams/qq-outbound'))
  const team = new TeamRoom(db,runtime,presets,ctx,ctx.workspaceRegistry)
  flow.team=team
  team.flow=flow
  flow.windows=new TaskWindows(flow,team.workspace)
  flow.attention=new Attention(flow.windows)
  flow.automation=new GroupAutomation(team)
  runtime.team=team
  runtime.nativeWorkflow=nativePlanRunner(ctx,db)
  const stopAuditRecovery=recoverNativeAudit(db,()=>ctx.logger?.warn?.('原生工作流回执暂未核对'))
  team.group.external=new ExternalWorkflows(team.group)
  const state={db,flow,runtime,presets,team,controller:team,ctx,version:manifest.version}
  flow.health=new MemberHealth(team)
  ctx.effect(() => async () => {
    serve=undefined
    stopAuditRecovery()
    try{
      closeWorkflowWatch(db)
      flow.automation.close()
      await team.group.external.close()
      team.group.dispatch.close()
      await team.group.quality.close()
      await flow.health.close()
      team.group.monitor.close()
      await flow.close()
      await runtime.nativeWorkflow.close()
      await flow.windows.source.close()
      await runtime.branches.close()
      try{ await team.close() }catch{}
      try{ await presets.dispose() }catch{}
    }finally{
      if(getTeamsState()===state)setTeamsState(undefined)
      try{ db.close() }catch{}
    }
  }, 'teams.store')
  setTeamsState(state)
  ctx.on('session/event',(session,event)=>{
    if(event.type==='turn/start'||event.type==='user/message'||event.type==='turn/end')
      invalidateActivity(team,session.id)
    if(event.type==='model/selection'&&rememberModel(db,session,event.data)){
      // A previously unavailable choice may have left a delivery waiting.
      queueMicrotask(()=>{
        if(team.closing)return
        const agent=ctx.agents.get(session.id)
        if(agent?.status==='idle'&&agent.session===session&&
          db.get("SELECT 1 FROM group_dispatches WHERE session=? AND state IN ('pending','sent')",session.id))
          team.group.dispatch.wake(session.id)
      })
    }
    if(event.type==='user/message'&&event.data?.source?.kind==='user'){
      observeTeamInput(team.group,session,event.data,ctx.logger)
      try{sampleRequest(team,session,event.data)}catch{ctx.logger?.warn?.('项目复盘未记录本次请求版本')}
    }
    // DSH can immediately claim another queued turn without ever going idle.
    // select() already queued the new model outside this event callback.
    if(event.type==='turn/end')team.workspace.switching.delete(ctx.agents.get(session.id))
    team.group.monitor.observe(session,event)
  },{global:true})
  ctx.on('approval/request',(req,next)=>team.group.monitor.toolGrants.answer(req,next),{global:true,prepend:true})
  ctx.on('agent/assistant-stream',event=>team.group.monitor.stream(event),{global:true})
  ctx.on('agent/inbox/claimed',event=>team.group.dispatch.claim(event),{global:true})
  ctx.on('agent/inbox/discarded',event=>team.group.dispatch.discard(event),{global:true})
  ctx.on('agent/status',({agent,status})=>{
    if(status!=='idle')return
    if(team.workspace.switching.has(agent))team.workspace.syncLeader(agent)
    team.group.dispatch.idle(agent)
  },{global:true})
  installPolicy(ctx,db,flow.health)
  ctx.effect(()=>flow.attention.start(),'teams.attention')
  ctx.effect(()=>runtime.branches.listen(),'teams.idle')
  ctx.effect(()=>watchQQRoutes(ctx),'teams.qq.routes')
  // A normal QQ message always goes through Tencent's native user turn,
  // including accounts that used to auto-forward to an individual profile.
  ctx.on('agent-teams/qq',payload=>payload.command?flow.qq.receive({...payload,nativeSession:true}):undefined,{global:true})
  const installed=new WeakMap()
  // A picker change reuses the startup path. Keep creation proof separate
  // from the workspace's stricter checks for a reused blank composer.
  const freshChats=new WeakSet()
  const configure=({agent,source},selected)=>{
    try{
      if(!agent?.session||agent.session.header?.origin==='subagent')return
      const id=selected??ctx.agentPresets.presetForSession(agent.session)??agent.session.header?.agentPreset
      const previous=installed.get(agent)
      if(previous?.id===id)return
      installed.delete(agent)
      previous?.release()
      const isTeam=id?.startsWith(TEAM_PRESET_PREFIX)
      if(isTeam||previous||selected)team.workspace.usePreset(agent.session,isTeam?id.slice(TEAM_PRESET_PREFIX.length):undefined,
        isTeam&&freshChats.delete(agent.session))
      if(!id||!isTeam&&!id.startsWith(AGENT_PRESET_PREFIX)){
        if(selected&&previous?.originalModel&&!db.get('SELECT 1 FROM bindings WHERE session=?',agent.session.id))
          agent.model.select(previous.originalModel)
        return
      }
      const originalModel=previous?.originalModel??(isTeam&&source==='startup'?agent.model.current?.():undefined)
      const disposers=[]
      const keep=dispose=>{if(typeof dispose==='function')disposers.push(dispose)}
      installed.set(agent,{id,originalModel,release(){
        for(const off of disposers.splice(0).reverse()){
          try{off()}catch(e){ctx.logger?.warn?.('智能体与团队：移除会话工具失败：'+e.message)}
        }
      }})
      const profiles=db.profiles()
      const scoped=db.get("SELECT scope,owner,agent FROM bindings WHERE session=? AND scope LIKE 'ws-%'",agent.session.id)
      if(scoped?.scope==='ws-assistant')return
      let profile=null
      if(id.startsWith(AGENT_PRESET_PREFIX)){
        profile=profiles.find(p=>p.id===id.slice(AGENT_PRESET_PREFIX.length)&&p.kind==='agent')
      }
      else if(id.startsWith(TEAM_PRESET_PREFIX)){
        const teamId=id.slice(TEAM_PRESET_PREFIX.length)
        const teamProfile=profiles.find(p=>p.id===teamId&&p.kind==='team')
        profile=teamProfile&&profiles.find(p=>p.id===teamProfile.leader&&p.kind==='agent')
        if(teamProfile){
          // Preset registration is static for a live DSH agent. Shadow its
          // persona using the current roster on each main-session turn.
          const prompts=agent.ctx.systemPrompt
          if((!scoped||scoped.scope==='ws-team')&&!agent.session.header?.origin&&prompts?.getSectionOrder){
            keep(prompts.section({name:'deployment:persona-prefix',order:prompts.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX'),
              interpolate:false,text:()=>{
                const snap=db.snapshot(teamId)
                const current=snap.agents.find(a=>a.id===snap.leader)
                return personaPrefix(current,{...snap,roster:snap.agents})
              }}))
          }
          if(agent.session?.header?.origin!=='side'){
            try{keep(team.installCommands(agent,teamId))}catch(e){ctx.logger?.warn?.('智能体与团队：注册点名命令失败：'+(e?.message||e))}
          }
          try{keep(installTeamContext(agent.ctx,teamId,scoped?agent.session:null))}catch(e){ctx.logger?.warn?.('智能体与团队：注册团队上下文失败：'+(e?.message||e))}
          if(scoped?.scope==='ws-team'&&agent.ctx.tools?.register)keep(team.group.install(agent))
          if(!scoped)try{keep(installTeamTool(agent.ctx,teamId))}catch(e){ctx.logger?.warn?.('智能体与团队：注册团队工具失败：'+(e?.message||e))}
        }
      }
      if(!profile?.provider||!profile?.model)return
      const nativeTeam=id.startsWith(TEAM_PRESET_PREFIX)
      const session=agent.session
      const bound=db.get('SELECT 1 FROM bindings WHERE session=? UNION SELECT 1 FROM links WHERE session=?',session.id,session.id)
      if(!bound&&source==='startup'){
        const snap=db.snapshot(nativeTeam?id.slice(TEAM_PRESET_PREFIX.length):profile.id)
        bindSession(db,session.id,nativeTeam?'native-team':'native',snap,snap.agents.find(a=>a.id===profile.id),'',session.header.cwd||ctx.workingDirectory.get(session))
      }
      if(source!=='startup'&&nativeTeam&&bound)team.workspace.syncLeader(agent)
      if(source!=='startup'||(bound&&!scoped))return
      const model=profileModel(profile)
      agent.model.select(model)
      if(nativeTeam)rememberModel(db,session,model)
    }catch(e){ ctx.logger?.warn?.('智能体与团队：设置预设模型失败：'+(e?.message||e)) }
  }
  ctx.on('agent/created',event=>{
    const session=event.agent?.session
    if(event.source==='startup'&&session&&!session.header?.origin&&!session.header?.parentSession&&!session.header?.isSeeded)
      freshChats.add(session)
    configure(event)
  },{global:true})
  // DSH recomposes an existing blank agent in place when its picker changes.
  ctx.on('agent-preset/selected',(sid,preset)=>{
    // Selecting a model appends a second session event. The session store
    // disallows reentrant publication while the preset event is being emitted.
    queueMicrotask(()=>{
      if(team.closing)return
      const agent=ctx.agents.get(sid)
      if(agent&&ctx.agentPresets.presetForSession(agent.session)===preset)
        configure({agent,source:'startup'},preset)
    })
  },{global:true})
  ctx.effect(()=>{
    // DSH can reopen an existing session before background recovery starts.
    void presets.start()
    for(const agent of ctx.agents.list?.()||[]){
      if(agent.session.header?.isSeeded&&agent.session.header.agentPreset?.startsWith(TEAM_PRESET_PREFIX)||
        db.get("SELECT 1 FROM bindings WHERE session=? AND scope IN ('ws-team','native-team')",agent.session.id))
        configure({agent,source:'resume'})
    }
    const timer=setTimeout(()=>{
      flow.recover().then(()=>Promise.all([team.group.plan.recover(),team.group.dispatch.recover()]))
        .catch(e=>ctx.logger?.warn?.('Team task recovery failed: '+(e?.message||e)))
      team.group.external.recover()
      team.start().catch(e=>ctx.logger?.warn?.('Team room start failed: '+(e?.message||e)))
    },1500)
    return ()=>{
      clearTimeout(timer)
      for(const agent of ctx.agents.list?.()||[])installed.get(agent)?.release()
    }
  },'teams.recovery')
  const env={ctx,presets,team}
  serve=async(p,signal)=>{
    const result=await dispatch(db,flow,runtime,p,env,signal)
    try{sampleAction(db,p)}catch{ctx.logger?.warn?.('项目复盘未记录本次操作')}
    return result
  }
  ctx.effect(()=>{
    try{return ctx.webServer.register({kind:'exact',path:checkPath,auth:'required',handler:uiCheck})}
    catch(e){ctx.logger?.warn?.('无法注册团队加载检查页：'+e.message)}
  },'teams.uiCheck')
  ctx.effect(() => {
    // The Web client can refresh while an older API is still in memory.
    // Record the last successful registration, not just the version on disk.
    const loadedAt=new Date().toISOString()
    const report=()=>{
      try{
        const temp=join(storage.state,'.loaded-'+randomUUID())
        writeFileSync(temp,JSON.stringify({version:manifest.version,loadedAt,...qqStatus(ctx)}),{flag:'wx'})
        renameSync(temp,join(storage.state,'last-loaded.json'))
      }catch(e){ctx.logger?.warn?.('无法记录团队插件加载版本：'+e.code)}
    }
    report()
    ctx.on('agent-teams/qq-attached',report,{global:true})
  }, 'teams.loaded')
}
