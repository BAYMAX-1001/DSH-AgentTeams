import {network,sharePath,lockPath,reserveNetwork} from './network-publish.js'
import {workspaceTools} from './isolated-tools.js'
import {realpathSync,statSync} from 'node:fs'
import {isAbsolute,relative,resolve,posix,dirname,basename} from 'node:path'
import {createHash} from 'node:crypto'
import {bindingInfo} from './browser-locations.js'
import {normalizeScopes,overlap} from './control.js'
import {need,Notice} from './notice.js'
import {fullCoverage,mergeBridge,mergeFile,mergeNotice,sameLocal,singleFile} from './group-merge-bridge.js'
import {reviewScope,confirmScope} from './group-writer-scope.js'
import {completeRead,handoffRead,streamHandoff,recoverySource,inspectReviews} from './group-writer-inspect.js'
import {syncProofLimit} from './stream-version.js'
import {currentDeadline} from './deadline.js'
import {observeDeclaration,observeFileWait} from './execution-log.js'
import {resumeReadOnly} from './resume-runtime.js'
import {missingPeerWrite} from './write-proof.js'
import {advanceMerge,checkReadback,readbackTarget,declareDelivery,deliveryPrompt,initWriterDelivery,startMergeCheck,verifyDelivery} from './writer-delivery.js'
import {branchOutput,requiredWrites} from './required-writes.js'
import {distributedWork} from './user-instruction.js'

export const writerWait='同一文件已有并行修改'
const interruptedWrite=writerWait+'，原分工已中断。请先核对原分工和文件。单独派单时，在主会话点名并写明具体文件。'
export const missingWrite='写入回执待核对，请在原团队会话中重新读取文件，确认实际修改。禁止自动重放。'
const changed='文件版本已变化或无法核实。本次未写入，请重新读取最新文件并合并已有修改。'
const unverified='无法安全核对必改文件的原始版本，本次未写入。请检查路径、读取权限和文件现状。'
const elapsed='等待文件超时，本次未写入，请先核对当前文件和原分工。'
const cycle='文件写入相互等待，本次未写入。请先完成已有分工，核对文件后再安排后续修改。'
const reentry='同一写入方的上一次文件操作尚未完成，本次未写入。请等待上次操作返回，重新读取后再修改。'
// Keep the public queue reason separate from the owner-only recovery details.
export class WriterBlocked extends Notice{
  constructor(message,block){
    super(message)
    this.block=block
  }
}
export class WriterBusy extends Notice{
  constructor(owner,name,watch=owner){
    super(writerWait+'，等待'+name+'释放文件后自动核对。其他工作可继续。')
    this.owner=owner
    this.watch=watch
  }
}
export const memberWait='等待指定成员空闲，开工前会重新核对文件和权限，无需重派。'
class MemberBusy extends WriterBusy{
  constructor(owner){
    super(owner)
    this.message=memberWait
  }
}
// Only a user check of a new assignment or unstarted workflow node can
// return this decision. Never retry the interrupted job.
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
const survey=/^(?:请)?(?:先)?(?:整理|梳理|归纳|总结|汇总|列出|给出|提供|收集|审阅|评估|提出|说明|描述|阅读|了解|搜集|罗列|分析|查看|检查|核对|复核|审查|排查|评审)/u
const advice=/^\s*的?(?:建议|意见|方案|思路|记录|历史|影响|清单|要点|说明|原因|风险)/u
const file=/[\x60"'“]([^\x60"'”\n]+)[\x60"'”]|(?<![\p{L}\p{N}_.@/\\-])(?:[\p{L}\p{N}_.@/\\-]+\.[a-z][a-z0-9]{0,11}|[\p{L}\p{N}_.@-]+(?:[/\\][\p{L}\p{N}_.@-]+)+[/\\]?)(?=[\s的中里内下、：:。()（）]|$)/giu

