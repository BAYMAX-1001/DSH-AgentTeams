function cardSteps78(data,projects,workflow,finals){
  if(workflow){
    const {totals}=planGraphs([...workflow.tasks,...workflow.draft],workflow,
      id=>data.members.find(a=>a.id===id)?.name||'成员',
      (t,run)=>run&&projects.find(p=>p.run===run&&p.workflow===workflow.id&&p.node===t.id))
    return totals.map(t=>({key:t.id,title:t.task||t.id,tone:t.displayState[0],label:t.displayState[1],
      current:!!t.current,focus:{view:'step',workflow:workflow.id,phase:t.id}}))
  }
  // A direct delegation has milestones, not an inferred four-step
  // development plan. Use only the actual receipt and leader reply.
  const ready=projects.every(p=>p.receipt?.accepted||p.status==='done')
  const delivered=projects.every(p=>p.status==='done'&&p.receipt?.state==='done')
  const stopped=projects.some(p=>p.receipt?.paused||['paused','stopped'].includes(p.receipt?.state))
  const approval=projects.some(p=>p.status==='approval')
  const failed=projects.some(p=>['failed','blocked','rejected','cancelled','interrupted'].includes(p.status)||p.quality?.status==='failed')
  const summaryFailed=projects.some(p=>p.dispatchState==='failed')
  const complete=delivered&&finals.length>0&&!summaryFailed&&!failed&&
    !projects.some(p=>['pending','sent'].includes(p.dispatchState))
  const pos=complete?4:failed?2:!ready?1:!delivered?2:3
  return ['已委派','成员接单','执行与交付','负责人汇总'].map((title,i)=>{
    const tone=i<pos?'done':i>pos?'wait':failed||summaryFailed?'error':stopped||approval?'hold':'running'
    return {key:i,title,current:i===pos,tone,label:({done:'已完成',wait:'等待中',error:'需要处理',hold:approval?'待审批':'暂停',running:'进行中'})[tone]}
  })
}
function TaskBody78({sid,data,round,projects,workflow,finals=[],expanded,active,display}){
  const anchor=round.anchor
  // Keep the diagnostic view handy on a live warning. Routine progress
  // needs only the current milestone and the work still in flight.
  const warning=projects.some(p=>['warning','danger'].includes(p.execution?.monitor?.level))
  const full=expanded||display.mode!=='brief'&&active&&warning&&display.folds.get(anchor)!==true
  const steps=full||active?cardSteps78(data,projects,workflow,finals):[]
  const current=steps.find(t=>t.current)||steps.find(t=>!['done','wait'].includes(t.tone))
  const byId=id=>data.members.find(a=>a.id===id)
  const index=(active||full)&&flowIndex75(data)
  const note=round.extras62?.at(-1),f=note?.followup
  const receipt=f&&(f.state==='cancelled'?'已撤销':f.state==='held'?'已暂停':noteStatus[f.note]||f.label)
  const prefix='【追加 #'+round.prompt.issueCode+'】'
  const noteText=note?.text?.startsWith(prefix)?note.text.slice(prefix.length).trimStart():note?.text
  const [error,report]=useState('')
  const focus=(target,p)=>{
    const live=activeFlow75(sid,data)
    if(!live||workflow&&!live.workflows?.some(w=>w.id===workflow.id&&w.anchor===anchor)||
        p&&!live.projects.some(v=>v.run===p.run&&v.thread===p.thread&&v.anchor===anchor)){
      report('任务已更新，请重新选择。');return
    }
    report('')
    if(p){
      const w=flowIndex75(live)
      const chain=w.chains.get(p.run),plan=w.tasks.get(p.run)
      if(!chain&&!plan)return openRun(sid,p)
      target={...plan,anchor:chain?.key||anchor,view:'node',run:p.run}
    }
    openPanel(sid,{focusFlow:{...target,team:live.team,bindingId:live.bindingId,nonce:newMessageId()}})
  }
  const inspect=()=>workflow?focus({view:'plan',workflow:workflow.id}):
    focus(null,projects.find(p=>p.status!=='done')||projects.at(-1))
  const show=step=>{
    if(step.focus)return focus(step.focus)
    if(step.key===3&&finals.length)return locate43(sid,data,finals.at(-1).key)
    if(step.key<2){
      const order=step.key===0&&index.byRun.get(round.dispatch58?.run)?.find(m=>m.kind==='user'&&index.owners.get(m.key)===round)
      if(order)return locate43(sid,data,order.key)
      display.folds.set(anchor,false);change43(sid,data,{reveal:null});return
    }
    inspect()
  }
  const person=(p,i)=>{
    const actor=byId(p.member),name=p.name||actor?.name||'成员',monitor=p.execution?.monitor
    const done=p.status==='done'
    const latest=index.byRun.get(p.run)?.findLast(m=>m.kind==='progress'&&m.agent===p.member&&m.text?.trim()&&index.owners.get(m.key)===round)
    const progress=p.execution?.task!==null&&!done&&(latest?.text||p.progress?.at(-1)?.text||monitor?.detail)
    const label=p.receipt?.label||p.execution?.label||statusName(p.status)
    const description=progress||label
    const time=p.execution?.elapsedMs??p.receipt?.elapsedMs
    if(!full){
      const task=p.execution?.task===null?'原要求已移除':p.execution?.task||p.title
      const parallel=projects.length>1
      const identity=parallel?(i+1)+' · '+name:name
      const state=p.status==='approval'?'待审批':p.receipt?.paused||p.receipt?.state==='paused'?'已暂停':label
      const title=[identity,parallel&&task&&roundExcerpt37(task),state,progress&&roundExcerpt37(progress)].filter(Boolean).join(' · ')
      return h('button',{type:'button',key:p.run,className:'at9-link at86-run','data-at86-run':p.run,
        title,'aria-label':title+'，查看分工详情',onClick:()=>focus(null,p)},
        parallel&&h('strong',null,identity),
        span('at9-ell',roundExcerpt37(parallel&&task||progress||state||'查看分工')),
        (parallel||progress)&&span('at86-state',state))
    }
    const meta=[progress&&description!==label&&label,Number.isFinite(time)&&elapsed(time)].filter(Boolean).join(' · ')
    return h('button',{key:p.run,type:'button',className:'at78-person at86-run','data-at78-run':p.run,'data-at86-run':p.run,
      'aria-label':name+' · '+description+'，查看分工详情',onClick:()=>focus(null,p)},
      face(actor||{name},23),h('strong',null,name),span('at78-label',roundExcerpt37(description)),
      meta&&h('small',null,meta),glyph('chev'))
  }
  return h(React.Fragment,null,
    active&&!full&&h('div',{className:'at86-progress',role:'group','aria-label':'当前执行进度'},
      steps.length>0&&box('at86-line',...steps.map(t=>h('span',{key:t.key,'data-tone':t.tone,
        title:t.title+' · '+t.label,'aria-hidden':true}))),
      current&&h('div',{className:'at86-current'},
        h('strong',null,roundExcerpt37(current.title)),span('',current.label),
        workflow&&span('','已完成 '+steps.filter(t=>t.tone==='done').length+' / '+steps.length+' 步')),
      ...projects.map((p,i)=>p.status!=='done'&&person(p,i))),
    full&&steps.length>0&&h('div',{className:'at78-meter','data-direct':!workflow,'aria-label':workflow?'计划步骤':'委派进度',role:'group'},
      ...steps.map((step,i)=>h('button',{key:step.key,type:'button',className:'at78-stage','data-tone':step.tone,
        'data-track':!workflow,'aria-current':step.current?'step':undefined,'aria-label':step.title+' · '+step.label,
        title:step.title+' · '+step.label,onClick:()=>show(step)},
        span('at78-point',step.tone==='done'?glyph('check'):i+1),
        span('at78-long',Array.from(step.title).length>14?Array.from(step.title).slice(0,13).join('')+'…':step.title),
        !workflow&&span('at78-short',['委派','接单','执行','汇总'][i])))),
    full&&projects.length>0&&box('at78-workers',...projects.map(person)),
    note&&h('button',{type:'button',className:'at9-link at78-note',onClick:()=>locate43(sid,data,note.key)},
      h('strong',null,'第 '+round.extras62.length+' 次补充',receipt&&' · '+receipt),
      span('at78-label',roundExcerpt37(noteText||'')),glyph('chev')),
    ...projects.filter(p=>p.execution?.monitor&&p.execution.task!==null)
      .map(p=>h(RunAlert80,{sid,data,p,key:p.run})),
    (active||expanded||workflow)&&box('at78-footer',
      h('button',{type:'button',onClick:inspect,className:'at9-link at78-details'},
        glyph('branch'),workflow?(workflow.draft.length?'查看并确认计划':'查看全部计划'):'查看详情'),
      full&&!expanded&&btn('收起进度',()=>{display.folds.set(anchor,true);change43(sid,data,{reveal:null})},'at9-link at78-fold'),
      !workflow&&round.prompt.issueCode&&topics79(sid,data).some(t=>t.key===anchor)&&
        h(Append62,{sid,data,item:round.prompt}),
      h(WorkControls,{sid,data,anchor,inline:true,key:anchor})),
    error&&box('at9-error at78-notice',error),
    !workflow&&h(DeliveryClose80,{sid,data,round}))
}
// Planned actions keep their own execution IDs. Never put these turns
// into mergedRows58, which hides duplicate ordinary acknowledgements.
function PlanCard78({sid,data,round,display,workflow:w,rows}){
  const {anchor}=round
  const open=display.folds.get(anchor)===false
  const current=new Set(w.tasks.filter(t=>!t.supersededBy).map(t=>t.run).filter(Boolean))
  const projects=round.projects.filter(p=>current.has(p.run)&&p.workflow===w.id)
  const problem=w.tasks.some(t=>!t.supersededBy&&workflowState(t)[0]==='error')
  const status=projects.some(p=>p.status==='approval')?'等待你的审批':w.held||(w.draft.length?'计划待确认':problem?'需要处理':
    w.focus?.ready&&!w.focus.accepted?'待验收':w.state==='done'?'已完成':
    '执行中')
  const toggle=()=>{display.folds.set(anchor,open);change43(sid,data,{reveal:null})}
  const keep=new Set()
  // Never bury an independent instruction, file, leader message, or
  // recovery action in the folded trail, including in older plans.
  const index=teamRounds37(data)
  for(const m of index.feeds.get(anchor)?.items||[])if(!m.deleted&&(
    m.mine||m.kind==='intervention'||m.kind==='reply'&&(m.agent===data.leader||m.isLeader||m.media?.length)
  ))keep.add(m.key)
  return h('div',{className:'at9 at9-message at18-feed at58-turn notranslate','data-at43c-anchor':anchor,
    'aria-label':'本次分步计划'},
    h('div',{className:'at78-card at86-card','data-expanded':open,'data-active':status!=='已完成'},
      box('at78-head',h('strong',null,roundExcerpt37(w.goal||round.prompt.text||'分步计划')),
        span('at9-role',status),h('button',{type:'button',className:'at9-link',
          'aria-expanded':open,onClick:toggle},open?'收起过程':'展开查看')),
      h(TaskBody78,{sid,data,round,projects,workflow:w,expanded:open,active:status!=='已完成',display})),
    ...projects.filter(runIssue86)
      .map(p=>h('button',{type:'button',key:p.run,className:'at9-link at86-issue','data-at86-issue':p.run,onClick:()=>openRun(sid,p)},
        (p.name||'成员')+' · '+runIssue86(p))),
    !open&&resultLinks86(sid,data,pendingResults86(index,round,projects,round.answers58?.filter(m=>
      m.replyTo===anchor&&!m.deleted&&index.owners.get(m.key)===round)||[]).filter(m=>!keep.has(m.key))),
    open?box('at58-events',...rows):rows.filter(r=>r.key==='summary59'||keep.has(r.props?.['data-group-message'])))
}
