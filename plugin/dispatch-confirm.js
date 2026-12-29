import {createHash,randomUUID} from 'node:crypto'
import {need,Notice} from './notice.js'
import {dispatchReasons} from './dispatch-reason.js'

// Approval belongs to the live DSH execution, never to a model-supplied
// call id, a pasted answer, or a tool result in an old session.
const choices=new WeakMap(),queues=new WeakMap(),denied=new WeakMap()
const once='仅允许本次',session='本会话默认允许',reject='拒绝本次'
const expired='本次授权确认已失效，原问题或团队已变化。请在主会话核对。'
export const dispatchTool=exec=>exec.name==='group_mention'||exec.name==='group_plan'&&
  ['draft','use','append','edit'].includes(exec.arguments?.op)
function key(scope,exec,revision=scope.snap.sessionGrantRevision??0){
  const {sid,binding,anchor,snap,actor,userText}=scope
  return createHash('sha256').update(JSON.stringify([sid,binding,anchor,userText,actor.id,snap.id,snap.revision,
    revision,snap.agents.map(a=>[a.id,a.enabled,a.revision]),exec.name,exec.callId,exec.arguments])).digest('hex')
}
function valid(group,scope,exec){
  const {snap,actor,sid,anchor,binding}=scope
  need(!exec.signal.aborted&&!group.room.closing&&!group.dispatch?.stopped&&group.ctx.agents.get(sid)===exec.agent&&
    !scope.parent&&!scope.notice&&scope.direct&&actor.id===snap.leader&&actor.enabled&&actor.policy!=='none'&&
    group.workflow.replay.unchanged(sid,anchor)&&group.current(sid,binding).team===snap.id,expired)
}
const plain=v=>String(v??'').replace(/[\r\n\t\u202a-\u202e\u2066-\u2069]/g,' ').replace(/[\\\x60*_[\]{}<>#!|~]/g,'\\$&')
async function preview(group,scope,exec){
  const plan=exec.name==='group_plan',args=exec.arguments
  const lines=[]
  if(plan){
    lines.push(plain(args.goal||'调整已有计划'),'多步计划需要持续调度，仍按原计划规则执行。')
    for(const t of Array.isArray(args.tasks)?args.tasks:[])lines.push(plain(t?.member)+' · '+plain(t?.task))
  }else{
    for(const t of await group.previewAssignments(scope,exec)){
      lines.push('**'+plain(t.member.name)+'** · '+plain(t.text))
      if(t.writeScopes.length)lines.push('预计写入范围 · '+plain(t.writeScopes))
      if(t.spec.acceptance.length)lines.push('验收要求 · '+plain(t.spec.acceptance))
      if(t.source||t.image)lines.push('包含附件或图片')
    }
  }
  lines.push('仅限本团队成员，保留交付审批和 DSH 工具权限。')
  const detail=lines.join('\n\n')
  need(detail.length<=32000,'派单内容过长，请拆分为更小的任务。')
  return detail
}
// Hold the head through DSH's own approval and the reservation transaction.
// Releasing it at host.ask() would expose an uncommitted grant to the next call.
export function expireDispatch(agent){
  queues.get(agent)?.stop.abort()
}
function enqueue(group,exec,turn,stamp){
  const {agent}=exec
  need(!choices.has(exec),dispatchReasons.pending)
  let queue=queues.get(agent)
  if(queue&&(queue.turn!==turn||queue.group!==group)){
    queue.stop.abort()
    queue=null
  }
  if(!queue){
    queue={turn,group,agent,stop:new AbortController(),pending:new Map()}
    queues.set(agent,queue)
  }
  const {pending}=queue
  need(!pending.has(stamp),dispatchReasons.pending)
  const signal=AbortSignal.any([exec.signal,queue.stop.signal,group.room.flow?.health?.shutdown?.signal].filter(Boolean))
  const ready=Promise.withResolvers(),stopped=Promise.withResolvers()
  const release=()=>{
    if(pending.get(stamp)!==ready)return
    signal.removeEventListener('abort',abort)
    const first=pending.keys().next().value===stamp
    pending.delete(stamp)
    if(!pending.size){
      if(queues.get(agent)===queue)queues.delete(agent)
    }else if(first)pending.values().next().value.resolve()
  }
  const abort=()=>{stopped.resolve();release()}
  pending.set(stamp,ready)
  if(pending.size===1)ready.resolve()
  if(signal.aborted)abort()
  else signal.addEventListener('abort',abort,{once:true})
  const wait=async promise=>{
    const value=await Promise.race([promise,stopped.promise])
    need(!signal.aborted,exec.signal.aborted?dispatchReasons.cancelled:expired)
    return value
  }
  return {queue,signal,release,wait,ready:ready.promise}
}
export async function askDispatch(group,exec,scope,host){
  const {agent}=exec
  valid(group,scope,exec)
  const {sid,binding,anchor,snap,actor}=scope
  const turn=JSON.stringify([sid,binding,anchor,snap.id,actor.id,snap.revision,actor.revision])
  const plan=exec.name==='group_plan',original=key(scope,exec)
  const {queue,signal,release,wait,ready}=enqueue(group,exec,turn,original)
  const current=()=>{
    need(!signal.aborted,exec.signal.aborted?dispatchReasons.cancelled:expired)
    need(exec.agent===agent,expired)
    const live=group.scope(agent)
    valid(group,live,exec)
    return live
  }
  try{
    await wait(ready)
    const prior=denied.get(agent)
    if(prior?.turn===turn)throw new Notice(prior.reason)
    const live=current()
    // Only the revision committed by this queue may change while waiting.
    // Never copy the preceding tool's choice or bypass the regular guards.
    const stamp=key(live,exec)
    if(stamp!==original)need(queue.grant!=null&&live.actor.sessionGrant&&live.snap.sessionGrantRevision===queue.grant&&
      original===key(live,exec,snap.sessionGrantRevision??0),expired)
    const detail=await wait(preview(group,live,exec))
    need(stamp===key(current(),exec),expired)
    if(stamp!==original){
      choices.set(exec,{stamp,signal,release,queue})
      return
    }
    const id='dispatch-'+randomUUID()
    const options=[...(plan?[]:[{label:once,description:'仅限这批分工。'}]),
      {label:session,description:'后续普通委派免询问，可撤销。'},
      {label:reject,description:'不派单，保持当前权限。'}]
    let reply
    try{
      reply=await wait(host.ask({agent,signal,questions:[{id,header:'委派授权',question:plan?
        '默认委派已关闭，允许本会话安排计划吗？':'默认委派已关闭，允许负责人派单吗？',detail,options}]}))
    }catch(error){
      if(!signal.aborted&&!['ASK_CANCELLED','ASK_ABORTED','ASK_SKIPPED'].includes(error?.code))throw new Notice(dispatchReasons.unavailable)
    }
    need(stamp===key(current(),exec),expired)
    const answer=reply?.answers?.[0]
    const pick=Array.isArray(reply?.answers)&&reply.answers.length===1&&answer?.id===id&&!answer.custom&&Array.isArray(answer.selected)&&
      answer.selected.length===1&&answer.selected[0]
    if(pick!==session&&(plan||pick!==once)){
      const reason=pick===reject?dispatchReasons.refused:dispatchReasons.cancelled
      denied.set(agent,{turn,reason})
      throw new Notice(reason)
    }
    choices.set(exec,{stamp,signal,release,queue,decision:{remember:pick===session}})
  }catch(error){release();throw error}
}
export function dispatchChoice(group,exec,scope){
  const choice=choices.get(exec)
  if(!choice)return
  valid(group,scope,exec)
  need(!choice.signal.aborted&&choice.queue.group===group&&choice.queue.agent===exec.agent&&
    choice.stamp===key(scope,exec)&&(choice.decision||scope.actor.sessionGrant),expired)
  return choice.decision
}
export const hasDispatchChoice=exec=>choices.has(exec)
export function grantCommitted(exec,scope){
  const choice=choices.get(exec)
  if(!choice?.decision?.remember)return
  choice.decision=undefined
  try{
    const {sid,binding,snap,actor}=scope
    const grant=choice.queue.group.db.sessionGrant(sid,binding,snap,actor)
    if(grant?.enabled){
      choice.queue.grant=grant.revision
      choice.stamp=key(scope,exec,grant.revision)
    }
  }catch{/* A failed refresh must not turn a committed dispatch into a retry. */}
}
export function forgetChoice(exec){
  choices.get(exec)?.release()
  choices.delete(exec)
}
// A one-off approval is part of the original run's receipt. A forwarded,
// retried or replacement job may copy the receipt but cannot inherit it.
export const onceKey=(run,sid,binding,snap)=>[run,sid,binding,snap.id,snap.revision,snap.leader,
  snap.agents.find(a=>a.id===snap.leader)?.revision,snap.sessionGrantRevision??0]
export function approvedRun(db,task,binding,snap){
  const row=db.get('SELECT leader FROM group_receipt_grants WHERE run=?',task.run)
  return !!row&&JSON.stringify(JSON.parse(row.leader).once)===JSON.stringify(onceKey(task.run,task.parentSession,binding,snap))
}
