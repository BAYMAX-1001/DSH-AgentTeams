// A handoff can continue an existing chain from a new chat turn. Keep
// the two identities separate, and join historical runs by ID only.
const flowCache75=new WeakMap()
function flowIndex75(data){
  if(flowCache75.has(data))return flowCache75.get(data)
  const index=teamRounds37(data),chains=new Map(),messages=new Map(),tasks=new Map()
  for(const c of data.callChains||[])for(const n of c.nodes)chains.set(n.run,c)
  for(const m of data.group){
    if(!m.run||m.deleted||index.messages.get(m.key)!==m)continue
    const p=index.runs.get(m.run)
    if(!p||p.thread!==m.thread||(p.anchor||'r:'+p.run)!==m.anchor)continue
    if(!messages.has(m.run))messages.set(m.run,[])
    messages.get(m.run).push(m)
  }
  for(const w of data.workflows||[])for(const t of w.tasks||[]){
    for(const v of [...(t.versions||[]),t])if(v.run){
      const p=index.runs.get(v.run)
      if(!p||p.workflow!==w.id||p.node!==t.id||p.anchor!==w.anchor)continue
      tasks.set(v.run,{workflow:w.id,phase:t.phase||t.stageId||t.id,node:t.id,round:v.round})
    }
  }
  const result={...index,chains,byRun:messages,tasks}
  flowCache75.set(data,result)
  return result
}
function flowLinks75(sid,data,item){
  if(!scope43(sid,data)||!item||item.deleted)return []
  const index=flowIndex75(data)
  const accepted=item.kind==='accepted',job=accepted&&index.runs.get(item.run)
  if(accepted?(!job?.receipt?.accepted||job.thread!==item.thread||job.member!==item.agent):index.messages.get(item.key)!==item)return []
  const owner=index.owners.get(item.key)
  const anchor=owner?.anchor||item.anchor
  const candidates=new Set()
  const shared=item.mine&&item.kind==='user'&&index.runs.get(item.run)?.plan===anchor&&item.key===owner?.prompt.key
  if(item.run&&!shared){
    if(accepted||index.byRun.get(item.run)?.includes(item))candidates.add(item.run)
  }else if(anchor){
    const next=item.followup?.nextRun||index.messages.get(item.originKey)?.followup?.nextRun
    if(next){
      if(index.runs.get(next)?.anchor===anchor)candidates.add(next)
    }else if(item.replySources?.length){
      for(const key of item.replySources){
        const m=index.messages.get(key)
        if(m?.kind==='reply'&&m.anchor===anchor&&index.byRun.get(m.run)?.includes(m))candidates.add(m.run)
      }
    }else{
      for(const p of owner?.projects||[])candidates.add(p.run)
      for(const c of data.callChains||[])if(c.source===item.key)for(const n of c.nodes)candidates.add(n.run)
    }
  }
  const nodes=[],steps=new Map(),plans=new Set()
  if(!item.run)for(const w of data.workflows||[])if(w.id&&w.anchor===anchor)plans.add(w.id)
  for(const run of candidates){
    const p=index.runs.get(run),t=index.tasks.get(run),c=index.chains.get(run)
    if(!p||p.workflow&&!t||data.callChains&&!c&&!t)continue
    const target={...t,run,anchor:c?.key||p.anchor||'r:'+run}
    const actor=p.name||data.members.find(m=>m.id===p.member)?.name||'成员'
    const label=[actor,t?.phase,t?.round&&'第 '+t.round+' 轮',p.execution?.task===null?'':(p.todo||p.title||p.execution?.task)?.slice(0,28)].filter(Boolean).join(' · ')
    nodes.push({label,focus:{...target,view:'node'}})
    if(t){
      plans.add(t.workflow)
      const key=JSON.stringify([t.workflow,t.phase,t.round])
      if(!steps.has(key))steps.set(key,{label:t.phase+(t.round?' · 第 '+t.round+' 轮':''),focus:{...target,view:'step'}})
    }
  }
  const links=[]
  for(const [title,entries] of [['查看执行节点',nodes],['查看所属步骤',[...steps.values()]]]){
    entries.forEach(({label,focus},i)=>links.push({focus,label:entries.length===1?title:title+' '+(i+1)+' · '+label}))
  }
  for(const workflow of plans)links.push({label:'查看完整计划',focus:{view:'plan',workflow,anchor}})
  return links
}
function activeFlow75(sid,data){
  const live=latest(sid)
  if(scope43(sid,data)&&scope43(sid,live)===scope43(sid,data)&&ctx.sessions.binding(sid)&&
     (!right||right.mounted.getSnapshot()===sid))return live
}
