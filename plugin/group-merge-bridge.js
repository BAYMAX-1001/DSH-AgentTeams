import {realpathSync,statSync,lstatSync} from 'node:fs'
import {dirname,relative,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import {need} from './notice.js'
import {mergeText} from './group-text-merge.js'
import {validateMergedTextAsync} from './group-merge-check.js'
import {observeDocument} from './document-read.js'

const limit=1024*1024
const reread='文件版本已变化或无法核实。本次未写入，请重新读取最新文件并保留已有修改。'
const conflict='同一文件的修改有冲突，未覆盖现有内容。请重新读取文件，将冲突位置和需要保留的改动交给负责人协调。'
const complete='已自动合并其他成员的修改。继续修改前请重新读取最新文件。'
const service=ctx=>ctx?.get?ctx.get('fs'):ctx?.fs

// Windows %TEMP% and DSH may expose an 8.3 spelling of the same path.
// Accept that spelling only when no part of it is a link or junction.
function sameLocal(path,target){
  if(!relative(path,target))return true
  if(process.platform!=='win32'||!path.includes('~'))return false
  // A new file has no directory entry yet. Expand the longest existing
  // parent and keep the missing suffix, still rejecting every junction.
  let parent
  for(let file=path;file!==dirname(file);file=dirname(file)){
    const info=lstatSync(file,{throwIfNoEntry:false})
    if(info?.isSymbolicLink())return false
    if(info&&!parent)parent=file
  }
  return !!parent&&resolve(realpathSync.native(parent),relative(parent,path))===target
}

// Only regular, single-link, already existing files in the same local root.
// Metadata may be inspected at assignment time. Text requires an actual read.
export function mergeFile(root,path){
  if(!root||!path||path==='.'||path.startsWith(':'))return false
  try{
    const file=resolve(root,path)
    if(realpathSync.native(file)!==file)return false
    const info=statSync(file)
    return info.isFile()&&info.nlink===1&&info.size>0&&info.size<=limit
  }catch{return false}
}

function literal(text,args){
  const lf=s=>s.replaceAll('\r\n','\n')
  const old=lf(args.old_string),value=lf(args.new_string),source=lf(text)
  // Replacing all occurrences is unsafe after another author added a match.
  const index=source.indexOf(old)
  need(old&&index>=0&&index===source.lastIndexOf(old)&&!text.startsWith('\ufeff')&&
    !/\r(?!\n)/.test(text)&&(!text.includes('\r')||!/(?<!\r)\n/.test(text)),conflict)
  const result=source.slice(0,index)+value+source.slice(index+old.length)
  return text.includes('\r\n')?result.replaceAll('\n','\r\n'):result
}

export function mergeBridge(ctx,canRead){
  const fs=service(ctx)
  if(!fs?.readBytes||!fs?.resolve||!fs?.stat||!ctx.emit||!ctx.waterfall||!ctx.tools?.execute)return
  const observed=new WeakMap(),snapshots=new Map(),heads=new Map(),children=new Map()
  let bytes=0
  ctx.on('fs/observed',(target,observation,exec)=>{
    if(exec?.name==='read')observeDocument(exec,target,observation)
    if(exec?.agent&&observation.kind==='present'&&['read','edit','write'].includes(exec.name))
      observed.set(exec,{target,version:observation.version})
  },{global:true})
  // Some DSH profiles do not enable the optional observation policy.
  // Narrow only the current guarded write. Never override a host denial.
  const intents=new WeakMap()
  for(const name of ['write','edit']){
    ctx.on('fs/'+name+'-intent',async(target,exec,next)=>{
      const prior=await next()
      const guard=intents.get(exec)
      if(!guard)return prior
      need(exec.name===name&&target.targetKey===guard.target.targetKey,reread)
      if(prior!==undefined){
        need(prior?.version===guard.version&&(name==='edit'||prior.kind==='replaceIfVersion'),reread)
        return prior
      }
      return name==='edit'?{version:guard.version}:{kind:'replaceIfVersion',version:guard.version}
    },{global:true})
  }
  const key=p=>JSON.stringify([p.sid,p.key,p.target])
  const slot=p=>JSON.stringify([p.owner,key(p)])
  const eligible=p=>p&&!p.main&&p.root&&p.target===resolve(p.root,p.observed)&&sameLocal(p.original,p.target)&&mergeFile(p.root,p.observed)
  function drop(id){
    const old=snapshots.get(id)
    if(old)bytes-=old.text.length*2
    snapshots.delete(id)
  }
  function mark(path,stamp,epoch){
    heads.delete(path)
    heads.set(path,{stamp,epoch})
    if(heads.size>512)heads.delete(heads.keys().next().value)
  }
  // Do not publish a synthetic observation. Read the real local target via
  // the same DSH provider, check it both sides of the read, and use only its
  // version as the subsequent native compare-and-swap basis.
  async function read(p,exec){
    const signal=exec.signal
    signal.throwIfAborted()
    // Cordis returns a fresh proxy for the same provider on each get.
    const fs=service(ctx)
    need(fs?.readBytes&&fs?.processPath&&eligible(p)&&canRead(p,exec),reread)
    const target=await fs.resolve(p.original,{signal})
    need(sameLocal(fs.processPath(target),p.target),reread)
    const info=await fs.stat(target,signal)
    need(info?.type==='file'&&info.size<=limit&&info.version,reread)
    const raw=await fs.readBytes(target,signal,limit)
    const after=await fs.stat(target,signal)
    need(info.version===after?.version&&raw.length===info.size,reread)
    const text=new TextDecoder('utf8',{fatal:true,ignoreBOM:true}).decode(raw)
    need(!text.includes('\0')&&canRead(p,exec),reread)
    return {text,target,version:info.version}
  }
  function witnessed(p,exec){
    const event=observed.get(exec)
    return event&&sameLocal(fs.processPath(event.target),p.target)&&event.version
  }
  async function capture(p,exec,result,latest){
    if(!eligible(p)||result.isError||!witnessed(p,exec))return
    const snap=await read(p,exec)
    if(snap.version!==p.stamp.split('\0')[1]||snap.version!==witnessed(p,exec)||latest()?.stamp!==p.stamp)return
    const path=key(p),head=heads.get(path)
    const epoch=head?.stamp===p.stamp?head.epoch:Symbol()
    mark(path,p.stamp,epoch)
    const id=slot(p)
    drop(id)
    // A windowed view can support an exact edit. A whole-file replacement
    // must have been based on the entire file.
    const meta=result.meta,lines=snap.text.replace(/^\uFEFF/,'').replace(/\r?\n$/,'').split(/\r?\n/)
    const full=meta?.offset===1&&meta.lines?.length===meta.totalLines&&meta.totalLines===lines.length&&
      meta.lines.every(({number,text},i)=>number===i+1&&text===lines[i])
    snapshots.set(id,{owner:p.owner,...snap,epoch,stamp:p.stamp,full})
    bytes+=snap.text.length*2
    while(bytes>16*limit||snapshots.size>256)drop(snapshots.keys().next().value)
  }
  function record(p,exec,post){
    const id=slot(p),before=snapshots.get(id)
    drop(id)
    if(!post||!eligible(post)||witnessed(post,exec)!==post.stamp.split('\0')[1])return
    const head=heads.get(key(p))
    // Never bridge an unobserved gap, a write by a different session, or a
    // missing receipt. A new successful read establishes a fresh epoch.
    const continuous=before&&head?.stamp===p.stamp&&head.epoch===before.epoch
    if(continuous)mark(key(p),post.stamp,head.epoch)
    // Another writer can commit between a conflict readback and its correction.
    // A successful, witnessed rebase on that exact read is a correction too.
    return p.merge?continuous&&before.version===p.merge.version:before?.stamp===p.stamp
  }
  async function prepare(p,exec,previous){
    need(previous!==undefined,'请先用 read 读取要修改的现有文件，避免覆盖其他成员的修改。')
    const base=snapshots.get(slot(p)),head=heads.get(key(p))
    if(previous===p.stamp){
      if(exec.name==='write')need(base?.full&&base.stamp===previous,'请完整读取文件后再替换整份内容。')
      return
    }
    need(base&&base.stamp===previous&&head?.stamp===p.stamp&&head.epoch===base.epoch,reread)
    const current=await read(p,exec)
    need(current.version===p.stamp.split('\0')[1]&&base.version!==current.version&&base.target.targetKey===current.target.targetKey,reread)
    const edit=exec.name==='edit',args=exec.arguments
    need(edit||base.full,'请完整读取文件后再合并整份内容。')
    const local=edit?literal(base.text,args):args.content
    const result=mergeText(base.text,local,current.text)
    need(result.ok,conflict+' '+(result.reason||''))
    if(edit)need(result.text===literal(current.text,args),conflict)
    const check=await validateMergedTextAsync(p.target,result.text,base.text)
    need(check.ok,check.reason+' 本次未写入，请核对后交给负责人。')
    p.merge={current,text:result.text,version:base.version}
  }
  // Recheck even after approval. Never mutate readonly DSH arguments.
  // A rebased full-file write is a separate native request with its own
  // policy and guard checks. Only the actual native body records a mutation.
  function child(exec){
    const parent=children.get(exec.callId)
    if(parent){
      need(parent.exec.agent===exec.agent&&exec.name==='write'&&!exec.host&&!exec.parent&&
        parent.exec.arguments.file_path===exec.arguments.file_path&&
        parent.merge.text===exec.arguments.content&&!parent.exec.signal.aborted,reread)
    }
    return parent
  }
  async function guarded(exec,snap,next){
    const edit=exec.name==='edit'
    intents.set(exec,snap)
    try{
      const actual=await ctx.waterfall(edit?'fs/edit-intent':'fs/write-intent',snap.target,exec,()=>undefined)
      need(actual?.version===snap.version&&(edit||actual.kind==='replaceIfVersion'),reread)
      exec.signal.throwIfAborted()
      return await next()
    }finally{intents.delete(exec)}
  }
  async function original(p,exec,next){
    const version=p.stamp.split('\0')[1]
    need(eligible(p),reread)
    const target=await service(ctx).resolve(p.original,{signal:exec.signal})
    need(sameLocal(fs.processPath(target),p.target),reread)
    return guarded(exec,{version,target},next)
  }
  async function apply(p,exec,next,latest){
    if(exec.name==='write'&&exec===p.exec){
      need(!exec.parent,reread)
      const id='merge-'+randomUUID()
      children.set(id,p)
      try{
        const args={...exec.arguments,content:p.merge.text}
        const batch=await ctx.tools.execute({calls:[{type:'tool-call',id,name:'write',arguments:JSON.stringify(args)}],
          agent:exec.agent,signal:exec.signal,toolStep:exec.toolStep})
        const one=batch.results[0]
        need(one?.callId===id&&one.result,reread)
        return one.result
      }finally{children.delete(id)}
    }
    const {current,version}=p.merge
    const snap=await read(p,exec)
    need(snap.version===current.version&&snap.text===current.text&&latest()?.stamp===p.stamp,reread)
    const prior=await ctx.waterfall('fs/write-intent',snap.target,exec,()=>undefined)
    if(prior!==undefined){
      need(prior?.kind==='replaceIfVersion'&&prior.version===version,reread)
      exec.signal.throwIfAborted()
      ctx.emit('fs/observed',snap.target,{kind:'present',version:snap.version},exec)
    }
    need(latest()?.stamp===p.stamp,reread)
    const result=await guarded(exec,snap,next)
    if(result.isError)return result
    if(exec!==p.exec)observed.set(p.exec,observed.get(exec))
    return {...result,content:[...result.content,{type:'text',text:complete}]}
  }
  function forget(run){
    for(const [id,item] of snapshots)if(item.owner===run)drop(id)
  }
  // A granted edit alone never authorizes a pre-image read. Only reuse the
  // version observed through DSH for this run (including a verified rebase).
  function evidence(p,exec,prior){
    if(!p.root||p.main||resolve(p.root,p.observed)!==p.target||!sameLocal(p.original,p.target))return false
    if(prior)return p.stamp.split('\0')[1]==='-'||snapshots.get(slot(p))?.stamp===p.stamp||
      !!p.merge&&p.merge.current.version===p.stamp.split('\0')[1]
    const version=witnessed(p,exec)
    return !!version&&version===p.stamp.split('\0')[1]
  }
  return {capture,record,prepare,apply,child,eligible,forget,original,evidence,invalidate:p=>drop(slot(p))}
}
