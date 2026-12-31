import {retainsRows} from './network-publish.js'
import {createHash} from 'node:crypto'
import {closeSync,constants,fstatSync,lstatSync,openSync,readSync,realpathSync} from 'node:fs'
import {fileStamp as signature,streamVersion,syncProofLimit} from './stream-version.js'
import {isAbsolute,relative,resolve} from 'node:path'
import {fileVeto,veto} from './policy.js'
import {fullCoverage,rowMatcher} from './group-merge-bridge.js'
import {Notice,need} from './notice.js'

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const forbidden=/(?:^|[\\/])(?:\.\.|\.env(?:\.[^\\/]*)?|\.git|\.ssh|\.dsh|\.netrc|\.npmrc)(?:[\\/]|$)/iu
const maxFiles=64,maxBytes=12*1024*1024,legacyFileLimit=2*1024*1024
const changed='文件无法安全读取或版本已变化，请重新检查路径、权限和文件现状。'

// A DSH success result may be a partial window or contain a truncated line.
// A full, version-stable observation is required before erasing a write marker.
export function completeRead(p,result,proof){
  const meta=result?.meta
  if(!p.main||!p.root||!meta||!Array.isArray(meta.lines))return false
  const windowed=meta.offset!==1||meta.totalLines!==meta.lines.length
  if(windowed&&(!proof||proof.stamp!==p.stamp||proof.reader!==p.reader||proof.owner!==p.owner||
    proof.total!==meta.totalLines||!fullCoverage(proof)))return false
  try{
    const file=attributes(p.root,p.observed)
    if(!file.stamp||file.path!==p.target||p.stamp!==[file.path,file.stamp,''].join('\0'))return false
    // Compare even a very long line incrementally. Only a CR and the
    // decoder's incomplete UTF-8 sequence can span two buffers.
    const decoder=new TextDecoder('utf-8',{fatal:true})
    if(meta.totalLines===0)return file.size===0&&meta.offset===1&&!meta.lines.length
    if(windowed){
      const matcher=rowMatcher(proof)
      scan(p.root,file,(buf,last)=>{
        if(!matcher.add(decoder.decode(buf,{stream:!last})))throw Error()
      })
      return matcher.complete()
    }
    let index=0,column=0,cr=''
    scan(p.root,file,(bytes,last)=>{
      let text=cr+decoder.decode(bytes,{stream:!last})
      if(text.includes('\0'))throw Error()
      cr=!last&&text.endsWith('\r')?'\r':''
      if(cr)text=text.slice(0,-1)
      const parts=text.split(/\r?\n/)
      for(const [i,part] of parts.entries()){
        const end=i<parts.length-1
        if(!part&&!end)break
        const line=meta.lines[index]
        if(line?.number!==index+1||typeof line.text!=='string'||!line.text.startsWith(part,column))throw Error()
        column+=part.length
        if(end){
          if(line.text.length!==column)throw Error()
          index++
          column=0
        }
      }
    })
    if(column&&meta.lines[index].text.length===column)index++
    return index===meta.totalLines
  }catch{return false}
}

function attributes(root,name){
  if(!name||typeof name!=='string'||isAbsolute(name)||forbidden.test(name)||fileVeto(root,root,{file_path:name}))throw Error()
  const path=resolve(root,name)
  const stat=lstatSync(path,{bigint:true,throwIfNoEntry:false})
  if(!stat)return {name,path,stamp:null,size:0}
  if(!stat.isFile()||stat.nlink!==1n)throw Error()
  const real=realpathSync.native(path)
  if(real!==path){
    // Case alone is never proof. Both spellings must resolve to the same
    // single-link file and pass the repository guard, including all parents.
    if(process.platform!=='win32'||!stat.ino||real.toLowerCase()!==path.toLowerCase()||
      fileVeto(root,root,{file_path:relative(root,real)}))throw Error()
    const disk=lstatSync(real,{bigint:true})
    if(!disk.isFile()||disk.nlink!==1n||signature(disk)!==signature(stat))throw Error()
  }
  return {name,path:real,stamp:signature(stat),size:Number(stat.size),mtime:Number(stat.mtimeMs)}
}

