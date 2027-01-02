// A continuation is an instruction in the original branch. Model text, tool
// arguments, partial output and provider errors never become a new prompt.
export const continuation='上轮执行中断。请在原任务和授权范围内，从本会话最后一个已确认的步骤继续，只完成剩余工作。复用已有结果，不要重复调用已完成的工具、重新派单或外发。若无法确认进度，请说明并暂停。'
export const deadlineMarker=(requestId,reason)=>'agent-teams/'+
  (reason==='idle'?'idle-timeout':reason==='total'?'total-timeout':'timeout')+'/'+requestId

// A remote request can have effects even if its tool is labelled "read".
// It requires a human check and cannot authorize a replay after a disconnect.
const reads=new Set(['read','read_image','glob','grep',
  'group_history','group_status','group_read_attachment','group_knowledge','group_permissions'])
export const resumeReadOnly=name=>reads.has(name)

function temporary({code,status}={}){
  if(status!=null&&status!==408&&status!==429&&!(Number.isInteger(status)&&status>=500&&status<600))return
  if(['STREAM_CLOSED','TIMEOUT','RATE_LIMIT','EMPTY_RESPONSE'].includes(code))return code
  if(code==='TRANSPORT'||code==='NETWORK')return 'NETWORK'
  if(['SERVER','SERVER_ERROR','UNAVAILABLE'].includes(code)||typeof code==='string'&&/^HTTP_5\d\d$/.test(code))return 'SERVER'
}

function interruption(reason,requestId,{recover,timeout}={}){
  if(reason?.kind==='interrupted'&&recover)return 'INTERRUPTED'
  if(reason?.kind==='aborted'){
    const cause=reason.reason
    if(cause?.kind==='disposed'&&recover)return 'INTERRUPTED'
    if((timeout||recover)&&cause?.kind==='hook'&&cause.reason===deadlineMarker(requestId))return 'STEP_TIMEOUT'
    if((timeout||recover)&&cause?.kind==='hook'&&cause.reason===deadlineMarker(requestId,'idle'))return 'IDLE_TIMEOUT'
  }
  if(reason?.kind==='error'&&reason.error)return temporary(reason.error)
}

// A checkpoint replaces visible context only. Verify the complete host
// transaction against the original journal before skipping its four records.
// Never use summary text as delivery, tool, or authorization evidence.
function verifiedCheckpoint(events,i,turn,end,seen){
  if(i+3>=end)return false
  const start=events[i],summary=events[i+1],message=events[i+2],finish=events[i+3]
  const id=start.data?.compactionId,source=message.data?.source,op=message.surfaceOp
  const seqs=summary.data?.shadowedSeqs,range=summary.data?.shadowedRange,refs=message.sourceEventSeqs
  if(!id||typeof id!=='string'||seen.has(id)||start.data.turn!==turn||
    summary.type!=='compaction/summary'||summary.data?.compactionId!==id||
    message.type!=='user/message'||message.data?.role!=='user'||source?.kind!=='compact-checkpoint'||
    source.compactionId!==id||source.rpcId!=null||op?.op!=='replace'||
    finish.type!=='compaction/end'||finish.data?.error||finish.data?.compactionId!==id||finish.data.turn!==turn||
    start.surfaceOp!=null||summary.surfaceOp!=null||finish.surfaceOp!=null||
    !Array.isArray(seqs)||!seqs.length||!Array.isArray(refs)||refs.length!==seqs.length+2||
    refs[0]!==start.seq||refs[1]!==summary.seq||op.startSeq!==seqs[0]||op.endSeq!==seqs.at(-1)||
    range?.start!==op.startSeq||range.end!==op.endSeq)return false
  const unique=new Set()
  for(const [j,seq] of seqs.entries()){
    const e=events[i+seq-start.seq]
    if(!Number.isSafeInteger(seq)||seq<0||seq>=start.seq||e?.seq!==seq||
       refs[j+2]!==seq||unique.has(seq)||!(e.surfaceOp==='append'||e.surfaceOp?.op==='replace'))return false
    unique.add(seq)
  }
  seen.add(id)
  return true
}

