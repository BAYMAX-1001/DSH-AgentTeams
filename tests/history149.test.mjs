import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {setTimeout as sleep} from 'node:timers/promises'
import {runInNewContext} from 'node:vm'
import {listActivity} from '../plugin/session-activity.js'
import {fixture,item} from './dispatch-fixture.mjs'

const source=readFileSync(new URL('../frontend/sessions/activity.js',import.meta.url),'utf8')
function sidebar(t,ids,respond){
  let now=1,scheduled,selected=ids.at(-1)
  const states=new Map(),pages=[]
  const doc=Object.assign(new EventTarget(),{hidden:false,querySelector:()=>({dataset:{rowKey:'session:'+selected}})})
  const ui=runInNewContext(source+';({watchActivity56,activity56})',{
    document:doc,AbortController,Date:{now:()=>now},
    setTimeout(fn,ms){if(ms!==9000)return scheduled={fn,ms}},
    clearTimeout(timer){if(scheduled===timer)scheduled=null},
    async api(action,{sessions,includeIdle},signal){
      assert.equal(action,'sessionActivity')
      assert.equal(includeIdle,true)
      assert.ok(sessions.length<=80)
      pages.push([...sessions])
      return respond([...sessions],signal)
    }
  })
  const off=ids.map(id=>ui.watchActivity56(id,row=>states.set(id,row?.state)))
  const close=()=>off.splice(0).forEach(fn=>fn())
  t.after(close)
  return {states,pages,doc,close,ui,select:id=>selected=id,delay:()=>scheduled?.ms,
    async next({real=false,late=0}={}){
      const {fn,ms}=scheduled
      scheduled=null
      if(real)await sleep(ms)
      now=real?Date.now():now+ms+late
      await fn()
    }}
}

async function cold(t,count,delegated){
  const f=fixture(t)
  const ws=f.ctx.workspaceRegistry.get()
  while(ws.sessionIds.length<count){
    const id='workspace-'+ws.sessionIds.length
    const session={id,header:{...f.main.session.header,id},snapshotEvents:()=>[]}
    ws.sessionIds.push(id)
    f.ctx.agents.set(id,{...f.main,id,session})
    f.room.workspace.usePreset(session,f.team)
  }
  const ids=[...ws.sessionIds],headers=new Map(ids.map(id=>[id,f.ctx.agents.get(id).session.header]))
  for(const [i,sid] of ids.slice(0,delegated).entries()){
    const job=await f.room.sessionPost(sid,{text:'核对交付',target:f.a})
    await f.pending(i+1)
    await f.deliver(job,'已完成核对')
  }
  await f.restart({dormant:true})
  await f.room.group.plan.recover()
  f.ctx.agents.clear()
  const seen={rooms:[],tails:[],open:0,peak:0}
  const events=[{type:'turn/start',data:{}},
    {type:'user/message',data:{id:'q',source:{kind:'user'},role:'user',content:[{type:'text',text:'问题'}]}},
    {type:'assistant/message',data:{message:{id:'m',content:[{type:'text',text:'已回答'}]}}},
    {type:'turn/end',data:{reason:{kind:'completed'}}}].map((e,seq)=>({...e,seq,time:Date.now()-5000+seq}))
  f.ctx.sessionQuery.observeSession=async id=>{
    seen.peak=Math.max(seen.peak,++seen.open)
    await Promise.resolve()
    return {header:headers.get(id),cursor:events.length-1,data:{readEvents:(a,b)=>{
      seen.tails.push(id)
      return events.slice(a,b)
    }},[Symbol.dispose](){seen.open--}}
  }
  const read=f.room.sessionInfo.bind(f.room)
  f.room.sessionInfo=async id=>{seen.rooms.push(id);return read(id)}
  const ui=sidebar(t,ids,batch=>listActivity(f.room,batch,true))
  return {f,ids,seen,ui,events,headers}
}

test('cold direct mentions verify every receipt on the first poll without opening any host history',async t=>{
  const n=Number(process.env.ACTIVITY_ROOMS||30)
  assert.ok(n>=30&&n<=80)
  const {f,ids,seen,ui}=await cold(t,n,n)
  const real=!!process.env.ACTIVITY_REALTIME
  const start=performance.now()
  const projection=t.mock.method(f.room.group,'projectActivity')
  assert.equal(ui.delay(),60)
  await ui.next({real})
  const elapsed=Math.round(performance.now()-start)
  assert.equal(ui.pages[0][0],ids.at(-1))
  assert.equal([...ui.states.values()].filter(x=>x==='done').length,n)
  assert.equal(ui.delay(),5000)
  const warm=performance.now()
  await ui.next()
  assert.equal([...ui.states.values()].filter(x=>x==='done').length,n)
  assert.equal(projection.mock.callCount(),0)
  assert.deepEqual(seen,{rooms:[],tails:[],open:0,peak:0})
  assert.equal(f.restores.length,0)
  assert.equal(f.calls.length,n)
  t.diagnostic(JSON.stringify({n,real,firstAndAllMs:elapsed,warmMs:Math.round(performance.now()-warm),reads:seen.tails.length,peak:seen.peak}))
})

