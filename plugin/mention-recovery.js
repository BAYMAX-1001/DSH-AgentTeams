import {randomUUID} from 'node:crypto'
import {Notice,need} from './notice.js'
import {reserveWriter,WriterBlocked,WriterReview} from './group-writers.js'
import {withInspection} from './group-writer-inspect.js'

const pending=new WeakSet()
const changed='核对期间文件、占用或授权已变化，本次未派发，请重新点名。'
const plain=value=>String(value).replace(/[\r\n\t\u202a-\u202e\u2066-\u2069]/g,' ').replace(/[\\`*_[\]{}<>#!|~]/g,'\\$&')

// A DSH user command keeps the admitted attachments and request id for the
// duration of the native question. Never accept a client-supplied approval,
// hold a transaction while asking, or send details to a model.
export async function mentionRecovery(room,sid,agent,signal,actor,write,attempt){
  const {ctx,db}=room
  const check={direct:true,recovery:true,ticket:randomUUID()}
  let issue
  try{return await attempt(check)}
  catch(error){issue=error}
  const live=()=>agent&&ctx.agents.get(sid)===agent&&agent.session?.id===sid&&
    !['subagent','side'].includes(agent.session.header?.origin)&&!room.closing&&!signal?.aborted
  if(issue instanceof WriterBlocked&&issue.block.canInspect&&live()){
    check.inspect=issue.block.inspectToken
    // Reuse the plan verifier, but roll back even a completely clean pass.
    try{
      await withInspection(reading=>db.tx(()=>{
        need(live(),changed)
        reserveWriter(room,sid,randomUUID(),{...write,preview:true,recheckFile:{...check,reading}})
        throw new Notice(changed)
      }),signal)
    }catch(error){issue=error}
  }
  if(issue instanceof WriterBlocked){
    const b=issue.block
    throw new Notice('并行修改的历史占用尚未解除，本次未派发。'+(b.code==='scope'?'旧分工与本次请求的范围过宽，请在点名时写明要修改的具体文件。':
      b.canInspect?changed:b.reason.replaceAll('继续计划','重新点名')))
  }
  if(!(issue instanceof WriterReview))throw issue
  const review=issue.review
  const approve='解除所列占用并派发',reject='取消派发'
  const id='mention-'+randomUUID()
  const lines=['原分工已中断。请确认旧操作已停止、文件现状可以接受。仅解除列出的占用并派发本次新任务，不重跑旧分工。']
  for(const s of review.sources){
    lines.push(plain(s.title)+' · '+plain(s.name)+' · '+s.run.slice(0,8))
    if(s.uncertainCount)lines.push('有 '+s.uncertainCount+' 项工具结果不完整，请先核对原会话。')
  }
  for(const path of review.paths){
    const missing=review.sources.some(s=>s.missing.includes(path))
    const checked=review.sources.some(s=>s.checked.includes(path))
    lines.push('• '+plain(path)+(missing?'（当前不存在）':checked?'（已核对当前版本）':'（请核对原操作）'))
  }
  const detail=lines.join('\n\n')
  need(detail.length<=16000,'需核对的记录过多，本次未派发。请在点名时写明具体文件。')
  let host
  try{host=ctx.get?.('userQuestions')}catch{}
  need(live()&&host?.ask,'并行修改的旧分工已中断，当前无法打开核对请求。请回到团队主会话重新点名，本次未派发。')
  need(!pending.has(agent),'本会话已有文件占用待核对，请先处理。本次未派发。')
  pending.add(agent)
  try{
    let reply
    try{
      reply=await host.ask({agent,signal,questions:[{id,header:'核对旧分工',question:'确认解除这些占用并派给 '+actor.name+'？',
        detail,intent:{kind:'approval',approve,reject},options:[{label:reject},{label:approve}]}]})
    }catch(error){
      if(!signal?.aborted&&!['ASK_CANCELLED','ASK_ABORTED','ASK_SKIPPED'].includes(error?.code))
        throw new Notice('无法打开文件核对请求，未解除占用，本次未派发。请回到团队主会话重新点名。')
    }
    const answer=reply?.answers?.[0]
    need(live()&&reply?.answers?.length===1&&answer?.id===id&&!answer.custom&&
      Array.isArray(answer.selected)&&answer.selected.length===1&&answer.selected[0]===approve,
      '未确认解除占用，本次未派发。')
    try{return await withInspection(reading=>attempt({...check,inspect:review.inspectToken,approval:review.token,reading}),signal)}
    catch(error){
      if(error instanceof WriterBlocked||error instanceof WriterReview)throw new Notice(changed)
      throw error
    }
  }finally{pending.delete(agent)}
}
