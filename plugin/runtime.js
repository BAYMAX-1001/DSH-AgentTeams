import {Branches} from './branches.js'
import {projectTools} from './collab.js'
import { prepare,prepareOutput } from './files.js'
import { charge, gate, fileVeto, veto } from './policy.js'
import {unchangedReads} from './read-proof.js'
import {writeCheckpoint} from './write-proof.js'
import {confirmedProgress} from './group-progress.js'
import {computationStamp} from './team-workflow-tool.js'
import {join} from 'node:path'
import { randomUUID } from 'node:crypto'
import {realpathSync} from 'node:fs'
import { need, Notice, routeKey } from './store.js'
import {completedReceipt,continuation,deadlineMarker,latestDelivery,resumeReceipt} from './resume-runtime.js'

const stale='无法确认原成员会话及中断回执，请核对原会话'
const idle=agent=>agent.status==='idle'&&agent.inbox?.nextTurn?.length===0&&agent.inbox?.nextStep?.length===0

function verifyReads(db,task,events){
  const root=db.base&&join(db.base,'workspaces','teams',task.snap.id,task.id)
  if(!unchangedReads(db,task.run,root,events,fileVeto))
    throw Object.assign(new Notice('已读文件发生变化或无法核实版本，暂停续跑。请核对原会话和当前文件。'),{readChanged:true})
}

// Counts alone cannot establish which tools actually ran. Compare the
// branch transcript to the durable ledger without retaining arguments.
function matchingTools(task,events,request,turn){
  const db=task.groupControl?.db
  if(!db)return true
  const actual=events.filter(e=>e.type==='tool/call'&&(turn===undefined||e.data.turn===turn)).map(e=>e.data.name).sort()
  const recorded=db.all('SELECT name FROM workspace_tool_events WHERE run=? AND request=?',task.run,request)
    .map(row=>row.name).sort()
  return actual.length===recorded.length&&actual.every((name,i)=>name===recorded[i])
}

// A failed write is never eligible for replay. Recheck only for owner
// diagnostics, once, on the live branch before releasing the task. Neither
// file paths nor DSH call arguments are copied into the execution log.
function interruptedWrites(db,task,a,agent,requestId,ctx){
  try{
    if(!task.groupControl||!db.base||veto(a,'read',{}))return {issue:'access'}
    if(!idle(agent))return {issue:'busy'}
    const session=agent.session,h=session.header
    if(h?.id!==session.id||h.origin!=='side'||h.isSeeded||h.parentSession!==task.parentSession)return {issue:'branch'}
    if(!db.get(`SELECT 1 FROM group_deliveries d JOIN links l ON l.session=d.branch
       WHERE d.run=? AND d.request=? AND d.accepted IS NOT NULL AND l.thread=? AND l.agent=? AND d.branch=?
       AND EXISTS(SELECT 1 FROM workspace_tool_events WHERE run=d.run AND name IN ('write','edit') AND state='done')`,
       task.run,requestId,task.id,a.id,session.id))return {issue:'branch'}
    const events=session.snapshotEvents()
    if(!latestDelivery(session,events,requestId,{writeReview:true}))return {issue:'history'}
    task.groupControl.room.group.validateExecution(task,a)
    const root=join(db.base,'workspaces','teams',task.snap.id,task.id)
    const live=db.snapshot(task.snap.id).agents.find(m=>m.id===a.id)
    if(!live||veto(live,'read',{})||fileVeto(root,ctx.workingDirectory?.get?.(session)))return {issue:'access'}
    let issue
    const summary=writeCheckpoint(db,task.run,{root,events,guard:fileVeto,issue:code=>{issue=code}})
    return issue?{...summary,issue}:summary
  }catch{return {issue:'missing'}}
}

// A recovered branch may have a new, unrelated turn. Never cancel it merely
// because a previous request happened to use the same DSH session.
function ownsTurn(agent,request){
  const events=agent.session.snapshotEvents()
  const input=events.findLast(e=>e.type==='user/message'&&e.data.source?.rpcId===request)
  if(input)return !events.some(e=>e.type==='turn/end'&&e.seq>input.seq)
  return [agent.inbox?.nextStep,agent.inbox?.nextTurn].some(q=>q?.some(m=>m.source?.rpcId===request))
}

