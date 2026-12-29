// Use the live DSH question channel only for a fresh proposal. The model
// cannot supply an approval label, request id, plan version or callback.
const pending=new WeakMap()
const approve='确认并启动'
const plain=value=>String(value??'').replace(/[\r\n\t]+/g,' ').replace(/[\\`*_[\]{}<>#!|~]/g,'\\$&')
function describe(w,snap){
  const names=new Map(snap.agents.map(a=>[a.id,a.name]))
  const lines=['# '+plain(w.goal),w.draft.length+' 项分工 · '+(w.policy.stepwise?'逐步验收':'按依赖推进')+
    (snap.approval?' · 按团队规则审批':'')]
  const advice=w.recommendation
  if(advice)lines.push('推荐'+(advice.action==='confirm'?'启动':'调整分工')+' · '+plain(advice.reason))
  for(const t of w.draft){
    lines.push('## '+plain(t.id)+' · '+plain(names.get(t.member)||'可用成员'),plain(t.task))
    if(t.duty)lines.push('个人分工 · '+plain(t.duty))
    if(t.after.length)lines.push('前置步骤 · '+t.after.map(plain).join('、'))
    if(t.writeScopes?.length)lines.push('写入范围 · '+t.writeScopes.map(plain).join('、'))
    for(const goal of t.acceptance)lines.push('- '+plain(goal))
  }
  return lines.join('\n\n')
}
export function nativeReviewState(ctx,data){
  const agent=ctx.agents?.get?.(data.sessionId)
  const record=pending.get(agent)
  // The sidebar only fetches a draft count, never the plan text.
  if(record&&record.team===data.team&&record.binding===data.bindingId&&
    data.workflows?.some(w=>w.id===record.id&&w.version===record.version&&
      (Array.isArray(w.draft)?w.draft.length:w.draft>0))){
    const {id,version,state}=record
    return {id,version,state}
  }
}

export async function reviewProposal(workflow,agent,scope,result,signal){
  const {ctx}=workflow.room
  const {sid,binding,snap,anchor}=scope
  if(result.state!=='draft'||ctx.agents?.get(sid)!==agent||pending.get(agent)?.state==='asking')return
  let host
  try{host=ctx.get?.('userQuestions')}catch{return}
  if(!host?.ask)return
  const {id,version}=result,w=workflow.read(id)
  if(!w||w.session!==sid||w.binding!==binding||w.team!==snap.id||w.anchor!==anchor||
    w.version!==version||!w.draft.length||w.tasks.length||!w.policy||w.policy.unknown||
    w.autoRepair||workflow.hold(w)||signal.aborted)return
  const detail=describe(w,snap)
  if(detail.length>32000)return // never request an approval of a truncated plan
  const record={id,version,team:snap.id,binding,state:'asking'}
  const question='plan-'+id+'-'+version
  pending.set(agent,record)
  try{
    let reply
    try{
      reply=await host.ask({agent,signal,questions:[{id:question,question:'确认并启动多步计划？',
        header:'确认计划',detail,intent:{kind:'plan-review',approve},
        options:[{label:approve,description:w.recommendation?.action==='confirm'?'推荐 · '+w.recommendation.reason:
          '按已保存的计划和团队权限启动。'},{label:'继续讨论'}]}]})
    }catch(error){
      if(error?.code!=='ASK_CANCELLED')return
    }
    const a=reply?.answers?.[0]
    if(reply?.answers?.length!==1||a?.id!==question||a.custom||!Array.isArray(a.selected)||
      a.selected.length!==1||a.selected[0]!==approve){
      record.state='deferred'
      return {...result,notice:'草案保留，未派发。请等待用户继续讨论或从主会话处理，不要重复提问或派单。'}
    }
    signal.throwIfAborted()
    if(ctx.agents.get(sid)!==agent||workflow.room.closing||workflow.group.scope(agent).anchor!==anchor)return
    // Same verified user action as the existing main-chat button. Do not
    // synthesize a user message, change team permissions or retry on error.
    const started=await workflow.act({session:sid,team:snap.id,bindingId:binding,id,version,
      confirmed:true,op:'confirm'},undefined,signal)
    return {...started,notice:'用户已在主会话确认，计划按原规则推进。不得重复派单或代替用户验收。'}
  }finally{
    if(record.state!=='deferred'&&pending.get(agent)===record)pending.delete(agent)
  }
}
