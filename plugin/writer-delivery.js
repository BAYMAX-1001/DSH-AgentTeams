import {lstatSync,realpathSync} from 'node:fs'
import {resolve,relative,isAbsolute} from 'node:path'
import {Notice} from './notice.js'
import {requiredWrites} from './required-writes.js'
import {mergeRules,mergeVerdict} from './merge-constraints.js'
import {missingMember} from './merge-shape.js'

export function initWriterDelivery(db){
  db.db.exec('CREATE TABLE IF NOT EXISTS group_writer_rules('+
    'run TEXT PRIMARY KEY REFERENCES group_writer_claims(run) ON DELETE CASCADE,rules TEXT NOT NULL);'+
    'CREATE TABLE IF NOT EXISTS group_writer_targets('+
    'run TEXT NOT NULL REFERENCES group_writer_claims(run) ON DELETE CASCADE,path TEXT NOT NULL,'+
    'required INTEGER NOT NULL DEFAULT 0,business TEXT,shape INTEGER NOT NULL DEFAULT 0,inherited TEXT,'+
    'stamp TEXT,initial TEXT,result TEXT,event INTEGER REFERENCES workspace_tool_events(id) ON DELETE SET NULL,'+
    'large INTEGER,reviewed INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(run,path));'+
    'CREATE INDEX IF NOT EXISTS group_writer_target_stamp ON group_writer_targets(stamp,path) WHERE stamp IS NOT NULL;')
}

