function Followup62({sid,data,index,item,offer=node=>node}){
  const f=item.followup,root=index.rounds.get(f.anchor)
  const [error,report]=useState(''),[busy,lock]=useState(false)
  const act=async(op,anchor)=>{
    if(busy)return
    lock(true);report('')
    try{
      await api('groupFollowup',{session:sid,team:data.team,bindingId:data.bindingId,source:item.key,confirmed:true,op,anchor})
      await refresh(sid,true)
    }catch(e){report(e.message||'未能更新追加要求，请核对原任务。')}
    finally{lock(false)}
  }
  const task=index.runs.get(f.nextRun),test=index.runs.get(f.regressionRun)
  const choosing=f.state==='choose',cancelled=f.state==='cancelled',repair=f.kind==='repair'
  const active=root?.projects.filter(p=>['pending','sent'].includes(p.dispatchState))||[]
  const waiting=active.length>0
  const asked=root?.projects.some(p=>p.execution?.leaderReview?.action==='ask'&&!p.execution.leaderReview.answered&&!p.execution.leaderReview.nextRun)
  const continuation=repair||!!f.impact
  const missed=continuation&&f.state==='pending'&&!waiting
  const answer=root?.summary&&index.messages.get(root.summary)
  const stage=active.some(p=>p.status==='approval')?'等待审批':active.some(p=>p.receipt?.paused)?'已暂停':
    active.some(p=>p.dispatchState==='sent'||p.status==='done')?'等待负责人核对':'等待原分工交付'
  const assignment=test||task
  const recipient=assignment?.name||(assignment?.member&&data.members?.find(m=>m.id===assignment.member)?.name)
  const pending=repair?(f.regressionCancelled?'查明后修复，已撤销后续回归':f.regression?'查明后修复，再交其他成员回归':'查明后修复并验证'):f.label
  const canWithdraw=f.awaitingStart||f.state==='pending'&&waiting&&!f.note&&
    (continuation||['question','note'].includes(f.kind)&&active.every(p=>p.dispatchState==='pending'))
  const status=choosing?(f.choices?.length?'请选择要追加的问题':'原任务已结束或已变更，未追加，请重新选择任务'):
    f.regressionOnly&&f.kind==='cancel'?'已取消后续回归，保留已派发的修复':
    f.regressionOnly&&f.kind==='hold'?'已暂停后续回归，保留已派发的修复':
    cancelled?'已撤销':f.state==='held'?(repair?'自动修复已暂停':'自动追查已暂停'):
    f.state==='unmet'?'前提不成立，已跳过追查':f.state==='unknown'?'证据不足，已暂停追查':
    f.kind==='cancel'?'已取消后续操作':f.kind==='hold'?f.confirmation?'已暂停修改，等你确认':'后续操作已暂停':
    f.kind==='limit'?'已登记禁止发布':
    f.note?'补充要求 · '+(noteStatus[f.note]||'待核实'):
    test?'独立回归 · '+(test.status==='approval'?'待审批':test.receipt?.label||statusName(test.status)):
    task?(f.kind==='investigate'?'只读 · '+f.label:f.regressionCancelled?'已撤销回归，保留修复':f.regression?'修复后独立回归':'修复与验证')+' · '+(task.status==='approval'?'待审批':task.receipt?.label||statusName(task.status)):
    f.state==='started'?'已派发 · 请核对最新进度':
    missed?(repair?'修复':'追查')+'尚未启动，'+(asked?'待你确认':'请核对原回复'):
    waiting?'已登记 · '+pending+' · '+(continuation?stage:'等待负责人汇总'):
    answer?'负责人已回复':'未收到汇总'
  return h('div',{className:'at9 at62-follow',role:'status','data-attention':!!(choosing||missed||asked||f.blockedReason||[test,task].some(p=>p?.status==='approval'))},
    h('strong',null,f.supersededBy?'已被后续要求替代':status),
    f.effective&&span('','当前要求 · '+f.effective),
    f.supersededBy&&btn('查看生效要求',()=>locate43(sid,data,f.supersededBy),'at9-link'),
    f.supersededBy&&task?.receipt?.accepted&&span('','成员已接单，请核对已执行的操作'),
    recipient&&span('','执行成员 · '+recipient),repair&&f.question&&!cancelled&&span('',answer?'追问 · 查看回复':'追问 · 待核实'),
    f.blockedReason&&span('',f.blockedReason),
    choosing&&!!f.choices?.length&&offer(h('select',{'aria-label':'选择原问题',disabled:busy,value:'',onChange:e=>{if(e.target.value)act('select',e.target.value)}},
      h('option',{value:''},'选择原问题…'),...f.choices.map(a=>{
        const m=index.messages.get(a)
        return m&&h('option',{key:a,value:a},roundExcerpt37(m.text)+' · '+tick(m.time)+' · '+m.issueCode)
      }))),
    root&&btn('原问题 · '+roundExcerpt37(root.prompt.text),()=>locate43(sid,data,root.anchor),'at9-link at9-ell'),
    answer&&btn('查看回复',()=>locate43(sid,data,answer.key),'at9-link'),
    task&&btn(task.status==='approval'?'处理审批':'查看进度',()=>openRun(sid,task),'at9-link'),
    test&&btn(test.status==='approval'?'处理回归审批':'查看回归',()=>openRun(sid,test),'at9-link'),
    f.restorable&&offer(btn('恢复接续',()=>act('restore'),'at9-link',busy)),
    f.canCancelRegression&&offer(btn('撤销后续回归',()=>act('cancelRegression'),'at9-link',busy)),
    (choosing||canWithdraw)&&offer(btn(choosing?'不追加':repair?'撤销自动修复':f.impact?'撤销自动追查':'撤销追加',()=>act('cancel'),'at9-link',busy)),
    error&&span('at9-error',error))
}
