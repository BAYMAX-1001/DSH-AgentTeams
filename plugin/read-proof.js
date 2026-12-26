import {createHash} from 'node:crypto'
import {openSync,closeSync,fstatSync,readFileSync,lstatSync} from 'node:fs'
import {relative,resolve} from 'node:path'

// A receipt contains a digest only. Never save a local path, tool input,
// output or file bytes in the ledger. Ignore files outside the pinned root.
export function readStamp(root,args,guard,metadataOnly=false){
  const file=args?.file_path??args?.path
  if(!root||typeof file!=='string'||!file)return
  let fd
  try{
    if(guard(root,root,{path:file}))return
    const path=resolve(root,file)
    const initial=lstatSync(path,{bigint:true})
    if(!initial.isFile()||initial.size>2097152n||initial.nlink!==1n)return
    if(metadataOnly)return [initial.ino,initial.mtimeNs,initial.ctimeNs,initial.size].join(':')
    fd=openSync(path,'r')
    const stat=fstatSync(fd,{bigint:true})
    if(!stat.isFile()||stat.size>2097152n||stat.nlink!==1n||stat.ino!==initial.ino)return
    const body=readFileSync(fd)
    const end=fstatSync(fd,{bigint:true})
    if(end.mtimeNs!==stat.mtimeNs||end.size!==stat.size||stat.ctimeNs!==initial.ctimeNs)return
    const options=Object.entries(args).filter(([k])=>!['file_path','path'].includes(k)).sort(([a],[b])=>a.localeCompare(b))
    return createHash('sha256').update(JSON.stringify([relative(root,path),options,String(stat.ino),String(stat.mtimeNs),String(stat.ctimeNs)])).update(body).digest('hex')
  }catch{return}
  finally{if(fd!=null)closeSync(fd)}
}

export function unchangedReads(db,run,root,events,guard){
  // Rebuild file names solely from this live, verified branch. Missing or
  // compacted evidence cannot authorize a fresh follow-up.
  const rows=db.all(`SELECT e.request,e.name,p.stamp FROM workspace_tool_events e
    LEFT JOIN workspace_read_proofs p ON p.event=e.id
    WHERE e.run=? AND e.name IN ('read','read_image') AND e.state='done'`,run)
  if(!rows.length)return true
  if(rows.length>512||rows.some(x=>!x.stamp))return false
  const proof=(request,name,stamp)=>JSON.stringify([request,name,stamp])
  const counts=new Map()
  for(const r of rows){
    const key=proof(r.request,r.name,r.stamp)
    counts.set(key,(counts.get(key)||0)+1)
  }
  // Long tasks often revisit a small set of sources. Bound total IO and
  // reuse digests only during this check, with a fresh stat on every hit.
  const receipts=new Map()
  let bytes=0
  const required=new Set(rows.map(x=>x.request))
  let request
  for(const e of events){
    if(e.type==='turn/start'||e.type==='turn/end')request=null
    if(e.type==='user/message'&&e.data?.source?.kind==='user')request=e.data.source.rpcId
    if(e.type!=='tool/call'||!required.has(request)||!['read','read_image'].includes(e.data.name))continue
    let args
    try{args=JSON.parse(e.data.arguments)}catch{return false}
    const metadata=readStamp(root,args,guard,true)
    if(!metadata)return false
    const key=JSON.stringify([metadata,args])
    let stamp=receipts.get(key)
    if(!stamp){
      bytes+=Number(metadata.split(':').at(-1))
      if(bytes>128*1024*1024)return false
      stamp=readStamp(root,args,guard)
      if(!stamp||metadata!==readStamp(root,args,guard,true))return false
      receipts.set(key,stamp)
    }
    const id=proof(request,e.data.name,stamp),count=counts.get(id)
    if(!count)return false
    if(count===1)counts.delete(id)
    else counts.set(id,count-1)
  }
  return !counts.size
}

export function readRepeats(db,data){
  return db.all(`SELECT run,sum(n-1) repeats FROM (
    SELECT e.run,e.agent,e.request,e.name,p.stamp,count(*) n FROM team_session_runs s
    JOIN workspace_tool_events e ON e.run=s.run JOIN workspace_read_proofs p ON p.event=e.id
    WHERE s.session=? AND s.team=? AND e.state='done' GROUP BY e.run,e.agent,e.request,e.name,p.stamp HAVING count(*)>1
  ) GROUP BY run`,data.sessionId,data.team)
}
