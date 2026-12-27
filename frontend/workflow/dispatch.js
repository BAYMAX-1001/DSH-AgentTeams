function planChains(data,projects,progress=data.dispatchPolicy?.progress){
  const chains=(data.callChains||[]).map(c=>({...c}))
  const byKey=new Map(chains.map(c=>[c.key,c]))
  for(const w of [...data.workflows||[],...data.archivedPlans||[]]){
    let c=byKey.get(w.anchor)
    if(!c){
      c={key:w.anchor,source:w.anchor,created:w.updated||Date.now(),nodes:[]}
      chains.push(c)
      byKey.set(w.anchor,c)
    }
    c.workflow=w
  }
  for(const c of chains){
    if(c.workflow||!data.groupDelegate)continue
    c.sources=c.nodes.map(n=>projects.get(n.run)).filter(p=>p&&p.status==='done'&&!p.workflow&&!p.plan&&
      !p.receipt?.nextRun&&!p.receipt?.previousRun&&!p.execution?.leaderReview?.nextRun&&
      (!p.quality||p.quality.status==='passed')&&
      (p.kind==='group'&&p.dispatchState==='done'&&!p.parent&&p.anchor===c.key||
        p.kind==='mention'&&c.key==='r:'+p.run))
  }
  if(progress==='qa'){
    const index=teamRounds37(data)
    let number=0
    for(const r of index.rounds.values()){
      if(r.prompt.deleted||index.messages.get(r.prompt.key)!==r.prompt||r.prompt.automation)continue
      const existing=byKey.get(r.anchor)
      if(existing?.workflow)continue
      const chain=existing||{key:r.anchor,source:r.prompt.key,nodes:[]}
      if(!existing)chains.push(chain)
      chain.turn=++number
      chain.created=r.prompt.time
      const valid=m=>!m.deleted&&index.owners.get(m.key)===r&&m.text?.trim()
      chain.answer=r.answers58?.findLast(valid)||index.feeds.get(r.anchor)?.items.findLast(m=>m.kind==='reply'&&valid(m))
    }
    return chains.sort((a,b)=>(b.turn||0)-(a.turn||0)||b.created-a.created)
  }
  if(progress==='plan'){
    const rank=c=>c.workflow?.focus?.following?3:c.workflow?.draft?.length?2:c.workflow&&!c.workflow.archived?1:0
    return chains.sort((a,b)=>rank(b)-rank(a)||b.created-a.created)
  }
  // Keep the server's recent activity order for ordinary branches.
  const priority=c=>c.workflow?.archived?-1:c.workflow?.draft?.length?2:c.workflow&&!c.nodes.length?1:0
  return data.workflows?.length?chains.sort((a,b)=>priority(b)-priority(a)||
    (priority(a)?b.workflow.updated-a.workflow.updated:0)):chains
}
function SessionProgress97({sid,data,policy=data.dispatchPolicy,applied}){
  const [busy,setBusy]=useState(false),[issue,warn]=useState('')
  const lock=useRef(false)
  const change=async progress=>{
    if(lock.current||progress===policy.progress)return
    const measured=typeof timer115==='function'&&timer115(data,progress)
    lock.current=true;setBusy(progress);warn('')
    try{
      const next=await api('groupWorkflow',{op:'progressMode',session:sid,bindingId:data.bindingId,team:data.team,
        progress,confirmed:true,version:policy.version})
      measured?.received?.()
      // The write already returns the confirmed policy. Do not block the
      // switch on serializing a second copy of the entire conversation.
      if(applied&&next?.progress===progress&&next.version!=null)applied(next)
      else await refresh(sid,true)
      if(measured&&typeof requestAnimationFrame==='function')requestAnimationFrame(measured)
    }catch(e){warn(e.message||'切换失败，请刷新后重试。')}
    finally{lock.current=false;setBusy(false)}
  }
  return box('at97-progress',
    box('at9-row',h('strong',{className:'at9-fill'},'本会话'),
      h('div',{className:'at64-options',role:'group','aria-label':'会话推进方式'},
        ...[['qa','问答轮次'],['plan','整体计划']].map(([key,text])=>h('button',{type:'button',key,
          'data-progress-mode':key,className:'at9-link',disabled:!!busy,'aria-pressed':(busy||policy.progress)===key,onClick:()=>change(key)},text)))),
    box('at9-subtle',busy?'正在保存…':policy.progress==='qa'?'按提问顺序收纳回复和分工。新问题不自动建计划。':
      policy.progress==='plan'?(policy.stepwise?'每个阶段由你验收并手动推进。':'依赖满足后自动执行下一步，并在主会话汇总每个阶段。'):
      '当前沿用委派设置。选择后只影响本会话的后续工作。'),
    issue&&h('div',{className:'at9-error',role:'alert'},issue))
}
function DispatchOptions({sid,data,policy=data.dispatchPolicy}){
  const [pending,wait]=useState(false),[issue,report]=useState('')
  const lock=useRef(false)
  const change=async(mode,autoPlan,stepwise=policy.stepwise===true)=>{
    if(lock.current)return
    lock.current=true;wait(true);report('')
    try{
      const action=policy.progress==='plan'&&mode!=='inherit'
        ?{op:'progressMode',progress:'plan',mode,stepwise,confirmed:true}
        :{op:'settings',mode,autoPlan}
      await api('groupWorkflow',{...action,session:sid,team:data.team,bindingId:data.bindingId,version:policy.version})
    }catch(e){report(e.message||'委派设置保存失败，请重试。')}
    finally{
      try{await refresh(sid,true)}catch{report('无法核对委派设置，请刷新。')}
      lock.current=false;wait(false)
    }
  }
  const option=(value,label)=>h('button',{type:'button',className:'at9-link',disabled:pending,
    'aria-pressed':policy.mode===value,onClick:()=>{if(policy.mode!==value)change(value,policy.autoPlan)}},label)
  if(policy.progress==='plan')return h('details',{className:'at64-policy'},
    h('summary',null,h('strong',null,'计划执行'),span('',policy.mode==='direct'?'直接启动':'启动前确认'),
      span('at9-subtle',policy.stepwise?'逐步验收':'自动推进'),data.approval&&span('at9-role','需团队审批'),glyph('chev')),
    box('at26-fields',
      box('at9-row',span('at9-fill','启动方式'),h('div',{className:'at64-options',role:'group','aria-label':'计划启动方式'},
        option('direct','直接启动'),option('confirm','启动前确认'))),
      h('label',{className:'at9-row'},span('at9-fill','逐步验收'),
        h('input',{type:'checkbox',role:'switch','aria-label':'整体计划逐步验收',checked:policy.stepwise===true,disabled:pending,
          onChange:e=>change(policy.mode,true,e.target.checked)})),
      box('at9-subtle','仅影响后续计划。已启动的计划保留原设置。',data.approval?'团队审批仍然生效。':'')),
    btn('恢复默认委派设置',()=>change('inherit'),'at9-link',pending),
    issue&&box('at9-error',issue))
  return h('details',{className:'at64-policy'},
    h('summary',{'aria-label':'委派设置'},h('strong',null,'自动多步计划'),
      span('',!policy.autoPlan?'已关闭':policy.mode==='confirm'?'委派前确认':'直接委派'),span('at9-subtle',pending?'保存中…':policy.local?'本会话':policy.workspaceOverride?'跟随工作区':'跟随团队'),
      data.approval&&span('at9-role','需团队审批'),glyph('chev')),
    box('at26-fields',
      h('label',{className:'at9-row'},span('at9-fill','自动多步计划'),
        h('input',{type:'checkbox',role:'switch','aria-label':'自动多步计划',checked:policy.autoPlan,disabled:pending,
          onChange:e=>change(policy.mode,e.target.checked)})),
      policy.autoPlan&&box('at9-row',span('at9-fill','计划委派方式'),h('div',{className:'at64-options',role:'group','aria-label':'计划委派方式'},
        option('direct','直接委派'),option('confirm','委派前确认'))),
      box('at9-subtle',policy.autoPlan?policy.mode==='confirm'?'多步计划等你确认后启动，普通分工直接委派。':
        '有依赖的任务可自动按计划执行。简单任务直接委派。':'负责人按普通任务委派。仍可手动新建计划。',
        '仅影响本会话后续委派。',data.approval?'团队的分工与交付审批始终生效。':''),
      policy.local&&btn(policy.workspaceOverride?'恢复工作区默认':'恢复团队默认',()=>change('inherit'),'at9-link',pending),
      issue&&h('div',{className:'at9-error',role:'alert'},issue)))
}
