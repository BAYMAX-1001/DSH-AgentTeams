import {createHash,randomUUID} from 'node:crypto'
import {resolve,normalize} from 'node:path'
import {checkpoint} from './compaction-context.js'
import {inspection} from './command-writes.js'
import {need,Notice} from './notice.js'
import {reserveOperation,confirmOperation,trackOperation} from './poll-version.js'

const command=/^(?:pwsh|bash|powershell|cmd|exec|shell|run_command)$/i
const changes=new Set(['write','edit','apply_patch','run_code','group_send','group_reply','terminal_send'])
const done='该操作已有成功回执，压缩后已拦截重复执行。请核对已有结果。'
const fileDone='本轮相同文件操作已有成功回执，已拦截重复执行。请用 read 核对当前文件，只补齐仍缺失的修改。'
const filePending='本轮相同文件操作正在等待或执行，已拦截重复执行。请等待原操作返回后核对。'
const fileExpired='文件操作所属的会话、分工或请求已变化，本次未写入。请重新核对。'
const uncertain='该操作已发起但结果未确认，禁止自动重放。请核对原始回执及当前状态。'
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
export const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?
  Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])])):value

// Match the existing serialized key byte-for-byte without allocating a
// second megabyte-sized UTF-16 draft for every queued writer.
function writeDigest(args){
  const digest=createHash('sha256').update('["write",{"content":"')
  const {content,...rest}=args
  for(let from=0;from<content.length;){
    let end=Math.min(content.length,from+32768)
    if(end<content.length&&/[\uD800-\uDBFF]/u.test(content[end-1]))end--
    digest.update(JSON.stringify(content.slice(from,end)).slice(1,-1))
    from=end
  }
  return digest.update('",'+JSON.stringify(stable(rest)).slice(1)+']').digest('hex')
}
function operation(name,args,cwd,legacy=false){
  if(command.test(name)&&typeof args.command==='string')
    return hash([name,args.command.trim(),args.cwd??args.workdir??cwd])
  if((name==='write'||name==='edit')&&typeof args.file_path==='string'){
    const file=typeof cwd==='string'?resolve(cwd,args.file_path):normalize(args.file_path)
    args={...args,file_path:!legacy&&process.platform==='win32'?file.toLowerCase():file}
    if(!legacy&&name==='edit'&&args.replace_all===false)delete args.replace_all
    if(name==='write'&&typeof args.content==='string'&&args.content.length>=65536&&
      Object.keys(args).sort()[0]==='content')return writeDigest(args)
  }
  return hash([name,stable(args)])
}

function currentInput(session){
  const events=session?.snapshotEvents?.()||[]
  let compacted=false
  for(let i=events.length-1;i>=0;i--){
    const e=events[i]
    if(e.type==='turn/start'||e.type==='turn/end'||e.type==='session/end-seed'&&e.data?.inherited)break
    if(e.type==='user/message'&&e.data?.source?.kind==='user')return {compacted,input:e.data,anchor:e.seq}
    if(checkpoint(e))compacted=true
  }
}
function keyOf(link,exec){
  const session=exec.agent?.session
  if(!session||link?.denied||!(link?.workspace?.kind==='team'&&link.scope==='ws-team'||link?.project?.kind==='team'&&link.run))return
  const current=currentInput(session)
  if(!current)return
  const {input,compacted}=current
  const key=link.run?input.source.rpcId:input.id
  if(!key)return
  const scope=hash([session.id,link.workspace?.bindingId||link.project?.bindingId,link.owner,link.agent,link.run,key])
  const op=operation(exec.name,exec.arguments,session.header?.cwd)
  const file=!exec.host&&!exec.parent?.host&&(exec.name==='edit'||exec.name==='write')&&typeof exec.arguments.file_path==='string'
  return {scope,op,compacted,file,sid:session.id,anchor:current.anchor}
}

