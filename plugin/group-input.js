import {command} from './work-intent.js'
// A control turn must never also become a new assignment or requirement.
export function observeTeamInput(group,session,message,logger){
  const cmd=command(session,message)
  const notice=group.control.work.observe(session,message,cmd)
  if(notice)return notice
  if(group.followups.controlClaim(session,message,cmd))return group.followups.observe(session,message,cmd)
  try{group.workflow.focus.observe(session,message,true)}
  catch{logger?.warn?.('未能记录计划步骤，请在任务进度核对当前轮次。')}
  group.followups.observe(session,message,cmd)
}
