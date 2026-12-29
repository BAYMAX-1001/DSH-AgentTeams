import {realpathSync,statSync} from 'node:fs'
import {isAbsolute,relative,resolve,posix,dirname,basename} from 'node:path'
import {createHash} from 'node:crypto'
import {bindingInfo} from './browser-locations.js'
import {normalizeScopes,overlap} from './control.js'
import {need,Notice} from './notice.js'
import {mergeBridge,mergeFile} from './group-merge-bridge.js'
import {currentDeadline} from './deadline.js'
import {resumeReadOnly} from './resume-runtime.js'

export const writerWait='同一文件已有并行修改'
export const missingWrite='写入回执待核对，请在原团队会话中重新读取文件，确认实际修改。禁止自动重放。'
const changed='文件版本已变化或无法核实。本次未写入，请重新读取最新文件并合并已有修改。'
const elapsed='等待文件超时，本次未写入，请先核对当前文件和原分工。'
const cycle='文件写入相互等待，本次未写入。请先完成已有分工，核对文件后再安排后续修改。'
export class WriterBusy extends Notice{
  constructor(owner,name,watch=owner){
    super(writerWait+'，等待'+name+'释放文件后自动核对。其他工作可继续。')
    this.owner=owner
    this.watch=watch
  }
}
// Only a user-initiated check of an unstarted workflow node can return
// this decision. It is not an instruction to retry the interrupted job.
export class WriterReview extends Notice{
  constructor(review){
    super(writerWait+'，请核对旧分工的操作结果后继续计划。')
    this.review=review
  }
}
export const scopeSchema={type:'array',maxItems:16,items:{type:'string'},description:'可能修改文件时请声明预计写入的仓库相对文件或目录。只读留空。仅协调分工，不授予权限，不能隔离命令写入'}
const hash=value=>createHash('sha256').update(value).digest('hex')
const fold=value=>value.normalize('NFC').toLowerCase()
const action=/修改|修正|修复|修补|补上|补齐|补全|编辑|重写|重构|覆盖|删除|更新|改写|改成|改为|更改|调整|新增|增加|添加|替换|写入|新建|移除|\b(?:edit|modify|rewrite|delete|update|write|fix|patch|refactor|change|add|create|remove|replace)\b/giu
const readOnly=/只读|(?:仅|只)(?:核对|分析|检查|评审|复核)|(?:禁止|不要|请勿|不得|无需|不允许|不必|不用|不|别)\s*(?:直接)?(?:改|写|修|补|编辑|更新|删除)|\b(?:read[- ]only|do not|don't|never)\b/iu
const inspection=/^(?:请)?(?:先)?(?:分析|检查|核对|评审|复核|解释|讨论|查看|读取|审查|排查|review\b|inspect\b|check\b)/iu
const thenWrite=/(?:并且?|然后|接着|再|后|同时|顺便|\b(?:and|then)\b)\s*(?:直接|立即|顺便)?$/iu
const file=/[\x60"'“]([^\x60"'”\n]+)[\x60"'”]|(?<![\p{L}\p{N}_.@/\\-])(?:[\p{L}\p{N}_.@/\\-]+\.[a-z][a-z0-9]{0,11}|[\p{L}\p{N}_.@-]+(?:[/\\][\p{L}\p{N}_.@-]+)+[/\\]?)(?=[\s的中里内下、：:。()（）]|$)/giu

// Extract candidate paths only from the assignment. Quoted history, private
// output and the task's acceptance criteria never authorize a write.
function intent(text){
  text=String(text??"")
  const paths=new Set()
  let writes=false,privateOnly=false
  for(const clause of text.replace(/^\s*>.*$|\x60\x60\x60[\s\S]*?\x60\x60\x60/gmu,'').split(/[，,。；;\n]/u)){
    const part=clause.trim()
    if(readOnly.test(part)||/^[“「『"]/.test(part))continue
    // “检查修复方案” is a review. “检查并修复” also schedules a write.
    if(![...part.matchAll(action)].some(m=>!inspection.test(part)||thenWrite.test(part.slice(0,m.index))))continue
    writes=true
    const rest=part.replace(inspection,'').replace(action,' ').replace(/^(?:请|把|将|给|在|对|先|直接|同时|并|然后|再|文件|\s)+/u,'')
    for(const m of rest.matchAll(file)){
      const raw=(m[1]||m[0]).replaceAll('\\','/')
      if(!/[./]/.test(raw)||/^[/~]|[<>:"|?*\x00-\x1f]/.test(raw))continue
      const path=posix.normalize(raw).replace(/\/$/,'')
      if(/^(?:deliverables|artifacts)\//i.test(path)){privateOnly=true;continue}
      if(!/^\.\.(?:\/|$)/.test(path)&&path!=='.'&&path.length<=300)paths.add(path)
      if(paths.size>32)return {paths:['.'],writes:true}
    }
  }
  return {paths:[...paths],writes:writes&&!privateOnly}
}
export function writePaths(text,writeScopes=[]){
  return [...new Set([...normalizeScopes(writeScopes),...intent(text).paths])]
}

function location(room,sid){
  const route=room.workspace.route(sid)
  if(route?.kind!=='team'||!route.workspace)return {}
  const binding=bindingInfo(room,route)
  const path=binding?binding.path:route.workspace
  if(!path)return {}
  try{return {root:realpathSync.native(path),bound:!!binding}}
  catch{return {}}
}
export const writerRoot=(room,sid)=>location(room,sid).root

// Resolve the longest existing parent too, so a yet-to-be-created file
// below a junction and the same file at its real path share one claim.
function canonical(file){
  const tail=[]
  for(let current=file;;current=dirname(current)){
    try{return {real:realpathSync.native(current),tail}}
    catch(e){
      if(!['ENOENT','ENOTDIR'].includes(e.code)||dirname(current)===current)throw e
      tail.unshift(basename(current))
    }
  }
}
function resolved(file){
  const {real,tail}=canonical(file)
  return resolve(real,...tail)
}

function aliases(root,paths){
  const keys=new Set(paths)
  let existing=false
  for(const path of paths){
    const {real,tail}=canonical(resolve(root,path))
    const name=relative(root,real)
    need(!isAbsolute(name)&&!/^\.\.(?:[\\/]|$)/.test(name),'写入路径指向仓库外，请先核对目录')
    if(name)existing=true
    keys.add([name,...tail].filter(Boolean).join('/').replaceAll('\\','/')||'.')
    if(!tail.length){
      const stat=statSync(real,{bigint:true,throwIfNoEntry:false})
      if(stat?.isFile()&&stat.ino)keys.add(':file/'+stat.dev+'/'+stat.ino)
    }
  }
  return {keys:[...keys],existing}
}

export function initWriters(db){
  db.db.exec(`CREATE TABLE IF NOT EXISTS group_writer_claims(
    generation INTEGER PRIMARY KEY AUTOINCREMENT,run TEXT UNIQUE NOT NULL REFERENCES team_session_runs(run) ON DELETE CASCADE,
    root TEXT NOT NULL,paths TEXT NOT NULL,aliases TEXT NOT NULL,localAnchor TEXT);
    CREATE INDEX IF NOT EXISTS group_writer_root ON group_writer_claims(root) WHERE paths!='[]';
    CREATE TABLE IF NOT EXISTS group_writer_queue(
      run TEXT PRIMARY KEY REFERENCES team_session_runs(run) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS group_writer_checks(
      id INTEGER PRIMARY KEY AUTOINCREMENT,session TEXT NOT NULL,run TEXT,root TEXT NOT NULL,aliases TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS group_writer_check_root ON group_writer_checks(root);
    CREATE TABLE IF NOT EXISTS group_writer_retired(
      generation INTEGER PRIMARY KEY REFERENCES group_writer_claims(generation) ON DELETE CASCADE,
      interruptedAt INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS group_writer_readbacks(
      checkId INTEGER PRIMARY KEY,generation INTEGER NOT NULL REFERENCES group_writer_claims(generation) ON DELETE CASCADE,
      interruptedAt INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS group_merge_conflicts(
      run TEXT NOT NULL REFERENCES team_session_runs(run) ON DELETE CASCADE,
      path TEXT NOT NULL,reason TEXT NOT NULL,PRIMARY KEY(run,path));
    CREATE TEMP TABLE IF NOT EXISTS group_main_writes(
      id INTEGER PRIMARY KEY AUTOINCREMENT,session TEXT NOT NULL,root TEXT NOT NULL,aliases TEXT NOT NULL);`)
}

// The queue records unstarted jobs, never an instruction to replay a tool.
// Only live JS calls have continuations. A restart cannot recreate one.
const states=new WeakMap()
function state(db){
  if(!states.has(db))states.set(db,{waiters:new Set(),preparing:new Map(),active:new Map()})
  return states.get(db)
}
export function writerWaiting(db,run){
  for(const w of states.get(db)?.waiters||[])if(w.run===run)return w.reason
}
// A fallback for a lost settlement signal. Never use this hint to grant a
// write. Each newly eligible step must still claim the file in a transaction.
export function writerHolding(db,watch){
  // One session can have several independent writes. Track the specific
  // reservation without retaining a tool call, its arguments or its path.
  if(watch.mainWrite)return !!db.get('SELECT 1 FROM group_main_writes WHERE id=?',watch.mainWrite)
  if(typeof watch==='symbol'){
    for(const p of states.get(db)?.preparing.values()||[])if(p.watch===watch)return true
    return false
  }
  return !!db.get(`SELECT 1 FROM team_session_runs s JOIN threads t ON t.id=s.thread AND t.run=s.run
    WHERE s.run=? AND t.status IN ('queued','running','recovering','approval')`,watch)
}
export function wakeWriters(db,owner){
  const current=states.get(db)
  if(!current)return
  if(owner&&!db.get("SELECT 1 FROM threads WHERE run=? AND status='running'",owner)){
    current.forget?.(owner)
    // A finished branch cannot keep a live lock. Unconfirmed writes still
    // have a durable group_writer_checks marker until the team verifies them.
    for(const [exec,p] of current.preparing)if(p.owner===owner)current.preparing.delete(exec)
    for(const [id,run] of current.active)if(run===owner)current.active.delete(id)
  }
  for(const w of current.waiters)if(!owner||owner===w.owner||owner===w.run)w.wake()
}
// Include synchronous group_mention calls. A parent cannot finish while its
// child is waiting for it, even if the parent has no outstanding write call.
function circular(db,run,owner){
  const seen=new Set(),todo=[owner]
  while(todo.length){
    const next=todo.pop()
    if(next===run)return true
    if(seen.has(next))continue
    seen.add(next)
    for(const w of state(db).waiters)if(w.run===next)todo.push(w.owner)
    for(const child of db.all(`SELECT j.run FROM group_jobs j JOIN threads t ON t.run=j.run
      WHERE j.parent=? AND t.status='running'`,next))todo.push(child.run)
  }
  return false
}
async function waitUntilFree(room,run,signal,until,claim){
  const {db}=room,{waiters}=state(db)
  let waiting=false
  for(;;){
    signal?.throwIfAborted()
    need(!room.closing&&!room.flow?.closing&&db.db.isOpen!==false,'服务正在停止，本次未写入。')
    if(waiting)need(until()>Date.now(),elapsed)
    try{return db.tx(claim)}
    catch(error){
      if(!(error instanceof WriterBusy))throw error
      need(!circular(db,run,error.owner),cycle)
      waiting=true
      const remaining=until()-Date.now()
      need(remaining>0,elapsed)
      await new Promise(resolve=>{
        const entry={run,owner:error.owner,reason:error.message,wake(){
          waiters.delete(entry)
          clearTimeout(timer)
          signal?.removeEventListener('abort',entry.wake)
          resolve()
        }}
        // Another process may release a durable claim without notifying us.
        const timer=setTimeout(entry.wake,Math.min(remaining,2000))
        waiters.add(entry)
        signal?.addEventListener('abort',entry.wake,{once:true})
      })
    }
  }
}

function sharedPaths(root,left,right){
  let match=false
  for(const a of left)for(const b of right){
    if(!overlap({writeScopes:[a]},{writeScopes:[b]}))continue
    if(a!==b||!mergeFile(root,a))return false
    match=true
  }
  return match
}

// A matching, closed delivery is required even for a legacy declaration.
// Scope retirement never marks its owner successful or replays the turn.
function retireInterrupted(room,sid,row,reviews){
  const {db}=room
  if(!room.group?.control||room.flow?.active.has(row.thread)||row.pid!=null||
    row.team!==room.workspace.route(sid)?.team||row.team!==room.workspace.route(row.session)?.team||
    room.group.control.isPaused(row.session,row.run))return false
  const receipt=db.get(`SELECT d.branch FROM stages s
    JOIN group_deliveries d ON d.run=s.run AND d.request=s.request AND d.accepted IS NOT NULL
    JOIN links l ON l.thread=? AND l.agent=s.agent AND l.session=d.branch
    JOIN work_times w ON w.run=s.run AND w.request=s.request AND w.agent=s.agent AND w.ended>=w.started
    WHERE s.run=? AND s.agent=? AND s.state IN ('failed','done')`,row.thread,row.run,row.member)
  if(!receipt)return false
  const agent=room.ctx?.agents?.get?.(receipt.branch)
  if(agent&&(agent.status!=='idle'||agent.inbox?.nextStep?.length||agent.inbox?.nextTurn?.length))return false
  if(db.get(`SELECT 1 FROM group_writer_checks WHERE run=?
    UNION ALL SELECT 1 FROM group_merge_conflicts WHERE run=?
    UNION ALL SELECT 1 FROM group_deliveries WHERE run=? AND accepted IS NULL
    UNION ALL SELECT 1 FROM stages WHERE run=? AND state NOT IN ('failed','done')
    UNION ALL SELECT 1 FROM work_times WHERE run=? AND ended IS NULL
    UNION ALL SELECT 1 FROM jobs WHERE run=? AND waiting IS NOT NULL`,...Array(6).fill(row.run)))return false
  const events=db.all(`SELECT e.agent,e.name,e.state,e.started,e.ended,l.event AS local,d.branch,o.kind,
    p.target,p.prior,p.result FROM workspace_tool_events e
    LEFT JOIN workspace_local_file_actions l ON l.event=e.id
    LEFT JOIN workspace_write_proofs p ON p.event=e.id
    LEFT JOIN workspace_delivery_operations o ON o.event=e.id
    LEFT JOIN group_deliveries d ON d.run=e.run AND d.request=e.request WHERE e.run=? ORDER BY e.id LIMIT 513`,row.run)
  if(events.length>512||db.get("SELECT count(*) n FROM events WHERE thread=? AND action='调用工具'",row.thread).n>events.length||
    !events.length&&db.get("SELECT 1 FROM stages WHERE run=? AND json_extract(info,'$.calledTools')",row.run))return false
  let writes=0,unknown=0,unclassified=0
  for(const e of events){
    if(e.agent!==row.member||e.branch!==receipt.branch)return false
    if(e.state==='denied')continue
    const complete=e.state==='done'&&e.ended!=null&&e.ended>=e.started
    if(complete&&e.kind&&(resumeReadOnly(e.name)||e.name==='group_progress'))continue
    // Older ledgers recorded a command's completion without a local
    // operation classification. Completion alone never proves its effects.
    if(complete&&reviews&&(resumeReadOnly(e.name)||['pwsh','bash','shell','group_progress'].includes(e.name))){
      unclassified++
      continue
    }
    // A host can register a tool named "read" or "write". Require the
    // original local ledger, never just its tool name or a text reply.
    if(!e.local||!['write','edit'].includes(e.name))return false
    writes++
    if(!complete||!e.target||!e.prior||!e.result)unknown++
  }
  const log=room.group.monitor?.log?.read(row.run),checkpoint=log?.checkpoint?.writes
  if(checkpoint?.drifted||log?.risky&&!writes&&!unclassified||log?.unconfirmed&&!unknown)return false
  if(unknown||checkpoint?.unconfirmed){
    const {n}=db.get('SELECT count(*) n FROM group_writer_readbacks WHERE generation=? AND interruptedAt=?',
      row.generation,row.updated)
    if(n<unknown||n<checkpoint?.unconfirmed)return false
  }
  if(unclassified){
    reviews.push({row,actions:unclassified,stamp:hash(JSON.stringify([row,events,checkpoint]))})
    return true
  }
  db.sql('INSERT OR REPLACE INTO group_writer_retired VALUES(?,?)',row.generation,row.updated)
  return true
}

function reviewInterrupted(db,sid,root,key,paths,check,reviews){
  const declared=[...new Set(reviews.flatMap(r=>JSON.parse(r.row.paths)))]
  // Do not read file contents or send another session's filenames. Bind
  // the confirmation to the reviewed generation and current file metadata.
  const files=[...new Set([...declared,...paths])]
  const stats=root?files.map(file=>{
    const path=resolve(root,file),s=statSync(path,{bigint:true,throwIfNoEntry:false})
    return [file,resolved(path),s&&[s.dev,s.ino,s.size,s.ctimeNs,s.mtimeNs].map(String)]
  }):files
  const token=hash(JSON.stringify([check.ticket,key,stats,reviews.map(r=>r.stamp)]))
  if(check.approval!==token)throw new WriterReview({token,count:reviews.length,
    actions:reviews.reduce((n,r)=>n+r.actions,0),paths,
    owners:reviews.filter(r=>r.row.session===sid).map(r=>r.row.run)})
  // Inside the new node's claim transaction. A later failed check or
  // dispatch rolls this back together with the new run.
  for(const {row} of reviews){
    db.sql('INSERT OR REPLACE INTO group_writer_retired VALUES(?,?)',row.generation,row.updated)
    db.sql('INSERT INTO events(ts,thread,actor,action,detail) VALUES(?,?,?,?,?)',
      Date.now(),row.thread,'用户','核对并解除中断占用','仅解除历史文件占用，保留原分工状态。')
  }
}

function checkOwners(room,sid,root,key,keys,{run,replace,plan,stage,local,main,exec,reviewed,paths,share,recheckFile}={}){
  const {db}=room
  const {preparing,active}=state(db)
  for(const [other,p] of preparing){
    if(other===exec||key!==p.key)continue
    if(overlap({writeScopes:keys},{writeScopes:p.keys}))
      throw new WriterBusy(p.owner,p.main?'负责人':p.sid===sid&&p.name||'其他成员',p.watch??=Symbol())
  }
  // A pre-upgrade job has no declaration. Reconstruct only live jobs
  // from their original inputs, never from an assistant reply or a note.
  for(const prior of db.all(`SELECT s.run,s.session,s.request,j.payload,r.node,w.tasks FROM team_session_runs s
    JOIN threads t ON t.id=s.thread AND t.run=s.run JOIN jobs j ON j.run=s.run
    LEFT JOIN group_workflow_runs r ON r.run=s.run AND r.current=1
    LEFT JOIN group_workflows w ON w.id=r.workflow AND w.team=s.team AND w.session=s.session
    WHERE s.run!=? AND s.kind IN ('mention','group') AND t.status IN ('queued','running','recovering','approval','interrupted')
      AND NOT EXISTS(SELECT 1 FROM group_writer_claims c WHERE c.run=s.run)`,run||'')){
    const node=prior.tasks&&JSON.parse(prior.tasks).find(t=>t.id===prior.node)
    reserveWriter(room,prior.session,prior.run,{legacy:true,readOnly:prior.request?.startsWith('["leader-review","review",'),
      text:node?.duty||node?.task||JSON.parse(prior.payload).text||'',
      writeScopes:node?.writeScopes,kind:node?.kind,collaborator:!!(node?.stageId&&node.duty)})
  }
  const rows=db.all(`SELECT c.run,c.generation,s.session,s.team,s.thread,s.member,t.updated,t.pid,c.paths,c.aliases,c.localAnchor,g.root plan,g.stage,p.name,t.status FROM group_writer_claims c
    JOIN team_session_runs s ON s.run=c.run JOIN threads t ON t.id=s.thread AND t.run=s.run
    LEFT JOIN group_steps g ON g.run=c.run
    LEFT JOIN profiles p ON p.id=s.member AND s.session=?
    WHERE c.root=? AND c.paths!='[]' AND (t.status IN ('queued','running','recovering','approval')
      OR (t.status='interrupted' AND EXISTS(SELECT 1 FROM group_deliveries d WHERE d.run=t.run)
        AND NOT EXISTS(SELECT 1 FROM group_controls h WHERE h.run=t.run AND h.stopped=1)
        AND NOT EXISTS(SELECT 1 FROM group_writer_retired x WHERE x.generation=c.generation AND x.interruptedAt=t.updated)
        AND NOT EXISTS(SELECT 1 FROM group_workflow_runs r WHERE r.run=t.run AND r.current=0)
        AND coalesce(g.current,1)=1 AND coalesce(g.skipped,0)=0))
    AND NOT EXISTS(SELECT 1 FROM group_writer_queue q WHERE q.run=t.run)
    AND NOT EXISTS(SELECT 1 FROM group_replacements r WHERE r.previousRun=t.run)
    AND NOT EXISTS(SELECT 1 FROM group_main_handoffs h WHERE h.run=t.run) ORDER BY c.generation`,sid,key)
  const refreshed=new Map(),shared=new Map(),reviews=recheckFile?.ticket?[]:null
  for(const row of rows){
    if(row.run===replace||row.plan&&row.plan===plan&&row.stage!==stage)continue
    if(local&&row.localAnchor&&local!==row.localAnchor)continue
    // A link or its target may have appeared since the original claim.
    const held=JSON.parse(row.aliases)
    if(root){
      if(!refreshed.has(row.paths))refreshed.set(row.paths,aliases(root,JSON.parse(row.paths)).keys)
      held.push(...refreshed.get(row.paths))
    }
    if(!overlap({writeScopes:keys},{writeScopes:held}))continue
    if(row.status==='interrupted'){
      if(recheckFile&&retireInterrupted(room,sid,row,reviews))continue
      if(recheckFile&&db.get('SELECT 1 FROM group_writer_checks WHERE run=?',row.run))throw new Notice(missingWrite)
      throw new Notice(writerWait+'，原分工已中断。'+(recheckFile?'请先核对原分工的执行记录和文件，未自动重发。':'请在主会话核对后继续计划。'))
    }
    // Overlapping declarations can run together within one live team.
    // Directory-wide and ambiguous claims keep their exclusive semantics.
    if(share&&row.session===sid&&row.status!=='recovering'){
      if(!shared.has(row.paths))shared.set(row.paths,sharedPaths(root,paths,JSON.parse(row.paths)))
      if(shared.get(row.paths))continue
    }
    throw new WriterBusy(row.run,row.name||'其他成员')
  }
  for(const row of db.all('SELECT id,session,aliases FROM group_main_writes WHERE root=?',key)){
    if(main&&row.session===sid)continue
    if(overlap({writeScopes:keys},{writeScopes:JSON.parse(row.aliases)}))
      throw new WriterBusy('main:'+row.session,'负责人',{mainWrite:row.id})
  }
  for(const row of db.all('SELECT * FROM group_writer_checks WHERE root=?',key)){
    if(reviewed&&replace&&row.run===replace&&run!==replace)continue
    if(active.has(row.id)&&(main?!row.run&&row.session===sid:run===row.run))continue
    need(!overlap({writeScopes:keys},{writeScopes:JSON.parse(row.aliases)}),missingWrite)
  }
  if(reviews?.length)reviewInterrupted(db,sid,root,key,paths,recheckFile,reviews)
  else need(!recheckFile?.approval,'文件占用已变化，请重新检查计划。')
}

// This runs within Store.begin or the caller's BEGIN IMMEDIATE. The run is
// the durable owner. A pause, missing heartbeat or lost receipt never frees
// an active write. A confirmed replacement inherits the declared scope.
export function reserveWriter(room,sid,run,write={}){
  const db=room.db
  const {root,bound}=location(room,sid)
  const key=hash(root?fold(root):'session:'+sid)
  const text=write.text??db.get("SELECT json_extract(payload,'$.text') text FROM jobs WHERE run=?",run).text
  const before=write.replace&&db.get('SELECT * FROM group_writer_claims WHERE run=?',write.replace)
  const inferred=write.observed?{paths:[write.observed]}:write.readOnly?{paths:[]}:intent(text)
  // A collaborative step has only one shared declaration. Its explicitly
  // read-only reviewer should not inherit the other members' write scope.
  const reviewing=write.collaborator&&!inferred.writes&&(inspection.test(text)||readOnly.test(text))
  const declared=reviewing?[]:normalizeScopes(write.writeScopes)
  if(write.supplement&&!inferred.paths.length&&!inferred.writes)return
  const paths=[...new Set([...declared,...inferred.paths,...before?JSON.parse(before.paths):[]])]
  if(!paths.length&&bound&&(inferred.writes||['develop','fix'].includes(write.kind)&&
    !write.readOnly&&!readOnly.test(text)&&!inspection.test(text)))paths.push('.')
  const {keys,existing}=root?aliases(root,paths):{keys:paths}
  // With no repository, actual shared file or declared scope, bare filenames
  // in unrelated questions may refer to independent private work.
  const local=!bound&&!existing&&!declared.length&&!before&&write.anchor?JSON.stringify([sid,write.anchor]):null
  // The next manual stage has not become eligible yet. Do not let it
  // take a lock that an earlier stage in a different plan may still need.
  let waiting=!!(write.queue&&write.plan&&write.stage>1&&paths.length)
  if(paths.length&&!write.legacy){
    need(!before||before.root===key,'原分工仓库已变化，请先核对写入范围')
    // Keep all previous claims, but a missing receipt for one file cannot
    // turn a newly observed write to an unrelated file into a conflict.
    const incoming=write.supplement&&inferred.paths.length?
      root?aliases(root,inferred.paths).keys:inferred.paths:keys
    const share=state(db).merge&&!write.legacy&&(!write.supplement||!!write.sharedTool)
    try{checkOwners(room,sid,root,key,incoming,{...write,run,local,share,paths:write.observed?[write.observed]:paths})}
    catch(error){
      if(!write.queue||!(error instanceof WriterBusy))throw error
      waiting=true
    }
  }
  if(write.preview)return
  if(write.supplement&&before){
    db.sql('UPDATE group_writer_claims SET paths=?,aliases=?,localAnchor=NULL WHERE run=?',JSON.stringify(paths),JSON.stringify(keys),run)
    return
  }
  db.sql('INSERT INTO group_writer_claims(run,root,paths,aliases,localAnchor) VALUES(?,?,?,?,?)',
    run,key,JSON.stringify(paths),JSON.stringify(keys),local)
  if(waiting)db.sql('INSERT INTO group_writer_queue VALUES(?)',run)
  if(before&&write.reviewed&&write.replace!==run)db.sql('DELETE FROM group_writer_checks WHERE run=?',write.replace)
}

export function waitForDeclaration(room,task,actor,signal){
  const {db}=room,{run,parentSession:sid}=task
  if(!db.get('SELECT 1 FROM group_writer_queue WHERE run=?',run))return
  const until=Date.now()+1000*Math.min(actor.timeout||900,task.snap.timeout||900,
    actor.totalTimeout||Infinity,task.snap.totalTimeout||Infinity)
  return waitUntilFree(room,run,signal,()=>until,()=>{
    validateWriter(room,sid,run)
    const c=db.get(`SELECT c.*,g.root plan,g.stage FROM group_writer_claims c
      JOIN threads t ON t.run=c.run AND t.status='running' LEFT JOIN group_steps g ON g.run=c.run
      WHERE c.run=?`,run)
    need(c&&!room.group.control.isStopped(sid,run),invalid)
    const root=writerRoot(room,sid)
    const keys=JSON.parse(c.aliases)
    if(root)keys.push(...aliases(root,JSON.parse(c.paths)).keys)
    checkOwners(room,sid,root,c.root,keys,{run,plan:c.plan,stage:c.stage,local:c.localAnchor,paths:JSON.parse(c.paths),share:state(db).merge})
    need(db.sql('DELETE FROM group_writer_queue WHERE run=?',run).changes,invalid)
  }).catch(error=>{
    if(db.db.isOpen!==false)db.sql('DELETE FROM group_writer_queue WHERE run=?',run)
    throw error
  })
}

export function writerPrompt(db,run){
  const claim=db.get("SELECT paths FROM group_writer_claims WHERE run=?",run)
  if(claim)return (claim.paths==='[]'?'':'协调中的预计写入范围：'+claim.paths+'。')+
    '修改前用本地 read 读取最新文件，优先用 edit 精确修改自己的部分。团队内同一文件可并行分工，互不重叠的改动会尝试自动合并。冲突时保留文件，向负责人报告位置及双方意图，勿强行覆盖。版本不明须重读，缺回执先核对，不重复执行。不授予额外权限。命令、补丁等未核实目标的操作不保证隔离，变更范围前先报告。'
}

export function checkWriterDelivery(db,run){
  const pending=db.get('SELECT path,reason FROM group_merge_conflicts WHERE run=? ORDER BY path LIMIT 1',run)
  if(pending)throw new Notice('文件合并待核对 · '+pending.path+'。'+pending.reason)
}

export function validateWriter(room,sid,run){
  const claim=room.db.get('SELECT root FROM group_writer_claims WHERE run=?',run)
  if(!claim)return
  const root=writerRoot(room,sid)
  need(claim.root===hash(root?fold(root):'session:'+sid),'仓库已变化，请核对原分工和写入范围')
  need(!room.db.get('SELECT 1 FROM group_replacements WHERE previousRun=? UNION ALL SELECT 1 FROM group_main_handoffs WHERE run=?',run,run),
    '本次写入分工已被接管，旧回复仅供参考')
}

const invalid='写入请求或原分工已变化，请核对当前成员和任务'
function currentWriter(room,link,session,sid){
  const {db}=room
  const {run,thread,agent}=link
  validateWriter(room,sid,run)
  const row=db.get(`SELECT d.request,g.root plan,g.stage FROM team_session_runs s
    JOIN threads t ON s.thread=t.id AND t.run=s.run AND t.owner=s.team AND t.status='running'
    JOIN links l ON l.thread=t.id AND l.agent=s.member AND l.session=?
    JOIN stages a ON a.run=s.run AND a.agent=s.member AND a.state='running'
    JOIN group_deliveries d ON d.run=s.run AND d.branch=l.session AND d.request=a.request
    LEFT JOIN group_steps g ON g.run=s.run
    LEFT JOIN group_workflow_runs w ON w.run=s.run
    LEFT JOIN group_controls c ON c.run=s.run
    WHERE s.run=? AND s.session=? AND s.member=? AND s.thread=? AND s.kind IN ('mention','group')
      AND coalesce(g.current,1)=1 AND coalesce(w.current,1)=1 AND coalesce(g.skipped,0)=0
      AND coalesce(c.paused,0)=0 AND coalesce(c.stopped,0)=0`,session.id,run,sid,agent,thread)
  need(row,invalid)
  const request=session.snapshotEvents?.().findLast(e=>e.type==='user/message'&&e.data?.source?.rpcId)?.data.source.rpcId
  need(!request||request===row.request||db.get('SELECT 1 FROM group_notes WHERE run=? AND branch=? AND request=?',run,session.id,request),invalid)
  return row
}

function inside(root,file){
  if(!root)return
  const part=relative(root,file).replaceAll('\\','/')
  if(part&&!isAbsolute(part)&&!/^\.\.(?:\/|$)/.test(part))return part
}

// Compare metadata only. A write grant never implies permission to read
// content, and an atomic replacement must invalidate even a same-size file.
function version(file){
  const s=statSync(file,{bigint:true,throwIfNoEntry:false})
  if(!s)return '-'
  need(s.isFile(),changed)
  return [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join(':')
}
const failure=e=>e instanceof Notice?e.message:'无法核对本次写入范围，请确认原分工后重试'
const mainTeam=link=>link.workspace?.kind==='team'&&link.scope==='ws-team'
const localTool=(link,exec)=>!exec.host&&!exec.parent?.host&&(mainTeam(link)||link.project?.kind==='team')
const writeTool=exec=>exec.name==='write'||exec.name==='edit'

export function writerGuard(room,cwd,ctx,canRead){
  const {db}=room,{preparing,active}=state(db)
  const bridge=mergeBridge(ctx,canRead)
  state(db).merge=!!bridge
  state(db).forget=bridge?.forget
  const pending=new WeakMap(),reads=new WeakMap(),seen=new WeakMap()
  function describe(link,exec){
    const main=mainTeam(link),session=exec.agent.session
    const sid=main?session.id:session.header?.parentSession
    const file=exec.arguments?.file_path??exec.arguments?.path
    need(typeof file==='string'&&file.trim()&&file.length<=4096&&!/[\x00-\x1f]/.test(file),'请提供可核对的本地写入路径')
    const original=resolve(cwd(session)||link.root,file.replaceAll('\\','/'))
    const target=resolved(original)
    const local=inside(resolved(link.root),target)
    if(!main&&/^(?:deliverables|artifacts)\//i.test(local||''))return
    const root=writerRoot(room,sid),path=inside(root,target)
    const observed=main?path:local||path
    if(!observed)return
    const key=hash(root?fold(root):'session:'+sid)
    const keys=root?aliases(root,[observed]).keys:[observed]
    const peer=root&&resolve(root,observed)
    const stamp=[target,version(target),peer&&peer!==target?version(peer):''].join('\0')
    return {session,sid,main,name:link.who?.name,key,root,observed,keys,stamp,original,target,owner:main?'main:'+sid:link.run}
  }
  function remember(p){
    const versions=seen.get(p.session)||new Map()
    versions.set(fold(p.observed),p.stamp)
    seen.set(p.session,versions)
  }
  function verify(p,before){
    if(before)need(p&&before.owner===p.owner&&before.key===p.key&&before.observed===p.observed,invalid)
    if(!p)return
    const previous=seen.get(p.session)?.get(fold(p.observed))
    if(before&&before.stamp!==p.stamp){
      remember(before)
      throw new Notice(changed)
    }
    need(!previous||p.stamp===previous||before?.merge&&before.stamp===p.stamp,changed)
  }
  function claim(p,link,exec,preview){
    if(p.main)checkOwners(room,p.sid,p.root,p.key,p.keys,{main:true,exec})
    else{
      const row=currentWriter(room,link,p.session,p.sid)
      if(p.request)need(p.request===row.request,invalid)
      p.request=row.request
      reserveWriter(room,p.sid,link.run,{...row,text:'',replace:link.run,supplement:true,observed:p.observed,exec,preview,sharedTool:bridge?.eligible(p)})
    }
  }
  function release(session,key,confirmed){
    const calls=pending.get(session),p=calls?.get(key)
    if(!p)return
    calls.delete(key)
    if(!calls.size)pending.delete(session)
    preparing.delete(p.exec)
    if(p.token){
      active.delete(p.token)
      if(confirmed)db.sql('DELETE FROM group_writer_checks WHERE id=?',p.token)
      if(p.main)db.sql('DELETE FROM group_main_writes WHERE id=?',p.mainToken)
    }
    wakeWriters(db,p.owner)
    if(p.main||!p.token){
      room.group?.workflow?.settle(null)
    }
  }
  function recordRead(link,exec){
    // A fresh, successful read in the original team can reconcile an
    // orphan. It cannot clear a live call, prove success or resend anything.
    const p=describe(link,exec)
    if(!p)return
    const checks=p.main?db.all(`SELECT id,aliases,run FROM group_writer_checks WHERE session=? AND root=?`,p.sid,p.key)
      .filter(c=>!active.has(c.id)&&JSON.parse(c.aliases).some(x=>p.keys.some(y=>fold(x)===fold(y)))):[]
    reads.set(exec,{link,p,checks})
  }
  function latest(p,exec){
    const live=p.authorized()
    need(live&&live.run===p.owner&&preparing.get(p.exec)===p&&p.token&&active.has(p.token),invalid)
    const next=describe(live,exec)
    verify(next,p)
    need(currentWriter(room,live,p.session,p.sid).request===p.request,invalid)
    return next
  }
  return {
    async execute(exec,next){
      if(!bridge)return next()
      const read=reads.get(exec)
      if(read){
        const result=await next()
        try{await bridge.capture(read.p,exec,result,()=>describe(read.link,exec))}catch{}
        return result
      }
      const p=bridge.child(exec)||preparing.get(exec)
      if(!p?.merge){
        if(!p?.guarded)return next()
        latest(p,exec)
        return bridge.original(p,exec,next)
      }
      latest(p,exec)
      return bridge.apply(p,exec,next,()=>latest(p,exec))
    },
    async prepare(link,exec,recheck){
      if(!localTool(link,exec)||!writeTool(exec))return
      try{
        const inner=bridge?.child(exec)
        if(inner){latest(inner,exec);return}
        let p=describe(link,exec)
        if(!p)return
        const limit=Date.now()+1000*Math.min(link.who?.timeout||900,link.snap?.timeout||900)
        const until=()=>p.request?(currentDeadline(p.owner,p.request)?.deadline-1000||limit):limit
        let first=true
        await waitUntilFree(room,p.owner,exec.signal,until,()=>{
          if(!first){
            link=recheck()
            need(link,invalid)
            const now=describe(link,exec)
            if(!bridge?.eligible(p)||!bridge.eligible(now)||p.target!==now.target||p.owner!==now.owner||
              !seen.get(p.session)?.has(fold(p.observed)))verify(now,p)
            p=now
          }
          first=false
          if(!bridge?.eligible(p))verify(p)
          claim(p,link,exec,true)
          // Hold only a transient reservation across approval. The synchronous
          // guard below still checks every permission and commits the claim.
          const calls=pending.get(p.session)||new Map()
          need(!calls.has(exec.callId||exec),invalid)
          p.exec=exec;p.authorized=recheck
          calls.set(exec.callId||exec,p)
          pending.set(p.session,calls)
          preparing.set(exec,p)
        })
        if(bridge?.eligible(p)){
          const previous=seen.get(p.session)?.get(fold(p.observed))
          try{await bridge.prepare(p,exec,previous)}
          catch(error){
            // A text-only reply cannot silently turn a rejected merge into
            // a successful delivery, including after service recovery.
            if(previous&&previous!==p.stamp&&error instanceof Notice){
              // Discard the refused merge base, but retain its observed stamp.
              // If the file is truncated or replaced the non-merge path must
              // still reject a stale retry until a fresh read.
              bridge.invalidate(p)
              db.sql('INSERT OR REPLACE INTO group_merge_conflicts VALUES(?,?,?)',p.owner,p.observed,error.message)
            }
            throw error
          }
        }
      }catch(e){
        if(preparing.has(exec))release(exec.agent.session,exec.callId||exec,false)
        return failure(e)
      }
    },
    begin(link,exec){
      if(!localTool(link,exec))return
      if(exec.name==='read'){
        try{recordRead(link,exec)}catch{/* A missing stamp must never deny a read. */}
        return
      }
      if(!writeTool(exec))return
      try{
        db.tx(()=>{
          const inner=bridge?.child(exec)
          if(inner){latest(inner,exec);return}
          const before=preparing.get(exec),p=describe(link,exec)
          verify(p,before)
          if(!p){
            if(!mainTeam(link))currentWriter(room,link,exec.agent.session,exec.agent.session.header?.parentSession)
            return
          }
          const calls=pending.get(p.session)||new Map(),id=exec.callId||exec
          need(calls.get(id)===before,invalid)
          p.request=before?.request
          p.merge=before?.merge;p.authorized=before?.authorized
          p.guarded=!!bridge?.eligible(p)
          if(p.guarded)need(before?.authorized,invalid)
          claim(p,link,exec,false)
          const paths=JSON.stringify(p.keys)
          if(p.main)p.mainToken=db.sql('INSERT INTO group_main_writes(session,root,aliases) VALUES(?,?,?)',p.sid,p.key,paths).lastInsertRowid
          p.token=db.sql('INSERT INTO group_writer_checks(session,run,root,aliases) VALUES(?,?,?,?)',
            p.sid,p.main?null:link.run,p.key,paths).lastInsertRowid
          active.set(p.token,p.owner)
          p.exec=exec
          calls.set(id,p)
          pending.set(p.session,calls)
          // Main-session permission probes can call guard directly without
          // preparing a dispatch. Their durable lock already fences members.
          if(before||!p.main)preparing.set(exec,p)
        })
      }catch(e){return failure(e)}
    },
    end(exec,result,current){
      const session=exec.agent?.session,id=exec.callId||exec
      const read=reads.get(exec),write=pending.get(session)?.get(id)
      if(write&&write.exec.token!==exec.token)return
      reads.delete(exec)
      if(result?.isError===false&&!exec.signal?.aborted)try{
        if(read&&current&&!current.denied&&current.owner===read.link.owner&&current.agent===read.link.agent&&
          current.workspace?.bindingId===read.link.workspace?.bindingId&&current.run===read.link.run){
          const p=describe(current,exec)
          if(p?.stamp===read.p.stamp&&p.key===read.p.key){
            remember(p)
            const removed=read.checks.length&&db.tx(()=>{
              const owners=new Map()
              for(const c of read.checks)if(!active.has(c.id)&&db.sql('DELETE FROM group_writer_checks WHERE id=?',c.id).changes){
                if(!owners.has(c.run))owners.set(c.run,[])
                owners.get(c.run).push(c.id)
              }
              for(const [run,checks] of owners){
                if(!run)continue
                const owner=db.get(`SELECT c.run,c.generation,s.session,s.team,s.thread,s.member,t.updated,t.pid
                  FROM group_writer_claims c JOIN team_session_runs s ON s.run=c.run
                  JOIN threads t ON t.id=s.thread AND t.run=s.run
                  WHERE c.run=? AND c.root=? AND s.session=? AND t.status='interrupted'`,run,p.key,p.sid)
                if(!owner)continue
                for(const id of checks)db.sql('INSERT INTO group_writer_readbacks VALUES(?,?,?)',id,owner.generation,owner.updated)
                retireInterrupted(room,p.sid,owner)
              }
              return owners.size
            })
            if(removed)room.group?.workflow?.settle(null)
          }else remember(read.p)
        }else if(write?.token){
          if(bridge&&!write.main&&bridge.record(write,exec,describe(current,exec)))
            db.sql('DELETE FROM group_merge_conflicts WHERE run=? AND path=?',write.owner,write.observed)
          if(!write.merge)seen.get(session)?.delete(fold(write.observed))
        }
      }catch{/* Unreadable or changing files remain unverified. */}
      release(session,id,typeof result?.isError==='boolean')
    },
    event(session,event){
      if(!pending.has(session))return
      if(event.type==='tool/result')release(session,event.data?.message?.toolCallId,typeof event.data?.message?.isError==='boolean')
      // Turn end proves quiescence only. A missing result leaves a durable
      // review marker, even when there is no longer a live main-session lock.
      if(event.type==='turn/end')for(const key of pending.get(session).keys())release(session,key,false)
    }
  }
}
