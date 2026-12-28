import {command} from './work-intent.js'
// A restriction can accompany a change to the same step. It can never
// double as permission to advance the plan or create another assignment.
export function observeTeamInput(group,session,message,logger){
  try{if(group.intents?.admit?.(session,message))return}
  catch{logger?.warn?.('未能关联本次回答，请在主会话核对原问题。')}
  const cmd=command(session,message)
  const notice=group.control.work.observe(session,message,cmd)
  group.instructions?.capture(session,message,notice,cmd)
  if(notice&&(!notice.anchor||notice.failed||!['hold','scope','release'].includes(notice.mode)))return notice
  if(!notice&&group.followups.controlClaim(session,message,cmd))return group.followups.observe(session,message,cmd)
  try{group.workflow.focus.observe(session,message,true,notice)}
  catch{logger?.warn?.('未能记录计划步骤，请在任务进度核对当前轮次。')}
  if(notice)return notice
  group.followups.observe(session,message,cmd)
}
