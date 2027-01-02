function runMenu(p,expanded,toggle){
  if(!p||!(p.receipt?.actions?.length||p.quality||p.status==='approval'||p.compact?.allowed||p.execution?.leaderReview||p.execution?.followupOf))return null
  const label=expanded?'收起管理':'管理分工'
  return h('button',{type:'button',className:'at9-link at37-actions','aria-label':label+' · '+(p.name||'成员'),
    'aria-expanded':expanded,onClick:toggle},label)
}
const phaseOf=t=>t.phase||t.stageId||t.id
// A plan version also changes when editing a draft. Only executions can
// start a round, and an action reused by a later round keeps its own run.
const phaseRound=list=>list.some(t=>t.run||t.versions?.length)?
  list.reduce((n,t)=>Math.max(n,t.phaseRound||0,t.round||(t.run?1:0)),0):0
function runTarget(tasks,run){
  if(!run)return null
  const t=tasks.find(t=>t.run===run||t.versions?.some(v=>v.run===run))
  if(!t)return null
  const round=t.versions?.find(v=>v.run===run)?.round||(t.run===run?t.round:0)
  return {phase:phaseOf(t),node:t.id,round,run}
}
function groupPhases(tasks){
  const stages=new Map()
  for(const t of tasks){
    const key=phaseOf(t)
    if(!stages.has(key))stages.set(key,[])
    stages.get(key).push(t)
  }
  return stages
}
function phaseStatus(states){
  return ['error','running','hold','draft','wait'].find(key=>states.some(s=>s[0]===key))||'done'
}
function executionState140(plan,t,p){
  const state=workflowState(t,p,plan.draft.includes(t))
  if(plan.snapshot&&!t.supersededBy){
    const todo=plan.snapshot.todos?.find(item=>item.node===t.id&&item.run===t.run)
    if(todo?.kind==='attention'&&state[0]!=='error')return ['error','需核对']
    if(todo?.kind==='input')return ['hold','待补充']
  }
  if(state[0]!=='done'||!t.run||!plan.progress?.blocked)return state
  return plan.progress.issues.some(x=>x.run===t.run)?['wait','交付待核对']:state
}
// A folded row needs only state totals. Skip graph layout, receipt aggregation
// and the per-phase scan of all previous iterations.
function progressStates(plan,projects){
  const states=[]
  for(const list of groupPhases(plan.tasks).values()){
    const values=list.map(t=>executionState140(plan,t,projects.get(t.run)))
    states.push(list.length===1?values[0][0]:phaseStatus(values))
  }
  return states
}
function planGraphs(tasks,plan,who,projectOf){
  const stages=groupPhases(tasks),ids=new Map(tasks.map(t=>[t.id,t]))
  const ended=['done','stopped'].includes(plan?.snapshot?.state)
  const inputs=new Map((plan?.inputs||[]).map(i=>[i.id,i]))
  const phase=id=>ids.has(id)?phaseOf(ids.get(id)):inputs.get(id)?.phase||id
  const state=t=>executionState140(plan,t,projectOf(t,t.run))
  const linkedCounts=new Map()
  for(const {phase} of plan?.turns||[])linkedCounts.set(phase,(linkedCounts.get(phase)||0)+1)
  const totals=Array.from(stages,([id,list])=>{
    const states=list.map(state)
    const done=states.filter(s=>s[0]==='done'||s[0]==='review').length
    const key=phaseStatus(states)
    const gate=plan.snapshot?.todos?.find(v=>v.phase===id&&!v.node)
    const gateLabel=gate&&({review:'待验收',advance:'待推进',decision:'待确认',archive:'待归档'})[gate.kind]
    const displayState=gateLabel?['hold',gateLabel]:list.length===1?states[0]:
      [key,({error:'需处理',running:'执行中',hold:'待处理',draft:'待确认',wait:'等待中',done:'已完成'})[key]]
    const after=[...new Set(list.flatMap(t=>t.after.map(phase)).filter(k=>k!==id))]
    const title=list.find(t=>t.phaseTitle)?.phaseTitle||list[0].task
    const current=!ended&&list.find((t,i)=>states[i][0]==='running')
    const round=phaseRound(list),totalRounds=round+(linkedCounts.get(id)||0)
    const count=totalRounds?'共 '+totalRounds+' 轮':plan.archived?'未执行':'尚未开始'
    const base={id,after,task:title,displayState,current:!!current,phaseRound:round,totalRounds}
    if(list.length===1)return {...list[0],...base,sourceNode:list[0].id,name:count+' · '+who(list[0].member),duty:'',activity:current&&current.task!==title?'当前 · '+current.task:''}
    const receipts=list.map(t=>projectOf(t,t.run)?.receipt)
    const starts=receipts.map(r=>r?.started).filter(x=>x>0)
    const receipt={started:starts.length?Math.min(...starts):null,
      ended:receipts.every(r=>r?.ended>0)?Math.max(...receipts.map(r=>r.ended)):null}
    return {...base,name:count+' · '+done+' / '+list.length+' 项 · '+[...new Set(list.map(t=>who(t.member)))].join('、'),
      activity:current?'当前 · '+list.filter(t=>state(t)[0]==='running').map(t=>t.duty||t.task).join('、'):'',
      aggregate:{receipt,steps:list},status:key}
  })
  function diagram(id){
    const group=stages.get(id)||[],local=[],edges=new Set(),gates=new Map()
    for(const t of group)if(t.acceptance?.length)gates.set(t.id,':check:'+t.id)
    const output=[]
    for(const t of group){
      const after=t.after.map(parent=>{
        if(phase(parent)===id&&ids.has(parent))return gates.get(parent)||parent
        const k=':from:'+phase(parent)
        const src=totals.find(n=>n.id===phase(parent))
        if(!edges.has(k))local.push({id:k,boundary:true,caption:'前置 · '+phase(parent),after:[],name:'依赖步骤',
          task:src?.task||inputs.get(parent)?.title||parent,displayState:src?.displayState||['wait','历史依赖']})
        edges.add(k)
        return k
      })
      const reused=t.round>0&&t.round<t.phaseRound
      local.push({...t,after,displayState:state(t),...reused?{activity:'沿用第 '+t.round+' 轮的执行结果'}:{}})
      if(gates.has(t.id)){
        const tone=state(t)[0]
        local.push({id:gates.get(t.id),after:[t.id],boundary:true,caption:'验收 · '+t.id,
          task:t.acceptance.join('、'),name:t.acceptance.length+' 项标准',displayState:
            tone==='done'?['done','已通过']:tone==='review'?['review','转复审']:tone==='error'?['error','需核对']:['wait','待验收']})
      }
      if(!group.some(n=>n.after.includes(t.id)))output.push(gates.get(t.id)||t.id)
    }
    const total=totals.find(t=>t.id===id)
    const next=totals.filter(t=>t.after.includes(id)).map(t=>t.id)
    local.push({id:':out',boundary:true,caption:'步骤 '+id,after:output,task:total.task,
      name:next.length?'交付至 '+next.join('、'):'分工汇合',displayState:total.displayState[0]==='done'?['done','已完成']:
        total.displayState[0]==='error'?['error','需处理']:total.displayState[0]==='hold'?total.displayState:['wait','待汇合']})
    return local
  }
  // Pick an active branch deterministically. For completed plans the last
  // sink is the handoff, even when steps aren't stored in topological order.
  const active=totals.find(t=>t.id===(plan.snapshot?.phase||plan.focus?.phase))||totals.find(t=>t.current)||totals.find(t=>['hold','error'].includes(t.displayState[0]))||
    totals.find(t=>t.displayState[0]==='wait'&&t.after.every(id=>totals.some(p=>p.id===id&&['done','review'].includes(p.displayState[0]))))
  if(!ended&&active&&plan?.tasks?.length)active.current=true
  const live=!ended&&active||totals.findLast(t=>t.phaseRound&&!totals.some(next=>next.after.includes(t.id)&&next.phaseRound))||totals.at(-1)
  return {stages,totals,diagram,live}
}
// Keep the host message key stable when a user adds an earlier turn.
// Execution round IDs are intentionally unchanged for replay and deep links.
function phaseTimeline(data,w,phase,current,prior){
  const links=w?.turns?.filter(link=>link.phase===phase)||[]
  const native=[current,...prior]
  if(!links.length)return native.map(f=>({...f,number:f.round}))
  const starts=new Map(w.phaseTimes?.filter(t=>t.phase===phase).map(t=>[t.round,t.created]))
  // A stage can own thousands of later Q&A turns. Index exact host keys
  // once per projection, preserving feed order even when a late reply has
  // both an origin and a replyTo. A removed prompt never produces a frame.
  const sources=new Set(links.map(link=>link.source))
  const messages=new Map(),requests=new Map(),answers=new Map()
  const add=(key,m)=>{
    if(!sources.has(key))return
    if(!answers.has(key))answers.set(key,[])
    answers.get(key).push(m)
  }
  for(const m of data.group){
    if(sources.has(m.key))messages.set(m.key,m)
    if(m.kind==='user')requests.set(m.run,m)
    if(!m.deleted&&!m.mine&&!m.run){
      add(m.originKey,m)
      if(m.replyTo!==m.originKey)add(m.replyTo,m)
    }
  }
  const children=new Map(),chains=new Map(),halted=new Set(),byRound=new Map()
  for(const w of data.workflows||[])if(!children.has(w.anchor))children.set(w.anchor,w)
  for(const c of data.callChains||[])if(!chains.has(c.key))chains.set(c.key,c.nodes)
  for(const c of data.workControls||[])if(c.mode==='halt')halted.add(c.anchor)
  for(const f of native)if(!byRound.has(f.round))byRound.set(f.round,f)
  const projects=new Map(data.projects.map(p=>[p.run,p]))
  const records=Array.from({length:current.round},(_,i)=>{
    const f=byRound.get(i+1)
    return {...f,round:i+1,created:starts.get(i+1)||f?.created||0}
  })
  for(const link of links){
    const source=link.source,question=messages.get(source)
    if(!question||question.deleted)continue
    const child=children.get(source)
    const steps=child?[...child.tasks,...child.draft]:[]
    const calls=chains.get(source)||[]
    const runs=new Set(calls.map(n=>n.run).filter(run=>projects.has(run)))
    const tasks=steps.length?steps:calls.filter(n=>runs.has(n.run)).map(n=>{
      const p=projects.get(n.run),m=requests.get(n.run)
      const hidden=m?.deleted||p.execution?.task===null
      return {id:n.run,run:n.run,member:p.member,name:p.name,status:p.status,quality:p.quality,hidden,
        task:hidden?'此消息已移除':p.execution?.task||p.todo||m?.text||p.title||'成员分工',
        after:(n.parents?.length?n.parents:[n.parent]).filter(id=>runs.has(id))}
    })
    const replies=answers.get(source)||[]
    const title=question.text
    const stopped=child?.held==='本次工作已停止'||halted.has(source)
    records.push({...link,child,tasks,question,title,replies,stopped,created:question.time||link.created})
  }
  // Legacy turns lack an execution marker. Preserve their timestamp order.
  // A recorded user event always follows the execution it observed and
  // precedes the next run, even across equal timestamps or clock resets.
  const times=records.filter(f=>!f.source)
  const order=f=>{
    if(!f.source)return 2*f.round
    const run=f.executionRound??times.findLast(t=>t.created<=f.created)?.round??0
    return 2*run+1
  }
  const sorted=records.sort((a,b)=>order(a)-order(b)||
    (a.position!=null&&b.position!=null?a.position-b.position:a.created-b.created))
  const timeline=sorted.map((f,i)=>({...f,number:i+1})).reverse().filter(f=>f.tasks)
  if(!current.round)timeline.push({...current,number:0})
  return timeline
}
function stepReviewText(w,items,who,report,formatReply=text=>text){
  const {phase,stage}=w.focus
  const quote=text=>'> '+String(text).replace(/\r?\n/g,'\n> ')
  const lines=['# 步骤验收单 · '+phase+' · '+stage,'计划版本 '+w.version,quote(w.goal),'## 分工与验收条件']
  for(const t of w.tasks.filter(t=>phaseOf(t)===phase)){
    lines.push('### '+t.id+' · '+who(t.member)+' · '+workflowState(t)[1],quote(t.task))
    if(t.duty)lines.push(quote(t.duty))
    if(t.acceptance?.length)lines.push(t.acceptance.map(a=>'- '+a).join('\n'))
    else lines.push('按任务要求核对交付。')
  }
  if(report){
    lines.push('## 阶段资料与代码关联',report.partial?'仅展示最近 200 条引用。':'共 '+report.items.length+' 条引用。')
    for(const x of report.items)lines.push(quote([x.node,x.source,x.name,x.version,x.status==='current'?x.read?'已读':x.provided?'已提供':'仅定位':
      x.status==='changed'?'已变为 '+x.current:'不可用',x.downstream?.length?'核对下游分工 '+x.downstream.join('、'):''].filter(Boolean).join(' · ')))
    for(const e of report.edges)lines.push(quote(e.from+' → '+e.to+' · '+e.kind+' · '+e.confidence))
  }
  for(const c of w.focus.changes||[]){
    lines.push('## 用户变更 #'+c.seq+' · '+c.from,quote(c.note),'登记时涉及 '+c.impact.join('、'))
    if(c.deliverable)lines.push('预期交付物',quote(c.deliverable))
    if(c.condition)lines.push('补充验收条件',quote(c.condition))
  }
  for(const item of w.focus.changeImpact||[]){
    if(item.evidence)lines.push(quote('变更 #'+item.seq+' · '+item.id+' · '+(item.state==='kept'?'核对后沿用':'待核对')+' · '+item.evidence))
  }
  lines.push('## 补充与公开回复')
  if(!items.length)lines.push('暂无公开记录。')
  for(const m of items){
    lines.push('### '+(m.mine?'我的补充':m.name||'成员')+(m.time?' · '+format(m.time):''),quote(formatReply(messageText(m))))
    if(m.media?.length)lines.push('附件 · '+m.media.map(f=>f.name).join('、'))
  }
  return lines.join('\n\n')+'\n'
}
