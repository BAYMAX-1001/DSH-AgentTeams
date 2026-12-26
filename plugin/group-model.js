import {field,need,routeKey,Notice} from './store.js'
import {audit,gate} from './policy.js'

const stale='团队、负责人或当前模型已变更，请刷新后再操作'
const unavailable='所选模型不可用，请在输入栏重新选择已启用的模型'
const unsupported='所选模型不支持当前推理档位，请重新选择档位'
const changed='输入栏模型已变化，请确认当前选择后重发'
const isMain=b=>b?.scope==='ws-team'||b?.scope==='native-team'
const same=(a,b)=>!!a&&!!b&&a.provider===b.provider&&a.model===b.model&&a.reasoningEffort===b.reasoningEffort
export const profileModel=a=>({provider:a.provider,model:a.model,...a.effort?{reasoningEffort:a.effort}:{}})
const selection=m=>({provider:m.provider,model:m.model,...m.reasoningEffort?{reasoningEffort:m.reasoningEffort}:{}})

export function modelRejection(db,sid,team,leader){
  const row=db.get('SELECT rejection FROM group_model_state WHERE session=? AND team=? AND leader=?',sid,team,leader)
  return row?.rejection?JSON.parse(row.rejection):null
}

// A rejection precedes user/message. Correlate it with the actual DSH claim,
// without copying the prompt, attachments, or the adapter's error details.
export function rememberRejection(db,link,step,reason){
  if(!isMain(link)||!link.owner||!link.agent)return
  const {session}=step.agent
  const messageIds=(step.messages||[]).filter(m=>m.source?.kind==='user'&&typeof m.id==='string').map(m=>m.id)
  const value=JSON.stringify({seq:session.seq,turn:step.turn,step:step.step,messageIds,reason})
  db.sql(`INSERT INTO group_model_state VALUES(?,?,?,NULL,?) ON CONFLICT(session) DO UPDATE SET
    rejection=excluded.rejection WHERE team=excluded.team AND leader=excluded.leader`,session.id,link.owner,link.agent,value)
}

// This record distinguishes a durable choice from the global AgentOptions
// fallback. It never authorizes a step or supplies a route to a worker.
export function rememberModel(db,session,model){
  const binding=db.get('SELECT owner,agent,scope FROM bindings WHERE session=?',session.id)
  if(!isMain(binding)||session.header?.origin||session.header?.parentSession)return
  db.sql(`INSERT INTO group_model_state VALUES(?,?,?,?,NULL) ON CONFLICT(session) DO UPDATE SET
    team=excluded.team,leader=excluded.leader,selection=excluded.selection,
    rejection=CASE WHEN team=excluded.team AND leader=excluded.leader THEN rejection END`,
    session.id,binding.owner,binding.agent,JSON.stringify(selection(model)))
  db.sql('DELETE FROM group_answer_modes WHERE session=? AND (team<>? OR leader<>? OR route<>?)',
    session.id,binding.owner,binding.agent,routeKey(model))
  db.sql('UPDATE group_answer_modes SET applied=NULL,original=? WHERE session=? AND applied IS NOT NULL AND applied IS NOT ?',
    model.reasoningEffort??null,session.id,model.reasoningEffort??null)
  return true
}

function choice(db,sid,leader){
  const state=db.get(`SELECT m.selection FROM group_model_state m JOIN bindings b
    ON b.session=m.session AND b.owner=m.team AND b.agent=m.leader WHERE m.session=? AND m.leader=?`,sid,leader.id)
  return state?state.selection&&JSON.parse(state.selection):undefined
}

// Called only after checking the binding. On upgrade, require an actual
// local selection since this preset was installed. A fork's inherited
// requests and the host default do not express a choice for the new chat.
export function restoreModel(db,agent,leader){
  const {session}=agent,model=agent.model?.current?.()
  const saved=choice(db,session.id,leader)
  if(saved===undefined&&model){
    const events=session.snapshotEvents?.(session.inheritedEventCount||0)||[]
    const latest=events.findLast(e=>e.type==='model/selection'||e.type==='agent-preset/selected')
    const former=db.get('SELECT max(through) changed FROM group_leader_history WHERE session=?',session.id)
    if(latest?.type==='model/selection'&&same(latest.data,model)&&(!former?.changed||latest.time>former.changed)){
      rememberModel(db,session,model)
      return
    }
  }
  if(same(saved,model))return
  const fallback=profileModel(leader)
  agent.model?.select?.(fallback)
  rememberModel(db,session,fallback)
}

export function mainModel(room,sid,leader){
  return room.ctx.agents?.get?.(sid)?.model?.current?.()||choice(room.db,sid,leader)||profileModel(leader)
}

