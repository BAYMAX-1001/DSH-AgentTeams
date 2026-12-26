import {recordTool,publicOperation} from './execution-log.js'
import {beginWrite} from './write-proof.js'

// Keep trace data within a managed workspace task. Never store tool inputs,
// credentials, results or a model transcript in the execution ledger.
export function installEvidence(db){
  db.db.exec(`CREATE TABLE IF NOT EXISTS workspace_tool_events(
    id INTEGER PRIMARY KEY,run TEXT NOT NULL REFERENCES jobs(run),agent TEXT NOT NULL,
    slot TEXT NOT NULL,request TEXT NOT NULL,path TEXT NOT NULL,name TEXT NOT NULL,state TEXT NOT NULL,
    started INTEGER NOT NULL,ended INTEGER
  );
  CREATE INDEX IF NOT EXISTS workspace_tool_run ON workspace_tool_events(run,id);
  CREATE TABLE IF NOT EXISTS workspace_read_proofs(event INTEGER PRIMARY KEY REFERENCES workspace_tool_events(id) ON DELETE CASCADE,stamp TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS workspace_write_proofs(
    event INTEGER PRIMARY KEY REFERENCES workspace_tool_events(id) ON DELETE CASCADE,
    target TEXT NOT NULL,prior TEXT NOT NULL,result TEXT NOT NULL
  );`)
}
export function toolEvents(db){
  const active=new WeakMap()
  return {
    begin(exec,link,reason,path='',probe,write){
      if(!link.project||!link.thread||!link.agent||!['task','team'].includes(link.project.kind)||link.denied)return
      const row=db.get("SELECT s.run,s.slot,s.request FROM stages s JOIN threads t ON t.run=s.run "+
        "WHERE t.id=? AND s.agent=? AND s.state='running' AND s.request IS NOT NULL AND t.status='running' ORDER BY s.ts DESC LIMIT 1",link.thread,link.agent)
      if(!row)return
      const now=Date.now()
      const {lastInsertRowid}=db.sql('INSERT INTO workspace_tool_events(run,agent,slot,request,path,name,state,started,ended) VALUES(?,?,?,?,?,?,?,?,?)',
        row.run,link.agent,row.slot,row.request,path,String(exec.name).slice(0,120),reason?'denied':'running',now,reason?now:null)
      const ref={id:lastInsertRowid,request:row.request,run:row.run,name:exec.name}
      if(link.project.kind==='team'&&!reason&&!exec.host&&!exec.parent?.host)
        ref.label=publicOperation(exec.name,exec.arguments)
      if(!reason)active.set(exec,{...ref,probe,version:probe?.(true),
        written:write&&link.run===row.run&&beginWrite(db,row.run,write)})
      if(link.project.kind==='team')recordTool(db,ref,reason?'denied':'running',now)
    },
    end(exec,failed,current){
      const ref=active.get(exec)
      if(!ref)return
      active.delete(exec)
      const at=Date.now(),state=failed?'failed':'done'
      if(!failed&&ref.version&&ref.version===ref.probe(true)){
        const stamp=ref.probe(false)
        if(stamp)db.sql('INSERT OR IGNORE INTO workspace_read_proofs VALUES(?,?)',ref.id,stamp)
      }
      if(db.sql("UPDATE workspace_tool_events SET state=?,ended=? WHERE id=? AND state='running'",state,at,ref.id).changes){
        if(failed===false&&ref.written)ref.written(ref.id,current)
        recordTool(db,ref,state,at)
      }
    }
  }
}

export function evidence(db,d){
  const results=new Map()
  let remaining=128*1024
  for(const row of db.all("SELECT slot,substr(result,1,12001) text,length(result) size FROM stages WHERE run=? AND state='done' AND result IS NOT NULL ORDER BY ts DESC",d.run)){
    const text=row.text.slice(0,Math.min(12000,remaining))
    remaining-=text.length
    results.set(row.slot,{result:text,resultTruncated:row.size>12000||text.length<row.text.length})
  }
  const stageHistory=d.stages.map(s=>({...s,...results.get(s.slot)}))
  const tools=db.all(`SELECT e.agent,e.slot,e.name,e.path,e.started,e.ended,
    CASE WHEN e.state='running' AND (s.state IS NULL OR s.state<>'running' OR s.request IS NOT e.request OR ?<>'running') THEN 'interrupted'
      ELSE e.state END state
    FROM workspace_tool_events e LEFT JOIN stages s ON s.run=e.run AND s.slot=e.slot
    WHERE e.run=? ORDER BY e.id DESC LIMIT 100`,d.status,d.run)
  return {...d,stageHistory,tools}
}
