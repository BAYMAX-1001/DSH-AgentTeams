import {network,sharePath,lockPath,reserveNetwork} from './network-publish.js'
import {AsyncLocalStorage} from 'node:async_hooks'
import {createHash,randomUUID} from 'node:crypto'
import {constants,copyFileSync,linkSync,lstatSync,mkdirSync,realpathSync,renameSync,rmdirSync,unlinkSync} from 'node:fs'
import {open} from 'node:fs/promises'
import {createServer} from 'node:net'
import {tmpdir} from 'node:os'
import {dirname,isAbsolute,join,parse,relative,resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {mergeText} from './group-text-merge.js'
import {validateMergedTextAsync} from './group-merge-check.js'
import {mergeShape} from './merge-shape.js'
import {fileStamp,streamVersion} from './stream-version.js'
import {need,Notice} from './notice.js'

const limit=1024*1024
const unsafe='发布路径不安全，不能使用链接、特殊文件或越界路径。'
const changed='发布目标已变化，请重新核对最新文件。'
const stat=file=>lstatSync(file,{bigint:true,throwIfNoEntry:false})
const id=s=>s&&[s.dev,s.ino,s.birthtimeNs].join(':')
const version=s=>s&&[fileStamp(s),s.birthtimeNs,s.mode].join(':')
const regular=s=>s?.isFile()&&s.nlink===1n
const key=path=>process.platform==='linux'?path:path.normalize('NFC').toUpperCase()

// Expand Windows short names only after rejecting junctions, including
// junctions in an ancestor of the selected repository. Allow a missing tail.
function canonical(path){
  need(typeof path==='string'&&isAbsolute(path)&&!path.includes('\0'),unsafe)
  const full=resolve(path),top=parse(full).root
  need(full!==top&&(process.platform!=='win32'||/^[a-z]:\\[^:]*$/i.test(full)&&!lockPath(full)||sharePath(full)),unsafe)
  const chain=[]
  for(let p=full;p!==top;p=dirname(p))chain.push(p)
  let parent=top
  for(const p of chain.reverse()){
    const s=stat(p)
    if(!s)break
    need(s.isDirectory()||p===full&&regular(s),unsafe)
    parent=p
  }
  return resolve(realpathSync.native(parent),relative(parent,full))
}

// Windows named pipes and Linux abstract sockets have a single kernel
// owner. Crashes release them without a stale-file timeout or PID guesses.
// Other Unix platforms use SQLite's process lock on an empty temp file.
async function tryLock(key){
  const name='dsh-isolated-'+createHash('sha256').update(key).digest('hex')
  if(process.platform!=='linux'&&process.platform!=='win32'){
    const {DatabaseSync}=await import('node:sqlite')
    const dir=join(tmpdir(),'dsh-publish-'+process.getuid())
    mkdirSync(dir,{recursive:true,mode:0o700})
    const info=stat(dir),file=join(dir,name),existing=stat(file)
    need(info.isDirectory()&&info.uid===BigInt(process.getuid())&&!(info.mode&0o077n)&&
      (!existing||regular(existing)),unsafe)
    const db=new DatabaseSync(file)
    try{db.exec('BEGIN IMMEDIATE');return ()=>db.close()}
    catch(error){db.close();if(error.errcode!==5)throw error;return}
  }
  const path=(process.platform==='linux'?'\0':'\\\\.\\pipe\\')+name
  return new Promise((resolve,reject)=>{
    const server=createServer(socket=>socket.destroy())
    server.once('error',error=>error.code==='EADDRINUSE'?resolve():reject(error))
    server.listen({path,exclusive:true},()=>resolve(()=>server.close()))
  })
}

const active=new AsyncLocalStorage()
const local=new Set()
export async function withPublishLock(paths,signal,fn,lease){
  need(Array.isArray(paths)&&paths.length&&typeof fn==='function',unsafe)
  const resolved=paths.map(canonical),keys=resolved.map(key)
  const sorted=[...new Set(keys)].sort()
  const prior=active.getStore(),scope={last:sorted.at(-1)}
  need(!prior?.last||prior.last<sorted[0],'不能重复或逆序申请发布锁。')
  const release=[],timeout=AbortSignal.timeout(30000)
  const wait=signal?AbortSignal.any([signal,timeout]):timeout
  try{
    for(const item of sorted){
      const path=resolved[keys.indexOf(item)]
      if(network(path)){
        release.push(lease?lease.pin(path):(await reserveNetwork(path,wait)).release)
        continue
      }
      for(;;){
        wait.throwIfAborted()
        if(!local.has(item)){
          local.add(item)
          let unlock
          try{unlock=await tryLock(item)}finally{if(!unlock)local.delete(item)}
          if(unlock){
            release.push(()=>{local.delete(item);unlock()})
            break
          }
        }
        await delay(5+Math.random()*15,undefined,{signal:wait})
      }
    }
    wait.throwIfAborted()
    need(paths.every((path,i)=>key(canonical(path))===keys[i]),changed)
    return await active.run(scope,fn)
  }catch(error){
    if(error instanceof Notice)throw error
    if(signal?.aborted)throw new Notice('发布已取消。')
    if(timeout.aborted&&release.length<sorted.length)throw new Notice('等待其他成员发布超时，请稍后重试。')
    throw error
  }finally{
    scope.last=null
    for(const unlock of release.reverse())unlock()
  }
}

const invalid=/[<>:"|?*\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]|[. ]$|~\d+(?:\.|$)|^(?:con|prn|aux|nul|com[\d¹²³]|lpt[\d¹²³])(?:$|\.)|^\.(?:git|dsh|ssh|codex|aws)$/i
function targets(root,entries){
  need(Array.isArray(entries)&&entries.length, '没有待发布的文件。')
  const paths=new Set()
  const files=entries.map(entry=>{
    const {path,base,text}=entry??{}
    need(typeof path==='string'&&path.isWellFormed()&&path.length<=4096,unsafe)
    const parts=path.split(/[\\/]/)
    need(parts.every(p=>p&&!invalid.test(p)),unsafe)
    need(typeof text==='string'&&(base===null||typeof base==='string'),'发布需要完整的文本和原始版本。')
    need(Buffer.byteLength(text)<=limit&&(base===null||Buffer.byteLength(base)<=limit),'发布文件超过 1 MiB，请人工核对。')
    const file=join(root,...parts)
    need(!paths.has(key(file)),'不能重复发布同一个文件。')
    paths.add(key(file))
    return {file,path:parts.join('/'),base,text}
  })
  for(const {file} of files)for(let dir=dirname(file);dir!==root;dir=dirname(dir))
    need(!paths.has(key(dir)),unsafe)
  return files
}

// Remember directory identities across lock waits, validation and writes.
// Check one component at a time before descending into a newly created tree.
function directories(root){
  const known=new Map()
  return ({path},created)=>{
    let dir=root
    for(const part of ['',...path.split('/').slice(0,-1)]){
      dir=join(dir,part)
      let info=stat(dir)
      if(!info){
        need(dir!==root&&!known.has(dir),changed)
        if(!created)return false
        try{mkdirSync(dir);created.push([dir,id(stat(dir))])}
        catch(error){if(error.code!=='EEXIST')throw error}
        info=stat(dir)
      }
      need(info?.isDirectory()&&!relative(dir,realpathSync.native(dir)),unsafe)
      need(!known.has(dir)||known.get(dir)===id(info),changed)
      known.set(dir,id(info))
    }
    return true
  }
}
function head(item,check){
  if(!check(item))return
  const info=stat(item.file)
  if(info)need(regular(info)&&!relative(item.file,realpathSync.native(item.file)),unsafe)
  return info
}
function verify(item,check,expected){
  need(version(head(item,check))===version(expected),item.path+' 已被其他程序修改，请重新核对。')
}
async function snapshot(item,check,signal){
  const info=head(item,check)
  if(!info)return {info,text:null}
  need(info.size<=limit,item.path+' 超过 1 MiB，请人工核对。')
  const size=Number(info.size),bytes=Buffer.allocUnsafe(size)
  let offset=0
  await streamVersion({path:item.file,stamp:fileStamp(info),size},()=>need(check(item),changed),
    chunk=>{offset+=chunk.copy(bytes,offset)},{signal})
  verify(item,check,info)
  try{return {info,text:new TextDecoder('utf8',{fatal:true,ignoreBOM:true}).decode(bytes)}}
  catch{throw new Notice(item.path+' 不是有效的 UTF-8 文本。')}
}

// The changed span in the final text, relative to each writer's draft.
// Do not block an unrelated edit for an existing call elsewhere in the file.
function touches(prior,text){
  let start=0,end=text.length,old=prior.length
  while(start<end&&prior[start]===text[start])start++
  while(end>start&&old>start&&prior[old-1]===text[end-1]){old--;end--}
  return fn=>start<fn.to&&end>=fn.from
}
async function prepare(item,check,signal,validate){
  const {path,base}=item
  const {info,text:current}=await snapshot(item,check,signal)
  item.before=info
  let text=item.text
  const merged=current!==base
  if(merged){
    need(base!==null&&current!==null,path+' 新建或删除冲突，未覆盖已有变更。')
    const result=mergeText(base,text,current)
    need(result.ok,path+' 合并冲突。'+result.reason)
    text=result.text
  }
  // A deliberate, version-checked replacement of a file with empty text
  // is a valid native write. A three-way merge must never empty a file.
  const result=await validateMergedTextAsync(path,text,merged?base:text)
  need(result.ok,path+' '+result.reason)
  if(!validate&&merged&&text!==current&&text!==item.text){
    const left=touches(current,text),right=touches(item.text,text)
    const shape=mergeShape(path,text,(a,b)=>left(a)&&right(b)||left(b)&&right(a))
    need(shape!=='member',path+' 合并后的返回字段与调用不匹配。')
    need(shape!=='unknown',path+' 无法确认合并后的返回字段，请核对调用。')
  }
  return item.entry=Object.freeze({path,base,text,current,merged})
}

// Write a complete sibling before making it visible. No await between
// the last version check and replacement. Creation must never clobber
// a file that appeared in the meantime, even in that last interval.
async function replace(item,check,expected,text,signal){
  verify(item,check,expected)
  const temp=join(dirname(item.file),'.dsh-publish-'+randomUUID())
  const mode=expected?Number(expected.mode&0o777n):0o666
  const handle=await open(temp,'wx',mode)
  let staged
  try{
    try{
      staged=await handle.stat({bigint:true})
      await handle.writeFile(text,{signal})
      if(expected&&process.platform!=='win32')await handle.chmod(mode)
      await handle.sync()
      staged=await handle.stat({bigint:true})
    }finally{await handle.close()}
    signal?.throwIfAborted()
    verify(item,check,expected)
    need(regular(staged)&&version(stat(temp))===version(staged),changed)
    if(expected)renameSync(temp,item.file)
    else{
      try{linkSync(temp,item.file)}
      catch(error){
        // Some providers disallow hard links. Keep exclusive creation even
        // there. Never fall back to rename, which would overwrite a new file.
        if(!['EPERM','EACCES','ENOSYS','ENOTSUP','EOPNOTSUPP'].includes(error.code))throw error
        verify(item,check,expected)
        copyFileSync(temp,item.file,constants.COPYFILE_EXCL)
        return head(item,check)
      }
      unlinkSync(temp)
    }
    const after=head(item,check)
    need(id(after)===id(staged),changed)
    return after
  }finally{
    if(staged&&check(item)&&id(stat(temp))===id(staged))unlinkSync(temp)
  }
}

async function confirm(files,check,signal){
  for(const item of files){
    const {info,text}=await snapshot(item,check,signal)
    need(text===item.entry.text,item.path+' 落盘内容与校验结果不一致。')
    if(item.written)need(version(info)===version(item.written),changed)
    item.final=info
  }
  for(const item of files)verify(item,check,item.final)
}
async function save(files,check,signal){
  const done=[],created=[]
  try{
    for(const item of files){
      const {current,text}=item.entry
      if(current===text)continue
      signal?.throwIfAborted()
      check(item,created)
      item.written=await replace(item,check,item.before,text,signal)
      done.push(item)
    }
    await confirm(files,check,signal)
  }catch(error){
    const pending=[]
    for(const item of done.reverse()){
      try{
        verify(item,check,item.written)
        if(item.before)await replace(item,check,item.written,item.entry.current)
        else unlinkSync(item.file)
      }catch{pending.push(item.path)}
    }
    for(const [dir,stamp] of created.reverse()){
      try{if(id(stat(dir))===stamp)rmdirSync(dir)}catch{/* Keep non-empty directories. */}
    }
    if(pending.length)throw new Notice('发布中断，部分文件已变化或未能恢复，请核对 '+pending.join('、'))
    throw error
  }
}

// A native commit owns its version-guarded writes and any native rollback.
// Never bypass a host denial or undo its writes via the default filesystem.
export async function publishBatch(root,entries,{signal,validate,commit,lease}={}){
  try{
    signal?.throwIfAborted()
    root=canonical(root)
    const files=targets(root,entries),check=directories(root)
    for(const item of files)check(item)
    return await withPublishLock(files.map(item=>item.file),signal,async()=>{
      const merged=[]
      for(const item of files){
        signal?.throwIfAborted()
        merged.push(await prepare(item,check,signal,validate))
      }
      Object.freeze(merged)
      signal?.throwIfAborted()
      await validate?.(merged)
      signal?.throwIfAborted()
      for(const item of files)verify(item,check,item.before)
      if(commit){
        await commit(merged)
        await confirm(files,check,signal)
      }else await save(files,check,signal)
      return merged
    },lease)
  }catch(error){
    if(error instanceof Notice)throw error
    if(signal?.aborted)throw new Notice('发布已取消。')
    throw new Notice(error?.code?'发布失败，请核对文件版本和权限。'+error.code:
      error?.message||'文件版本或发布检查未通过。')
  }
}
