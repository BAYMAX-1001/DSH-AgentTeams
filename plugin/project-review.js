import {markHold} from './review-routing.js'
import {randomUUID} from 'node:crypto'
import {field,need} from './store.js'
import {hostVersion} from './ui-check.js'
import {efficiencyHints} from './workspace-efficiency.js'
import {reviewComparison} from './review-comparison.js'
import {readRepeats} from './read-proof.js'
import {reviewSamples,safeSample,segments} from './review-stats.js'
import {efficiencyMode,executionMetrics,resultText,reviewEfficiency,safeEfficiency,workIntervals} from './review-efficiency.js'
import manifest from './package.json' with {type:'json'}

// Read-only projections. No second ledger, model request or task mutation.
// Never infer ownership from time proximity, a name, or the prompt's wording.
const count=n=>Number.isSafeInteger(n)&&n>=0
const duration=(start,end)=>count(start)&&count(end)&&end>=start?end-start:null
const active=new Set(['running','queued','recovering','approval'])
const context=new Set(['runtime-context','time-context','skill-catalog'])
const sum=items=>items.reduce((a,b)=>a+b,0)
const states=['approval','paused','attention','stopped','running','summary','summaryFailed','done','unknown']
const kinds=['leader','dispatch','mention','plan']
const valid=r=>r?.kind==='team'&&r.active&&!r.denied&&!r.pending&&!r.archived
const unavailable='原团队会话已变更或不可访问，请刷新会话列表。'

const closures=['accepted','automatic','reopened','review']
const amount=n=>Number.isFinite(n)&&n>=0
// Preserve every metered amount. Only missing prices can be filled in, using
// the same input (including cache) and output convention as policy.charge.
function costOf(b){
  if(amount(b.fee))return {fee:b.fee}
  if(b.fee!=null||!count(b.input)||!count(b.output)||b.input+b.output!==b.tokens)return {fee:null}
  if(!amount(b.inRate)||!amount(b.outRate)||!(b.inRate||b.outRate))return {fee:null,unpriced:true}
  const fee=(b.input*b.inRate+b.output*b.outRate)/1e6
  return amount(fee)?{fee,estimated:true}:{fee:null}
}
function costTotal(parts){
  const fee=parts.length&&parts.every(s=>amount(s.fee))?sum(parts.map(s=>s.fee)):null
  return {fee:amount(fee)?fee:null,estimated:amount(fee)&&parts.some(s=>s.estimated),
    unpriced:parts.some(s=>s.unpriced)}
}
function usage(d){
  return d?.usage??(Array.isArray(d?.stream)?d.stream.findLast(r=>r?.chunk?.type==='usage')?.chunk.usage:null)
}
function breakdown(calls){
  const out={}
  for(const k of ['input','output','cacheRead','cacheWrite']){
    out[k]=calls.length&&calls.every(c=>count(c[k]))?sum(calls.map(c=>c[k])):null
  }
  return out
}
function sample(d){
  const u=usage(d)
  const parts=[u?.inputTokens,u?.outputTokens,u?.cacheReadTokens??0,u?.cacheWriteTokens??0]
  const tokens=parts.every(count)?sum(parts):u?.totalTokens
  return count(tokens)?tokens:null
}

