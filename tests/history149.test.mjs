import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {setTimeout as sleep} from 'node:timers/promises'
import {runInNewContext} from 'node:vm'
import {listActivity} from '../plugin/session-activity.js'
import {fixture} from './dispatch-fixture.mjs'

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
  return {f,ids,seen,ui}
}

test('cold delegated sessions prioritize selected row and drain only deferred snapshots without restoring agents',async t=>{
  const n=Number(process.env.ACTIVITY_ROOMS||30)
  assert.ok(n>=30&&n<=80)
  const {f,ids,seen,ui}=await cold(t,n,n)
  const real=!!process.env.ACTIVITY_REALTIME
  const start=performance.now()
  let waits=0
  for(let i=0;i<Math.ceil(n/2);i++){
    assert.equal(ui.delay(),60)
    if(i)waits+=ui.delay()
    await ui.next({real})
    assert.equal(seen.open,0)
    assert.equal(ui.states.get(ids.at(-1)),'done')
    assert.equal([...ui.states.values()].filter(x=>x==='done').length,Math.min(n,(i+1)*2))
  }
  assert.equal(seen.rooms.length,n)
  assert.equal(seen.rooms[0],ids.at(-1))
  assert.equal(new Set(seen.rooms).size,n)
  assert.ok(ui.pages.slice(1).every(p=>p.length<=2||p.length===n))
  assert.equal(ui.delay(),5000)
  const elapsed=Math.round(performance.now()-start)
  await ui.next()
  assert.equal(seen.rooms.length,n)
  assert.equal(seen.peak,2)
  assert.equal(f.restores.length,0)
  assert.equal(f.calls.length,n)
  t.diagnostic(JSON.stringify({n,real,waits,elapsed,pages:ui.pages.length-1,reads:seen.rooms.length,peak:seen.peak}))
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

test('mixed cold rows keep selected direct answers in the first pass and load each team once',async t=>{
  const {ids,seen,ui}=await cold(t,30,12)
  for(let i=0;i<6;i++){
    const start=seen.tails.length
    await ui.next()
    assert.equal(seen.rooms.length,2*(i+1))
    assert.ok(seen.tails.length-start<=10)
    assert.equal(seen.open,0)
    assert.equal(ui.states.get(ids.at(-1)),'done')
  }
  assert.equal(ui.delay(),5000)
  assert.equal(seen.peak,2)
  assert.equal(seen.tails.length,30)
  assert.equal(new Set(seen.tails).size,30)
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