export class DshRuntime {
  constructor(ctx,db,presets=null){
    this.ctx=ctx
    this.db=db
    this.presets=presets
    this.branches=new Branches(ctx,db)
    this.catalogCalls=new Map()
    // An adapter can be replaced under its previous id. Never let its
    // obsolete probes occupy the new adapter's slots or publish old models.
    ctx.on?.('llm/adapters-updated',()=>{
      this.catalogCalls=new Map()
      this.lookup=null
    })
  }
  async catalog() {
    // Coalesce only overlapping lookups. A subsequent dispatch must always
    // observe provider edits, revocation and updated capabilities.
    const calls=this.catalogCalls
    if(!this.lookup){
      const lookup=this.readCatalog().finally(()=>{if(this.lookup===lookup)this.lookup=null})
      if(this.catalogCalls!==calls)return lookup.then(()=>[])
      this.lookup=lookup
    }
    const rows=await this.lookup
    return this.catalogCalls===calls?rows.map(row=>({...row,efforts:row.efforts.map(e=>({...e}))})):[]
  }
  async readCatalog(){
    const {llm}=this.ctx
    const list=raw=>Array.isArray(raw)?raw:Array.isArray(raw?.items)?raw.items:[]
    // The catalog is shared by active plans. A single provider that never
    // replies must not trap every consumer in the same lookup forever.
    const calls=this.catalogCalls
    const controller=new AbortController()
    const expired=Promise.withResolvers()
    const timer=setTimeout(()=>{
      expired.resolve()
      controller.abort()
    },4000)
    const read=(key,fn)=>{
      // listModels has no cancellation API. Allow one fresh probe after a
      // timeout but never accumulate unlimited abandoned calls to that key.
      const n=calls.get(key)||0
      if(controller.signal.aborted||this.catalogCalls!==calls||n>=2)return
      calls.set(key,n+1)
      const pending=(async()=>{
        try{return await fn()}
        finally{
          const left=calls.get(key)-1
          if(left)calls.set(key,left)
          else calls.delete(key)
        }
      })()
      return Promise.race([pending,expired.promise])
    }
    try{
      const providers=list(await read('providers',()=>llm.listProviders()))
      const groups=await Promise.all(providers.filter(p=>typeof p?.id==='string'&&p.id).map(async p=>{
        try{
          const models=await read(JSON.stringify([p.id]),()=>llm.listModels(p.id))
          const entries=list(models).filter(m=>typeof m?.id==='string'&&m.id)
          return await Promise.all(entries.map(async m=>{
            try{
              const info=await read(JSON.stringify([p.id,m.id]),()=>llm.resolveModelInfo(p.id,m.id,controller.signal))
              if(!info)return null
              return {provider:p.id,providerName:p.name||p.id,model:m.id,name:m.name||m.id,
                image:!!info.inputModalities?.includes('image'),
                efforts:list(info.reasoning?.efforts).map(x=>typeof x==='string'?{id:x,name:x}:{id:x?.id,name:x?.name||x?.id}).filter(x=>x.id)}
            }catch{return null}
          }))
        }catch{return []}
      }))
      return groups.flat().filter(Boolean)
    }finally{clearTimeout(timer)}
  }
  async capabilities() {
    let skills=[], tools=[]
    try {skills=(await this.ctx.skills.list({cwd:process.cwd()})).filter(s=>s.invocation?.modelInvocable!==false).map(s=>s.name)}catch{}
    try {tools=this.ctx.tools.getAll().map(t=>t.name).sort()}catch{}
    return {skills,tools,bridge:!!this.ctx.bail?.(this.ctx,'agent-teams/qq-ready')}
  }
  // DSH's workspace tree excludes side conversations. Create a fresh, unseeded
  // branch so a worker never inherits the leader's messages, model or tools.
  // The native subagent origin would require the separate subagent delivery API.
  async createBranch(parentSession,cwd,preset,a,signal){
    const {agents,agentPresets}=this.ctx
    need(parentSession&&preset&&agents?.create&&agentPresets?.mount,'DSH 暂不支持创建独立的团队分支')
    const resolved=await agentPresets.resolve(preset)
    signal?.throwIfAborted()
    need(resolved?.id===preset,'智能体预设不可用，未创建普通会话')
    const sessionId='session-'+randomUUID()
    const handle=await agents.create({
      sessionId,
      agentOptions:{provider:a.provider,model:a.model,...(a.effort?{reasoningEffort:a.effort}:{})},
      meta:{cwd:realpathSync(cwd),agentPreset:preset,parentSession,origin:'side'},
      setup:async scope=>{await agentPresets.mount(scope,preset)}
    })
    const h=handle.agent?.session?.header
    need(h?.id===sessionId&&h.origin==='side'&&h.parentSession===parentSession&&!h.isSeeded&&h.agentPreset===preset,'无法确认成员分支身份，未发送任务')
    this.branches.register(handle,a)
    return {sessionId}
  }
  async drainStopped(task,slot){
    const row=this.db.get("SELECT s.agent,s.request,l.session FROM stages s JOIN threads t ON t.run=s.run "+
      "LEFT JOIN links l ON l.thread=t.id AND l.agent=s.agent WHERE t.id=? AND s.run=? AND s.slot=? AND s.state='stopping'",
      task.id,task.run,slot)
    need(row,'停止请求已变更，请核对项目进度')
    const agent=row.session&&this.ctx.agents?.get?.(row.session)
    if(!agent)return // Process restart, or cancellation before branch creation.
    need(agent.session.id===row.session,'成员分支已变更，请核对原会话')
    if(agent.status!=='idle'){
      need(ownsTurn(agent,row.request),'原会话当前有其他任务，请核对后恢复')
      await agent.cancel({kind:'user'})
      await agent.whenIdle()
    }
    await this.ctx.sessions.flush(agent.session)
    need(agent.status==='idle','原会话尚未退出，请稍后恢复')
    const events=agent.session.snapshotEvents()
    const input=events.find(e=>e.type==='user/message'&&e.data.source?.rpcId===row.request)
    if(input)for(const ev of events){
      if(ev.seq<=input.seq)continue
      if(ev.type==='turn/end')break
      if(ev.type==='assistant/message')charge(this.db,row.session,ev,{thread:task.id,owner:task.snap.id,agent:row.agent})
    }
    const handle=this.branches.owned.get(row.session)
    if(handle?.agent===agent){
      await handle.dispose()
      this.branches.owned.delete(row.session)
    }
  }
  inspectRequest(task,a,signal,requestId,meta){
    need(requestId&&!meta?.resume,stale)
    return this.request(task,a,undefined,undefined,signal,requestId,{...meta,recover:true})
  }
  async request(task, a, text, image, signal, requestId=randomUUID(),meta) {
    const {sessionController: api, llm, sessions} = this.ctx
    const cfg = {provider:a.provider, model:a.model, ...(a.effort ? {reasoningEffort:a.effort} : {})}
    const {resume,recover,timer}=meta||{}
    const restoring=!!(resume||recover)
    if(restoring)need(!task.lobby&&!(resume&&recover)&&requestId&&requestId!==resume?.requestId,stale)
    // Inspection of an existing turn never contacts the provider or creates
    // a missing branch. Configuration is checked before the next actual send.
    if(!recover)await llm.resolveCallConfig(cfg)
    signal.throwIfAborted()
    let link = task.lobby?{session:await this.team.ensureSession(task.snap.id,a)}:this.db.get('SELECT session FROM links WHERE thread=? AND agent=?', task.id, a.id)
    if(restoring)need(link?.session&&(!resume||link.session===resume.sessionId),stale)
    if (!link) {
      const cwd = prepare(this.db,task)
      const preset = await this.presets?.ensureAgentById?.(a.id)
      signal.throwIfAborted()
      need(!this.presets||preset,'智能体预设不可用，请检查 DSH 预设状态')
      const webTeam=task.snap.kind==='team'&&!this.db.get('SELECT origin FROM jobs WHERE run=?',task.run)?.origin
      const {sessionId}=webTeam?
        await this.createBranch(task.parentSession||await this.team.leaderSession(task.snap.id),cwd,preset,a,signal):
        await api.create({cwd,...(preset?{agentPreset:preset}:{})})
      link = {session:sessionId}
      this.db.sql('INSERT INTO links VALUES(?,?,?)', task.id,a.id,sessionId)
      signal.throwIfAborted()
      await api.rename({sessionId,title: (a.name + ' · ' + task.title.replace(/\s+/g,' ')).slice(0,60)})
    }
    signal.throwIfAborted()
    const sessionId = link.session
    if(task.lobby)this.team.setMember(task.snap.id,a.id,sessionId,'running',task.title.slice(0,240))
    const {agent} = await this.branches.resolve(sessionId)
    signal.throwIfAborted()
    need(agent, '无法恢复 DSH 会话，请检查原会话是否被归档或删除')
    const history=agent.session.snapshotEvents()
    const earlier=history.some(e=>e.type==='user/message'&&e.data.source?.rpcId===requestId||e.type==='agent/inbox/spliced'&&e.data.inserted.some(m=>m.source?.rpcId===requestId))
    const inspecting=restoring&&earlier
    if(!earlier||restoring)need(idle(agent),a.name + ' 的原会话正忙，请稍后再试')
    if(restoring){
      need(agent.session.id===sessionId&&(!recover||earlier),stale)
      const h=agent.session.header
      if(task.parentSession)need(h?.id===sessionId&&h.origin==='side'&&!h.isSeeded&&h.parentSession===task.parentSession,stale)
      if(earlier){
        const delivery=latestDelivery(agent.session,history,requestId)
        const blocks=delivery?.input.data.content
        need(delivery&&(!resume||blocks.length===1&&blocks[0].type==='text'&&blocks[0].text===continuation),stale)
      }
    }
    // The public session.selectModel also persists the global default. Keep selection local.
    if(!earlier&&!resume)agent.model.select(cfg)
    need(routeKey(agent.model.current()) === routeKey(a), 'DSH 会话模型与绑定模型不一致')
    const progress=rpc=>block=>!!task.groupControl&&!veto(a,'group_progress',{})&&
      confirmedProgress(this.db,task,a,agent.session,rpc,block)
    const start = earlier?0:agent.session.seq
    signal.throwIfAborted()
    if(meta?.output&&!earlier&&!resume)prepareOutput(this.db,task,meta.output)
    const dispose=inspecting?null:projectTools(this.db,agent,task,a,requestId,meta,signal)
    const leaveGroup=inspecting?null:this.team?.group?.install(agent,{task,request:requestId,signal})
    let unwatch
    let cancelling
    let timedOut=false
    const stop=()=>{
      if(inspecting||cancelling||!ownsTurn(agent,requestId))return
      timedOut=!!timer?.aborted&&timer.reason===signal.reason
      const cause=timedOut?{kind:'hook',reason:deadlineMarker(requestId,meta.deadline?.reason)}:{kind:'user'}
      // Retry verification in drainStopped if the host rejects cancellation.
      try{cancelling=Promise.resolve(agent.cancel(cause)).catch(()=>{})}catch{}
    }
    try {
      signal.addEventListener('abort',stop,{once:true})
      if(!earlier){
        if(task.groupControl?.wait)await task.groupControl.wait(task,signal)
        if(resume){
          // Rebuild the proof immediately before synchronous admission. Never
          // reopen an old checkpoint after another turn or a changed link.
          const checkpoint=agent.session.snapshotEvents()
          const proof=resumeReceipt(agent.session,checkpoint,resume.requestId,a,{recover:true,progress:progress(resume.requestId)})
          need(proof&&proof.reports===resume.reports&&Object.keys(proof).every(k=>proof[k]===resume[k])&&
            typeof agent.followup==='function'&&typeof meta.checkResume==='function',stale)
          const why=gate(this.db,task.snap,a)
          need(!why,why)
          verifyReads(this.db,task,checkpoint)
          const check=meta.checkResume()
          need((check===undefined||check===true)&&idle(agent)&&agent.session.seq===start&&
            matchingTools(task,checkpoint,resume.requestId,proof.turn)&&
            routeKey(agent.model.current())===routeKey(a)&&
            this.ctx.agents?.get?.(sessionId)===agent&&
            this.db.get('SELECT session FROM links WHERE thread=? AND agent=?',task.id,a.id)?.session===sessionId,stale)
          signal.throwIfAborted()
        }
        meta?.deadline?.check()
        signal.throwIfAborted()
        task.groupControl?.sending(task,a,requestId,agent)
        try{
          if(resume)agent.followup(Object.freeze({role:'user',id:randomUUID(),
            content:Object.freeze([Object.freeze({type:'text',text:continuation})]),
            source:Object.freeze({kind:'user',rpcId:requestId})}))
          else if(task.groupControl&&meta?.noteParts?.length){
            // The host already admitted these refs on the main session. Raw
            // file upload receipts cannot be submitted on the side branch.
            need(!image&&typeof agent.followup==='function',stale)
            agent.followup(Object.freeze({role:'user',id:randomUUID(),
              content:Object.freeze([{type:'text',text},...meta.noteParts].map(part=>Object.freeze(part))),
              source:Object.freeze({kind:'user',rpcId:requestId})}))
          }else{
            const content=[{type:'text',text},...(image?[image].flat():[])]
            await api.prompt({sessionId,requestId,content,mode:'queue'},signal)
          }
        }catch(e){
          if(!timedOut||e!==signal.reason)throw e
        }
        finally{task.groupControl?.received(task.run,requestId,agent.session)}
      }
      if(signal.aborted)stop()
      if(!inspecting)unwatch=this.live?.watch(agent,task,a,meta?.slot,requestId,signal)
      await agent.whenIdle()
      task.groupControl?.received(task.run,requestId,agent.session)
      unwatch?.()
      await sessions.flush(agent.session)
      if(!timedOut)signal.throwIfAborted()
      const events = agent.session.snapshotEvents(start)
      if(restoring)need(idle(agent)&&agent.session.id===sessionId&&routeKey(agent.model.current())===routeKey(a)&&
        latestDelivery(agent.session,events,requestId)&&
        this.db.get('SELECT session FROM links WHERE thread=? AND agent=?',task.id,a.id)?.session===sessionId,stale)
      const input = events.find(e => e.type === 'user/message' && e.data.source?.rpcId === requestId)
      need(input, 'DSH 未确认这条消息，请在原会话中检查')
      const turn = events.find(e => e.type === 'turn/end' && e.seq > input.seq)
      const reason = turn?.data.reason
      const accounted = events.filter(e=>e.seq>input.seq&&(!turn||e.seq<turn.seq))
      for(const ev of accounted)if(ev.type==='assistant/message')charge(this.db,sessionId,ev,{thread:task.id,owner:task.snap.id,agent:a.id})
      if (reason?.kind !== 'completed') {
        const code = reason?.error?.code || reason?.kind || 'NO_TURN'
        const reasonText=gate(this.db,task.snap,a)
        // Keep only known causes. Provider messages can contain private input.
        const failure=code==='aborted'?'DSH 已取消本轮执行':
          code==='interrupted'?'DSH 会话恢复时发现上一轮未完成':
          code==='TIMEOUT'?(/stream idle timeout/i.test(reason.error?.message||'')?'模型响应流空闲超时':'DSH 模型请求超时'):
          a.name + ' 未完成回复（' + code + '）。请检查 DSH 原会话、模型授权和连接。'
        const err=new Notice(reasonText||failure)
        if(task.groupControl){
          const status=reason?.error?.status
          err.interruption=reasonText?'permission':status===401||status===403||['AUTH','UNAUTHORIZED','FORBIDDEN'].includes(code)?'auth':
            status===429||code==='RATE_LIMIT'?'RATE_LIMIT':code==='QUOTA'?'quota':
            code==='aborted'?'aborted':code==='interrupted'?'INTERRUPTED':
            code==='TRANSPORT'?'NETWORK':typeof code==='string'&&/^(SERVER_ERROR|UNAVAILABLE|HTTP_5\d\d)$/.test(code)?'SERVER':code
        }
        if(!reasonText&&idle(agent)&&sessionId===agent.session.id){
          err.writes=interruptedWrites(this.db,task,a,agent,requestId,this.ctx)
          const proof=resumeReceipt(agent.session,events,requestId,a,{recover:recover&&earlier,timeout:timedOut,progress:progress(requestId)})
          if(proof&&matchingTools(task,accounted,requestId)&&(!timedOut||proof.reason==='STEP_TIMEOUT'||proof.reason==='IDLE_TIMEOUT')){
            if(task.groupControl){
              // Accounting above is per RPC. Read proofs cover the entire
              // assignment, including earlier turns before this follow-up.
              verifyReads(this.db,task,resume?agent.session.snapshotEvents():events)
            }
            err.resume=proof
          }
        }else if(task.groupControl)err.writes={issue:reasonText?'access':sessionId!==agent.session.id?'branch':'busy'}
        // DSH closes an unfinished turn as "interrupted" when reopening its event log.
        const replayable=earlier&&code==='interrupted'
        const temporary=/^(TIMEOUT|RATE_LIMIT|NETWORK|UNAVAILABLE|TRANSPORT|STREAM_CLOSED|SERVER|SERVER_ERROR|HTTP_5\d\d)$/.test(code)
        err.transient=!task.groupControl&&!restoring&&!reasonText&&(replayable||temporary)&&!accounted.some(e=>e.type.startsWith('tool/')||e.type==='assistant/message'||e.type==='user/message'&&e.data.source?.kind==='user')
        throw err
      }
      signal.throwIfAborted()
      const relevant = accounted
      if(inspecting){
        let proofs
        const computed=block=>{
          if(!recover||!task.groupControl)return false
          const stamp=computationStamp(requestId,block.id,JSON.parse(block.arguments))
          proofs??=new Set(this.db.all(`SELECT p.stamp FROM workspace_tool_events e
            JOIN workspace_workflow_proofs p ON p.event=e.id AND p.run=e.run AND p.request=e.request
            WHERE e.run=? AND e.agent=? AND e.request=? AND e.name='workflow' AND e.state='done'
              AND p.branch=?`,task.run,a.id,requestId,sessionId).map(p=>p.stamp))
          return !!stamp&&proofs.delete(stamp)
        }
        need(completedReceipt(agent.session,events,requestId,a,{progress:progress(requestId),computed})&&
          matchingTools(task,relevant,requestId),stale)
        if(task.groupControl)verifyReads(this.db,task,events)
      }
      const applied=this.live?.verify(task.run,requestId,sessionId,relevant)
      if(!this.live)need(!relevant.some(e=>e.type==='user/message'&&e.data.source?.kind==='user'),'会话已收到外部消息，请检查原会话')
      const messages = relevant.filter(e => e.type === 'assistant/message')
      const last = messages.at(-1)?.data.message
      need(last && routeKey(last.source) === routeKey(a), '模型回复来源与成员配置不符，已暂停交接')
      if(restoring)need(!messages.at(-1).data.interrupted&&!last.content.some(b=>b.type==='tool-call'),stale)
      const result = last.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim()
      need(result, a.name + ' 未返回可用的文字结果，请检查 DSH 会话')
      const tokens = messages.map(e => e.data.usage).filter(Boolean)
      return {text:result,provider:last.source.provider,model:last.source.model,sessionId,applied,
        tokens:tokens.reduce((n,u) => n + (u.totalTokens ?? (u.inputTokens + u.outputTokens + (u.cacheReadTokens || 0) + (u.cacheWriteTokens || 0))),0)}
    } catch(error) {
      // A disconnected prompt or flush can fail before we see turn/end.
      // A host call without a local receipt still rules out a leader retry.
      if(task.groupControl){
        const events=agent.session.snapshotEvents(start)
        const input=events.find(e=>e.type==='user/message'&&e.data.source?.rpcId===requestId)
        const end=input&&events.find(e=>e.seq>input.seq&&e.type==='turn/end')
        const tools=input&&events.filter(e=>e.seq>input.seq&&(!end||e.seq<end.seq)&&(e.type==='tool/call'||e.type==='tool/result'))
        if(tools?.length){
          if(!Object.isExtensible(error))throw Object.assign(new Notice('成员工具执行结果待核对，请检查原会话。'),{calledTools:true,unconfirmedTools:true})
          error.calledTools=true
          if(!matchingTools(task,tools,requestId))error.unconfirmedTools=true
        }
      }
      throw error
    } finally {
      signal.removeEventListener('abort',stop)
      unwatch?.()
      leaveGroup?.()
      dispose?.()
      if(signal.aborted){
        // prompt() can reject as soon as its signal fires, before the host
        // has finished the tool or model call. Keep the worker reserved.
        stop()
        await cancelling
        if(agent.status!=='idle'&&ownsTurn(agent,requestId))await agent.whenIdle()
      }
    }
  }
}