// A settlement replaces an attempt on the same step. A model retry is
// separately billed. A receipt starts a different span even in the same turn.
function mainSpans(events,rows,receipts,meter){
  let row,summary=false,last,unassigned=0
  for(const e of events){
    const d=e.data||{}
    if(e.type==='turn/start'||e.type==='turn/end'){row=null;last=null;continue}
    if(e.type==='user/message'){
      const kind=d.source?.kind
      if(context.has(kind))continue
      last=null
      summary=kind==='agentteams-group-result'
      const key=summary?receipts.get(d.id):kind==='user'?'u:'+d.id:null
      row=key&&rows.get(key)
      if(row&&summary){
        row.summaryEnd=null
        if(d.source.summaryOnly===true)row.corrected=true
      }
      continue
    }
    if(e.type==='llm/retry-started'){
      if(row)row.retries++
      last=null
      continue
    }
    if(!['assistant/message','assistant/attempt'].includes(e.type))continue
    const same=last&&d.turn!=null&&d.step!=null&&last.turn===d.turn&&last.step===d.step
    if(!same){
      last={turn:d.turn,step:d.step,summary,tokens:null,fee:null}
      if(row)row.main.push(last)
      else unassigned++
    }
    const tokens=sample(d),bill=meter.get(e.seq)
    if(tokens!=null){
      last.tokens=tokens
      const u=usage(d)
      last.output=u.outputTokens
      last.input=count(u.inputTokens)&&count(last.output)&&tokens>=last.output?tokens-last.output:null
      last.cacheRead=u.cacheReadTokens
      last.cacheWrite=u.cacheWriteTokens
      last.fee=null
      last.estimated=last.unpriced=false
      if(bill?.tokens===tokens)Object.assign(last,costOf(bill))
    }
    if(row&&e.type==='assistant/message'&&!d.interrupted&&d.message?.id&&
       !d.message.content?.some(b=>b.type==='tool-call')){
      const m=row.answers.get('a:'+d.message.id)
      if(m?.originKey===row.key||m?.replyTo===row.key){
        if(summary)row.summaryEnd=e.time
        else{
          row.answer=e.time
          row.answerKey=m.key
          if(resultText(m)&&count(e.time)&&e.time>=row.start)row.firstAnswer??=e.time
        }
      }
    }
  }
  return unassigned
}

function finish(r){
  const {key,start,workers,main}=r
  // Historical attempts still contribute cost, never the current verdict.
  const replaced=new Set()
  for(const t of r.plan?.tasks||[]){
    if(t.supersededBy&&t.run)replaced.add(t.run)
    for(const v of t.versions||[])if(v.run&&v.run!==t.run)replaced.add(v.run)
  }
  const latest=workers.filter(p=>!replaced.has(p.run)&&!p.receipt?.nextRun&&!p.execution?.leaderReview?.nextRun)
  const approved=p=>p.quality?p.quality.status==='passed':p.execution?.leaderReview?.action==='accept'
  const failed=p=>p.quality?.status==='failed'||['failed','blocked','interrupted','rejected'].includes(p.status)
  const approval=latest.some(p=>p.status==='approval')
  const paused=latest.some(p=>p.receipt?.state==='paused'||p.execution?.leaderReview?.action==='ask'&&!p.execution.leaderReview.answered)
  const stopped=latest.some(p=>['cancelled','stopped'].includes(p.status)||p.receipt?.state==='stopped'||p.dispatchState==='cancelled')
  const waiting=latest.some(p=>['pending','sent'].includes(p.dispatchState))
  const broken=latest.some(p=>p.dispatchState==='failed')
  const focus=r.plan?.focus
  const reviewDue=focus?.following!=null&&focus.notice!=='已归档'&&focus.ready
  const unfinished=r.plan&&(r.plan.state!=='done'||reviewDue)
  const state=r.plan?.state==='discarded'||r.plan?.held==='本次工作已停止'?'stopped':
    approval?'approval':latest.some(failed)?'attention':stopped?'stopped':
    paused?'paused':latest.some(p=>active.has(p.status))?'running':broken?'summaryFailed':waiting?'summary':
    unfinished?(r.plan.held||r.plan.focus?.ready||r.plan.draft?.length?'paused':'running'):
    latest.length?latest.every(p=>p.status==='done')?'done':'unknown':r.answer?'done':'unknown'
  const kind=r.plan?'plan':workers.some(p=>p.dispatchState)?'dispatch':workers.length?'mention':'leader'
  const reworked=workers.some(p=>p.receipt?.op==='rework'||
    p.execution?.leaderReview?.action==='rework'&&p.execution.leaderReview.nextRun)||
    !!r.plan?.tasks?.some(t=>t.supersededBy)
  const done=state==='done'
  const times=latest.map(p=>p.status==='done'?r.delivered.get(p.run)??p.receipt?.ended:null)
  const workerEnd=times.length&&times.every(count)?Math.max(...times):null
  const end=workers.length?kind==='dispatch'?r.summaryEnd:workerEnd:r.answer
  const first=workers.length?r.firstDelivery:r.answer
  const calls=[...main,...r.member]
  const known=calls.filter(s=>count(s.tokens))
  const partial=calls.length!==known.length||!calls.length||(!main.length&&key.startsWith('u:'))||
    (kind==='dispatch'&&done&&!main.some(s=>s.summary))
  const total=items=>items.some(s=>count(s.tokens))?sum(items.map(s=>s.tokens??0)):null
  // A finished run and a positive acceptance decision are different facts.
  const ack=done&&latest.length?r.delivery:null
  const closure=ack?.closed?ack.automatic?'automatic':count(ack.closedAt)&&ack.closedAt>0?'accepted':null:
    ack?.state==='reopened'?'reopened':ack?'review':null
  const verdict=latest.some(p=>p.quality?.status==='failed')?'failed':
    closure==='accepted'?'passed':closure?'unknown':
    done&&latest.length&&latest.every(p=>approved(p)&&!p.summaryGap)?'passed':'unknown'
  // Never infer a first pass from a later acceptance, automatic closure,
  // retry, ambiguous history or a new version of a plan.
  const changed=ack?.revision>1||replaced.size||workers.some(p=>['retry','reassign'].includes(p.receipt?.op))
  const firstVerdict=reworked||r.corrected||verdict==='failed'?'failed':
    !changed&&verdict==='passed'&&count(first)?'passed':'unknown'
  const costs=costTotal(known)
  const recovered=workers.filter(p=>p.execution?.monitor?.level==='recovered').length
  const alerts=latest.filter(p=>['warning','danger'].includes(p.execution?.monitor?.level)).length
  const resumes=sum(workers.map(p=>p.receipt?.resumes||0))
  const retries=r.retries+sum(workers.map(p=>p.execution?.llmRetry?.started||0))
  const members=new Set(workers.map(p=>p.member))
  const actual=r.plan?'plan':!workers.length?r.answer?'answer':null:
    members.has(undefined)||members.has(null)?null:members.size>1?'collaborate':'single'
  return {key,kind,state,start,verdict,...actual&&{actual},firstVerdict,reworked,answer:workers.length?undefined:r.answerKey,workers:workers.length,resumes,retries,recovered,alerts,
    ...executionMetrics(r,latest),
    elapsedMs:done?duration(start,end):null,firstMs:duration(start,first),
    workerMs:duration(start,workerEnd),summaryMs:duration(workerEnd,r.summaryEnd),
    mainTokens:total(main.filter(s=>!s.summary)),summaryTokens:total(main.filter(s=>s.summary)),
    workerTokens:total(r.member),tokens:total(known),partial,usage:breakdown(calls),
    closure,fee:partial?null:costs.fee,estimated:!partial&&costs.estimated,
    costGap:partial?'usage':costs.fee!=null?null:costs.unpriced?'price':'unmatched'}
}

