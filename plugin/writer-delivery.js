import {lstatSync,realpathSync} from 'node:fs'
import {resolve,relative,isAbsolute} from 'node:path'
import {createHash} from 'node:crypto'
import {network,changedRows} from './network-publish.js'
import {Notice} from './notice.js'
import {requiredWrites} from './required-writes.js'
import {mergeRules,mergeVerdict} from './merge-constraints.js'
import {mergeShape} from './merge-shape.js'
import {saveWriterTarget} from './poll-version.js'
import {fileStamp} from './stream-version.js'

export function initWriterDelivery(db){
  db.db.exec('CREATE TABLE IF NOT EXISTS group_writer_rules('+
    'run TEXT PRIMARY KEY REFERENCES group_writer_claims(run) ON DELETE CASCADE,rules TEXT NOT NULL);'+
    'CREATE TABLE IF NOT EXISTS group_writer_targets('+
    'run TEXT NOT NULL REFERENCES group_writer_claims(run) ON DELETE CASCADE,path TEXT NOT NULL,'+
    'required INTEGER NOT NULL DEFAULT 0,business TEXT,shape INTEGER NOT NULL DEFAULT 0,inherited TEXT,'+
    'stamp TEXT,initial TEXT,result TEXT,event INTEGER REFERENCES workspace_tool_events(id) ON DELETE SET NULL,'+
    'large INTEGER,reviewed INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(run,path));'+
    'CREATE INDEX IF NOT EXISTS group_writer_target_stamp ON group_writer_targets(stamp,path) WHERE stamp IS NOT NULL;')
  const columns=new Set(db.all('PRAGMA table_info(group_writer_targets)').map(c=>c.name))
  for(const name of ['initialKey','finalDigest','mergeDigest','followups','span'])if(!columns.has(name))
    db.db.exec('ALTER TABLE group_writer_targets ADD COLUMN '+name+' TEXT')
}