// Extract candidate paths only from the assignment. Quoted history, private
// output and the task's acceptance criteria never authorize a write.
function intent(text,allowBranch=true){
  text=String(text??"")
  // Later shared files and opaque commands still require real claims.
  if(allowBranch&&branchOutput(text))return {paths:[],writes:true}
  const paths=new Set()
  let writes=false,privateOnly=false,advisory=false
  for(const clause of text.replace(/^\s*>.*$|\x60\x60\x60[\s\S]*?\x60\x60\x60/gmu,'').split(/[，,。；;\n]/u)){
    const part=clause.trim()
    if(/^[“「『"]/.test(part))continue
    if(readOnly.test(distributedWork(part))){
      // A trailing exclusion can qualify just one file or "other files".
      // Keep the explicit duties from this clause, never the excluded path.
      for(const path of requiredWrites(part)){
        if(/^(?:deliverables|artifacts)\//i.test(path))continue
        paths.add(path)
        writes=true
        if(paths.size>32)return {paths:['.'],writes:true}
      }
      continue
    }
    // “检查修复方案” is a review. “检查并修复” also schedules a write.
    if(![...part.matchAll(action)].some(m=>{
      if(thenWrite.test(part.slice(0,m.index)))return true
      // In “整理 src/orders.js 修改建议” 修改 describes the requested
      // advice. A separate imperative or declared scope still claims writes.
      if(survey.test(part)&&advice.test(part.slice(m.index+m[0].length))){
        advisory=true
        return false
      }
      return !inspection.test(part)
    }))continue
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
  return {paths:[...paths],writes:writes&&!privateOnly,advisory:advisory&&!writes}
}
export function writePaths(text,writeScopes=[]){
  return [...new Set([...normalizeScopes(writeScopes),...intent(text).paths])]
}

function location(room,sid,route=room.workspace.route(sid)){
  if(route?.kind!=='team'||!route.workspace)return {}
  const binding=bindingInfo(room,route)
  const path=binding?binding.path:route.workspace
  if(!path)return {}
  try{return {root:realpathSync.native(path),bound:!!binding}}
  catch{return {}}
}
export const writerRoot=(room,sid)=>location(room,sid).root

const childDenied='工作流子任务只可写入上级已声明的仓库范围。请让上级明确文件或目录后再分工。'
const childStale='工作流上级任务或仓库绑定已变化，请在原分工中核对。'
const childRead='工作流子任务只可访问本分支和当前已绑定仓库内的普通本地文件。'
const covers=(paths,path)=>paths.some(scope=>scope==='.'||scope===path||path.startsWith(scope+'/'))

// Freeze the authority at creation, before a later tool call can expand the
// parent's coordination claim. This is job metadata, not a new grant. The
// original parent, team, binding and live holder are checked on every use.
function declareChild(room,sid,run,parent,key,bound,paths,text){
  const {db}=room
  const row=db.get(`SELECT c.generation,c.paths FROM team_session_runs s
    JOIN team_session_runs p ON p.run=? AND p.session=s.session AND p.team=s.team
    JOIN threads t ON t.id=p.thread AND t.run=p.run AND t.status='running'
    JOIN group_writer_claims c ON c.run=p.run AND c.root=?
    WHERE s.run=? AND s.session=? AND s.kind='group' AND json_extract(s.request,'$[2]')=p.run
    AND json_extract(s.request,'$[4]')='workflow-child'`,parent,key,run,sid)
  const binding=room.workspace.route(sid)?.bindingId
  need(row&&binding,childStale)
  const allowed=bound?JSON.parse(row.paths):[]
  need(paths.every(path=>covers(allowed,path)),childDenied)
  const scope={binding,parent,generation:row.generation,paths:paths.length?paths:readOnly.test(text)?[]:allowed}
  need(db.sql("UPDATE jobs SET payload=json_set(payload,'$.workflowFiles',json(?)) WHERE run=?",
    JSON.stringify(scope),run).changes,childStale)
}

function childScope(room,sid,run){
  const {db}=room
  const child=db.get(`SELECT json_extract(j.payload,'$.workflowFiles') scope,g.parent,g.sender,s.team
    FROM team_session_runs s LEFT JOIN jobs j ON j.run=s.run
    LEFT JOIN group_jobs g ON g.run=s.run AND g.session=s.session
    WHERE s.run=? AND s.kind='group' AND json_valid(s.request) AND json_extract(s.request,'$[2]')<>''
    AND json_extract(s.request,'$[4]')='workflow-child'`,run)
  if(!child)return
  const scope=JSON.parse(child.scope)
  const r=room.workspace.route(sid)
  need(scope&&child.parent===scope.parent&&r?.team===child.team&&r.bindingId===scope.binding,childStale)
  const row=db.get(`SELECT c.root,c.paths FROM team_session_runs p
    JOIN threads t ON t.id=p.thread AND t.run=p.run AND t.status='running'
    JOIN group_writer_claims c ON c.run=p.run AND c.generation=?
    JOIN group_writer_claims a ON a.run=? AND a.root=c.root
    WHERE p.run=? AND p.session=? AND p.team=? AND p.member=?
    AND NOT EXISTS(SELECT 1 FROM group_replacements WHERE previousRun=p.run)
    AND NOT EXISTS(SELECT 1 FROM group_main_handoffs WHERE run=p.run)`,
    scope.generation,run,scope.parent,sid,child.team,child.sender)
  const allowed=row&&JSON.parse(row.paths)
  need(row&&scope.paths.every(path=>covers(allowed,path)),childStale)
  return {...scope,root:row.root}
}

// An equal absolute path alone does not establish a shared collaboration
// domain. Require an active team binding to this exact repository on both
// sides. No credentials, member snapshots or file contents are shared.
function mergeDomain(room,sid,root,r=room.workspace.route(sid),known){
  if(!root)return
  if(r?.kind!=='team'||!r.active||r.archived||r.denied||r.pending||!r.team||
     !r.workspaceId||!r.leader||!r.workspace)return
  const loc=known||location(room,sid,r)
  if(loc.bound&&loc.root===root)return JSON.stringify([r.workspaceId,r.workspace,r.team,r.leader])
}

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
    root TEXT NOT NULL,paths TEXT NOT NULL,aliases TEXT NOT NULL,localAnchor TEXT,onDemand INTEGER,memberWrite INTEGER);
    CREATE INDEX IF NOT EXISTS group_writer_root ON group_writer_claims(root) WHERE paths!='[]';
    CREATE TABLE IF NOT EXISTS group_cache_holds(
      generation TEXT PRIMARY KEY,owner TEXT NOT NULL,root TEXT NOT NULL,aliases TEXT NOT NULL,expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS group_writer_queue(
      run TEXT PRIMARY KEY REFERENCES team_session_runs(run) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS group_dispatch_pending(
      run TEXT PRIMARY KEY REFERENCES team_session_runs(run) ON DELETE CASCADE,
      binding TEXT NOT NULL,reason TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS group_writer_checks(
      id INTEGER PRIMARY KEY AUTOINCREMENT,session TEXT NOT NULL,run TEXT,root TEXT NOT NULL,aliases TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS group_writer_check_root ON group_writer_checks(root);
    CREATE TABLE IF NOT EXISTS group_writer_retired(
      generation INTEGER PRIMARY KEY REFERENCES group_writer_claims(generation) ON DELETE CASCADE,
      interruptedAt INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS group_writer_readbacks(
      checkId INTEGER PRIMARY KEY,generation INTEGER NOT NULL REFERENCES group_writer_claims(generation) ON DELETE CASCADE,
      interruptedAt INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS group_writer_probes(
      generation INTEGER NOT NULL REFERENCES group_writer_claims(generation) ON DELETE CASCADE,
      interruptedAt INTEGER NOT NULL,path TEXT NOT NULL,stamp TEXT NOT NULL,through INTEGER NOT NULL,
      PRIMARY KEY(generation,interruptedAt,path));
    CREATE TABLE IF NOT EXISTS group_writer_releases(
      generation INTEGER NOT NULL REFERENCES group_writer_claims(generation) ON DELETE CASCADE,
      interruptedAt INTEGER NOT NULL,target TEXT NOT NULL,
      PRIMARY KEY(generation,interruptedAt,target));
    CREATE TABLE IF NOT EXISTS group_merge_conflicts(
      run TEXT NOT NULL REFERENCES team_session_runs(run) ON DELETE CASCADE,
      path TEXT NOT NULL,reason TEXT NOT NULL,PRIMARY KEY(run,path));
    CREATE TEMP TABLE IF NOT EXISTS group_main_writes(
      id INTEGER PRIMARY KEY AUTOINCREMENT,session TEXT NOT NULL,root TEXT NOT NULL,aliases TEXT NOT NULL);`)
  // Prior rows keep their exact declarations, including legacy repository
  // reservations. No walk of old sessions and no retroactive releases.
  const columns=db.all('PRAGMA table_info(group_writer_claims)')
  if(!columns.some(c=>c.name==='onDemand'))
    db.db.exec('ALTER TABLE group_writer_claims ADD COLUMN onDemand INTEGER')
  if(!columns.some(c=>c.name==='memberWrite'))
    db.db.exec('ALTER TABLE group_writer_claims ADD COLUMN memberWrite INTEGER')
  initWriterDelivery(db)
}

// Only pre-dispatch reservations can be recovered. A live tool wait never
// creates a dispatch ticket and cannot be replayed after a restart.
const states=new WeakMap()
const cacheWrites=new WeakMap()
const refreshSessions=new WeakMap()
function state(db){
  if(!states.has(db))states.set(db,{waiters:new Set(),preparing:new Map(),active:new Map()})
  return states.get(db)
}
export function writerWaiting(db,run){
  for(const w of states.get(db)?.waiters||[])if(w.run===run)return w.reason
}

// Plans and direct writes share the same live roster. A file waiter occupies
// neither a member nor a file. Earlier member waiters have priority on wake,
// but do not count towards the concurrent plan limit.
export function memberSlots(db,sid,except){
  const rows=db.all(`SELECT s.member,s.run,c.generation,q.run queued,
    (c.paths!='[]' OR c.onDemand=1 OR c.memberWrite=1) writing
    FROM team_session_runs s JOIN threads t ON t.id=s.thread AND t.run=s.run
    LEFT JOIN group_writer_claims c ON c.run=s.run
    LEFT JOIN group_writer_queue q ON q.run=s.run
    LEFT JOIN group_dispatch_pending p ON p.run=q.run
    WHERE s.session=? AND s.kind IN ('group','mention') AND t.status IN ('running','recovering','approval')
    AND (q.run IS NULL OR p.reason='member')`,sid).filter(r=>r.run!==except)
  return rows
}
function memberOwner(db,sid,run){
  const current=db.get(`SELECT s.member,c.generation FROM team_session_runs s
    JOIN group_writer_claims c ON c.run=s.run WHERE s.run=? AND s.session=?`,run,sid)
  need(current,invalid)
  return memberSlots(db,sid,run).find(r=>r.member===current.member&&r.writing&&
    (!r.queued||r.generation<current.generation))?.run
}
function earlierPlan(db,run){
  return db.get(`SELECT 1 FROM team_session_runs s JOIN group_writer_claims c ON c.run=s.run
    JOIN group_workflows w ON w.session=s.session AND w.team=s.team AND w.state='active'
    JOIN group_member_turns a ON a.workflow=w.id AND a.version=w.version
    WHERE s.run=? AND a.member=s.member AND a.through<c.generation LIMIT 1`,run)
}
// A fallback for a lost settlement signal. Never use this hint to grant a
// write. Each newly eligible step must still claim the file in a transaction.
export function writerHolding(db,watch){
  if(watch.refresh)return !!db.get('SELECT 1 FROM group_cache_holds WHERE generation=? AND expires>?',watch.refresh,Date.now())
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
  // Main calls have no row in threads. Their own release() clears their
  // reservation, never invalidate concurrent calls of the same main session.
  if(owner&&!owner.startsWith('main:')&&!db.get("SELECT 1 FROM threads WHERE run=? AND status='running'",owner)){
    current.forget?.(owner)
    // A finished branch cannot keep a live lock. Unconfirmed writes still
    // have a durable group_writer_checks marker until the team verifies them.
    for(const [exec,p] of current.preparing)if(p.owner===owner){
      current.preparing.delete(exec)
      p.publishing?.resolve()
    }
    for(const [id,run] of current.active)if(run===owner)current.active.delete(id)
  }
  for(const w of current.waiters)if(!owner||owner===w.owner||owner===w.run)w.wake()
}
// Include synchronous group_mention calls. A parent cannot finish while its
// child is waiting for it, even if the parent has no outstanding write call.
function circular(db,run,owner,transient=false){
  const seen=new Set(),todo=[owner]
  while(todo.length){
    const next=todo.pop()
    if(next===run)return true
    if(seen.has(next))continue
    seen.add(next)
    for(const w of state(db).waiters)if(w.run===next)todo.push(w.owner)
    // A concurrent native tool invocation releases its reservation when
    // that call settles. It does not wait for the entire parent task. Keep
    // checking all real wait edges and all durable declaration owners.
    if(transient&&next===owner)continue
    for(const child of db.all(`SELECT j.run FROM group_jobs j JOIN threads t ON t.run=j.run
      WHERE j.parent=? AND t.status='running'`,next))todo.push(child.run)
  }
  return false
}
async function waitUntilFree(room,run,signal,until,claim,waitingFor,postpone){
  const {db}=room,{waiters,preparing}=state(db)
  // Never hold a SQLite transaction or a file while asleep. A live tool
  // follows the request's deadline. Only unstarted jobs can outlive a turn.
  let waiting=false,cancelled=false
  const remainingMs=()=>until()-Date.now()
  for(;;){
    signal?.throwIfAborted()
    need(!cancelled,invalid)
    need(!room.closing&&!room.flow?.closing&&db.db.isOpen!==false,'服务正在停止，本次未写入。')
    if(waiting)need(remainingMs()>0,elapsed)
    try{
      // A release wakes competing requests together. Another request may
      // already hold this exact file by the time this callback runs. This
      // fast path can only defer, never grant or skip the final transaction.
      if(waiting&&waitingFor){
        const target=waitingFor()
        for(const p of preparing.values()){
          if(p.key===target.key&&p.target===target.target)
            throw new WriterBusy(p.owner,p.main?'负责人':p.sid===target.sid&&p.name||'其他成员',p.watch??=Symbol())
        }
      }
      return db.tx(claim)
    }catch(error){
      if(!(error instanceof WriterBusy))throw error
      need(run!==error.owner,reentry)
      need(!circular(db,run,error.owner,typeof error.watch==='symbol'),cycle)
      postpone?.(error)
      waiting=true
      const remaining=remainingMs()
      need(remaining>0,elapsed)
      await new Promise(resolve=>{
        const entry={run,owner:error.owner,reason:error.message,session:waitingFor?.().session,
          cancel(){cancelled=true;entry.wake()},wake(){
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

// A refusal on a different ordinary file must still block that member's
// delivery, but need not fence every other file the member has touched.
// Ambiguous aliases, missing files and unbounded sets stay exclusive.
function peerConflict(db,run,root,keys){
  const rows=db.all('SELECT path FROM group_merge_conflicts WHERE run=? LIMIT 65',run)
  return rows.length>64||rows.some(({path})=>!singleFile(root,path)||
    overlap({writeScopes:keys},{writeScopes:[path]}))
}

// Keyset pagination keeps memory bounded and still checks the entire ledger,
// including a failed or unconfirmed operation after a long series of reads.
function* interruptedLedger(db,run){
  let after=0
  for(;;){
    const page=db.all(`SELECT e.id,e.agent,e.request,e.name,e.state,e.started,e.ended,l.event AS local,d.branch,o.kind,
      p.target,p.prior,p.result FROM workspace_tool_events e
      LEFT JOIN workspace_local_file_actions l ON l.event=e.id
      LEFT JOIN workspace_write_proofs p ON p.event=e.id
      LEFT JOIN workspace_delivery_operations o ON o.event=e.id
      LEFT JOIN group_deliveries d ON d.run=e.run AND d.request=e.request
      WHERE e.run=? AND e.id>? ORDER BY e.id LIMIT 256`,run,after)
    yield* page
    if(page.length<256)return
    after=page.at(-1).id
  }
}

// Old ledgers don't say which of the declared files a proofless write
// affected. Never count two reads of the same file as two verified targets.
function pendingReadbacks(db,row,root,through,digest,checked){
  const observed=new Map(db.all(`SELECT path,stamp FROM group_writer_probes
    WHERE generation=? AND interruptedAt=? AND through=?`,row.generation,row.updated,through).map(p=>[p.path,p.stamp]))
  const missing=[]
  let files=0
  for(const path of JSON.parse(row.paths)){
    try{
      const file=resolved(resolve(root,path))
      const name=inside(root,file)
      if(!name&&file!==root)return
      const stat=statSync(file,{bigint:true,throwIfNoEntry:false})
      if(stat?.isDirectory())continue
      files++
      const stamp=name&&stat?.isFile()&&hash([file,version(file),''].join('\0'))
      if(!stamp||observed.get(hash(name))!==stamp)missing.push(path)
      else{
        digest.update(JSON.stringify([path,stamp]))
        checked?.push(path)
      }
    }catch{return}
  }
  return files?missing:undefined
}

function busyBranch(room,branch){
  const agent=room.ctx?.agents?.get?.(branch)
  return agent&&(agent.status!=='idle'||agent.inbox?.nextStep?.length||agent.inbox?.nextTurn?.length)
}

// A matching, closed delivery is required even for a legacy declaration.
// Scope retirement never marks its owner successful or replays the turn.
function retireInterrupted(room,sid,row,reviews,recovery,pending){
  const {db}=room
  function block(code,reason,paths){
    if(reviews)reviews.blocked={code,reason,...(paths?.length&&row.session===sid?{paths}:{})}
    return false
  }
  const readback=paths=>block('readback','写入回执待核对，请在原团队会话中重新读取相关文件，核对实际修改后再继续计划。',paths)
  if(!room.group?.control||row.team!==room.workspace.route(sid)?.team||row.team!==room.workspace.route(row.session)?.team)
    return block('team','原团队或会话已变化，请检查原会话的团队绑定。')
  if(room.flow?.active.has(row.thread)||row.pid!=null)
    return block('active','原分工仍在执行，请等待其结束后再继续计划。')
  if(room.group.control.isPaused(row.session,row.run))
    return block('paused','原分工已暂停，请先在原团队会话中恢复。')
  const receipt=db.get(`SELECT d.branch FROM stages s
    JOIN group_deliveries d ON d.run=s.run AND d.request=s.request AND d.accepted IS NOT NULL
    JOIN links l ON l.thread=? AND l.agent=s.agent AND l.session=d.branch
    JOIN work_times w ON w.run=s.run AND w.request=s.request AND w.agent=s.agent AND w.ended>=w.started
    WHERE s.run=? AND s.agent=? AND s.state IN ('failed','done')`,row.thread,row.run,row.member)
  if(!receipt)return block('receipt','未找到匹配的接单及结束记录，请先核对原分工的执行日志。')
  if(busyBranch(room,receipt.branch))
    return block('active','原成员仍在执行或有排队消息，请等待处理完成。')
  const allChecks=db.all('SELECT id,aliases,root,session FROM group_writer_checks WHERE run=? ORDER BY id',row.run)
  const checks=allChecks.filter(c=>c.root===row.root)
  const privateChecks=allChecks.filter(c=>c.root!==row.root)
  if(allChecks.length){
    if(allChecks.some(c=>state(db).active.has(c.id)))return block('active','原写入仍在执行，请等待工具返回结果。')
    if(!recovery||allChecks.some(c=>c.session!==row.session))return readback([...new Set(checks.map(c=>JSON.parse(c.aliases)[0]).filter(Boolean))])
    // Only an explicit review may release a shared file independently of
    // a lost branch receipt. Never pass private markers to confirmScope.
    if(privateChecks.length){
      let branch
      try{branch=hash(fold(resolve(realpathSync.native(db.base),'workspaces','teams',row.team,row.thread)))}catch{}
      if(!reviews||!branch||privateChecks.some(c=>c.root!==branch||JSON.parse(c.aliases).at(-1)!==':branch/'+branch))
        return readback([])
    }
  }
  // A native tool error already has an operation record. Its failed delivery
  // marker must not replace readback with a second, unrelated merge conflict.
  const conflicts=db.all('SELECT path FROM group_merge_conflicts WHERE run=? AND reason<>? ORDER BY path',row.run,failedWrite).map(c=>c.path)
  if(conflicts.length&&!recovery)
    return block('conflict','文件合并冲突尚未解决，请先在原分工中核对并解决冲突。')
  if(db.get(`SELECT 1 FROM group_deliveries WHERE run=? AND accepted IS NULL
    UNION ALL SELECT 1 FROM stages WHERE run=? AND state NOT IN ('failed','done')
    UNION ALL SELECT 1 FROM work_times WHERE run=? AND ended IS NULL
    UNION ALL SELECT 1 FROM jobs WHERE run=? AND waiting IS NOT NULL`,...Array(4).fill(row.run)))
    return block('pending','原分工仍有待确认事项或未结束的步骤，请先处理原分工。')
  const digest=createHash('sha256').update(JSON.stringify([row,recovery?.identity,privateChecks]))
  let count=0,through=0,writes=0,orphan=0,unproven=0,unclassified=0,failedReads=0,uncertain=0
  const operations=[]
  for(const e of interruptedLedger(db,row.run)){
    count++
    through=e.id
    digest.update(JSON.stringify(e))
    if(e.agent!==row.member||e.branch!==receipt.branch)
      return block('identity','成员或执行会话与接单记录不符，请先核对原分工。')
    if(e.state==='denied')continue
    const ended=e.ended!=null&&e.ended>=e.started
    const complete=e.state==='done'&&ended
    const reading=resumeReadOnly(e.name)||e.name==='group_progress'
    if(complete&&e.kind&&reading)continue
    // An old failed read lacks a native operation tag. Do not infer safety
    // from its name alone. Require a person to check the closed operation.
    if(ended&&e.state==='failed'&&reading){
      failedReads++
      unclassified++
      continue
    }
    if(complete&&(reading||['pwsh','bash','shell'].includes(e.name))){
      unclassified++
      continue
    }
    if(!e.local||!['write','edit'].includes(e.name)){
      // An interrupted ledger may outlive the actual worker. Do not infer
      // success, or even the affected file, from its name or declaration.
      // Only an explicitly requested, authorized check can expose a preview.
      if(!recovery||!reviews)return block('operation','存在未结束或来源不明的操作，请先核对原会话的工具结果。')
      uncertain++
      if(operations.length===5)operations.shift()
      operations.push({id:e.id,name:/^[\w.-]{1,60}$/.test(e.name)?e.name:'未知工具',
        state:!ended?'缺少结束记录':e.state==='failed'?'执行失败':'缺少操作凭据',started:e.started})
      continue
    }
    writes++
    if(complete&&e.target&&e.prior&&e.result)continue
    if(complete||ended&&e.state==='failed')unproven++
    else orphan++
  }
  if(db.get("SELECT count(*) n FROM events WHERE thread=? AND action='调用工具'",row.thread).n>count||
    !count&&db.get("SELECT 1 FROM stages WHERE run=? AND json_extract(info,'$.calledTools')",row.run))
    return block('ledger','工具记录不完整，请核对原分工的执行日志。')
  const log=room.group.monitor?.log?.read(row.run),checkpoint=log?.checkpoint?.writes
  if(checkpoint?.drifted)return block('drift','已记录的文件版本发生变化，请先核对原分工和当前文件。')
  if(uncertain)Object.assign(recovery.source,{uncertain:operations,uncertainCount:uncertain})
  if(log?.risky&&!writes&&unclassified===failedReads&&!uncertain||log?.unconfirmed&&!unproven&&!orphan&&!failedReads&&!uncertain||
     checkpoint?.unconfirmed>orphan+unproven+uncertain)
    return block('checkpoint','执行记录与写入回执不一致，请先核对原分工的工具结果。')
  if(orphan){
    const {n}=db.get('SELECT count(*) n FROM group_writer_readbacks WHERE generation=? AND interruptedAt=?',
      row.generation,row.updated)
    if(n+allChecks.length<orphan)return block('receipt','写入回执待核对，缺少原写入记录，请检查原会话是否仍在执行。')
  }
  if(allChecks.length&&!orphan)return block('receipt','待核对标记与原写入记录不一致，请先核对原分工。')
  let inspection
  if(orphan||unproven||conflicts.length){
    const root=writerRoot(room,row.session)
    if(!root||hash(fold(root))!==row.root)return block('root','原分工的仓库已变化，请先检查仓库绑定。')
    const stale=pendingReadbacks(db,row,root,through,digest,recovery?.source.checked)
    if(!stale)return block('target','写入回执待核对，无法定位具体文件，请先核对原分工的写入范围。')
    if(stale.length||checks.length||conflicts.length){
      if(!recovery)return readback(stale)
      const required=[...new Set([...stale,...checks.map(c=>JSON.parse(c.aliases)[0]),...conflicts])]
      const declared=new Set(recovery.source.paths)
      if(required.some(p=>!p||!declared.has(p)))return block('target','原写入路径无法定位，请核对原文件。')
      const checked=recovery.source.checked.filter(path=>!required.includes(path))
      Object.assign(recovery.source,{required,conflicts,checked})
      inspection=recovery
    }
  }
  // Unlike the plan's explicit recheck, sending an @ is not consent to
  // retire an earlier writer. Even a ledger with no calls needs a decision.
  if(uncertain||recovery?.direct||privateChecks.length){
    if(!pending?.files?.length)return block('scope',pending?.blocked?.reason||'请将待执行步骤的写入范围缩小到具体文件后再核对。')
    // An old command can lack a reliable target. Inspect only the incoming
    // concrete paths in the intersection, including newly created files.
    // Never treat the command as a successful read or replay its side effects.
    const source=recovery.source
    source.required=[...new Set([...source.required,...pending.files.map(f=>f.path)])]
    source.checked=source.checked.filter(p=>!source.required.includes(p))
    inspection=recovery
  }
  if(unclassified||unproven||inspection){
    if(!reviews)return false
    reviews.push({row,actions:unclassified+unproven+orphan+uncertain,inspection,checks,legacyTargets:!!unproven,source:recovery?.source,
      stamp:digest.update(JSON.stringify(checkpoint??null)).digest('hex')})
    return true
  }
  db.sql('INSERT OR REPLACE INTO group_writer_retired VALUES(?,?)',row.generation,row.updated)
  return true
}

function writerBlock(row,sid,paths,block,missing=false){
  const sameSession=row.session===sid
  const reason=!sameSession&&block.code!=='scope'&&!block.sources?.length?
    '请回到原团队会话，核对原分工的执行记录和文件后再继续。':block.reason
  throw new WriterBlocked(missing?missingWrite:writerWait+'，原分工已中断。'+reason,{
    code:block.code,reason,sameSession,owners:sameSession&&row.run?[row.run]:[],
    ...block.sources&&{sources:block.sources},
    paths:sameSession&&block.paths?.length?block.paths:paths})
}

// Commands cannot provide a native compare-and-replace receipt. The live
// mutex lasts for the foreground call. An unscoped writer must also keep
// its repository reservation if the command's outcome becomes uncertain.
export function claimCommand(room,sid,run,exec,preview){
  const {root,bound}=location(room,sid)
  if(!root)return
  if(!bound){
    // Private branch work ordinarily has no shared checkout. Still coordinate
    // explicit workspace paths and commands running in the main workspace.
    const cmd=String(exec.arguments?.command??exec.arguments?.patch??exec.arguments?.input??'')
    if(run&&!fold(cmd.replaceAll('\\','/')).includes(fold(root.replaceAll('\\','/'))))return
  }
  const {db}=room,key=hash(fold(root)),paths=['.']
  const id=db.tx(()=>{
    checkOwners(room,sid,root,key,paths,{run,replace:run,paths,exec,commandOwner:run||'main:'+sid})
    // An opaque command has no reliable per-file receipt. Persist the
    // conservative scope *before* dispatch so process loss cannot erase it.
    // Do not promote a capability probe, failed admission or explicit scope.
    if(!preview&&bound&&run){
      validateWriter(room,sid,run)
      db.sql(`UPDATE group_writer_claims SET paths=json_insert(paths,'$[#]','.'),
        aliases=json_insert(aliases,'$[#]','.'),onDemand=NULL WHERE run=? AND root=? AND onDemand=1`,run,key)
    }
    if(!preview)return db.sql('INSERT INTO group_main_writes(session,root,aliases) VALUES(?,?,?)',
      'command:'+sid,key,JSON.stringify(paths)).lastInsertRowid
  })
  if(id)return ()=>{
    if(db.db.isOpen===false)return
    if(db.sql('DELETE FROM group_main_writes WHERE id=?',id).changes){
      wakeWriters(db,'main:command:'+sid)
      room.group?.workflow?.settle(null,{root:key,paths})
    }
  }
}

function checkOwners(room,sid,root,key,keys,{run,replace,plan,stage,local,main,exec,reviewed,paths,share,retained,recheckFile,commandOwner,livePeers,workflowParent}={}){
  const {db}=room
  const {preparing,active}=state(db)
  // A refresh has no native write yet. Protect its exact file from later
  // assignments, commands and directory claims, including on another connection.
  // Its own skill helper still needs the normal whole-repository command
  // reservation and cannot inherit a different turn's refresh permission.
  for(const h of db.all('SELECT * FROM group_cache_holds WHERE root=? AND expires>?',key,Date.now())){
    if(!overlap({writeScopes:keys},{writeScopes:JSON.parse(h.aliases)}))continue
    if(cacheWrites.get(exec)?.generation===h.generation&&h.owner===(main?'main:'+sid:run))continue
    if(commandOwner===h.owner&&refreshSessions.get(exec?.agent?.session)?.has(h.generation))continue
    throw new WriterBusy(h.owner,'缓存更新者',{refresh:h.generation})
  }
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
  const rows=db.all(`SELECT c.run,c.generation,c.root,s.session,s.team,s.thread,s.member,t.updated,t.pid,c.paths,c.aliases,c.localAnchor,g.root plan,g.stage,p.name,t.status FROM group_writer_claims c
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
  // Cache only within this synchronous ownership check. A later commit
  // must resolve every binding again, including after an approval.
  const domains=new Map()
  let scope,domain,team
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
      scope??=reviewScope(db,sid,root,paths,aliases,resolved)
      const peer=reviews&&recheckFile.recovery&&row.session!==sid&&
        writerRoot(room,row.session)===root&&recoverySource(room,sid,row,root)
      const pending=scope(row,held,reviews,!!peer)
      if(pending?.files?.length===0)continue
      if(!recheckFile)throw new Notice(interruptedWrite)
      const before=reviews?.length
      let recovery
      if(reviews&&(recheckFile.recovery||row.session!==sid)){
        const source=peer||writerRoot(room,row.session)===root&&recoverySource(room,sid,row,root)
        if(!source)throw new WriterBlocked(writerWait+'，原分工的身份、授权或仓库绑定无法确认。',{
          code:'access',reason:'原分工的身份、读取授权或仓库绑定无法确认。请检查会话与团队设置。',
          sameSession:row.session===sid,owners:[],paths:[]})
        if(recheckFile.recovery)recovery={...source,direct:!!recheckFile.direct}
      }
      if(retireInterrupted(room,sid,row,reviews,recovery,pending)){
        if(reviews?.length!==before){
          if(pending?.blocked)writerBlock(row,sid,paths,pending.blocked)
          const review=reviews.at(-1)
          review.files=pending.files
          review.verify=pending.verify
          review.defer=pending.defer
          // A check id is retired only for its exact canonical target. Keep
          // all other markers, including siblings in this same old run.
          if(review.inspection)review.clear=review.checks.filter(c=>
            pending.files.some(f=>f.keys.includes(JSON.parse(c.aliases)[0])))
        }
        continue
      }
      const missing=!!db.get('SELECT 1 FROM group_writer_checks WHERE run=?',row.run)
      if(reviews?.blocked&&recovery)reviews.blocked.sources=[recovery.source]
      writerBlock(row,sid,paths,reviews?.blocked||(missing?{code:'readback',reason:missingWrite}:
        {code:'history',reason:'请先核对原分工的执行记录和文件，未自动重发。'}),missing)
    }
    // A synchronous workflow child cannot wait for its parent's *declared*
    // directory to be released. Keep that directory exclusive to outsiders.
    // The real writer mutex, checks and pending receipts are never skipped.
    if(workflowParent===row.run&&row.session===sid&&row.status==='running'){
      need(paths.every(path=>covers(JSON.parse(row.paths),path)),childDenied)
      need(!peerConflict(db,row.run,root,keys)&&!missingPeerWrite(db,row.run,root,paths),missingWrite)
      livePeers?.set(row.run,row.session)
      continue
    }
    // Share only the planning reservation, never an in-flight tool write.
    // Directories, ambiguous aliases and untrusted sessions remain exclusive.
    if(share&&row.status!=='recovering'){
      if(!shared.has(row.paths))shared.set(row.paths,sharedPaths(root,paths,JSON.parse(row.paths)))
      if(shared.get(row.paths)){
        if(row.session===sid&&!main){
          livePeers?.set(row.run,row.session)
          continue
        }
        if(!domain){
          const route=room.workspace.route(sid)
          team=route?.team
          domain=mergeDomain(room,sid,root,route)
        }
        if(!domains.has(row.session))domains.set(row.session,mergeDomain(room,row.session,root))
        // Admission checks a peer's evidence once. Existing participants
        // still revalidate file versions, permissions and active locks.
        if(row.team===team&&(row.session===sid||domain&&domain===domains.get(row.session))){
          if(retained){
            livePeers?.set(row.run,row.session)
            continue
          }
          if(peerConflict(db,row.run,root,keys)){
            if(exec)throw new Notice((row.session===sid?'本':'其他')+'会话的原分工仍有未解决的文件冲突，本次未写入。请先在原分工核对冲突，再重新读取文件。')
          }else if(!missingPeerWrite(db,row.run,root,paths)){
            livePeers?.set(row.run,row.session)
            continue
          }else if(main)throw new Notice(missingWrite)
        }
      }
    }
    const busy=new WriterBusy(row.run,row.name||'其他成员')
    // A cold/empty cache cannot be merged. Its designated writer may be
    // about to initialise it. Followers can retry acquisition without a lock.
    busy.exact=paths?.length===1&&JSON.parse(row.paths).some(p=>fold(p)===fold(paths[0]))
    throw busy
  }
  for(const row of db.all('SELECT id,session,aliases FROM group_main_writes WHERE root=?',key)){
    if(main&&row.session===sid)continue
    if(overlap({writeScopes:keys},{writeScopes:JSON.parse(row.aliases)}))
      throw new WriterBusy('main:'+row.session,row.session.startsWith('command:')?'仓库命令':'负责人',{mainWrite:row.id})
  }
  for(const row of db.all('SELECT * FROM group_writer_checks WHERE root=?',key)){
    if(reviewed&&replace&&row.run===replace&&run!==replace)continue
    if(reviews?.some(r=>r.clear?.some(c=>c.id===row.id)))continue
    if(active.has(row.id)&&(main?!row.run&&row.session===sid:run===row.run))continue
    const checked=JSON.parse(row.aliases)
    if(!overlap({writeScopes:keys},{writeScopes:checked}))continue
    if(recheckFile)writerBlock(row,sid,paths,{code:'readback',reason:missingWrite,paths:checked.slice(0,1)},true)
    throw new Notice(missingWrite)
  }
  if(reviews?.length){
    const block=inspectReviews(sid,root,recheckFile,reviews)
    const delay=error=>{
      error.deferrals=reviews.map(r=>r.defer).filter(Boolean)
      throw error
    }
    if(block)delay(new WriterBlocked(missingWrite,block))
    // A late receipt can turn an inspection into a plain closed-operation
    // review. Present its new decision, never consume a stale approval.
    const current=recheckFile.inspect&&!reviews.some(r=>r.inspection)?
      {...recheckFile,inspect:undefined,approval:undefined}:recheckFile
    const review=confirmScope(db,sid,key,current,reviews)
    if(review)delay(new WriterReview(review))
  }else need(!recheckFile?.approval&&!recheckFile?.inspect,recheckFile?.direct?'文件占用已变化，本次未派发，请重新点名。':'文件占用已变化，请重新检查计划。')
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
  const inferred=write.observed?{paths:[write.observed]}:write.readOnly?{paths:[]}:
    intent(text,!!state(db).merge&&!write.legacy&&!write.supplement&&!write.replace)
  // A collaborative step has only one shared declaration. Its explicitly
  // read-only reviewer should not inherit the other members' write scope.
  const reviewing=write.collaborator&&!inferred.writes&&(inspection.test(text)||readOnly.test(text)||inferred.advisory)
  const declared=reviewing?[]:normalizeScopes(write.writeScopes)
  if(write.supplement&&!inferred.paths.length&&!inferred.writes)return
  const paths=[...new Set([...declared,...inferred.paths,...before?JSON.parse(before.paths):[]])]
  let onDemand=false
  if(!paths.length&&bound&&(inferred.writes||['develop','fix'].includes(write.kind)&&
    !write.readOnly&&!inferred.advisory&&!readOnly.test(text)&&!inspection.test(text))){
    // Only new assignments with the native guarded tool pipeline may defer
    // an *inferred* root. Keep that mode on reassignment only for a stopped,
    // untouched native job on the same root. Old or uncertain work stays fenced.
    const untouched=write.reassign&&before?.root===key&&before.onDemand===1&&before.paths==='[]'&&before.aliases==='[]'&&
      db.get('SELECT 1 FROM group_controls WHERE run=? AND stopped=1',before.run)&&
      !db.get('SELECT 1 FROM workspace_tool_events WHERE run=? AND name IN (\'write\',\'edit\') '+
        'UNION ALL SELECT 1 FROM group_writer_checks WHERE run=? '+
        'UNION ALL SELECT 1 FROM group_merge_conflicts WHERE run=? LIMIT 1',before.run,before.run,before.run)
    if(state(db).merge&&!write.legacy&&(!write.replace||untouched)&&!write.supplement&&
      !/(?:整个|全部|全量|全)(?:仓库|项目|目录)|\b(?:entire|whole) (?:repo(?:sitory)?|project|directory)\b/iu.test(text)){
      paths.push(...requiredWrites(text,write.collaborator?[]:write.acceptance))
      onDemand=!paths.length
    }else paths.push('.')
  }
  if(onDemand)need(!write.recheckFile?.approval&&!write.recheckFile?.inspect,'文件占用已变化，请重新核对后再派发。')
  if(write.workflowParent&&!write.supplement)declareChild(room,sid,run,write.workflowParent,key,bound,paths,text)
  const {keys,existing}=root?aliases(root,paths):{keys:paths}
  // With no repository, actual shared file or declared scope, bare filenames
  // in unrelated questions may refer to independent private work.
  const local=!bound&&!existing&&!declared.length&&!before&&write.anchor?JSON.stringify([sid,write.anchor]):null
  // The next manual stage has not become eligible yet. Do not let it
  // take a lock that an earlier stage in a different plan may still need.
  const binding=(write.schedule||write.workflow)&&(paths.length||inferred.writes)&&room.workspace.route(sid)?.bindingId
  let waiting=!!(write.queue&&write.plan&&write.stage>1&&(paths.length||binding))
  if(paths.length&&!write.legacy){
    need(!before||before.root===key,'原分工仓库已变化，请先核对写入范围')
    // Keep all previous claims, but a missing receipt for one file cannot
    // turn a newly observed write to an unrelated file into a conflict.
    const incoming=write.supplement&&inferred.paths.length?
      root?aliases(root,inferred.paths).keys:inferred.paths:keys
    const share=state(db).merge&&!write.legacy&&(!write.supplement||!!write.sharedTool)
    const retained=!!(share&&write.supplement&&before&&before.run===run&&
      write.observed&&JSON.parse(before.paths).includes(write.observed))
    try{checkOwners(room,sid,root,key,incoming,{...write,run,local,share,retained,
      paths:write.supplement&&inferred.paths.length?inferred.paths:paths})}
    catch(error){
      if(error instanceof Notice)error.waitScope={root:key,paths:incoming}
      if(write.recheckFile?.direct&&write.recheckFile.approval&&error instanceof WriterBusy)
        throw new Notice('核对期间有新的写入占用，本次未派发，请稍后重新点名。')
      if(!write.queue||!(error instanceof WriterBusy))throw error
      waiting=true
    }
  }
  if(write.preview)return
  if(write.supplement&&before){
    db.sql('UPDATE group_writer_claims SET paths=?,aliases=?,localAnchor=NULL WHERE run=?',JSON.stringify(paths),JSON.stringify(keys),run)
    if((bound||network(root))&&!write.observed)declareDelivery(db,run,root,resolved,{...write,text})
    return
  }
  db.sql('INSERT INTO group_writer_claims(run,root,paths,aliases,localAnchor,onDemand,memberWrite) VALUES(?,?,?,?,?,?,?)',
    run,key,JSON.stringify(paths),JSON.stringify(keys),local,onDemand?1:null,inferred.writes?1:null)
  const inspecting=!inferred.writes&&(inspection.test(text)||readOnly.test(text)||inferred.advisory||['review','verify'].includes(write.kind))
  // A UNC workspace is itself shared even without a separate checkout.
  // Track mandatory receipts without expanding child or cross-team access.
  if((bound||network(root))&&!write.legacy&&!write.readOnly&&!inspecting)declareDelivery(db,run,root,resolved,{...write,text})
  const member=write.schedule&&binding&&!waiting&&(memberOwner(db,sid,run)||earlierPlan(db,run))
  if(waiting||member)db.sql('INSERT INTO group_writer_queue VALUES(?)',run)
  if(binding)db.sql('INSERT INTO group_dispatch_pending VALUES(?,?,?)',run,binding,member?'member':waiting?'file':'ready')
  if(before&&write.reviewed&&write.replace!==run)db.sql('DELETE FROM group_writer_checks WHERE run=?',write.replace)
}

// Restore the same unsent run only. The pending row spans the interval
// between winning both resources and creating the first durable stage.
// Missing or contradictory evidence always goes through receipt inspection.
export function restoreDeclaration(room,task,input){
  const {db}=room,{id,run}=task
  const row=db.get(`SELECT s.session,s.member,s.team,p.binding FROM group_dispatch_pending p
    JOIN team_session_runs s ON s.run=p.run JOIN threads t ON t.id=s.thread AND t.run=s.run
    JOIN group_writer_claims c ON c.run=p.run
    WHERE p.run=? AND t.id=? AND t.status='recovering' AND s.kind IN ('group','mention')
    AND p.reason IN ('ready','member','file','paused')
    AND NOT EXISTS(SELECT 1 FROM stages WHERE run=p.run)
    AND NOT EXISTS(SELECT 1 FROM group_deliveries WHERE run=p.run)
    AND NOT EXISTS(SELECT 1 FROM work_times WHERE run=p.run)
    AND NOT EXISTS(SELECT 1 FROM workspace_tool_events WHERE run=p.run)
    AND NOT EXISTS(SELECT 1 FROM links WHERE thread=s.thread)
    AND NOT EXISTS(SELECT 1 FROM group_writer_checks WHERE run=p.run)
    AND NOT EXISTS(SELECT 1 FROM group_jobs WHERE run=p.run AND parent IS NOT NULL)`,run,id)
  need(row&&input.parentSession===row.session&&input.target===row.member&&row.team===task.snap.id&&
    !input.workspaceBinding&&!room.group.control.isStopped(row.session,run),invalid)
  need(room.group.current(row.session,row.binding).team===row.team,invalid)
  validateWriter(room,row.session,run)
  db.sql('INSERT OR IGNORE INTO group_writer_queue VALUES(?)',run)
}

export function waitForDeclaration(room,task,actor,signal){
  const {db}=room,{run,parentSession:sid}=task
  const ticket=db.get(`SELECT p.binding,p.reason FROM group_writer_queue q
    LEFT JOIN group_dispatch_pending p ON p.run=q.run WHERE q.run=?`,run)
  if(!ticket)return
  const until=ticket.binding?Infinity:Date.now()+1000*Math.min(actor.timeout||900,task.snap.timeout||900,
    actor.totalTimeout||Infinity,task.snap.totalTimeout||Infinity)
  const reason=value=>{
    if(!ticket.binding||ticket.reason===value)return
    db.sql('UPDATE group_dispatch_pending SET reason=? WHERE run=?',value,run)
    ticket.reason=value
  }
  let offered=false
  const claim=()=>{
    validateWriter(room,sid,run)
    const c=db.get(`SELECT c.*,g.root plan,g.stage FROM group_writer_claims c
      JOIN threads t ON t.run=c.run AND t.status='running' LEFT JOIN group_steps g ON g.run=c.run
      WHERE c.run=?`,run)
    need(c&&!room.group.control.isStopped(sid,run),invalid)
    if(ticket.binding){
      need(room.group.current(sid,ticket.binding).team===task.snap.id,invalid)
      if(room.group.control.isPaused(sid,run))return false
    }
    const root=writerRoot(room,sid)
    const keys=JSON.parse(c.aliases)
    if(root)keys.push(...aliases(root,JSON.parse(c.paths)).keys)
    const workflowParent=!ticket.binding&&childScope(room,sid,run)?.parent
    if(keys.length)checkOwners(room,sid,root,c.root,keys,{run,plan:c.plan,stage:c.stage,local:c.localAnchor,paths:JSON.parse(c.paths),share:state(db).merge,workflowParent})
    if(ticket.binding){
      const owner=memberOwner(db,sid,run)
      if(owner)throw new MemberBusy(owner)
      if(!offered&&earlierPlan(db,run))return 'plan'
      room.group.validateExecution(task,actor)
      reason('ready')
    }
    need(db.sql('DELETE FROM group_writer_queue WHERE run=?',run).changes,invalid)
    return true
  }
  const enter=async()=>{
    for(;;){
      const admitted=await waitUntilFree(room,run,signal,()=>until,claim,null,e=>{
        offered=false
        reason(e instanceof MemberBusy?'member':'file')
        observeDeclaration(db,run,e instanceof MemberBusy?'member_wait':'writer_wait')
      })
      observeDeclaration(db,run,null)
      if(admitted===true)return
      if(admitted==='plan'){
        // Offer the earlier node one ordinary scheduling pass. A paused,
        // ineligible or file-blocked plan must not reserve a member.
        offered=true
        await room.group.workflow.wake(sid)
      }else{
        reason('paused')
        await room.group.control.wait(task,signal)
      }
    }
  }
  return enter().catch(error=>{
    observeDeclaration(db,run,'cancel')
    if(db.db.isOpen!==false&&!room.closing&&!room.flow?.closing){
      db.sql('DELETE FROM group_writer_queue WHERE run=?',run)
      if(ticket.binding)db.sql('DELETE FROM group_dispatch_pending WHERE run=?',run)
    }
    throw error
  })
}

export function writerPrompt(db,run){
  const claim=db.get("SELECT paths,onDemand FROM group_writer_claims WHERE run=?",run)
  if(claim)return (claim.onDemand?'尚未声明完整写入范围，按实际文件核对。遇到中断占用请报告具体文件，不要改用命令绕开核对。':'')+
    (claim.paths==='[]'?'':'协调中的预计写入范围：'+claim.paths+'。')+
    deliveryPrompt(db,run)+
    '修改前用本地 read 读取最新文件，优先用 edit 精确修改自己的部分。同一文件可并行分工。受支持的文本修改先在独立工作区暂存，每次写入由系统合并、校验并通过原生工具提交。交付前核对合并后的调用和业务结果，说明未验证的部分。冲突时保留文件，向负责人报告位置及双方意图，勿强行覆盖。版本不明须重读，缺回执先核对，不重复执行。不授予额外权限。命令、补丁等未核实目标的操作不保证隔离，变更范围前先报告。'
}

const failedWrite='共享文件写入失败，请核对已写入的部分，再补齐当前文件。'
// Only a native write already publishing this exact predecessor can
// advance its proof. Never wait for a declaration, approval or task.
function publishingPeer(db,run,root,row){
  if(!root)return
  const target=resolve(root,row.path)
  const {preparing,active}=state(db)
  for(const p of preparing.values()){
    if(p.owner===run||!p.publishing||!p.guarded||active.get(p.token)!==p.owner||
      p.target!==target||p.observed!==row.path||p.stamp.split('\0')[1]!==row.stamp)continue
    if(p.main?p.livePeers?.has(run):p.predecessors?.get(run)?.event===row.event)
      return {owner:p.owner}
  }
  // A different Web process sharing this ledger cannot signal our local
  // waiters. Its exact in-flight member check is a hint to poll, not proof.
  // The tool event may already be done while advanceMerge is still pending.
  const peer=db.get(`SELECT c.run FROM group_writer_claims a
    JOIN group_writer_checks c ON c.root=a.root AND c.run<>a.run
    JOIN team_session_runs s ON s.run=c.run
    JOIN threads t ON t.id=s.thread AND t.run=c.run AND t.status='running' AND t.pid<>?
    JOIN stages g ON g.run=c.run AND g.state='running'
    JOIN workspace_tool_events e ON e.run=c.run AND e.request=g.request AND e.name IN ('write','edit') AND e.state IN ('running','done')
    WHERE a.run=? AND json_extract(c.aliases,'$[0]')=? LIMIT 1`,process.pid,run,row.path)
  if(peer)return {owner:peer.run,remote:true}
}
export function checkWriterDelivery(room,sid,run,allowWait=false){
  const {db}=room
  const pending=db.get('SELECT path,reason FROM group_merge_conflicts WHERE run=? ORDER BY path LIMIT 1',run)
  if(pending)throw new Notice((pending.reason===failedWrite?'文件写入待核对 · ':'文件合并待核对 · ')+pending.path+'。'+pending.reason)
  return verifyDelivery(db,run,()=>{
    validateWriter(room,sid,run)
    return writerRoot(room,sid)
  },allowWait?(root,row)=>publishingPeer(db,run,root,row):null)
}

// release() wakes the local waiter after advanceMerge. A wake-up (including
// cancellation or a missed signal) can only trigger a fresh validation.
export async function waitForWriterDelivery(db,run,request,peer,signal,until){
  signal.throwIfAborted()
  const {waiters}=state(db)
  const finish=observeFileWait(db,run,request)
  try{
    await new Promise(resolve=>{
      const entry={run,owner:peer.owner,reason:writerWait+'，等待写入回执后自动核对交付。',wake(){
        waiters.delete(entry)
        clearTimeout(timer)
        signal.removeEventListener('abort',entry.wake)
        resolve()
      }}
      const timer=setTimeout(entry.wake,Math.min(until-Date.now(),peer.remote?100:2000))
      waiters.add(entry)
      signal.addEventListener('abort',entry.wake,{once:true})
    })
  }finally{finish?.()}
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
const rejectedWrite=e=>e.message===changed||e.message===missingWrite||e.message===interruptedWrite
const mainTeam=link=>link.workspace?.kind==='team'&&link.scope==='ws-team'
const localTool=(link,exec)=>!exec.host&&!exec.parent?.host&&(mainTeam(link)||link.project?.kind==='team')
const writeTool=exec=>exec.name==='write'||exec.name==='edit'

// DSH materializes the requested text, its numbered rows and sometimes a
// second byte buffer for the merge witness. Bound those in-flight buffers,
// not retained results or the total number of branches. Readers keep their
// own native calls, authorization, observed versions and proof windows.
function readBudget(){
  const limit=4*1024*1024,parallel=16,small=32*1024
  const queue=new Set(),quick=new Set()
  let used=0,active=0,page,window
  // Long lines may be slices that keep a whole backing string per reader
  // alive until the last branch finishes. Reuse only equal string values
  // in a native read window. DSH revalidates and projects a fresh value
  // and metadata for each call. Keep nonstandard tool output untouched.
  function compact(p,result){
    const value=result?.value,lines=value?.lines
    if(!active||!p.shared||p.main||result.isError||!Array.isArray(lines)||lines.length>4096||
       !Object.isFrozen(value)||value.path!==p.target||!lines.every(row=>typeof row?.text==='string'))return result
    const length=lines.reduce((n,row)=>n+row.text.length,0)
    // Reprojection has a transient cost. Reserve it for large pages where
    // retaining one native backing string per result would dominate.
    if(length<512*1024||length>1024*1024)return result
    const domain=p.mergeDomain||p.sid
    if(window&&window.stamp===p.stamp&&window.domain===domain&&window.lines.length===lines.length&&
       lines.every((row,i)=>row.text===window.lines[i])){
      return {...result,value:{...value,lines:lines.map((row,i)=>({...row,text:window.lines[i]}))}}
    }
    window={stamp:p.stamp,domain,lines:lines.map(row=>row.text)}
    return result
  }
  function drain(){
    while(queue.size&&active<parallel){
      let waiter=queue.values().next().value
      if(used+waiter.bytes>limit){
        // Spend spare capacity on short reads while a large one waits.
        // Limit overtakes per head so steady small traffic cannot starve it.
        const next=quick.values().next().value
        if(!next||waiter.passes>=4||used+next.bytes>limit)break
        waiter.passes++
        waiter=next
      }
      queue.delete(waiter)
      quick.delete(waiter)
      waiter.start()
    }
  }
  const schedule=(bytes,rows,signal,run)=>{
    if(bytes===undefined)return run(false)
    bytes=Math.min(bytes||0,1024*1024)
    // Large windows can keep both the decoded source and rendered rows
    // alive. Leave capacity for both, while short probes remain parallel.
    if(bytes>=128*1024&&(rows??2000)>32)bytes*=2
    const enter=async delayed=>{
      used+=bytes
      active++
      try{
        signal?.throwIfAborted()
        return await run(delayed)
      }finally{
        used-=bytes
        active--
        drain()
        if(!active)page=window=undefined
      }
    }
    if(!queue.size&&active<parallel&&used+bytes<=limit)return enter(false)
    signal?.throwIfAborted()
    return new Promise((resolve,reject)=>{
      const cancel=()=>{
        if(queue.delete(waiter)){
          quick.delete(waiter)
          reject(signal.reason)
          drain()
        }
      }
      const waiter={bytes,passes:0,start(){
        signal?.removeEventListener('abort',cancel)
        resolve(enter(true))
      }}
      queue.add(waiter)
      signal?.addEventListener('abort',cancel,{once:true})
      if(bytes<=small){
        quick.add(waiter)
        drain()
      }
    })
  }
  // DSH renders a numbered text page per read. During a fan-out, reuse only
  // an identical immutable string, never another reader's result or metadata.
  // Keep one bounded page only while there are other reads in flight.
  function present(p,result,decision){
    if(!active||!p?.shared||p.main||result.isError||decision.kind!=='accept'||
       Object.hasOwn(decision,'value')||Object.hasOwn(decision,'content'))return decision
    const item=result.content?.length===1&&result.content[0]
    if(item?.type!=='text'||typeof item.text!=='string'||item.text.length<small||item.text.length>1088*1024)return decision
    if(page&&page.target===p.target&&page.stamp===p.stamp&&page.text===item.text){
      return {...decision,content:[{...item,text:page.text}]}
    }
    page={target:p.target,stamp:p.stamp,text:item.text}
    return decision
  }
  return {schedule,present,compact}
}

export function writerGuard(room,cwd,ctx,canRead,fileVeto){
  const {db}=room,{preparing,active}=state(db)
  const bridge=mergeBridge(ctx,canRead,db)
  const {stage,release:discard,publish}=workspaceTools(db,canRead)
  async function commit(p,exec,native){
    try{return await publish(p,exec,()=>latest(p,exec),async()=>{
      const result=await native()
      // No new mutation or retry on a failed readback. A missing witness
      // leaves the member's original delivery pending review.
      if(p.main&&p.livePeers&&!p.merge?.unchanged&&!result.isError)try{await bridge.verifyLeader(p,exec)}catch{}
      return result
    })}
    catch(error){
      if(!p.main&&error instanceof Notice)p.rejection=error.message
      throw error
    }
  }
  const budget=readBudget()
  state(db).merge=!!bridge
  state(db).forget=bridge?.forget
  const pending=new WeakMap(),reads=new WeakMap(),seen=new WeakMap(),turns=new WeakMap()
  const childReads=new WeakMap()
  const guardedCalls=new WeakSet(),beforeNative=new WeakSet()
  function childFile(link,exec){
    if(!link.leaf)return
    const session=exec.agent.session,sid=session.header?.parentSession
    const scope=childScope(room,sid,link.run)
    need(scope,childStale)
    const working=cwd(session)
    // A branch retains private outputs. Inherit no unrestricted access to the
    // rest of this machine even if both actor profiles use full permissions.
    need(fileVeto&&working,childRead)
    if(!fileVeto(link.root,working,exec.arguments))return scope
    const {root,bound}=location(room,sid)
    const raw=exec.arguments?.file_path??exec.arguments?.path??'.'
    need(bound&&root&&hash(fold(root))===scope.root&&typeof raw==='string'&&
      !/^~|^[A-Za-z]:[^/\\]|[\x00-\x1f]/.test(raw)&&
      (!/^[/\\]{2}/.test(raw)||sharePath(raw)&&sharePath(root)&&inside(root,resolve(raw))),childRead)
    const original=resolve(working,raw.replaceAll('\\','/')),path=resolved(original)
    need(sameLocal(original,path)&&!fileVeto(root,root,{file_path:path}),childRead)
    if(writeTool(exec)){
      const name=inside(root,path)
      need(bridge&&name&&covers(scope.paths,name),childDenied)
    }
    return scope
  }
  function describe(link,exec){
    const main=mainTeam(link),session=exec.agent.session
    const scope=childFile(link,exec)
    const sid=main?session.id:session.header?.parentSession
    const file=exec.arguments?.file_path??exec.arguments?.path
    need(typeof file==='string'&&file.trim()&&file.length<=4096&&!/[\x00-\x1f]/.test(file),'请提供可核对的本地写入路径')
    const working=cwd(session)
    const original=resolve(working||link.root,file.replaceAll('\\','/'))
    if(writeTool(exec)){
      need(!lockPath(original),invalid)
      if(network(original)){
        const {root}=location(room,sid)
        need(sharePath(original)&&((root&&inside(root,original))||(!main&&inside(link.root,original))),invalid)
      }
    }
    const target=resolved(original)
    const branch=resolved(link.root),local=inside(branch,target)
    // The same synchronous description needs only one route and binding.
    // Never keep this result across a wait, approval or native call.
    const route=room.workspace.route(sid),loc=location(room,sid,route)
    const {root}=loc,path=inside(root,target)
    if(!main&&!path&&/^(?:deliverables|artifacts)\//i.test(local||''))return
    const observed=path||(!main&&local)
    if(!observed){
      need(!writeTool(exec)||!network(target),invalid)
      return
    }
    const reader=JSON.stringify([session.id,link.agent,link.workspace?.bindingId??link.project?.bindingId])
    // A native tool targeting this task's own directory does not also write
    // the same relative name in the checkout. Keep its actual file checks,
    // but never use a branch file as a shared read, merge or delivery proof.
    if(!path&&bridge&&root&&fileVeto&&!fileVeto(link.root,working,{file_path:file})){
      const key=hash(fold(branch)),keys=aliases(branch,[observed]).keys
      return {session,sid,main,name:link.who?.name,key,branch,observed,keys,original,target,
        stamp:[target,version(target),''].join('\0'),shared:false,reader,owner:link.run}
    }
    const key=hash(root?fold(root):'session:'+sid)
    const keys=root?aliases(root,[observed]).keys:[observed]
    const peer=root&&resolve(root,observed)
    const stamp=[target,version(target),peer&&peer!==target?version(peer):''].join('\0')
    return {session,sid,main,name:link.who?.name,key,root,observed,keys,stamp,original,target,
      shared:!!path,reader,workflowParent:scope?.parent,
      mergeDomain:bridge?mergeDomain(room,sid,root,route,loc):undefined,owner:main?'main:'+sid:link.run}
  }
  // A refused shared edit must not turn into a successful delivery just
  // because the member sent a text reply. Mark the refusal outside the
  // reservation transaction, which rolls back on an early version change.
  function refused(p,error){
    if(!bridge||!p?.shared||p.main||!(error instanceof Notice))return
    const previous=seen.get(p.session)?.get(fold(p.observed))
    if(previous&&previous!==p.stamp)bridge.invalidate(p)
    db.sql('INSERT OR REPLACE INTO group_merge_conflicts VALUES(?,?,?)',p.owner,p.observed,error.message)
  }
  const seenPath=p=>p.branch?p.key+'\0'+fold(p.observed):fold(p.observed)
  function remember(p){
    const versions=seen.get(p.session)||new Map()
    versions.delete(seenPath(p))
    versions.set(seenPath(p),p.stamp)
    if(versions.size>512)versions.delete(versions.keys().next().value)
    seen.set(p.session,versions)
  }
  function verify(p,before,allowMerge=false){
    if(before)need(p&&before.owner===p.owner&&before.key===p.key&&before.observed===p.observed&&
      before.target===p.target&&before.session===p.session&&before.sid===p.sid&&
      before.reader===p.reader&&before.mergeDomain===p.mergeDomain&&before.shared===p.shared,invalid)
    if(!p)return
    if(allowMerge)return
    const previous=seen.get(p.session)?.get(seenPath(p))
    if(before&&before.stamp!==p.stamp){
      remember(before)
      throw new Notice(changed)
    }
    need(!previous||p.stamp===previous||before?.merge&&before.stamp===p.stamp,changed)
  }
  // A parent/child repository rebind changes root hashes and relative
  // paths, not the file. Check unresolved native writes under each other
  // possible root. Only the original binding may attest or retire them.
  function otherRoot(p,exec){
    if(!p.shared&&!p.branch)return
    for(const [call,held] of preparing){
      if(call!==exec&&held.key!==p.key&&held.target===p.target)
        throw new WriterBusy(held.owner,'其他成员',held.watch??=Symbol())
    }
    if(!db.get('SELECT 1 FROM group_writer_checks WHERE root!=? LIMIT 1',p.key))return
    const roots=new Map()
    for(let dir=dirname(p.target);dir!==dirname(dir);dir=dirname(dir)){
      const key=hash(fold(dir))
      if(key!==p.key)roots.set(key,dir)
    }
    const files=p.keys.filter(k=>k.startsWith(':file/'))
    for(const row of db.all('SELECT id,root,aliases FROM group_writer_checks WHERE root IN (SELECT value FROM json_each(?))',
      JSON.stringify([...roots.keys()]))){
      const path=relative(roots.get(row.root),p.target).replaceAll('\\','/')
      if(!overlap({writeScopes:[path,...files]},{writeScopes:JSON.parse(row.aliases)}))continue
      if(active.has(row.id))throw new WriterBusy(active.get(row.id),'其他成员')
      throw new Notice('同一文件在另一仓库目录下仍有写入回执待核对。请在原会话恢复原仓库目录，完整读取并核对文件后再继续。')
    }
  }
  function claim(p,link,exec,preview){
    const refresh=cacheWrites.get(exec)
    need(!refresh||refresh.until>Date.now(),'缓存更新资格已到期，请核对原操作，勿重复刷新。')
    otherRoot(p,exec)
    // Only exact claims accepted in the final transaction can contribute
    // an earlier receipt. Keep no peer data past this native operation.
    const share=p.shared&&bridge?.eligible(p)&&(!p.main||!refresh)
    const livePeers=share&&!preview?new Map():undefined
    if(p.main)checkOwners(room,p.sid,p.root,p.key,p.keys,{main:true,exec,paths:[p.observed],share,livePeers})
    else{
      const row=currentWriter(room,link,p.session,p.sid)
      if(p.request)need(p.request===row.request,invalid)
      p.request=row.request
      if(p.branch)return checkOwners(room,p.sid,p.branch,p.key,p.keys,{run:link.run,exec,paths:[p.observed]})
      reserveWriter(room,p.sid,link.run,{...row,text:'',replace:link.run,supplement:true,observed:p.observed,exec,preview,
        sharedTool:share,livePeers,workflowParent:p.workflowParent})
    }
    if(livePeers?.size)p.livePeers=livePeers
  }
  function release(session,key,confirmed){
    const calls=pending.get(session),p=calls?.get(key)
    if(!p)return
    p.lease?.release()
    discard(p.exec)
    calls.delete(key)
    if(!calls.size)pending.delete(session)
    preparing.delete(p.exec)
    p.publishing?.resolve()
    if(p.token){
      active.delete(p.token)
      if(confirmed)db.sql('DELETE FROM group_writer_checks WHERE id=? AND run IS ?',p.token,p.main?null:p.owner)
      if(p.main)db.sql('DELETE FROM group_main_writes WHERE id=?',p.mainToken)
    }
    wakeWriters(db,p.owner)
    if(p.main||!p.token){
      room.group?.workflow?.settle(null,{root:p.key,paths:p.keys})
    }
  }
  function interruptedReads(p){
    return db.all(`SELECT c.run,c.generation,c.root,c.paths,c.aliases,s.session,s.team,s.thread,s.member,t.updated,t.pid,l.session branch,
      (SELECT max(id) FROM workspace_tool_events WHERE run=c.run) AS through
      FROM group_writer_claims c JOIN team_session_runs s ON s.run=c.run
      JOIN threads t ON t.id=s.thread AND t.run=s.run
      JOIN links l ON l.thread=t.id AND l.agent=s.member
      WHERE c.root=? AND c.paths!='[]' AND s.session=? AND t.status='interrupted' AND t.pid IS NULL
        AND NOT EXISTS(SELECT 1 FROM group_writer_retired x WHERE x.generation=c.generation AND x.interruptedAt=t.updated)
        AND EXISTS(SELECT 1 FROM json_each(c.aliases) WHERE value=?)`,p.key,p.sid,p.observed)
      .filter(r=>r.through&&!room.flow?.active.has(r.thread)&&!busyBranch(room,r.branch)&&
        r.team===room.workspace.route(p.sid)?.team&&!room.group.control.isPaused(p.sid,r.run))
  }
  function recordRead(link,exec){
    // Capture the interrupted generation before the read starts. A read
    // begun before the interruption cannot attest to its resulting file.
    const p=describe(link,exec)
    if(!p)return
    const checks=p.main?db.all(`SELECT id,aliases,run FROM group_writer_checks WHERE session=? AND root=?`,p.sid,p.key)
      .filter(c=>!active.has(c.id)&&JSON.parse(c.aliases).includes(p.observed)):[]
    const prior=p.main?interruptedReads(p):[]
    reads.set(exec,{link,p,checks,prior})
  }
  function registerRead(read,p){
    const wake=new Set(p.keys)
    const owners=new Map(interruptedReads(p).map(r=>[r.run,r]))
    const stable=new Set()
    for(const old of read.prior){
      const r=owners.get(old.run)
      if(!r||r.generation!==old.generation||r.updated!==old.updated||r.through!==old.through||
         r.paths!==old.paths||r.branch!==old.branch||r.team!==old.team)continue
      db.sql('INSERT OR REPLACE INTO group_writer_probes VALUES(?,?,?,?,?)',
        r.generation,r.updated,hash(p.observed),hash(p.stamp),r.through)
      stable.add(r.run)
    }
    let removed=false
    for(const c of read.checks){
      if(active.has(c.id))continue
      if(c.run&&!stable.has(c.run)&&db.get(`SELECT 1 FROM threads WHERE run=?
        AND status IN ('interrupted','queued','running','recovering','approval')`,c.run))continue
      if(!db.sql('DELETE FROM group_writer_checks WHERE id=? AND session=? AND root=? AND aliases=?',c.id,p.sid,p.key,c.aliases).changes)continue
      removed=true
      const r=owners.get(c.run)
      if(r)db.sql('INSERT INTO group_writer_readbacks VALUES(?,?,?)',c.id,r.generation,r.updated)
    }
    for(const run of stable){
      const owner=owners.get(run)
      // Only interrupted writes with original check IDs can resume without
      // explicit review. Closed writes without proofs require a new ticket.
      if(db.get('SELECT 1 FROM group_writer_readbacks WHERE generation=? AND interruptedAt=?',owner.generation,owner.updated)&&
         retireInterrupted(room,p.sid,owner)){
        for(const key of JSON.parse(owner.aliases))wake.add(key)
        removed=true
      }
    }
    if(removed)return {root:p.key,paths:[...wake]}
  }
  function latest(p,exec){
    p.lease?.check()
    const live=p.authorized()
    need(live&&(p.main?mainTeam(live):live.run===p.owner)&&preparing.get(p.exec)===p&&p.token&&active.has(p.token),invalid)
    const next=describe(live,exec)
    verify(next,p)
    if(!p.main)need(currentWriter(room,live,p.session,p.sid).request===p.request,invalid)
    if(exec.name==='write'&&p.stamp.split('\0')[1]!=='-')need(canRead(p,exec),changed)
    return next
  }

  // A read between physical save and tools/result can otherwise publish a
  // fresh snapshot epoch before the writer has attested the same change.
  // Only synchronize native I/O on that exact path. Readers may overlap.
  // Never wait for an approval or the rest of a parent/child task.
  const readers=new Map()
  async function settled(gate,signal){
    signal.throwIfAborted()
    const cancelled=Promise.withResolvers()
    const abort=()=>cancelled.reject(signal.reason)
    signal.addEventListener('abort',abort,{once:true})
    try{await Promise.race([gate.promise,cancelled.promise])}
    finally{signal.removeEventListener('abort',abort)}
    signal.throwIfAborted()
  }
  async function readWindow(read,exec,run){
    const {p}=read
    if(!p.shared)return run(p)
    let waited=false
    for(;;){
      let pending
      for(const writer of preparing.values()){
        if(writer.publishing&&writer.target===p.target){pending=writer.publishing;break}
      }
      if(!pending)break
      await settled(pending,exec.signal)
      waited=true
    }
    if(waited){
      const now=describe(read.link,exec)
      need(now?.target===p.target&&now.key===p.key&&now.reader===p.reader&&now.sid===p.sid&&
        now.session===p.session&&now.mergeDomain===p.mergeDomain&&canRead(p,exec),invalid)
    }
    // Only use an existing network marker. Readers never need write access.
    // Wait before joining the local reader set: a writer may already hold
    // the server lock and be draining that set before the native replace.
    const shared=network(p.target)&&canRead(p,exec)?
      await reserveNetwork(p.target,exec.signal,undefined,true):undefined
    const window=readers.get(p.target)||{...Promise.withResolvers(),count:0}
    readers.set(p.target,window)
    window.count++
    try{
      if(shared){
        exec.signal?.throwIfAborted()
        const now=describe(read.link,exec)
        need(now?.target===p.target&&now.key===p.key&&now.reader===p.reader&&now.sid===p.sid&&
          now.session===p.session&&now.mergeDomain===p.mergeDomain&&canRead(p,exec),invalid)
        if(now.stamp!==p.stamp){read.p=now;read.checks=[];read.prior=[]}
      }
      return await run(read.p)
    }finally{
      shared?.release()
      if(!--window.count){
        readers.delete(p.target)
        window.resolve()
      }
    }
  }
  return {
    // No waiting inside either SQLite transaction. The actual native write
    // must still pass the full guard after the external work finishes.
    checkCache(link,exec,path,waiting,ticket){
      const probe={...exec,name:'write',arguments:{file_path:path}}
      const p=describe(link,probe)
      if(!p?.shared)return
      if(waiting){
        if(p.main)return
        const held=db.get('SELECT paths,aliases FROM group_writer_claims WHERE run=? AND root=?',p.owner,p.key)
        if(!held)return
        const paths=JSON.parse(held.paths)
        if(overlap({writeScopes:p.keys},{writeScopes:JSON.parse(held.aliases)})&&!sharedPaths(p.root,[p.observed],paths))
          throw new Notice('当前分工占用缓存所在的文件或目录，其他成员无法完成刷新。请先完成当前分工，不要重复刷新。')
        return
      }
      try{db.tx(()=>{
        claim(p,link,probe,true)
        if(ticket){
          db.sql('DELETE FROM group_cache_holds WHERE expires<=?',Date.now())
          db.sql('INSERT INTO group_cache_holds VALUES(?,?,?,?,?)',ticket.generation,p.owner,p.key,JSON.stringify(p.keys),ticket.until)
        }
      })}
      catch(error){
        if(error instanceof WriterBusy&&error.exact&&!ticket&&!circular(db,p.owner,error.owner))return 'wait'
        if(error instanceof WriterBusy)throw new Notice('缓存写入范围已被占用，尚未发起刷新。请等待文件释放后重新读取。')
        throw error
      }
      if(!ticket)return
      const {generation,until}=ticket
      const {owner,key,keys}=p
      const grants=refreshSessions.get(p.session)??new Set()
      grants.add(generation)
      refreshSessions.set(p.session,grants)
      const release=()=>{
        clearTimeout(timer)
        grants.delete(generation)
        if(db.db.isOpen===false)return
        // A failed wake-up must not turn a committed publication into a retry.
        // Other connections also check expiry when taking a new reservation.
        try{
          if(db.sql('DELETE FROM group_cache_holds WHERE generation=?',generation).changes){
            wakeWriters(db,owner)
            room.group?.workflow?.settle(null,{root:key,paths:keys})
          }
        }catch{
          ctx.logger?.warn?.('缓存占用释放通知未完成，请核对更新记录，勿重复请求。')
        }
      }
      const timer=setTimeout(release,Math.max(1,until-Date.now())).unref()
      return release
    },
    unsent:exec=>beforeNative.has(exec),
    rebaseOf(exec,outer){
      try{
        const p=bridge?.child(exec)
        return p?.exec===outer&&preparing.get(outer)===p&&active.has(p.token)
      }catch{return false}
    },
    evidence(link,exec){
      const p=preparing.get(exec)||bridge?.child(exec)
      if(!p?.token||!active.has(p.token)||p.main||!bridge?.evidence(p,exec,true)||!canRead(p,exec))return
      const valid=current=>{
        if(current?.run!==p.owner||current.denied||!canRead(p,exec))return false
        const post=describe(current,exec)
        return post?.key===p.key&&post.target===p.target&&post.session===p.session&&
          currentWriter(room,current,p.session,p.sid).request===p.request&&
          (p.verifiedEqual?p.verifiedEqual===post.stamp:bridge.evidence(post,exec,false))
      }
      if(link.run===p.owner)return {root:p.root,file:p.target,valid,parent:p.exec!==exec?p.exec:undefined,
        receipt:p.receipt??={}}
    },
    async execute(exec,next){
      const child=childReads.get(exec)
      if(child)need(childFile(child,exec),childStale)
      // A turn may end between the synchronous guard and dispatch. Losing
      // that reservation must not turn this call into an unguarded tool.
      if(guardedCalls.has(exec))need(active.has(preparing.get(exec)?.token),invalid)
      if(!bridge){
        // Permission probes can run without a filesystem provider. An actual
        // shared replacement must never fall back to an unconditional write.
        const p=preparing.get(exec)
        if(exec.name==='write'&&p?.shared)need(p.stamp.split('\0')[1]==='-'&&version(p.target)==='-',changed)
        return next()
      }
      const read=reads.get(exec)
      if(read){
        const {p}=read
        // The local version tuple contains the source byte size after dev/ino.
        const size=p.shared?Number(p.stamp.split('\0')[1].split(':')[2]):undefined
        return budget.schedule(size,exec.arguments.limit,exec.signal,delayed=>readWindow(read,exec,async p=>{
          if(delayed){
            const now=describe(read.link,exec)
            need(now?.target===p.target&&now.key===p.key&&now.reader===p.reader&&now.sid===p.sid&&
              now.session===p.session&&now.mergeDomain===p.mergeDomain&&canRead(p,exec),invalid)
            need(now.stamp===p.stamp,changed)
          }
          const preview=await bridge.beforeRead(p,exec)
          const result=await next()
          try{
            // The guard can precede actual I/O by an entire peer commit.
            // Admit only the precise version attested by this native read;
            // never let it release an earlier interruption review.
            const version=p.shared&&!result.isError&&bridge.witnessed(p,exec)
            if(version&&version!==p.stamp.split('\0')[1]){
              const now=describe(read.link,exec)
              need(now?.target===p.target&&now.key===p.key&&now.reader===p.reader&&now.sid===p.sid&&
                now.session===p.session&&now.mergeDomain===p.mergeDomain&&canRead(p,exec)&&
                version===now.stamp.split('\0')[1],invalid)
              read.p=p=now
              read.checks=[]
              read.prior=[]
            }
            read.text=await bridge.capture(p,exec,result,()=>describe(read.link,exec),preview)
          }catch{}
          if(size>syncProofLimit&&!p.main&&!result.isError&&!exec.signal?.aborted)try{
            const row=readbackTarget(db,p)
            const proof=row?.required&&(!row.reviewed||row.stamp!==p.stamp.split('\0')[1])&&bridge.cover(p,exec,result,true)
            if(proof&&fullCoverage(proof))
              read.checked=await streamHandoff(p,proof,row,()=>canRead(p,exec),exec.signal)
          }catch{/* No readback without a stable, authorized scan. */}
          return budget.compact(p,result)
        }))
      }
      const p=bridge.child(exec)||preparing.get(exec)
      // A rebase can ask DSH to approve a nested write. Only a failure
      // before either request enters the native tool is safe to retry.
      if(p?.token&&p.shared){
        beforeNative.add(exec)
        const native=next
        next=async()=>{
          p.publishing??=Promise.withResolvers()
          const pending=readers.get(p.target)
          if(pending){
            await settled(pending,exec.signal)
            latest(p,exec)
          }
          beforeNative.delete(exec)
          if(p.exec!==exec)beforeNative.delete(p.exec)
          return native()
        }
      }
      if(p?.branch){
        latest(p,exec)
        return next()
      }
      if(p?.token&&p.shared&&!p.main&&p.exec===exec)p.dispatched=true
      if(!p?.merge){
        if(!p?.guarded)return next()
        latest(p,exec)
        const receipt=p.receipt
        if(!receipt?.after&&!p.main&&Number(p.stamp.split('\0')[1].split(':')[2])>syncProofLimit)
          need(!db.get('SELECT 1 FROM group_writer_targets WHERE run=? AND path=? AND required',p.owner,p.observed),unverified)
        if(receipt?.before){
          try{await receipt.before(p.stamp.split('\0')[1],exec.signal,()=>p.authorized()&&canRead(p,exec))}
          catch{
            exec.signal?.throwIfAborted()
            throw new Notice(unverified)
          }
          latest(p,exec)
        }
        const result=await commit(p,exec,()=>bridge.original(p,exec,next))
        if(receipt?.after&&!result.isError&&!exec.signal?.aborted)try{
          const stamp=version(p.target)
          if(Number(stamp.split(':')[2])>syncProofLimit)await receipt.after(stamp,exec.signal,p.authorized)
        }catch{/* A completed native mutation must not be replayed on scan failure. */}
        return result
      }
      latest(p,exec)
      const apply=()=>bridge.apply(p,exec,next,()=>latest(p,exec))
      // A rebased native write runs a nested DSH guard. The outer operation
      // already owns the file lock until the nested receipt has been verified.
      return p.exec!==exec?apply():commit(p,exec,apply)
    },
    async prepare(link,exec,recheck,approved,cacheTicket){
      if(!localTool(link,exec)||!writeTool(exec))return
      const wholeRecord=!!cacheTicket
      if(cacheTicket)cacheWrites.set(exec,cacheTicket)
      let p,finishWait
      try{
        const inner=bridge?.child(exec)
        if(inner){latest(inner,exec);return}
        p=describe(link,exec)
        if(!p)return
        const turn=turns.get(p.session),observed=seen.get(p.session)?.get(seenPath(p))
        if(approved&&p.shared&&!p.main&&bridge){
          const seenAt=seen.get(p.session)?.get(fold(p.observed))
          stage(p,exec,bridge.draft(p,exec,seenAt),true)
        }
        const limit=Date.now()+1000*Math.min(link.who?.timeout||900,link.snap?.timeout||900)
        const until=()=>Math.min(cacheTicket?.until??Infinity,p.request?(currentDeadline(p.owner,p.request)?.deadline-1000||limit):limit)
        let first=true
        await waitUntilFree(room,p.owner,exec.signal,until,()=>{
          need(!cacheTicket||cacheTicket.until>Date.now(),'缓存更新资格已到期，请核对原操作，勿重复刷新。')
          if(!first){
            // A wake-up is not an authorization. Never let a new turn,
            // branch request or intervening read adopt a waiting draft.
            need(turns.get(p.session)===turn,invalid)
            link=recheck()
            need(link,invalid)
            const now=describe(link,exec)
            const fresh=seen.get(p.session)?.get(seenPath(p))
            need(fresh===observed||!observed&&fresh===p.stamp,changed)
            verify(now,p,!wholeRecord&&observed&&bridge?.eligible(p)&&bridge.eligible(now))
            now.request=p.request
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
        },()=>p,()=>{
          if(!p.main)finishWait??=observeFileWait(db,p.owner,p.request)
        })
        finishWait?.()
        finishWait=undefined
        if(bridge&&p.shared){
          if(approved&&network(p.target)){
            // Do not wait on a network lock inside a local DB transaction
            // or while waiting for user approval. A wake-up grants no rights.
            const lock=await reserveNetwork(p.target,exec.signal,until)
            if(preparing.get(exec)!==p){lock.release();throw new Notice(invalid)}
            p.lease=lock
            exec.signal?.throwIfAborted()
            need(turns.get(p.session)===turn&&seen.get(p.session)?.get(seenPath(p))===observed,invalid)
            link=recheck()
            need(link&&Date.now()<until(),invalid)
            const now=describe(link,exec)
            verify(now,p,!wholeRecord&&observed&&bridge.eligible(p)&&bridge.eligible(now))
            p.stamp=now.stamp
            p.keys=now.keys
          }
          const previous=seen.get(p.session)?.get(fold(p.observed))
          try{
            const cacheRecord=wholeRecord&&!db.get('SELECT 1 FROM group_writer_targets WHERE run=? AND path=? AND required',p.owner,p.observed)
            await bridge.prepare(p,exec,previous,cacheRecord)
            // A managed cache must never publish a mixture of two refreshes.
            need(!wholeRecord||!p.merge,changed)
          }
          catch(error){
            refused(p,error)
            throw error
          }
        }
      }catch(e){
        finishWait?.()
        discard(exec)
        if(rejectedWrite(e))refused(p,e)
        if(preparing.has(exec))release(exec.agent.session,exec.callId||exec,false)
        return failure(e)
      }
    },
    begin(link,exec){
      if(!localTool(link,exec))return
      if(['read','read_image','glob','grep'].includes(exec.name)){
        try{if(childFile(link,exec))childReads.set(exec,link)}
        catch(error){return failure(error)}
      }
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
          p.lease=before?.lease
          p.leaderBase=before?.leaderBase
          p.merge=before?.merge;p.authorized=before?.authorized;p.proposal=before?.proposal
          p.guarded=!!bridge&&p.shared
          if(p.guarded||p.branch)need(before?.authorized,invalid)
          claim(p,link,exec,false)
          if(p.guarded&&!p.main)startMergeCheck(db,p,(sid,binding)=>{
            const route=room.workspace.route(sid)
            return !!p.mergeDomain&&(!binding||route?.bindingId===binding)&&mergeDomain(room,sid,p.root,route)===p.mergeDomain
          })
          const paths=JSON.stringify(p.branch?[...p.keys,':branch/'+p.key]:p.keys)
          if(p.main)p.mainToken=db.sql('INSERT INTO group_main_writes(session,root,aliases) VALUES(?,?,?)',p.sid,p.key,paths).lastInsertRowid
          p.token=db.sql('INSERT INTO group_writer_checks(session,run,root,aliases) VALUES(?,?,?,?)',
            p.sid,p.main?null:link.run,p.key,paths).lastInsertRowid
          if(p.guarded&&!p.merge?.unchanged)bridge.reserve(p)
          active.set(p.token,p.owner)
          if(p.shared||p.branch)guardedCalls.add(exec)
          p.exec=exec
          calls.set(id,p)
          pending.set(p.session,calls)
          // Main-session permission probes can call guard directly without
          // preparing a dispatch. Their durable lock already fences members.
          if(before||!p.main)preparing.set(exec,p)
        })
      }catch(e){
        if(rejectedWrite(e))refused(preparing.get(exec),e)
        return failure(e)
      }
    },
    // DSH re-renders tool values after tools/execute. Only the outer
    // command should report a rebase, at the final presentation hook.
    present(exec,result,decision){
      if(exec.name==='read')return budget.present(reads.get(exec)?.p,result,decision)
      if(!writeTool(exec)||result.isError||decision.kind!=='accept'||Object.hasOwn(decision,'value'))return decision
      const p=pending.get(exec.agent?.session)?.get(exec.callId||exec)
      if(!p?.merge||p.exec.token!==exec.token)return decision
      if(p.merge.unchanged)return {...decision,content:[{type:'text',text:'已核对，其他写入已完成相同修改，本次未重复写入。请按现有结果继续核对。'}]}
      return {...decision,content:[...(decision.content??result.content),{type:'text',text:mergeNotice}]}
    },
    end(exec,result,current){
      const session=exec.agent?.session,id=exec.callId||exec
      const read=reads.get(exec),write=pending.get(session)?.get(id)
      if(write&&write.exec.token!==exec.token)return
      reads.delete(exec)
      // A textual success after a failed shared mutation cannot complete a
      // multi-file assignment. Only a witnessed correction of this path can
      // clear its marker. Leave the first conflict's explanation intact.
      if(write?.dispatched&&result?.isError===true)
        db.sql('INSERT OR IGNORE INTO group_merge_conflicts VALUES(?,?,?)',write.owner,write.observed,write.rejection||failedWrite)
      if(result?.isError===false&&!exec.signal?.aborted)try{
        if(read&&current&&!current.denied&&current.owner===read.link.owner&&current.agent===read.link.agent&&
          current.workspace?.bindingId===read.link.workspace?.bindingId&&current.run===read.link.run){
          const p=describe(current,exec)
          if(p?.stamp===read.p.stamp&&p.key===read.p.key&&p.reader===read.p.reader&&p.mergeDomain===read.p.mergeDomain){
            remember(p)
            if(read.checks.length||read.prior.length)p.review=hash(JSON.stringify([
              read.checks.map(c=>c.id),read.prior.map(r=>[r.generation,r.updated,r.through])]))
            const proof=bridge?.cover(p,exec,result,false,read.text)
            if(proof)checkReadback(db,p,read.text,row=>handoffRead(p,proof,read.text,row,()=>canRead(p,exec),read.checked))
            const wake=(read.checks.length||read.prior.length)&&completeRead(p,result,proof)&&db.tx(()=>registerRead(read,p))
            if(wake)room.group?.workflow?.settle(null,wake)
          }else{
            remember(read.p)
            // This is only a possible three-way base. It cannot settle
            // a delivery or clear an interrupted writer's review.
            if(read.text&&p?.shared&&network(p.target)&&p.key===read.p.key&&p.reader===read.p.reader&&
              p.target===read.p.target&&p.mergeDomain===read.p.mergeDomain&&canRead(p,exec))
              bridge?.cover(read.p,exec,result,false,read.text,true)
          }
        }else if(write?.token){
          const post=bridge&&describe(current,exec)
          if(bridge&&bridge.record(write,exec,post)){
            if(write.continuity&&(!write.main||write.confirmedLeader))db.tx(()=>advanceMerge(db,write,post,sid=>
              sid===write.sid||!!write.mergeDomain&&mergeDomain(room,sid,write.root)===write.mergeDomain))
            if(!write.main)db.sql('DELETE FROM group_merge_conflicts WHERE run=? AND path=?',write.owner,write.observed)
          }
          if(!write.merge)seen.get(session)?.delete(seenPath(write))
        }
      }catch{/* Unreadable or changing files remain unverified. */}
      release(session,id,typeof result?.isError==='boolean')
    },
    event(session,event){
      if(event.type==='turn/end'&&session){
        turns.set(session,Symbol())
        for(const w of state(db).waiters)if(w.session===session)w.cancel()
      }
      if(!pending.has(session))return
      if(event.type==='tool/result')release(session,event.data?.message?.toolCallId,typeof event.data?.message?.isError==='boolean')
      // Turn end proves quiescence only. A missing result leaves a durable
      // review marker, even when there is no longer a live main-session lock.
      if(event.type==='turn/end')for(const key of pending.get(session).keys())release(session,key,false)
    }
  }
}
