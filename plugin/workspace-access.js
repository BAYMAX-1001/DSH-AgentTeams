import {realpathSync,statSync} from 'node:fs'
import {isAbsolute,relative} from 'node:path'
import {agentPresetId,teamPresetId} from './presets.js'
import {signature} from './policy.js'

const same=(left,right)=>!!left&&!!right&&isAbsolute(left)&&isAbsolute(right)&&relative(left,right)===''

export function assistantInfo(profile){
  return {assistantId:profile?.id||null,assistantName:profile?.name||'',assistantEnabled:!!profile?.enabled}
}

// Only the host registry can supply a workspace root. Verify that a removed
// directory has not been replaced by a junction pointing somewhere else.
export function workspaceRoot(entry){
  try{
    if(!entry?.path||!isAbsolute(entry.path)||!statSync(entry.path).isDirectory())return
    const root=realpathSync(entry.path)
    if(same(entry.path,root))return root
  }catch{}
}

// Synchronous, side-effect free lookup for every pre-step and tool guard.
// A present workspace scope must fail closed if any of its ownership rows
// disappear. Ordinary plugin and unbound sessions keep their existing policy.
export function workspaceRoute(ctx,db,sessionOrId){
  const id=typeof sessionOrId==='string'?sessionOrId:sessionOrId?.id
  if(!id)return null
  const bound=db.get("SELECT * FROM bindings WHERE session=? AND scope IN ('ws-team','ws-assistant','ws-task')",id)
  if(!bound)return null
  const r=db.get('SELECT r.*,b.workspaceId,b.root,b.team,b.active,b.revision AS bindingRevision '+
    'FROM conversation_routes r JOIN workspace_bindings b ON b.id=r.binding WHERE r.session=?',id)
  const denied='工作区会话的身份已失效，请从工作区重新打开'
  if(!r)return {session:id,sessionId:id,denied}
  const presetRoot=r.active===2&&r.kind==='team'
  const task=r.kind==='task'
  const privateChat=r.kind==='assistant'
  const assistant=db.assistant(r.team)
  const preset=privateChat&&assistant?.explicit?agentPresetId(assistant.id):teamPresetId(r.team)
  const entry=ctx.workspaceRegistry?.get?.(r.workspaceId)
  const project=task&&db.get('SELECT owner,run,snapshot FROM threads WHERE id=?',r.thread)
  const window=task&&db.get('SELECT * FROM workspace_tasks WHERE thread=?',r.thread)
  const route={session:id,sessionId:id,binding:r.binding,bindingId:r.binding,workspaceId:r.workspaceId,
    workspaceName:entry?.title||r.root,workspace:r.root,
    kind:r.kind,presetRoot,team:r.team,leader:r.leader,...assistantInfo(assistant),thread:r.thread,run:project?.run,sourceSession:r.source,
    revision:window?.revision??r.bindingRevision,bindingRevision:r.bindingRevision,active:!!r.active,
    pending:r.state!=='ready',archived:!!window?.archived,generation:r.generation}
  const fail=reason=>({...route,denied:reason})
  if(!r.current||!task&&!r.active)return fail('原工作区绑定、负责人或助手已更换，此会话仅供查阅')
  if(bound.owner!==r.team||bound.agent!==(privateChat?assistant?.id:r.leader)||bound.scope!=='ws-'+r.kind||!same(bound.root,r.root)||
    db.get('SELECT 1 FROM links WHERE session=?',id))return fail(denied)
  if(task&&(!project||project.owner!==r.team||bound.thread!==r.thread||!window||
    window.binding!==r.binding||window.source!==r.source||window.session!==id))return fail(denied)
  if(entry?.id!==r.workspaceId||!same(workspaceRoot(entry),r.root))return fail('工作区已移除或目录已改变，请先恢复原工作区')
  if(ctx.workspaceRegistry.archivedSessionIds?.includes(id))return fail('会话已在 DSH 归档，请先恢复原会话')
  if(!route.pending&&!entry.sessionIds?.includes(id))return fail('会话已不属于原工作区，请核对工作区记录')
  const live=ctx.sessions?.get?.(id)||ctx.agents?.get?.(id)?.session
  const session=typeof sessionOrId==='string'?live:sessionOrId
  const header=session?.header||live?.header
  if(header&&(header.id!==id||header.origin||header.parentSession||header.isSeeded||!same(header.cwd,r.root)||
    (!presetRoot||!live)&&(session?.observedPreset??header.agentPreset)!==preset))return fail(denied)
  try{
    if(live&&(ctx.agentPresets?.presetForSession?ctx.agentPresets.presetForSession(live):live.header?.agentPreset)!==preset)return fail(denied)
    const snap=db.snapshot(r.team)
    const leader=snap.agents.find(a=>a.id===r.leader)
    const actor=privateChat?assistant:leader
    if(!leader?.enabled||snap.leader!==r.leader||!actor?.enabled||bound.signature!==signature(snap,actor))
      return fail('负责人、助手或模型已变更，原会话仅供查阅')
    if(task&&JSON.parse(project.snapshot).leader!==r.leader)return fail(denied)
  }catch{return fail(denied)}
  return route
}
