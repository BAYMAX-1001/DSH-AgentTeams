import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFileSync,writeFileSync,unlinkSync,utimesSync,realpathSync,mkdirSync,existsSync} from 'node:fs'
import {createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {checkWriterDelivery,reserveWriter,writerWaiting} from '../plugin/group-writers.js'
import {cacheRules} from '../plugin/skill-cache.js'

const names=['甲','乙','丙','丁']
const file='shared/sample-cache.json'
const base='{\n  "revision": 0,\n  "other": 0\n}\n'
const summary={name:'sample-refresh',provider:'test-fixture',description:'demo',invocation:{modelInvocable:true,userInvocable:true}}
async function setup(t,{cross=true,n=2,missing=false,mode='read',outside=false,options={},load=true,mandatory=false,firstClaim}={}){
  const skillTool=await import(pathToFileURL(createRequire(process.env.DSH_BIN).resolve('@deepseek-ai/dsh-tool-skill')))
  let path
  const f=await mergeHost(t,{file,base,beforePolicy(f){
    if(outside){
      mkdirSync(join(f.path,'demo'))
      path=join(f.path,'demo','shared.json')
      writeFileSync(path,base)
    }else path=f.pathname
    path=realpathSync.native(path)
    utimesSync(path,10,10)
    const rule={name:'demo',skill:summary.name,provider:summary.provider,scope:'test-scope',team:f.team,path,mode,ttlSeconds:120,...options}
    writeFileSync(join(f.path,'skill-cache.json'),JSON.stringify({version:1,entries:[rule]}))
    if(missing)unlinkSync(path)
  }})
  assert.ok(!existsSync(join(f.path,'skill-cache-state')))
  const ws=f.ctx.workspaceRegistry.get(),jobs=[],actors=[]
  for(const p of f.db.profiles().filter(p=>names.includes(p.name))){
    f.db.save({...p,skillMode:'selected',skills:[summary.name]},f.models)
  }
  let seq=0
  skillTool.apply({...f.ctx,on(){},workingDirectory:{...f.ctx.workingDirectory,host:()=>undefined},
    skills:{list:async()=>[summary],get:async()=>({...summary,content:'本地演示。只使用测试计数。'})}})
  const invoke=(agent,name,args={},signal=AbortSignal.timeout(6000))=>
    f.invokeNative({agent,name,callId:'demo-'+(++seq),arguments:args,signal})
  for(let i=0;i<n;i++){
    const sid=cross?(ws.sessionIds[i]||'sim-'+i):'main'
    if(!ws.sessionIds.includes(sid)){
      const session={id:sid,header:{...f.main.session.header,id:sid},snapshotEvents:()=>[]}
      ws.sessionIds.push(sid)
      f.ctx.agents.set(sid,{...f.main,id:sid,session})
      f.room.workspace.usePreset(session,f.team)
    }
    if(i&&cross){
      const route=f.room.group.current(sid)
      f.db.tx(()=>saveBinding(f.room,route,{path:f.repo,confirmed:true,scope:'session',locationVersion:locations(f.room,route).locationVersion}))
    }
    const job=await f.room.sessionPost(sid,{text:'@'+names[i%4]+' '+(mandatory?'必须修改 '+file:'处理演示数据'),
      ...mandatory&&{writeScopes:[file]},...!i&&firstClaim&&{writeScopes:[firstClaim]}})
    jobs.push({...job,sid})
  }
  await f.pending(n)
  for(const j of jobs){
    const a=f.agent(j)
    a.session.header.parentSession=j.sid
    actors.push(a)
    if(load)ok(await invoke(a,'skill',{name:summary.name}))
  }
  const run=(a,op='read',args={},signal)=>f.run(a,op,{file_path:path,...args},signal)
  const tool=(a,op,operation,signal)=>invoke(a,'skill_cache',{name:'demo',op,...operation&&{operation}},signal)
  return {f,jobs,actors,path,run,tool}
}
function ok(r){assert.equal(r.isError,false,r.error?.message);return r}
function fails(r,pattern){assert.equal(r.isError,true);if(pattern)assert.match(r.error.message,pattern)}
const proposal=n=>({content:base.replace('revision": 0','revision": '+n)})
const change={old_string:'"revision": 0',new_string:'"revision": 1'}
const revision=r=>Number(ok(r).content[0].text.match(/"revision": (\d+)/)[1])
const clear=f=>{
  for(const table of ['group_writer_checks','group_merge_conflicts','group_writer_queue'])
    assert.equal(f.db.get('SELECT COUNT(*) n FROM '+table).n,0,table)
}
const operationOf=r=>ok(r).value.match(/[\da-f-]{36}/)?.[0]
const holdDirectory=(f,job)=>f.db.tx(()=>reserveWriter(f.room,job.sid,job.run,
  {text:'',replace:job.run,supplement:true,observed:'shared'}))
for(const mode of ['read','explicit']){
  for(const cross of [false,true])test('no cache reservation under an existing directory claim '+mode+' cross='+cross,hostOptions,async t=>{
    const {f,jobs,actors:[a,b],run,tool}=await setup(t,{cross,mode,firstClaim:'shared'})
    const {slot}=cacheRules(f.path).byName.get('demo')
    const acquire=x=>mode==='explicit'?tool(x,'acquire'):run(x)
    fails(await acquire(b),/缓存写入范围已被占用/)
    assert.equal((await slot.status()).phase,'expired')
    assert.equal(f.text(),base)
    assert.ok(!writerWaiting(f.db,jobs[1].run))
    assert.deepEqual(f.db.all('SELECT paths FROM group_writer_claims ORDER BY generation').map(r=>JSON.parse(r.paths)),[['shared'],[]])
    const grant=await acquire(a)
    if(mode==='explicit'){
      ok(await tool(a,'begin',operationOf(grant)))
      assert.equal(revision(await run(a)),0)
    }else assert.equal(revision(grant),0)
    ok(await run(a,'write',proposal(1)))
    if(mode==='explicit')assert.match(ok(await tool(b,'acquire')).value,/^ready/)
    assert.equal(revision(await run(b)),1)
    assert.equal((await slot.status()).phase,'ready')
    assert.equal(f.db.get("SELECT count(*) n FROM workspace_tool_events WHERE name='write' AND state='done'").n,1)
    clear(f)
  })
  test('late exclusive owner cannot wait on a refresh it blocks '+mode,hostOptions,async t=>{
    const {f,jobs,actors:[a,b],run,tool}=await setup(t,{mode})
    if(mode==='explicit')ok(await tool(b,'begin',operationOf(await tool(b,'acquire'))))
    assert.equal(revision(await run(b)),0)
    holdDirectory(f,jobs[0])
    const write=run(b,'write',proposal(1))
    try{
      for(let n=0;n<100&&!writerWaiting(f.db,jobs[1].run);n++)await delay(10)
      assert.ok(writerWaiting(f.db,jobs[1].run))
      fails(await (mode==='read'?run(a):tool(a,'acquire')),/当前分工占用缓存/)
      assert.equal(f.text(),base)
      assert.equal((await cacheRules(f.path).byName.get('demo').slot.status()).phase,'refreshing')
    }finally{await f.deliver(jobs[0],'已完成')}
    ok(await write)
    assert.equal(JSON.parse(f.text()).revision,1)
    clear(f)
  })
}
test('exclusive scope arriving between acquire and begin returns the unstarted reservation',hostOptions,async t=>{
  const {f,jobs,actors:[a,b],run,tool}=await setup(t,{mode:'explicit'})
  const ticket=operationOf(await tool(b,'acquire'))
  holdDirectory(f,jobs[0])
  fails(await tool(b,'begin',ticket),/缓存写入范围已被占用/)
  assert.equal(f.text(),base)
  ok(await tool(a,'begin',operationOf(await tool(a,'acquire'))))
  assert.equal(revision(await run(a)),0)
  ok(await run(a,'write',proposal(1)))
  assert.equal(revision(await run(b)),1)
  clear(f)
})
for(const variant of ['write','edit','create','outside','same team'])test('27 old skill '+variant,hostOptions,async t=>{
  const missing=variant==='create',cross=variant!=='same team',n=cross?8:3
  const {f,jobs,actors,path,run}=await setup(t,{n,missing,cross,outside:variant==='outside'})
  let refreshes=0
  await Promise.all(actors.map(async a=>{
    const r=await run(a)
    if(r.isError)assert.match(r.error.message,/not found|does not exist|不存在|ENOENT/i)
    if(!r.isError&&revision(r)===1)return
    refreshes++
    await delay(40)
    ok(await (variant==='edit'?run(a,'edit',change):run(a,'write',proposal(1))))
  }))
  assert.equal(refreshes,1)
  assert.equal(JSON.parse(readFileSync(path)).revision,1)
  for(let pass=0;pass<3;pass++)
    assert.deepEqual(await Promise.all(actors.map(async a=>revision(await run(a)))),actors.map(()=>1))
  for(const j of jobs){
    checkWriterDelivery(f.room,j.sid,j.run)
    assert.equal((await f.deliver(j,'演示处理完成')).status,'done')
  }
  clear(f)
})

const idOf=r=>ok(r).value.match(/[\da-f-]{36}/)?.[0]
test('27 explicit refresh, single begin, 8 sessions, all reuse via native read',hostOptions,async t=>{
  const {f,actors,tool,run}=await setup(t,{mode:'explicit',n:8})
  fails(await run(actors[0]),/acquire/)
  let calls=0
  await Promise.all(actors.map(async a=>{
    const ticket=ok(await tool(a,'acquire'))
    if(ticket.value.startsWith('reserved')){
      const operation=idOf(ticket)
      assert.ok(operation)
      assert.match(ok(await tool(a,'begin',operation)).value,/^refresh/)
      calls++
      fails(await tool(a,'begin',operation))
      assert.match(ok(await tool(a,'acquire')).value,/pending/)
      assert.equal(revision(await run(a)),0)
      ok(await run(a,'write',proposal(1)))
    }else assert.match(ticket.value,/^ready/)
    assert.equal(revision(await run(a)),1)
    fails(await run(a,'write',proposal(2)),/资格/)
  }))
  assert.equal(calls,1)
  clear(f)
})
test('27 canceled reservation, lease ownership and native approval',hostOptions,async t=>{
  const {actors:[a,b],f,run,tool}=await setup(t,{mode:'explicit'})
  const id=idOf(await tool(a,'acquire'))
  fails(await tool(b,'begin',id))
  ok(await tool(a,'abort',id))
  const next=idOf(await tool(b,'acquire'))
  fails(await tool(a,'begin',id))
  ok(await tool(b,'begin',next))
  assert.equal(revision(await run(b)),0)
  f.gate=async(exec,cont)=>exec.name==='write'?{kind:'ask',reason:'native check'}:cont()
  let prompts=0
  f.approve=async()=>{prompts++;return 'rejected'}
  fails(await run(b,'write',proposal(1)))
  assert.equal(prompts,1)
  assert.equal(f.text(),base)
  ok(await tool(b,'abort',next))
  fails(await tool(a,'acquire'),/待核对/)
  clear(f)
})
for(const options of [{provider:'different'},{team:'different'},{members:['different']},{}])
test('27 access requires loaded skill and matching binding '+JSON.stringify(options),hostOptions,async t=>{
  const {f,actors:[a],tool,run}=await setup(t,{options,load:!!Object.keys(options).length})
  fails(await run(a),/有效授权/)
  fails(await tool(a,'acquire'),/有效授权/)
  fails(await run(a,'write',proposal(1)))
  assert.equal(f.text(),base)
  assert.ok(!existsSync(join(f.path,'skill-cache-state')))
  clear(f)
})
test('27 revocation and waiter cancellation do not break the owner or release a peer',hostOptions,async t=>{
  const {f,actors:[a,b,c,d],run,jobs}=await setup(t,{n:4})
  assert.equal(revision(await run(a)),0)
  const ctrl=new AbortController()
  const denied=run(b),cancelled=run(c,'read',{},ctrl.signal),waiting=run(d)
  await delay(60)
  ctrl.abort()
  f.ctx.workspaceRegistry.archivedSessionIds.push(jobs[1].sid)
  fails(await cancelled)
  fails(await denied,/授权|失效/)
  ok(await run(a,'edit',change))
  assert.equal(revision(await waiting),1)
  clear(f)
})
test('27 ordinary independent edits still merge and a real conflict survives cache success',hostOptions,async t=>{
  const {f,actors:[a,b,c,d],jobs,run}=await setup(t,{n:4})
  assert.equal(revision(await run(a)),0)
  const waiting=run(b)
  const file_path=join(f.repo,'business.txt')
  writeFileSync(file_path,'left=0\nright=0\n')
  for(const actor of [c,d])await f.ok(actor,'read',{file_path})
  await Promise.all([c,d].map((actor,i)=>f.ok(actor,'edit',{file_path,old_string:i?'right=0':'left=0',new_string:i?'right=2':'left=1'})))
  assert.equal(readFileSync(file_path,'utf8'),'left=1\nright=2\n')
  for(const actor of [c,d])await f.ok(actor,'read',{file_path})
  await f.ok(c,'edit',{file_path,old_string:'left=1',new_string:'left=3'})
  fails(await f.run(d,'edit',{file_path,old_string:'left=1',new_string:'left=4'}))
  ok(await run(a,'write',proposal(1)))
  assert.equal(revision(await waiting),1)
  assert.equal(readFileSync(file_path,'utf8'),'left=3\nright=2\n')
  assert.throws(()=>checkWriterDelivery(f.room,jobs[3].sid,jobs[3].run),/文件合并待核对/)
  assert.equal(f.db.get('SELECT path FROM group_merge_conflicts').path,'business.txt')
})
test('27 cache hit is never proof of a mandatory contribution',hostOptions,async t=>{
  const {f,actors:[a,b],jobs,run}=await setup(t,{mandatory:true})
  ok(await run(a))
  ok(await run(a,'write',proposal(1)))
  assert.equal(revision(await run(b)),1)
  assert.throws(()=>checkWriterDelivery(f.room,jobs[1].sid,jobs[1].run),/必改/)
  clear(f)
})
test('27 different fields of the same cache never get spliced, even during approval',hostOptions,async t=>{
  const {f,actors:[a],run}=await setup(t)
  ok(await run(a))
  f.gate=async(exec,cont)=>exec.name==='write'?{kind:'ask',reason:'native check'}:cont()
  f.approve=async()=>{writeFileSync(f.pathname,base.replace('other": 0','other": 9'));return 'allowed-once'}
  fails(await run(a,'write',proposal(1)))
  assert.deepEqual(JSON.parse(f.text()),{revision:0,other:9})
  assert.equal(f.db.get('SELECT COUNT(*) n FROM group_writer_checks').n,0)
})


test('27 explicit owner must observe the active generation before publishing',hostOptions,async t=>{
  const {f,actors:[a],run,tool}=await setup(t,{mode:'explicit'})
  const key=idOf(await tool(a,'acquire'))
  ok(await tool(a,'begin',key))
  fails(await run(a,'write',proposal(1)),/本次刷新/)
  ok(await run(a))
  ok(await run(a,'write',proposal(1)))
  fails(await run(a,'write',proposal(2)),/资格/)
  assert.equal(JSON.parse(f.text()).revision,1)
  clear(f)
})
for(const mode of ['read','explicit'])
test('27 live burst '+mode,{...hostOptions,timeout:240000},async t=>{
  const {cacheRules}=await import('../plugin/skill-cache.js')
  const rounds=Number(process.env.CACHE_LIVE_ROUNDS||4),n=8
  const {f,actors,run,jobs,tool}=await setup(t,{n,mode})
  const {slot}=cacheRules(f.path).byName.get('demo')
  let calls=0
  for(let i=1;i<=rounds;i++){
    if(i>1)await slot.reconcile((await slot.status()).revision,false)
    const batch=[...actors.slice(i%n),...actors.slice(0,i%n)]
    await Promise.all(batch.map(async a=>{
      if(mode==='explicit'){
        const ticket=ok(await tool(a,'acquire'))
        if(ticket.value.startsWith('ready')){assert.equal(revision(await run(a)),i);return}
        ok(await tool(a,'begin',idOf(ticket)))
      }
      const seen=revision(await run(a))
      if(seen===i)return
      assert.equal(seen,i-1)
      calls++
      await delay(12)
      if(i%2===0)ok(await run(a,'edit',{old_string:'"revision": '+seen,new_string:'"revision": '+i}))
      else ok(await run(a,'write',proposal(i)))
    }))
    assert.equal(JSON.parse(f.text()).revision,i)
    assert.equal(calls,i)
    clear(f)
  }
  for(const j of jobs)assert.equal((await f.deliver(j,'演示处理完成')).status,'done')
  t.diagnostic(JSON.stringify({mode,rounds,requests:rounds*n,writes:calls,deliveries:jobs.length}))
})
