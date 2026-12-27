import {qualifiedDelivery,qualityStats} from './review-quality.js'
import {latency} from './review-stats.js'

const count=n=>Number.isSafeInteger(n)&&n>=0
const terminal=new Set(['done','failed','blocked','interrupted','cancelled','rejected','stopped'])
const receiptOnly=/^(?:(?:已经?|正在)?(?:收到|明白|了解|知悉|确认|完成|交付|记录|提交|安排|转交|委派|派发|派单|接单|开始处理|处理中|好的?|稍等|请稍等|ok|done)[了。！!，,\s]*)+$/iu

export function resultText(m){
  return m&&!m.edited&&!m.deleted&&!m.formerLeader&&
    (m.media?.length||m.text?.trim()&&!receiptOnly.test(m.text.trim()))
}

// The receipt spans the whole run, including interruptions. Pair each
// actual attempt with its own acceptance instead of bridging idle periods.
export function workIntervals(db,data){
  const byRun=new Map()
  if(data.projects.length<2)return byRun
  for(const row of db.all('SELECT s.run,s.member,w.started,w.ended,d.accepted AS acceptedAt FROM team_session_runs s '+
    'JOIN work_times w ON w.run=s.run AND w.agent=s.member '+
    'JOIN group_deliveries d ON d.run=s.run AND d.request=w.request '+
    'WHERE s.session=? AND s.team=? AND d.accepted IS NOT NULL AND w.ended IS NOT NULL',data.sessionId,data.team)){
    if(!byRun.has(row.run))byRun.set(row.run,[])
    byRun.get(row.run).push(row)
  }
  return byRun
}
function parallel(workers,intervals){
  const windows=[]
  for(const {run,member,receipt:r} of workers){
    if(!member)continue
    const times=intervals?intervals.get(run)||[]:r?.accepted&&!r.resumes&&!(r.attempt>1)?[r]:[]
    for(const w of times){
      if(w.member&&w.member!==member||![w.started,w.acceptedAt,w.ended].every(count))continue
      const start=Math.max(w.started,w.acceptedAt)
      if(start<w.ended)windows.push({member,start,end:w.ended})
    }
  }
  let longest
  for(const w of windows.sort((a,b)=>a.start-b.start)){
    if(longest&&longest.end>w.start&&longest.member!==w.member)return true
    if(!longest||longest.end<w.end)longest=w
  }
  return false
}

export function executionMetrics(row,latest){
  const {workers,start,replies,intervals}=row
  let first=workers.length||row.plan?null:row.firstAnswer
  for(const p of latest){
    const r=p.receipt,m=replies.get('m:'+r?.replySeq)
    if(!r?.accepted||!count(r.replySeq)||r.state!=='done'||p.status!=='done'||p.summaryGap||p.execution?.task===null||
      p.execution?.run&&p.execution.run!==p.run||m?.anchor&&m.anchor!==row.key||
      p.quality&&p.quality.status!=='passed'||['ask','rework'].includes(p.execution?.leaderReview?.action)||
      !resultText(m)||!p.thread||!p.member||m.thread!==p.thread||m.agent!==p.member||m.run!==p.run||
      !count(m.time)||m.time<start)continue
    if(first==null||first>m.time)first=m.time
  }
  const ended=workers.filter(p=>(p.dispatchState||p.workflow)&&terminal.has(p.status)&&typeof p.receipt?.accepted==='boolean')
  return {firstResultMs:count(first)&&count(start)&&first>=start?first-start:null,
    concurrent:parallel(workers,intervals),endedAssignments:ended.length,
    unreceived:ended.filter(p=>p.status!=='done'&&!p.receipt.accepted).length}
}

// Route suggestions and headcount do not establish concurrency. Keep the
// unclassified remainder visible, including serial multi-member requests.
export function efficiencyMode(r){
  if(r.kind==='plan')return 'plan'
  if(r.concurrent===true&&count(r.workers)&&r.workers>=2)return 'parallel'
  if(r.category==='investigate'&&['single','answer'].includes(r.actual))return 'investigate'
  if(r.category==='question'&&r.size==='single'&&r.actual==='answer'&&!r.workers)return 'answer'
  return 'other'
}

