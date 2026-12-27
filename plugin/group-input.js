// A control turn must never also become a new assignment or requirement.
export function observeTeamInput(group,session,message,logger){
  const notice=group.control.work.observe(session,message)
  if(notice)return notice
  if(group.followups.controlClaim(session,message))return group.followups.observe(session,message)
  try{group.workflow.focus.observe(session,message,true)}
  catch{logger?.warn?.('未能记录计划步骤，请在任务进度核对当前轮次。')}
  group.followups.observe(session,message)
}
