import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {setImmediate as flush} from 'node:timers/promises'
import {fixture} from './dispatch-fixture.mjs'
import {listActivity,invalidateActivity} from '../plugin/session-activity.js'
import {join} from 'node:path'

const source=readFileSync(new URL('../frontend/sessions/activity.js',import.meta.url),'utf8')
const area=()=>({getItem(){return this.text},setItem(_,text){this.text=text}})
function windowView(t,ids,respond,storage=area(),auto=false){
  const doc=Object.assign(new EventTarget(),{hidden:!auto})
  const ui=runInNewContext(source+';({watchActivity56,pollActivity56,badge56})',{
    document:doc,AbortController,setTimeout,clearTimeout,Date,localStorage:storage,
    iconPaths:{},h:(_,props,...children)=>children.at(-1),
    api:(action,body)=>{
      assert.equal(action,'sessionActivity')
      assert.ok(body.background&&body.includeIdle&&body.sessions.length<=80)
      return respond(body.sessions)
    }
  })
  const rows=new Map(),labels=new Map()
  const off=ids.map(id=>ui.watchActivity56(id,row=>{
    rows.set(id,row)
    const changes=labels.get(id)||[]
    const label=row&&ui.badge56(row)
    if(!changes.length||changes.at(-1).label!==label)changes.push({label,time:Date.now()})
    labels.set(id,changes)
  }))
  const close=()=>off.splice(0).forEach(stop=>stop())
  t.after(close)
  return {close,rows,labels,poll:()=>ui.pollActivity56(),label:id=>labels.get(id).at(-1).label}
}
async function setup(t,count=2){
  const f=fixture(t),ws=f.ctx.workspaceRegistry.get()
  for(let i=ws.sessionIds.length;i<count;i++){
    const id='room-'+i,session={id,header:{...f.main.session.header,id},snapshotEvents:()=>[]}
    ws.sessionIds.push(id)
    f.ctx.agents.set(id,{...f.main,id,session})
    f.room.workspace.usePreset(session,f.team)
  }
  const ids=[...ws.sessionIds],headers=new Map(ids.map(id=>[id,f.ctx.agents.get(id).session.header]))
  await f.restart({dormant:true})
  f.ctx.agents.clear()
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()})
  const tick=async ms=>{await flush();t.mock.timers.tick(ms);await flush()}
  const seen={opens:[],stats:[],active:0,peak:0,closed:0,aborts:0}
  const control={delay:()=>0,revision:'one',reason:'completed'}
  const pause=async(id,phase,signal)=>{
    const ms=control.delay(id,phase)
    if(!ms)return
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(resolve,ms)
      signal.addEventListener('abort',()=>{
        seen.aborts++
        if(control.ignoreAbort)return
        clearTimeout(timer);reject(signal.reason)
      },{once:true})
    })
  }
  f.ctx.sessionPersistence={identity:Symbol(),async stat(id,{signal}){
    seen.stats.push(id)
    await pause(id,'stat',signal)
    return {revision:control.revision,header:headers.get(id)}
  }}
  f.ctx.sessionQuery.observeSession=async(id,{signal})=>{
    seen.opens.push(id)
    seen.peak=Math.max(seen.peak,++seen.active)
    try{await pause(id,'open',signal)}catch(e){seen.active--;throw e}
    const events=[{type:'turn/start',data:{}},{type:'user/message',data:{id:'u',source:{kind:'user'}}},
      {type:'assistant/message',data:{message:{content:[{type:'text',text:'PRIVATE'}]}}},
      {type:'turn/end',data:{reason:{kind:control.reason}}}]
    if(control.deep)events.splice(2,0,...Array(4500).fill({type:'step/start'}))
    return {header:headers.get(id),source:'prepared',cursor:events.length-1,revision:control.revision,
      data:{async readEvents(a,b){if(b===events.length)await pause(id,'page',signal);return events.slice(a,b)}},
      [Symbol.dispose](){seen.closed++;seen.active--}}
  }
  const poll=list=>listActivity(f.room,list,true,true)
  return {f,ids,seen,tick,control,poll}
}

