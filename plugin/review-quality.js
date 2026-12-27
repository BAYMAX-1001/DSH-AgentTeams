import {routingRecords,safeRouting,routeStats} from './review-routing.js'
// Read-only measurements for a single owner, binding and team. Use existing
// human-to-request links. Never guess an owner from recency or a task name.
function reminder(raw){
  if(typeof raw!=='string'||!raw||raw.length>180)return false
  const text=raw.trim().replace(/^@\S+\s+/u,'').replace(/^【追加 #[a-f0-9]{10}】\s*/u,'')
    .replace(/^(?:追问|补充要求)[：:]\s*/u,'').replace(/^(?:这个问题|刚才那个问题|这一步|这个任务|本次分工)[，, ]*/u,'')
  if(/[“”「」"'‘’\x60]|比如|举例|示例|无需|不必|不用|不要催|别催|如何催|怎么催/u.test(text))return false
  return /^(?:(?:麻烦|请|帮我|能不能|能否|可以|你们?|再|赶紧)\s*){0,4}(?:催(?:一下|一催|办|促|交|进度|下|一会)|赶快|抓紧|加快(?:进度|一点)|尽快(?:完成|给|提交|交付|处理|汇报|回复|出|推进|跟进)|快一?点|怎么还(?:不|没)|为什么还没|别再拖)/u.test(text)
}

// Only a direct correction linked to this request counts. A scope change,
// reminder, question or quotation alone says nothing about an earlier error.
function correction(raw){
  if(typeof raw!=='string')return false
  const text=raw.trim().replace(/^@\S+\s+/u,'').replace(/^【追加 #[a-f0-9]{10}】\s*/u,'')
    .replace(/^(?:追问|补充要求)[：:]\s*/u,'')
  if(/[\r\n“”「」"'‘’\x60？?]|举例|示例|比如|假设|如果|是否|如何|怎么|不用纠正|无需更正/u.test(text))return false
  return /^(?:(?:请)?(?:纠正|更正)(?:一下)?[，,:：\s]|(?:你们?的?)?(?:刚才的?|上次的?|这个|这里|这次的?)?(?:结论|数字|数据|统计|结果|回答|汇总|方向|对象|分组|理解|计算|版本|成员|数量|口径)?(?:算|写|看|说|弄|搞|理解|派|分)?(?:错了|反了|不对|有误|不正确)(?:$|[，,。！!：:\s]))/u.test(text)
}

// Count recognized clauses only, from the visible workflow snapshot.
export function clauseCounts142(workflows){
  const counts=new Map()
  for(const w of workflows||[]){
    if(w.archived||!w.anchor||!Array.isArray(w.requirements?.current))continue
    for(const change of w.requirements.changes||[])for(const item of change.items||[]){
      const state=item.state
      if(!['duplicate','current','replaced','revoked'].includes(state))continue
      if(!counts.has(w.anchor))counts.set(w.anchor,{current:0,duplicate:0,replaced:0,revoked:0})
      counts.get(w.anchor)[state]++
    }
  }
  return counts
}
const fields142=['current','duplicate','replaced','revoked']
function safeCounts142(raw){
  if(raw&&fields142.every(k=>Number.isSafeInteger(raw[k])&&raw[k]>=0&&raw[k]<=1e7))
    return Object.fromEntries(fields142.map(k=>[k,raw[k]]))
}
function totalCounts142(items){
  const seen=items.map(r=>safeCounts142(r.clauses)).filter(Boolean)
  return seen.length?{n:seen.length,...Object.fromEntries(fields142.map(k=>[k,seen.reduce((a,v)=>a+v[k],0)]))}:null
}

export function reviewSignals(db,data,original,history){
  const links=new Map(),nudged=new Set(),corrected=new Map()
  function link(source,anchor){
    if(!anchor||anchor===source||!original.has(source)||!original.has(anchor))return
    links.set(source,links.has(source)&&links.get(source)!==anchor?null:anchor)
  }
  for(const m of original.values())if(m.followup&&!['cancelled','choose'].includes(m.followup.state))link(m.key,m.followup.anchor)
  for(const w of data.workflows||[])for(const t of w.turns||[])link(t.source,w.anchor)
  for(const [source,anchor] of links)if(anchor){
    const text=original.get(source).text
    if(reminder(text))nudged.add(anchor)
    if(correction(text))corrected.set(anchor,(corrected.get(anchor)||0)+1)
  }
  for(const p of data.projects||[])if(p.anchor&&p.receipt?.supplements?.some(n=>n.status!=='cancelled'&&reminder(n.text)))nudged.add(p.anchor)

  // Transition order, not equal wall-clock milliseconds, determines which
  // authorization was in force. A re-enable starts a new interval. A run
  // that already existed at the stop must not be charged as a new issue.
  const stopped=new Map(),seen=new Set(),totals=new Map()
  const events=db.all("SELECT anchor,source,state,run FROM group_directive_events WHERE session=? AND binding=? "+
    "AND kind='repair' AND anchor IS NOT NULL ORDER BY revision",data.sessionId,data.bindingId)
  for(const {source,anchor,state,run} of events){
    if(!original.has(anchor)||!original.has(source))continue
    const blocked=stopped.get(source)===anchor
    if(state==='held'||state==='cancelled'){
      if(!totals.has(anchor))totals.set(anchor,{stops:0,misdispatches:0})
      if(!blocked)totals.get(anchor).stops++
      stopped.set(source,anchor)
    }else if(state==='pending')stopped.delete(source)
    else if(state==='started'&&blocked&&run&&!seen.has(run))totals.get(anchor).misdispatches++
    if(run)seen.add(run)
  }
  const counts=clauseCounts142(data.workflows)
  const routes=routingRecords(db,data,original,links,history)
  return r=>{
    if(links.has(r.key))return {}
    const routing=routes(r)
    // Control messages are evidence for the original request, never
    // independent work that could dilute the quality measurements.
    if(!routing)return {}
    const clauses=counts.get(r.key)
    return {observed:true,...routing,...clauses&&{clauses},userCorrections:corrected.get(r.key)||0,...r.workers>0?{reminded:nudged.has(r.key)}:{},
      ...(totals.get(r.key)||{stops:0,misdispatches:0})}
  }
}

const number=n=>Number.isSafeInteger(n)&&n>=0
export function safeSignals(r){
  if(r.observed!==true)return {}
  const clauses=safeCounts142(r.clauses)
  return {observed:true,...safeRouting(r),...clauses&&{clauses},reminded:typeof r.reminded==='boolean'?r.reminded:null,
    stops:number(r.stops)?r.stops:null,misdispatches:number(r.misdispatches)?r.misdispatches:null,
    firstVerdict:['passed','failed'].includes(r.firstVerdict)?r.firstVerdict:'unknown',
    unpriced:r.unpriced===true||r.estimated===true||r.costGap==='price'?true:
      Number.isFinite(r.fee)&&r.fee>=0&&r.partial===false?false:null}
}

function ratio(rows,match){
  const n=rows.length,count=rows.filter(match).length
  return {n,count,rate:n?count/n:null}
}
export const qualifiedDelivery=r=>r.state==='done'&&r.verdict==='passed'&&(!r.closure||r.closure==='accepted')
export function qualityStats(items,unassigned,latency){
  const tracked=items.filter(r=>r.release&&r.observed)
  const ended=tracked.filter(r=>['done','attention','summaryFailed'].includes(r.state))
  const passed=ended.filter(qualifiedDelivery)
  const priced=passed.filter(r=>Number.isFinite(r.fee)&&r.fee>=0&&!r.partial)
  const events=tracked.filter(r=>number(r.stops)&&number(r.misdispatches))
  const stops=events.reduce((n,r)=>n+r.stops,0)
  const clauses=totalCounts142(tracked)
  return {tracked:tracked.length,...clauses&&{clauses},routing:routeStats(tracked,passed,unassigned),
    reminders:ratio(ended.filter(r=>typeof r.reminded==='boolean'),r=>r.reminded),
    stops:events.length?stops:null,misdispatches:stops?events.reduce((n,r)=>n+r.misdispatches,0):null,
    firstPass:ratio(ended.filter(r=>['passed','failed'].includes(r.firstVerdict)),r=>r.firstVerdict==='passed'),
    rework:ratio(ended,r=>r.reworked),unpriced:ratio(ended.filter(r=>typeof r.unpriced==='boolean'),r=>r.unpriced),
    passed:passed.length,elapsed:latency(passed,'elapsedMs'),priced:priced.length,estimated:priced.some(r=>r.estimated),
    meanFee:!unassigned&&priced.length&&priced.length===passed.length?priced.reduce((n,r)=>n+r.fee,0)/priced.length:null}
}
