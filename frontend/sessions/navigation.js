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
const openRun=(sid,p)=>{
  if(p.status==='approval'){
    const data=latest(sid)
    if(scope43(sid,data))return requestAction143(sid,data,{run:p.run})
  }
  openPanel(sid,{thread:p.thread,run:p.run})
}
// Use DSH's conversation resource, as when dropping a session onto the right
// dock. Its address is stable across runs in the same member conversation.
// DSH owns the tab lifetime and releases its session reference on close.
const memberTabLimit=5
const memberOpening=new Map()
function memberTabAvailable(sid,address){
  // DSH publishes saved layouts for every session. Only count this dock.
  const tabs=right.openTabs?.getSnapshot?.()
  if(!Array.isArray(tabs))return true
  let count=0
  for(const tab of tabs){
    if(tab.sessionId!==sid||tab.kind!=='subagentchat')continue
    if(tab.contentId===address)return true
    count++
  }
  for(const entry of memberOpening.values()){
    if(entry.sid===sid&&!tabs.some(tab=>tab.sessionId===sid&&tab.contentId===entry.address))count++
  }
  if(count<memberTabLimit)return true
  if(!document.querySelector('.at-member-limit')){
    const note=document.createElement('div')
    note.className='at9 at-member-limit'
    note.setAttribute('role','status')
    note.textContent='当前主会话最多打开 '+memberTabLimit+' 个成员会话，请先关闭一个页签。'
    document.body.append(note)
    setTimeout(()=>note.remove(),3500)
  }
  return false
}
const viewRun=async(sid,p)=>{
  if(right&&right.mounted.getSnapshot()!==sid)return
  if(p.sessionId&&p.sessionId!==sid&&right?.openResource){
    try{
      const address='dsh-resource://subagentchat/session/'+encodeURIComponent(p.sessionId)
      const active=right.active?.()
      if(active?.kind==='subagentchat'&&active.contentId===address)return
      const token=JSON.stringify([sid,address])
      if(memberOpening.has(token)||!memberTabAvailable(sid,address))return
      memberOpening.set(token,{sid,address})
      try{await right.openResource(address,{kind:'subagentchat',destination:'sidebar',revealIfOpened:true})}
      finally{memberOpening.delete(token)}
      return
    }catch{
      if(right?.mounted.getSnapshot()!==sid)return
    }
  }
  return openRun(sid,p)
}
