// Keep task identity separate from wording. Only an admitted list or an
// explicitly bound addition can form a checkpoint. Never use these for
// routing, acceptance, write access or accounting.
function lines(text){
  const points=[]
  let fence=false
  for(const line of text.split(/\r?\n/)){
    if(/^\s*(?:\x60{3}|~~~)/.test(line))fence=!fence
    if(fence)continue
    const m=/^\s*(?:[-*+]\s+|(?:[（(]?\d{1,3}[）)、.．](?!\d)|[一二三四五六七八九十]+、)\s*)(.+)/u.exec(line)
    if(m&&m[1].trim())points.push(m[1].trim())
  }
  if(points.length>=2)return points
  if(!text.includes('\n')&&!text.includes('\x60')&&text.includes('；')){
    const parts=text.split('；').map(s=>s.trim()).filter(Boolean)
    if(parts.length>=2)return parts
  }
  return []
}

export function summaryPoints(payload){
  if(payload.partial||payload.repair||payload.regression||payload.impact||payload.leaderPlan||
    payload.awaitingUser?.length||payload.results.some(r=>r.status!=='done'||r.partial||r.actions&&!r.actions.includes('accept')&&!r.decision||r.decision&&r.decision.action!=='accept'||
      r.checks?.some(c=>!c.passed)))return []
  const extras=(payload.followups||[]).filter(f=>f.kind==='note'||f.kind==='question')
  const parts=lines(payload.request)
  if(!parts.length&&!extras.length)return []
  const rows=(parts.length?parts:[payload.request]).map((title,index)=>({source:payload.anchor,part:parts.length?index:-1,title}))
  for(const f of extras)rows.push({source:f.source,part:-1,title:f.text||'查看追加资料'})
  return rows.map((p,i)=>({...p,n:i+1,title:p.title.replace(/^【追加\s*#[a-f0-9]+】\s*/u,'').slice(0,150)}))
}

// Look for an actual line of explanation under each numbered point. A
// missing line means "not located", never an inferred failed business test.
export function checkedPoints(refs,text){
  if(!Array.isArray(refs)||!refs.length||refs.some(r=>!r||typeof r.source!=='string'||!Number.isInteger(r.part)))return
  const seen=new Set()
  let fence=false
  for(const line of text.split(/\r?\n/)){
    if(/^\s*(?:\x60{3}|~~~)/.test(line))fence=!fence
    if(fence)continue
    const m=/^\s*(?:[-*]\s+)?(?:#{1,5}\s*)?(?:\*\*)?[（(【[]?(\d{1,4})[.)）．、:：】\]](?!\d)\s*(.+)$/u.exec(line)
    const body=m?.[2].replace(/[*_\s。！!]/g,'')
    if(body&&!/^(?:待补充|待处理|待核实|略|收到|已收到|好的|同上|[.。…-]+)$/u.test(body))seen.add(Number(m[1]))
  }
  return refs.map(({source,part},i)=>({source,part,n:i+1,found:seen.has(i+1)}))
}

export function gapsInTurn(events,index){
  const refs=events[index].data.source?.checkRefs
  if(!refs?.length)return []
  let text=''
  for(const e of events.slice(index+1)){
    if(e.type==='turn/end'||e.type==='turn/start'||e.type==='user/message')break
    if(e.type!=='assistant/message'||e.data.interrupted||e.data.message?.content?.some(b=>b.type==='tool-call'))continue
    const value=e.data.message?.content?.filter(b=>b.type==='text').map(b=>b.text).join('\n')
    if(value?.trim())text=value
  }
  return (checkedPoints(refs,text)||[]).filter(p=>!p.found).map(p=>p.n)
}

export function trackedPoints(prompt,answer,byKey){
  if(!answer?.summaryCheck||answer.edited||answer.deleted)return []
  const parts=lines(prompt.text)
  return answer.summaryCheck.flatMap(({source,part,n,found})=>{
    const message=byKey.get(source)
    if(!message?.mine||message.deleted||message.edited||source!==prompt.key&&
      (message.followup?.anchor!==prompt.key||message.followup.state!=='pending'))return []
    const title=part<0?message.text:parts[part]
    return [{source,n,found,title:(title||'查看追加资料').replace(/^【追加\s*#[a-f0-9]+】\s*/u,'')}]
  })
}