export function deriveReview(data,events,bills=[],links=[],intervals){
  const cut=events.findLastIndex(e=>e.type==='session/end-seed'&&e.data?.inherited===true)
  const own=events.slice(cut+1)
  const userKeys=new Set(own.filter(e=>e.type==='user/message'&&e.data?.source?.kind==='user').map(e=>'u:'+e.data.id))
  const rows=new Map(),answers=new Map(),delivered=new Map(),threads=new Map(),receipts=new Map()
  const mainBills=new Map(),workerBills=new Map(),replies=new Map()
  for(const b of bills){
    if(b.session===data.sessionId)mainBills.set(b.seq,b)
    else{
      if(!workerBills.has(b.thread))workerBills.set(b.thread,[])
      workerBills.get(b.thread).push(b)
    }
  }
  for(const {message,anchor} of links)if(message)receipts.set(message,anchor)
  for(const m of data.group){
    if(m.deleted)continue
    if(m.key.startsWith('a:'))answers.set(m.key,m)
    if(m.kind==='reply'&&m.run){
      delivered.set(m.run,m.time)
      replies.set(m.key,replies.has(m.key)?null:m)
    }
    const key=m.mine&&userKeys.has(m.key)?m.key:m.mine&&m.kind==='user'&&m.anchor==='r:'+m.run?m.anchor:null
    if(key&&!rows.has(key))rows.set(key,{key,start:m.time,delivery:m.delivery80,main:[],workers:[],member:[],retries:0,answers,delivered,replies,intervals})
  }
  for(const w of data.workflows||[])if(rows.has(w.anchor))rows.get(w.anchor).plan=w
  for(const p of data.projects)threads.set(p.thread,(threads.get(p.thread)||0)+1)
  let orphanRuns=0
  for(const p of data.projects){
    const r=rows.get(p.anchor||'r:'+p.run)
    if(!r){orphanRuns++;continue}
    r.workers.push(p)
    const time=delivered.get(p.run)
    if(count(time))r.firstDelivery=Math.min(time,r.firstDelivery??time)
    const tokens=p.execution?.tokens??p.receipt?.tokens
    const entries=p.thread&&threads.get(p.thread)===1?workerBills.get(p.thread):null
    const matched=count(tokens)&&entries?.length&&sum(entries.map(b=>b.tokens))===tokens
    r.member.push({tokens:count(tokens)?tokens:null,...costTotal(matched?entries.map(costOf):[]),
      ...breakdown(matched?entries:[])})
  }
  const orphanCalls=mainSpans(own,rows,receipts,mainBills)
  return {rows:[...rows.values()].map(finish),orphanCalls,orphanRuns}
}

