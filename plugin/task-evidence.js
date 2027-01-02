import {watchScope} from './test-scope.js'
import {recordTool,publicOperation,operationHint} from './execution-log.js'
import {beginWrite} from './write-proof.js'
import {beginVerification} from './peer-verification.js'
import {computationStamp} from './team-workflow-tool.js'
import {recordComputation} from './poll-version.js'
import {relative,resolve,sep} from 'node:path'

// Keep trace data within a managed workspace task. Never store tool inputs,
// credentials, results or a model transcript in the execution ledger.
export function installEvidence(db){
  db.db.exec(`CREATE TABLE IF NOT EXISTS workspace_tool_events(
    id INTEGER PRIMARY KEY,run TEXT NOT NULL REFERENCES jobs(run),agent TEXT NOT NULL,
    slot TEXT NOT NULL,request TEXT NOT NULL,path TEXT NOT NULL,name TEXT NOT NULL,state TEXT NOT NULL,
    started INTEGER NOT NULL,ended INTEGER
  );
  CREATE INDEX IF NOT EXISTS workspace_tool_run ON workspace_tool_events(run,id);
  CREATE INDEX IF NOT EXISTS workspace_tool_pending ON workspace_tool_events(run,id) WHERE ended IS NULL;
  CREATE TABLE IF NOT EXISTS workspace_local_file_actions(
    event INTEGER PRIMARY KEY REFERENCES workspace_tool_events(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS workspace_operation_hints(
    event INTEGER PRIMARY KEY REFERENCES workspace_tool_events(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('read','query','verify','build'))
  );
  CREATE TABLE IF NOT EXISTS workspace_delivery_operations(
    event INTEGER PRIMARY KEY REFERENCES workspace_tool_events(id) ON DELETE CASCADE,kind TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS workspace_read_proofs(event INTEGER PRIMARY KEY REFERENCES workspace_tool_events(id) ON DELETE CASCADE,stamp TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS workspace_workflow_proofs(
    event INTEGER PRIMARY KEY REFERENCES workspace_tool_events(id) ON DELETE CASCADE,
    run TEXT NOT NULL,request TEXT NOT NULL,branch TEXT NOT NULL,stamp TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS workspace_test_scopes(
    event INTEGER PRIMARY KEY REFERENCES workspace_tool_events(id) ON DELETE CASCADE,
    runner TEXT NOT NULL,area TEXT NOT NULL,base TEXT,inputs TEXT
  );
  CREATE TABLE IF NOT EXISTS workspace_test_inputs(event INTEGER PRIMARY KEY REFERENCES workspace_tool_events(id) ON DELETE CASCADE,stamp TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS workspace_write_proofs(
    event INTEGER PRIMARY KEY REFERENCES workspace_tool_events(id) ON DELETE CASCADE,
    target TEXT NOT NULL,prior TEXT NOT NULL,result TEXT NOT NULL
  );`)
}

