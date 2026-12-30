import {realpathSync,statSync} from 'node:fs'
import {isAbsolute,relative} from 'node:path'
import {teamPresetId} from './presets.js'
import {signature} from './policy.js'

const same=(left,right)=>!!left&&!!right&&isAbsolute(left)&&isAbsolute(right)&&relative(left,right)===''

// A DSH manual fork has its own identity and an inherited event boundary.
// Side, rewind and subagent sessions must never acquire a workspace root.
export function teamFork(session,team){
  const h=session?.header,cut=session?.inheritedEventCount
  if(!team||!h?.isSeeded||h.origin||h.parentSession||h.agentPreset!==teamPresetId(team)||
     !Number.isSafeInteger(cut)||cut<1||!session.snapshotEvents)return false
  const marker=session.snapshotEvents(cut,cut+1)[0]
  return marker?.type==='session/end-seed'&&marker.seq===cut&&marker.data?.inherited===true
}

// The team owns a main conversation. Refresh its two identity records in
// the same transaction as the roster. Never retarget workers or project
// snapshots, nor repair a mismatched workspace, owner or branch association.
export function refreshTeamRoots(db,changed=null,priorLeader=null){
  if(!db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='conversation_routes'"))return []
  const rows=db.all(`SELECT b.session,b.owner,b.agent,b.signature,b.scope
    FROM bindings b JOIN profiles p ON p.id=b.owner AND p.kind='team'
    LEFT JOIN conversation_routes r ON r.session=b.session
    LEFT JOIN workspace_bindings w ON w.id=r.binding
    WHERE (? IS NULL OR p.id=? OR json_extract(p.data,'$.leader')=?)
      AND NOT EXISTS(SELECT 1 FROM links l WHERE l.session=b.session)
      AND ((b.scope='ws-team' AND r.kind='team' AND r.leader=b.agent AND r.thread IS NULL
        AND w.active IN (1,2) AND w.team=b.owner AND w.root=b.root)
        OR (b.scope='native-team' AND r.session IS NULL)
        OR (b.scope='room' AND r.session IS NULL AND b.agent=? AND EXISTS(
          SELECT 1 FROM team_members m JOIN team_rooms tr ON m.team=tr.team
          WHERE m.team=b.owner AND m.agent=b.agent AND m.session=b.session
            AND tr.thread=b.thread AND tr.workspace=b.root)))`,changed,changed,changed,priorLeader)
  const updated=[],teams=new Map()
  for(const b of rows){
    if(!teams.has(b.owner)){
      const snap=db.snapshot(b.owner)
      const leader=snap.agents.find(a=>a.id===snap.leader&&a.enabled)
      teams.set(b.owner,leader&&{id:leader.id,name:leader.name,key:signature(snap,leader)})
    }
    const next=teams.get(b.owner)
    if(!next||next.key===b.signature)continue
    let former
    try{former=JSON.parse(b.signature)}catch{continue}
    if(!Array.isArray(former)||former.length!==8||former[0]!==true||former[1]!==b.agent)continue
    // The default team room is indexed by its current leader. Transfer
    // that exact root on a profile edit, never an arbitrary team branch or
    // a historical room on startup. A previous worker binding stays stale.
    if(b.scope==='room'&&b.agent!==next.id){
      db.sql('DELETE FROM team_members WHERE team=? AND agent=? AND session=?',b.owner,b.agent,b.session)
      db.sql(`INSERT INTO team_members(team,agent,session,state,activity,updated) VALUES(?,?,?,'idle','',?)
        ON CONFLICT(team,agent) DO UPDATE SET session=excluded.session,state='idle',activity='',updated=excluded.updated`,
        b.owner,next.id,b.session,Date.now())
    }
    if((b.scope==='ws-team'||b.scope==='room')&&typeof former[2]==='string'&&(former[2]!==next.name||b.agent!==next.id)){
      db.sql('INSERT INTO group_leader_history(session,through,agent,name) VALUES(?,?,?,?)',b.session,Date.now(),b.agent,former[2])
    }
    // Persist a reset even for a cold session. The previous leader's last
    // model/selection must not become an explicit choice for the new one.
    const updatedProfile=JSON.parse(next.key)
    if(b.agent!==next.id||former.slice(5).some((v,i)=>v!==updatedProfile[i+5])){
      const state=db.get('SELECT selection FROM group_model_state WHERE session=? AND team=? AND leader=?',b.session,b.owner,b.agent)
      const selected=state?.selection&&JSON.parse(state.selection)
      if(b.agent!==next.id||!selected||selected.provider===former[5]&&selected.model===former[6]){
        db.sql('INSERT OR REPLACE INTO group_model_state VALUES(?,?,?,NULL,NULL)',b.session,b.owner,next.id)
        if(db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='group_answer_modes'"))
          db.sql('DELETE FROM group_answer_modes WHERE session=?',b.session)
      }
    }
    db.sql('UPDATE bindings SET agent=?,signature=? WHERE session=?',next.id,next.key,b.session)
    if(b.scope==='ws-team')db.sql('UPDATE conversation_routes SET leader=? WHERE session=?',next.id,b.session)
    updated.push(b.session)
  }
  return updated
}

// Only the host registry can supply a workspace root. Verify that a removed
// directory has not been replaced by a junction pointing somewhere else.
export function workspaceRoot(entry){
  try{
    if(!entry?.path||!isAbsolute(entry.path)||!statSync(entry.path).isDirectory())return
    // Avoid a JS lstat per ancestor on every tool check. Preserve Node's
    // spelling for short Windows paths (native expands 8.3 names).
    const root=process.platform==='win32'&&!entry.path.includes('~')?
      realpathSync.native(entry.path):realpathSync(entry.path)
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
  const preset=teamPresetId(r.team)
  const entry=ctx.workspaceRegistry?.get?.(r.workspaceId)
  const project=task&&db.get('SELECT owner,run,snapshot FROM threads WHERE id=?',r.thread)
  const window=task&&db.get('SELECT * FROM workspace_tasks WHERE thread=?',r.thread)
  const route={session:id,sessionId:id,binding:r.binding,bindingId:r.binding,workspaceId:r.workspaceId,
    workspaceName:entry?.title||r.root,workspace:r.root,
    kind:r.kind,presetRoot,team:r.team,leader:r.leader,thread:r.thread,run:project?.run,sourceSession:r.source,
    revision:window?.revision??r.bindingRevision,bindingRevision:r.bindingRevision,active:!!r.active,
    pending:r.state!=='ready',archived:!!window?.archived,generation:r.generation}
  if(task&&db.get("SELECT 1 FROM bindings WHERE session=? AND scope='ws-assistant'",r.source))route.sourceRetired=true
  const fail=reason=>({...route,denied:reason})
  // Never turn retired private transcripts into team or standalone chats.
  if(bound.scope==='ws-assistant'||r.kind==='assistant')return {...route,active:false,denied:'此历史会话仅供查阅，请从团队会话继续工作'}
  // Before 0.49.2, opening the workspace after a profile edit superseded
  // the previous root. Allow its own history to continue without changing
  // which session the workspace shortcut opens.
  const prior=!r.current&&r.kind==='team'&&r.active===1&&r.state==='ready'&&
    db.get("SELECT 1 FROM conversation_routes WHERE binding=? AND kind='team' AND current=1 AND generation>?",r.binding,r.generation)
  if((!r.current&&!prior)||(!task&&!r.active))return fail('原工作区绑定已更换，此会话仅供查阅')
  if(bound.owner!==r.team||bound.agent!==r.leader||bound.scope!=='ws-'+r.kind||!same(bound.root,r.root)||
    db.get('SELECT 1 FROM links WHERE session=?',id))return fail(denied)
  if(task&&(!project||project.owner!==r.team||bound.thread!==r.thread||!window||
    window.binding!==r.binding||window.source!==r.source||window.session!==id))return fail(denied)
  if(entry?.id!==r.workspaceId||!same(workspaceRoot(entry),r.root))return fail('工作区已移除或目录已改变，请先恢复原工作区')
  if(ctx.workspaceRegistry.archivedSessionIds?.includes(id))return fail('会话已在 DSH 归档，请先恢复原会话')
  if(!route.pending&&!entry.sessionIds?.includes(id))return fail('会话已不属于原工作区，请核对工作区记录')
  const live=ctx.sessions?.get?.(id)||ctx.agents?.get?.(id)?.session
  const session=typeof sessionOrId==='string'?live:sessionOrId
  const header=session?.header||live?.header
  if(header&&(header.id!==id||header.origin||header.parentSession||
    header.isSeeded&&(!presetRoot||header.agentPreset!==preset||live&&!teamFork(live,r.team))||!same(header.cwd,r.root)||
    (!presetRoot||!live)&&(session?.observedPreset??header.agentPreset)!==preset))return fail(denied)
  try{
    if(live&&(ctx.agentPresets?.presetForSession?ctx.agentPresets.presetForSession(live):live.header?.agentPreset)!==preset)return fail(denied)
    const snap=db.snapshot(r.team)
    const leader=snap.agents.find(a=>a.id===r.leader)
    if(!leader?.enabled||snap.leader!==r.leader||bound.signature!==signature(snap,leader))
      return fail(task?'负责人或模型已变更，原任务仅供查阅':'请在团队设置中选择一位已启用的负责人')
    if(task&&JSON.parse(project.snapshot).leader!==r.leader)return fail(denied)
  }catch{return fail(denied)}
  return route
}