const bookkeeping=new Set(['session/title','session/title-llm-request','session-log-deepseek/delivery-accepted'])
const context=new Set(['runtime-context','skill-catalog','time-context','latest-reminder','agent-instructions','agentteams-effort'])
const onRoute=(source,a)=>source?.provider===a.provider&&source?.model===a.model

// The delivery must be a single admitted input of the latest closed turn.
// Inbox acceptance alone, an inherited message or a later turn cannot attest it.
export function latestDelivery(session,events,requestId,{writeReview=false}={}){
  if(!requestId||!session.id)return
  const begin=events.findLastIndex(e=>e.type==='turn/start')
  const end=events.findLastIndex(e=>e.type==='turn/end')
  if(begin<0||begin>=end||events[begin].seq<(session.inheritedEventCount||0))return
  const turn=events[begin].data.turn
  if(!Number.isSafeInteger(turn)||turn<1||events[end].data.turn!==turn)return
  const inputs=events.filter(e=>e.type==='user/message'&&e.data.source?.rpcId===requestId)
  const input=inputs[0]
  if(inputs.length!==1||input.data.role!=='user'||input.data.source.kind!=='user'||input.surfaceOp!=='append'||
    input.seq<=events[begin].seq||input.seq>=events[end].seq||!input.data.content?.length)return
  const checkpoints=new Set()
  let through=-1
  for(let i=begin+1;i<events.length;i++){
    const event=events[i]
    if(event.seq!==events[i-1].seq+1)return
    if(i<=through)continue
    if(event.type==='compaction/start'){
      if(!verifiedCheckpoint(events,i,turn,end,checkpoints))return
      through=i+3
      continue
    }
    if(event.type.startsWith('compaction/'))return
    // DSH appends an empty lifecycle marker on restore. A fork instead
    // carries { inherited: true } and cannot own this delivery.
    // DSH can append a change-summary announcement after ending a turn.
    // Only a read-only write check may ignore that same-turn notification.
    // Never use it as evidence or relax the separate replay checks.
    if(i>end&&writeReview&&event.type==='workspace/changes'&&event.data?.turn===turn)continue
    if(i>end&&!bookkeeping.has(event.type)&&
      !(event.type==='session/end-seed'&&Object.keys(event.data).length===0))return
    if(i<end&&(event.type==='turn/end'||event.type==='user/message'&&event!==input&&
      !context.has(event.data.source?.kind)))return
  }
  return {input,turn,begin,end}
}

// Validate the actual DSH sequence, including all three records of each
// call. DSH repairs unstarted or orphaned calls with synthetic error results.
// An assistant/attempt is a failed stream and has no model-visible output.
export function resumeReceipt(session,events,requestId,a,options){
  return checkedTurn(session,events,requestId,a,options,false)
}

