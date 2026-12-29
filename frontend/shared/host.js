const mentionCommand='agentteams-mention',sideId='local-agent-teams.session',sideKind='agentteams'
let teamUi146={}
try{teamUi146=require('@deepseek-ai/dsh-client-ui-primitives/client')||{}}catch{/* Older clients show plain text. */}
const {MarkdownText,MarkdownDelegateProvider}=teamUi146
const markdownLabels={code:{copyLabel:'复制',copiedLabel:'已复制',toolbarLabels:{codeLabel:'代码',wrapLabel:'自动换行',unwrapLabel:'取消换行'}},footnotes:'脚注'}
const parseObject=text=>{
  try{
    const value=JSON.parse(text)
    return value&&typeof value==='object'&&!Array.isArray(value)?value:null
  }catch{return null}
}
const isWorkspace=info=>!!(info?.bindingId&&info.workspaceId&&['team','task'].includes(info.kind))
const teamRoot=info=>!!info?.team&&(info.isTeamRoot===true||isWorkspace(info))
const mayPost=info=>teamRoot(info)&&info.canPost===true&&!info.archived&&!info.denied
const routeLabel=info=>({team:'团队会话',task:'任务窗口'})[info?.kind]
const directoryName=info=>info.workspaceName||(info.workspace||'').split(/[\\/]/).filter(Boolean).pop()||'工作区'
const archiveVersion=t=>t?.windowRevision??t?.revision
const windowStamp=data=>{
  const t=data?.currentTask,d=data?.detail
  if(data?.kind!=='task'||!t?.thread||!t.run||data.thread!==t.thread)return null
  return {thread:t.thread,run:t.run,windowRevision:archiveVersion(t),revision:d?.collab?.revision??t.projectRevision,round:d?.collab?.round??t.round}
}
const taskState=t=>t.archived?'已归档':t.queued?'排队中'+(t.position?' · 第 '+t.position+' 位':''):t.paused?'已暂停':
  t.status==='done'&&t.validation?.current?({running:'验证中',pending:'待验证',failed:'验证失败',review:'待核对',cancelled:'验证取消',interrupted:'验证中断',passed:'验证通过'}[t.validation.state]||'已完成'):statusName(t.status)
const canFollow=data=>mayPost(data)&&!!windowStamp(data)&&data.currentTask.status!=='recovering'&&
  !data.detail?.waiting?.slot?.startsWith('final')&&data.detail?.phase!=='review'
const taskMember=(data,a)=>{
  if(!a.enabled||data?.kind!=='task')return !!a.enabled
  if(!canFollow(data))return false
  const d=data.detail
  if(!currentRun(data.currentTask.status)||!d)return true
  const assignments=d.stages?.filter(s=>s.phase==='执行任务'&&!s.archived)||[]
  if(!d.collab?.enabled){
    const target=d.target||data.projects?.find(p=>p.run===data.currentTask.run)?.member
    return !target||target===a.id
  }
  if(a.id===data.leader||a.isLeader||!assignments.length)return true
  return assignments.some(s=>s.agent===a.id&&s.claimed!==false&&!['stopping','stopped'].includes(s.state))&&
    !assignments.some(s=>s.after?.includes(a.name)&&s.state!=='pending')
}
const fire=(type,detail)=>changes.dispatchEvent(new CustomEvent(type,{detail}))
const statusName=status=>states[status]||({idle:'空闲',pending:'待开始',failed:'未完成',paused:'已暂停'}[status])||'待核对'
const dutyOf=a=>a?.isLeader?'负责人':a?.duty||a?.role||'执行成员'
const threadKind=p=>({mention:'点名',delegate:'负责人委派',work:'协作执行'}[p.kind]||'项目')
// The durable command only identifies the request. Never render data for
// a different session, team, thread, run or participant as its reply.
function commandRecord(sid,data,receipt){
  if(!receipt?.thread||!receipt.run||!receipt.target||data?.sessionId!==sid||receipt.team!==data.team)return null
  const project=data.projects?.find(p=>p.thread===receipt.thread&&p.run===receipt.run&&p.kind==='mention'&&p.member===receipt.target)
  if(!project)return null
  const messages=(data.messages||[]).filter(m=>m.run===project.run&&m.thread===project.thread)
  const member=data.members.find(a=>a.id===project.member)
  const user=messages.find(m=>m.kind==='user')
  const reply=messages.findLast(m=>m.kind==='reply'&&m.agentId===project.member)
  const notice=messages.findLast(m=>m.kind==='notice')
  return {project,member,user,reply,notice}
}
// DSH owns the editor, uploads, permissions, sending and gallery. Each
// inline editor reference points at an attachment ID in that same draft.
// Only a human-readable ordinal enters the transcript or model request.
