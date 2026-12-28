import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'

// Chrome, real DSH conversation. Wait for the next rendered frame and for the
// actual target state, including the paginated rows on an expanded history.
export async function stressPlans144({click,read,until,send,tab,q,volume,cycles}){
  await click(tab('calls'))
  const header=q('.at19-tree .at19-history')
  await until(header+'?.clientWidth>0')
  if(await read(header+".getAttribute('aria-expanded')==='true'"))await click(header)
  await wait(400)
  const sample=async()=>{
    await send('HeapProfiler.collectGarbage')
    const counters=await send('Memory.getDOMCounters'),heap=await send('Runtime.getHeapUsage')
    return {...counters,heapMiB:Math.round(heap.usedSize/104857.6)/10}
  }
  const batch=async n=>read(`(async()=>{
    const times=[]
    const frame=()=>new Promise(ok=>requestAnimationFrame(ok))
    const root=document.querySelector('.at19-tree')
    const history=()=>root.querySelector('.at19-history')
    const expanded=()=>history().getAttribute('aria-expanded')==='true'
    for(let i=0;i<${n};i++){
      const before=expanded(),t=performance.now()
      history().click()
      do{
        await frame()
        if(performance.now()-t>3000)throw Error('History did not respond')
      }while(expanded()===before)
      const rows=root.querySelectorAll('.at19-history-list .at19-root')
      if(before?rows.length!==0:rows.length>20||!rows[0]?.clientHeight)throw Error('Unbounded or missing history rows')
      times.push(performance.now()-t)
    }
    return times
  })()`)
  await batch(10)
  const samples=[await sample()],times=[]
  let peak=0
  for(let i=0;i<cycles;i+=20){
    times.push(...await batch(Math.min(20,cycles-i)))
    const current=(await send('Runtime.getHeapUsage')).usedSize/1048576
    peak=Math.max(current,peak)
    if((i+20)%200===0||i+20>=cycles)samples.push(await sample())
  }
  times.sort((a,b)=>a-b)
  const quantile=q=>Math.round(times[Math.ceil(cycles*q)-1]*10)/10
  console.log('DSH history toggle ms',JSON.stringify({volume,cycles,median:quantile(.5),p95:quantile(.95),
    max:quantile(1),sampledPeakMiB:Math.round(peak),gc:samples}))
  assert.equal(times.length,cycles)
  if(cycles>=1000){
    assert.ok(quantile(.95)<=150,'P95 above 150ms')
    const after=samples.at(-1),base=samples[1]
    assert.ok(after.jsEventListeners<=base.jsEventListeners+50,'listener growth')
    assert.ok(after.nodes<=base.nodes+200,'DOM growth')
    assert.ok(after.heapMiB<=base.heapMiB*1.15+5,'retained heap growth')
  }
}