export function safeEfficiency(r){
  const usage=r.usage
  const complete=r.partial===false&&count(usage?.input)&&count(usage.output)&&usage.input+usage.output===r.tokens
  const cache=complete&&count(usage.cacheRead)&&count(usage.cacheWrite)&&usage.cacheRead+usage.cacheWrite<=usage.input
  return {mode:efficiencyMode(r),firstResultMs:count(r.firstResultMs)?r.firstResultMs:null,
    // The legacy export normalizes missing flags to false and invalid
    // counts to zero. Keep those gaps visible in the comparable sample.
    ...typeof r.reworked!=='boolean'&&{missingRework:true},
    ...r.hints&&!count(r.hints.dispatches)&&{missingRepeats:true},
    userCorrections:count(r.userCorrections)?r.userCorrections:null,
    summaryCorrections:count(r.summaryCorrections)?r.summaryCorrections:null,
    ...count(r.unreceived)&&count(r.endedAssignments)&&r.unreceived<=r.endedAssignments&&
      {unreceived:r.unreceived,endedAssignments:r.endedAssignments},
    cacheRead:cache?usage.cacheRead:null,cacheWrite:cache?usage.cacheWrite:null}
}

const sum=(rows,key)=>rows.reduce((n,r)=>n+r[key],0)
function frequency(rows,key){
  const samples=rows.filter(r=>count(r[key]))
  return {n:samples.length,count:samples.filter(r=>r[key]>0).length,total:samples.length?sum(samples,key):null}
}
// This projection receives the same allowlisted rows as the anonymous
// export. Do not retain message labels or introduce a second sample table.
const minimum=3
function pathOf(r){
  if(r.kind==='leader'&&r.actual==='answer'||r.kind==='plan'&&r.actual==='plan')return r.kind
  if(!['dispatch','mention'].includes(r.kind))return 'unknown'
  if(r.mode==='parallel')return r.kind+'/parallel'
  return ['single','collaborate'].includes(r.actual)?r.kind+'/'+r.actual:'unknown'
}
function outcomes(items){
  const done=items.filter(r=>r.state==='done')
  const resolved=items.filter(r=>['done','attention','summaryFailed'].includes(r.state))
  const passed=done.filter(qualifiedDelivery)
  const metered=passed.filter(r=>count(r.tokens)&&!r.partial)
  return {done,resolved,passed,metered}
}
function baselinePath(items,unassigned){
  const {done,resolved,passed,metered}=outcomes(items)
  const priced=metered.filter(r=>Number.isFinite(r.fee)&&r.fee>=0)
  const mean=(rows,key)=>!unassigned&&rows.length&&rows.length===passed.length?sum(rows,key)/rows.length:null
  return {path:pathOf(items[0]),total:items.length,resolved:resolved.length,done:done.length,
    elapsed:latency(done,'elapsedMs'),first:latency(done,'firstResultMs'),summary:latency(done,'summaryMs'),
    actions:frequency(resolved,'actions'),corrections:frequency(resolved,'userCorrections'),
    repeats:frequency(resolved,'repeatDispatches'),rewrites:frequency(resolved,'summaryCorrections'),
    reworked:resolved.filter(r=>r.reworked).length,
    passed:passed.length,metered:metered.length,priced:priced.length,
    estimated:priced.filter(r=>r.estimated).length,
    missingPrice:metered.filter(r=>r.unpriced&&r.fee==null).length,
    meanTokens:mean(metered,'tokens'),meanFee:mean(priced,'fee'),highest:[]}
}

