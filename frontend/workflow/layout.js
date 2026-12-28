// Traverse the declared DAG in both directions separately. A sibling
// sharing a parent or a co-input of a later join is not on this path.
function workflowRelations(tasks,selected){
  const nodes=new Map(tasks.map(t=>[t.id,{upstream:t.after,downstream:[]}]))
  const relations=new Map()
  if(!nodes.has(selected))return relations
  for(const t of tasks)for(const id of t.after)nodes.get(id)?.downstream.push(t.id)
  relations.set(selected,{side:'selected',depth:0,label:'已选'})
  for(const side of ['upstream','downstream']){
    const queue=[selected]
    for(const id of queue)for(const next of nodes.get(id)[side]){
      if(!nodes.has(next)||relations.has(next))continue
      const depth=relations.get(id).depth+1
      relations.set(next,{side,depth,label:(depth>1?'间接':'')+(side==='upstream'?'上游':'下游')})
      queue.push(next)
    }
  }
  for(const id of nodes.keys())if(!relations.has(id))relations.set(id,{side:'other',label:'无关'})
  return relations
}
// One lane per source for edges spanning intermediate columns. Route through
// those lanes instead of drawing across an unrelated step or adding fake jobs.
function workflowLayout(tasks,width,wide){
  const {levels,missing}=taskLayers(tasks.map(t=>({...t,slot:t.id,depends:t.after})))
  const nodes=levels.flat(),edges=[],lanes=levels.map(()=>new Map())
  for(const to of nodes)for(const from of to.parents){
    const path=[from]
    for(let i=from.level;i<to.level-1;i++){
      if(!lanes[i].has(from)){
        const lane={level:i+1,parents:[path.at(-1)]}
        lanes[i].set(from,lane);levels[i].push(lane)
      }
      path.push(lanes[i].get(from))
    }
    edges.push({from,to,path:[...path,to]})
  }
  const depth=levels.length,compact=wide&&depth>=6
  const pad=compact?22:wide?32:10,gap=compact?38:wide?60:26
  const parallel=Math.max(1,...levels.map(l=>l.length))
  // In narrow panels turn the entire layout, including the join lanes,
  // so that task, status and assignee never collapse to an ID-only dot.
  const vertical=!wide&&depth>1&&width<depth*151+2*pad+(depth-1)*gap&&parallel<=depth
  const across=vertical?parallel:depth
  const w=compact?194:wide?226:Math.min(226,Math.max(148,Math.floor((width-2*pad-(vertical?14:gap)*(across-1))/across)))
  const h=wide?140:112,along=vertical?h:w,cross=vertical?w:h,pitch=cross+(wide?34:14)
  const height=(parallel-1)*pitch+cross+2*pad
  const total=depth*(along+gap)-gap+2*pad
  for(const [i,layer] of levels.entries()){
    // Keep the order of parallel branches stable across status updates.
    const center=e=>e.parents.reduce((v,p)=>v+p.y,0)/(e.parents.length||1)
    if(i)layer.sort((a,b)=>center(a)-center(b))
    const spacing=Math.min(1.5*pitch,(height-2*pad+pitch-cross)/layer.length)
    for(const [j,e] of layer.entries()){
      e.x=pad+i*(along+gap)
      e.y=Math.round((height-cross)/2+(j-(layer.length-1)/2)*spacing)
    }
  }
  // Separate the incoming arrowheads at joins, including the last leg
  // of a long edge that has been routed through a free lane.
  for(const node of nodes){
    const input=edges.filter(e=>e.to===node).sort((a,b)=>a.path.at(-2).y-b.path.at(-2).y)
    const step=Math.min(wide?30:12,(cross-12)/Math.max(1,input.length-1))
    input.forEach((edge,i)=>{edge.end=node.y+cross/2+step*(i-(input.length-1)/2)})
  }
  const point=(x,y)=>vertical?y+' '+x:x+' '+y
  for(const edge of edges){
    let x=edge.from.x+along,y=edge.from.y+cross/2,d='M'+point(x,y)
    for(const p of edge.path.slice(1)){
      const end=p.x-(p===edge.to?3:0),mid=(x+end)/2
      d+=' C'+point(mid,y)
      y=p===edge.to?edge.end:p.y+cross/2
      d+=' '+point(mid,y)+' '+point(end,y)
      x=p.x+along
      if(p!==edge.to)d+=(vertical?' V':' H')+x
    }
    edge.d=d
    edge.arrow='M'+point(edge.to.x-2,edge.end)+(vertical?' l-3.5 -6 h7Z':' l-6 -3.5 v7Z')
  }
  if(vertical)for(const e of nodes)[e.x,e.y]=[e.y,e.x]
  return {nodes,edges,missing,width:vertical?height:total,height:vertical?total:height,w,h}
}
function workflowState(t,p,draft){
  if(t.displayState)return t.displayState
  if(draft)return ['draft','待确认']
  if(t.supersededBy)return ['review','已转复审']
  if(t.status==='done'){
    if(p?.receipt?.state==='unconfirmed')return ['error','交付待核对']
    if(p?.execution?.leaderReview?.action==='ask'&&!p.execution.leaderReview.answered&&!p.execution.leaderReview.nextRun)return ['hold','等待你确认']
    if(t.reason)return ['error','待核对']
    if(t.quality&&t.quality.status!=='passed')return ['error',t.quality.status==='failed'?'验收失败':'待复验']
    return ['done','已完成']
  }
  const r=p?.receipt
  if(t.status==='approval'||['paused','stopping'].includes(r?.state))return ['hold',r?.label||statusName(t.status)]
  if(t.status==='running'&&p?.execution?.waiting)return ['wait',p.execution.label]
  if(['running','recovering'].includes(t.status))return ['running',r?.label||statusName(t.status)]
  if(['queued','pending'].includes(t.status))return ['wait',r?.label||'等待中']
  return ['error',r?.label||statusName(t.status)]
}
// Replay only the recorded boundaries of the current runs. Missing receipts
// don't imply an execution, and a scrub never sends a scheduler command.
function recoverableQuality(t){
  return t.run&&!t.supersededBy&&t.status==='done'&&t.quality?.version>0&&
    ['pending','failed','stale'].includes(t.quality.status)
}
function failedExecution(t){
  return t.run&&t.thread&&!t.supersededBy&&['blocked','interrupted','failed'].includes(t.status)
}
function workflowTimes(rows){
  const times=new Set()
  for(const row of rows){
    const r=row.project?.receipt
    if(!(Number.isFinite(r?.started)&&r.started>0))continue
    row.start=r.started;times.add(row.start)
    if(Number.isFinite(r.ended)&&r.ended>=row.start&&['done','blocked','cancelled','rejected','interrupted','failed'].includes(row.t.status)){
      row.end=r.ended;times.add(row.end)
    }
  }
  return [...times].sort((a,b)=>a-b)
}