test('twelve slow histories across six windows share reads and never flicker on refresh',async t=>{
  const {f,ids,seen,tick,control,poll}=await setup(t,12)
  const storage=area(),start=Date.now()
  control.delay=(id,phase)=>phase==='stat'||phase===(ids.indexOf(id)%2?'page':'open')?1250:0
  const tabs=Array.from({length:6},()=>windowView(t,ids,poll,storage,true))
  assert.equal(seen.opens.length,0)
  assert.equal(storage.text,undefined)
  for(let i=0;i<65;i++)await tick(100)
  const last=Math.max(...tabs.flatMap(w=>ids.map(id=>w.labels.get(id).at(-1).time-start)))
  assert.equal(seen.opens.length,12)
  assert.equal(new Set(seen.opens).size,12)
  assert.ok(seen.peak>=2&&seen.peak<=4)
  assert.equal(seen.aborts,0)
  assert.equal(seen.active,0)
  assert.ok(last<=6000)
  const prolonged=process.env.ACTIVITY_MINUTES==='30'
  for(let i=0;i<(prolonged?17935:620);i++)await tick(100)
  if(prolonged){
    for(const id of ids){
      const count=seen.stats.filter(s=>s===id).length
      assert.ok(count>=30&&count<=40,'metadata checks per session: '+count)
    }
  }else assert.equal(seen.stats.length,12)
  assert.equal(seen.opens.length,12)
  assert.equal(seen.closed,12)
  for(const tab of tabs)for(const id of ids)assert.deepEqual(tab.labels.get(id).map(e=>e.label),['…','已完成'])
  assert.doesNotMatch(storage.text,/PRIVATE|main|room-|binding|session|team/)
  assert.deepEqual(f.restores,[])
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_claims').n,0)
  t.diagnostic(JSON.stringify({windows:tabs.length,last,peak:seen.peak,opens:seen.opens.length,stats:seen.stats.length}))
})

test('a fast row bypasses slow opens, expired proof is withdrawn when a new revision is known',async t=>{
  const {ids,seen,tick,control,poll}=await setup(t,6)
  control.delay=(id,phase)=>phase==='open'&&ids.indexOf(id)<2?2500:0
  const ui=windowView(t,ids,poll)
  await ui.poll()
  assert.equal(seen.opens.length,0)
  await tick(250)
  await tick(0)
  await tick(0)
  await ui.poll()
  assert.equal(ui.label(ids.at(-1)),'已完成')
  assert.equal(ui.label(ids[0]),'…')
  await tick(2500)
  await ui.poll()
  assert.equal(ui.label(ids[0]),'已完成')
  control.delay=(id,phase)=>phase==='stat'?1250:500
  control.revision='two'
  control.reason='error'
  await tick(61000)
  await ui.poll()
  assert.equal(ui.label(ids[0]),'已完成')
  assert.equal(ui.rows.get(ids[0]).state,'checking')
  await tick(1300)
  await ui.poll()
  assert.equal(ui.label(ids[0]),'…')
  await tick(500)
  await tick(500)
  await ui.poll()
  assert.equal(ui.label(ids[0]),'失败')
})

test('reopening after a restart validates the route before displaying the saved badge',async t=>{
  const {f,ids,tick,poll,control}=await setup(t)
  const storage=area(),first=windowView(t,ids,poll,storage)
  await first.poll()
  await tick(0)
  await first.poll()
  assert.equal(first.label('main'),'已完成')
  first.close()
  await f.restart({dormant:true})
  f.ctx.agents.clear()
  control.delay=(_,phase)=>phase==='open'?2500:0
  const next=windowView(t,ids,poll,storage)
  assert.equal(next.label('main'),'…')
  await next.poll()
  assert.equal(next.label('main'),'已完成')
  assert.ok(next.rows.get('main').preview)
  f.ctx.workspaceRegistry.archivedSessionIds.push('main')
  await next.poll()
  assert.equal(next.rows.get('main'),undefined)
  await tick(3000)
  await next.poll()
  assert.equal(next.rows.get('main'),undefined)
  assert.equal(f.restores.length,0)
})