export function readReview(db,data,events,estimate=false){
  const sid=data.sessionId
  const bills=db.all(`SELECT m.*${estimate?',p.inRate,p.outRate':''} FROM (
    SELECT session,seq,thread,provider,model,tokens,fee,inTok AS input,outTok AS output,cacheRead,cacheWrite
    FROM meter LEFT JOIN meter_cache USING(session,seq) WHERE session=? AND owner=?
    UNION ALL SELECT session,seq,thread,provider,model,tokens,fee,inTok,outTok,cacheRead,cacheWrite
    FROM meter LEFT JOIN meter_cache USING(session,seq) WHERE owner=? AND session<>?
    AND thread IN (SELECT thread FROM team_session_runs WHERE session=? AND team=?)) m
    ${estimate?'LEFT JOIN prices p ON p.provider=m.provider AND p.model=m.model':''}`,
    sid,data.team,data.team,sid,sid,data.team)
  const links=db.all('SELECT message,anchor FROM group_dispatches WHERE session=? AND binding=? '+
    'UNION ALL SELECT r.message,d.anchor FROM group_receipt_rechecks r JOIN group_dispatches d ON d.run=r.run WHERE d.session=? AND d.binding=?',
    sid,data.bindingId,sid,data.bindingId)
  const result=deriveReview(data,events,bills,links,workIntervals(db,data))
  reviewSamples(db,data,result.rows,events.slice(events.findLastIndex(e=>e.type==='session/end-seed'&&e.data?.inherited===true)+1))
  const hints=efficiencyHints(data,readRepeats(db,data))
  for(const row of result.rows){
    if(row.observed)row.mode=efficiencyMode(row)
    const h=hints.get(row.key)
    if(h?.reads||h?.dispatches)row.hints=h
  }
  return result
}

