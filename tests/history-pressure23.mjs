// node --no-warnings tests/history-pressure23.mjs [../AgentTeams-0.144.22]
// Real SQLite + sidebar subscription code. Advance the clock for 30 minutes,
// slowing the host open on one row and an uncancellable page on the other.
import assert from 'node:assert/strict'
import test from 'node:test'
import {setImmediate as flush} from 'node:timers/promises'
import {runInNewContext} from 'node:vm'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

async function simulate(t,dir,baseline){
  const {fixture}=await import(new URL('tests/dispatch-fixture.mjs',dir))
  const {listActivity}=await import(new URL('plugin/session-activity.js',dir))
  const source=readFileSync(new URL('frontend/sessions/activity.js',dir),'utf8')
  const f=fixture(t),ids=['main','other']
  const headers=new Map(ids.map(id=>[id,f.ctx.agents.get(id).session.header]))
  await f.restart({dormant:true})
  await f.room.group.plan.recover()
  f.ctx.agents.clear()
  const start=Date.now()
  const events=[{type:'turn/start',data:{}},
    {type:'user/message',data:{id:'q',source:{kind:'user'}}},
    {type:'assistant/message',data:{message:{content:[{type:'text',text:'答复'}]}}},
    {type:'turn/end',data:{reason:{kind:'completed'}}}].map((e,seq)=>({...e,seq,time:start-5000+seq}))
  t.mock.timers.enable({apis:['Date','setTimeout'],now:start})
  let active=0,peak=0,opened=0,closed=0,aborts=0,polls=0
  const calls={main:0,other:0}
  f.ctx.sessionQuery.observeSession=async(id,{signal})=>{
    calls[id]++
    signal.addEventListener('abort',()=>aborts++,{once:true})
    if(id==='main')await new Promise((resolve,reject)=>{
      const timer=setTimeout(resolve,1250)
      signal.addEventListener('abort',()=>{clearTimeout(timer);reject(signal.reason)},{once:true})
    })
    opened++
    return {header:headers.get(id),cursor:events.length-1,revision:'v1',data:{async readEvents(a,b){
      if(id==='other')await new Promise(resolve=>setTimeout(resolve,1250))
      return events.slice(a,b)
    }},[Symbol.dispose](){closed++}}
  }
  const results=[],off=[]
  for(let i=0;i<3;i++){
    const doc=Object.assign(new EventTarget(),{hidden:false})
    const ui=runInNewContext(source+';({watchActivity56,badge56})',{
      document:doc,AbortController,Date,setTimeout,clearTimeout,iconPaths:{},
      h:(tag,props,...children)=>children.at(-1),
      async api(action,{sessions,includeIdle}){
        polls++
        peak=Math.max(peak,++active)
        try{return await listActivity(f.room,sessions,includeIdle)}finally{active--}
      }
    })
    for(const id of ids){
      const r={id}
      results.push(r)
      off.push(ui.watchActivity56(id,row=>{
        if(!row)return
        r.label=ui.badge56(row)
        if(row.historySlow){
          assert.equal(r.label,baseline?'读取较慢':'…')
          r.slow=true
        }
        if(r.label==='已完成')r.first??=Date.now()-start
      }))
    }
  }
  const tick=async ms=>{t.mock.timers.tick(ms);await flush()}
  for(let i=0;i<18000;i++)await tick(100)
  off.forEach(stop=>stop())
  for(let i=0;i<20;i++)await tick(100)
  assert.equal(active,0)
  assert.equal(opened,closed)
  assert.equal(peak,3)
  assert.ok(results.every(r=>r.slow))
  assert.deepEqual(f.restores,[])
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_claims').n,0)
  const recovered=results.filter(r=>r.first!=null)
  const firstAllMs=recovered.length===results.length?Math.max(...recovered.map(r=>r.first)):null
  t.diagnostic(JSON.stringify({baseline,minutes:30,windows:3,polls,peak,calls,aborts,firstAllMs,opened,closed}))
  if(baseline){
    assert.equal(recovered.length,0)
    assert.ok(aborts>100)
  }else{
    assert.equal(recovered.length,6)
    assert.ok(firstAllMs<=12000)
    assert.equal(aborts,2)
    assert.ok(Object.values(calls).every(n=>n>=25&&n<=32))
  }
}
if(process.argv[2])test('v0.144.22 reproduces starvation',t=>simulate(t,pathToFileURL(resolve(process.argv[2])+'/'),true))
test('slow sessions across three windows recover and survive thirty minutes of refreshes',t=>
  simulate(t,new URL('../',import.meta.url),false))
