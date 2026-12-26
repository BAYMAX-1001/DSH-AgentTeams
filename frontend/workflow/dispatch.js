function planChains(data,projects){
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
  // Keep the server's recent activity order for ordinary branches.
  const priority=c=>c.workflow?.archived?-1:c.workflow?.draft?.length?2:c.workflow&&!c.nodes.length?1:0
  return data.workflows?.length?chains.sort((a,b)=>priority(b)-priority(a)||
    (priority(a)?b.workflow.updated-a.workflow.updated:0)):chains
}
function DispatchOptions({sid,data}){
  const policy=data.dispatchPolicy
  const [pending,wait]=useState(false),[issue,report]=useState('')
  const lock=useRef(false)
  const change=async(mode,autoPlan)=>{
    if(lock.current)return
    lock.current=true;wait(true);report('')
    try{
      await api('groupWorkflow',{op:'settings',session:sid,team:data.team,bindingId:data.bindingId,
        version:policy.version,mode,autoPlan})
    }catch(e){report(e.message||'委派设置保存失败，请重试。')}
    finally{
      try{await refresh(sid,true)}catch{report('无法核对委派设置，请刷新。')}
      lock.current=false;wait(false)
    }
  }
  const option=(value,label)=>h('button',{type:'button',className:'at9-link',disabled:pending,
    'aria-pressed':policy.mode===value,onClick:()=>{if(policy.mode!==value)change(value,policy.autoPlan)}},label)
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
