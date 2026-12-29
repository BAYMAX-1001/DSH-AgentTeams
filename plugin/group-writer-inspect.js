import {createHash} from 'node:crypto'
import {closeSync,constants,fstatSync,lstatSync,openSync,readSync,realpathSync} from 'node:fs'
import {isAbsolute,relative,resolve} from 'node:path'
import {fileVeto,veto} from './policy.js'

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const signature=s=>[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].map(String).join(':')
const forbidden=/(?:^|[\\/])(?:\.\.|\.env(?:\.[^\\/]*)?|\.git|\.ssh|\.dsh|\.netrc|\.npmrc)(?:[\\/]|$)/iu

// A DSH success result may be a partial window or contain a truncated line.
// A full, version-stable observation is required before erasing a write marker.
export function completeRead(p,result){
  const meta=result?.meta
  if(!p.main||!p.root||!meta||meta.offset!==1||!Array.isArray(meta.lines)||meta.totalLines!==meta.lines.length)return false
  try{
    const file=attributes(p.root,p.observed)
    if(!file.stamp||file.path!==p.target||file.size>2*1024*1024||p.stamp!==[file.path,file.stamp,''].join('\0'))return false
    const bytes=read(p.root,file)
    const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)
    if(!text||text.includes('\0'))return false
    const lines=text.replace(/\r?\n$/,'').split(/\r?\n/)
    return lines.length===meta.totalLines&&lines.every((text,i)=>meta.lines[i]?.number===i+1&&meta.lines[i].text===text)
  }catch{return false}
}

function attributes(root,name){
  if(!name||typeof name!=='string'||isAbsolute(name)||forbidden.test(name)||fileVeto(root,root,{file_path:name}))throw Error()
  const path=resolve(root,name)
  const stat=lstatSync(path,{bigint:true,throwIfNoEntry:false})
  if(!stat)return {name,path,stamp:null,size:0}
  if(!stat.isFile()||stat.nlink!==1n||realpathSync.native(path)!==path)throw Error()
  return {name,path,stamp:signature(stat),size:Number(stat.size)}
}
function read(root,file){
  const fd=openSync(file.path,constants.O_RDONLY|(constants.O_NOFOLLOW||0))
  try{
    const valid=()=>signature(fstatSync(fd,{bigint:true}))===file.stamp&&attributes(root,file.name).stamp===file.stamp
    if(!valid())throw Error()
    const bytes=Buffer.allocUnsafe(file.size)
    for(let at=0;at<file.size;){
      const n=readSync(fd,bytes,at,file.size-at,at)
      if(!n)throw Error()
      at+=n
    }
    if(!valid())throw Error()
    return bytes
  }finally{closeSync(fd)}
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

// No file contents, paths from the client, or raw digests cross the API.
// One check can never attest to the correctness of an earlier business result.
export function inspectReviews(sid,root,check,reviews){
  const pending=reviews.filter(r=>r.inspection)
  if(!pending.length)return
  const sources=reviews.map(r=>r.source).filter(Boolean)
  const paths=[...new Set(pending.flatMap(r=>r.source.required))]
  const conflict=pending.some(r=>r.source.conflicts.length)
  const base={blocked:true,sameSession:pending.every(r=>r.row.session===sid),sources,paths,
    owners:pending.filter(r=>r.row.session===sid).map(r=>r.row.run),
    code:conflict?'conflict':'readback'}
  try{
    if(!paths.length||paths.length>64)return {...base,reason:'待核对文件过多，请在原会话逐个核对。'}
    const files=paths.map(name=>attributes(root,name))
    for(const {source} of pending)source.missing=files.filter(f=>!f.stamp&&source.required.includes(f.name)).map(f=>f.name)
    const total=files.reduce((n,f)=>n+f.size,0)
    if(files.some(f=>f.size>2*1024*1024)||total>12*1024*1024)
      return {...base,reason:'待核对范围超出单次只读检查限制，请在原会话逐个核对文件。'}
    const inspectToken=digest([sid,check.ticket,root,files,reviews.map(r=>[
      r.row.generation,r.row.updated,r.stamp,r.inspection?.identity,r.source?.conflicts,r.checks])])
    if(check.inspect!==inspectToken)return {...base,canInspect:true,inspectToken,
      reason:conflict?'原分工曾发生合并冲突。请先核对文件现状，确认已解决冲突后再继续。':
        '原写入缺少完整回执。可只读检查文件版本和缺失情况，原分工不会重发。'}
    const hashes=new Map()
    for(const file of files)if(file.stamp)
      hashes.set(file.name,createHash('sha256').update(read(root,file)).digest('hex'))
    if(files.some(f=>attributes(root,f.name).stamp!==f.stamp))throw Error()
    for(const review of pending){
      review.source.checked.push(...review.source.required.filter(name=>hashes.has(name)))
      review.stamp=digest([review.stamp,inspectToken,review.source.required.map(name=>hashes.get(name))])
    }
  }catch{return {...base,reason:'文件无法安全读取或版本已变化，请重新检查路径、权限和文件现状。'}}
}