test('80 dormant direct answers get ten bounded tail checks per pass, without full projections',async t=>{
  const {f,ids,seen,ui}=await cold(t,80,0)
  for(let i=0;i<8;i++){
    assert.equal(ui.delay(),60)
    await ui.next()
    assert.equal(seen.open,0)
    assert.equal(ui.states.get(ids.at(-1)),'done')
    assert.equal(seen.tails.length,10*(i+1))
  }
  assert.equal(seen.peak,2)
  assert.equal(new Set(seen.tails).size,80)
  assert.equal(seen.rooms.length,0)
  assert.equal(ui.delay(),5000)
  assert.equal(f.restores.length,0)
})

test('mixed cold rows keep selected direct answers in the first pass and read only unresolved tails',async t=>{
  const {ids,seen,ui}=await cold(t,30,12)
  for(let i=0;i<2;i++){
    const start=seen.tails.length
    await ui.next()
    assert.equal(seen.rooms.length,0)
    assert.ok(seen.tails.length-start<=10)
    assert.equal(seen.open,0)
    assert.equal(ui.states.get(ids.at(-1)),'done')
  }
  assert.equal(ui.delay(),5000)
  assert.equal(seen.peak,2)
  assert.equal(seen.tails[0],ids.at(-1))
  assert.equal(seen.tails.length,18)
  assert.deepEqual(new Set(seen.tails),new Set(ids.slice(12)))
  assert.equal([...ui.states.values()].filter(x=>x==='done').length,30)
})

test('a receipt change invalidates a fast result and an older failed mention stays pending',async t=>{
  const f=fixture(t)
  const first=await f.room.sessionPost('main',{text:'核对一',target:f.a})
  await f.pending(1)
  await f.deliver(first,'已交付')
  const row=async()=>(await listActivity(f.room,['main'],true)).entries[0]
  assert.equal((await row()).state,'done')
  f.db.sql('UPDATE group_deliveries SET accepted=NULL WHERE run=?',first.run)
  assert.equal((await row()).state,'attention')
  const next=await f.room.sessionPost('main',{text:'核对二',target:f.b})
  await f.pending(2)
  await f.deliver(next,'已交付')
  assert.equal((await row()).pending,1)
  assert.notEqual((await row()).state,'done')
})

test('two ignored aborts cannot starve healthy histories or publish their late result',async t=>{
  const {f,ids,seen,events}=await cold(t,30,0)
  const gate=Promise.withResolvers(),held=ids.slice(0,2)
  const original=f.ctx.sessionQuery.observeSession
  const signals=[]
  f.ctx.sessionQuery.observeSession=async(id,{signal,projectionMode})=>{
    assert.equal(projectionMode,'none')
    if(held.includes(id)){
      signals.push(signal)
      // One open and one page ignore cancellation independently.
      if(id===held[0])await gate.promise
      const ob=await original(id)
      if(id===held[1])ob.data.readEvents=async()=>{await gate.promise;return events}
      return ob
    }
    return original(id)
  }
  const poll=batch=>listActivity(f.room,batch,true)
  const first=Array.from({length:6},()=>poll(held))
  const healthy=ids.slice(2)
  for(let i=0;i<3;i++){
    const response=await poll(healthy)
    assert.equal(response.entries.filter(x=>x.state==='done').length,Math.min(28,10*(i+1)))
    assert.equal(response.deferred?.length||0,Math.max(0,28-10*(i+1)))
  }
  for(const r of await Promise.all(first)){
    assert.deepEqual(new Set(r.deferred.map(([s])=>s)),new Set(held))
    assert.ok(r.entries.every(x=>x.state==='checking'))
  }
  assert.equal(signals.length,2)
  assert.ok(signals.every(s=>s.aborted))
  assert.equal(seen.open,0)
  assert.equal(seen.tails.length,28)
  gate.resolve()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(seen.open,0)
  assert.equal(seen.tails.length,28,'a cancelled open never reads an event')
  f.ctx.sessionQuery.observeSession=original
  events.at(-1).data.reason.kind='error'
  assert.ok((await poll(held)).entries.every(x=>x.state==='failed'))
  assert.deepEqual(f.restores,[])
})

