import {createHash} from 'node:crypto'
import {closeSync,constants,fstatSync,lstatSync,openSync,readSync} from 'node:fs'
import {resolve} from 'node:path'

// These receipts describe observed bytes, not acceptance or permission to
// replay an operation. A pending or failed call has no successful receipt.
const limit=32,bytes=2*1024*1024
const write="name IN ('write','edit') AND state<>'denied'"
const target=(run,path)=>createHash('sha256').update(JSON.stringify([run,path])).digest('hex')
const same=(a,b)=>a&&b&&a.isFile()&&b.isFile()&&a.nlink===1n&&b.nlink===1n&&a.dev===b.dev&&
  a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs
function inspect(root,file,guard,key,collect){
  if(!root||typeof file!=='string'||!file||file.length>4096||file.split(/[\\/]/).some(s=>
    /^(?:\.\.|\.git|\.dsh|\.ssh|\.env(?:\..*)?|\.npmrc|\.netrc)$/i.test(s)))return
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
    const buffer=Buffer.allocUnsafe(65536)
    const chunks=collect&&[]
    let left=Number(initial.size)
    while(left>0){
      const n=readSync(fd,buffer,0,Math.min(left,buffer.length),null)
      if(!n)return
      hash.update(buffer.subarray(0,n))
      if(chunks)chunks.push(Buffer.from(buffer.subarray(0,n)))
      left-=n
    }
    if(same(initial,fstatSync(fd,{bigint:true}))&&same(initial,lstatSync(path,{bigint:true}))&&
       !guard(root,root,{file_path:file})){
      if(chunks)collect(Buffer.concat(chunks))
      return hash.digest('hex')
    }
  }catch{/* Missing authority, races and unsupported files stay unconfirmed. */}
  finally{if(fd!=null)closeSync(fd)}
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

// Pin the original target in memory until DSH returns. Only store hashes
// after a successful completion and after rechecking current authority.
export function beginWrite(db,run,source){
  if(!source)return
  try{
    if(db.get('SELECT 1 FROM workspace_tool_events WHERE run=? AND '+write+' LIMIT 1 OFFSET ?',run,limit))return
    const {root,file,guard}=source
    const key=target(run,resolve(root,file))
    const before=inspect(root,file,guard,key)
    if(before)return (id,current)=>{
      try{
        if(!source.authorized(current))return
        const after=inspect(root,file,guard,key)
        if(after&&after!=='missing')
          db.sql('INSERT OR IGNORE INTO workspace_write_proofs VALUES(?,?,?,?)',id,key,before,after)
      }catch{/* Missing proof remains unconfirmed. */}
    }
  }catch{/* Evidence collection must never grant or deny the actual tool. */}
}

export function writeCheckpoint(db,run,review){
  const summary={changed:0,unchanged:0,unconfirmed:0,verified:false,checked:0,drifted:0}
  const n=db.get('SELECT count(*) n FROM workspace_tool_events WHERE run=? AND '+write,run).n
  if(!n)return summary
  const rows=db.all('SELECT e.request,e.name,e.state,p.target,p.prior,p.result FROM workspace_tool_events e '+
    'LEFT JOIN workspace_write_proofs p ON p.event=e.id WHERE e.run=? AND '+write+' ORDER BY e.id LIMIT ?',run,limit)
  for(const row of rows){
    if(row.state!=='done'||!row.target||!row.prior||!row.result)continue
    if(row.prior===row.result)summary.unchanged++
    else summary.changed++
  }
  summary.unconfirmed=n-summary.changed-summary.unchanged
  if(review&&!summary.unconfirmed){
    try{summary.verified=recheck(run,rows,review,summary)}catch{/* Cannot verify. */}
  }
  return summary
}

// Rebuild paths only from calls in an already verified branch. Bind them to
// this run, request, tool and task root before touching the filesystem.
function recheck(run,rows,{root,events,guard},summary){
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
    if(typeof file!=='string'||file.length>4096||target(run,resolve(root,file))!==row.target)return false
    const last=latest.get(row.target)
    if(last&&last.result!==row.prior)return false
    latest.set(row.target,{file,result:row.result})
  }
  if(i!==rows.length)return false
  for(const [key,{file,result}] of latest){
    const current=inspect(root,file,guard,key)
    if(!current)continue
    summary.checked++
    if(current!==result)summary.drifted++
  }
  return summary.checked===latest.size&&!summary.drifted
}