const targetName=(root,file)=>relative(root,file).replaceAll('\\','/')
export const fileStamp=s=>[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join(':')
function combineRules(...groups){
  const unique=new Map()
  for(const rules of groups)for(const rule of rules||[])unique.set(JSON.stringify(rule),rule)
  return unique.size>16?[{unknown:true}]:[...unique.values()]
}

// Only immutable assignments and explicit supplements create obligations.
// A scope inferred from an actual tool invocation cannot create a new one.
export function declareDelivery(db,run,root,resolveTarget,{text,goal,acceptance,replace,supplement,collaborator}){
  if(replace&&replace!==run){
    // Carry only a directly replaced, unfinished branch in this repository.
    // Its successful portion must be observed again on the new branch.
    const old=db.get('SELECT status FROM threads WHERE run=?',replace)
    if(old&&old.status!=='done'){
      db.sql('INSERT OR IGNORE INTO group_writer_rules SELECT ?,rules FROM group_writer_rules WHERE run=?',run,replace)
      db.sql("INSERT INTO group_writer_targets(run,path,required,business,shape,inherited,stamp,initial,result,event,large) "+
        "SELECT ?,path,required,CASE WHEN business IS NOT NULL THEN 'pending' END,shape,inherited,stamp,initial,result,event,large "+
        "FROM group_writer_targets WHERE run=?",run,replace)
    }
  }
  const rules=mergeRules(text,acceptance,goal)
  if(rules.length){
    const prior=db.get('SELECT rules FROM group_writer_rules WHERE run=?',run)
    const all=combineRules(prior&&JSON.parse(prior.rules),rules)
    db.sql('INSERT OR REPLACE INTO group_writer_rules VALUES(?,?)',run,JSON.stringify(all))
    if(supplement)db.sql("UPDATE group_writer_targets SET business='pending' WHERE run=? AND business IS NOT NULL",run)
  }
  for(const path of requiredWrites(text,collaborator?[]:acceptance)){
    let name=path
    try{
      const file=resolveTarget(resolve(root,path))
      const local=targetName(root,file)
      if(!local||isAbsolute(local)||/^\.\.(?:\/|$)/u.test(local))continue
      if(lstatSync(file,{throwIfNoEntry:false})?.isDirectory())continue
      name=local
    }catch{/* Keep an unresolved target pending. */}
    db.sql('INSERT INTO group_writer_targets(run,path,required) VALUES(?,?,1) '+
      'ON CONFLICT(run,path) DO UPDATE SET required=1',run,name)
  }
}

export function deliveryPrompt(db,run){
  const rows=db.all('SELECT path,required,business,event FROM group_writer_targets WHERE run=? ORDER BY path',run)
  const files=rows.filter(r=>r.required&&!r.event).map(r=>r.path)
  const review=rows.filter(r=>r.required&&r.event||r.business).map(r=>r.path)
  return (files.length?'必改文件：'+JSON.stringify(files)+'。请逐个用本地 edit 或 write 提交实际修改。':'')+
    (review.length?'先用本地 read 核对已保留的修改及合并约束，补齐未完成部分，不要重复写入：'+JSON.stringify(review)+'。':'')
}

// Fence an automatic merge before its native invocation. Lost receipts,
// evicted snapshots and an exception during validation must stay pending.
export function startMergeCheck(db,{owner,observed,merge,stamp,key}){
  // Track an assigned criterion on its author's first successful write.
  // Only an actual merge of this exact version activates it. This covers
  // an author who returned before the second member committed.
  if(!merge){
    db.sql('INSERT OR IGNORE INTO group_writer_targets(run,path) SELECT run,? FROM group_writer_rules WHERE run=?',observed,owner)
    return
  }
  const peers=db.all('SELECT r.rules,t.inherited FROM group_writer_targets t '+
    'JOIN group_writer_claims c ON c.run=t.run AND c.root=? '+
    'JOIN group_workflow_runs a ON a.run=t.run AND a.current=1 '+
    'JOIN group_workflow_runs b ON b.workflow=a.workflow AND b.run=? AND b.current=1 '+
    'LEFT JOIN group_writer_rules r ON r.run=t.run '+
    'WHERE t.path=? AND t.stamp=? AND t.event IS NOT NULL AND t.run<>?',
    key,owner,observed,stamp.split('\0')[1],owner)
  const inherited=combineRules(...peers.flatMap(r=>[JSON.parse(r.rules),JSON.parse(r.inherited)]))
  const shape=Number(missingMember(observed,merge.text)===true)
  db.sql("INSERT INTO group_writer_targets(run,path,business,shape,inherited) SELECT ?,?,'pending',?,? "+
    "WHERE ? OR EXISTS(SELECT 1 FROM group_writer_rules WHERE run=?) "+
    "ON CONFLICT(run,path) DO UPDATE SET business='pending',shape=max(shape,excluded.shape),inherited=coalesce(excluded.inherited,inherited)",
    owner,observed,shape,inherited.length?JSON.stringify(inherited):null,shape||inherited.length,owner)
}

function businessResult(row,path,text){
  if(!row.business)return null
  if(!text?.trim())return 'unknown'
  if(row.shape){
    const missing=missingMember(path,text,true)
    if(missing)return 'member'
    if(missing!==false)return 'unknown'
  }
  const rules=combineRules(JSON.parse(row.rules),JSON.parse(row.inherited))
  const status=rules.length?mergeVerdict(rules,path,text):'passed'
  return row.shape&&status==='unrelated'?'passed':status
}

// A successful native rebase proves continuity from this exact predecessor
// version. Keep the earlier author's receipt and changed-byte check intact.
// Neither a fresh ordinary write nor a changed path can extend that proof.
export function advanceMerge(db,p,post){
  const before=p.stamp.split('\0')[1],after=post.stamp.split('\0')[1]
  const rows=db.all('SELECT t.run,t.business,t.shape,t.inherited,r.rules FROM group_writer_targets t '+
    'JOIN group_writer_claims c ON c.run=t.run AND c.root=? JOIN threads j ON j.run=t.run '+
    'LEFT JOIN group_writer_rules r ON r.run=t.run '+
    "WHERE t.stamp=? AND t.path=? AND t.run<>? AND j.status='running' AND t.event IS NOT NULL",
    p.key,before,p.observed,p.owner)
  for(const row of rows){
    const verdict=businessResult(row,p.observed,p.merge.text)
    db.sql('UPDATE group_writer_targets SET stamp=?,business=? WHERE run=? AND path=? AND stamp=?',
      after,verdict,row.run,p.observed,before)
  }
}

function target(db,run,path){
  return db.get('SELECT t.*,r.rules,e.run AS writer FROM group_writer_targets t '+
    'LEFT JOIN group_writer_rules r ON r.run=t.run LEFT JOIN workspace_tool_events e ON e.id=t.event '+
    'WHERE t.run=? AND t.path=?',run,path)
}

// Called only from the successful, authorized native write proof. Retain
// digests and a verdict, never the file, the numeric values or code snippets.
export function deliveryTarget(db,run,root,file){
  const path=targetName(root,file)
  const row=target(db,run,path)
  if(!row)return
  return {
    required:row.required,business:row.business,
    record(event,before,after,{stamp,text,large}){
      const initial=row.writer===run?row.initial:before
      const verdict=businessResult(row,path,text)
      db.sql('UPDATE group_writer_targets SET event=?,initial=?,result=?,stamp=?,business=?,large=?,reviewed=1 WHERE run=? AND path=?',
        event,initial,after,stamp,verdict,Number(!!large),run,path)
    }
  }
}

// Only a fresh, version-stable observation can reuse a predecessor's
// confirmed changes. A read never substitutes for a missing write.
export function checkReadback(db,p,text){
  if(!p.shared||p.main)return
  const row=target(db,p.owner,p.observed)
  if(!row)return
  const stamp=p.stamp.split('\0')[1]
  if(row.required&&row.event&&row.stamp!==stamp)return
  if(row.business&&!text)return
  const verdict=businessResult(row,p.observed,text)
  db.sql('UPDATE group_writer_targets SET reviewed=1,business=?,stamp=? WHERE run=? AND path=?',
    verdict,stamp,p.owner,p.observed)
}

function current(root,path,stamp){
  if(!root||!stamp)return false
  try{
    const file=resolve(root,path)
    const stat=lstatSync(file,{bigint:true})
    return stat.isFile()&&stat.nlink===1n&&fileStamp(stat)===stamp&&realpathSync.native(file)===file
  }catch{return false}
}

// Settlement runs under SQLite's write transaction. Compare only pinned
// metadata here. The guarded tool already hashed the actual file contents.
export function verifyDelivery(db,run,getRoot){
  const rows=db.all("SELECT t.*,e.state,e.ended,l.event AS local,p.result AS proof FROM group_writer_targets t "+
    "LEFT JOIN workspace_tool_events e ON e.id=t.event AND e.name IN ('write','edit') "+
    "LEFT JOIN workspace_local_file_actions l ON l.event=e.id LEFT JOIN workspace_write_proofs p ON p.event=e.id "+
    "WHERE t.run=? AND (t.required OR t.business IS NOT NULL) ORDER BY path",run)
  if(!rows.length)return
  const root=getRoot()
  for(const row of rows){
    const {path,required,business}=row
    const fresh=row.reviewed&&current(root,path,row.stamp)
    const witnessed=row.local&&row.state==='done'&&row.ended&&row.result&&(row.large||row.result===row.proof)
    if(required&&(!witnessed||!fresh||row.initial===row.result)){
      const reason=!witnessed?'缺少本次分工成功写入的凭据。':row.initial===row.result?
        '写入后内容与修改前相同。':'交付版本已变化或尚未重新核对。'
      throw Object.assign(new Notice('必改文件待核对 · '+path+'。'+reason+'请先读取现有文件，保留已完成的修改，再补齐漏项。'),
        {interruption:'writer_required'})
    }
    if(business&&business!=='unrelated'&&(!witnessed||!fresh||business!=='passed')){
      const reason=fresh&&business==='member'?'合并后调用方访问了返回对象缺少的字段。':
        fresh&&business==='conflict'?'合并后的数值关系违反约定的范围。':
        !witnessed||!fresh?'合并后的写入回执或文件版本尚未核实。':'无法从合并结果核实业务约束。'
      throw Object.assign(new Notice('合并业务待核对 · '+path+'。'+reason+'请重新读取文件，按验收条件核对并修正。'),
        {interruption:'merge_business'})
    }
  }
}