// Roll back an over-budget claim before reading any contents. The whole
// batch shares a buffer and deadline, with only one descriptor open at once.
// The claim then repeats all binding, permission, ledger and version checks.
export class LargeInspection extends Error {
  constructor(token,root,files){
    super(changed)
    this.token=token
    this.root=root
    this.files=files
  }
  async scan(signal){
    const end=performance.now()+30000
    const check=()=>{
      signal?.throwIfAborted()
      need(performance.now()<=end,'大文件核对超时，未解除占用。请检查磁盘与文件可读性，待写入停止后重新核对。')
    }
    const hashes=new Map(),buffer=Buffer.allocUnsafe(64*1024)
    for(const file of this.files)if(file.stamp){
      check()
      hashes.set(file.name,await this.scanFile(file,buffer,check))
    }
    check()
    return hashes
  }
  async scanFile(file,buffer,check){
    const hash=createHash('sha256')
    await streamVersion(file,()=>{
      const actual=attributes(this.root,file.name)
      if(actual.path!==file.path||actual.stamp!==file.stamp)throw Error()
    },bytes=>hash.update(bytes),{buffer,progress:check})
    return hash.digest('hex')
  }
}

const scans=new Map(),verified=new WeakMap()
function acquire(error,signal){
  const {token}=error
  let scan=scans.get(token)
  if(!scan){
    need(scans.size<4,'正在核对其他大文件，请稍后重新核对。')
    const controller=new AbortController()
    scan={controller,waiters:new Set()}
    scans.set(token,scan)
    scan.promise=error.scan(controller.signal).finally(()=>scans.delete(token))
  }
  const cancel=()=>{
    scan.waiters.delete(cancel)
    if(!scan.waiters.size)scan.controller.abort()
  }
  scan.waiters.add(cancel)
  signal?.addEventListener('abort',cancel,{once:true})
  return scan.promise.finally(()=>{
    signal?.removeEventListener('abort',cancel)
    scan.waiters.delete(cancel)
  })
}

export async function withInspection(attempt,signal){
  try{return await attempt()}
  catch(error){
    if(!(error instanceof LargeInspection))throw error
    signal?.throwIfAborted()
    const {token}=error
    // Deduplicate concurrent clicks only for the same exact inspection.
    // No result is cached for an approval or a later request.
    let hashes
    try{hashes=await acquire(error,signal)}
    catch(e){
      signal?.throwIfAborted()
      throw e instanceof Notice?e:new Notice(changed)
    }
    signal?.throwIfAborted()
    const reading=Object.freeze({token,signal})
    verified.set(reading,hashes)
    try{return await attempt(reading)}
    finally{verified.delete(reading)}
  }
}
function scan(root,file,visit){
  if(file.size>maxBytes)throw Error()
  const fd=openSync(file.path,constants.O_RDONLY|(constants.O_NOFOLLOW||0))
  try{
    const valid=()=>signature(fstatSync(fd,{bigint:true}))===file.stamp&&attributes(root,file.name).stamp===file.stamp
    if(!valid())throw Error()
    const bytes=Buffer.allocUnsafe(Math.min(64*1024,file.size))
    for(let at=0;at<file.size;){
      const n=readSync(fd,bytes,0,Math.min(bytes.length,file.size-at),at)
      if(!n)throw Error()
      at+=n
      visit(bytes.subarray(0,n),at===file.size)
    }
    if(!valid())throw Error()
  }finally{closeSync(fd)}
}

// Confirm the actual numbered windows seen by this replacement. Never
// inspect a large file once per page or confuse a clipped line with a
// complete read. A changed stamp additionally requires equal bytes.
function handoff(p,proof,row,canRead){
  if(!row.writer||!row.result||proof.owner!==p.owner||proof.reader!==p.reader||
    proof.stamp!==p.stamp||!fullCoverage(proof)||!canRead())return false
  const file=attributes(p.root,p.observed)
  if(file.path!==p.target||!file.stamp||file.stamp!==p.stamp.split('\0')[1])return false
  const key=row.mergeDigest?p.key:row.initialKey??digest([row.writer,p.target])
  const expected=row.mergeDigest??row.finalDigest??row.result
  return {file,key,expected}
}

