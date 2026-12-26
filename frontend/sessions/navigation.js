const openRecord=(sid,params={})=>fire('team-record',{session:sid,...params})
const openPanel=(sid,options={})=>{
  if(right&&parts.pane&&right.mounted.getSnapshot()===sid){
    if(options.toggle&&right.active?.()?.kind===sideKind&&right.isExpanded?.()&&right.toggleExpanded)right.toggleExpanded()
    else right.openTab(sideKind,{params:options})
  }else fire('inline',{session:sid,...options})
}
const navigate=async(session,options)=>{
  if(!session)throw Error('没有找到对应的会话，请刷新后重试。')
  if(options)intents.set(session,{options,until:Date.now()+15000})
  try{await ctx.uiWorkspace.openSession(session)}
  catch(e){intents.delete(session);throw e}
}
const swap=async(data,kind,options)=>{
  const res=await api('openWorkspace',{workspaceId:data.workspaceId,team:data.team,bindingId:data.bindingId,
    revision:data.bindingRevision??data.revision,kind})
  if(res.bindingId!==data.bindingId||res.kind!==kind)throw Error('工作区绑定已更换，请从团队工作区重新进入。')
  await navigate(res.sessionId||res.session,options)
}
const openResult=async(sid,data,res)=>{
  const t=res?.task
  if(!t?.thread||t.bindingId!==data.bindingId||t.sourceSession!==sid||res.thread!==t.thread)
    throw Error('请刷新后在当前会话的任务列表中核对这份任务。')
  if(!t.session&&!t.sessionId||t.fallback||res.fallback)return openRecord(sid,{thread:t.thread,routeSession:sid})
  try{await navigate(t.sessionId||t.session,{thread:t.thread})}
  catch{openRecord(sid,{thread:t.thread,routeSession:sid})}
}
const messageText=m=>(m?.to?'@'+m.to+' ':'')+(m?.text||'')
const openRun=(sid,p)=>openPanel(sid,{thread:p.thread,run:p.run})
const viewRun=(sid,p)=>p.sessionId?Promise.resolve().then(()=>ctx.uiWorkspace.openSession(p.sessionId)).catch(()=>openRun(sid,p)):openRun(sid,p)
