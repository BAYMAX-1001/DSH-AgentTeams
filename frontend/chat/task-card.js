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
  const check=delivered&&!summaryFailed&&!failed&&projects.some(p=>p.summaryReview||p.summaryChoice)&&
    !projects.some(p=>['pending','sent'].includes(p.dispatchState))
  const complete=delivered&&finals.length>0&&!check&&!summaryFailed&&!failed&&
    !projects.some(p=>['pending','sent'].includes(p.dispatchState))
  const pos=complete?4:failed?2:!ready?1:!delivered?2:3
  return ['已委派','成员接单','执行与交付','负责人汇总'].map((title,i)=>{
    if(i===3&&check)return projects.some(p=>p.summaryAdopted)?
      {key:i,title:'已采用汇总',current:true,tone:'hold',label:'未验收'}:
      {key:i,title:'结论待核对',current:true,tone:'hold',label:'待负责人核对'}
    const tone=i<pos?'done':i>pos?'wait':failed||summaryFailed?'error':stopped||approval?'hold':'running'
    return {key:i,title,current:i===pos,tone,label:({done:'已完成',wait:'等待中',error:'需要处理',hold:approval?'待审批':'暂停',running:'进行中'})[tone]}
  })
}
function TaskBody78({sid,data,round,projects,workflow,finals=[],trails=new Map(),display}){
  const anchor=round.anchor
  const review=data.nativePlanReview
  const awaitingNative=review?.state==='asking'&&workflow?.id===review.id&&workflow?.version===review.version
  const steps=cardSteps78(data,projects,workflow,finals)
  const byId=id=>data.members.find(a=>a.id===id)
  const index=flowIndex75(data)
  const current=new Set(projects.map(p=>p.run))
  const history=round.projects.filter(p=>!current.has(p.run)&&trails.has(p.run))
  const pending=new Map(pendingResults86(teamRounds37(data),round,projects,finals).map(m=>[m.run,m.key]))
  const counts=new Map()
  for(const p of projects)counts.set(p.member,(counts.get(p.member)||0)+1)
  const note=round.extras62?.at(-1),f=note?.followup
  const directive=round.prompt.directive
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
      const receipt=projects.find(p=>p.receipt?.accepted)
      if(receipt)return change43(sid,data,{reveal:'accepted:'+receipt.run})
    }
    inspect()
  }
  const person=p=>{
    const actor=byId(p.member),name=p.name||actor?.name||'成员',monitor=p.execution?.monitor
    const done=p.status==='done'
    const work=p.execution?.task!==null&&p.workStatus?.run===p.run&&p.workStatus
    const latest=index.byRun.get(p.run)?.findLast(m=>m.kind==='progress'&&m.agent===p.member&&m.text?.trim()&&index.owners.get(m.key)===round)
    const visible=p.execution?.task!==null&&!done
    const snapshot=p.execution?.task!==null&&p.progress?.at(-1)
    const report=visible&&(snapshot||latest)
    const structured=snapshot&&(snapshot.steps?.length||snapshot.blocker)&&snapshot
    const working=['running','recovering'].includes(p.status)&&!p.receipt?.paused&&
      !['paused','stopping','replaced','stopped'].includes(p.receipt?.state)
    const activity=visible&&monitor?.activity
    const live=activity?.action&&working
    const focusText=working&&structured&&progressFocus101(structured)
    const step=working&&structured&&work?.milestone?.at===snapshot.time&&work?.milestone
    const achieved=step?.last&&'已完成 '+step.completed+'/'+step.total+' · '+step.last
    const last=live&&activity.recent?.at(-1)
    const now=Date.now(),since=live&&activity.since&&now-activity.since
    const silent=live&&!activity.notice&&activity.lastSignalAt&&now-activity.lastSignalAt
    const receipts=activity?.operations&&workerReceipts107(activity)
    const advice=live&&activity.notice?workerAdvice107(activity,now):
      visible&&['blocked','interrupted'].includes(p.status)&&p.receipt?.state!=='replaced'&&
        (p.receipt?.mayRecheckWrites&&!monitor?.checkpoint?.writes?.verified?
          '文件待核验。展开执行日志，选择「重新核验文件」。':monitor?.checkpoint?.next)
    const when=t=>t>0?new Date(t).toLocaleTimeString('zh-CN',{hour12:false}):''
    const progress=live?activity.headline||activity.action:
      visible&&p.status==='queued'&&p.execution?.upstream?.length&&!p.receipt?.paused?'等待依赖 · '+(p.execution.reason||'等待上游交付'):
      visible&&!activity&&(report?.text||monitor?.detail)
    const update=live&&(!step||!achieved||report?.blocker)&&(report?.text?'上次汇报 '+when(report.time)+' · '+roundExcerpt37(report.text):
      !receipts&&last?.label?({done:'已完成',failed:'未成功',denied:'未获授权'}[last.state]||'最近操作')+' · '+last.label+(last.count>1?' × '+last.count:''):'')
    const label=p.execution?.label||p.receipt?.label||statusName(p.status)
    const time=p.execution?.elapsedMs??p.receipt?.elapsedMs
    const rows=trails.get(p.run)||[]
    const showMail=p.execution?.task!==null&&!round.prompt.deleted
    const mail=showMail?(data.groupMail||[]).filter(m=>m.anchor===anchor&&
      (m.srcRun===p.run||!m.srcRun&&m.dstRun===p.run)):[]
    const issue=showMail&&(p.supportLimits?.[0]||mail.find(m=>m.issue)?.issue)
    const id=JSON.stringify([anchor,p.run,p.thread])
    const revealed=!!display.reveal&&rows.some(row=>row.props?.['data-group-message']===display.reveal)
    const open=revealed||!!display.openRuns?.has(id)
    const toggle=event=>{
      const button=!open&&event?.currentTarget
      const host=button&&button.closest('[data-conversation-content]')
      const port=host&&flowPort75(host)
      const top=port&&button.getBoundingClientRect().top
      const opened=display.openRuns??=new Set()
      if(open)opened.delete(id)
      else opened.add(id)
      change43(sid,data,revealed?{reveal:null}:{})
      // DSH can snap to the bottom on the resize caused by opening a trail.
      // Keep this button under the pointer, but never fight manual scrolling.
      if(port){
        const view=button.ownerDocument.defaultView
        const restore=()=>{
          if(!button.isConnected||button.getAttribute('aria-expanded')!=='true'||
            port.scrollHeight-port.clientHeight-port.scrollTop>1)return
          const delta=button.getBoundingClientRect().top-top
          if(delta< -1)port.scrollTop+=delta
        }
        view.requestAnimationFrame(()=>{restore();view.requestAnimationFrame(restore)})
      }
    }
    const task=p.execution?.task===null?'原要求已移除':p.execution?.task||p.title
    const goal=work?.goal?roundExcerpt37(work.goal):''
    const hint=goal?'目标 · '+goal:counts.get(p.member)>1&&task?roundExcerpt37(task):''
    const prior=working&&!structured?.steps?.length&&work?.previousAchievement
    const previous=prior&&'上次成员汇报已完成 · '+prior.title+' · '+when(prior.at)
    const proof=work?.evidence
    const evidence=proof&&'最近依据 · '+proof.label+(proof.at?' · '+when(proof.at):'')
    const blocker=work?.blocker&&!(focusText&&structured?.blocker)&&'阻塞 · '+work.blocker
    const next=work?.next&&'下一步 · '+work.next.owner+' · '+work.next.action
    const recovery=work?.recovery
    const state=p.status==='approval'?'待审批':p.receipt?.paused||p.receipt?.state==='paused'?'已暂停':
      live&&p.status==='running'?'执行中':label
    const meta=Number.isFinite(time)&&(live?'总计 ':'')+elapsed(time)
    const guidance=(!recovery||p.receipt?.mayRecheckWrites)&&advice
    const idle=silent>=30000&&elapsed(silent)+' 未收到新进展'
    const alert=blocker||issue&&'协作 · '+issue||guidance||idle
    const tone=alert||structured?.blocker&&working||['blocked','interrupted','failed','rejected','approval'].includes(p.status)?'attention':
      done?'done':working?'active':'idle'
    const current=progress&&progress!==state&&roundExcerpt37(progress)
    const activityText=live&&roundExcerpt37(progress)+(since>=1000?' · '+elapsed(since):'')
    const summary=alert||focusText||activityText||current||goal||hint
    // Keep the toggle stable. Expanded evidence belongs to the matching trail.
    const brief=alert?span('at78-quiet',alert):focusText||activityText?
      span('at78-live',focusText&&span('at101-focus',focusText),focusText&&activityText&&' · ',
        activityText&&span('at78-current',activityText)):current||summary&&span('at78-task',summary)
    return h('div',{key:id,className:'at78-member'},
      h('button',{type:'button',className:'at78-person at86-run','data-at78-run':p.run,'data-at86-run':p.run,
        'aria-expanded':open,'aria-label':[name,state,hint,achieved,previous,focusText,current,idle,evidence,blocker,next,issue,
          recovery?.outcome?.label,recovery?.completed,recovery?.check,recovery?.remaining,receipts,advice,open?'收起分工记录':'展开分工记录'].filter(Boolean).join(' · '),
        onClick:toggle},
        face(actor||{name},23),h('strong',{title:name},name),
        h('span',{className:'at78-status','data-tone':tone,title:state},state),
        h('span',{className:'at78-label',title:summary||undefined},brief),
        !open&&pending.has(p.run)&&h('span',{className:'at86-delivery','data-at86-result':pending.get(p.run)},'查看交付'),
        meta&&h('small',null,meta),glyph(open?'down':'chev')),
      open&&h('div',{className:'at58-events','data-at78-trail':p.run},
        box('at78-context',
          !done&&hint&&span('at78-task',hint),
          live&&activity.stage&&span('at78-task',activity.stage),
          achieved&&h('span',{className:'at129-achieved',title:achieved},'成员汇报 · '+achieved,
            step.at>0&&h('time',null,' · '+when(step.at))),
          previous&&span('at78-update',previous),
          alert&&focusText&&span('at101-focus',focusText),
          alert&&(activityText||current)&&span('at78-current',activityText||current),
          evidence&&span('at78-update',evidence),
          blocker&&span('at78-quiet',blocker),
          issue&&span('at78-quiet','协作 · '+issue),
          next&&span('at119-next',next),
          recovery&&span('at119-resume',
            recovery.outcome&&span('',recovery.outcome.label),
            span('',(recovery.outcome?'已核对 · ':'已完成 · ')+recovery.completed),
            span('','待核对 · '+recovery.check),
            span('',(recovery.allowed?'可继续':'暂缓')+' · '+recovery.remaining)),
          receipts&&span('at107-receipts',span('','工具回执 · '+receipts),
            activity.lastReceiptAt>0&&h('time',{title:format(activity.lastReceiptAt)},'更新于 '+when(activity.lastReceiptAt))),
          guidance&&span('at78-quiet',guidance),
          idle&&span('at78-quiet',idle),
          update&&span('at78-update',update)),
        p.required&&box('at9-subtle','必读资料 · '+p.required.read+'/'+p.required.total+' 已读'+
          (p.required.reason?' · '+p.required.reason:'')),
        p.baseline?.length>0&&box('at9-subtle','仓库基线 · '+p.baseline.map(b=>b.commit+(b.files?' · '+b.files+' 个路径':'')).join('、')),
        step&&achieved&&snapshot.text&&box('at9-subtle',snapshot.text),
        structured&&workerSteps101(structured,working),
        ...mail.map(m=>h('div',{key:m.mailId,className:'at9-plain','data-support-mail':m.mailId},
          m.from+' → '+m.to+' · '+(m.intent==='support'?'求助':'告知')+' · '+roundExcerpt37(m.text),
          m.answer&&m.answerSource?' → '+m.answerSource.name+'答复 · '+roundExcerpt37(m.answer):
          ' · '+(m.pending?'待答':m.label))),
        ...rows,!rows.length&&box('at9-subtle',task||'暂无分工记录'),
        (workflow||projects.length+history.length>1)&&h('button',{type:'button',className:'at9-link at78-flow',
          onClick:()=>focus(null,p)},glyph('branch'),'在任务进度中查看')))
  }
  return h(React.Fragment,null,
    steps.length>0&&h('div',{className:'at78-meter','data-direct':!workflow,'aria-label':workflow?'计划步骤':'委派进度',role:'group'},
      ...steps.map((step,i)=>h('button',{key:step.key,type:'button',className:'at78-stage','data-tone':step.tone,
        'data-track':!workflow,'aria-current':step.current?'step':undefined,'aria-label':step.title+' · '+step.label,
        title:step.title+' · '+step.label,onClick:()=>show(step)},
        span('at78-point',step.tone==='done'?glyph('check'):i+1),
        span('at78-long',Array.from(step.title).length>14?Array.from(step.title).slice(0,13).join('')+'…':step.title),
        !workflow&&span('at78-short',['委派','接单','执行','汇总'][i])))),
    (projects.length>0||history.length>0)&&box('at78-workers',...projects.map(person),
      history.length>0&&box('at78-history',span('at9-subtle','历史分工'),...history.map(person))),
    ...projects.filter(p=>p.summaryChoice&&p.summaryReview).map(p=>h('button',{key:p.run,type:'button',className:'at9-link at78-note',
      onClick:()=>requestAction143(sid,data,{run:p.run,summaryVersion:p.summaryChoice.version})},
      h('strong',null,'核对汇总'),span('at78-label',p.summaryGap),glyph('chev'))),
    directive&&h('button',{type:'button',className:'at9-link at78-note',onClick:()=>locate43(sid,data,directive.source)},
      h('strong',null,'当前要求'),span('at78-label',directive.label),glyph('chev')),
    note&&note.key!==directive?.source&&h('button',{type:'button',className:'at9-link at78-note',onClick:()=>locate43(sid,data,note.key)},
      h('strong',null,'第 '+round.extras62.length+' 次补充',receipt&&' · '+receipt),
      span('at78-label',roundExcerpt37(noteText||'')),glyph('chev')),
    ...projects.filter(p=>p.execution?.monitor&&p.execution.task!==null)
      .map(p=>h(RunAlert80,{sid,data,p,key:p.run})),
    box('at78-footer',
      h('button',{type:'button',onClick:inspect,className:'at9-link at78-details'},
        glyph('branch'),workflow?'查看全部计划':'查看详情'),
      !workflow&&round.prompt.issueCode&&topics79(sid,data).some(t=>t.key===anchor)&&
        h(Append62,{sid,data,item:round.prompt}),
      workflow?!awaitingNative&&btn('处理计划',()=>requestAction143(sid,data,{workflow:workflow.id}),'at9-link at143-open'):
        h(WorkControls,{sid,data,anchor,inline:true,key:anchor})),
    error&&box('at9-error at78-notice',error),
    !workflow&&h(DeliveryClose80,{sid,data,round}))
}
// Planned actions keep their own execution IDs. Never put these turns
// into mergedRows58, which hides duplicate ordinary acknowledgements.
function planRecoveryAlert(sid,data,w,standalone=false){
  if(w.state!=='active'||w.held||w.archived||w.focus?.notice==='已归档')return null
  const problems=w.tasks.filter(t=>recoverableQuality(t)||failedExecution(t))
  if(!problems.length)return null
  const t=problems[0],failed=failedExecution(t)
  return box('at143-check-alert',
    span('at9-fill',(standalone?roundExcerpt37(w.goal)+' · ':'')+'步骤 '+(t.stageId||t.id)+' · '+
      (failed?'执行未完成':t.quality.label)+(problems.length>1?'，共 '+problems.length+' 项待处理':'')),
    btn(failed?'处理失败步骤':'处理验收',()=>requestAction143(sid,data,{workflow:w.id}),'at9-action'))
}
function PlanCard78({sid,data,round,display,workflow:w,rows,trails}){
  const {anchor}=round
  const current=new Set(w.tasks.filter(t=>!t.supersededBy).map(t=>t.run).filter(Boolean))
  const projects=round.projects.filter(p=>current.has(p.run)&&p.workflow===w.id)
  const problem=w.tasks.some(t=>!t.supersededBy&&workflowState(t)[0]==='error')||
    projects.some(p=>p.receipt?.state==='unconfirmed')
  const active=projects.filter(p=>['queued','running','recovering'].includes(p.status))
  const status=w.snapshot?(w.focus?.notice==='已归档'?'已归档':
    w.snapshot.state==='pending'?w.snapshot.reason:w.snapshot.label):
    projects.some(p=>p.status==='approval')?'等待你的审批':w.held||(w.draft.length?'计划待确认':problem?'需要处理':
    w.focus?.following&&w.turns?.some(t=>t.decision&&t.phase===w.focus.phase)?'变更待确认':
    w.focus?.notice==='已归档'?'已归档':
    w.progress?.blocked?(w.progress.owner==='member'?'成员核对中':'负责人待核对'):
    w.focus?.ready&&!w.focus.accepted?'待验收':
    w.focus?.ready?(w.state==='done'&&!w.focus.returning&&!w.focus.next?.length?'待归档':'待推进'):
    w.state==='done'?'已完成':active.every(p=>p.status==='queued'||p.execution?.waiting)?'等待中':
    active.every(p=>p.status==='recovering')?'正在恢复':
    '执行中')
  const index=teamRounds37(data)
  const finals=round.answers58?.filter(m=>m.replyTo===anchor&&!m.deleted&&index.owners.get(m.key)===round)||[]
  return h('div',{className:'at9 at9-message at18-feed at58-turn notranslate','data-at43c-anchor':anchor,
    'aria-label':'本次分步计划'},
    h('div',{className:'at78-card at86-card','data-active':!['已完成','已归档','已终止'].includes(status)},
      box('at78-head',h('strong',null,roundExcerpt37(w.goal||round.prompt.text||'分步计划')),
        span('at9-role',status)),
      h(TaskBody78,{sid,data,round,projects,workflow:w,finals,trails,display}),
      planRecoveryAlert(sid,data,w)),
    stageResults101(sid,data,completedStages101(index,w)),
    ...projects.filter(runIssue86)
      .map(p=>h('button',{type:'button',key:p.run,className:'at9-link at86-issue','data-at86-issue':p.run,onClick:()=>openRun(sid,p)},
        (p.name||'成员')+' · '+runIssue86(p))),
    ...rows)
}
