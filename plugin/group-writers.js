import {realpathSync,statSync} from 'node:fs'
import {isAbsolute,relative,resolve,posix,dirname,basename} from 'node:path'
import {createHash} from 'node:crypto'
import {bindingInfo} from './browser-locations.js'
import {normalizeScopes,overlap} from './control.js'
import {need} from './store.js'

export const writerWait='同一文件已有并行修改，请合并写入分工或设置先后依赖，其他成员可只读核对'
export const scopeSchema={type:'array',maxItems:16,items:{type:'string'},description:'预计修改的仓库相对文件或目录，仅协调分工，不授予权限'}
const hash=value=>createHash('sha256').update(value).digest('hex')
const fold=value=>value.normalize('NFC').toLowerCase()
const action=/修改|修正|修复|修补|编辑|重写|重构|覆盖|删除|更新|改写|改成|改为|更改|调整|新增|增加|添加|替换|写入|新建|移除|\b(?:edit|modify|rewrite|delete|update|write|fix|patch|refactor|change|add|create|remove|replace)\b/giu
const readOnly=/只读|仅(?:核对|分析|检查|评审|复核)|(?:禁止|不要|请勿|不得|无需|不允许|不)(?:直接)?(?:改|写|修|编辑|更新|删除)|\b(?:read[- ]only|do not|don't|never)\b/iu
const file=/[\x60"'“]([^\x60"'”\n]+)[\x60"'”]|(?<![\p{L}\p{N}_.@/\\-])(?:[\p{L}\p{N}_.@/\\-]+\.[a-z][a-z0-9]{0,11}|[\p{L}\p{N}_.@-]+(?:[/\\][\p{L}\p{N}_.@-]+)+[/\\]?)(?=[\s的中里内下、：:。()（）]|$)/giu

// Extract candidate paths only from the assignment. Quoted history, private
// output and the task's acceptance criteria never authorize a write.
function intent(text){
  text=String(text??"")
  const paths=new Set()
  let writes=false,privateOnly=false
  for(const clause of text.replace(/^\s*>.*$|\x60\x60\x60[\s\S]*?\x60\x60\x60/gmu,'').split(/[，,。；;\n]/u)){
    if(readOnly.test(clause)||!clause.match(action)||/^(?:请)?(?:分析|检查|核对|评审|复核|解释|讨论|查看|读取|审查|review\b|inspect\b|[“「『"])/iu.test(clause.trim()))continue
    writes=true
    const rest=clause.replace(action,' ').replace(/^(?:请|把|将|在|对|先|直接|同时|并|然后|再|文件|\s)+/u,'')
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
function aliases(root,paths){
  const keys=new Set(paths)
  let existing=false
  for(const path of paths){
    let current=resolve(root,path)
    const tail=[]
    while(current!==root){
      let real
      try{real=realpathSync.native(current)}catch{
        tail.unshift(basename(current))
        const parent=dirname(current)
        if(parent===current)break
        current=parent
        continue
      }
      const name=relative(root,real)
      need(!isAbsolute(name)&&!/^\.\.(?:[\\/]|$)/.test(name),'写入路径指向仓库外，请先核对目录')
      existing=true
      keys.add([name,...tail].filter(Boolean).join('/').replaceAll('\\','/')||'.')
      if(!tail.length){
        const stat=statSync(real,{bigint:true,throwIfNoEntry:false})
        if(stat?.isFile()&&stat.ino)keys.add(':file/'+stat.dev+'/'+stat.ino)
      }
      break
    }
  }
  return {keys:[...keys],existing}
}

export function initWriters(db){
  db.db.exec(`CREATE TABLE IF NOT EXISTS group_writer_claims(
    generation INTEGER PRIMARY KEY AUTOINCREMENT,run TEXT UNIQUE NOT NULL REFERENCES team_session_runs(run) ON DELETE CASCADE,
    root TEXT NOT NULL,paths TEXT NOT NULL,aliases TEXT NOT NULL,localAnchor TEXT);
    CREATE INDEX IF NOT EXISTS group_writer_root ON group_writer_claims(root) WHERE paths!='[]';`)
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
  const inferred=write.readOnly?{paths:[]}:intent(text)
  if(write.supplement&&!inferred.paths.length&&!inferred.writes)return
  const paths=[...new Set([...declared,...inferred.paths,...before?JSON.parse(before.paths):[]])]
  if(!paths.length&&bound&&(inferred.writes||['develop','fix'].includes(write.kind)))paths.push('.')
  const {keys,existing}=root?aliases(root,paths):{keys:paths}
  // With no repository, actual shared file or declared scope, bare filenames
  // in unrelated questions may refer to independent private work.
  const local=!bound&&!existing&&!declared.length&&!before&&write.anchor?JSON.stringify([sid,write.anchor]):null
  if(paths.length&&!write.legacy){
    need(!before||before.root===key,'原分工仓库已变化，请先核对写入范围')
    // A pre-upgrade job has no declaration. Reconstruct only live jobs
    // from their original inputs, never from an assistant reply or a note.
    for(const prior of db.all(`SELECT s.run,s.session,j.payload FROM team_session_runs s
      JOIN threads t ON t.id=s.thread AND t.run=s.run JOIN jobs j ON j.run=s.run
      WHERE s.run!=? AND s.kind IN ('mention','group') AND t.status IN ('queued','running','recovering','approval','interrupted')
        AND NOT EXISTS(SELECT 1 FROM group_writer_claims c WHERE c.run=s.run)`,run)){
      reserveWriter(room,prior.session,prior.run,{legacy:true,text:JSON.parse(prior.payload).text||''})
    }
    const rows=db.all(`SELECT c.run,c.aliases,c.localAnchor,g.root plan,g.stage FROM group_writer_claims c
      JOIN team_session_runs s ON s.run=c.run JOIN threads t ON t.id=s.thread AND t.run=s.run
      LEFT JOIN group_steps g ON g.run=c.run
      WHERE c.root=? AND c.paths!='[]' AND (t.status IN ('queued','running','recovering','approval')
        OR (t.status='interrupted' AND EXISTS(SELECT 1 FROM group_deliveries d WHERE d.run=t.run)
          AND NOT EXISTS(SELECT 1 FROM group_controls h WHERE h.run=t.run AND h.stopped=1)))
      AND NOT EXISTS(SELECT 1 FROM group_replacements r WHERE r.previousRun=t.run)
      AND NOT EXISTS(SELECT 1 FROM group_main_handoffs h WHERE h.run=t.run)`,key)
    for(const row of rows){
      if(row.run===write.replace||row.plan&&row.plan===write.plan&&row.stage!==write.stage)continue
      if(local&&row.localAnchor&&local!==row.localAnchor)continue
      need(!overlap({writeScopes:keys},{writeScopes:JSON.parse(row.aliases)}),writerWait)
    }
  }
  if(write.supplement&&before){
    db.sql('UPDATE group_writer_claims SET paths=?,aliases=?,localAnchor=NULL WHERE run=?',JSON.stringify(paths),JSON.stringify(keys),run)
    return
  }
  db.sql('INSERT INTO group_writer_claims(run,root,paths,aliases,localAnchor) VALUES(?,?,?,?,?)',
    run,key,JSON.stringify(paths),JSON.stringify(keys),local)
}

export function writerPrompt(db,run){
  const claim=db.get("SELECT paths FROM group_writer_claims WHERE run=? AND paths!='[]'",run)
  if(claim&&claim.paths!=='["."]')return '协调中的预计写入范围：'+claim.paths+'。不授予额外权限，越出范围前先报告，等待重新协调。'
}

export function validateWriter(room,sid,run){
  const claim=room.db.get("SELECT root FROM group_writer_claims WHERE run=? AND paths!='[]'",run)
  if(!claim)return
  const root=writerRoot(room,sid)
  need(claim.root===hash(root?fold(root):'session:'+sid),'仓库已变化，请核对原分工和写入范围')
  need(!room.db.get('SELECT 1 FROM group_replacements WHERE previousRun=? UNION ALL SELECT 1 FROM group_main_handoffs WHERE run=?',run,run),
    '本次写入分工已被接管，旧回复仅供参考')
}
