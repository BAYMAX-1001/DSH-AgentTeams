// Bounded renderer-local samples. Never persist a URL, a message key or the
// contents of a page. Only session-scoped aggregates may enter a preview.
const clocks115=new Map()
function clockKey115(data){
  const sid=data?.sessionId||data?.session
  if(sid&&data.team&&data.bindingId)return JSON.stringify([data.team,data.bindingId,sid])
}
function sampleUi115(data,kind,ms,result){
  const key=clockKey115(data)
  if(!key||!['plan','qa','jump'].includes(kind)||!Number.isFinite(ms)||ms<0)return
  if(!clocks115.has(key)){
    if(clocks115.size>=32)clocks115.delete(clocks115.keys().next().value)
    clocks115.set(key,{plan:[],qa:[],jump:[]})
  }
  const list=clocks115.get(key)[kind]
  // One bounded window for success + fallback, so the denominator cannot
  // outlive the numerator. Store no reason, key, error or browser data.
  const paged=kind==='jump'&&result?.paged===true
  const loadMs=paged&&Number.isFinite(result?.loadMs)&&result.loadMs>=0&&result.loadMs<=ms?Math.round(result.loadMs):null
  const requestMs=kind!=='jump'&&Number.isFinite(result?.requestMs)&&result.requestMs>=0&&result.requestMs<=ms?Math.round(result.requestMs):null
  list.push({ms:kind==='jump'&&result?.fallback===true?null:Math.round(ms),paged,loadMs,requestMs})
  if(list.length>128)list.shift()
}
function timer115(data,kind){
  const begin=globalThis.performance?.now?.()
  if(begin==null||globalThis.document?.hidden)return
  let settled=false,requestMs
  const finish=result=>{
    if(settled||globalThis.document?.hidden)return
    settled=true
    sampleUi115(data,kind,globalThis.performance.now()-begin,requestMs==null?result:{requestMs})
  }
  // End the request interval on receipt of the policy, not after applying
  // it. The rest includes reconciliation, any refresh and the next frame.
  if(kind!=='jump')finish.received=()=>{requestMs??=globalThis.performance.now()-begin}
  return finish
}
function timings115(data){
  const out={}
  for(const [name,items] of Object.entries(clocks115.get(clockKey115(data))||{})){
    if(!items.length)continue
    const summary=values=>{
      const times=values.map(v=>v.ms).filter(Number.isFinite).sort((a,b)=>a-b),n=times.length
      return {n,median:n?(times[n>>1]+times[(n-1)>>1])/2:null,p95:n?times[Math.ceil(.95*n)-1]:null,
        ...name==='jump'&&{attempts:values.length,fallbacks:values.length-n}}
    }
    out[name]=summary(items)
    if(name!=='jump'){
      const measured=items.filter(v=>v.requestMs!=null)
      if(measured.length){
        out[name].request=summary(measured.map(v=>({ms:v.requestMs})))
        out[name].after=summary(measured.map(v=>({ms:v.ms-v.requestMs})))
      }
    }
    if(name==='jump'&&items.some(v=>v.paged)){
      const pages=items.filter(v=>v.paged)
      const history=out[name].history=summary(pages)
      // Only successful jumps with measured page waits have an attributable split.
      const measured=pages.filter(v=>v.loadMs!=null&&v.ms!=null)
      if(measured.length){
        const split=values=>{
          const {n,median,p95}=summary(values)
          return {n,median,p95}
        }
        history.loading=split(measured.map(v=>({ms:v.loadMs})))
        history.other=split(measured.map(v=>({ms:v.ms-v.loadMs})))
      }
    }
  }
  return out
}

export { sampleUi115, timings115, timer115 }