test('a saturated pool backs off, caps outstanding opens and drops the late observers after closing',async t=>{
  const {f,ids,seen,ui}=await cold(t,12,0)
  const original=f.ctx.sessionQuery.observeSession,gate=Promise.withResolvers(),signals=[]
  f.ctx.sessionQuery.observeSession=async(id,{signal})=>{
    signals.push(signal)
    await gate.promise
    return original(id)
  }
  await ui.next()
  assert.equal(ui.delay(),1600)
  for(let i=0;i<4;i++)await ui.next()
  assert.equal(signals.length,4)
  assert.ok([...ui.ui.activity56.values()].every(s=>s.value.historySlow))
  assert.ok(signals.every(s=>s.aborted))
  assert.equal(ui.delay(),1600)
  assert.ok([...ui.states.values()].every(s=>s!=='done'))
  await f.room.close()
  gate.resolve()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(seen.open,0)
  assert.equal(seen.tails.length,0)
})

test('cooperative timeouts do not monopolize the next poll or cause a fast retry loop',async t=>{
  const {f,ids,ui,seen}=await cold(t,12,0)
  ui.select(ids[0])
  const fast=f.ctx.sessionQuery.observeSession
  const slow=new Set(ids.slice(0,4)),attempts=[]
  let now=Date.now()
  t.mock.method(Date,'now',()=>now)
  f.ctx.sessionQuery.observeSession=async (id,options)=>{
    if(!slow.has(id))return fast(id,options)
    attempts.push(id)
    const {signal}=options
    const timeout=new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
    if(id===ids[1]){
      const ob=await fast(id,options)
      ob.data.readEvents=()=>timeout
      return ob
    }
    return timeout
  }
  await ui.next()
  assert.equal(ui.delay(),1600)
  assert.deepEqual(attempts,ids.slice(0,4))
  assert.ok(ids.every(id=>ui.states.get(id)==='checking'))
  assert.deepEqual(ids.filter(id=>ui.ui.activity56.get(id).value.historySlow),ids.slice(0,4))
  await ui.next()
  assert.deepEqual(attempts,ids.slice(0,4))
  assert.ok(ids.slice(4).every(id=>ui.states.get(id)==='done'))
  assert.equal(ui.delay(),1600)
  assert.equal(seen.open,0)
  assert.ok(seen.peak<=2)
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_claims').n,0)
  now+=4100
  f.ctx.sessionQuery.observeSession=fast
  await ui.next()
  assert.ok(ids.every(id=>ui.states.get(id)==='done'))
  assert.ok([...ui.ui.activity56.values()].every(s=>!s.value.historySlow))
  assert.equal(ui.delay(),5000)
  assert.deepEqual(f.restores,[])
})

test('expired timeouts rotate behind untouched histories even when every poll is far apart',async t=>{
  const {f,ids,seen}=await cold(t,14,0)
  const fast=f.ctx.sessionQuery.observeSession
  const attempts=[]
  let now=Date.now()
  t.mock.method(Date,'now',()=>now)
  // Mix cold rows with an expired result. Neither may be starved.
  await listActivity(f.room,[ids.at(-1)],true)
  now+=120000
  seen.tails.length=0
  f.ctx.sessionQuery.observeSession=async(id,{signal})=>{
    if(!ids.slice(0,4).includes(id))return fast(id)
    attempts.push(id)
    return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
  }
  await listActivity(f.room,ids,true)
  now+=60000
  const result=await listActivity(f.room,ids,true)
  assert.equal(result.entries.filter(row=>row.state==='done').length,10)
  assert.deepEqual(attempts,ids.slice(0,4))
  assert.deepEqual(seen.tails,ids.slice(4))
})

function historyClock(t){
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()})
  return async ms=>{
    await new Promise(resolve=>setImmediate(resolve))
    t.mock.timers.tick(ms)
    await new Promise(resolve=>setImmediate(resolve))
  }
}

