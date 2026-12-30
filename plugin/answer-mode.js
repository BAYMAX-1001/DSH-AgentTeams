import {need,field,routeKey,Notice} from './store.js'
import {gate,audit} from './policy.js'
import {currentModelReason,mainModel} from './group-model.js'
import {percentages} from './compaction-policy.js'

const stale='当前团队或负责人已变化，请刷新后再设置回答模式'
const instructions={
  fast:'优先简短直接回答。除非用户明确要求或答案确实依赖查证，不做额外检索或委派。缺少依据请明确说明。',
  deep:'复杂问题先核实关键事实、依赖和风险，给出结论、依据与必要的验证结果。不要展示内部推理。'
}
export function preferredEffort(mode,efforts){
  const supported=new Set((efforts||[]).map(e=>e.id))
  const choices=mode==='fast'?['low','minimal','off','none']:mode==='deep'?['high','xhigh','max']:[]
  return choices.find(key=>supported.has(key))
}

export class AnswerMode{
  constructor(group){
    this.group=group
    this.db=group.db
    this.db.db.exec(`CREATE TABLE IF NOT EXISTS group_answer_modes(
      session TEXT PRIMARY KEY, binding TEXT NOT NULL,team TEXT NOT NULL,leader TEXT NOT NULL,
      route TEXT NOT NULL,mode TEXT NOT NULL,original TEXT,applied TEXT)`)
  }
  read(session,route,leader){
    if(!leader||!route?.bindingId)return
    return this.db.get(`SELECT mode,original,applied FROM group_answer_modes
      WHERE session=? AND binding=? AND team=? AND leader=? AND route=?`,
      session,route.bindingId,route.team,leader.id,routeKey(mainModel(this.group.room,session,leader)))
  }
  prompt(session,route,leader){
    const row=this.read(session,route,leader)
    return row&&Object.hasOwn(instructions,row.mode)?instructions[row.mode]:''
  }
  view(data,leader){
    const row=this.read(data.sessionId,data,leader)
    return {mode:row?.mode||'auto',effort:row?.applied||null}
  }
  metrics(data,events){
    const agent=this.group.ctx.agents?.get?.(data.sessionId)
    const last=events.findLast(e=>e.type==='assistant/message'&&e.data?.usage)
    const context=events.findLast(e=>e.type==='request/context')?.data?.contextWindow
    const usage=last?.data.usage
    const tokens=usage?.inputTokens+(usage?.cacheReadTokens||0)+(usage?.cacheWriteTokens||0)
    const seq=agent?.session?.seq
    const model=agent?.model?.current?.()
    const policy=model&&this.db.get('SELECT percent,revision FROM compact_policies WHERE route=?',routeKey(model))
    const compression=this.group.monitor.compression.view(data.sessionId)
    return {tokens:Number.isSafeInteger(tokens)&&tokens>=0?tokens:null,
      ...compression&&{compression},
      ...model&&{policy:{provider:model.provider,model:model.model,percent:policy?.percent??80,revision:policy?.revision??0}},
      capacity:Number.isSafeInteger(context)&&context>0?context:null,
      cache:Number.isSafeInteger(usage?.cacheReadTokens)?usage.cacheReadTokens:null,
      seq:Number.isSafeInteger(seq)&&agent.status==='idle'&&this.group.monitor.service(agent)?.compactNow?seq:null}
  }
  async setPolicy(p){
    const {room,ctx}=this.group,sid=field(p.session,128)
    need(p.confirmed===true&&percentages.includes(p.percent)&&Number.isSafeInteger(p.revision),'请确认模型压缩阈值')
    const source=await room.workspace.checkSource(sid)
    need(source.kind==='team'&&source.bindingId===p.bindingId&&source.team===p.team,stale)
    const {session}=await room.sessions.check(sid,p.team)
    const agent=ctx.agents?.get?.(sid),route=this.group.current(sid,p.bindingId)
    const target=agent?.model?.current?.()
    need(target&&agent.session===session&&!session.header?.origin&&route.team===p.team&&
      this.db.snapshot(p.team).leader===p.leader&&room.sessions.current(room.sessions.binding(sid),session)&&
      routeKey(target)===routeKey(p),stale)
    return this.db.tx(()=>{
      const key=routeKey(target)
      const old=this.db.get('SELECT revision FROM compact_policies WHERE route=?',key)
      need((old?.revision??0)===p.revision,'压缩配置已更新，请刷新后再试')
      this.db.sql('INSERT OR REPLACE INTO compact_policies VALUES(?,?,?)',key,p.percent,p.revision+1)
      audit(this.db,'','用户','调整团队模型压缩阈值',p.percent+'%')
      return {revision:p.revision+1,percent:p.percent}
    })
  }
  async compact(p){
    const {room,ctx,monitor}=this.group,sid=field(p.session,128)
    need(p.confirmed===true&&Number.isSafeInteger(p.seq),'请确认整理当前主会话历史')
    const source=await room.workspace.checkSource(sid)
    need(source.kind==='team'&&source.team===p.team&&source.bindingId===p.bindingId,stale)
    const {session}=await room.sessions.check(sid,p.team)
    const agent=ctx.agents?.get?.(sid),service=monitor.service(agent)
    need(agent?.session===session&&session.seq===p.seq,stale)
    const reason=await currentModelReason(room,agent,monitor.stop.signal)
    need(!reason,reason)
    const route=this.group.current(sid,p.bindingId)
    const snap=this.db.snapshot(route.team),leader=snap.agents.find(a=>a.id===snap.leader)
    need(!monitor.stop.signal.aborted&&route.team===p.team&&leader?.enabled&&leader.id===p.leader&&
      ctx.agents.get(sid)===agent&&!session.header?.origin&&session.seq===p.seq&&
      room.sessions.current(room.sessions.binding(sid),session)&&agent.model?.current?.(),stale)
    need(agent.status==='idle'&&!agent.inbox?.nextStep?.length&&!agent.inbox?.nextTurn?.length&&
      !this.group.dispatch.summarizing(session)&&!this.db.get(`SELECT 1 FROM group_dispatches WHERE session=? AND state IN ('pending','sent')
        UNION ALL SELECT 1 FROM team_session_runs r JOIN threads t ON r.run=t.run AND r.thread=t.id
        WHERE r.session=? AND t.status IN ('running','queued','approval','recovering') LIMIT 1`,sid,sid),
      '请等待主会话、成员分工和审批全部结束后再整理')
    need(typeof service?.compactNow==='function','当前 DSH 不支持手动整理历史')
    const denied=gate(this.db,snap,leader,agent.model.current())
    need(!denied,denied)
    let result
    try{result=await service.compactNow(agent,monitor.stop.signal)}catch{throw new Notice('DSH 未能完成整理，请在原会话核对记录。')}
    need(result===null||Array.isArray(result?.shadowedSeqs),'未收到有效整理回执，请在原会话核对')
    const count=result?.shadowedSeqs.length??0
    audit(this.db,'','用户','整理主会话历史',count+' 项')
    return {count}
  }
  async change(p){
    const {room}=this.group,sid=field(p.session,128),mode=p.mode
    need(mode==='auto'||Object.hasOwn(instructions,mode),'请选择有效的回答模式')
    const source=await room.workspace.checkSource(sid)
    need(source.kind==='team'&&source.team===p.team&&source.bindingId===p.bindingId,stale)
    const {session}=await room.sessions.check(sid,p.team)
    const catalog=await room.runtime.catalog()
    return this.apply({...p,session:sid,mode},session,catalog)
  }
  // The settings center has already authenticated this main session. Keep
  // the final idle and routing checks inside its synchronous write transaction.
  apply(p,session,catalog){
    const {room}=this.group,sid=p.session,mode=p.mode
    const route=this.group.current(sid,p.bindingId),snap=this.db.snapshot(route.team)
    const leader=snap.agents.find(a=>a.id===snap.leader)
    need(route.team===p.team&&leader?.enabled&&leader.id===p.leader&&
      room.sessions.current(room.sessions.binding(sid),session),stale)
    const agent=this.group.ctx.agents?.get?.(sid)
    need(!agent||agent.session===session,stale)
    need(!agent||agent.status==='idle','请等负责人完成当前回复后再切换回答模式')
    const model=mainModel(room,sid,leader)
    const prev=this.read(sid,route,leader)
    const choices=catalog.find(m=>routeKey(m)===routeKey(model))?.efforts||[]
    const effort=preferredEffort(mode,choices)
    const canSelect=agent?.model?.current?.()&&typeof agent.model.select==='function'
    // Never overwrite a later selection made through the native model menu.
    const original=prev?.applied&&prev.applied===model?.reasoningEffort?prev.original:model?.reasoningEffort??null
    const next=effort||original
    if(canSelect&&(effort||prev?.applied&&prev.applied===model.reasoningEffort)&&
        (next??null)!==(model.reasoningEffort??null)){
      need(!next||choices.some(e=>e.id===next),'原推理档位已不可用，请在输入栏重新选择模型档位')
      agent.model.select({provider:model.provider,model:model.model,...next?{reasoningEffort:next}:{}})
    }
    if(mode==='auto')this.db.sql('DELETE FROM group_answer_modes WHERE session=?',sid)
    else this.db.sql('INSERT OR REPLACE INTO group_answer_modes VALUES(?,?,?,?,?,?,?,?)',
      sid,route.bindingId,route.team,leader.id,routeKey(model),mode,original,canSelect&&effort||null)
    return this.view({sessionId:sid,...route},leader)
  }
}
