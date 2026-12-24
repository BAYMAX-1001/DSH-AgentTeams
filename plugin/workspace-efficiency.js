import {need} from './store.js'
import {homeKey} from './workspace-knowledge.js'

// Preference is shared by authenticated team members of this workspace.
// No text, repository location or model result is cached here.
export function leanContext(db,r){
  if(!r?.workspaceId)return false
  try{return db.get('SELECT lean FROM team_context_preferences WHERE home=?',homeKey(r))?.lean===1}
  catch{return false}
}

export async function setContextMode(room,p){
  const r=await room.workspace.checkSource(p.session)
  need(r?.kind==='team'&&r.active&&!r.pending&&!r.archived&&!r.denied&&r.bindingId===p.bindingId&&
    r.workspaceId&&r.workspaceId===p.workspaceId&&r.team===p.team,'工作区或团队已变更，请重新打开面板')
  need(typeof p.lean==='boolean','请选择上下文模式')
  room.db.sql('INSERT OR REPLACE INTO team_context_preferences(home,lean) VALUES(?,?)',homeKey(r),Number(p.lean))
  return {lean:p.lean}
}

// Exact matches are *candidates* only. Never suppress a dispatch, a tool
// call, or a separate verification on the basis of this projection.
export function efficiencyHints(data,stats=[]){
  const count=new Map(stats.map(r=>[r.run,r.repeats]))
  const seen=new Set(),result=new Map()
  const inputs=new Map()
  for(const m of data.group){
    if(m.kind!=='user'||!m.run||m.deleted||m.edited||!m.text)continue
    inputs.set(m.run,inputs.has(m.run)?null:m.text)
  }
  for(const p of data.projects){
    const key=p.anchor||'r:'+p.run
    const item=result.get(key)||{reads:0,dispatches:0}
    item.reads+=count.get(p.run)||0
    const input=inputs.get(p.run)
    if(p.dispatchState&&p.member&&input&&!p.receipt?.previousRun&&!p.execution?.followupOf&&!p.workflow&&!p.parent){
      const match=JSON.stringify([key,p.member,input])
      if(seen.has(match))item.dispatches++
      seen.add(match)
    }
    result.set(key,item)
  }
  return result
}
