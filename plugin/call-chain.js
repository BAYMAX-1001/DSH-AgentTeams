// A call belongs to one visible request in one team session. The server's
// creation order guarantees that only earlier, admitted runs can be parents.
// Deferred steps can precede a retry of their dependency in storage order.
// Only this server-admitted plan can resolve such a dependency out of order.
// Keep this separate from the chat anchor: a user handoff is a new chat
// message even when its execution continues an existing branch.
export function callChains(projects,group,leader,references=[]){
  const messages=new Map(group.map(m=>[m.key,m]))
  const inputs=new Map(group.filter(m=>m.run&&m.kind==='user').map(m=>[m.run,m.key]))
  const refs=new Map(references.map(r=>[r.run,r]))
  const planned=new Map(projects.filter(p=>p.plan&&p.kind==='mention').map(p=>[p.run,p]))
  const prior=new Map(),chains=new Map()
  for(const p of projects){
    if(!['group','mention'].includes(p.kind)||prior.has(p.run))continue
    let parent,source,via='mention',captain=false,plan,parents
    const previous=prior.get(p.receipt?.previousRun)
    if(previous){
      parent=previous
      via=p.receipt.op||refs.get(p.run)?.kind||'retry'
    }else if(p.workflow&&p.kind==='mention'&&(p.anchor==='w:'+p.workflow||p.anchor?.startsWith('u:')&&p.sender===leader||
      p.anchor?.startsWith('r:')&&chains.has(p.anchor))){
      // A dependency is not a call. The workflow view renders these edges
      // separately from the actual initiating user or leader.
      plan=p.anchor
      if(p.sender===leader){source=p.anchor;captain=true;via='dispatch'}
    }else if(p.plan&&p.kind==='mention'&&(p.plan==='r:'+p.run||chains.has(p.plan))){
      plan=p.plan
      parents=(p.parents||[]).filter(id=>{
        const row=planned.get(id)
        return row?.plan===plan&&row.stage===p.stage-1
      })
      via=parents.length?'relay':'parallel'
    }else if(p.kind==='group'){
      const caller=prior.get(p.parent)
      if(caller&&caller.actor===p.sender&&caller.anchor===p.anchor){
        parent=caller
        via='delegate'
      }else if(!p.parent&&p.sender===leader&&p.anchor?.startsWith('u:')){
        source=p.anchor
        via='dispatch'
        captain=true
      }else via='detached'
    }else{
      const ref=refs.get(p.run),origin=messages.get(ref?.source)
      if(origin){
        parent=prior.get(origin.run)
        if(!parent&&/^[ua]:/.test(origin.key))source=origin.key
        via=ref.kind
      }
    }
    const key=parent?.chain.key||plan||source||'r:'+p.run
    let chain=chains.get(key)
    if(!chain){
      chain={key,source:source||inputs.get(p.run),captain:false,created:p.created,nodes:[]}
      chains.set(key,chain)
    }
    if(captain)chain.captain=true
    chain.nodes.push({run:p.run,parent:parent?.run||parents?.[0]||null,via,...(parents?{parents,stage:p.stage}:{})})
    prior.set(p.run,{chain,run:p.run,actor:p.member,anchor:p.anchor||'r:'+p.run})
    // The most recently extended branch rises to the front. Siblings retain
    // dispatch order regardless of which worker finishes first.
    chains.delete(key)
    chains.set(key,chain)
  }
  return Array.from(chains.values()).reverse()
}

export function attachCalls(db,data,runs){
  const now=Date.now()
  // Read actual work clocks in one pass without loading tools or model output.
  for(const row of db.all(`SELECT w.run,w.started,w.ended,w.tokens,w.error,s.state,s.attempt
    FROM team_session_runs r JOIN stages s ON r.run=s.run AND r.member=s.agent
    JOIN work_times w ON s.run=w.run AND s.slot=w.slot AND s.request=w.request AND s.agent=w.agent
    WHERE r.session=? AND r.team=? ORDER BY s.seq`,data.sessionId,data.team)){
    const p=runs.get(row.run)
    if(!p)continue
    const end=row.ended??(p.status==='running'?now:p.updated)
    const tokens=row.ended==null&&row.tokens===0?null:row.tokens
    p.stats={elapsedMs:Math.max(0,end-row.started),tokens,error:row.error,attempt:row.attempt,state:row.state}
  }
  const references=db.all('SELECT run,source,kind FROM group_references WHERE session=?',data.sessionId)
  data.callChains=callChains(data.projects,data.group,data.leader,references)
}
