// Only count known session-local writes on this connection. SQLite still
// counts every other row (including trigger side effects) in total_changes,
// and data_version covers commits by other connections. Retain no event IDs,
// file names, tool arguments or log bodies.
const progress=new WeakMap()
export function pollVersion(db,sid,sidebar=false){
  if(!db.db||db.db.isTransaction)return
  const row=db.get('SELECT total_changes() n,(SELECT data_version FROM pragma_data_version) v')
  let state=progress.get(db)
  if(!state)progress.set(db,state={count:0,sessions:new Map()})
  // The room proof already scopes marks and ignores prompt-only notes.
  // Keep the sidebar's existing invalidation for both.
  const global=row.n-state.count-(sidebar?0:db.localChanges||0)
  return [global,row.v,state.sessions.get(sid)||0,sidebar?0:db.marksBySession?.get(sid)||0].join('/')
}

// A run belongs to one team_session_runs row. Reject stale attempts, member
// mismatches, interrupted owners and declared writers. A read receipt on an
// old writer may participate in cross-session file recovery.
const owner=`SELECT s.session FROM team_session_runs s
  JOIN threads t ON t.id=s.thread AND t.owner=s.team AND t.run=s.run AND t.status='running'
  JOIN group_writer_claims c ON c.run=s.run AND c.paths='[]'
  WHERE s.kind IN ('group','mention') AND `
const eventOwner=owner+`s.run=(SELECT run FROM workspace_tool_events WHERE id=?1)
  AND EXISTS(SELECT 1 FROM workspace_tool_events e WHERE e.id=?1 AND e.agent=s.member
    AND e.name IN ('read','read_image','grep','glob','web_search','web_fetch','group_history','group_read_attachment')
    AND e.state IN ('running','done','denied','failed','unconfirmed'))`
const insertEvent=/^INSERT INTO workspace_tool_events\([\w,\s]+\)\s*VALUES\([^()]*\)$/i
const finishEvent="UPDATE workspace_tool_events SET state=?,ended=? WHERE id=? AND state='running'"
const saveLog=/^INSERT INTO group_execution_logs VALUES\(\?,\?,\?\)\s+ON CONFLICT\(run\) DO UPDATE SET request=excluded.request,data=excluded.data$/
const saveEvents=/^INSERT INTO group_execution_events\(run,seq,data\)\s+SELECT \?,\?\+key,value FROM json_each\(\?\)$/
export function recordProgress(db,sql,args,result){
  const state=progress.get(db)
  if(!state||!result.changes)return
  let row
  try{
    if(saveLog.test(sql)||saveEvents.test(sql)){
      row=db.get(owner+'s.run=?',args[0])
    }else{
      if(result.changes!==1)return
      let id
      if(insertEvent.test(sql))id=result.lastInsertRowid
      else if(sql===finishEvent)id=args[2]
      else if(sql==='INSERT OR IGNORE INTO workspace_read_proofs VALUES(?,?)'||
        sql==='INSERT OR IGNORE INTO workspace_delivery_operations VALUES(?,?)'&&args[1]==='read')id=args[0]
      else return
      row=db.get(eventOwner,{'?1':id})
    }
  }catch{return} // Optional cache accounting must never fail a completed write.
  const sid=row?.session
  if(typeof sid!=='string'||!sid||sid.length>128)return
  if(state.sessions.size>=512&&!state.sessions.has(sid)){
    // Returning the full count to the global version invalidates every old
    // proof, even for a session that has fallen out of this bounded map.
    state.sessions.clear()
    state.count=0
  }
  state.count+=result.changes
  state.sessions.set(sid,(state.sessions.get(sid)||0)+result.changes)
}
