// Bounded renderer-local samples. Never persist a URL, a message key or the
// contents of a page. Only session-scoped aggregates may enter a preview.
const clocks115=new Map()
function clockKey115(data){
  const sid=data?.sessionId||data?.session
  if(sid&&data.team&&data.bindingId)return JSON.stringify([data.team,data.bindingId,sid])
}
function sampleUi115(data,kind,ms){
  const key=clockKey115(data)
  if(!key||!['plan','qa','jump'].includes(kind)||!Number.isFinite(ms)||ms<0)return
  if(!clocks115.has(key)){
    if(clocks115.size>=32)clocks115.delete(clocks115.keys().next().value)
    clocks115.set(key,{plan:[],qa:[],jump:[]})
  }
  const list=clocks115.get(key)[kind]
  list.push(Math.round(ms))
  if(list.length>128)list.shift()
}
function timer115(data,kind){
  const begin=globalThis.performance?.now?.()
  if(begin==null||globalThis.document?.hidden)return
  let settled=false
  return ()=>{
    if(settled||globalThis.document?.hidden)return
    settled=true
    sampleUi115(data,kind,globalThis.performance.now()-begin)
  }
}
function timings115(data){
  const out={}
  for(const [name,items] of Object.entries(clocks115.get(clockKey115(data))||{})){
    if(!items.length)continue
    const times=[...items].sort((a,b)=>a-b),n=times.length
    out[name]={n,median:(times[n>>1]+times[(n-1)>>1])/2,p95:times[Math.ceil(.95*n)-1]}
  }
  return out
}

export { sampleUi115, timings115, timer115 }
