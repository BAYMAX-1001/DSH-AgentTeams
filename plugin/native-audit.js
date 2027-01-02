import {randomUUID} from 'node:crypto'
import {audit} from './policy.js'

// Only unclosed waves and confirmed gaps need a row. The audit trail is
// diagnostic: no recovery path here is allowed to issue work or seal a run.
const local=new Set()
const receiptKey=key=>'native-receipt:'+key
export function installNativeAudit(db){
  db.db.exec(`CREATE TABLE IF NOT EXISTS group_native_audit(
    id INTEGER PRIMARY KEY,token TEXT UNIQUE NOT NULL,run TEXT NOT NULL,thread TEXT NOT NULL,
    plan TEXT NOT NULL,batch TEXT NOT NULL,pid INTEGER NOT NULL,missing INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS native_open ON group_native_audit(id) WHERE missing=0;
    CREATE INDEX IF NOT EXISTS native_run ON group_native_audit(run,thread);`)
}

export function openNativeAudit(db,task,batch){
  const token=randomUUID()
  db.tx(()=>{
    db.sql('INSERT INTO group_native_audit(token,run,thread,plan,batch,pid) VALUES(?,?,?,?,?,?)',
      token,task.run,task.id,task.planId,batch,process.pid)
    audit(db,task.id,'调度器','原生工作流启动',task.planId+' · '+batch)
  })
  local.add(token)
  return token
}

function reconcile(db,token){
  db.tx(()=>{
    const row=db.get('SELECT * FROM group_native_audit WHERE token=? AND missing=0',token)
    if(!row)return
    if(db.get("SELECT 1 FROM events WHERE uniqueKey=? AND thread=? AND action='原生工作流回执'",receiptKey(token),row.thread)){
      db.sql('DELETE FROM group_native_audit WHERE token=?',token)
      return
    }
    db.sql('UPDATE group_native_audit SET missing=1 WHERE token=?',token)
    audit(db,row.thread,'调度器','原生工作流回执缺失',
      row.plan+' · '+row.batch+' · 未取得宿主回执，请以分工记录为准','native-gap:'+token)
  })
}

export function closeNativeAudit(db,token,task,detail){
  // Write the actual event first. If killed during cleanup, the unique key
  // distinguishes a committed receipt from an interrupted batch.
  try{
    if(audit(db,task.id,'调度器','原生工作流回执',task.planId+' · '+detail,receiptKey(token)))
      db.sql('DELETE FROM group_native_audit WHERE token=?',token)
    else reconcile(db,token)
  }catch(err){
    reconcile(db,token)
    throw err
  }finally{local.delete(token)}
}

function owned(row){
  if(row.pid===process.pid)return local.has(row.token)
  try{process.kill(row.pid,0);return true}catch(e){return e.code!=='ESRCH'}
}

// Process an indexed page per turn after startup. Never walk past sessions,
// locked files or the full events table, and never claim a live peer's wave.
export function recoverNativeAudit(db,warn){
  let timer,cursor=0
  const page=()=>{
    try{
      const rows=db.all('SELECT id,token,pid FROM group_native_audit INDEXED BY native_open WHERE missing=0 AND id>? ORDER BY id LIMIT 32',cursor)
      for(const row of rows){
        cursor=row.id
        if(!owned(row))try{reconcile(db,row.token)}catch{warn()}
      }
      if(rows.length===32)timer=setTimeout(page,25).unref()
    }catch{warn()}
  }
  timer=setTimeout(page,100).unref()
  return ()=>clearTimeout(timer)
}