for(const phase of ['open','page'])test('persistent 1250ms '+phase+' completes in background without starving fresh rows',async t=>{
  const {f,ids,seen}=await cold(t,12,0)
  const tick=historyClock(t),open=f.ctx.sessionQuery.observeSession
  const slow=ids[0],poll=(batch=[slow])=>listActivity(f.room,batch,true)
  let calls=0
  f.ctx.sessionQuery.observeSession=async(id,{signal})=>{
    if(id!==slow)return open(id)
    calls++
    const wait=()=>new Promise((resolve,reject)=>{
      const timer=setTimeout(resolve,1250)
      signal.addEventListener('abort',()=>{clearTimeout(timer);reject(signal.reason)},{once:true})
    })
    if(phase==='open')await wait()
    const ob=await open(id),page=ob.data.readEvents
    if(phase==='page')ob.data.readEvents=async(a,b)=>{await wait();return page(a,b)}
    return ob
  }
  const first=poll()
  await tick(1000)
  assert.equal((await first).entries[0].historySlow,true)
  await tick(3999)
  await poll()
  assert.equal(calls,1)
  await tick(1)
  let replies=0
  const retry=Array.from({length:12},()=>poll().then(r=>{replies++;return r}))
  await tick(100)
  assert.equal(replies,12,'a longer retry must not hold the sidebar request')
  assert.ok((await Promise.all(retry)).every(r=>r.entries[0].historySlow))
  assert.equal((await poll(ids.slice(1))).entries.filter(x=>x.state==='done').length,10)
  await tick(1150)
  assert.ok((await poll(ids)).entries.every(r=>r.state==='done'&&!r.historySlow))
  assert.equal(calls,2)
  await tick(60001)
  let response
  const refresh=poll().then(r=>response=r)
  await tick(100)
  assert.equal(response?.entries[0].state,'checking')
  await refresh
  await tick(1150)
  assert.equal((await poll()).entries[0].state,'done')
  assert.equal(calls,3,'a known slow refresh need not time out again')
  assert.equal(seen.open,0)
  assert.ok(seen.peak<=2)
  assert.deepEqual(f.restores,[])
})

test('four unresponsive host calls for half an hour stay bounded and recover after release',async t=>{
  const {f,ids,seen}=await cold(t,80,0)
  const tick=historyClock(t),gate=Promise.withResolvers(),open=f.ctx.sessionQuery.observeSession
  const poll=()=>listActivity(f.room,ids,true)
  let calls=0
  f.ctx.sessionQuery.observeSession=async id=>{calls++;await gate.promise;return open(id)}
  const pending=Array.from({length:8},poll)
  await tick(1000)
  await tick(1000)
  await Promise.all(pending)
  for(let i=0;i<30;i++){
    await tick(60000)
    const r=await poll()
    assert.equal(r.entries.length,80)
    assert.ok(r.entries.every(x=>x.state==='checking'&&x.historyUnavailable))
    assert.equal(calls,4)
  }
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_claims').n,0)
  gate.resolve()
  await tick(0)
  assert.equal(seen.open,0)
  assert.equal(seen.tails.length,0)
  for(let i=0;i<8;i++)await poll()
  assert.ok((await poll()).entries.every(x=>x.state==='done'&&!x.historySlow&&!x.historyUnavailable))
  assert.equal(seen.tails.length,80)
  assert.deepEqual(f.restores,[])
})

for(const changed of [false,true])test('timeout checkpoints only complete pages at the same revision, changed='+changed,async t=>{
  const {f,ids,events,headers}=await cold(t,2,0)
  const tick=historyClock(t),id=ids[0]
  const deep=[...events.slice(0,2),...Array(1200).fill({type:'step/start'}),...events.slice(2)]
  const reads=[]
  let revision=1
  f.ctx.sessionQuery.observeSession=async(id,{signal})=>({
    header:headers.get(id),cursor:deep.length-1,revision,data:{readEvents(a,b){
      reads.push(b)
      if(reads.length===2)return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
      return deep.slice(a,b)
    }}
  })
  const poll=()=>listActivity(f.room,[id],true)
  const first=poll()
  await tick(1000)
  assert.equal((await first).entries[0].historySlow,true)
  assert.deepEqual(reads,[1204,692])
  if(changed){
    revision++
    deep.at(-1).data.reason.kind='error'
  }
  await tick(4000)
  const result=await poll()
  assert.equal(result.entries[0].state,changed?'failed':'done')
  assert.deepEqual(reads.slice(2),changed?[1204]:[692,180])
})

test('late background data cannot replace a newly observed live answer, even with the same DB stamp',async t=>{
  const {f,ids,seen,events,headers}=await cold(t,2,0)
  const tick=historyClock(t),id=ids[0],gate=Promise.withResolvers()
  const open=f.ctx.sessionQuery.observeSession
  let n=0
  f.ctx.sessionQuery.observeSession=async(id,{signal})=>{
    if(!n++)return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
    const ob=await open(id)
    ob.data.readEvents=()=>gate.promise
    return ob
  }
  const poll=async()=>(await listActivity(f.room,[id],true)).entries[0]
  const first=poll()
  await tick(1000)
  assert.equal((await first).historySlow,true)
  await tick(4000)
  const retry=poll()
  await tick(100)
  assert.equal((await retry).historySlow,true)
  const latest=structuredClone(events)
  latest.at(-1).data.reason.kind='error'
  f.ctx.agents.set(id,{...f.main,id,status:'idle',session:{id,header:headers.get(id),snapshotEvents:()=>latest}})
  assert.equal((await poll()).state,'failed')
  f.ctx.agents.delete(id)
  gate.resolve(events)
  await tick(0)
  assert.equal((await poll()).state,'failed')
  assert.equal(seen.open,0)
  assert.equal(n,2)
})