test('saved hints never override a new revision, an active request, lost access or unavailable history',async t=>{
  const storage=area()
  const id='only',key='a'.repeat(64),next='b'.repeat(64)
  let result
  const open=()=>windowView(t,[id],()=>result,storage)
  const send=async(ui,state,fields={})=>{
    result={background:true,entries:[{session:id,state,team:'SECRET',bindingId:'binding',badgeVersion:key,
      items:[{name:'SENSITIVE'}],...fields}],deferred:state==='checking'?[[id,'tail']]:[]}
    await ui.poll()
    return ui.label(id)
  }
  const ui=open()
  assert.equal(await send(ui,'review',{pending:2}),'待验收 2')
  assert.doesNotMatch(storage.text,/SECRET|SENSITIVE|binding|only/)
  const other=open()
  assert.equal(await send(other,'checking',{historySlow:true}),'待验收 2')
  assert.equal(await send(other,'checking',{badgeVersion:next}),'…')
  assert.equal(await send(other,'review',{pending:2}),'待验收 2')
  assert.equal(await send(other,'running'),'运行中')
  assert.equal(await send(other,'checking'),'…')
  assert.equal(await send(other,'input'),'待补充')
  assert.equal(await send(other,'checking',{historyUnavailable:true}),'历史暂不可用')
  assert.equal(await send(other,'checking'),'…')
  await send(other,'done')
  result=Promise.reject(Object.assign(Error('denied'),{status:403}))
  await other.poll()
  assert.equal(other.rows.get(id),undefined)
  assert.equal(await send(open(),'checking'),'…')
})

test('blocked reads cannot fill more than four slots or revive stale state after shutdown',async t=>{
  const {f,ids,tick,seen,control,poll}=await setup(t,20)
  control.delay=()=>120000
  control.ignoreAbort=true
  await poll(ids)
  await tick(250)
  await tick(0)
  for(let n=0;n<40;n++){await tick(1000);await poll(ids)}
  assert.equal(seen.peak,4)
  assert.equal(seen.opens.length,4)
  assert.ok((await poll(ids)).entries.every(r=>r.historyUnavailable))
  await f.room.close()
  await tick(120000)
  assert.equal(seen.active,0)
  assert.equal(seen.closed,4)
  assert.equal(seen.opens.length,4)
  assert.deepEqual(f.restores,[])
})

test('a previously unseen device uses only a route-checked display hint after a backend restart',async t=>{
  const {f,ids,tick,poll,control,seen}=await setup(t,8)
  const first=windowView(t,ids,poll)
  await first.poll()
  for(let i=0;i<12;i++)await tick(10)
  await first.poll()
  assert.ok(ids.every(id=>first.label(id)==='已完成'))
  first.close()
  await f.restart({dormant:true})
  f.ctx.agents.clear()
  const file=readFileSync(join(f.db.base,'sidebar-hints.json'),'utf8')
  assert.equal(JSON.parse(file).length,ids.length)
  assert.doesNotMatch(file,/PRIVATE|main|room-|binding|session|team/)
  control.delay=()=>1800
  control.reason='error'
  const device=windowView(t,ids,poll)
  assert.equal(seen.opens.length,ids.length)
  await device.poll()
  for(let i=0;i<50&&!device.rows.get('main')?.preview;i++){await flush();await device.poll()}
  for(const id of ids){
    assert.equal(device.label(id),'已完成')
    assert.equal(device.rows.get(id).state,'checking')
    assert.equal(device.rows.get(id).items.length,0)
    assert.ok(device.rows.get(id).preview)
  }
  f.ctx.workspaceRegistry.archivedSessionIds.push(ids.at(-1))
  await tick(200)
  await device.poll()
  assert.equal(device.rows.get(ids.at(-1)),undefined)
  for(let i=0;i<100;i++)await tick(100)
  await device.poll()
  assert.equal(device.label('main'),'失败')
  assert.ok(!device.rows.get('main').preview)
  assert.deepEqual(f.restores,[])
})

test('native turns invalidate the terminal badge before TTL even without a plugin write',async t=>{
  const {f,ids,tick,poll,control}=await setup(t)
  const ui=windowView(t,ids,poll)
  await ui.poll();await tick(0);await ui.poll()
  assert.equal(ui.label('main'),'已完成')
  invalidateActivity(f.room,'main')
  control.reason='error'
  await ui.poll()
  assert.equal(ui.label('main'),'…')
  assert.ok(!ui.rows.get('main').preview)
  await tick(0);await ui.poll()
  assert.equal(ui.label('main'),'失败')
  assert.equal(ui.label(ids[1]),'已完成')
  assert.deepEqual(f.restores,[])
})

