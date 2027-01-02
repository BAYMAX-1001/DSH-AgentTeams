// Only count known session-local writes on this connection. SQLite still
// counts every other row (including trigger side effects) in total_changes,
// and data_version covers commits by other connections. Retain no event IDs,
// file names, tool arguments or log bodies.
const progress=new WeakMap()
export function pollVersion(db,sid,sidebar=false){
  return pollVersions(db,sid,sidebar)?.live
}
export function pollVersions(db,sid,sidebar=false){
  if(!db.db||db.db.isTransaction)return
  const row=db.get('SELECT total_changes() n,(SELECT data_version FROM pragma_data_version) v')
  let state=progress.get(db)
  if(!state)progress.set(db,state={count:0,liveOnly:0,sessions:new Map()})
  // The room proof already scopes marks and ignores prompt-only notes.
  // Keep the sidebar's existing invalidation for both.
  const global=row.n-state.count-(sidebar?0:db.localChanges||0)
  const local=[row.v,state.sessions.get(sid)||0,sidebar?0:db.marksBySession?.get(sid)||0].join('/')
  // Active plans and recovery views can depend on another session's locks.
  // Only a fully completed projection may ignore peer edits and pulses.
  return {live:global+'/'+local,completed:(global-state.liveOnly)+'/'+local}
}

// A run belongs to one team_session_runs row. Historical read receipts can
// participate in cross-session recovery, so they invalidate all sessions.
const live=`SELECT s.session FROM team_session_runs s
  JOIN threads t ON t.id=s.thread AND t.owner=s.team AND t.run=s.run AND t.status='running'
  JOIN group_writer_claims c ON c.run=s.run
  WHERE s.kind IN ('group','mention') AND `
const owner=live+"c.paths='[]' AND "
// Attribute synchronous native work only. Raw, late and historical writer
// receipts, recovery, queue, conflict and peer handoff rows remain global.
const readTools=new Set(['read','read_image','glob','grep','web_search','web_fetch','group_history','group_read_attachment'])
const auditSQL='INSERT OR IGNORE INTO events(ts,thread,actor,action,detail,uniqueKey) VALUES(?,?,?,?,?,?)'
export {withToolProgress as withReadProgress}
export function withToolProgress(db,link,exec,fn){
  const state=progress.get(db)
  if(!state)return fn()
  const prior=state.native
  state.native=undefined
  try{
    const writer=exec.name==='write'||exec.name==='edit'
    if(link?.project?.kind==='team'&&link.run&&link.thread&&link.agent&&!link.denied&&
       !exec.host&&!exec.parent?.host&&!exec.signal?.aborted&&(writer||readTools.has(exec.name))){
      try{
        const row=db.get(live+'s.run=? AND s.thread=? AND s.member=? AND EXISTS('+
          "SELECT 1 FROM stages g WHERE g.run=s.run AND g.agent=s.member AND g.state='running' AND g.request IS NOT NULL)",
          link.run,link.thread,link.agent)
        if(row)state.native={...row,run:link.run,thread:link.thread,name:exec.name,writer}
      }catch{/* Fail closed when the live owner cannot be proved. */}
    }
    return fn()
  }finally{state.native=prior}
}
const eventMatch=`e.id=?1 AND e.run=s.run AND e.agent=s.member
    AND e.state IN ('running','done','denied','failed','unconfirmed')`
const eventOwner=owner+`s.run=(SELECT run FROM workspace_tool_events WHERE id=?1)
  AND EXISTS(SELECT 1 FROM workspace_tool_events e WHERE ${eventMatch}
    AND e.name IN ('read','read_image','grep','glob','web_search','web_fetch','group_history','group_read_attachment'))`
const liveEvent=live+`s.run=?2 AND EXISTS(
  SELECT 1 FROM workspace_tool_events e JOIN stages g ON g.run=e.run AND g.slot=e.slot
  WHERE ${eventMatch} AND e.name=?3 AND e.request=g.request AND g.agent=e.agent AND g.state='running')`
