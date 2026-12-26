import {recallRanker} from './project-recall.js'
import {fingerprint,homeKey} from './workspace-knowledge.js'

// Cache only pure ranking results. No query, title, body, grant, selection,
// source object or prompt survives in these bounded, database-local maps.
const stores=new WeakMap()
function store(db){
  if(!stores.has(db))stores.set(db,{ranks:new Map(),stats:new Map()})
  return stores.get(db)
}
function put(map,key,value,limit){
  map.delete(key)
  if(map.size>=limit)map.delete(map.keys().next().value)
  map.set(key,value)
}
const scope=r=>[homeKey(r),r.team,r.bindingId,r.session]
const task=(r,anchor,run)=>fingerprint([...scope(r),anchor,run||''])
const chars=text=>Array.from(text).length

export function contextOptimization(db,r,actor,topic,{anchor,run,lean}){
  const {ranks,stats}=store(db)
  const query=fingerprint([...scope(r),actor.id,topic.slice(0,4000)])
  let cacheHits=0,cacheMisses=0
  function memo(rank){
    return (title,body='',pinned=false)=>{
      const key=fingerprint([query,title,body,pinned])
      const prior=ranks.get(key)
      if(prior&&prior.until>Date.now()){
        cacheHits++
        put(ranks,key,prior,512)
        return {...prior.result}
      }
      cacheMisses++
      const result=rank(title,body,pinned)
      put(ranks,key,{until:Date.now()+120000,result:{...result}},512)
      return result
    }
  }
  function report(before,after,duplicates,budget,reused=0){
    if(!anchor)return
    const beforeChars=chars(before),afterChars=chars(after)
    put(stats,task(r,anchor,run),{beforeChars,afterChars,savedChars:beforeChars-afterChars,
      duplicates,cacheHits,cacheMisses,lean:!!lean,...reused&&{reused},...budget?.stats()},128)
  }
  return {memo,report}
}

export function contextStats(db,r,anchor,run){
  const value=stores.get(db)?.stats.get(task(r,anchor,run))
  if(value)return {...value}
}

// The member's assignment may narrow the original human topic, never grant
// an additional match. A generic assignment (e.g. "核对结论") keeps all the
// original subjects. Never expose the discarded titles or text in metrics.
export function memberBudget(ranker,assignment,lean){
  const focus=recallRanker(assignment,null,new Set(ranker.keys))
  const narrow=focus.keys.length>0&&focus.keys.length<ranker.keys.length
  let filtered=0,deferred=0
  const excerptBudget=lean?480:1440
  const queue=[]
  function accept(match,title,body){
    if(!narrow||match.reason==='手动指定'||match.reason==='点名资料')return true
    if(focus.rank(title,body).score)return true
    filtered++
    return false
  }
  // Charge optional body text only. One full window from each kind of source
  // fits before further excerpts compete for space. Preserve source identity
  // and the tool lookup path, and don't mark a deferred source as read.
  function offer(row,kind,mandatory,publish){
    queue.push({row,kind,mandatory,publish,text:row.text,label:(kind==='knowledge'?'知识':'节选')+(queue.length+1)})
  }
  function apply(links,bodies){
    const included=[],first=new Set(),later=[]
    // Score the retained set, not the incoming window. A wider window of
    // the same original can replace a smaller one for only the difference.
    // At most three notes and three deliveries enter this queue.
    function cost(next){
      const retained=[]
      let size=0
      for(const entry of [...included,next].sort((a,b)=>b.text.length-a.text.length)){
        const {text,row}=entry
        const prior=retained.find(other=>covers(other,row,text,bodies))
        if(!aliasFits(prior,{text})){
          if(!entry.mandatory)size+=chars(text)
          retained.push(entry)
        }
      }
      if(links.team&&!aliasFits(retained.find(e=>covers(e,links,links.team,bodies)),links.team))size+=chars(links.team)
      return size
    }
    function admit(entry){
      const {row,mandatory,publish}=entry
      if(!mandatory&&cost(entry)>excerptBudget){
        delete row.text
        delete row.partial
        if(chars(JSON.stringify({text:entry.text}))>=chars(JSON.stringify({deferred:true})))row.deferred=true
        deferred++
      }else included.push(entry)
      publish(row.text)
    }
    for(const entry of queue)if(entry.mandatory)admit(entry)
    for(const entry of queue)if(!entry.mandatory){
      if(!first.has(entry.kind)){first.add(entry.kind);admit(entry)}
      else later.push(entry)
    }
    for(const entry of later)admit(entry)
  }
  return {accept,offer,apply,stats:()=>({filtered,deferred,excerptBudget})}
}

function aliasFits(prior,value){
  return prior&&chars(JSON.stringify({同文:prior.label}))<chars(JSON.stringify(value))
}
function covers(other,row,text,bodies){
  const body=bodies.get(row)
  return other.text===text||body&&body===bodies.get(other.row)&&other.text.includes(text)
}

// Only compare excerpts already authorized for this prompt. Do not normalize
// case, whitespace, punctuation or numbers, or infer equivalence from titles.
// Each source keeps its own metadata and its independent reference record.
export function mergeExcerpts(notes,links,bodies=new Map()){
  const rows=[]
  notes.forEach((row,i)=>row.text&&rows.push({row,label:'知识'+(i+1)}))
  links.excerpts?.forEach((row,i)=>row.text&&rows.push({row,label:'节选'+(i+1)}))
  const kept=[]
  let duplicates=0
  // The same long document can produce windows of 160, 480, 500 or 550
  // characters. Use a wider window only with a matching full-body digest
  // and exact containment. Never use a matching prefix alone.
  function match(row,text){
    return kept.find(other=>covers(other,row,text,bodies))
  }
  for(const entry of rows.sort((a,b)=>b.row.text.length-a.row.text.length)){
    const {row}=entry,prior=match(row,row.text)
    if(aliasFits(prior,{text:row.text})){
      delete row.text
      row.同文=prior.label
      duplicates++
    }else kept.push({...entry,text:row.text})
  }
  if(links.team){
    const prior=match(links,links.team)
    if(aliasFits(prior,links.team)){
      links.team={同文:prior.label}
      duplicates++
    }
  }
  return duplicates
}
