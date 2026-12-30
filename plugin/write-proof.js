import {createHash} from 'node:crypto'
import {closeSync,constants,fstatSync,lstatSync,openSync,readSync,realpathSync} from 'node:fs'
import {isAbsolute,relative,resolve,sep} from 'node:path'
import {deliveryTarget} from './writer-delivery.js'
import {fileStamp,streamVersion,syncProofLimit as bytes} from './stream-version.js'

// These receipts describe observed bytes, not acceptance or permission to
// replay an operation. A pending or failed call has no successful receipt.
const limit=32
// Only these diagnostic categories can leave the worker. Paths, payloads
// and host exceptions must not appear in the room or persisted log.
const problems={
  busy:'中断时成员会话仍在运行或还有待处理输入，请等会话空闲后复核。',
  branch:'无法确认原成员会话与接单记录的对应关系。',
  history:'原请求的会话记录不完整，或已有更新的请求。',
  access:'无法确认原分工的读取权限或工作目录。',
  receipt:'写入回执或前后版本记录不完整，不能推断文件已写入。',
  limit:'写入记录超过单次核验范围，请分段人工核对。',
  mismatch:'原工具调用与写入记录无法逐项对应。',
  unreadable:'部分文件不可安全读取或超过 2 MiB，请在原目录核对。',
  drift:'当前文件与最后一次写入结果不同。',
  missing:'中断时未能完成文件核验。'
}
export function writeIssue(writes,code){
  if(!writes||writes.verified)return
  if(writes.drifted)return problems.drift
  if(writes.changed+writes.unchanged+writes.unconfirmed>limit)return problems.limit
  if(writes.unconfirmed)return problems.receipt
  return typeof code==='string'&&Object.hasOwn(problems,code)?problems[code]:problems.missing
}
const write="name IN ('write','edit') AND state<>'denied'"
const target=(run,path)=>createHash('sha256').update(JSON.stringify([run,path])).digest('hex')
const same=(a,b)=>a&&b&&a.isFile()&&b.isFile()&&a.nlink===1n&&b.nlink===1n&&a.dev===b.dev&&
  a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs
function allowed(root,file){
  return root&&typeof file==='string'&&file&&file.length<=4096&&!file.split(/[\\/]/).some(s=>
    /^(?:\.\.|\.git|\.dsh|\.ssh|\.env(?:\..*)?|\.npmrc|\.netrc)$/i.test(s))
}
function inspect(root,file,guard,key,collect,delivery){
  if(!allowed(root,file))return
  let fd
  try{
    if(guard(root,root,{file_path:file}))return
    const path=resolve(root,file)
    const initial=lstatSync(path,{bigint:true,throwIfNoEntry:false})
    if(!initial)return 'missing'
    if(!initial.isFile()||initial.nlink!==1n||initial.size>BigInt(bytes))return
    fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0))
    if(!same(initial,fstatSync(fd,{bigint:true}))||guard(root,root,{file_path:file}))return
    const hash=createHash('sha256').update(key)
    // Handoffs need the first branch's salt to compare against its initial
    // bytes. Hash the same authorized descriptor, never reopen the target.
    const priorHash=delivery?.initialKey&&delivery.initialKey!==key&&createHash('sha256').update(delivery.initialKey)
    // A bounded handoff/shape check needs the actual bytes. Fill its final
    // buffer directly, without a second collection of chunks plus concat.
    // Hash-only checks reuse a single small block, even for large files.
    const size=Number(initial.size),keep=collect||delivery?.business&&size<=1048576
    const buffer=Buffer.allocUnsafe(keep?size:Math.min(size,65536))
    for(let pos=0;pos<size;){
      const offset=keep?pos:0
      const n=readSync(fd,buffer,offset,Math.min(size-pos,65536),null)
      if(!n)return
      const part=buffer.subarray(offset,offset+n)
      hash.update(part)
      if(priorHash)priorHash.update(part)
      pos+=n
    }
    if(same(initial,fstatSync(fd,{bigint:true}))&&same(initial,lstatSync(path,{bigint:true}))&&
       !guard(root,root,{file_path:file})){
      if(collect)collect(buffer)
      if(delivery){
        if(priorHash)delivery.finalDigest=priorHash.digest('hex')
        delivery.stamp=fileStamp(initial)
        if(keep)delivery.text=buffer.toString('utf8')
      }
      return hash.digest('hex')
    }
  }catch{/* Missing authority, races and unsupported files stay unconfirmed. */}
  finally{if(fd!=null)closeSync(fd)}
}

