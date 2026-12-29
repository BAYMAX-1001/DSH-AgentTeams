import {createHash} from 'node:crypto'
import {closeSync,constants,fstatSync,lstatSync,openSync,readSync,realpathSync} from 'node:fs'
import {isAbsolute,relative,resolve} from 'node:path'
import {fileVeto,veto} from './policy.js'
import {fullCoverage,rowMatcher} from './group-merge-bridge.js'

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const signature=s=>[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].map(String).join(':')
const forbidden=/(?:^|[\\/])(?:\.\.|\.env(?:\.[^\\/]*)?|\.git|\.ssh|\.dsh|\.netrc|\.npmrc)(?:[\\/]|$)/iu
const maxFiles=64,maxBytes=12*1024*1024,legacyFileLimit=2*1024*1024

// A DSH success result may be a partial window or contain a truncated line.
// A full, version-stable observation is required before erasing a write marker.
export function completeRead(p,result){
  const meta=result?.meta
  if(!p.main||!p.root||!meta||meta.offset!==1||!Array.isArray(meta.lines)||!meta.lines.length||meta.totalLines!==meta.lines.length)return false
  try{
    const file=attributes(p.root,p.observed)
    if(!file.stamp||file.path!==p.target||p.stamp!==[file.path,file.stamp,''].join('\0'))return false
    // Compare even a very long line incrementally. Only a CR and the
    // decoder's incomplete UTF-8 sequence can span two buffers.
    const decoder=new TextDecoder('utf-8',{fatal:true})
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
  if(!stat.isFile()||stat.nlink!==1n||realpathSync.native(path)!==path)throw Error()
  return {name,path,stamp:signature(stat),size:Number(stat.size),mtime:Number(stat.mtimeMs)}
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
export function handoffRead(p,proof,text,row,canRead){
  if(!row.writer||!row.result||proof.owner!==p.owner||proof.reader!==p.reader||
    proof.stamp!==p.stamp||!fullCoverage(proof)||!canRead())return false
  const file=attributes(p.root,p.observed)
  if(file.path!==p.target||!file.stamp||file.stamp!==p.stamp.split('\0')[1])return false
  const key=row.mergeDigest?p.key:row.initialKey??digest([row.writer,p.target])
  const expected=row.mergeDigest??row.finalDigest??row.result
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
  return matcher.complete()&&(!hash||hash.digest('hex')===expected)&&canRead()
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
      if(!files?.length||files.some(f=>!known.has(f.path)))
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
    if(!files.length||overBudget(files))
      return {...base,reason:'单次只读核对上限为 12 MiB。请缩小范围，在原会话核实超限文件。'}
    for(const {source} of pending)source.missing=files.filter(f=>!f.stamp&&source.required.includes(f.name)).map(f=>f.name)
    const inspectToken=digest([sid,check.ticket,root,files,reviews.map(r=>[
      r.row.generation,r.row.updated,r.stamp,r.inspection?.identity,r.source?.required,
      r.source?.conflicts,r.source?.uncertain,r.checks])])
    if(check.inspect!==inspectToken)return {...base,canInspect:true,inspectToken,
      reason:base.code==='conflict'?'原分工曾发生合并冲突。请先核对文件现状，确认已解决冲突后再继续。':
        uncertain?'旧分工已中断，部分工具结果不完整。请先核对文件，并确认相关操作已停止。不会重发原分工。':
        '原写入缺少完整回执。可只读检查文件版本和缺失情况，原分工不会重发。'}
    const hashes=new Map()
    for(const file of files)if(file.stamp){
      const hash=createHash('sha256')
      scan(root,file,bytes=>hash.update(bytes))
      hashes.set(file.name,hash.digest('hex'))
    }
    if(files.some(f=>attributes(root,f.name).stamp!==f.stamp))throw Error()
    for(const review of pending){
      const {source}=review
      source.checked.push(...source.required.filter(name=>hashes.has(name)))
      if(source.uncertain?.length)source.versions=files.filter(f=>f.stamp&&source.required.includes(f.name))
        .map(({name,size,mtime})=>({name,size,mtime}))
      review.stamp=digest([review.stamp,inspectToken,source.required.map(name=>hashes.get(name))])
    }
  }catch{return {...base,reason:'文件无法安全读取或版本已变化，请重新检查路径、权限和文件现状。'}}
}