// Explicit export allowlist. No labels, message text, raw timestamps, run,
// workspace or session identifiers, even when old records have extra fields.
export function anonymousReview(report,details=false){
  const rows=report.rows.map(r=>({
    ...safeSample(r),
    ...r.observed===true&&safeEfficiency(r),
    kind:kinds.includes(r.kind)?r.kind:'unknown',state:states.includes(r.state)?r.state:'unknown',
    closure:closures.includes(r.closure)?r.closure:null,estimated:r.estimated===true&&amount(r.fee),
    verdict:['passed','failed'].includes(r.verdict)?r.verdict:'unknown',
    ...Object.fromEntries(['workers','resumes','retries','recovered','alerts','firstMs','workerMs','summaryMs','elapsedMs','mainTokens',
      'workerTokens','summaryTokens','tokens'].map(k=>[k,count(r[k])?r[k]:null])),
    reworked:r.reworked===true,partial:r.partial!==false,fee:Number.isFinite(r.fee)&&r.fee>=0?r.fee:null,
    repeatReads:count(r.hints?.reads)?r.hints.reads:0,repeatDispatches:count(r.hints?.dispatches)?r.hints.dispatches:0
  }))
  const groups=[]
  for(const kind of [...kinds,'unknown']){
    const items=rows.filter(r=>r.kind===kind)
    if(!items.length)continue
    const n=state=>items.filter(r=>r.state===state).length
    const passed=items.filter(r=>r.verdict==='passed').length
    const ended=items.filter(r=>['done','stopped','attention','summaryFailed'].includes(r.state))
    const fees=ended.length&&ended.every(r=>r.fee!=null&&!r.partial)?sum(ended.map(r=>r.fee)):null
    const durations=items.flatMap(r=>r.elapsedMs==null?[]:[r.elapsedMs]).sort((a,b)=>a-b)
    const mid=Math.floor(durations.length/2)
    groups.push({kind,count:items.length,states:Object.fromEntries(states.map(s=>[s,n(s)])),
      closures:Object.fromEntries(closures.map(key=>[key,items.filter(r=>r.closure===key).length])),
      estimated:items.filter(r=>r.estimated).length,
      passed,failed:items.filter(r=>r.verdict==='failed').length,
      finishedSamples:durations.length,medianMs:durations.length?(durations[mid]+durations[(durations.length-1)>>1])/2:null,
      tokens:items.some(r=>r.tokens!=null)?sum(items.map(r=>r.tokens??0)):null,
      incomplete:items.filter(r=>r.partial).length,unpriced:items.filter(r=>r.fee==null).length,
      resumes:sum(items.map(r=>r.resumes)),retries:sum(items.map(r=>r.retries)),
      recovered:sum(items.map(r=>r.recovered)),alerts:sum(items.map(r=>r.alerts)),
      repeatReads:sum(items.map(r=>r.repeatReads)),repeatDispatches:sum(items.map(r=>r.repeatDispatches)),
      costPerPass:passed&&fees!=null&&!report.orphanCalls&&!report.orphanRuns?fees/passed:null})
  }
  const unassigned=report.orphanCalls!==0||report.orphanRuns!==0
  const comparison=reviewComparison(rows,unassigned)
  return {schema:1,comparison,pricing:report.estimate===true?'fillMissingAtCurrentRates':'recorded',plugin:manifest.version,dsh:hostVersion(),orphanCalls:count(report.orphanCalls)?report.orphanCalls:null,
    orphanRuns:count(report.orphanRuns)?report.orphanRuns:null,groups,segments:segments(rows,unassigned),efficiency:reviewEfficiency(rows,unassigned),
    ...(details?{items:rows.map(r=>({alias:randomUUID(),...r}))}:{})}
}

export async function projectReview(team,p){
  if(p.op==='list'){
    const sessions=[]
    const routes=team.db.all(`SELECT r.session,r.created FROM conversation_routes r JOIN workspace_bindings b ON b.id=r.binding
      WHERE r.kind='team' AND b.active>0 AND r.state='ready' ORDER BY r.created DESC`)
    for(const {session,created} of routes){
      const r=team.workspace.route(session)
      if(valid(r))sessions.push({session,created,team:r.team,bindingId:r.bindingId,workspaceId:r.workspaceId,workspace:r.workspaceName})
    }
    return {sessions}
  }
  need(p.op==='read'||p.op==='markHold','请选择复盘会话')
  const sid=field(p.session,128)
  const matches=r=>valid(r)&&r.team===p.team&&r.bindingId===p.bindingId&&r.workspaceId===p.workspaceId
  need(matches(team.workspace.route(sid)),unavailable)
  const data=await team.sessionInfo(sid,undefined,p.workspaceId,p.estimate===true)
  need(matches(data)&&data.sessionId===sid&&data.canPost&&matches(team.workspace.route(sid)),unavailable)
  const report=data.review59
  need(report?.rows,'复盘记录暂时无法读取，请刷新后重试。')
  if(p.op==='markHold')return markHold(team.db,data,p)
  const names=new Map()
  for(const m of data.group)if(m.mine&&!m.deleted&&(m.key.startsWith('u:')||m.kind==='user'))
    names.set(m.key.startsWith('u:')?m.key:'r:'+m.run,m.text?.slice(0,80))
  return {rows:report.rows.map(r=>({...r,title:names.get(r.key)||'未命名要求',
      ...r.holds&&{holds:r.holds.map(h=>({...h,title:names.get(h.source)||'暂停指令'}))}})).reverse(),
    preview:anonymousReview({...report,estimate:p.estimate===true},p.details===true)}
}