// Preserve only a fixed operation category. A shell receipt means the tool
// returned successfully. It says nothing about test coverage or acceptance.
const reading=new Set(['read','read_image','glob','grep','web_search','web_fetch','group_project','group_read_attachment','group_knowledge','group_history'])
const reporting=new Set(['group_permissions','group_status','group_mention','group_progress','group_inbox','todo_write'])
function deliveryOperation(exec,write){
  if(exec.host||exec.parent?.host||exec.signal?.aborted)return
  if(reading.has(exec.name))return 'read'
  if(reporting.has(exec.name))return 'report'
  if(write){
    const path=relative(write.root,resolve(write.root,write.file)).split(sep).join('/')
    if(/^deliverables\/.*\.(?:md|mdx|txt|rst|docx?|pdf|rtf|odt|pptx?|xlsx?|csv|tsv)$/iu.test(path))return 'document'
    if(!path.startsWith('..')&&/\.(?:[cm]?[jt]sx?|vue|svelte|py|java|go|rs|php|rb|cs|c|cpp|h|html|css)$/iu.test(path))return 'code'
  }
  if(exec.name==='bash'||exec.name==='pwsh'){
    const cmd=exec.arguments?.command
    // No shell combinations, redirections, substitutions or arbitrary flags.
    if(typeof cmd==='string'&&cmd.length<=512&&!cmd.includes('..')&&
      /^(?:(?:npm|pnpm|yarn|bun)(?: run)? test|(?:node --test|pytest|python3? -m (?:pytest|unittest)|go test|cargo test|dotnet test)(?: (?:\.\/)?[\w][\w./-]*)*)$/u.test(cmd.trim()))return 'test'
  }
}
export function toolEvents(db,cwd){
  const active=new WeakMap()
  return {
    begin(exec,link,reason,path='',probe,write){
      if(!link.project||!link.thread||!link.agent||!['task','team'].includes(link.project.kind)||link.denied)return
      const row=db.get("SELECT s.run,s.slot,s.request FROM stages s JOIN threads t ON t.run=s.run "+
        "WHERE t.id=? AND s.agent=? AND s.state='running' AND s.request IS NOT NULL AND t.status='running' ORDER BY s.ts DESC LIMIT 1",link.thread,link.agent)
      if(!row)return
      // The DSH bridge re-authorizes a rebased write in a nested native
      // call. Its outer execution owns the only physical version change.
      // Trust only the bridge's live parent identity, never a callId prefix.
      const outer=write?.parent&&active.get(write.parent)
      if(!reason&&outer?.name==='write'&&exec.name==='write'&&outer.run===row.run&&
        outer.request===row.request&&exec.agent===write.parent.agent)return 'merge-child'
      const now=Date.now()
      const {lastInsertRowid}=db.sql('INSERT INTO workspace_tool_events(run,agent,slot,request,path,name,state,started,ended) VALUES(?,?,?,?,?,?,?,?,?)',
        row.run,link.agent,row.slot,row.request,path,String(exec.name).slice(0,120),reason?'denied':'running',now,reason?now:null)
      const ref={id:lastInsertRowid,request:row.request,run:row.run,name:exec.name}
      if(link.project.kind==='team'&&!reason&&!exec.host&&!exec.parent?.host){
        // Persist only the native tool origin. A host may register an
        // identically named action, which cannot inherit a local handoff.
        if(exec.name==='write'||exec.name==='edit')db.sql('INSERT INTO workspace_local_file_actions VALUES(?)',ref.id)
        ref.label=publicOperation(exec.name,exec.arguments)
        const hint=operationHint(ref.label)
        if(hint)db.sql('INSERT INTO workspace_operation_hints VALUES(?,?)',ref.id,hint)
      }
      if(!reason){
        const operation=link.project.kind==='team'&&link.run===row.run&&deliveryOperation(exec,write?.shared?undefined:write)
        active.set(exec,{...ref,probe,version:probe?.(true),operation,
          scope:link.project.kind==='team'&&link.run===row.run?watchScope(exec,link,cwd):undefined,
          verification:operation==='test'?beginVerification(exec,link,cwd):undefined,
          written:write&&link.run===row.run&&beginWrite(db,row.run,write)})
      }
      if(link.project.kind==='team')recordTool(db,ref,reason?'denied':'running',now)
    },
    computed(exec,branch){
      const ref=active.get(exec)
      if(!ref||ref.name!=='workflow'||exec.host||exec.parent?.host||
          ref.run!==branch.task.run||ref.request!==branch.request)return
      ref.branch=exec.agent.session.id
      ref.stamp=computationStamp(ref.request,exec.callId,exec.arguments)
    },
    end(exec,failed,current){
      const ref=active.get(exec)
      if(!ref)return
      active.delete(exec)
      const at=Date.now(),state=failed===true?'failed':failed===false?'done':'unconfirmed'
      if(state==='done'&&ref.version&&ref.version===ref.probe(true)){
        const stamp=ref.probe(false)
        if(stamp)db.sql('INSERT OR IGNORE INTO workspace_read_proofs VALUES(?,?)',ref.id,stamp)
      }
      if(db.sql("UPDATE workspace_tool_events SET state=?,ended=? WHERE id=? AND state='running'",state,at,ref.id).changes){
        if(ref.stamp&&state==='done'&&current?.run===ref.run&&!current.denied&&!exec.signal?.aborted&&
            exec.name===ref.name&&ref.branch&&ref.branch===exec.agent.session.id)
          db.sql(recordComputation,ref.id,ref.run,ref.request,ref.branch,ref.stamp)
        if(failed===false&&ref.written)ref.written(ref.id,current)
        if((ref.operation||ref.scope)&&failed===false&&current?.run===ref.run&&!current.denied&&!exec.signal?.aborted&&exec.name===ref.name&&
            (ref.operation!=='test'||deliveryOperation(exec)===ref.operation)){
          if(ref.operation)db.sql('INSERT OR IGNORE INTO workspace_delivery_operations VALUES(?,?)',ref.id,ref.operation)
          let inputs
          const stamp=ref.verification?.(current,parts=>{inputs=parts})
          const scope=ref.scope?.(current)
          if(scope)db.sql('INSERT OR IGNORE INTO workspace_test_scopes VALUES(?,?,?,?,?)',ref.id,scope.runner,scope.area,
            scope.base??null,stamp&&inputs?JSON.stringify(inputs):null)
          if(stamp)db.sql('INSERT OR IGNORE INTO workspace_test_inputs VALUES(?,?)',ref.id,stamp)
        }
        recordTool(db,ref,state,at)
      }
    }
  }
}

// Use one room-scoped aggregate. The monitor's last three tools cannot
// establish that an earlier write succeeded or a test followed the edit.
export function deliveryOperations(db,session,team){
  return new Map(db.all(`SELECT e.run,count(*) AS total,
    sum(CASE WHEN e.agent!=s.member OR e.state!='done' OR e.ended IS NULL OR d.accepted IS NULL OR o.kind IS NULL
        OR (o.kind IN ('document','code') AND w.event IS NULL) THEN 1 ELSE 0 END) AS unknown,
    count(*) FILTER (WHERE o.kind='read') AS reads,
    count(*) FILTER (WHERE o.kind='document') AS documents,
    count(*) FILTER (WHERE o.kind='code' AND w.prior!=w.result) AS changes,
    max(e.ended) FILTER (WHERE o.kind='code') AS written,
    max(e.started) FILTER (WHERE o.kind='test') AS tested,
    min(e.started) FILTER (WHERE o.kind='code') AS firstWriteAt,
    min(e.id) FILTER (WHERE o.kind='code') AS firstWrite,
    max(e.id) FILTER (WHERE o.kind='code') AS lastWrite,
    max(e.id) FILTER (WHERE o.kind='test') AS lastTest
    FROM team_session_runs s JOIN workspace_tool_events e ON e.run=s.run
    LEFT JOIN group_deliveries d ON d.run=e.run AND d.request=e.request
    LEFT JOIN workspace_delivery_operations o ON o.event=e.id
    LEFT JOIN workspace_write_proofs w ON w.event=e.id
    WHERE s.session=? AND s.team=? AND s.kind='group' GROUP BY e.run`,session,team).map(r=>[r.run,r]))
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