const insertEvent=/^INSERT INTO workspace_tool_events\([\w,\s]+\)\s*VALUES\([^()]*\)$/i
const finishEvent="UPDATE workspace_tool_events SET state=?,ended=? WHERE id=? AND state='running'"
const saveLog=/^INSERT INTO group_execution_logs VALUES\(\?,\?,\?\)\s+ON CONFLICT\(run\) DO UPDATE SET request=excluded.request,data=excluded.data$/
const saveEvents=/^INSERT INTO group_execution_events\(run,seq,data\)\s+SELECT \?,\?\+key,value FROM json_each\(\?\)$/
// Tag exactly one statement issued for the writer's own delivery target.
// A merge that updates a predecessor, clears a conflict or releases a
// recovery ticket goes through ordinary SQL and remains global.
export function saveWriterTarget(db,run,sql,...args){
  const current=progress.get(db)?.native
  if(!current||current.run!==run||!current.writer&&current.name!=='read')return db.sql(sql,...args)
  const prior=current.targetSQL
  current.targetSQL=sql
  try{return db.sql(sql,...args)}finally{current.targetSQL=prior}
}
// Private range metadata is not part of a session or sidebar projection.
// Attribute only the explicit journal statement. Unknown SQL and trigger
// side effects still count globally.
export function saveJournal(db,sql,...args){
  const current=progress.get(db)?.native
  if(!current||!current.writer&&current.name!=='read'||
     !/^(?:INSERT(?: OR IGNORE)? INTO|UPDATE|DELETE FROM) group_writer_(?:readers|ranges|journal|baselines)\b/.test(sql))
    return db.sql(sql,...args)
  const prior=current.journalSQL
  current.journalSQL=sql
  try{return db.sql(sql,...args)}finally{current.journalSQL=prior}
}
function ownReservation(current,sql,args){
  if(sql==='UPDATE group_writer_claims SET paths=?,aliases=?,localAnchor=NULL WHERE run=?')return args[2]===current.run
  if(sql==='INSERT INTO group_writer_checks(session,run,root,aliases) VALUES(?,?,?,?)')
    return args[0]===current.session&&args[1]===current.run
  if(sql==='DELETE FROM group_writer_checks WHERE id=? AND run IS ?')return args[1]===current.run
}
export function recordProgress(db,sql,args,result){
  const state=progress.get(db)
  if(!state||!result.changes)return
  // Idempotency and private calculation proofs have no UI projection. Discount exactly
  // the direct mutation, never a trigger's additional total_changes().
  if(result.changes===1&&(sql===reserveOperation||sql===confirmOperation||sql===trackOperation||sql===recordComputation)){
    state.count++
    return
  }
  const current=state.native,writer=current?.writer
  let row,liveOnly=writer
  try{
    if(current?.journalSQL===sql){
      row=current
    }else if(sql==='UPDATE jobs SET heartbeat=? WHERE run=?'&&result.changes===1){
      // A long editing burst crosses Flow's ten-second heartbeat. Changes
      // to the payload, status or an unknown run must still invalidate all.
      row=db.get(live+'s.run=?',args[1])
      liveOnly=true
    }else if(sql===auditSQL){
      if(!current||result.changes!==1||args[1]!==current.thread||args[4]!==current.name||
        !['调用工具','工具完成','工具未成功'].includes(args[3]))return
      row=current
    }else if(saveLog.test(sql)||saveEvents.test(sql)){
      row=current&&args[0]===current.run?current:db.get(owner+'s.run=?',args[0])
    }else if(current&&result.changes===1&&(current.targetSQL===sql||writer&&ownReservation(current,sql,args))){
      row=current
      liveOnly=true
    }else{
      if(result.changes!==1)return
      let id
      if(insertEvent.test(sql))id=result.lastInsertRowid
      else if(sql===finishEvent)id=args[2]
      else if(sql==='INSERT OR IGNORE INTO workspace_delivery_operations VALUES(?,?)'&&(writer||args[1]==='read'))id=args[0]
      else if(writer&&(sql==='INSERT INTO workspace_local_file_actions VALUES(?)'||
          sql==='INSERT OR IGNORE INTO workspace_write_proofs VALUES(?,?,?,?)'))id=args[0]
      else if(!writer&&sql==='INSERT OR IGNORE INTO workspace_read_proofs VALUES(?,?)')id=args[0]
      else return
      row=current?db.get(liveEvent,{'?1':id,'?2':current.run,'?3':current.name}):db.get(eventOwner,{'?1':id})
    }
  }catch{return} // Optional cache accounting must never fail a completed write.
  const sid=row?.session
  if(typeof sid!=='string'||!sid||sid.length>128)return
  if(state.sessions.size>=512&&!state.sessions.has(sid)){
    // Returning the full count to the global version invalidates every old
    // proof, even for a session that has fallen out of this bounded map.
    state.sessions.clear()
    state.count=0
    state.liveOnly=0
  }
  if(liveOnly)state.liveOnly+=result.changes
  else state.count+=result.changes
  state.sessions.set(sid,(state.sessions.get(sid)||0)+result.changes)
}

export const recordComputation='INSERT OR IGNORE INTO workspace_workflow_proofs VALUES(?,?,?,?,?)'
export const trackOperation='INSERT OR IGNORE INTO compact_scopes VALUES(?,?,?)'
export const reserveOperation=`INSERT INTO compact_actions VALUES(?,?,?,0)
  ON CONFLICT(scope,operation) DO UPDATE SET receipt=excluded.receipt,confirmed=0 WHERE ?=0`
export const confirmOperation='UPDATE compact_actions SET confirmed=1 WHERE scope=? AND operation=? AND receipt=?'