// This path is available only for required local shared targets. Never
// turn its delivery digest into a private copy or a recovery receipt.
async function streamProof({root,file,guard},key,observed,stamp,signal,authorized){
  if(!allowed(root,file))throw Error()
  const path=resolve(root,file)
  const hash=createHash('sha256').update(key)
  const prior=observed.initialKey&&observed.initialKey!==key&&createHash('sha256').update(observed.initialKey)
  await streamVersion({path,stamp,size:Number(stamp.split(':')[2])},()=>{
    if(guard(root,root,{file_path:file})||!authorized())throw Error()
  },chunk=>{
    hash.update(chunk)
    if(prior)prior.update(chunk)
  },{signal})
  if(prior)observed.finalDigest=prior.digest('hex')
  observed.stamp=stamp
  observed.large=true
  return hash.digest('hex')
}

// For a user-approved continuation, retain exactly the bytes we hashed
// through the checked descriptor. No second open of an untrusted path and
// no copies of untracked files found beside a deliverable.
export function checkedOutputs(db,run,root,files,guard,destination){
  const rows=db.all(`SELECT e.state,p.target,p.prior,p.result FROM workspace_tool_events e
    LEFT JOIN workspace_write_proofs p ON p.event=e.id WHERE e.run=? AND `+write+' ORDER BY e.id LIMIT ?',run,limit+1)
  if(rows.length>limit)return
  const expected=new Map()
  for(const row of rows){
    if(row.state!=='done'||!row.target||!row.result||!row.prior||
      expected.has(row.target)&&expected.get(row.target)!==row.prior)return
    expected.set(row.target,row.result)
  }
  let budget=12*1024*1024
  const copies=[]
  for(const f of files){
    if(!f.path.startsWith('deliverables/'))continue
    const key=target(run,resolve(root,f.path))
    if(!expected.has(key))continue
    if(f.size>budget)return
    let data
    const result=inspect(root,f.path,guard,key,bytes=>{data=bytes})
    const path='shared/previous/'+f.path
    if(result!==expected.get(key)||!data||(budget-=data.length)<0||
      destination&&inspect(destination,path,guard,key)!==result)return
    copies.push({path,data})
    expected.delete(key)
  }
  if(!expected.size)return copies
}

// A successful, witnessed write outside the hash budget gives us its
// destination only. A live peer on a different concrete file may proceed.
// Never treat this as proof of bytes, persist it, or use it for recovery.
const recentTargets=new WeakMap(),maxTargets=256
function rememberLarge(db,run,id,file){
  if(!recentTargets.has(db))recentTargets.set(db,new Map())
  const targets=recentTargets.get(db)
  targets.set(run+':'+id,target(run,file.normalize('NFC').toLowerCase()))
  if(targets.size>maxTargets)targets.delete(targets.keys().next().value)
}
export function missingPeerWrite(db,run,root,paths){
  const targets=recentTargets.get(db)
  const rows=db.all(`SELECT e.id FROM workspace_tool_events e
    LEFT JOIN workspace_write_proofs p ON p.event=e.id
    WHERE e.run=? AND e.name IN ('edit','write') AND e.state='done'
      AND (p.target IS NULL OR p.prior IS NULL OR p.result IS NULL) LIMIT ?`,run,(targets?.size||0)+1)
  if(!rows.length)return false
  if(!targets||rows.length>targets.size)return true
  const incoming=new Set(paths.map(path=>target(run,resolve(root,path).normalize('NFC').toLowerCase())))
  return rows.some(row=>{
    const path=targets.get(run+':'+row.id)
    return !path||incoming.has(path)
  })
}

