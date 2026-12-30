// node --no-warnings tests/sidebar-benchmark21.mjs ../AgentTeams-0.144.20
// Compare equal cold caches, real SQLite restarts, and synthetic DSH tails.
// Times exclude browser rendering, transport and the sidebar's timer delays.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import test from 'node:test'

const root=pathToFileURL(resolve(process.argv[2]||'..')+'/')
const builds=[root,new URL('../',import.meta.url)]
const count=80,rounds=15
const median=values=>+values.toSorted((a,b)=>a-b)[Math.floor(values.length/2)].toFixed(2)

async function prepare(t,dir,delegated){
  const {fixture}=await import(new URL('tests/dispatch-fixture.mjs',dir))
  const {listActivity}=await import(new URL('plugin/session-activity.js',dir))
  const {version}=JSON.parse(readFileSync(new URL('plugin/package.json',dir),'utf8'))
  const f=fixture(t),ids=f.ctx.workspaceRegistry.get().sessionIds
  while(ids.length<count){
    const id='cold-'+ids.length
    const session={id,header:{...f.main.session.header,id},snapshotEvents:()=>[]}
    ids.push(id)
    f.ctx.agents.set(id,{...f.main,id,session})
    f.room.workspace.usePreset(session,f.team)
  }
  const headers=new Map(ids.map(id=>[id,f.ctx.agents.get(id).session.header]))
  if(delegated)for(const [i,id] of ids.entries()){
    const job=await f.room.sessionPost(id,{text:'核对交付',target:f.a})
    await f.pending(i+1)
    await f.deliver(job,'已完成核对')
  }
  const turn=[{type:'turn/start',data:{}},
    {type:'user/message',data:{id:'q',source:{kind:'user'},role:'user',content:[{type:'text',text:'问题'}]}},
    {type:'assistant/message',data:{message:{id:'m',content:[{type:'text',text:'答复'}]}}},
    {type:'turn/end',data:{reason:{kind:'completed'}}}].map((e,seq)=>({...e,seq,time:Date.now()-5000+seq}))
  f.ctx.agents.clear()
  const samples=[]
  async function sample(warmup){
    let reads=0,open=0,peak=0
    f.ctx.sessionQuery.observeSession=async id=>{
      peak=Math.max(peak,++open)
      await Promise.resolve()
      return {header:headers.get(id),cursor:turn.length-1,data:{
        readEvents(a,b){reads++;return turn.slice(a,b)}
      },[Symbol.dispose](){open--}}
    }
    const start=performance.now()
    await f.restart({dormant:true})
    await f.room.group.plan.recover()
    const ready=performance.now()
    assert.equal(reads,0)
    const poll=batch=>listActivity(f.room,batch,true)
    const first=await poll(ids)
    const firstMs=performance.now()-ready
    assert.equal(reads,delegated?0:10)
    assert.equal(first.entries.filter(row=>row.state==='done').length,delegated?count:10)
    const rest=first.deferred?.map(([id])=>id)||[]
    for(let i=0;i<rest.length;i+=10){
      const answer=await poll(rest.slice(i,i+10))
      assert.equal(answer.entries.filter(row=>row.state==='done').length,10)
    }
    const allMs=performance.now()-ready
    assert.equal((await poll(ids)).entries.filter(row=>row.state==='done').length,count)
    assert.equal(reads,delegated?0:count)
    assert.equal(peak,delegated?0:2)
    assert.equal(open,0)
    assert.deepEqual(f.restores,[])
    if(!warmup)samples.push({restartMs:ready-start,firstMs,allMs})
  }
  return {sample,report(){
    const medians=Object.fromEntries(Object.keys(samples[0]).map(k=>[k,median(samples.map(s=>s[k]))]))
    t.diagnostic(JSON.stringify({version,count,delegated,rounds,medians}))
  }}
}

for(const delegated of [false,true])test('paired sidebar timing, delegated='+delegated,async t=>{
  const pair=[]
  for(const dir of builds)pair.push(await prepare(t,dir,delegated))
  for(let i=0;i<rounds+2;i++){
    for(const build of pair)await build.sample(i<2)
    pair.reverse()
  }
  for(const build of pair.reverse())build.report()
})
