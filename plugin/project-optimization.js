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
  function report(before,after,duplicates){
    if(!anchor)return
    const beforeChars=chars(before),afterChars=chars(after)
    put(stats,task(r,anchor,run),{beforeChars,afterChars,savedChars:beforeChars-afterChars,
      duplicates,cacheHits,cacheMisses,lean:!!lean},128)
  }
  return {memo,report}
}

export function contextStats(db,r,anchor,run){
  const value=stores.get(db)?.stats.get(task(r,anchor,run))
  if(value)return {...value}
}

// Only compare excerpts already authorized for this prompt. Do not normalize
// case, whitespace, punctuation or numbers, or infer equivalence from titles.
// Each source keeps its own metadata and its independent reference record.
export function mergeExcerpts(notes,links,bodies=new Map()){
  const rows=[]
  notes.forEach((row,i)=>rows.push({row,label:'知识'+(i+1)}))
  links.excerpts?.forEach((row,i)=>rows.push({row,label:'节选'+(i+1)}))
  const kept=[]
  let duplicates=0
  // The same long document can produce windows of 160, 480, 500 or 550
  // characters. Use a wider window only with a matching full-body digest
  // and exact containment. Never use a matching prefix alone.
  function match(row,text){
    const body=bodies.get(row)
    return kept.find(other=>other.row.text===text||
      body&&body===bodies.get(other.row)&&other.row.text.includes(text))
  }
  for(const entry of rows.sort((a,b)=>b.row.text.length-a.row.text.length)){
    const {row}=entry,prior=match(row,row.text)
    if(prior&&chars(JSON.stringify({同文:prior.label}))<chars(JSON.stringify({text:row.text}))){
      delete row.text
      row.同文=prior.label
      duplicates++
    }else kept.push(entry)
  }
  if(links.team){
    const prior=match(links,links.team)
    if(prior&&chars(JSON.stringify({同文:prior.label}))<chars(JSON.stringify(links.team))){
      links.team={同文:prior.label}
      duplicates++
    }
  }
  return duplicates
}
