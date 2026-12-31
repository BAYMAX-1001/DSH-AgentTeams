import {realpathSync,statSync,lstatSync} from 'node:fs'
import {dirname,relative,resolve} from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {need} from './notice.js'
import {mergeRefreshed,mergeText} from './group-text-merge.js'
import {propose} from './isolated-tools.js'
import {validateMergedTextAsync} from './group-merge-check.js'
import {observeDocument} from './document-read.js'
import {network} from './network-publish.js'
import {writerHistory} from './writer-history.js'

const limit=1024*1024
const incomplete='请完整读取同一版本的文件后再替换整份内容。若有缺页或行被截断，请补读或用 edit 精确修改。'
const reread='文件版本已变化或无法核实。本次未写入，请重新读取最新文件并保留已有修改。'
const conflict='同一文件的修改有冲突，未覆盖现有内容。请重新读取文件，将冲突位置和需要保留的改动交给负责人协调。'
const superseded='整份写回可能撤销其他成员的修改，本次未写入。请重新读取最新文件，保留已有改动。确需修订或回退时，请先核对当前内容，再用 edit 精确修改。'
export const mergeNotice='已自动合并其他成员的修改。业务结果尚未验证，交付前请核对受影响的调用和测试。继续修改前请重新读取最新文件。'
const service=ctx=>ctx?.get?ctx.get('fs'):ctx?.fs