// Pin the original target in memory until DSH returns. Only store hashes
// after a successful completion and after rechecking current authority.
export function beginWrite(db,run,source){
  if(!source)return
  try{
    // A bounded private-output review cannot cap the receipts needed for
    // live, shared-file admission. Keep only the hashes of guarded shared
    // writes, still checked on both sides of each native operation.
    if(!source.shared&&db.get('SELECT 1 FROM workspace_tool_events WHERE run=? AND '+write+' LIMIT 1 OFFSET ?',run,limit))return
    const {root,file,guard}=source
    const key=target(run,resolve(root,file))
    const tracked=source.shared&&deliveryTarget(db,run,root,file)
    const observed=tracked&&{}
    let before=inspect(root,file,guard,key,undefined,observed),streamed
    const large=()=>source.shared&&!guard(root,root,{file_path:file})&&lstatSync(file).size>bytes
    const receipt=tracked?.required&&source.receipt
    const prepareAfter=()=>{
      observed.priorStamp=observed.stamp
      observed.business=tracked.business
      observed.initialKey=tracked.initialKey??(tracked.writer?target(tracked.writer,resolve(root,file)):key)
    }
    // Guard and result hooks are synchronous. Stage only a digest during
    // execution. Its event is assigned by the successful result hook below.
    if(receipt){
      if(!before)receipt.before=async(stamp,signal,canRead)=>{
        before=await streamProof(source,key,observed,stamp,signal,canRead)
      }
      receipt.after=async(stamp,signal,current)=>{
        prepareAfter()
        streamed=await streamProof(source,key,observed,stamp,signal,()=>source.authorized(current()))
      }
    }
    if(!before&&!receipt&&large())
      return (id,current)=>{
        try{if(source.authorized(current))rememberLarge(db,run,id,file)}catch{}
      }
    if(before||receipt)return (id,current)=>{
      try{
        if(!before||!source.authorized(current))return
        if(streamed){
          const stat=lstatSync(file,{bigint:true})
          if(!stat.isFile()||stat.nlink!==1n||fileStamp(stat)!==observed.stamp||guard(root,root,{file_path:file}))return
        }else if(tracked)prepareAfter()
        const after=streamed||inspect(root,file,guard,key,undefined,observed)
        if(after&&after!=='missing'&&(!source.shared||source.authorized(current))){
          // A bounded delivery check on an explicit target does not enlarge
          // the recovery or cross-session proof budget.
          if(observed?.large)rememberLarge(db,run,id,file)
          else db.sql('INSERT OR IGNORE INTO workspace_write_proofs VALUES(?,?,?,?)',id,key,before,after)
          if(tracked)tracked.record(id,before,after,observed)
        }
        else if(!after&&large()&&source.authorized(current))rememberLarge(db,run,id,file)
      }catch{/* Missing proof remains unconfirmed. */}
    }
  }catch{/* Evidence collection must never grant or deny the actual tool. */}
}

export function writeCheckpoint(db,run,review){
  const summary={changed:0,unchanged:0,unconfirmed:0,verified:false,checked:0,drifted:0}
  const n=db.get('SELECT count(*) n FROM workspace_tool_events WHERE run=? AND '+write,run).n
  if(!n)return summary
  if(n>limit){
    // Totals must include late shared receipts without loading every row
    // or treating a partial transcript review as verification.
    const complete="e.state='done' AND p.target<>'' AND p.prior<>'' AND p.result<>''"
    const totals=db.get(`SELECT count(*) FILTER (WHERE ${complete} AND p.prior!=p.result) AS changed,
      count(*) FILTER (WHERE ${complete} AND p.prior=p.result) AS unchanged
      FROM workspace_tool_events e LEFT JOIN workspace_write_proofs p ON p.event=e.id
      WHERE e.run=? AND ${write}`,run)
    Object.assign(summary,totals,{unconfirmed:n-totals.changed-totals.unchanged})
    review?.issue?.('limit')
    return summary
  }
  const rows=db.all('SELECT e.request,e.name,e.state,p.target,p.prior,p.result FROM workspace_tool_events e '+
    'LEFT JOIN workspace_write_proofs p ON p.event=e.id WHERE e.run=? AND '+write+' ORDER BY e.id LIMIT ?',run,limit)
  for(const row of rows){
    if(row.state!=='done'||!row.target||!row.prior||!row.result)continue
    if(row.prior===row.result)summary.unchanged++
    else summary.changed++
  }
  summary.unconfirmed=n-summary.changed-summary.unchanged
  if(review&&!summary.unconfirmed){
    let issue='mismatch'
    try{summary.verified=recheck(run,rows,review,summary,()=>{issue='unreadable'})}catch{/* Cannot verify. */}
    if(!summary.verified)review.issue?.(summary.drifted?'drift':issue)
  }
  return summary
}