test('failed opens are distinguishable from empty sessions and recover automatically',async t=>{
  const {f,ids,tick,poll}=await setup(t)
  const ui=windowView(t,ids,poll)
  const open=f.ctx.sessionQuery.observeSession
  f.ctx.sessionQuery.observeSession=async()=>{throw Error('disk')}
  await ui.poll();await tick(0);await ui.poll()
  assert.equal(ui.label('main'),'历史暂不可用')
  f.ctx.sessionQuery.observeSession=open
  await tick(4100);await ui.poll();await tick(0);await ui.poll()
  assert.equal(ui.label('main'),'已完成')
})

test('a stalled first page cannot block later pages and a timed out request recovers',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()})
  const ids=Array.from({length:201},(_,n)=>'s'+n)
  let slow=true,active=0,peak=0
  const ui=runInNewContext(source+';({watchActivity56,pollActivity56,activity56})',{
    document:Object.assign(new EventTarget(),{hidden:true}),AbortController,setTimeout,clearTimeout,Date,
    async api(_,body,signal){
      peak=Math.max(peak,++active)
      try{
        if(slow&&body.sessions.includes('s0'))await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('timeout'))))
        return {background:true,entries:body.sessions.map(session=>({session,state:'done',items:[]}))}
      }finally{active--}
    }
  })
  const off=ids.map(id=>ui.watchActivity56(id,()=>{}))
  t.after(()=>off.forEach(stop=>stop()))
  const state=id=>ui.activity56.get(id).value
  for(let n=0;n<5;n++){
    const poll=ui.pollActivity56()
    await flush()
    assert.equal(state('s200').state,'done')
    assert.equal(active,1)
    t.mock.timers.tick(9000)
    await poll
  }
  assert.equal(peak,2)
  assert.ok(state('s0').historyUnavailable)
  slow=false
  await ui.pollActivity56()
  assert.ok(ids.every(id=>state(id).state==='done'))
})

test('virtualized rows mounting continuously do not debounce the whole first page',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()})
  const calls=[],doc=Object.assign(new EventTarget(),{hidden:false})
  const ui=runInNewContext(source+';({watchActivity56})',{document:doc,AbortController,setTimeout,clearTimeout,Date,
    api:async(_,body)=>{calls.push(body.sessions);return {entries:[],background:true}}})
  const off=[]
  t.after(()=>off.forEach(stop=>stop()))
  for(let n=0;n<40;n++){
    off.push(ui.watchActivity56('r'+n,()=>{}))
    t.mock.timers.tick(20);await flush()
    if(n===2)assert.equal(calls[0]?.length,3)
  }
  assert.ok(calls.length>1&&calls.length<16)
})

if(process.env.ACTIVITY_STRESS==='1')for(const overlap of [false,true])
test('concurrent large sidebars, mixed slow disk and deep turns, overlap='+overlap,async t=>{
  const count=overlap?80:640
  const {f,ids,seen,tick,control,poll}=await setup(t,count)
  const storage=area(),start=Date.now()
  control.deep=true
  control.delay=(id,phase)=>{
    const n=ids.indexOf(id)
    if(phase==='stat')return 0
    if(n%13===0&&phase==='page')return 1250
    if(n%10===0&&phase==='open')return 1350
    return 0
  }
  const tabs=Array.from({length:8},(_,n)=>windowView(t,overlap?ids:ids.slice(n*80,n*80+80),poll,storage,true))
  const complete=()=>tabs.every(tab=>[...tab.rows.values()].every(row=>row?.state==='done'))
  for(let n=0;n<1400&&!complete();n++){
    await tick(50)
    for(let turn=0;turn<12;turn++)await flush()
  }
  const last=Date.now()-start
  t.diagnostic(JSON.stringify({windows:tabs.length,count,last,peak:seen.peak,opens:seen.opens.length,
    closed:seen.closed,aborts:seen.aborts,persisted:JSON.parse(storage.text||'[]').length}))
  assert.ok(complete())
  assert.equal(seen.opens.length,count)
  assert.equal(seen.closed,count)
  assert.equal(seen.active,0)
  assert.ok(seen.peak<=4)
  assert.equal(seen.aborts,0)
  assert.equal(JSON.parse(storage.text).length,count)
  for(const tab of tabs)for(const trace of tab.labels.values())assert.deepEqual(trace.map(e=>e.label),['…','已完成'])
  assert.deepEqual(f.restores,[])
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_claims').n,0)
})
