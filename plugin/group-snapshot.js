import {createHash} from 'node:crypto'

// Retain hashes only. The owner/session/route and fresh authorization are
// checked on every poll, even if a tab presents an old or foreign revision.
const states=new WeakMap()
const sections=['group','projects','callChains','members','tasks','workflows','reviewRows']
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('base64url')
const limit=16000
export function roomSnapshot(env,data,request){
  if(request.protocol!==1||request.run||data.kind!=='team'||!data.active||!data.canPost||
    data.denied||data.archived||data.pending||!data.sessionId||!data.bindingId||!data.team)return data
  // Keep optional per-question rows in the same delta protocol as the feed.
  if(data.review59?.rows){
    const {review59,...rest}=data
    data={...rest,reviewRows:review59.rows}
  }
  const keys=sections.filter(k=>Array.isArray(data[k]))
  const size=keys.reduce((n,k)=>n+data[k].length,0)
  if(!size||size>limit)return data
  const scope=digest([data.sessionId,data.team,data.bindingId])
  let snapshots=states.get(env)
  if(!snapshots)states.set(env,snapshots=new Map())
  const prior=snapshots.get(request.revision)
  const base=prior?.scope===scope?prior:null
  const hashes={},rest={...data},delta={}
  for(const key of keys){
    delete rest[key]
    hashes[key]=data[key].map(digest)
    if(base)delta[key]=data[key].map((v,i)=>base.hashes[key]?.[i]===hashes[key][i]?null:v)
  }
  const revision=digest([scope,hashes,rest])
  snapshots.delete(revision)
  snapshots.set(revision,{hashes,scope,size})
  let total=0
  for(const s of snapshots.values())total+=s.size
  while(snapshots.size>32||total>limit*2){
    const oldest=snapshots.keys().next().value
    total-=snapshots.get(oldest).size
    snapshots.delete(oldest)
  }
  if(!base)return {format:'full',revision,data}
  if(revision===request.revision)return {format:'same',revision}
  return {format:'delta',revision,base:request.revision,rest,delta}
}
