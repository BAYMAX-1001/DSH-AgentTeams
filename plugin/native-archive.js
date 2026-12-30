import {randomUUID} from 'node:crypto'
import {field,need} from './store.js'
import {confirmDelivery} from './delivery-close.js'

// A user question belongs to one live root. Never turn model text or a
// caller-supplied label into an approval. The existing commands own all writes.
const active=new WeakSet()
const stale='这项交付已变化，请查看最新进度。'
const later='稍后处理',details='查看详情'
function target(data,p){
  need(data?.canPost&&data.active&&!data.archived&&!data.denied&&data.team===p.team&&
    data.bindingId===p.bindingId&&data.leader===p.leader&&data.sessionId===p.session,stale)
  if(p.kind==='plan'){
    const w=data.workflows?.find(w=>w.id===p.id)
    const f=w?.focus,todos=w?.snapshot?.todos
    need(w&&w.state==='done'&&!w.archived&&!w.held&&!w.draft.length&&!w.policy?.unknown&&!w.progress?.blocked&&
      w.version===p.version&&f?.following&&f.accepted&&!f.returning&&!f.next?.length&&!f.notice&&
      f.phase===p.phase&&f.revision===p.revision&&f.stamp===p.stamp&&!data.inboxArchive?.[w.anchor]?.archived&&
      todos?.length===1&&todos[0].kind==='archive'&&todos[0].actions?.includes('finishStep'),stale)
    return {title:w.goal,label:'完成并归档',reason:'已验收，要归档吗？'}
  }
  const m=data.group?.find(m=>m.key===p.anchor&&m.mine&&!m.deleted)
  const ack=m?.delivery80
  need(p.kind==='delivery'&&ack&&!ack.closed&&ack.version===p.version&&ack.revision===p.revision&&
    !data.inboxArchive?.[m.key]?.archived,stale)
  const missing=ack.documents?.missing?.length
  // Automatic deliveries never arrive here. The remaining ones have an
  // unresolved check or were explicitly reopened by the user.
  return {title:m.text,label:'确认并归档',check:true,reason:missing?'还有文件待补交，建议先核对。':
    ack.tests?.some(t=>!t.matched)?'测试版本待核对。':'请先核对交付。'}
}

export async function archiveAdvice(room,p,signal){
  const {ctx,group}=room,sid=field(p.session,128),agent=ctx.agents?.get(sid)
  let host
  try{host=ctx.get?.('userQuestions')}catch{}
  if(!agent||!host?.ask)return {choice:'unavailable'}
  if(active.has(agent)||agent.status==='running')return {choice:'busy'}
  const check=async()=>{
    const data=await room.sessionInfo(sid)
    signal?.throwIfAborted()
    need(!room.closing&&ctx.agents.get(sid)===agent&&agent.status!=='running',stale)
    return target(data,p)
  }
  active.add(agent)
  try{
    const {title,label,reason,check:first}=await check()
    const id='archive-'+randomUUID()
    const titleChars=Array.from(String(title||'').replace(/\s+/gu,' ').trim())
    const short=titleChars.length>16?titleChars.slice(0,15).join('')+'…':titleChars.join('')
    const finish=first?label:label+'（推荐）',view=first?details+'（推荐）':details
    const options=(first?[view,finish,later]:[finish,view,later]).map(label=>({label}))
    let reply
    try{
      reply=await host.ask({agent,signal,questions:[{id,header:'归档建议',question:
        (short?'「'+short+'」':'')+reason+' 可直接回复负责人。',options}]})
    }catch(e){
      return {choice:signal?.aborted||['ASK_CANCELLED','ASK_ABORTED','ASK_SKIPPED'].includes(e?.code)?'later':'unavailable'}
    }
    const a=reply?.answers?.[0]
    if(reply?.answers?.length!==1||a?.id!==id||!Array.isArray(a.selected))return {choice:'later'}
    const scope={session:sid,team:p.team,bindingId:p.bindingId}
    if(a.custom!=null&&a.custom!==''){
      if(typeof a.custom!=='string'||!a.custom.trim()||a.selected.length)return {choice:'later'}
      // Send a single normal user turn to the current leader. In particular,
      // do not parse @mentions, choose a worker or infer consent from prose.
      const text=a.custom.trim()
      try{
        await check()
        const route=group.current(sid,p.bindingId),snap=room.db.snapshot(p.team)
        const actor=snap.agents.find(a=>a.id===snap.leader)
        need(route.team===snap.id&&actor?.id===p.leader&&text.length<=16000,stale)
        const feedback='关于'+(p.kind==='plan'?'这项计划':'这次交付')+'，我的意见是\n'+text
        await room.sessions.postLeader(sid,route,snap,actor,{requestId:id},feedback,{},{signal})
        return {choice:'sent'}
      }catch{return {choice:'unsent',text}}
    }
    if(a.selected.length!==1)return {choice:'later'}
    // The web client strips the recommendation suffix on submit. Other
    // native clients may echo the offered label verbatim.
    if(a.selected[0]===view||a.selected[0]===details)return {choice:'details'}
    if(a.selected[0]!==finish&&a.selected[0]!==label)return {choice:'later'}
    await check()
    const body={...scope,version:p.version,revision:p.revision,confirmed:true}
    if(p.kind==='plan'){
      const result=await group.workflow.act({...body,id:p.id,op:'finishStep',phase:p.phase,stamp:p.stamp},undefined,signal)
      if(result.state!=='done')return {choice:'changed'}
    }else await confirmDelivery(group,{...body,op:'close',anchor:p.anchor})
    return {choice:'closed'}
  }finally{active.delete(agent)}
}