// Preview a complete set of numbered pages during tools/execute, outside
// SQLite. The final native result must still supply these exact pages, for
// the same reader, receipt and version, before we record a readback.
const handoffToken=(p,proof,row,key,expected)=>digest([p.key,p.target,proof,row.writer,row.event,key,expected])
export async function streamHandoff(p,proof,row,canRead,signal){
  const check=handoff(p,proof,row,canRead)
  if(!check)return
  const {file,key,expected}=check
  const hash=createHash('sha256').update(key),matcher=rowMatcher(proof)
  const decoder=new TextDecoder('utf8',{fatal:true,ignoreBOM:true})
  await streamVersion(file,()=>{
    if(!canRead()||attributes(p.root,p.observed).path!==file.path)throw Error()
  },(bytes,last)=>{
    if(!matcher.add(decoder.decode(bytes,{stream:!last})))throw Error()
    hash.update(bytes)
  },{signal})
  if(matcher.complete()&&hash.digest('hex')===expected)return handoffToken(p,proof,row,key,expected)
}

export function handoffRead(p,proof,text,row,canRead,checked){
  const check=handoff(p,proof,row,canRead)
  if(!check)return false
  const {file,key,expected}=check
  if(file.size>syncProofLimit)return !!checked&&checked===handoffToken(p,proof,row,key,expected)
  const hash=file.stamp!==row.stamp&&createHash('sha256').update(key)
  const matcher=rowMatcher(proof)
  if(typeof text==='string'){
    // capture already obtained a stable UTF-8 snapshot on this read.
    if(!matcher.add(text))return false
    if(hash)hash.update(text)
  }else{
    const decoder=new TextDecoder('utf8',{fatal:true,ignoreBOM:true})
    scan(p.root,file,(buffer,last)=>{
      if(!matcher.add(decoder.decode(buffer,{stream:!last})))throw Error()
      if(hash)hash.update(buffer)
    })
  }
  return matcher.complete()&&(!hash||hash.digest('hex')===expected||retainsRows(p,row,text))&&canRead()
}

// Only an explicit main-session request may resolve a source. A team name,
// a shared absolute path or an old binding is never enough to identify it.
export function recoverySource(room,sid,row,root){
  try{
    if(!root||!row.run)return
    const route=id=>room.workspace.route(id)
    const live=r=>r?.kind==='team'&&r.active&&!r.pending&&!r.denied&&!r.archived&&r.team===row.team
    const here=route(sid),there=route(row.session)
    if(!live(here)||!live(there)||!here.workspaceId||here.workspaceId!==there.workspaceId||
       here.leader!==there.leader||relative(there.workspace,here.workspace))return
    const team=room.db.snapshot(row.team,row.session,there.bindingId)
    const member=team.agents.find(m=>m.id===row.member)
    const leader=team.agents.find(m=>m.id===team.leader)
    const target=sid===row.session?team:room.db.snapshot(row.team,sid,here.bindingId)
    const actor=target.agents.find(m=>m.id===target.leader)
    const canRead=agent=>agent?.enabled&&agent.policy==='inherit'&&!veto(agent,'read',{})
    if(!canRead(leader)||leader.id!==there.leader||!canRead(actor)||actor.id!==here.leader||
       !member?.enabled||veto(member,'read',{}))return
    const title=room.ctx?.agents?.get?.(row.session)?.session?.header?.title||
      room.db.get('SELECT title FROM conversation_routes WHERE session=? AND binding=?',row.session,there.bindingId)?.title
    const source={session:row.session,run:row.run,member:member.id,name:member.name,updated:row.updated,
      title:typeof title==='string'&&title.trim()?title.trim().slice(0,120):'原会话 · '+row.session.slice(-8),paths:JSON.parse(row.paths),required:[],missing:[],conflicts:[],checked:[]}
    return {source,identity:[here.bindingId,there.bindingId,here.generation,there.generation,
      here.bindingRevision,there.bindingRevision,actor.id,actor.revision,leader.id,leader.revision,member.id,member.revision]}
  }catch{/* A missing, moved or inaccessible source remains private. */}
}

// Recheck every target in the overlap, including files observed previously
// in the original session. Other paths retain their own markers and claims.
function narrowInspection({source,files}){
  source.required=files.map(f=>f.path)
  source.checked=[]
  source.conflicts=source.conflicts.filter(path=>source.required.includes(path))
}