// Rebuild paths only from calls in an already verified branch. Bind them to
// this run, request, tool and task root before touching the filesystem.
// Resolve a shared file only inside the original, still-bound repository.
// A path in a transcript is not an authority. A matching run-specific
// digest and the native tool's observed scope must agree.
// A Windows host may persist an 8.3 spelling of a parent of the repository.
// Expand only matching short components. Do not canonicalize arbitrary paths
// outside the binding, or let a junction substitute a different root.
function shortRoot(repo,path){
  if(process.platform!=='win32'||!/^[a-z]:\\/i.test(path))return
  const expected=repo.split(sep),actual=path.split(sep)
  if(actual.length<=expected.length)return
  for(let i=0;i<expected.length;i++){
    if(actual[i].toLowerCase()===expected[i].toLowerCase())continue
    if(!/^[^\\/:*?"<>|. ]{1,6}~[0-9]+(?:\.[^. ]{1,3})?$/i.test(actual[i]))return
    const entry=actual.slice(0,i+1).join(sep)
    if(lstatSync(entry).isSymbolicLink()||realpathSync.native(entry)!==expected.slice(0,i+1).join(sep))return
  }
  const alias=actual.slice(0,expected.length).join(sep)
  if(realpathSync.native(alias)===repo)return alias
}
function reviewTarget(run,root,file,key,shared,guard){
  if(typeof file!=='string'||!file||file.length>4096)return
  const path=resolve(root,file)
  if(target(run,path)===key&&!guard(root,root,{file_path:file}))return {root,file}
  if(!shared||!isAbsolute(file)||file.split(/[\\/]/).includes('..'))return
  const {repo,scope}=shared
  // Require lexical containment before following a filesystem path.
  if(guard(repo,repo,{file_path:file})){
    const alias=shortRoot(repo,path)
    if(!alias||guard(alias,alias,{file_path:file}))return
  }
  const resolved=realpathSync.native(path)
  const name=relative(repo,resolved).replaceAll('\\','/')
  if(!name||isAbsolute(name)||name==='..'||name.startsWith('../')||
    !scope.has(name)||target(run,resolved)!==key||guard(repo,repo,{file_path:resolved}))return
  return {root:repo,file:resolved,shared:true}
}
function recheck(run,rows,{root,events,guard,shared},summary,matched){
  if(!root||!Array.isArray(events)||events.length>100000||typeof guard!=='function')return false
  const requests=new Set(rows.map(r=>r.request)),latest=new Map()
  let request,i=0,budget=32*1024*1024
  for(const e of events){
    if(e.type==='turn/start'||e.type==='turn/end')request=null
    if(e.type==='user/message'&&e.data?.source?.kind==='user')request=e.data.source.rpcId
    if(e.type!=='tool/call'||!requests.has(request)||!['write','edit'].includes(e.data.name))continue
    const row=rows[i++],raw=e.data.arguments
    if(!row||row.request!==request||row.name!==e.data.name||typeof raw!=='string'||(budget-=raw.length)<0)return false
    const args=JSON.parse(raw),file=args.file_path??args.path
    const place=reviewTarget(run,root,file,row.target,shared,guard)
    if(!place)return false
    if(place.shared)summary.shared=true
    const last=latest.get(row.target)
    if(last&&last.result!==row.prior)return false
    latest.set(row.target,{...place,result:row.result})
  }
  if(i!==rows.length)return false
  matched()
  for(const [key,{root:base,file,result}] of latest){
    const current=inspect(base,file,guard,key)
    if(!current)continue
    summary.checked++
    if(current!==result)summary.drifted++
  }
  return summary.checked===latest.size&&!summary.drifted
}
