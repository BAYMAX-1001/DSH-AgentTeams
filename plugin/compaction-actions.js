import {createHash,randomUUID} from 'node:crypto'
import {resolve,normalize} from 'node:path'
import {checkpoint} from './compaction-context.js'
import {inspection} from './command-writes.js'
import {need,Notice} from './notice.js'
import {reserveOperation,confirmOperation} from './poll-version.js'

const command=/^(?:pwsh|bash|powershell|cmd|exec|shell|run_command)$/i
const changes=new Set(['write','edit','apply_patch','run_code','group_send','group_reply','terminal_send'])
const done='该操作已有成功回执，压缩后已拦截重复执行。请核对已有结果。'
const uncertain='该操作已发起但结果未确认，禁止自动重放。请核对原始回执及当前状态。'
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?
  Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])])):value

function operation(name,args,cwd){
  if(command.test(name)&&typeof args.command==='string')
    return hash([name,args.command.trim(),args.cwd??args.workdir??cwd])
  if((name==='write'||name==='edit')&&typeof args.file_path==='string'){
    const file=typeof cwd==='string'?resolve(cwd,args.file_path):normalize(args.file_path)
    args={...args,file_path:file}
  }
  return hash([name,stable(args)])
}

function currentInput(session){
  const events=session?.snapshotEvents?.()||[]
  for(let i=events.length-1;i>=0;i--){
    const e=events[i]
    if(e.type==='turn/start'||e.type==='turn/end'||e.type==='session/end-seed'&&e.data?.inherited)break
    if(e.type==='user/message'&&e.data?.source?.kind==='user')return {events,i,input:e.data}
  }
}
function keyOf(link,exec){
  const session=exec.agent?.session
  if(!session||link?.denied||!(link?.workspace?.kind==='team'&&link.scope==='ws-team'||link?.project?.kind==='team'&&link.run))return
  const current=currentInput(session)
  if(!current)return
  const {input,events,i}=current
  const key=link.run?input.source.rpcId:input.id
  if(!key)return
  const scope=hash([session.id,link.workspace?.bindingId||link.project?.bindingId,link.owner,link.agent,link.run,key])
  const op=operation(exec.name,exec.arguments,session.header?.cwd)
  return {scope,op,compacted:events.findLastIndex(checkpoint)>i}
}

// Check again at dispatch, after approvals. Only calls reaching actual tool
// execution reserve an operation. Confirmation requires the same live receipt.
// A process exit after reservation leaves an unknown outcome, never a grant.
export function actionGuard(db){
  const admitted=new WeakMap(),executing=new WeakMap()
  const existing=({scope,op})=>db.get('SELECT confirmed FROM compact_actions WHERE scope=? AND operation=?',scope,op)
  const denial=row=>row&&(row.confirmed?done:uncertain)
  return {
    check(link,exec){
      if(!exec.callId||!exec.arguments||!changes.has(exec.name)&&
        (!command.test(exec.name)||inspection(exec.arguments.command)))return
      const key=keyOf(link,exec)
      if(!key)return
      admitted.set(exec,key)
      if(key.compacted)return denial(existing(key))
    },
    execute(exec,next){
      const key=admitted.get(exec)
      if(!key)return next()
      const receipt=randomUUID()
      const saved=db.sql(reserveOperation,key.scope,key.op,receipt,Number(key.compacted))
      if(!saved.changes)throw new Notice(denial(existing(key))||uncertain)
      executing.set(exec,{...key,receipt})
      return next()
    },
    finish(exec,result){
      const key=executing.get(exec)
      if(!key)return
      executing.delete(exec)
      if(result?.isError===false)db.sql(confirmOperation,key.scope,key.op,key.receipt)
    }
  }
}

// Tool ids change when a model regenerates a call. Compare the current
// human anchor, parent, recipient and actual assignment, never the summary.
// Preserve code, numbers and punctuation inside the task.
const normalizeTask=value=>String(value).trim().replace(/[\u200B\uFEFF]/gu,'')
  .replace(/\s+/gu,' ').replace(/^(?:请你|请|麻烦你|麻烦)\s*/u,'').replace(/[。！!]+$/u,'').trim()
export function preventRedispatch(group,session,from,tasks){
  const live=currentInput(session)
  if(!live||live.events.findLastIndex(checkpoint)<=live.i)return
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
    need(!seen.has(key),'本次请求已提交相同分工。压缩后请核对现有进度，如需返工请从原任务处理。')
    seen.add(key)
  }
}