// No file contents, paths from the client, or raw digests cross the API.
// One check can never attest to the correctness of an earlier business result.
export function inspectReviews(sid,root,check,reviews){
  const pending=reviews.filter(r=>r.inspection)
  if(!pending.length)return
  const uncertain=pending.some(r=>r.source.uncertain?.length)
  const scope=()=>({paths:[...new Set(pending.flatMap(r=>r.source.required))],
    code:pending.some(r=>r.source.conflicts.length)?'conflict':uncertain?'operation':'readback'})
  const base={blocked:true,sameSession:pending.every(r=>r.row.session===sid),
    sources:reviews.map(r=>r.source).filter(Boolean),
    owners:pending.filter(r=>r.row.session===sid).map(r=>r.row.run)}
  try{
    for(const {source,files} of pending){
      const known=new Set([...source.required,...source.checked])
      if(!files?.length||files.some(f=>!known.has(f.path)&&!sameKnownFile(root,f.path,known)))
        return {...base,paths:scope().paths,code:'target',reason:'无法确认原写入对应的具体文件，请先核对原分工的写入范围。'}
    }
    // Named markers and conflicts can be checked independently. Legacy
    // writes without a target proof keep the wider review within its old
    // limits, then fall back to the same path-specific release.
    const legacy=[]
    for(const review of pending){
      if(review.legacyTargets)legacy.push(review)
      else narrowInspection(review)
    }
    const describe=()=>{
      Object.assign(base,scope())
      if(base.paths.length<=maxFiles)return base.paths.map(name=>attributes(root,name))
    }
    const overBudget=files=>files.reduce((n,f)=>n+f.size,0)>maxBytes
    let files=describe()
    if(legacy.length&&(!files||files.some(f=>f.size>legacyFileLimit)||overBudget(files))){
      for(const review of legacy)narrowInspection(review)
      files=describe()
    }
    if(!files)return {...base,reason:'待核对文件过多，请将本步写入范围缩小到具体文件。'}
    if(!files.length||files.some(f=>!Number.isSafeInteger(f.size)))throw Error()
    for(const {source} of pending)source.missing=files.filter(f=>!f.stamp&&source.required.includes(f.name)).map(f=>f.name)
    const inspectToken=digest([sid,check.ticket,root,files,reviews.map(r=>[
      r.row.generation,r.row.updated,r.stamp,r.inspection?.identity,r.source?.required,
      r.source?.conflicts,r.source?.uncertain,r.checks])])
    if(check.inspect!==inspectToken)return {...base,canInspect:true,inspectToken,
      reason:base.code==='conflict'?'原分工曾发生合并冲突。请先核对文件现状，确认已解决冲突后再继续。':
        uncertain?'旧分工已中断，部分工具结果不完整。请先核对文件，并确认相关操作已停止。不会重发原分工。':
        '原写入缺少完整回执。可只读检查文件版本和缺失情况，原分工不会重发。'}
    let hashes
    if(overBudget(files)){
      if(!check.reading)throw new LargeInspection(inspectToken,root,files)
      hashes=verified.get(check.reading)
      if(check.reading.token!==inspectToken||check.reading.signal?.aborted||!hashes||
        files.some(f=>f.stamp&&!hashes.has(f.name)))throw Error()
    }else{
      hashes=new Map()
      for(const file of files)if(file.stamp){
        const hash=createHash('sha256')
        scan(root,file,bytes=>hash.update(bytes))
        hashes.set(file.name,hash.digest('hex'))
      }
    }
    if(files.some(f=>attributes(root,f.name).stamp!==f.stamp))throw Error()
    for(const review of pending){
      const {source}=review
      source.checked.push(...source.required.filter(name=>hashes.has(name)))
      if(source.uncertain?.length)source.versions=files.filter(f=>f.stamp&&source.required.includes(f.name))
        .map(({name,size,mtime})=>({name,size,mtime}))
      review.stamp=digest([review.stamp,inspectToken,source.required.map(name=>hashes.get(name))])
    }
  }catch(e){
    if(e instanceof LargeInspection)throw e
    return {...base,reason:changed}
  }
}

function sameKnownFile(root,name,known){
  if(process.platform!=='win32')return false
  const file=attributes(root,name)
  if(!file.stamp)return false
  for(const path of known){
    if(path.toLowerCase()!==name.toLowerCase())continue
    const prior=attributes(root,path)
    if(prior.path===file.path&&prior.stamp===file.stamp)return true
  }
  return false
}