const targetName=(root,file)=>relative(root,file).replaceAll('\\','/')
export {fileStamp}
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
      db.sql("INSERT INTO group_writer_targets(run,path,required,business,shape,inherited,stamp,initial,result,event,large,initialKey,finalDigest,mergeDigest,followups,span) "+
        "SELECT ?,path,required,CASE WHEN business IS NOT NULL THEN 'pending' END,shape,inherited,stamp,initial,result,event,large,initialKey,finalDigest,mergeDigest,followups,span "+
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

// Check the final bytes even when the member reread the file and no
// rebase was needed. Only an exact predecessor with a witnessed write can
// contribute a rule. Different active workflows also need an authorized
// binding to the same team domain. Never pass task text to another member.
export function startMergeCheck(db,p,shared){
  const {owner,observed,merge,stamp,key}=p
  if(network(p.target))p.previousReceipt=target(db,owner,observed)
  const peers=db.all('SELECT r.rules,t.inherited,t.run,t.business,t.event,t.span,s.session,coalesce(w.binding,d.binding) binding,a.workflow=b.workflow AS same,'+
    'a.node,b.node AS next,b.workflow '+
    'FROM group_writer_targets t INDEXED BY group_writer_target_stamp '+
    'JOIN group_writer_claims c ON c.run=t.run AND c.root=? '+
    'JOIN team_session_runs s ON s.run=t.run JOIN team_session_runs u ON u.run=? AND u.team=s.team '+
    'LEFT JOIN group_dispatches d ON d.run=t.run '+
    'LEFT JOIN group_workflow_runs a ON a.run=t.run '+
    'LEFT JOIN group_workflow_runs b ON b.run=u.run '+
    'LEFT JOIN group_workflows w ON w.id=a.workflow '+
    'LEFT JOIN group_workflows v ON v.id=b.workflow '+
    "JOIN workspace_tool_events e ON e.id=t.event AND e.run=t.run AND e.state='done' AND e.ended IS NOT NULL "+
    'JOIN workspace_local_file_actions l ON l.event=e.id '+
    'JOIN workspace_write_proofs z ON z.event=e.id AND z.result=t.result '+
    'LEFT JOIN group_writer_rules r ON r.run=t.run '+
    "WHERE t.path=? AND t.stamp=? AND t.reviewed=1 AND t.run<>? "+
    "AND (a.run IS NULL OR (a.current=1 AND w.state='active' AND w.team=s.team AND w.session=s.session)) "+
    "AND (b.run IS NULL OR (b.current=1 AND v.state='active' AND v.team=u.team AND v.session=u.session)) "+
    "AND (a.run IS NULL OR b.run IS NULL OR w.leader=v.leader)",
    key,owner,observed,stamp.split('\0')[1],owner).filter(row=>row.same||
      // Direct/mentioned jobs do not have a workflow. Require the exact
      // live reservation as well as the current authorized team binding.
      (row.same!==null||p.livePeers?.get(row.run)===row.session)&&shared?.(row.session,row.binding))
  p.predecessors=new Map(peers.map(r=>[r.run,{event:r.event,span:r.span}]))
  const inherited=combineRules(...peers.filter(r=>r.business!=='unrelated').flatMap(r=>[JSON.parse(r.rules),JSON.parse(r.inherited)]))
  if(merge)p.shapeProblem=shapeProblem(p,merge.text,changedSpan(merge.current.text,merge.text))
  const shape=Number(!!p.shapeProblem)
  if(inherited.length&&peers.some(r=>r.same)){
    const {workflow,next}=peers[0]
    const tasks=JSON.parse(db.get('SELECT tasks FROM group_workflows WHERE id=?',workflow).tasks)
    // Do not transfer a check if any direct consumer could start from the
    // first author alone, before the latest writer passes verification.
    const independent=new Set(tasks.filter(t=>!t.after.includes(next)).flatMap(t=>t.after))
    p.transferred=new Set(peers.filter(r=>r.same&&!independent.has(r.node)).map(r=>r.run))
  }
  saveWriterTarget(db,owner,"INSERT INTO group_writer_targets(run,path,business,shape,inherited) SELECT ?,?,'pending',?,? "+
    "WHERE ? OR EXISTS(SELECT 1 FROM group_writer_rules WHERE run=?) "+
    "ON CONFLICT(run,path) DO UPDATE SET business='pending',shape=max(shape,excluded.shape),inherited=coalesce(excluded.inherited,inherited)",
    owner,observed,shape,inherited.length?JSON.stringify(inherited):null,shape||inherited.length,owner)
  // Non-mandatory JS writes can establish a producer/consumer relationship.
  // A receipt with neither a rule nor an obligation cannot gate settlement.
  if(peers.length||/\.[cm]?[jt]s$/i.test(observed))
    saveWriterTarget(db,owner,'INSERT OR IGNORE INTO group_writer_targets(run,path) VALUES(?,?)',owner,observed)
}

function businessResult(row,path,text){
  if(!row.business)return null
  if(!text?.trim())return 'unknown'
  if(row.shape){
    const result=mergeShape(path,text)
    if(result!=='passed')return result==='member'?'member':'unknown'
  }
  const rules=combineRules(JSON.parse(row.rules),JSON.parse(row.inherited))
  const status=rules.length?mergeVerdict(rules,path,text):'passed'
  if(row.inherited&&status==='unrelated')return 'unknown'
  return row.shape&&status==='unrelated'?'passed':status
}

const digest=(key,text)=>createHash('sha256').update(key).update(text).digest('hex')
const receiptKey=(run,file)=>createHash('sha256').update(JSON.stringify([run,file])).digest('hex')

// The common prefix and suffix give a conservative envelope even for a
// replacement with many edits. Keep offsets only, never the source. This
// also covers a peer whose first observation was already the new version.
function changedSpan(prior,text){
  let from=0,removed=prior.length,to=text.length
  while(from<removed&&from<to&&prior[from]===text[from])from++
  while(removed>from&&to>from&&prior[removed-1]===text[to-1]){removed--;to--}
  return {from,removed,to}
}
function preservedSpan(span,{from,removed,to}){
  if(!span)return
  const [a,b]=JSON.parse(span)
  if(b<from)return span
  if(a>removed){
    const retained=JSON.parse(span)
    retained[0]+=to-removed
    retained[1]+=to-removed
    return JSON.stringify(retained)
  }
}

// Compare both writers' offsets in the final text, irrespective of order.
// Only flag a call when the two edits touch the linked functions.
function shapeProblem(p,text,change){
  if(!/\.[cm]?[jt]s$/i.test(p.observed))return null
  const prior=[]
  for(const {span} of p.predecessors.values()){
    const kept=preservedSpan(span,change)
    if(kept)prior.push(JSON.parse(kept))
  }
  if(!prior.length)return null
  const here=fn=>change.from<fn.to&&change.to>=fn.from
  const earlier=fn=>prior.some(([a,b])=>a<fn.to&&b>=fn.from)
  const status=mergeShape(p.observed,text,(a,b)=>here(a)&&earlier(b)||here(b)&&earlier(a))
  return status==='member'||status==='unknown'?status:null
}

// The original writer still owns their receipt. Bind a retained edit to
// the peer's actual before/after hashes and to this exact authorized chain.
export function advanceMerge(db,p,post,shared){
  const after=post.stamp.split('\0')[1]
  const {prior,text}=p.continuity
  if(p.main){
    // A leader has no member task or workspace event. Only a native receipt
    // AND the stable, exact bytes read under the publish lock may advance an
    // existing member proof. Never create a contributor or transfer a rule.
    if(!p.livePeers?.size||p.confirmedLeader?.version!==after||p.confirmedLeader.text!==text)return
    return advancePredecessors(db,p,after,changedSpan(prior,text),null,shared)
  }
  const proof=db.get('SELECT t.event,t.initial,z.target,z.prior,z.result FROM group_writer_targets t '+
    "JOIN workspace_tool_events e ON e.id=t.event AND e.run=t.run AND e.state='done' AND e.ended IS NOT NULL "+
    'JOIN workspace_local_file_actions l ON l.event=e.id JOIN workspace_write_proofs z ON z.event=e.id AND z.result=t.result '+
    'WHERE t.run=? AND t.path=? AND t.stamp=? AND t.reviewed=1',p.owner,p.observed,after)
  if(!proof||proof.target!==receiptKey(p.owner,p.target)||proof.prior!==digest(proof.target,prior)||
    proof.result!==digest(proof.target,text))return
  const change=changedSpan(prior,text)
  saveWriterTarget(db,p.owner,'UPDATE group_writer_targets SET span=? WHERE run=? AND path=?',
    JSON.stringify([change.from,change.to,...network(p.target)?[changedRows(p,proof,prior,text)]:[]]),p.owner,p.observed)
  if(!p.predecessors.size)return
  const problem=p.merge?p.shapeProblem:shapeProblem(p,text,change)
  if(problem)
    saveWriterTarget(db,p.owner,'UPDATE group_writer_targets SET shape=1,business=? WHERE run=? AND path=?',problem,p.owner,p.observed)
  advancePredecessors(db,p,after,change,proof.event)
}
function advancePredecessors(db,p,after,change,event,shared){
  const before=p.stamp.split('\0')[1]
  const {prior,text,preserved}=p.continuity
  const rows=db.all('SELECT t.run,t.event,t.business,t.shape,t.inherited,t.span,t.mergeDigest,t.result,z.target,r.rules FROM group_writer_targets t '+
    'JOIN group_writer_claims c ON c.run=t.run AND c.root=? JOIN threads j ON j.run=t.run '+
    "JOIN workspace_tool_events e ON e.id=t.event AND e.run=t.run AND e.state='done' AND e.ended IS NOT NULL "+
    'JOIN workspace_local_file_actions l ON l.event=e.id '+
    'JOIN workspace_write_proofs z ON z.event=t.event AND z.result=t.result '+
    'LEFT JOIN group_writer_rules r ON r.run=t.run '+
    "WHERE t.stamp=? AND t.path=? AND t.run<>? AND j.status='running' AND t.reviewed=1",
    p.key,before,p.observed,p.owner)
  if(p.main){
    p.predecessors=new Map()
    for(const row of rows){
      const sid=p.livePeers.get(row.run)
      if(sid&&shared(sid))p.predecessors.set(row.run,{event:row.event,span:row.span})
    }
    if(!p.predecessors.size||shapeProblem(p,text,change))return
  }
  const previous=rows.length&&digest(p.key,prior),merged=rows.length&&digest(p.key,text)
  for(const row of rows){
    if(p.predecessors.get(row.run)?.event!==row.event||row.target!==receiptKey(row.run,p.target)||
      (row.mergeDigest?row.mergeDigest!==previous:row.result!==digest(row.target,prior)))continue
    const span=preservedSpan(row.span,change)
    if(!preserved&&!span)continue
    // A validated author in the same workflow keeps their original receipt.
    // The new writer now owns the combined checks. Independent workflows
    // must still gate their own consumers on the new version.
    const verdict=row.business==='passed'&&!row.shape&&p.transferred?.has(row.run)?
      row.business:businessResult(row,p.observed,text)
    db.sql("UPDATE group_writer_targets SET stamp=?,business=?,mergeDigest=?,span=?,"+
      "followups=CASE WHEN ? IS NULL THEN followups ELSE json_insert(coalesce(followups,'[]'),'$[#]',?) END WHERE run=? AND path=? AND stamp=?",
      after,verdict,merged,span??null,event,event,row.run,p.observed,before)
  }
}

function target(db,run,path){
  return db.get('SELECT t.*,r.rules,e.run AS writer,e.state,e.ended FROM group_writer_targets t '+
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
    required:row.required,business:row.business,writer:row.writer,initialKey:row.initialKey,
    record(event,before,after,{stamp,text,large,initialKey,priorStamp,finalDigest=after}){
      // A reassignment changes the receipt salt. Keep the original baseline
      // and a comparable digest without weakening the current run's proof.
      const initial=row.initial??before
      const verdict=businessResult(row,path,text)
      if(row.required&&row.event&&before===after){
        // Rewriting the same bytes can refresh a proven version. It cannot
        // claim an external edit or manufacture a missing predecessor receipt.
        if(row.reviewed&&row.stamp===priorStamp)
          saveWriterTarget(db,run,'UPDATE group_writer_targets SET stamp=?,business=?,reviewed=1 WHERE run=? AND path=?',stamp,verdict,run,path)
        return
      }
      saveWriterTarget(db,run,'UPDATE group_writer_targets SET event=?,initial=?,result=?,stamp=?,business=?,large=?,initialKey=?,finalDigest=?,mergeDigest=NULL,followups=NULL,span=NULL,reviewed=1 WHERE run=? AND path=?',
        event,initial,after,stamp,verdict,Number(!!large),initialKey,finalDigest,run,path)
    }
  }
}

// Only a fresh, version-stable observation can reuse a predecessor's
// confirmed changes. A read never substitutes for a missing write.
export function readbackTarget(db,p){
  if(!p.shared||p.main)return
  const row=target(db,p.owner,p.observed)
  if(row?.required&&(!row.event||row.state!=='done'||!row.ended))return
  return row
}

export function checkReadback(db,p,text,confirm){
  const row=readbackTarget(db,p)
  if(!row)return
  const stamp=p.stamp.split('\0')[1]
  if(row.required&&(!row.reviewed||row.stamp!==stamp)&&!confirm(row))return
  if(row.business&&!text)return
  const verdict=businessResult(row,p.observed,text)
  saveWriterTarget(db,p.owner,'UPDATE group_writer_targets SET reviewed=1,business=?,stamp=? WHERE run=? AND path=?',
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
export function verifyDelivery(db,run,getRoot,publishing){
  const rows=db.all("SELECT t.*,e.state,e.ended,l.event AS local,p.result AS proof FROM group_writer_targets t "+
    "LEFT JOIN workspace_tool_events e ON e.id=t.event AND e.name IN ('write','edit') "+
    "LEFT JOIN workspace_local_file_actions l ON l.event=e.id LEFT JOIN workspace_write_proofs p ON p.event=e.id "+
    "WHERE t.run=? AND (t.required OR t.business IS NOT NULL) ORDER BY path",run)
  if(!rows.length)return
  const root=getRoot()
  for(const row of rows){
    const {path,required,business}=row
    const fresh=row.reviewed&&current(root,path,row.stamp)
    const witnessed=row.local&&row.state==='done'&&row.ended&&row.result&&(row.large||row.result===row.proof)&&
      (!row.followups||!db.get("SELECT 1 FROM json_each(?) h LEFT JOIN workspace_tool_events e ON e.id=h.value "+
        "LEFT JOIN workspace_local_file_actions l ON l.event=e.id LEFT JOIN workspace_write_proofs z ON z.event=e.id "+
        "WHERE e.state IS NOT 'done' OR e.ended IS NULL OR l.event IS NULL OR z.event IS NULL LIMIT 1",row.followups))
    const unchanged=row.initial===(row.finalDigest??row.result)
    // A witnessed predecessor may see new bytes before the peer's native
    // result advances its proof. Never defer missing or unreviewed evidence.
    if(!fresh&&witnessed&&row.reviewed&&row.stamp&&!unchanged&&(required||business&&business!=='unrelated')){
      const wait=publishing?.(root,row)
      if(wait)return wait
    }
    if(required&&(!witnessed||!fresh||unchanged)){
      const reason=!witnessed?'缺少本次分工成功写入的凭据。':unchanged?
        '写入后内容与修改前相同。':'交付版本已变化或尚未重新核对。'
      throw Object.assign(new Notice('必改文件待核对 · '+path+'。'+reason+'请先读取现有文件，保留已完成的修改，再补齐漏项。'),
        {interruption:'writer_required'})
    }
    if(business&&business!=='unrelated'&&(!witnessed||!fresh||business!=='passed')){
      const reason=fresh&&business==='member'?'合并后调用方访问的字段缺失或类型不匹配。':
        fresh&&business==='conflict'?'合并后的数值关系违反约定的范围。':
        !witnessed||!fresh?'合并后的写入回执或文件版本尚未核实。':'无法从合并结果核实业务约束。'
      throw Object.assign(new Notice('合并业务待核对 · '+path+'。'+reason+'请重新读取文件，按验收条件核对并修正。'),
        {interruption:'merge_business'})
    }
  }
}