// A stored final reply is evidence for collection only. Require the whole
// tool sequence and every model route, just as for a checkpoint. Never pass
// a completed turn back as a reason to send a continuation.
export function completedReceipt(session,events,requestId,a,options){
  const proof=checkedTurn(session,events,requestId,a,options,true)
  if(proof)return {tools:proof.tools,reports:proof.reports||0}
}
function checkedTurn(session,events,requestId,a,options,collect){
  const delivery=latestDelivery(session,events,requestId)
  if(!delivery)return
  const {input,turn,begin,end}=delivery
  const reason=interruption(events[end].data.reason,requestId,options)
  if(collect?events[end].data.reason?.kind!=='completed':!reason)return
  let step=0,open=false,answered=false,steps=0,tools=0
  let final=false
  const calls=new Map(),reports=new Set(),seen=new Set()
  for(let i=begin+1;i<end;i++){
    const event=events[i],{type,data}=event
    if(bookkeeping.has(type))continue
    if(type==='compaction/start'){
      // latestDelivery already verified the entire replacement and sequence.
      if(!open||calls.size||!onRoute(events[i+1].data,a))return
      i+=3
      continue
    }
    if(type==='agent/inbox/spliced'){
      // The driver claims the queued prompt just before opening step 1.
      if(step||data.outcome||data.target!=='next-turn'||data.inserted?.length!==0||data.removedCount!==1)return
      continue
    }
    if(type==='step/start'){
      if(final||open||data.turn!==turn||data.step!==step+1||step&&steps!==step)return
      step=data.step
      open=true
      answered=false
      continue
    }
    if(!open||data.turn!=null&&data.turn!==turn||data.step!=null&&data.step!==step)return
    if(event.surfaceOp!=null&&event.surfaceOp!=='append')return
    switch(type){
      case 'step/end':
        if(data.turn!==turn||data.step!==step||calls.size)return
        open=false
        break
      case 'user/message':
        if(event===input&&step!==1)return
        break
      case 'system/message': case 'llm/retry': case 'llm/retry-started':
      case 'web/deepseek-search-llm-request':
        break
      case 'request/header':
        if(!onRoute(data.header?.config,a))return
        break
      case 'request/context':
        if(!onRoute(data,a))return
        break
      case 'developer/message':
        if(data.message?.source?.kind!=='tool-registry')return
        break
      case 'assistant/attempt':{
        if(answered||event.seq<input.seq||data.turn!==turn||data.step!==step)return
        // A crash between the failed attempt and turn/end must not erase
        // an authorization failure already present in the stream.
        const finish=data.stream?.findLast(r=>r.chunk?.type==='finish')?.chunk.reason
        if(finish&&(finish.kind!=='error'||!temporary(finish.failure)))return
        break
      }
      case 'assistant/message':{
        const m=data.message
        if(answered||event.seq<input.seq||data.turn!==turn||data.step!==step||
          event.surfaceOp!=='append'||m?.role!=='assistant'||m.source?.kind!=='model'||
          !onRoute(m.source,a)||!Array.isArray(m.content))return
        answered=true
        for(const block of m.content){
          if(block.type==='text'||block.type==='reasoning')continue
          if(block.type!=='tool-call'||data.interrupted||!block.id||seen.has(block.id)||
            typeof block.arguments!=='string'||!reads.has(block.name)&&
              !(block.name==='group_progress'&&typeof options?.progress==='function')&&
              !(collect&&block.name==='workflow'&&options?.computed?.(block)===true))return
          seen.add(block.id)
          calls.set(block.id,{block})
        }
        // A completed text response with an uncertain turn ending must
        // never start another task. DSH marks a cancelled prefix explicitly.
        if(!calls.size){
          if(!collect&&data.interrupted!==true)return
          if(collect){
            if(data.interrupted||!m.content.some(b=>b.type==='text'&&typeof b.text==='string'&&b.text.trim()))return
            final=true
          }
        }
        break
      }
      case 'tool/call':{
        const call=calls.get(data.callId)
        if(!call||call.started||data.turn!==turn||data.step!==step||
          call.block.name!==data.name||call.block.arguments!==data.arguments)return
        call.started=event.seq
        break
      }
      case 'tool/result':{
        const m=data.message,call=calls.get(m?.toolCallId)
        if(!call?.started||data.turn!==turn||data.step!==step||data.error||event.surfaceOp!=='append'||m.role!=='tool'||
          m.isError!==false||m.source?.kind!=='tool'||m.source.callId!==m.toolCallId||
          event.sourceEventSeqs?.length!==1||event.sourceEventSeqs[0]!==call.started)return
        if(call.block.name==='group_progress'){
          if(reports.has(m.toolCallId)||options.progress(call.block)!==true)return
          reports.add(m.toolCallId)
        }
        calls.delete(m.toolCallId)
        tools++
        if(!calls.size)steps++
        break
      }
      default:return
    }
  }
  if(open||!step||calls.size||collect&&!final)return
  return {sessionId:session.id,requestId,turn,endSeq:events[end].seq,reason,steps,tools,...reports.size&&{reports:reports.size}}
}