test('long retries increase the time budget, back off, and stop on room shutdown',async t=>{
  const {f,ids,seen}=await cold(t,2,0)
  const tick=historyClock(t),opened=[]
  const open=f.ctx.sessionQuery.observeSession
  const poll=()=>listActivity(f.room,[ids[0]],true)
  f.ctx.sessionQuery.observeSession=async(id,{signal})=>{
    opened.push(signal)
    const ob=await open(id)
    ob.data.readEvents=()=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
    return ob
  }
  for(const [i,[budget,pause]] of [[1000,4000],[4000,8000],[12000,16000],[30000,30000]].entries()){
    const p=poll()
    await tick(budget-1)
    assert.equal(opened.length,i+1)
    assert.equal(opened[i].aborted,false)
    await tick(1)
    await p
    assert.equal(opened[i].aborted,true)
    assert.equal(seen.open,0)
    await tick(pause-1)
    const row=(await poll()).entries[0]
    assert.equal(row.state,'checking')
    assert.equal(!!row.historyUnavailable,i>=2)
    assert.equal(opened.length,i+1)
    await tick(1)
  }
  const last=poll()
  await tick(100)
  await last
  assert.equal(seen.open,1)
  await f.room.close()
  await tick(0)
  assert.equal(opened.at(-1).aborted,true)
  assert.equal(seen.open,0)
})

test('the sidebar skips long-unavailable rows on extra passes and refreshes them on the next regular poll',async t=>{
  let calls=0
  const ui=sidebar(t,['a','b','c'],sessions=>{
    const first=!calls++
    return {entries:sessions.map(session=>({session,...first&&session!=='c'?
      {state:'checking',historyUnavailable:session==='a'}:{state:'done'}})),deferred:first?[['a','tail'],['b','tail']]:[]}
  })
  await ui.next()
  assert.equal(ui.delay(),60)
  await ui.next()
  assert.deepEqual(ui.pages[1],['b'])
  assert.equal(ui.delay(),1600)
  await ui.next()
  assert.ok(ui.pages[2].includes('a'))
  assert.equal(ui.states.get('a'),'done')
  assert.equal(ui.delay(),5000)
})

test('prepared terminal refresh checks the host revision without replaying unchanged history',async t=>{
  const {f,ids,events,seen,headers}=await cold(t,12,0)
  const open=f.ctx.sessionQuery.observeSession,tick=historyClock(t)
  let identity=Symbol(),revision='first',mode='match',stats=0,opens=0
  // The host can supply a different proxy on each service lookup.
  f.ctx.get=name=>name==='sessionPersistence'?{identity,async stat(id,{signal}){
    stats++
    assert.equal(signal.aborted,false)
    if(mode==='throw')throw Error('unsupported')
    return {revision,header:headers.get(mode==='wrong'?ids[1]:id)}
  }}:undefined
  f.ctx.sessionQuery.observeSession=async id=>{
    opens++
    return {...await open(id),source:'prepared',revision}
  }
  const id=ids[0],poll=async()=> (await listActivity(f.room,[id],true)).entries[0]
  assert.equal((await poll()).state,'done')
  assert.deepEqual([stats,opens],[0,1])
  await tick(60001)
  assert.ok((await Promise.all(Array.from({length:6},poll))).every(row=>row.state==='done'))
  assert.deepEqual([stats,opens],[1,1])
  events.at(-1).data.reason.kind='error'
  revision='second'
  await tick(60001)
  assert.equal((await poll()).state,'failed')
  assert.deepEqual([stats,opens],[2,2])
  identity=Symbol()
  events.at(-1).data.reason.kind='aborted'
  await tick(60001)
  assert.equal((await poll()).state,'stopped')
  assert.deepEqual([stats,opens],[2,3])
  for(mode of ['wrong','throw']){
    await tick(60001)
    assert.equal((await poll()).state,'stopped')
  }
  assert.deepEqual([stats,opens,seen.open],[4,5,0])
  assert.deepEqual(f.restores,[])
})

