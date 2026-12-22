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
  return {qqGateways:routes.length,qqSources:peers(routes).length,
    qqGuarded:routes.filter(r=>observations.has(r.manager)).length}
}
const token=key=>createHash('sha256').update(key).digest('hex')
const changed='QQ 会话已变更，请刷新后重试'
function disk(prefs,optional=false){
  let data
  try{data=JSON.parse(readFileSync(prefs.prefsPath,'utf8').replace(/^\ufeff/,''))}
  catch(e){if(optional&&e.code==='ENOENT')return {};need(false,changed)}
  need(data&&typeof data==='object'&&!Array.isArray(data),changed)
  if(optional&&!Object.hasOwn(data,'sessionIds'))return {}
  need(data.sessionIds&&typeof data.sessionIds==='object'&&!Array.isArray(data.sessionIds),changed)
  return data.sessionIds
}
function retire(m,key,record){
  if(!record||m.sessions.get(key)!==record)return
  m.sessions.delete(key)
  m.releasePrompt(record.agent)
  m.questionChannel?.cancelPending(key)
  m.approvalChannel?.cancelPending(key)
  // The SDK waits for this release in getOrCreate. remove() would mint a new ID.
  void m.releaseHandle(key,record.handle)
}
const observations=new WeakMap()
function readTarget(m,key){
  const {prefs}=m.modelResolver
  const current=m.modelResolver.getSessionId(key)
  // A first contact has no preferences file yet. Preserve native creation.
  const ids=disk(prefs,!current&&!m.sessions.has(key)&&!prefs.sessionIds.size),target=ids[key]
  if(!target&&!current&&!m.sessions.has(key)&&!Object.hasOwn(ids,key))return
  need(typeof target==='string'&&target.length>0&&target.length<=128&&
    !Object.keys(ids).some(k=>k!==key&&ids[k]===target),changed)
  return target
}
function reconcile(route,key,target){
  const {manager:m,turnTracker}=route
  const {prefs}=m.modelResolver
  const current=m.modelResolver.getSessionId(key),record=m.sessions.get(key)
  const actual=record?.agent?.session?.id
  const stale=record&&(record.sessionId!==target||actual&&actual!==target)
  const index=m.modelResolver.findSessionKey(target)
  if(!stale&&current===target&&index===key)return
  // A second gateway can have the previous in-memory prefs even though the
  // owner already switched the shared file. Never persist that stale copy.
  need(!m.inflight.has(key)&&(!index||index===key)&&
    ![...prefs.sessionIds].some(([k,id])=>k!==key&&id===target)&&
    ![...m.sessions].some(([k,r])=>k!==key&&r.sessionId===target),changed)
  if(stale){
    need(!active(record.agent)&&!turnTracker.turns.has(record.sessionId)&&!turnTracker.turns.has(actual),changed)
    retire(m,key,record)
  }
  if(current!==target||index!==key){
    for(const [id,k] of prefs.sessionKeys)if(k===key&&id!==target)prefs.sessionKeys.delete(id)
    prefs.sessionIds.set(key,target)
    prefs.sessionKeys.set(target,key)
    prefs.deleted?.sessionIds?.delete(key)
  }
}

// Tencent 0.5.6 returns sessions.get(key) before it consults preferences.
// Check both sides of that asynchronous lookup, at the point immediately
// before handleInbound can call followup/steer on the returned agent.
export function guardQQRoute(route){
  const m=route.manager
  if(typeof m.getOrCreate!=='function'||!m.modelResolver?.prefs?.prefsPath)return ()=>{}
  const original=m.getOrCreate,own=Object.hasOwn(m,'getOrCreate')
  const observed=new Map()
  observations.set(m,observed)
  async function checked(scope,peerId,...args){
    const key=m.sessionKey(scope,peerId)
    const inbound=[...route.pending].some(p=>p.key===key)
    try{
      const target=readTarget(m,key)
      if(target)reconcile(route,key,target)
      const record=await original.call(m,scope,peerId,...args)
      const id=readTarget(m,key)
      need(id&&(!target||target===id)&&record.sessionId===id&&
        (!record.agent.session?.id||record.agent.session.id===id)&&
        m.modelResolver.getSessionId(key)===id&&m.modelResolver.findSessionKey(id)===key&&
        m.sessions.get(key)===record,changed)
      if(inbound)observed.set(key,{session:id,at:Date.now()})
      return record
    }catch(e){
      if(inbound)observed.set(key,{failed:true,at:Date.now()})
      throw e
    }
  }
  m.getOrCreate=checked
  return ()=>{
    if(observations.get(m)===observed)observations.delete(m)
    if(m.getOrCreate===checked){
      if(own)m.getOrCreate=original
      else delete m.getOrCreate
    }
  }
}
export function watchQQRoutes(ctx){
  const attached=new Map()
  function sync(){
    const routes=qqGateways(ctx)
    for(const [r,release] of attached)if(!routes.includes(r)){release();attached.delete(r)}
    for(const r of routes)if(!attached.has(r))attached.set(r,guardQQRoute(r))
  }
  sync()
  const off=ctx.on('agent-teams/qq-attached',sync,{global:true})
  return ()=>{off();for(const release of attached.values())release();attached.clear()}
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
  return peers(routes).map(({peer,label,group,session,route,key})=>{
    const last=observations.get(route.manager)?.get(key)
    return {peer,label,group,session,busy:busy(ctx,route,key,session),
      ...(last&&(last.failed||last.session===session)&&{inbound:{matched:last.session===session,at:last.at}})}
  })
}
export function qqRouteStatus(ctx,p){
  const matches=qqSources(ctx,qqGateways(ctx)).filter(s=>s.peer===p.peer)
  const source=matches[0]
  need(matches.length===1&&source.session===p.session,changed)
  return {inbound:source.inbound??null}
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
  retire(m,key,prior)
  observations.get(m)?.delete(key)
  need(m.modelResolver.getSessionId(key)===id&&!m.sessions.has(key)&&
    m.modelResolver.findSessionKey(old)!==key,changed)
  return {session:id}
}