// Windows %TEMP% and DSH may expose an 8.3 spelling of the same path.
// Accept that spelling only when no part of it is a link or junction.
export function sameLocal(path,target){
  if(!relative(path,target))return true
  if(process.platform!=='win32'||!path.includes('~')&&!network(target))return false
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
export function singleFile(root,path){
  if(!root||!path||path==='.'||path.startsWith(':'))return false
  try{
    const file=resolve(root,path)
    if(realpathSync.native(file)!==file)return false
    const info=statSync(file)
    if(info.isFile()&&info.nlink===1)return info
  }catch{return false}
}
export function mergeFile(root,path){
  const info=singleFile(root,path)
  return !!info&&info.size>0&&info.size<=limit
}

// Keep only hashes of the rows actually returned by successful native reads.
// Window order and overlap are immaterial. A gap must remain a gap even when
// the sum of the window lengths is greater than the number of lines.
function addWindow(proof,{offset,lines}){
  const end=offset+lines.length
  const parts=[]
  let start=offset
  function add(until){
    if(start>=until)return
    let hash=createHash('sha256')
    function finish(end){
      if(start===end)return
      parts.push({start,end,digest:hash.digest('hex')})
      start=end
      hash=createHash('sha256')
    }
    for(let i=start;i<until;i++){
      const {text}=lines[i-offset]
      // A smaller document window can return a previously clipped row in
      // full. Isolate these rows for replacement, still verify literal markers.
      const clipped=/\.\.\. \(line truncated to \d+ chars\)$/.test(text)
      if(clipped)finish(i)
      hash.update(text).update('\n')
      if(clipped)finish(i+1)
      proof.longest=Math.max(proof.longest,text.length)
    }
    finish(until)
  }
  for(const part of proof.parts){
    if(part.start>=offset&&part.end<=end)continue
    add(Math.min(part.start,end))
    parts.push(part)
    start=Math.max(start,part.end)
  }
  add(end)
  // Bound highly fragmented reads. A subsequent full pass can start afresh.
  proof.parts=parts.length<=1024?parts:[]
}

// DSH omits the BOM, CR in CRLF and the final newline from numbered rows.
// Check their actual text, not just line numbers or a truncation marker. The
// largest retained line is bounded by what the tool already returned.
export function rowMatcher(proof){
  let row=1,part=0,hash=createHash('sha256'),tail='',first=true
  function line(text){
    const page=proof.parts[part]
    if(!page)return false
    hash.update(text.replace(/\r$/,'')).update('\n')
    if(++row===page.end){
      if(hash.digest('hex')!==page.digest)return false
      hash=createHash('sha256')
      part++
    }
    return true
  }
  function add(chunk){
    if(!chunk)return true
    if(chunk.includes('\0'))return false
    if(first){chunk=chunk.replace(/^\uFEFF/,'');first=false}
    let start=0
    for(let end;(end=chunk.indexOf('\n',start))>=0;start=end+1){
      if(!line(tail+chunk.slice(start,end)))return false
      tail=''
    }
    tail+=chunk.slice(start)
    return tail.length<=proof.longest+1
  }
  return {add,complete:()=>(!tail||line(tail))&&row===proof.total+1&&part===proof.parts.length}
}
async function matches(proof,chunks){
  const matcher=rowMatcher(proof)
  for await(const chunk of chunks)if(!matcher.add(chunk))return false
  return matcher.complete()
}
export function fullCoverage(proof){
  let next=1
  for(const part of proof.parts){
    if(part.start!==next)return false
    next=part.end
  }
  return next===proof.total+1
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

export function mergeBridge(ctx,canRead,db){
  const fs=service(ctx)
  if(!fs?.readBytes||!fs?.resolve||!fs?.stat||!ctx.emit||!ctx.waterfall||!ctx.tools?.execute)return
  const observed=new WeakMap(),snapshots=new Map(),heads=new Map(),children=new Map(),proofs=new Map()
  const history=writerHistory(db)
  let bytes=0
  ctx.on('fs/observed',(target,observation,exec)=>{
    if(exec?.name==='read')observeDocument(exec,target,observation)
    if(exec?.agent&&observation.kind==='present'&&['read','edit','write'].includes(exec.name))
      observed.set(exec,{target,version:observation.version})
  },{global:true})
  // Some DSH profiles do not enable the optional observation policy.
  // Narrow only the current guarded write. Never override a host denial.
  const intents=new WeakMap()
  const expected=(name,version)=>name==='edit'?{version}:version==='-'?{kind:'createIfAbsent'}:{kind:'replaceIfVersion',version}
  const agrees=(intent,want)=>intent&&intent.kind===want.kind&&intent.version===want.version
  for(const name of ['write','edit']){
    ctx.on('fs/'+name+'-intent',async(target,exec,next)=>{
      const prior=await next()
      const guard=intents.get(exec)
      if(!guard)return prior
      need(exec.name===name&&target.targetKey===guard.target.targetKey,reread)
      const want=expected(name,guard.version)
      if(prior===undefined)return want
      need(agrees(prior,want),reread)
      return prior
    },{global:true})
  }
  // Only a witnessed version chain and identical immutable bytes can span
  // trusted sessions. Read evidence and native targets remain per reader.
  const key=p=>JSON.stringify([p.mergeDomain||null,p.mergeDomain?null:p.sid,p.key,p.target])
  const slot=p=>JSON.stringify([p.sid,p.owner,p.reader,key(p)])
  const bodies=new Set()
  // The first uncommitted version survives a refresh, even if the bounded
  // cache later drops its text. A stamp alone can deny, never authorize.
  const starts=new WeakMap()
  const snapshotFile=p=>p&&p.root&&p.target===resolve(p.root,p.observed)&&sameLocal(p.original,p.target)&&mergeFile(p.root,p.observed)
  // A declaration may overlap. A native mutation still needs the exact
  // reader's proof, the same authority and an exclusive versioned commit.
  const eligible=snapshotFile
  function retain(id,body){
    if(!body.slots.size)bytes+=body.text.length*2
    body.slots.add(id)
    bodies.delete(body)
    bodies.add(body)
  }
  function release(id,body){
    body.slots.delete(id)
    if(body.slots.size)return
    bytes-=body.text.length*2
    bodies.delete(body)
    const head=heads.get(body.path)
    if(head?.body===body)delete head.body
  }
  function drop(id){
    const old=snapshots.get(id)
    if(!old)return
    snapshots.delete(id)
    release(id,old.body)
    if(old.origin)release(id,old.origin)
  }
  function trim(){
    while(snapshots.size>256)drop(snapshots.keys().next().value)
    // Evict by distinct base, not by reader. Dropping a single reference to
    // a busy file would not release its bytes and could evict unrelated runs.
    while(bytes>16*limit)for(const reader of bodies.values().next().value.slots)drop(reader)
  }
  function mark(path,stamp,epoch,body){
    heads.delete(path)
    heads.set(path,{stamp,epoch,body})
    if(heads.size>512)heads.delete(heads.keys().next().value)
  }
  // Do not publish a synthetic observation. Read the real local target via
  // the same DSH provider, check it both sides of the read, and use only its
  // version as the subsequent native compare-and-swap basis.
  async function read(p,exec,compare){
    const signal=exec.signal
    signal.throwIfAborted()
    // Cordis returns a fresh proxy for the same provider on each get.
    const fs=service(ctx)
    need(fs?.readBytes&&fs?.processPath&&snapshotFile(p)&&canRead(p,exec),reread)
    const target=await fs.resolve(p.original,{signal})
    need(sameLocal(fs.processPath(target),p.target),reread)
    const info=await fs.stat(target,signal)
    need(info?.type==='file'&&info.size<=limit&&info.version,reread)
    const raw=await fs.readBytes(target,signal,limit)
    const after=await fs.stat(target,signal)
    need(info.version===after?.version&&raw.length===info.size,reread)
    // A fan-out still performs each real read. Avoid allocating another
    // decoded UTF-16 copy of a large shared snapshot when every byte agrees.
    // Retain only a digest on the existing, byte-budgeted immutable body.
    const body=compare||heads.get(key(p))?.body
    const digest=raw.length>=32768?createHash('sha256').update(raw).digest('hex'):undefined
    const text=digest&&body?.digest===digest&&(body.targetKey??body.target?.targetKey)===target.targetKey?
      body.text:new TextDecoder('utf8',{fatal:true,ignoreBOM:true}).decode(raw)
    need(!text.includes('\0')&&canRead(p,exec),reread)
    return {text,target,version:info.version,digest}
  }
  function witnessed(p,exec){
    const event=observed.get(exec)
    return event&&sameLocal(fs.processPath(event.target),p.target)&&event.version
  }
  function cover(p,exec,result,preview=false,text,historical=false){
    if(!p.shared||witnessed(p,exec)!==p.stamp.split('\0')[1])return
    const {offset,lines,totalLines}=result.meta||{}
    if(!Number.isSafeInteger(offset)||offset<1||offset!==(exec.arguments.offset??1)||
       !Number.isSafeInteger(totalLines)||totalLines<0||!Array.isArray(lines)||
       offset+lines.length>totalLines+1||lines.length>(exec.arguments.limit??Infinity)||
       !lines.every((row,i)=>row.number===offset+i&&typeof row.text==='string'&&!row.text.includes('\n')))return
    const id=slot(p),old=proofs.get(id)
    if(!preview)history.observe(p,id,text,result.meta,undefined,historical)
    const proof=old?.stamp===p.stamp&&old.total===totalLines&&old.reader===p.reader&&old.review===p.review?{...old}:
      {owner:p.owner,reader:p.reader,review:p.review,stamp:p.stamp,total:totalLines,parts:[],longest:0}
    if(p.main){
      proof.path=key(p)
      proof.targetKey=observed.get(exec).target.targetKey
    }
    addWindow(proof,{offset,lines})
    if(preview)return proof
    proofs.delete(id)
    proofs.set(id,proof)
    if(proofs.size>256)proofs.delete(proofs.keys().next().value)
    return proof
  }
  async function requireFull(p,exec,previous,base){
    const proof=proofs.get(slot(p))
    need(proof?.stamp===previous&&proof.reader===p.reader,incomplete)
    need(fullCoverage(proof),incomplete)
    need(canRead(p,exec),reread)
    if(base?.stamp===previous){
      need(await matches(proof,[base.text]),incomplete)
      return base.text
    }
    // Always verify a leader's current bytes independently of the cached
    // comparison point. Stream once on a whole-file attempt.
    const fs=service(ctx),signal=exec.signal,version=p.stamp.split('\0')[1]
    need(previous===p.stamp&&fs?.streamText,reread)
    const target=await fs.resolve(p.original,{signal})
    if(p.main)need(target.targetKey===proof.targetKey,reread)
    need(sameLocal(fs.processPath(target),p.target)&&(await fs.stat(target,signal))?.version===version,reread)
    const matcher=rowMatcher(proof)
    let text=''
    for await(const chunk of await fs.streamText(target,signal)){
      need(matcher.add(chunk),incomplete)
      if(text!==undefined)text=text.length+chunk.length<=2*limit?text+chunk:undefined
    }
    need(matcher.complete(),incomplete)
    need((await fs.stat(target,signal))?.version===version&&canRead(p,exec),reread)
    return text
  }
  async function beforeRead(p,exec){
    // A slow native reader may return after another host has replaced
    // the file. Pin its bytes in the existing read budget. Do not take a
    // write lock, create files, or grant permission from this preview.
    if(p.shared&&network(p.target)&&eligible(p)&&canRead(p,exec)){
      try{return await read(p,exec)}catch{/* A preview is never mandatory. */}
    }
  }
  async function capture(p,exec,result,latest,preview){
    if(p.main&&!network(p.target)||!eligible(p)||result.isError||!witnessed(p,exec))return
    const snap=preview?.version===witnessed(p,exec)?preview:await read(p,exec)
    const id=slot(p),now=latest()
    if(snap.version!==p.stamp.split('\0')[1]||snap.version!==witnessed(p,exec)||
      !now||slot(now)!==id||exec.signal.aborted||!canRead(p,exec))return
    const stale=now.stamp!==p.stamp
    if(stale&&(!network(p.target)||!now.shared||now.reader!==p.reader))return
    const path=key(p),head=heads.get(path)
    // Each reader still proves its own successful native observation and
    // access. Never reuse bytes across a gap, provider change or disagreement.
    const same=head?.stamp===p.stamp&&(!head.body||
      head.body.targetKey===snap.target.targetKey&&head.body.text===snap.text)
    const epoch=same?head.epoch:Symbol()
    const body=same&&head.body||{path,targetKey:snap.target.targetKey,text:snap.text,digest:snap.digest,slots:new Set()}
    const previous=snapshots.get(id),versions=starts.get(p.session)||new Map()
    // An external replacement can be corrected after a fresh authorized
    // read if the old head never advanced through a witnessed team write.
    const external=!same&&previous&&previous.stamp===versions.get(id)&&
      head?.stamp===previous.stamp&&head.epoch===previous.epoch&&previous.stamp!==p.stamp
    if(p.session){
      const first=external?p.stamp:versions.get(id)??p.stamp
      versions.delete(id)
      versions.set(id,first)
      if(versions.size>512)versions.delete(versions.keys().next().value)
      starts.set(p.session,versions)
    }
    // Capturing newer bytes must not erase the earlier draft's baseline.
    // Keep just one extra reference under the same slot and byte budgets.
    let origin
    if(previous?.epoch===epoch&&previous.body.targetKey===body.targetKey){
      origin=previous.origin
      if(previous.stamp===versions.get(id)&&previous.stamp!==p.stamp)origin=previous.body
      // A peer can explicitly undo an earlier change. If that intermediate
      // draft could be replayed as a new edit, one baseline no longer proves
      // preservation. Require an explicit edit instead of guessing intent.
      if(previous.origin&&previous.stamp!==p.stamp&&
        mergeText(previous.origin.text,previous.text,body.text).text!==body.text)origin=undefined
    }
    drop(id)
    if(origin)retain(id,origin)
    retain(id,body)
    if(!stale)mark(path,p.stamp,epoch,body)
    // A rejected draft on an externally replaced scalar can be corrected
    // after a new native read. Keep only a bounded comparison token. A
    // partial document or an earlier value is never a correction.
    const rejected=external&&previous.invalid&&/^[\w.-]{1,256}$/.test(previous.text)?previous.text:undefined
    snapshots.set(id,{owner:p.owner,version:snap.version,target:snap.target,text:body.text,body,origin,epoch,stamp:p.stamp,rejected})
    trim()
    return body.text
  }
  // Ordinary leader reads keep just their own row digests. Only a witnessed
  // peer commit can supply the old bytes, under the existing cache limits.
  // Verify those digests at write time before using the body for comparison.
  function retainLeaderBases(p,before){
    if(before.stamp!==p.stamp&&!p.merge)return
    const path=key(p)
    let body
    for(const [id,proof] of proofs){
      if(proof.path!==path||proof.stamp!==p.stamp||!fullCoverage(proof))continue
      const saved=snapshots.get(id)
      if(saved&&(saved.stamp===p.stamp||saved.epoch!==before.epoch||saved.body.targetKey!==proof.targetKey))continue
      if(!body){
        const current=p.merge?.current
        body=before.stamp===p.stamp?before.body:
          {path,targetKey:current.target.targetKey,text:current.text,slots:new Set()}
      }
      if(!proof.targetKey||proof.targetKey!==body.targetKey)continue
      // A leader may refresh between two peer commits. Rebase against
      // that latest read, but still protect changes since the first one.
      // Share the two endpoints under the existing byte and slot limits.
      const origin=saved?.origin??saved?.body,firstProof=saved?.firstProof??proof
      drop(id)
      if(origin)retain(id,origin)
      retain(id,body)
      snapshots.set(id,{owner:proof.owner,stamp:p.stamp,epoch:before.epoch,body,origin,firstProof})
    }
    if(body)trim()
  }
  // A plain leader read stays cheap. Materialize its base only at write
  // time, while holding the file reservation. A changed version can use
  // only bytes retained at a witnessed commit and matching its own rows.
  async function leaderBase(p,exec,id,previous,saved){
    const proof=proofs.get(id)
    if(!eligible(p)||!proof||proof.stamp!==previous||!canRead(p,exec))return
    if(previous!==p.stamp){
      need(saved?.stamp===previous&&proof.targetKey===saved.body.targetKey&&fullCoverage(proof)&&
        await matches(proof,[saved.body.text]),reread)
      return {...saved,text:saved.body.text,version:previous.split('\0')[1],target:{targetKey:proof.targetKey}}
    }
    // Keep the streaming whole-file proof. An edit needs bytes only when
    // the read grant still holds and the file can participate in a merge.
    const snap=exec.name==='write'?
      {text:await requireFull(p,exec,previous),version:previous.split('\0')[1],target:{targetKey:proof.targetKey}}:
      await read(p,exec)
    need(snap.version===previous.split('\0')[1]&&snap.target.targetKey===proof.targetKey,reread)
    const path=key(p),head=heads.get(path)
    const same=head?.stamp===previous&&(!head.body||
      head.body.text===snap.text&&head.body.targetKey===proof.targetKey)
    const epoch=same?head.epoch:Symbol()
    const body=same&&head.body||{path,targetKey:proof.targetKey,text:snap.text,digest:snap.digest,slots:new Set()}
    mark(path,previous,epoch,same?head.body:undefined)
    return {...snap,body,epoch,stamp:previous}
  }
  async function verifyLeader(p,exec){
    if(!p.livePeers||!p.leaderBase||!p.authorized()||!canRead(p,exec))return
    const snap=await read(p,exec)
    if(snap.version===witnessed(p,exec)&&snap.target.targetKey===p.leaderBase.target.targetKey)
      p.confirmedLeader=snap
  }
  function record(p,exec,post){
    // An equal peer result is a verified no-op, never a new file version.
    if(p.merge?.unchanged)return false
    const id=slot(p),before=p.main?p.leaderBase:snapshots.get(id)
    proofs.delete(id)
    drop(id)
    if(!post||!p.guarded||p.owner!==post.owner||p.reader!==post.reader||
       p.target!==post.target||p.mergeDomain!==post.mergeDomain||!post.shared||
       witnessed(post,exec)!==post.stamp.split('\0')[1]){
      history.record(p,exec)
      return
    }
    history.record(p,exec,post)
    starts.get(p.session)?.delete(id)
    // A native, version-guarded correction can resolve a rejected write even
    // for a new, empty or large file. Never use it as a merge base.
    if(!eligible(post)||!before)return !p.merge
    const head=heads.get(key(p))
    // Never bridge an unobserved gap, a write outside the shared domain, or a
    // missing receipt. A new successful read establishes a fresh epoch.
    const continuous=before&&head?.stamp===p.stamp&&head.epoch===before.epoch
    if(continuous){
      retainLeaderBases(p,before)
      mark(key(p),post.stamp,head.epoch)
      try{
        const prior=p.merge?.current.text??before.text
        const text=p.merge?.text??(exec.name==='write'?exec.arguments.content:literal(prior,exec.arguments))
        const compare=exec.name==='write'?mergeRefreshed:mergeText
        const preserved=!!p.merge||!!before.origin&&compare(before.origin.text,text,prior).text===text
        p.continuity={prior,text,preserved}
      }catch{/* Nonliteral edits do not prove preservation. */}
    }
    // Another writer can commit between a conflict readback and its correction.
    // A successful, witnessed rebase on that exact read is a correction too.
    return p.merge?continuous&&before.version===p.merge.version:before?.stamp===p.stamp
  }
  // Materialize independent changes before competing for the project file.
  // This is a scratch copy only. The complete read proof, domain, permissions
  // and native version are always checked again by prepare() and apply().
  function draft(p,exec,previous){
    if(!eligible(p)||!canRead(p,exec))return
    const id=slot(p),base=snapshots.get(id)
    if(!base||base.invalid||base.stamp!==previous)return
    const write=exec.name==='write'
    const proof=proofs.get(id)
    if(write&&(starts.get(p.session)?.get(id)!==previous||proof?.stamp!==previous||!fullCoverage(proof)))return
    const copy={shared:true}
    try{propose(copy,base.text,write?exec.arguments.content:literal(base.text,exec.arguments))}catch{return}
    return copy.proposal
  }
  async function prepare(p,exec,previous,cacheRecord=false){
    need(sameLocal(p.original,p.target),reread)
    if(p.stamp.split('\0')[1]==='-'){
      need(exec.name==='write',reread)
      propose(p,null,exec.arguments.content)
      return
    }
    need(lstatSync(p.target).nlink===1,reread)
    need(previous!==undefined,'请先用 read 读取要修改的现有文件，避免覆盖其他成员的修改。')
    // Only a registered, non-deliverable cache can begin a new generation.
    // Retain the full-read proof and require the exact unrebased base.
    if(cacheRecord)need(previous===p.stamp,reread)
    const id=slot(p),saved=snapshots.get(id)
    const edit=exec.name==='edit',args=exec.arguments
    if(p.main&&!cacheRecord)p.leaderBase=await leaderBase(p,exec,id,previous,saved)
    const head=heads.get(key(p))
    let local=args.content,prior,base=p.main?p.leaderBase:saved
    if(!edit){
      prior=p.main&&base?base.text:await requireFull(p,exec,previous,base)
      const first=p.main?saved?.firstProof?.stamp:starts.get(p.session)?.get(id)
      if(!cacheRecord&&first&&first!==previous&&snapshotFile(p)){
        if(p.main){
          const targetKey=proofs.get(id)?.targetKey
          const origin=saved.origin??saved.body
          need(targetKey===origin.targetKey&&await matches(saved.firstProof,[origin.text]),superseded)
          base={origin,epoch:saved.epoch,text:prior,stamp:previous,version:previous.split('\0')[1],target:{targetKey}}
        }
        need(base?.origin&&base.stamp===previous&&head?.stamp===p.stamp&&head.epoch===base.epoch,superseded)
        const compare=previous===p.stamp?mergeRefreshed:mergeText
        const checked=compare(base.origin.text,local,base.text)
        need(checked.ok,superseded+' '+(checked.reason||''))
        need(checked.text!==base.text||local===base.text,superseded)
        local=checked.text
      }
    }
    if(previous===p.stamp&&(edit||local===args.content)){
      if(edit&&base?.stamp===previous){
        prior=base.text
        try{local=literal(prior,args)}catch{/* Unknown native edit. */}
      }
      const corrected=!!base?.rejected&&/^[\w.-]{1,256}$/.test(prior)&&/^[\w.-]{1,256}$/.test(local)&&
        !local.includes(base.rejected)&&local!==prior
      need(history.prepare(p,id,exec,prior,local,corrected,cacheRecord),superseded)
      propose(p,prior,local)
      return
    }
    need(snapshotFile(p),reread)
    need(base&&!base.invalid&&base.stamp===previous,reread)
    const remote=p.lease&&previous!==p.stamp
    if(remote){
      // A different machine has no entry in our local journal. Prove
      // this reader's exact base before comparing a fresh authorized copy.
      p.lease.check()
      const proof=proofs.get(id)
      need(proof?.reader===p.reader&&proof.stamp===previous&&fullCoverage(proof)&&
        await matches(proof,[base.text]),reread)
    }else need(head?.stamp===p.stamp&&head.epoch===base.epoch,reread)
    const current=await read(p,exec)
    need(current.version===p.stamp.split('\0')[1]&&base.target.targetKey===current.target.targetKey&&
      (previous===p.stamp?base.text===current.text:base.version!==current.version),reread)
    if(edit)local=literal(base.text,args)
    const result=mergeText(base.text,local,current.text)
    need(result.ok,conflict+' '+(result.reason||''))
    // Two independent readers may request the exact same transition. A
    // matching substring is insufficient: require the full resulting file
    // and the original witnessed version, with no synthesized extra edits.
    if(base.version!==current.version&&base.text!==local&&local===current.text&&
      (edit||args.content===local)){
      p.merge={current,text:local,version:base.version,unchanged:true}
      return
    }
    if(edit)need(result.text===literal(current.text,args),conflict)
    if(remote){
      p.lease.check()
      history.observe(p,id,current.text,undefined,base)
      mark(key(p),p.stamp,base.epoch)
    }
    need(history.prepare(p,id,exec,current.text,result.text),superseded)
    propose(p,base.text,local,result.text)
    if(p.main){
      const check=await validateMergedTextAsync(p.target,result.text,base.text)
      need(check.ok,check.reason+' 本次未写入，请核对后交给负责人。')
    }else need(p.proposal,'合并后的文本超过校验限制，请先核对文件。')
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
      need(agrees(actual,expected(exec.name,snap.version)),reread)
      exec.signal.throwIfAborted()
      return await next()
    }finally{intents.delete(exec)}
  }
  async function original(p,exec,next){
    const version=p.stamp.split('\0')[1]
    need(p.shared&&sameLocal(p.original,p.target),reread)
    const target=await service(ctx).resolve(p.original,{signal:exec.signal})
    need(sameLocal(fs.processPath(target),p.target),reread)
    return guarded(exec,{version,target},next)
  }
  async function apply(p,exec,next,latest){
    if(p.merge.unchanged){
      const {current,version}=p.merge
      const edit=exec.name==='edit'
      const prior=await ctx.waterfall(edit?'fs/edit-intent':'fs/write-intent',current.target,exec,()=>undefined)
      need(prior===undefined||agrees(prior,expected(exec.name,version)),reread)
      const snap=await read(p,exec,current)
      need(snap.version===current.version&&snap.text===current.text&&latest()?.stamp===p.stamp,reread)
      exec.signal.throwIfAborted()
      p.verifiedEqual=p.stamp
      return {isError:false,value:{path:p.target,before:snap.text,after:snap.text,...edit?{}:{operation:'update'}}}
    }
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
    const snap=await read(p,exec,current)
    need(snap.version===current.version&&snap.text===current.text&&latest()?.stamp===p.stamp,reread)
    const prior=await ctx.waterfall('fs/write-intent',snap.target,exec,()=>undefined)
    if(prior!==undefined){
      need(prior?.kind==='replaceIfVersion'&&prior.version===version,reread)
      exec.signal.throwIfAborted()
      if(version!==snap.version)ctx.emit('fs/observed',snap.target,{kind:'present',version:snap.version},exec)
    }
    need(latest()?.stamp===p.stamp,reread)
    const result=await guarded(exec,snap,next)
    if(result.isError)return result
    if(exec!==p.exec)observed.set(p.exec,observed.get(exec))
    return result
  }
  function forget(run){
    history.forget(run)
    for(const [id,item] of snapshots)if(item.owner===run)drop(id)
    for(const [id,item] of proofs)if(item.owner===run)proofs.delete(id)
  }
  // A granted edit alone never authorizes a pre-image read. Only reuse the
  // version observed through DSH for this run (including a verified rebase).
  function evidence(p,exec,prior){
    if(!p.root||p.main||resolve(p.root,p.observed)!==p.target||!sameLocal(p.original,p.target))return false
    if(prior){
      // Large-file reads keep only row digests, never a merge snapshot.
      const proof=proofs.get(slot(p))
      const snap=snapshots.get(slot(p))
      return p.stamp.split('\0')[1]==='-'||!snap?.invalid&&snap?.stamp===p.stamp||
        proof?.stamp===p.stamp&&proof.reader===p.reader||
        !!p.merge&&p.merge.current.version===p.stamp.split('\0')[1]
    }
    const version=witnessed(p,exec)
    return !!version&&version===p.stamp.split('\0')[1]
  }
  return {beforeRead,capture,cover,witnessed,record,draft,prepare,apply,child,eligible,verifyLeader,forget,original,evidence,reserve:history.reserve,invalidate(p){
    proofs.delete(slot(p))
    // A refusal revokes the read. Retain its bytes solely as a comparison
    // point if the same reader later supplies a new authorized observation.
    const base=snapshots.get(slot(p))
    if(base&&base.stamp!==p.stamp)base.invalid=true
    else drop(slot(p))
  }}
}