test('80 unchanged prepared histories refresh by revision, only a new turn opens again',async t=>{
  const {f,ids,headers,seen}=await cold(t,80,0)
  const tick=historyClock(t),open=f.ctx.sessionQuery.observeSession
  const changed=new Set(),checks=[]
  const revision=id=>changed.has(id)?'new':'original'
  f.ctx.sessionPersistence={identity:Symbol(),async stat(id){
    checks.push(id)
    return {header:headers.get(id),revision:revision(id)}
  }}
  f.ctx.sessionQuery.observeSession=async id=>{
    const ob=await open(id),read=ob.data.readEvents
    if(changed.has(id))ob.data.readEvents=(a,b)=>{
      const events=read(a,b)
      events[events.length-1]={type:'turn/end',data:{reason:{kind:'error'}}}
      return events
    }
    return {...ob,source:'prepared',revision:revision(id)}
  }
  const drain=async()=>{
    let r
    for(let i=0;i<8;i++)r=await listActivity(f.room,ids,true)
    assert.ok(!r.deferred?.length)
    assert.equal(r.entries.length,ids.length)
    for(const row of r.entries)assert.equal(row.state,changed.has(row.session)?'failed':'done')
  }
  await drain()
  assert.equal(seen.tails.length,80)
  await tick(60001)
  await drain()
  assert.equal(new Set(checks).size,80)
  assert.equal(seen.tails.length,80)
  changed.add(ids[12])
  await tick(60001)
  await drain()
  assert.equal(checks.length,160)
  assert.deepEqual(seen.tails.slice(80),[ids[12]])
  assert.equal(seen.open,0)
  assert.deepEqual(f.restores,[])
})

test('a slow metadata refresh cannot revive a revoked route or publish after timeout',async t=>{
  const {f,ids,headers}=await cold(t,2,0)
  const [id]=ids,tick=historyClock(t),gate=Promise.withResolvers()
  const open=f.ctx.sessionQuery.observeSession
  let checks=0
  f.ctx.sessionPersistence={identity:Symbol(),stat(){checks++;return gate.promise}}
  f.ctx.sessionQuery.observeSession=async id=>({...await open(id),source:'prepared',revision:'r'})
  const poll=()=>listActivity(f.room,[id],true)
  assert.equal((await poll()).entries[0].state,'done')
  await tick(60001)
  const p=poll()
  await tick(1000)
  assert.equal((await p).entries[0].historySlow,true)
  assert.equal(checks,1)
  f.ctx.workspaceRegistry.archivedSessionIds.push(id)
  gate.resolve({revision:'r',header:headers.get(id)})
  await tick(0)
  assert.deepEqual((await poll()).entries,[])
  assert.deepEqual(f.restores,[])
})

test('prepared history is scanned in bounded slices, with no leases left between polls',async t=>{
  const {f,ids,events,headers}=await cold(t,12,0)
  const deep=[...events.slice(0,2),...Array(40000).fill({type:'step/start'}),...events.slice(2)]
  let leases=0,peak=0
  const top=new Map(),opens=new Map()
  f.ctx.sessionQuery.observeSession=async id=>{
    peak=Math.max(peak,++leases)
    opens.set(id,(opens.get(id)||0)+1)
    return {header:headers.get(id),source:'prepared',revision:'one',cursor:deep.length-1,
      data:{readEvents(a,b){
        assert.ok(b-a<=512)
        if(b===deep.length)top.set(id,(top.get(id)||0)+1)
        return deep.slice(a,b)
      }},[Symbol.dispose](){leases--}}
  }
  let r=await listActivity(f.room,ids,true)
  assert.ok(r.entries.every(row=>row.state==='checking'))
  for(let i=0;i<30&&r.deferred;i++){
    assert.equal(leases,0)
    r=await listActivity(f.room,ids,true)
  }
  assert.ok(r.entries.every(row=>row.state==='done'))
  assert.equal(leases,0)
  assert.ok(peak<=2)
  assert.ok(ids.every(id=>top.get(id)===1))
  assert.ok(ids.every(id=>opens.get(id)>=2))
  assert.deepEqual(f.restores,[])
})

test('an incomplete scan yields to later rows and resumes from its own cursor',async t=>{
  const {f,ids,events,headers}=await cold(t,12,0)
  const deep=[...events.slice(0,2),...Array(2500).fill({type:'step/start'}),...events.slice(2)]
  const pages=[]
  f.ctx.sessionQuery.observeSession=async id=>{
    const source=ids.indexOf(id)<10?deep:events
    return {header:headers.get(id),cursor:source.length-1,revision:'stable',
      data:{readEvents(a,b){pages.push([id,b]);return source.slice(a,b)}},[Symbol.dispose](){}}
  }
  const poll=()=>listActivity(f.room,ids,true)
  assert.equal((await poll()).deferred.length,12)
  assert.equal(pages.length,40)
  assert.equal((await poll()).deferred.length,2)
  assert.deepEqual(pages.slice(40,42).map(p=>p[0]),ids.slice(10))
  assert.ok((await poll()).entries.every(r=>r.state==='done'))
  assert.equal(pages.length,52)
  assert.equal(pages.filter(([id,b])=>id===ids[0]&&b===deep.length).length,1)
})

