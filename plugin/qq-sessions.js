import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {need} from './store.js'
import {TEAM_PRESET_PREFIX} from './state.js'

// Only the local, owner-authenticated API uses this event. The browser never
// receives a raw peer id, a bot config, a file name, or a gateway handle.
export function qqGateways(ctx){
  const all=new Set()
  ctx.emit?.(ctx,'agent-teams/qq-routes',route=>all.add(route))
  return [...all]
}
export function qqStatus(ctx){
  const routes=qqGateways(ctx)
  return {qqGateways:routes.length,qqSources:peers(routes).length}
}
const token=key=>createHash('sha256').update(key).digest('hex')
const changed='QQ 会话已变更，请刷新后重试'
function disk(prefs){
  const data=JSON.parse(readFileSync(prefs.prefsPath,'utf8'))
  need(data.sessionIds&&typeof data.sessionIds==='object',changed)
  return data.sessionIds
}
function peers(routes){
  const list=[]
  for(const route of routes){
    const {manager:m}=route
    for(const [key,id] of m.modelResolver.prefs.sessionIds){
      const parsed=m.parseSessionKey(key)
      if(!parsed)continue
      const group=parsed.scope==='group'
      list.push({route,key,peer:token(key),session:id,group,
        label:(group?'群聊':'私聊')+' · …'+parsed.peerId.slice(-6)+' · 机器人 …'+m.config.appId.slice(-4)})
    }
  }
  return list
}
export const active=agent=>!!agent&&(agent.status!=='idle'||!!agent.inbox?.nextTurn?.length||!!agent.inbox?.nextStep?.length)
function busy(ctx,route,key,id){
  const {manager:m,turnTracker,pending}=route
  const record=m.sessions.get(key)
  return [...pending].some(v=>v.key===key)||m.inflight.has(key)||m.disposing.has(key)||
    !!(record&&(record.sessionId!==id||active(record.agent)))||!!turnTracker.turns?.has(id)||!!active(ctx.agents.get(id))
}
export function targets({ctx,team},db,records){
  const spaces=new Map(),archived=new Set(ctx.workspaceRegistry.archivedSessionIds)
  for(const w of ctx.workspaceRegistry.list())for(const id of w.sessionIds)spaces.set(id,w.title)
  const list=[]
  for(const {header:h,formatStatus} of records){
    const id=h.id
    if(!spaces.has(id)||archived.has(id)||h.delegationDepth||h.origin&&h.origin!=='rewind'||formatStatus==='migration-required')continue
    if(db.get('SELECT 1 FROM links WHERE session=? UNION SELECT 1 FROM managed_branches WHERE session=?',id,id))continue
    const b=db.get('SELECT scope FROM bindings WHERE session=?',id)
    if(b&&!['ws-team','native','native-team'].includes(b.scope))continue
    if(b?.scope==='ws-team'){
      const r=team.workspace.route(id)
      if(!r||r.kind!=='team'||r.denied||r.pending||r.archived||!r.active)continue
    }
    list.push({id,workspace:spaces.get(id),created:h.createdAt,team:b?.scope==='ws-team'||b?.scope==='native-team'||h.agentPreset?.startsWith(TEAM_PRESET_PREFIX)||false})
  }
  return list.sort((a,b)=>b.created-a.created)
}
export function qqSources(ctx,routes){
  return peers(routes).map(({peer,label,group,session,route,key})=>({peer,label,group,session,busy:busy(ctx,route,key,session)}))
}
export async function withTitles(ctx,sessions){
  const titles=await ctx.sessionQuery.readTitleSnapshots(sessions.map(s=>s.id))
  const byId=new Map(titles.filter(t=>t.status==='fulfilled').map(t=>[t.sessionId,t.value?.title?.title]))
  return sessions.map(s=>({...s,title:byId.get(s.id)||'未命名会话'}))
}
export async function qqSessions(env,db,change){
  const {ctx}=env
  const records=await ctx.sessionQuery.listSessions()
  const routes=qqGateways(ctx)
  const sessions=targets(env,db,records)
  if(!change)return {installed:routes.length>0,sources:qqSources(ctx,routes),sessions:await withTitles(ctx,sessions)}
  return switchQQ(ctx,routes,sessions,change)
}
export function switchQQ(ctx,routes,sessions,change){
  const all=peers(routes)
  // No yield after the compare-and-swap check. Reject stale tabs, unknown QQ
  // sources, and collisions (the gateway's reverse index is one-to-one).
  const matches=all.filter(x=>x.peer===change.peer)
  need(matches.length===1&&matches[0].session===change.previous,changed)
  const {key,route,session:old,group}=matches[0]
  const {manager:m}=route,prefs=m.modelResolver.prefs
  const id=change.session
  need(!group||change.confirmGroup===true,'请确认群成员可以看到会话回复')
  need(sessions.some(s=>s.id===id)&&id!==old,'请选择可用的 DSH 主会话')
  const saved=disk(prefs)
  need(saved[key]===old&&m.modelResolver.getSessionId(key)===old,changed)
  need(!Object.values(saved).includes(id)&&!routes.some(({manager})=>manager.findBySessionId(id)||manager.modelResolver.findSessionKey(id)),'此会话已关联其他 QQ 来源')
  need(!busy(ctx,route,key,old)&&!active(ctx.agents.get(id))&&!route.turnTracker.turns?.has(id),'会话正在处理消息，请结束后再切换')
  // Tencent's setter also updates the reverse delivery index. It swallows IO
  // failures, so verify the durable write before retiring any live mapping.
  const prior=m.sessions.get(key)
  try{
    m.modelResolver.setSessionId(key,id)
    if(disk(prefs)[key]!==id||m.modelResolver.findSessionKey(id)!==key)throw Error()
  }catch{
    m.modelResolver.setSessionId(key,old)
    need(false,'未能保存 QQ 会话绑定，请检查本地存储后刷新')
  }
  if(prior){
    m.sessions.delete(key)
    m.releasePrompt(prior.agent)
    m.questionChannel?.cancelPending(key)
    m.approvalChannel?.cancelPending(key)
    // Never call remove(): that mints a new session and cancels the old agent.
    // For agents borrowed from Web the SDK provides a no-op handle.
    void m.releaseHandle(key,prior.handle)
  }
  return {session:id}
}
