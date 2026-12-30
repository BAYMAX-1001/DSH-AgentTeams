// The host prices the actual request and reserves its output again at each
// pre-step. Only supply settings supported by dsh-compaction-basic.
export const percentages=[60,70,80,85]
const valid=n=>Number.isSafeInteger(n)&&n>=0
export function modelPolicy({provider,model},info,percent=80){
  const window=info?.context?.contextWindow
  const available=window-(info?.defaultMaxTokens??0)
  const headroomTokens=valid(window)&&valid(available)&&available>0?
    Math.max(1,Math.min(65536,Math.floor(window/16),Math.floor(available/5))):2048
  return {provider,model,thresholdRatio:percent/100,retainRatio:0.16,headroomTokens,
    maxTokens:Math.min(headroomTokens,16384)}
}
export async function compactionConfig(ctx,db,profiles,cache=new Map()){
  const routes=new Map()
  for(const p of profiles)if(p.kind==='agent'&&p.enabled!==false&&p.provider&&p.model)
    routes.set(JSON.stringify([p.provider,p.model]),80)
  for(const {route,percent} of db.all('SELECT route,percent FROM compact_policies ORDER BY route'))
    if(percentages.includes(percent))routes.set(route,percent)
  const signal=AbortSignal.timeout(1500)
  const modelPolicies=[]
  // Metadata only. A stalled adapter must not block preset startup.
  const queue=[...routes].sort(([a],[b])=>a.localeCompare(b))
  let cursor=0
  const expired=new Promise(resolve=>signal.addEventListener('abort',()=>resolve(null),{once:true}))
  await Promise.all(Array.from({length:Math.min(queue.length,6)},async()=>{
    while(cursor<queue.length){
      const i=cursor++,[key,percent]=queue[i],[provider,model]=JSON.parse(key)
      let info=cache.get(key)
      if(!info&&!signal.aborted&&ctx.llm?.resolveModelInfo){
        try{
          info=await Promise.race([ctx.llm.resolveModelInfo(provider,model,signal),expired])
          if(info?.context?.contextWindow)cache.set(key,{context:{contextWindow:info.context.contextWindow},
            defaultMaxTokens:info.defaultMaxTokens})
        }catch{/* Host can still resolve a route just before its first step. */}
      }
      modelPolicies[i]=modelPolicy({provider,model},info,percent)
    }
  }))
  return {auto:true,headroomTokens:2048,maxTokens:2048,thresholdRatio:0.8,retainRatio:0.16,modelPolicies}
}

// Only numbers enter SQLite. Pair the transaction with the actual surface
// replacement. A summary attempt by itself is never a successful reduction.
export class CompressionStats{
  constructor(ctx,db){
    this.ctx=ctx
    this.db=db
    this.active=new WeakMap()
  }
  measure(session){
    try{
      const meter=this.ctx.get?this.ctx.get('tokenMeter'):this.ctx.tokenMeter
      const n=meter?.measure(session)?.totalTokens
      if(valid(n))return n
    }catch{}
    return null
  }
  observe(session,e,request){
    const {type,data:d}=e
    if(!d||!session?.id)return
    if(type==='compaction/start'){
      if(!d.compactionId||!this.db.get("SELECT 1 FROM bindings WHERE session=? AND scope='ws-team' UNION ALL SELECT 1 FROM links WHERE session=? LIMIT 1",session.id,session.id))return
      this.active.set(session,{id:d.compactionId,request:request??null,time:e.time,before:this.measure(session),header:session.requestHeader?.()})
      return
    }
    const a=this.active.get(session)
    if(!a)return
    if(type==='user/message'&&d.source?.kind==='compact-checkpoint'&&d.source.compactionId===a.id&&e.surfaceOp?.op==='replace'){
      a.replaced=true
      return
    }
    if(d.compactionId!==a.id)return
    if(type==='compaction/summary'){
      a.summary=true
      const u=d.usage
      const total=u?.totalTokens??(u?.inputTokens+u?.outputTokens+(u?.cacheReadTokens??0)+(u?.cacheWriteTokens??0))
      a.cost=valid(total)?total:null
    }else if(type==='compaction/end'){
      this.active.delete(session)
      const ok=!d.error&&a.replaced&&a.summary
      const elapsed=e.time-a.time
      const after=ok&&a.header===session.requestHeader?.()?this.measure(session):null
      this.db.sql('INSERT OR IGNORE INTO compact_measurements VALUES(?,?,?,?,?,?,?,?)',
        session.id,a.id,a.before,after,a.request,ok?1:0,a.cost??null,valid(elapsed)?elapsed:null)
    }
  }
  view(sid,request=null){
    const row=this.db.get(`SELECT beforeTokens,afterTokens,success,summaryTokens,elapsed,
      sum(success) OVER() completed,count(*) OVER() attempts FROM compact_measurements
      WHERE session=? AND request IS ? ORDER BY rowid DESC LIMIT 1`,sid,request)
    return row||undefined
  }
}