for(const prepared of [false,true])test('full sidebars drain deep histories without cursor churn, prepared='+prepared,async t=>{
  const count=Number(process.env.ACTIVITY_WINDOWS||2)
  assert.ok(Number.isInteger(count)&&count>=2&&count<=6)
  const {f,ids,events,headers}=await cold(t,count*80,0)
  const deep=[...events.slice(0,2),...Array(4500).fill({type:'step/start'}),...events.slice(2)]
  const reads=new Map()
  let open=0,peak=0,starts=0,opens=0
  f.ctx.sessionQuery.observeSession=async id=>{
    opens++
    peak=Math.max(peak,++open)
    return {header:headers.get(id),cursor:deep.length-1,revision:'stable',source:prepared?'prepared':undefined,
      data:{readEvents(a,b){
        if(b===deep.length)starts++
        reads.set(id,(reads.get(id)||0)+1)
        return deep.slice(a,b)
      }},[Symbol.dispose](){open--}}
  }
  const windows=Array.from({length:count},(_,i)=>ids.slice(i*80,i*80+80))
  const completed=new Set()
  let passes=0
  while(passes<36&&completed.size<ids.length){
    passes++
    const poll=batch=>listActivity(f.room,batch,true)
    const results=count===2?[await poll(windows[0]),await poll(windows[1])]:await Promise.all(windows.map(poll))
    for(const result of results)for(const row of result.entries)if(row.state==='done')completed.add(row.session)
    assert.equal(open,0)
  }
  t.diagnostic(JSON.stringify({prepared,completed:completed.size,passes,starts,opens,pages:[...reads.values()].reduce((a,b)=>a+b,0),peak}))
  assert.equal(completed.size,ids.length)
  assert.equal(reads.size,ids.length)
  assert.ok(starts<=ids.length*1.5,'excessive cold restarts')
  assert.ok(peak<=2)
  assert.deepEqual(f.restores,[])
})

test('a missing, stale, failed or mismatched preset cannot verify a dormant handoff',async t=>{
  const f=fixture(t)
  f.user('first','请核对原问题')
  const [job]=await f.send([item('核对记录')])
  await f.pending(1)
  await f.end('已派发')
  await f.deliver(job,'已交付')
  await f.end('需要核对')
  await f.restart({dormant:true})
  const tick=historyClock(t),header=f.main.session.header
  let disposed=0,reads=0
  f.ctx.sessionQuery.observeSession=async()=>({header,cursor:5,source:'prepared',revision:'one',
    data:{readEvents(){reads++;return []}},[Symbol.dispose](){disposed++}})
  for(const flags of [{values:{}},{asOfSeq:4},{error:undefined},{values:{agentPreset:'another-preset'}}]){
    f.ctx.sessionProjections={getProjections:()=>({asOfSeq:5,values:{agentPreset:header.agentPreset},...flags})}
    const row=(await listActivity(f.room,['main'],true)).entries[0]
    assert.notEqual(row.state,'done')
    assert.notEqual(row.state,'review')
    await tick(4001)
  }
  assert.equal(disposed,4)
  assert.equal(reads,0)
  assert.deepEqual(f.restores,[])
})

for(const source of ['legacy','prepared','snapshot','expired'])test('cold pending questions behind long history keep original proof, source='+source,async t=>{
  const prepared=source!=='legacy',snapshot=source==='snapshot'||source==='expired'
  const f=fixture(t)
  f.user('first','请核对原问题')
  const [job]=await f.send([item('核对记录')])
  await f.pending(1)
  await f.end('已派发')
  await f.deliver(job,'已交付')
  await f.end('需要核对')
  for(let i=0;i<1350;i++){
    f.log('turn/start')
    f.log('user/message',{id:'new'+i,source:{kind:'user'},content:[{type:'text',text:'私人问题'}]})
    f.log('assistant/message',{message:{id:'answer'+i,content:[{type:'text',text:'私人答复'}]}})
    f.log('turn/end',{reason:{kind:'completed'}})
  }
  const events=f.events.slice()
  await f.restart({dormant:true})
  let reads=0,disposed=0,opened=0,selected=0,snapshots=0,now=1
  t.mock.method(performance,'now',()=>now)
  if(snapshot){
    f.ctx.sessionPersistence={identity:Symbol(),stat(){throw Error('unexpected metadata read')}}
    f.ctx.sessionData={open(id,{mode,signal}){
      assert.equal(mode,'read')
      assert.equal(signal.aborted,false)
      snapshots++
      return {seq:events.length,header:f.main.session.header,readEvents(a,b){
        reads++
        if(source==='expired')now+=20
        return events.slice(a,b)
      }}
    }}
  }
  if(prepared)f.ctx.sessionProjections={getProjections(data,keys){
    selected++
    assert.deepEqual(keys,['agentPreset'])
    return {values:{agentPreset:f.main.session.header.agentPreset},asOfSeq:data.seq-1}
  }}
  f.ctx.sessionQuery.observeSession=async(id,options)=>{
    opened++
    assert.equal(options.projectionMode,prepared?'none':'all')
    return {header:f.main.session.header,cursor:events.length-1,revision:'one',source:prepared?'prepared':undefined,
      data:{seq:events.length,readEvents(a,b){
        if(source==='expired'&&reads===4)assert.equal(b,events.length)
        reads++
        assert.ok(b-a<=512)
        return events.slice(a,b)
      }},[Symbol.dispose](){disposed++}}
  }
  const full=t.mock.method(f.room,'sessionInfo')
  const poll=()=>listActivity(f.room,['main'],true)
  if(source==='expired'){
    assert.equal((await poll()).entries[0].state,'checking')
    assert.equal(reads,4)
    assert.equal(opened,0)
  }
  for(let i=1;!prepared&&i<=2;i++){
    const r=await poll()
    assert.equal(r.entries[0].state,'checking')
    assert.deepEqual(r.deferred,[['main','tail']])
    assert.equal(reads,i*4)
    assert.equal(disposed,opened)
  }
  const r=await poll(),row=r.entries[0]
  assert.equal(row.state,'review')
  assert.equal(row.pending,1)
  assert.doesNotMatch(JSON.stringify(r),/私人|原问题|核对记录/)
  assert.deepEqual(await poll(),r)
  assert.equal(snapshots,Number(snapshot))
  assert.equal(opened,source==='snapshot'?0:prepared?1:3)
  assert.equal(selected,source==='expired'?2:prepared?1:0)
  assert.equal(opened,disposed)
  assert.equal(full.mock.callCount(),0)
  assert.deepEqual(f.restores,[])
})

