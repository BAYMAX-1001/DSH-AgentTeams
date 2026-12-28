import {hash} from 'node:crypto'

// Retain hashes only. The owner/session/route and fresh authorization are
// checked on every poll, even if a tab presents an old or foreign revision.
const states=new WeakMap()
const sections=['group','projects','callChains','members','tasks','workflows','reviewRows']
// Older clients reject unfamiliar delta keys. Only include these columns
// for a caller that opted into preserving the progress indexes.
const indexSections=[...sections,'taskContexts','workControls','archivedPlans']
// Thousands of independently serialized rows per refresh. Use the one-shot
// digest (Node >=22.13) without constructing a stream object for each row.
const digest=value=>hash('sha256',JSON.stringify(value),'base64url')
// Keep the same fixed number of hash slots for busy rooms. Larger rooms
// compare adjacent rows in small blocks but send the original per-row wire
// format, including null markers only for complete, unchanged blocks.
const limit=16000
const block=8
function hashSection(rows,stride){
  if(stride===1)return rows.map(digest)
  const hashes=[]
  for(let i=0;i<rows.length;i+=stride)hashes.push(digest(rows.slice(i,i+stride)))
  return hashes
}
export function roomSnapshot(env,data,request){
  if(request.protocol!==1||request.run||data.kind!=='team'||!data.active||!data.canPost||
    data.denied||data.archived||data.pending||!data.sessionId||!data.bindingId||!data.team)return data
  // Keep optional per-question rows in the same delta protocol as the feed.
  if(data.review59?.rows){
    const {review59,...rest}=data
    data={...rest,reviewRows:review59.rows}
  }
  const columns=request.indexSections===true?indexSections:sections
  const keys=(request.messageRows===true?[...columns,'messages']:columns).filter(k=>Array.isArray(data[k]))
  const rows=keys.reduce((n,k)=>n+data[k].length,0)
  const stride=rows>limit?block:1
  const size=keys.reduce((n,k)=>n+Math.ceil(data[k].length/stride),0)
  if(!size||size>limit)return data
  const scope=digest([data.sessionId,data.team,data.bindingId])
  let snapshots=states.get(env)
  if(!snapshots)states.set(env,snapshots=new Map())
  const prior=snapshots.get(request.revision)
  const base=prior?.scope===scope&&prior.stride===stride?prior:null
  const hashes={},rest={...data},delta={}
  for(const key of keys){
    delete rest[key]
    hashes[key]=hashSection(data[key],stride)
  }
  const revision=digest([scope,stride,hashes,rest])
  snapshots.delete(revision)
  snapshots.set(revision,{hashes,scope,size,stride})
  let total=0
  for(const s of snapshots.values())total+=s.size
  while(snapshots.size>32||total>limit*2){
    const oldest=snapshots.keys().next().value
    total-=snapshots.get(oldest).size
    snapshots.delete(oldest)
  }
  if(!base)return {format:'full',revision,data}
  if(revision===request.revision)return {format:'same',revision}
  for(const key of keys){
    const old=base.hashes[key],current=hashes[key]
    delta[key]=data[key].map((v,i)=>{
      const index=Math.floor(i/stride)
      return old?.[index]===current[index]?null:v
    })
  }
  return {format:'delta',revision,base:request.revision,rest,delta}
}
