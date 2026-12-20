import { homedir } from 'node:os'
import { join } from 'node:path'
import { Store, need, Notice, field } from './store.js'
import { DshRuntime } from './runtime.js'
import { Flow } from './flow.js'
import {bindSession,installPolicy,pricing,stats,memo} from './policy.js'
import {files,upload,download} from './files.js'
import {QQ} from './qq.js'
import {Presets} from './presets.js'
import {TeamRoom} from './teamroom.js'
import {installTeamContext} from './team-context.js'
import {installTeamTool} from './team-tool.js'
import {AGENT_PRESET_PREFIX,TEAM_PRESET_PREFIX,setTeamsState,getTeamsState} from './state.js'

const path = '/plugins/dsh-agent-teams-local/api'
export const inject = ['webServer','llm','sessionController','sessions','tools','skills','workingDirectory','agents','agentPresets','workspaceRegistry','sessionQuery']

export async function dispatch(db,flow,runtime,p,env={}) {
  const afterSave=async id=>{
    try{ await env.presets?.serialize(()=>env.presets.syncAll()) }catch(e){ env.ctx?.logger?.warn?.('智能体与团队：同步预设失败：'+(e?.message||e)) }
    const saved=db.profiles().find(x=>x.id===id)
    if(saved?.kind==='team')try{ await env.team?.ensureRoom?.(id,saved) }catch(e){ env.ctx?.logger?.warn?.('智能体与团队：准备团队工作区失败：'+(e?.message||e)) }
  }
  switch (p.action) {
    case 'list': return {profiles:db.profiles().map(a=>a.kind==='agent'?{...a,avatar:db.portrait(a.id)}:a),threads:db.list().filter(t=>!db.get('SELECT 1 FROM team_rooms WHERE thread=?',t.id)),models:await runtime.catalog(),...await runtime.capabilities(),native:flow.native.capabilities(),peers:flow.qq.list(),usage:stats(db)}
    case 'save': {
      const id=db.save(p.profile,await runtime.catalog())
      await afterSave(id)
      return {id}
    }
    case 'remove': {
      const id=p.profile?.id
      db.remove(p.profile)
      try{ await env.presets?.syncById?.(id) }catch(e){ env.ctx?.logger?.warn?.('智能体与团队：同步预设失败：'+(e?.message||e)) }
      return {}
    }
    case 'detail': {
      const d=db.detail(field(p.id,50))
      const result=flow.live.decorate(flow.native.decorate(flow.collab.decorate(d)))
      return {...result,links:result.links.map(l=>({...l,...runtime.branches?.state(l.session)})),files:files(db,d)}
    }
    case 'identity': return env.team.identity(field(p.session,128))
    case 'team': {
      const room=await env.team.info(field(p.id,50))
      return {...room,members:room.members.map(m=>({...m,...runtime.branches?.state(m.session)}))}
    }
    case 'teamchat': return env.team.post(field(p.id,50),p)
    case 'teamsession': return env.team.ensureMemberSession(field(p.id,50),field(p.agent,50))
    case 'presets': return {presets: await env.ctx.agentPresets.list()}
    case 'control': flow.collab.control(p);return {}
    case 'hold': flow.collab.hold(p);return {}
    case 'retryNative': return flow.native.retry(p)
    case 'power': return runtime.branches.power(field(p.session,128),p.op)
    case 'direct': {
      const mailId=flow.collab.direct(p)
      flow.live.deliver(mailId)
      return {mailId}
    }
    case 'rework': flow.collab.rework(p);return {}
    case 'intervene': flow.intervene(field(p.id,50),p.text);return {}
    case 'resume': flow.resume(field(p.id,50));return {}
    case 'approve': flow.approve(field(p.id,50),p.run,p.slot,p.yes===true,p.note);return {}
    case 'memo': {
      const d=db.detail(field(p.id,50))
      memo(db,d.id,field(p.text,12000,true));return {}
    }
    case 'price': {
      need((await runtime.catalog()).some(m=>m.provider===p.provider&&m.model===p.model),'请选择已注册模型')
      pricing(db,p);return {}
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
      send(200,await call(params))
    } catch (e) {
      send(e instanceof Notice ? 400 : 500, {error:e instanceof Notice ? e.message : '操作失败，请检查数据并刷新页面。'})
    }
  }
}