test('a room opened explicitly releases paged tool bodies, retaining error and dispatch evidence',async t=>{
  const {f,ids,headers}=await cold(t,2,0)
  let pages=0,disposed=0
  f.ctx.sessionQuery.observeSession=async id=>({header:headers.get(id),cursor:2047,data:{
    readEvents(a,b){
      pages++
      return Array.from({length:b-a},(_,i)=>({type:'tool/result',seq:i+a,data:{message:{
        toolCallId:'call-'+(i+a),isError:i===0,content:[{type:'text',text:i===1?
          '未派单，收件人没有本轮执行分支':Buffer.alloc(8192,65+i%20).toString()}]}}}))
    }
  },[Symbol.dispose](){disposed++}})
  const events=await f.room.group.events(ids[0])
  assert.equal(pages,4)
  assert.equal(disposed,1)
  assert.equal(events.length,2048)
  for(const [i,e] of events.entries()){
    const msg=e.data.message
    assert.equal(msg.isError,i%512===0)
    assert.equal(msg.toolCallId,'call-'+i)
    if(i%512===1)assert.match(msg.content[0].text,/未派单/)
    else assert.equal(msg.content.length,0)
  }
})

test('cold queue yields to normal polling on stalls, request errors, active changes and page hide',async t=>{
  let mode='defer'
  const ui=sidebar(t,['a','b','c','d','e'],async sessions=>{
    if(mode==='error')throw Error('offline')
    const deferred=mode==='defer'?sessions.slice(2):mode==='stall'?sessions:[]
    return {entries:sessions.map(session=>({session,state:deferred.includes(session)?'checking':'done'})),
      deferred:deferred.map(id=>[id,'room'])}
  })
  await ui.next()
  ui.select('d')
  mode='stall'
  await ui.next()
  assert.deepEqual(ui.pages[1],['d','b'])
  assert.equal(ui.delay(),1600)
  mode='defer'
  await ui.next()
  mode='error'
  await ui.next()
  assert.equal(ui.delay(),1600)
  mode='defer'
  await ui.next()
  await ui.next({late:1700})
  assert.equal(ui.pages.at(-1).length,5)
  ui.doc.hidden=true
  ui.doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(ui.delay(),undefined)
  ui.doc.hidden=false
  ui.doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(ui.delay(),60)
  mode='ready'
  await ui.next()
  assert.equal(ui.delay(),5000)
  ui.close()
  assert.equal(ui.delay(),undefined)
  assert.equal(ui.ui.activity56.size,0)
})

test('closing the last row aborts a deferred read and drops its late reply',async t=>{
  let signal
  const read=Promise.withResolvers()
  const ui=sidebar(t,['a','b','c'],(ids,s)=>{
    if(ids.length===3)return {entries:[{session:'a',state:'done'},{session:'b',state:'checking'}],deferred:[['b','room']]}
    signal=s
    return read.promise
  })
  await ui.next()
  const pending=ui.next()
  ui.close()
  assert.equal(signal.aborted,true)
  read.resolve({entries:[{session:'b',state:'done'}]})
  await pending
  assert.equal(ui.states.get('b'),'checking')
  assert.equal(ui.delay(),undefined)
})
