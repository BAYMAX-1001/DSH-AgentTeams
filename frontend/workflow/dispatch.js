// The message keeps its place in the conversation when it becomes a plan.
// Standalone plans have no original question and use their saved timestamp.
function planChains(data,projects,index=teamRounds37(data)){
  const overview=!index
  const anchors=overview&&new Set((data.workflows||[]).map(w=>w.anchor))
  const chains=(data.callChains||[]).filter(c=>!overview||anchors.has(c.key)).map(c=>({...c}))
  const byKey=new Map(chains.map(c=>[c.key,c]))
  for(const w of [...data.workflows||[],...overview?[]:data.archivedPlans||[]]){
    let c=byKey.get(w.anchor)
    if(!c){
      c={key:w.anchor,source:w.anchor,created:w.updated||0,nodes:[]}
      chains.push(c)
      byKey.set(w.anchor,c)
    }
    c.workflow=w
  }
  if(overview)return chains.sort((a,b)=>(b.workflow.updated||0)-(a.workflow.updated||0))
  for(const c of chains){
    if(c.workflow||!data.groupDelegate)continue
    c.sources=c.nodes.map(n=>projects.get(n.run)).filter(p=>p&&p.status==='done'&&!p.workflow&&!p.plan&&
      !p.receipt?.nextRun&&!p.receipt?.previousRun&&!p.execution?.leaderReview?.nextRun&&
      (!p.quality||p.quality.status==='passed')&&
      (p.kind==='group'&&p.dispatchState==='done'&&!p.parent&&p.anchor===c.key||
        p.kind==='mention'&&c.key==='r:'+p.run))
  }
  let number=0
  for(const r of index.rounds.values()){
    if(r.prompt.deleted||index.messages.get(r.prompt.key)!==r.prompt||r.prompt.automation)continue
    const existing=byKey.get(r.anchor)
    const chain=existing||{key:r.anchor,source:r.prompt.key,nodes:[]}
    if(!existing)chains.push(chain)
    chain.created=r.prompt.time??chain.created
    if(chain.workflow)continue
    chain.turn=++number
    const valid=m=>!m.deleted&&index.owners.get(m.key)===r&&m.text?.trim()
    chain.answer=r.answers58?.findLast(valid)||index.feeds.get(r.anchor)?.items.findLast(m=>m.kind==='reply'&&valid(m))
  }
  return chains.sort((a,b)=>(b.created||0)-(a.created||0))
}