export function apply(ctx) {
  const db = new Store(join(process.env.DSH_HOME || join(homedir(),'.dsh'),'agent-teams-local'))
  const presets = new Presets(ctx,db)
  const runtime = new DshRuntime(ctx,db,presets)
  const flow = new Flow(db,runtime)
  flow.qq=new QQ(db,flow,runtime,()=>ctx.bail(ctx,'agent-teams/qq-outbound'))
  const team = new TeamRoom(db,runtime,presets,ctx,ctx.workspaceRegistry)
  flow.team=team
  team.flow=flow
  runtime.team=team
  const state={db,flow,runtime,presets,team,controller:team,ctx}
  setTeamsState(state)
  installPolicy(ctx,db)
  ctx.effect(()=>runtime.branches.listen(),'teams.idle')
  ctx.on('agent-teams/qq',payload=>flow.qq.receive(payload),{global:true})
  ctx.on('agent/created',({agent,source})=>{
    try{
      if(agent.session?.header?.origin==='subagent')return
      const id=agent.session?.header?.agentPreset || ctx.agentPresets.presetForSession(agent.session)
      if(!id)return
      const profiles=db.profiles()
      let profile=null
      if(id.startsWith(AGENT_PRESET_PREFIX))profile=profiles.find(p=>p.id===id.slice(AGENT_PRESET_PREFIX.length)&&p.kind==='agent')
      else if(id.startsWith(TEAM_PRESET_PREFIX)){
        const teamId=id.slice(TEAM_PRESET_PREFIX.length)
        const teamProfile=profiles.find(p=>p.id===teamId&&p.kind==='team')
        profile=teamProfile&&profiles.find(p=>p.id===teamProfile.leader&&p.kind==='agent')
        if(teamProfile){
          try{installTeamContext(agent.ctx,teamId)}catch(e){ctx.logger?.warn?.('智能体与团队：注册团队上下文失败：'+(e?.message||e))}
          try{installTeamTool(agent.ctx,teamId)}catch(e){ctx.logger?.warn?.('智能体与团队：注册团队工具失败：'+(e?.message||e))}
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
      if(source!=='startup'||bound)return
      agent.model.select({provider:profile.provider,model:profile.model,...(profile.effort?{reasoningEffort:profile.effort}:{})})
    }catch(e){ ctx.logger?.warn?.('智能体与团队：设置预设模型失败：'+(e?.message||e)) }
  },{global:true})
  ctx.effect(()=>{
    const timer=setTimeout(()=>{
      flow.recover().catch(e=>ctx.logger?.warn?.('Team task recovery failed: '+(e?.message||e)))
      team.start().catch(e=>ctx.logger?.warn?.('Team room start failed: '+(e?.message||e)))
      presets.start().catch(e=>ctx.logger?.warn?.('Team preset start failed: '+(e?.message||e)))
    },1500)
    return ()=>clearTimeout(timer)
  },'teams.recovery')
  ctx.effect(() => async () => {
    await flow.close()
    await runtime.branches.close()
    try{ await team.close() }catch{}
    try{ await presets.dispose() }catch{}

    if(getTeamsState()===state)setTeamsState(undefined)
    try{ db.close() }catch{}
  }, 'teams.store')
  const env={ctx,presets,team}
  ctx.effect(() => ctx.webServer.register({kind:'exact',path,auth:'required',
    handler:handler(p => dispatch(db,flow,runtime,p,env))}), 'teams.api')
}
