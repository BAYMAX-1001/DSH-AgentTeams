import {createHash} from 'node:crypto'
import {lstatSync,mkdirSync,realpathSync} from 'node:fs'
import {basename,dirname,join,relative} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {need,Notice} from './notice.js'

export const network=path=>process.platform==='win32'&&/^[/\\]{2}/.test(path)
const reserved='.dsh-agentteams-locks'
export const lockPath=path=>path.split(/[\\/]/).some(p=>p.toLowerCase()===reserved)
const invalid=/[<>:"|?*\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]|[. ]$|^(?:con|prn|aux|nul|com[\d¹²³]|lpt[\d¹²³])(?:$|\.)/i
export function sharePath(path){
  if(!network(path))return false
  const parts=path.slice(2).replace(/[\\/]$/,'').split(/[\\/]/)
  return parts.length>=3&&!/^(?:pipe|ipc\$|globalroot)$/i.test(parts[1])&&
    parts.every(p=>p&&!invalid.test(p)&&p.toLowerCase()!==reserved)
}

const blocked='无法安全锁定共享文件，请核对网络盘连接和同目录的写入权限。本次未写入。'
const stat=file=>lstatSync(file,{bigint:true,throwIfNoEntry:false})
// The directory is relative to the physical parent. UNC aliases, mapped
// drives and different share roots must address the same server-side file.
// This zero-byte file is never a database of user data. SQLite's Windows
// VFS holds a byte-range lock for the life of the open transaction. Never
// unlink it, steal it on a timer or fall back to a process-local lock.
async function acquire(path,reader){
  const {DatabaseSync}=await import('node:sqlite')
  need(sharePath(path),blocked)
  const dir=join(dirname(path),reserved)
  if(reader){
    if(!stat(dir)?.isDirectory())return null
  }else try{mkdirSync(dir)}catch(error){if(error.code!=='EEXIST')throw error}
  need(stat(dir)?.isDirectory()&&!relative(dir,realpathSync.native(dir)),blocked)
  const name=basename(path).normalize('NFC').toUpperCase()
  const file=join(dir,createHash('sha256').update(name).digest('hex')+'.lock')
  const safe=s=>s?.isFile()&&s.nlink===1n&&s.size===0n
  const before=stat(file)
  if(reader&&!safe(before))return null
  need((!before||safe(before))&&['-journal','-wal','-shm'].every(ext=>!stat(file+ext)),blocked)
  let db
  try{
    db=new DatabaseSync(file,{readOnly:reader})
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=0')
    // A deferred transaction alone takes no read lock. Touch the empty
    // schema so an actual replacement cannot race the native read.
    if(reader)db.exec('BEGIN; SELECT count(*) FROM sqlite_schema')
    else db.exec('PRAGMA journal_mode=MEMORY; BEGIN EXCLUSIVE')
    const entry=stat(file)
    need(safe(entry)&&(!before||before.ino===entry.ino),blocked)
    let refs=1
    const check=()=>{
      const now=stat(file)
      need(refs&&db.isTransaction&&safe(now)&&entry.ino===now.ino&&entry.birthtimeNs===now.birthtimeNs,blocked)
    }
    const release=()=>{if(!--refs)db.close()}
    return {path,check,release,pin(target){
      need(path===target,blocked)
      check()
      refs++
      return release
    }}
  }catch(error){
    db?.close()
    if((error.errcode&255)!==5)throw error
  }
}

// Only the writer's own confirmed event can create these salted row
// witnesses. A later full native read must retain every changed row at
// its original position. A deletion, a shift or a missing proof is opaque.
const rowHash=(salt,index,line)=>createHash('sha256').update(JSON.stringify([salt,index,line])).digest('hex')
function receipt(row){
  if(!row?.span||!row.reviewed||row.large)return
  const proof=JSON.parse(row.span)[2]
  if(proof?.event===row.event&&proof.result===row.result&&proof.initial===row.initial)return proof
}
export function retainsRows(p,row,text){
  if(!network(p.target)||typeof text!=='string'||p.owner!==row?.writer)return false
  const proof=receipt(row)
  if(!proof)return false
  const lines=text.split('\n')
  return lines.length===proof.count&&proof.rows.length>0&&
    proof.rows.every(([i,hash])=>rowHash(row.result,i,lines[i])===hash)
}
export function changedRows(p,proof,prior,text){
  if(!network(p.target)||!proof.initial||proof.initial===proof.result||prior===text)return
  const before=prior.split('\n'),after=text.split('\n')
  if(before.length!==after.length||before.length>16384)return
  const changed=new Set()
  if(proof.initial!==proof.prior){
    if(!retainsRows(p,p.previousReceipt,prior))return
    for(const [i] of receipt(p.previousReceipt).rows)changed.add(i)
  }
  for(let i=0;i<before.length;i++)if(before[i]!==after[i]){
    if(!after[i].trim())return
    changed.add(i)
    if(changed.size>128)return
  }
  return {event:proof.event,initial:proof.initial,result:proof.result,count:after.length,
    rows:[...changed].map(i=>[i,rowHash(proof.result,i,after[i])])}
}

export async function reserveNetwork(path,signal,until=()=>Infinity,reader=false){
  const limit=Date.now()+30000
  try{
    for(let i=0;Date.now()<Math.min(limit,until());i++){
      signal?.throwIfAborted()
      const lock=await acquire(path,reader)
      if(lock!==undefined)return lock
      await delay(Math.min(100,10+i*5)+Math.random()*20,undefined,{signal})
    }
    throw new Notice('等待其他设备写入超时，请核对共享文件后重试。')
  }catch(error){
    if(error instanceof Notice)throw error
    throw new Notice(signal?.aborted?'共享写入已取消。':blocked)
  }
}
