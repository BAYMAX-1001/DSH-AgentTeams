function LeaderInbox80({sid,data}){
  const [open,toggle]=useState(false)
  const index=teamRounds37(data)
  const {follow,ready,issues,total}=leaderInbox80(data,index,currentRun)
  return box('at18-board at80-inbox',
    toolHeading('clock','负责人待办',open,()=>toggle(!open),'',span('at9-count',total)),
    open&&total===0&&box('at9-subtle','当前会话暂无待办。'),
    open&&issues.map(p=>p.status==='approval'?
      h('div',{className:'at80-item at80-row',key:p.run},h('strong',null,p.name+' · 待审批'),btn('处理审批',()=>openRun(sid,p),'at9-link')):
      h(RunAlert80,{key:p.run,sid,data,p})),
    open&&follow.map(item=>h(Followup62,{key:item.key,sid,data,index,item})),
    open&&ready.map(round=>h('div',{className:'at80-item',key:round.anchor},
      btn('↳ '+roundExcerpt37(round.prompt.text),()=>locate43(sid,data,round.anchor),'at9-link'),
      h(DeliveryClose80,{sid,data,round}))))
}
