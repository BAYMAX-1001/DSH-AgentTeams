import {realpathSync,statSync} from 'node:fs'
import {isAbsolute,relative,resolve,posix,dirname,basename} from 'node:path'
import {createHash} from 'node:crypto'
import {bindingInfo} from './browser-locations.js'
import {normalizeScopes,overlap} from './control.js'
import {need,Notice} from './notice.js'

export const writerWait='同一文件已有并行修改'
const waitFor=owner=>writerWait+'，等待'+owner+'释放文件，或设置先后依赖。其他工作可继续。'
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
    CREATE TEMP TABLE IF NOT EXISTS group_main_writes(
      id INTEGER PRIMARY KEY AUTOINCREMENT,session TEXT NOT NULL,root TEXT NOT NULL,aliases TEXT NOT NULL);`)
}

function checkOwners(room,sid,root,key,keys,{run,replace,plan,stage,local,main}={}){
  const {db}=room
  // A pre-upgrade job has no declaration. Reconstruct only live jobs
  // from their original inputs, never from an assistant reply or a note.
  for(const prior of db.all(`SELECT s.run,s.session,j.payload FROM team_session_runs s
    JOIN threads t ON t.id=s.thread AND t.run=s.run JOIN jobs j ON j.run=s.run
    WHERE s.run!=? AND s.kind IN ('mention','group') AND t.status IN ('queued','running','recovering','approval','interrupted')
      AND NOT EXISTS(SELECT 1 FROM group_writer_claims c WHERE c.run=s.run)`,run||'')){
    reserveWriter(room,prior.session,prior.run,{legacy:true,text:JSON.parse(prior.payload).text||''})
  }
  const rows=db.all(`SELECT c.run,c.paths,c.aliases,c.localAnchor,g.root plan,g.stage,p.name FROM group_writer_claims c
    JOIN team_session_runs s ON s.run=c.run JOIN threads t ON t.id=s.thread AND t.run=s.run
    LEFT JOIN group_steps g ON g.run=c.run
    LEFT JOIN profiles p ON p.id=s.member AND s.session=?
    WHERE c.root=? AND c.paths!='[]' AND (t.status IN ('queued','running','recovering','approval')
      OR (t.status='interrupted' AND EXISTS(SELECT 1 FROM group_deliveries d WHERE d.run=t.run)
        AND NOT EXISTS(SELECT 1 FROM group_controls h WHERE h.run=t.run AND h.stopped=1)))
    AND NOT EXISTS(SELECT 1 FROM group_replacements r WHERE r.previousRun=t.run)
    AND NOT EXISTS(SELECT 1 FROM group_main_handoffs h WHERE h.run=t.run)`,sid,key)
  for(const row of rows){
    if(row.run===replace||row.plan&&row.plan===plan&&row.stage!==stage)continue
    if(local&&row.localAnchor&&local!==row.localAnchor)continue
    // A link or its target may have appeared since the original claim.
    const held=JSON.parse(row.aliases)
    if(root)held.push(...aliases(root,JSON.parse(row.paths)).keys)
    need(!overlap({writeScopes:keys},{writeScopes:held}),waitFor(row.name||'其他成员'))
  }
  for(const row of db.all('SELECT session,aliases FROM group_main_writes WHERE root=?',key)){
    if(main&&row.session===sid)continue
    need(!overlap({writeScopes:keys},{writeScopes:JSON.parse(row.aliases)}),waitFor('负责人'))
  }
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
  const declared=normalizeScopes(write.writeScopes)
  const inferred=write.observed?{paths:[write.observed]}:write.readOnly?{paths:[]}:intent(text)
  if(write.supplement&&!inferred.paths.length&&!inferred.writes)return
  const paths=[...new Set([...declared,...inferred.paths,...before?JSON.parse(before.paths):[]])]
  if(!paths.length&&bound&&(inferred.writes||['develop','fix'].includes(write.kind)))paths.push('.')
  const {keys,existing}=root?aliases(root,paths):{keys:paths}
  // With no repository, actual shared file or declared scope, bare filenames
  // in unrelated questions may refer to independent private work.
  const local=!bound&&!existing&&!declared.length&&!before&&write.anchor?JSON.stringify([sid,write.anchor]):null
  if(paths.length&&!write.legacy){
    need(!before||before.root===key,'原分工仓库已变化，请先核对写入范围')
    checkOwners(room,sid,root,key,keys,{...write,run,local})
  }
  if(write.supplement&&before){
    db.sql('UPDATE group_writer_claims SET paths=?,aliases=?,localAnchor=NULL WHERE run=?',JSON.stringify(paths),JSON.stringify(keys),run)
    return
  }
  db.sql('INSERT INTO group_writer_claims(run,root,paths,aliases,localAnchor) VALUES(?,?,?,?,?)',
    run,key,JSON.stringify(paths),JSON.stringify(keys),local)
}

export function writerPrompt(db,run){
  const claim=db.get("SELECT paths FROM group_writer_claims WHERE run=?",run)
  if(claim)return (claim.paths==='[]'?'':'协调中的预计写入范围：'+claim.paths+'。')+
    '本地 write/edit 会复核写入冲突，不授予额外权限。命令、补丁等未核实目标的操作不保证隔离，变更范围前先报告。'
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

// Call only after the profile, DSH-session and hold checks. A member's
// repository-relative paths supplement the same durable run claim used by
// dispatch. Its own private outputs must never block another branch's.
export function writerGuard(room,cwd){
  const {db}=room
  const pending=new WeakMap()
  function release(session,key){
    const calls=pending.get(session),id=calls?.get(key)
    if(!id)return
    calls.delete(key)
    if(!calls.size)pending.delete(session)
    db.sql('DELETE FROM group_main_writes WHERE id=?',id)
    room.group?.workflow?.settle(null)
  }
  return {
    begin(link,exec){
      const main=link.workspace?.kind==='team'&&link.scope==='ws-team'
      if(!main&&link.project?.kind!=='team'||exec.host||exec.parent?.host||!['write','edit'].includes(exec.name))return
      const session=exec.agent.session,sid=main?session.id:session.header?.parentSession
      const file=exec.arguments?.file_path??exec.arguments?.path
      try{
        need(typeof file==='string'&&file.trim()&&file.length<=4096&&!/[\x00-\x1f]/.test(file),'请提供可核对的本地写入路径')
        db.tx(()=>{
          const row=main?null:currentWriter(room,link,session,sid)
          const target=resolved(resolve(cwd(session)||link.root,file.replaceAll('\\','/')))
          const local=inside(resolved(link.root),target)
          if(!main&&/^(?:deliverables|artifacts)\//i.test(local||''))return
          const root=writerRoot(room,sid)
          const path=inside(root,target)
          if(!main){
            const observed=local||path
            if(observed)reserveWriter(room,sid,link.run,{...row,text:'',replace:link.run,supplement:true,observed})
            return
          }
          // A main session has no team_session_runs row. Reserve only the
          // active call and release its own token, never a later retry's.
          if(!path)return
          const key=hash(fold(root)),{keys}=aliases(root,[path])
          checkOwners(room,sid,root,key,keys,{main:true})
          const calls=pending.get(session)||new Map(),id=exec.callId||exec
          if(calls.has(id))return
          const token=db.sql('INSERT INTO group_main_writes(session,root,aliases) VALUES(?,?,?)',sid,key,JSON.stringify(keys))
          calls.set(id,token.lastInsertRowid)
          pending.set(session,calls)
        })
      }catch(e){return e instanceof Notice?e.message:'无法核对本次写入范围，请确认原分工后重试'}
    },
    end(exec){release(exec.agent?.session,exec.callId||exec)},
    event(session,event){
      if(!pending.has(session))return
      if(event.type==='tool/result')release(session,event.data?.message?.toolCallId)
      // Revoking approval or cancelling a turn can omit tools/result.
      // An abort signal alone is not proof that an in-flight write ended.
      if(event.type==='turn/end')for(const key of pending.get(session).keys())release(session,key)
    }
  }
}