// Check again at dispatch, after approvals. Only calls reaching actual tool
// execution reserve an operation. Confirmation requires the same live receipt.
// A process exit after reservation leaves an unknown outcome, never a grant.
export function actionGuard(db,rebaseOf){
  const admitted=new WeakMap(),executing=new WeakMap()
  const tracked=new WeakMap(),pending=new WeakMap()
  const existing=({scope,op})=>db.get('SELECT confirmed FROM compact_actions WHERE scope=? AND operation=?',scope,op)
  const denial=(row,key)=>row&&(row.confirmed?(key.compacted?done:fileDone):uncertain)
  // Queueing and approval are not executions. An equivalent submit in this
  // window must not join the writer wait graph behind its own owner. Only
  // the dispatched call can create a durable receipt.
  function release(exec){
    const key=admitted.get(exec)
    if(!key?.pending)return
    const session=exec.agent.session,calls=pending.get(session)
    if(calls?.get(key.pending)===exec){
      calls.delete(key.pending)
      if(!calls.size)pending.delete(session)
    }
  }
  return {
    // Retire only closed turns of this exact branch. Nothing is pruned
    // during a replacement or restart of an open turn. Never age out a
    // receipt while a repeated operation could still share its anchor.
    closed(session,event){
      pending.delete(session)
      if(!session?.id||!Number.isSafeInteger(event.seq))return
      const sid=hash(session.id)
      const cleanup=()=>{
        const scopes=db.all('SELECT scope FROM compact_scopes WHERE session=? AND anchor<?',sid,event.seq)
        for(const row of scopes)db.sql('DELETE FROM compact_actions WHERE scope=?',row.scope)
        if(scopes.length)db.sql('DELETE FROM compact_scopes WHERE session=? AND anchor<?',sid,event.seq)
      }
      if(db.db.isTransaction)cleanup()
      else if(db.get('SELECT 1 FROM compact_scopes WHERE session=? LIMIT 1',sid))db.tx(cleanup)
      tracked.delete(session)
    },
    check(link,exec,preparing=false){
      if(!exec.callId||!exec.arguments||!changes.has(exec.name)&&
        (!command.test(exec.name)||inspection(exec.arguments.command,exec.name)))return
      const key=keyOf(link,exec),prior=admitted.get(exec)
      if(prior?.pending){
        if(!key?.file||prior.scope!==key.scope||prior.op!==key.op||
          pending.get(exec.agent.session)?.get(prior.pending)!==exec)return fileExpired
        key.pending=prior.pending
      }
      if(!key)return
      admitted.set(exec,key)
      if(!key.compacted&&!key.file)return
      const session=exec.agent.session,id=key.file&&key.scope+key.op
      const calls=key.file&&pending.get(session)
      const active=calls&&calls.get(id)
      if(active&&active!==exec&&!active.signal?.aborted){
        // The verified merge can be byte-identical to the caller's supplied
        // draft. Its DSH child still runs native authorization and guards,
        // but the matching parent's receipt already fences this one write.
        if(exec.name==='write'&&executing.has(active)&&rebaseOf?.(exec,active)){
          admitted.delete(exec)
          return
        }
        return filePending
      }
      let row=existing(key)
      if(!row&&key.compacted&&(exec.name==='edit'||exec.name==='write')){
        // An in-flight pre-upgrade turn may still have its original path
        // spelling and explicit defaults in the idempotency ledger.
        const legacy=operation(exec.name,exec.arguments,exec.agent.session.header?.cwd,true)
        if(legacy!==key.op)row=existing({scope:key.scope,op:legacy})
      }
      if(row)return denial(row,key)
      if(preparing&&key.file){
        key.pending=id
        if(calls)calls.set(id,exec)
        else pending.set(session,new Map([[id,exec]]))
      }
    },
    execute(exec,next){
      const key=admitted.get(exec)
      if(!key)return next()
      const session=exec.agent.session
      if(key.pending&&pending.get(session)?.get(key.pending)!==exec)throw new Notice(fileExpired)
      if(Number.isSafeInteger(key.anchor)&&tracked.get(session)!==key.scope){
        db.sql(trackOperation,hash(key.sid),key.scope,key.anchor)
        if(!db.db.isTransaction)tracked.set(session,key.scope)
      }
      const receipt=randomUUID()
      const saved=db.sql(reserveOperation,key.scope,key.op,receipt,Number(key.compacted||key.file))
      if(!saved.changes)throw new Notice(denial(existing(key),key)||uncertain)
      executing.set(exec,{...key,receipt})
      return next()
    },
    finish(exec,result,unsent=false){
      release(exec)
      const key=executing.get(exec)
      if(!key)return
      executing.delete(exec)
      if(result?.isError===false)db.sql(confirmOperation,key.scope,key.op,key.receipt)
      else if(unsent&&key.file&&result?.isError===true)
        db.sql('DELETE FROM compact_actions WHERE scope=? AND operation=? AND receipt=? AND confirmed=0',
          key.scope,key.op,key.receipt)
    }
  }
}

// Tool ids change when a model regenerates a call. Compare the current
// human anchor, parent, recipient and actual assignment, never the summary.
// Preserve code, numbers and punctuation inside the task.
export const normalizeTask=value=>String(value).trim().replace(/[\u200B\uFEFF]/gu,'')
  .replace(/\s+/gu,' ').replace(/^(?:请|麻烦)(?:你)?(?:帮我|帮忙)?\s*/u,'')
  .replace(/[。！!；]+$/u,'').replace(/^\*\*(.+)\*\*$/u,'$1')
  .replace(/(?<=\p{Script=Han}) (?=\p{Script=Han})/gu,'').trim()
export function preventRedispatch(group,session,from,tasks,sensitive=false){
  const live=currentInput(session)
  if(!live||!live.compacted&&!sensitive)return
  if(!from.parent&&'u:'+live.input.id!==from.anchor)return
  const prior=group.db.all(`SELECT s.member,s.run,s.thread FROM group_jobs g
    JOIN team_session_runs s ON s.run=g.run AND s.session=g.session AND s.team=?
    LEFT JOIN group_dispatches d ON d.run=g.run
    WHERE g.session=? AND g.anchor=? AND g.parent IS ? AND g.sender=?
    AND (g.parent IS NOT NULL OR d.binding=?)`,
    from.snap.id,from.sid,from.anchor,from.parent??null,from.actor.id,from.binding)
  const seen=new Set()
  for(const row of prior){
    const input=group.review.input(row)
    if(input?.text)seen.add(JSON.stringify([row.member,normalizeTask(input.text)]))
  }
  for(const t of tasks){
    if(t.old)continue
    const key=JSON.stringify([t.member.id,normalizeTask(t.text)])
    need(!seen.has(key),'本次请求已提交相同分工。'+(live.compacted?'压缩后':'')+'请核对现有进度，如需返工请从原任务处理。')
    seen.add(key)
  }
}
