// Render only host-confirmed assignments and replies. The user message
// or command receipt owns the anchor, so parallel turns cannot mix.
const noteStatus={queued:'已排队',sent:'已排队',delivered:'已送达',done:'已回应',cancelled:'已取消'}
// Build one index per immutable room snapshot. Only real prompts start a
// round. Delegations, progress, retries and late replies stay on their anchor.
const roundCache37=new WeakMap()
function teamRounds37(data){
  // Normal updates replace the snapshot. Also tolerate a host appending
  // receipts or replacing a collection before the next snapshot arrives.
  const cached=roundCache37.get(data)
  if(cached&&cached.group===data.group&&cached.messages===data.group.length&&
    cached.projects===data.projects&&cached.jobs===data.projects.length&&
    cached.workflows===data.workflows&&cached.plans===data.workflows?.length)return cached.index
  const rounds=new Map(),tails=new Map(),roster=new Map(data.members.map(a=>[a.id,a]))
  const messages=new Map(),runs=new Map(),owners=new Map()
  // A feed can exist without a prompt, e.g. a standalone workflow.
  // Keep it separate from round ownership and preserve the server order.
  const feeds=new Map(),plans=new Map()
  const feedFor=anchor=>{
    if(!feeds.has(anchor))feeds.set(anchor,{items:[],projects:[]})
    return feeds.get(anchor)
  }
  const add=(anchor,prompt)=>{
    if(!rounds.has(anchor))rounds.set(anchor,{anchor,prompt,people:new Map(),projects:[]})
    return rounds.get(anchor)
  }
  for(const p of data.projects)runs.set(p.run,runs.has(p.run)?null:p)
  for(const m of data.group){
    messages.set(m.key,messages.has(m.key)?null:m)
    if(m.anchor)feedFor(m.anchor).items.push(m)
    if(m.key?.startsWith('u:'))add(m.key,m)
    else if(m.mine&&m.kind==='user'&&m.run&&m.anchor==='r:'+m.run)add(m.anchor,m)
  }
  let user
  for(const m of data.group){
    if(m.key?.startsWith('u:'))user=rounds.get(m.key)
    else if(m.key?.startsWith('a:')){
      // An asynchronous answer may close a separate, notice-woken turn
      // after several newer questions. Never fold that turn into another.
      const origin=m.replyTo??m.originKey
      const owner=origin==null&&!data.bindingId?user:rounds.get(origin)
      if(!owner)continue
      if(!owner.answers58)owner.answers58=[]
      owner.answers58.push(m)
      owner.tail=m.key
      tails.set(m.key,owner)
      if(m.deleted||m.edited||m.replyTo)owner.protected=true
      if(m.replyTo&&!m.deleted&&m.text?.trim())owner.summary=m.key
    }
    const p=runs.get(m.run)
    const owner=tails.get(m.key)||rounds.get(m.key)||
      (p&&p.thread===m.thread&&(p.anchor||'r:'+p.run)===m.anchor&&rounds.get(m.anchor))
    if(owner&&messages.get(m.key)===m)owners.set(m.key,owner)
  }
  for(const p of data.projects){
    const anchor=p.anchor||'r:'+p.run
    feedFor(anchor).projects.push(p)
    const r=rounds.get(anchor)
    if(!r)continue
    r.projects.push(p)
    if(p.status!=='done'||p.waiting||p.quality?.status==='failed')r.protected=r.pending=true
    const reply=messages.get('m:'+p.receipt?.replySeq)
    if(!p.receipt?.accepted||p.receipt.state!=='done'||p.receipt.paused||!reply||reply.deleted||reply.agent!==p.member||
      reply.kind!=='reply'||reply.run!==p.run||owners.get(reply.key)!==r||!reply.text?.trim())r.pending=true
  }
  for(const w of data.workflows||[]){
    if(!plans.has(w.anchor))plans.set(w.anchor,w)
    const r=rounds.get(w.anchor)
    if(r&&(w.state!=='done'||w.draft?.length||w.held))r.protected=r.pending=true
  }
  for(const m of data.group){
    if(m.deleted||!m.agent||!m.text?.trim())continue
    const r=m.kind==='reply'?rounds.get(m.anchor):tails.get(m.key)
    if(!r||m.kind!=='reply'&&r.tail!==m.key)continue
    const a=roster.get(m.agent)
    r.people.set(m.agent,{id:m.agent,name:m.name||a?.name||'原成员',avatar:a?.avatar,text:m.text})
  }
  const old=new Set([...rounds.keys()].slice(0,-5))
  for(const r of rounds.values()){
    r.old=old.has(r.anchor)
    r.compact=r.old&&!r.protected&&r.people.size>0
    r.complete=!r.pending&&r.projects.length>0&&!r.prompt.deleted&&owners.get(r.prompt.key)===r
    // Only explicit server-owned delegations participate. Never match
    // on text, arrival order, or the last job assigned to a member.
    const dispatch=r.projects.find(p=>p.kind==='group'&&p.dispatchState&&!p.parent&&p.sender&&p.sender!==p.member&&
      p.anchor===r.anchor&&runs.get(p.run)===p)
    if(data.bindingId&&dispatch&&r.anchor.startsWith('u:')&&!r.prompt.deleted&&owners.get(r.anchor)===r&&
       !r.answers58?.some(m=>m.nativeAttachments)&&!plans.has(r.anchor)&&
       (dispatch.sender===data.leader||r.answers58?.some(m=>m.agent===dispatch.sender&&m.formerLeader))){
      r.dispatch58=dispatch
      r.answers58=(r.answers58||[]).filter(m=>!m.deleted&&m.text?.trim()&&owners.get(m.key)===r&&
        (m.agent===dispatch.sender||m.agent===data.leader)&&!m.media?.length)
    }
  }
  // The user's extra message still owns its real DSH turn. Link only
  // the filtered view, never move that answer into the original card.
  for(const r of rounds.values()){
    const origin=rounds.get(r.prompt.followup?.anchor)
    if(!origin||origin.prompt.deleted||origin===r||r.projects.length||r.prompt.deleted)continue
    r.parent62=origin.anchor
    ;(origin.extras62??=[]).push(r.prompt)
    owners.set(r.anchor,origin)
    for(const m of r.answers58||[])owners.set(m.key,origin)
  }
  const index={rounds,tails,owners,messages,runs,feeds,plans}
  roundCache37.set(data,{index,group:data.group,messages:data.group.length,projects:data.projects,
    jobs:data.projects.length,workflows:data.workflows,plans:data.workflows?.length})
  return index
}
function roundExcerpt37(text){
  const plain=text.slice(0,1200).replace(/!?\[([^\]]*)\]\([^)]+\)/g,'$1')
    .replace(/^[\s#>*+\x60-]+|\*\*|\x60+/g,'').replace(/\s+/g,' ').trim()
  const chars=Array.from(plain)
  return chars.slice(0,68).join('')+(chars.length>68?'…':'')||'查看回复'
}

export { teamRounds37, roundExcerpt37, noteStatus }