// Actual is based on distinct members. A retry can increase the run count
// without adding a second member. A plan remains a separate path.
function routeOf(r){
  if(r.kind==='leader'&&r.actual==='answer'&&r.workers===0)return 'answer'
  if(!['dispatch','mention'].includes(r.kind)||!count(r.workers)||!r.workers)return
  if(r.actual==='single'&&r.mode!=='parallel')return 'single'
  if(r.actual==='collaborate'&&r.workers>=2)return 'collaborate'
}
function routeComparison(rows,known,unassigned){
  const byRoute=Map.groupBy(rows,routeOf)
  const routes=['answer','single','collaborate'].map(actual=>{
    const items=byRoute.get(actual)||[]
    const {done,resolved,passed,metered}=outcomes(items)
    const repeats=frequency(resolved.filter(r=>!r.missingRepeats),'repeatDispatches')
    const rework=resolved.filter(r=>!r.missingRework&&typeof r.reworked==='boolean')
    const intervention=resolved.filter(r=>count(r.actions)&&count(r.userCorrections))
    const mean=!unassigned&&passed.length&&metered.length===passed.length?sum(metered,'tokens')/passed.length:null
    const measure=(base,stats)=>({...stats,missing:base.length-stats.n})
    return {actual,total:items.length,done:done.length,resolved:resolved.length,passed:passed.length,
      unverified:done.filter(r=>r.verdict==='unknown').length,
      tokens:measure(passed,{n:metered.length,mean}),
      first:measure(done,latency(done,'firstResultMs')),elapsed:measure(done,latency(done,'elapsedMs')),
      followups:measure(resolved,frequency(resolved,'linkedFollowups')),
      repeats:measure(resolved,repeats),
      rework:measure(resolved,{n:rework.length,count:rework.filter(r=>r.reworked).length}),
      intervention:measure(resolved,{n:intervention.length,count:intervention.filter(r=>r.actions||r.userCorrections||r.reminded).length})}
  })
  const comparable={}
  const metrics=['tokens','first','elapsed','repeats','rework','intervention']
  if(routes.some(r=>r.followups.n))metrics.push('followups')
  for(const key of metrics){
    const complete=routes.filter(r=>known&&r[key].n>=minimum&&!r[key].missing&&(key!=='tokens'||r.tokens.mean!=null))
    comparable[key]=complete.length>=2?complete.map(r=>r.actual):[]
  }
  return {routes,comparable,excluded:byRoute.get(undefined)?.length||0}
}
function baseline(tracked,unassigned){
  const buckets=Map.groupBy(tracked,r=>[r.release,r.category,r.size].join('/'))
  const groups=Array.from(buckets.values(),rows=>{
    const {release,category,size}=rows[0]
    const paths=Array.from(Map.groupBy(rows,pathOf).values(),items=>baselinePath(items,unassigned))
    // Compare observations, never inferred savings. Each measure has its
    // own coverage gate. Ignore current-rate estimates for price ranking.
    const known=category==='other'||size==='unknown'?[]:paths.filter(p=>p.path!=='unknown')
    function compare(key,value){
      const complete=known.filter(p=>Number.isFinite(value(p)))
      if(complete.length>=2){
        const max=Math.max(...complete.map(value))
        if(complete.some(p=>value(p)<max))for(const p of complete)if(value(p)===max)p.highest.push(key)
      }
      return complete.length
    }
    const elapsed=compare('elapsed',p=>p.done>=minimum&&p.elapsed.n===p.done?p.elapsed.median:null)
    const tokens=compare('tokens',p=>p.passed>=minimum?p.meanTokens:null)
    const fee=compare('fee',p=>p.passed>=minimum&&!p.estimated?p.meanFee:null)
    const comparison=routeComparison(rows,category!=='other'&&size!=='unknown',unassigned)
    return {release,category,size,total:rows.length,eligible:{elapsed,tokens,fee},paths,comparison}
  })
  groups.sort((a,b)=>Number(b.paths.some(p=>p.highest.length))-Number(a.paths.some(p=>p.highest.length))||b.total-a.total)
  return {minimum,unassigned,groups}
}

export function reviewEfficiency(rows,unassigned){
  const tracked=rows.filter(r=>r.observed&&r.release)
  const byMode=Map.groupBy(tracked,r=>r.release+'/'+r.mode)
  const groups=Array.from(byMode.values(),items=>{
    const {release,mode}=items[0]
    const q=qualityStats(items,unassigned,latency)
    const passed=items.filter(qualifiedDelivery)
    const metered=passed.filter(r=>count(r.tokens)&&!r.partial)
    const cached=metered.filter(r=>count(r.cacheRead)&&count(r.cacheWrite))
    const meanCache=key=>!unassigned&&cached.length&&cached.length===q.passed?sum(cached,key)/q.passed:null
    const assignments=items.filter(r=>count(r.endedAssignments))
    return {release,mode,total:items.length,done:items.filter(r=>r.state==='done').length,
      firstResult:latency(items,'firstResultMs'),actions:frequency(items,'actions'),
      corrections:frequency(items,'userCorrections'),rewrites:frequency(items,'summaryCorrections'),
      rework:q.rework,stops:q.stops,misdispatches:q.misdispatches,
      unreceived:sum(assignments,'unreceived'),endedAssignments:sum(assignments,'endedAssignments'),
      repeatDispatches:sum(items,'repeatDispatches'),passed:q.passed,metered:metered.length,
      meanPassedTokens:q.routing.meanPassedTokens,cached:cached.length,
      meanCacheRead:meanCache('cacheRead'),meanCacheWrite:meanCache('cacheWrite'),
      priced:q.priced,estimated:q.estimated,meanPassedFee:q.meanFee,unpriced:q.unpriced}
  })
  return {tracked:tracked.length,excluded:rows.length-tracked.length,groups,baseline:baseline(tracked,unassigned)}
}