// Use the exact provider/model pair, as DSH session/selectModel does.
// In a pre-step this avoids enumerating unrelated providers and adapters.
async function availability(ctx,runtime,model,catalog,signal,withImage=false){
  const {provider,model:id,reasoningEffort}=model
  try{
    if(!catalog&&!ctx.llm?.isModelInCatalog)catalog=await runtime?.catalog?.()
    let info
    if(catalog){
      info=catalog.find(m=>m.provider===provider&&m.model===id)
      if(!info)return {reason:unavailable}
      if(reasoningEffort&&!info.efforts?.some(e=>e.id===reasoningEffort))return {reason:unsupported}
    }else if(!await ctx.llm?.isModelInCatalog?.(provider,id))return {reason:unavailable}
    if(withImage&&!info){
      const exact=await ctx.llm.resolveModelInfo(provider,id,signal)
      info={image:exact.inputModalities?.includes('image')}
      if(reasoningEffort&&!exact.reasoning?.efforts?.some(e=>e.id===reasoningEffort))return {reason:unsupported}
    }
    if(ctx.llm?.resolveCallConfig)await ctx.llm.resolveCallConfig(selection(model),signal)
    return {reason:'',image:!!info?.image}
  }catch{return {reason:unavailable}}
}

// Check before consuming a pending dispatch or compacting a main session.
// Both still have to recheck identity and idleness after this await.
export async function currentModelReason(room,agent,signal){
  const model=agent.model?.current?.()
  if(!model)return unavailable
  const info=await availability(room.ctx,room.runtime,model,null,signal)
  return same(model,agent.model.current())?info.reason:changed
}

export async function stepModelReason(ctx,room,link,step){
  const {agent,modelSelection:model,signal}=step
  const override=link.a.provider!==model?.provider||link.a.model!==model?.model
  if(!isMain(link))return override?'会话模型与档案不一致':''
  const current=agent.model?.current?.()
  if((override||current)&&!same(model,current))return changed
  if(override&&(!room||choice(room.db,agent.session.id,link.a)===null))return stale
  if(!override&&!ctx.llm?.isModelInCatalog)return ''
  const {reason}=await availability(ctx,room?.runtime,model,null,signal)
  if(reason)return reason
  if(!same(agent.model?.current?.(),model))return changed
  if(room){
    const binding=room.sessions.binding(agent.session.id)
    if(ctx.agents.get(agent.session.id)!==agent||binding?.signature!==link.signature||
      !room.sessions.current(binding,agent.session))return stale
  }
  return ''
}

export async function groupModelCheck(room,p,signal){
  const {ctx,db,runtime}=room,sid=field(p.session,128)
  const write=p.op==='select',brief=p.op==='check'
  need(write||brief||!p.op||p.op==='status','请选择有效的模型操作')
  let checked=await room.sessions.check(sid,p.team)
  need(isMain(checked.b),stale)
  if(write&&!ctx.agents.get(sid)){
    await ctx.sessionController.resolveAgent(sid)
    checked=await room.sessions.check(sid,p.team)
  }
  const {session,b}=checked
  const agent=ctx.agents.get(sid),bindingId=room.workspace.route(session)?.bindingId??null
  const snap=db.snapshot(b.owner),leader=snap.agents.find(a=>a.id===snap.leader)
  need(isMain(b)&&leader?.enabled&&leader.id===b.agent&&(!p.bindingId||p.bindingId===bindingId)&&
    (!p.leader||p.leader===b.agent)&&(!agent||agent.session===session),stale)
  const leaderModel=profileModel(leader)
  const read=()=>mainModel(room,sid,leader)
  const before=read()
  const mismatch=(p.provider!=null&&p.provider!==before.provider)||(p.model!=null&&p.model!==before.model)||
    (p.reasoningEffort!==undefined&&(p.reasoningEffort||null)!==(before.reasoningEffort||null))
  if(write){
    need(!mismatch&&p.provider&&p.model&&agent?.model?.select&&agent.model.current?.(),stale)
    need(p.target==='inherit'||typeof p.target?.provider==='string'&&!!p.target.provider&&
      typeof p.target.model==='string'&&!!p.target.model&&
      (p.target.reasoningEffort==null||typeof p.target.reasoningEffort==='string'),'请选择有效模型')
  }
  const model=!write?before:p.target==='inherit'?leaderModel:selection(p.target)
  const catalog=brief?null:await runtime.catalog()
  const info=await availability(ctx,runtime,model,catalog,signal,true)
  signal?.throwIfAborted()
  const fresh=room.sessions.binding(sid)
  need(fresh?.signature===b.signature&&fresh.owner===b.owner&&fresh.scope===b.scope&&
    ctx.agents.get(sid)===agent&&room.sessions.current(fresh,session)&&same(before,read())&&
    (room.workspace.route(session)?.bindingId??null)===bindingId,stale)
  const reason=mismatch?changed:info.reason||gate(db,snap,leader,model)
  if(write){
    need(!reason,reason)
    need(agent.status==='idle'&&!agent.inbox?.nextStep?.length&&!agent.inbox?.nextTurn?.length&&
      !room.workspace.switching.has(agent),'请等负责人完成当前回复后再切换模型')
    try{agent.model.select(model)}catch{throw new Notice('DSH 未能切换模型，请刷新后重试')}
    need(same(model,agent.model.current()),stale)
    rememberModel(db,session,model)
    audit(db,'','用户','切换主会话模型',leader.name+' · '+model.provider+' / '+model.model)
  }
  const choices=catalog?.map(({provider,model,name,providerName,image})=>({provider,model,name,providerName,image:!!image}))
  return {...selection(model),leader:leader.id,leaderModel,team:b.owner,bindingId,
    override:routeKey(model)!==routeKey(leader),reason,image:!!info.image,
    rejection:modelRejection(db,sid,b.owner,b.agent),...brief?{}:{choices}}
}
