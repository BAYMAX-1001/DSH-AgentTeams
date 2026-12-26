// Keep task identity separate from wording. Only an admitted list or an
// explicitly bound addition can form a checkpoint. Never use these for
// routing, acceptance, write access or accounting.
function* prose(text){
  let fence=''
  for(const line of text.split(/\r?\n/)){
    const marker=/^\s*(\x60{3,}|~{3,})/u.exec(line)?.[1]
    if(marker){
      if(!fence)fence=marker
      else if(marker.startsWith(fence)&&line.trim()===marker)fence=''
      continue
    }
    if(!fence&&!/^(?: {4}|\t)/.test(line))yield line
  }
}
const unpin=text=>(text||'').replace(/^【追加\s*#[a-f0-9]+】\s*/u,'')
function lines(text){
  const points=[]
  const bullet=/^\s*(?:[-*+]\s+|(?:[（(]?\d{1,3}[）)、.．](?!\d)|[一二三四五六七八九十]+、)\s*)(.+)/u
  for(const line of prose(text)){
    const m=bullet.exec(line)
    if(m&&m[1].trim())points.push(m[1].trim())
  }
  if(points.length>=2)return points
  if(!text.includes('\n')&&!text.includes('\x60')&&text.includes('；')){
    const parts=text.split('；').map(s=>s.trim()).filter(Boolean)
    if(parts.length>=2)return parts.map(s=>bullet.exec(s)?.[1]||s)
  }
  return []
}

// Keep each offset local to its source. A second list in an addendum
// must not reuse the first two titles from the original request.
export function requirementPoints({anchor,request,followups}){
  const rows=[]
  function include(source,text,required){
    text=unpin(text)
    const parts=lines(text)
    if(!parts.length&&!required)return
    for(const [i,title] of (parts.length?parts:[text||'查看追加资料']).entries())
      rows.push({source,part:parts.length?i:-1,title:title.slice(0,150),n:rows.length+1})
  }
  const extras=(followups||[]).filter(f=>f.kind==='note'||f.kind==='question')
  include(anchor,request,extras.length)
  for(const f of extras)include(f.source,f.text,true)
  return rows
}

export function summaryPoints(payload){
  if(payload.partial||payload.held||payload.repair||payload.regression||payload.impact||payload.leaderPlan?.stage==='review'||
    payload.followups?.some(f=>['hold','cancel'].includes(f.kind))||
    payload.awaitingUser?.length||payload.results.some(r=>r.status!=='done'||r.partial&&!r.compressed||r.actions&&!r.actions.includes('accept')&&!r.decision||r.decision&&r.decision.action!=='accept'||
      r.checks?.some(c=>!c.passed)))return []
  return requirementPoints(payload)
}

// Look for an actual line of explanation under each numbered point. A
// missing line means "not located", never an inferred failed business test.
export function checkedPoints(refs,text){
  if(!Array.isArray(refs)||!refs.length||refs.some(r=>!r||typeof r.source!=='string'||!Number.isInteger(r.part)))return
  const seen=new Set()
  const compact=s=>s?.replace(/[*_\s。！!？?]/gu,'')
  for(const line of prose(text)){
    const m=/^\s*(?:[-*]\s+)?(?:#{1,5}\s*)?(?:\*\*)?[（(【[]?(\d{1,4})[.)）．、:：】\]](?!\d)\s*(.+)$/u.exec(line)
    const n=Number(m?.[1]),ref=refs[n-1],body=compact(m?.[2])
    if(!body||!ref||body===compact(ref.title)||/[：:]$/u.test(body))continue
    if(!/(?:^|[：:])(?:待补充|待处理|待核实|待确认|稍后补充|后续补充|略|收到|已收到|好的|同上|tbd|todo|[.。…-]+)$/iu.test(body))seen.add(n)
  }
  return refs.map(({source,part},i)=>({source,part,n:i+1,found:seen.has(i+1)}))
}

// Rebuild titles from the admitted messages when checking an answer. Only
// source IDs and offsets are persisted in the outbox, never a second copy.
export function pointTitles(refs,inputs){
  const indexed=new Map()
  return refs?.map(({source,part})=>{
    const text=unpin(inputs.get(source))
    if(part>=0&&!indexed.has(source))indexed.set(source,lines(text))
    return {source,part,title:part<0?text:indexed.get(source)[part]}
  })
}

export function gapsInTurn(events,index){
  const refs=pointTitles(events[index].data.source?.checkRefs,new Map(events.slice(0,index)
    .filter(e=>e.type==='user/message'&&e.data.source?.kind==='user')
    .map(e=>['u:'+e.data.id,e.data.content?.filter(b=>b.type==='text').map(b=>b.text).join('\n')])))
  if(!refs?.length)return []
  let text=''
  for(const e of events.slice(index+1)){
    if(e.type==='turn/end'||e.type==='turn/start'||e.type==='user/message'&&['user','agentteams-group-result'].includes(e.data.source?.kind))break
    if(e.type!=='assistant/message'||e.data.interrupted||e.data.message?.content?.some(b=>b.type==='tool-call'))continue
    const value=e.data.message?.content?.filter(b=>b.type==='text').map(b=>b.text).join('\n')
    if(value?.trim())text=value
  }
  return (checkedPoints(refs,text)||[]).filter(p=>!p.found).map(p=>p.n)
}

export const activeQuestion=f=>f?.state==='started'&&f.kind==='repair'&&f.question
export function trackedPoints(prompt,answer,byKey){
  if(!answer?.summaryCheck||answer.edited||answer.deleted)return []
  const titles=pointTitles(answer.summaryCheck,new Map(answer.summaryCheck.map(({source})=>[source,byKey.get(source)?.text])))
  return answer.summaryCheck.flatMap(({source,n,found},i)=>{
    const message=byKey.get(source)
    if(!message?.mine||message.deleted||message.edited||source!==prompt.key&&
      (message.followup?.anchor!==prompt.key||message.followup.state!=='pending'&&!activeQuestion(message.followup)))return []
    return [{source,n,found,title:titles[i].title||'查看追加资料'}]
  })
}
