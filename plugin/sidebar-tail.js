// A provisional label for a cold DSH v4 log, never a receipt, an inbox
// projection or proof of completion. Only the host supplies the path. Unknown
// stores, torn logs and long turns use the normal DSH observation path.
import {open,realpath} from 'node:fs/promises'
import {basename,dirname,isAbsolute,relative} from 'node:path'
import {promisify} from 'node:util'
import zlib from 'node:zlib'

const {constants,zstdDecompress}=zlib
const unpack=zstdDecompress&&promisify(zstdDecompress)
const frame=Buffer.from([0x28,0xb5,0x2f,0xfd])
const matches=(stat,meta)=>stat.isFile()&&stat.nlink===1n&&
  [stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join(':')===meta.revision

export async function tailHint(store,id,signal,terminal){
  if(!unpack)return
  let file
  try{
    const meta=await store.stat(id,{signal})
    signal.throwIfAborted()
    const path=meta?.location?.path,size=meta?.sizeBytes
    if(meta?.location?.kind!=='jsonl'||meta.header?.id!==id||meta.header.origin||meta.header.parentSession||
      !Number.isSafeInteger(size)||size<65536||!isAbsolute(path)||basename(path)!=='session.v4.jsonl.zstd'||
      basename(dirname(path))!==id||isAbsolute(relative(store.root,path))||relative(store.root,path).split(/[\\/]/).length!==3||
      relative(store.root,path).startsWith('..'))return
    // DSH_HOME can use a Windows short name. Resolve both ends and
    // require the same components under the canonical storage root.
    const [root,canonical]=await Promise.all([realpath(store.root),realpath(path)])
    if(relative(root,canonical)!==relative(store.root,path))return
    signal.throwIfAborted()
    file=await open(canonical,'r')
    if(!matches(await file.stat({bigint:true}),meta))return
    const bytes=Buffer.alloc(49152)
    if((await file.read(bytes,0,bytes.length,size-bytes.length)).bytesRead!==bytes.length)return
    signal.throwIfAborted()
    // DSH appends checksummed frames containing whole JSONL records. Never
    // skip a failed frame or consume the beginning of a partial record.
    const first=bytes.indexOf(frame)
    if(first<0||!(bytes[first+4]&4))return
    const raw=await unpack(bytes.subarray(first),{maxOutputLength:512*1024,
      params:{[constants.ZSTD_d_windowLogMax]:24}})
    signal.throwIfAborted()
    if(raw.at(-1)!==10||!matches(await file.stat({bigint:true}),meta))return
    const rows=raw.toString('utf8').trimEnd().split('\n').map(line=>JSON.parse(line))
    if(!rows.length||!rows.every((r,i)=>Number.isSafeInteger(r.seq)&&r.seq>=0&&r.seq===rows[0].seq+i&&typeof r.type==='string'))return
    return terminal(rows)
  }catch{signal.throwIfAborted()}
  finally{await file?.close().catch(()=>{})}
}
