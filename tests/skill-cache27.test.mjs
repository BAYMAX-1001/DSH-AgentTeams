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
    if(mode!=='legacy')writeFileSync(join(f.path,'skill-cache.json'),JSON.stringify({version:1,entries:[rule]}))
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
  for(const table of ['group_writer_checks','group_merge_conflicts','group_writer_queue','group_cache_holds'])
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
  test('29 a later directory cannot get ahead of the active refresh '+mode,hostOptions,async t=>{
    const {f,jobs,actors:[a,b],run,tool}=await setup(t,{mode})
    if(mode==='explicit')ok(await tool(b,'begin',operationOf(await tool(b,'acquire'))))
    assert.equal(revision(await run(b)),0)
    assert.throws(()=>holdDirectory(f,jobs[0]),/等待/)
    const later=await f.room.sessionPost(jobs[0].sid,{text:'@丙 整理 shared 目录',writeScopes:['shared']})
    assert.ok(f.db.get('SELECT 1 FROM group_writer_queue WHERE run=?',later.run))
    const waiting=mode==='read'?run(a):tool(a,'acquire')
    assert.equal((await cacheRules(f.path).byName.get('demo').slot.status()).phase,'refreshing')
    ok(await run(b,'write',proposal(1)))
    ok(await waiting)
    assert.equal(JSON.parse(f.text()).revision,1)
    await f.deliver(jobs[1],'已完成')
    await f.pending(3)
    assert.equal(f.calls.filter(x=>x.task.run===later.run).length,1)
    await f.deliver(later,'已完成')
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


for(const mode of ['read','explicit'])for(const missing of [true,false])
test('29 delayed owner wakes followers on a cold or empty file '+mode+' '+missing,hostOptions,async t=>{
  const {f,actors:[a,b],run,tool}=await setup(t,{mode,missing,firstClaim:file})
  if(!missing)writeFileSync(f.pathname,'')
  const acquire=x=>mode==='read'?run(x):tool(x,'acquire')
  const waiter=acquire(b)
  await delay(90)
  if(mode==='explicit')ok(await tool(a,'begin',operationOf(await acquire(a))))
  const r=await run(a)
  if(missing)fails(r,/not found|不存在|ENOENT/i)
  else ok(r)
  ok(await run(a,'write',proposal(1)))
  ok(await waiter)
  assert.equal(revision(await run(b)),1)
  clear(f)
})
for(const missing of [false,true])test('29 unregistered read-first cache, independent native reads '+missing,hostOptions,async t=>{
  const {f,actors,run}=await setup(t,{n:8,mode:'legacy',missing})
  let starts=0
  await Promise.all(actors.map(async a=>{
    const r=await run(a)
    if(r.isError)fails(r,/not found|不存在|ENOENT/i)
    else if(revision(r)===1)return
    starts++
    await delay(120)
    ok(await run(a,missing?'write':'edit',missing?proposal(1):change))
  }))
  assert.equal(starts,1)
  assert.equal(JSON.parse(f.text()).revision,1)
  assert.equal(f.db.get("SELECT count(*) n FROM workspace_tool_events WHERE name='read'").n,8)
  assert.ok(!existsSync(join(f.path,'skill-cache-state')))
  clear(f)
})
test('29 only the active refresh owner can run its normal helper under the repository guard',hostOptions,async t=>{
  const {f,actors:[a,b],run}=await setup(t)
  const {defineTool}=await import(pathToFileURL(createRequire(process.env.DSH_BIN).resolve('@deepseek-ai/dsh-tools')))
  let calls=0
  f.ctx.tools.register(defineTool({name:'pwsh',description:'in-memory test double',
    parameters:{command:{type:'string',required:true},file_path:{type:'string'}},
    output:{schema:{type:'string'},render:(_,value)=>[{type:'text',text:value}]},
    async execute(){
      calls++
      assert.equal(f.db.get('SELECT count(*) n FROM group_main_writes').n,1)
      return 'simulation'
    }}))
  ok(await run(a))
  const helper=x=>f.run(x,'pwsh',{command:'mock-refresh'})
  fails(await helper(b),/共享仓库/)
  ok(await helper(a))
  assert.equal(calls,1)
  ok(await run(a,'write',proposal(1)))
  assert.equal(revision(await run(b)),1)
  clear(f)
})
test('29 no stale publish after expiration during approval',hostOptions,async t=>{
  const {f,jobs,actors:[a,b],run}=await setup(t,{options:{leaseSeconds:1}})
  ok(await run(b))
  assert.throws(()=>holdDirectory(f,jobs[0]),/等待/)
  f.gate=async(exec,cont)=>exec.name==='write'?{kind:'ask',reason:'check'}:cont()
  f.approve=async()=>{await delay(1150);return 'allowed-once'}
  fails(await run(b,'write',proposal(1)),/资格|变化/)
  assert.equal(f.text(),base)
  assert.equal(f.db.get('SELECT count(*) n FROM group_cache_holds').n,0)
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_checks').n,0)
  holdDirectory(f,jobs[0])
  fails(await run(a),/待核对/)
})
test('29 a live legacy refresh extending past the initial read window still has one writer',hostOptions,async t=>{
  const {f,actors:[a,b],run,jobs}=await setup(t,{mode:'legacy'})
  assert.equal(revision(await run(a)),0)
  const {member}=f.calls.find(x=>x.task.run===jobs[0].run)
  const waiting=run(b)
  const step=await f.hooks['agent/pre-step']({agent:a,modelSelection:member,messages:[]},()=>({kind:'enter',messages:[]}))
  assert.equal(step.kind,'enter')
  await delay(4250)
  ok(await run(a,'edit',change))
  assert.equal(revision(await waiting),1)
  clear(f)
})
test('29 ending the updating turn wakes readers without replay',hostOptions,async t=>{
  const {f,actors:[a,b],run}=await setup(t)
  ok(await run(a))
  const waiting=run(b)
  await delay(80)
  f.ctx.emit('session/event',a.session,{type:'turn/end'})
  fails(await waiting,/待核对/)
  assert.equal(f.text(),base)
  clear(f)
})
test('29 unresolved conflict in another session rejects promptly until reconciliation',hostOptions,async t=>{
  const {f,actors:[a,b,c],run,jobs}=await setup(t,{n:3,mode:'legacy',load:false})
  const patch=(actor,from,to)=>run(actor,'edit',{old_string:'"revision": '+from,new_string:'"revision": '+to})
  ok(await run(a))
  ok(await run(a,'write',proposal(1)))
  ok(await run(a));ok(await run(b))
  ok(await patch(b,1,2))
  fails(await patch(a,1,3),/冲突/)
  assert.equal(revision(await run(c)),2)
  fails(await patch(c,2,4),/未解决的文件冲突/)
  assert.ok(!writerWaiting(f.db,jobs[2].run))
  assert.equal(revision(await run(a)),2)
  ok(await patch(a,2,5))
  assert.equal(revision(await run(c)),5)
  ok(await patch(c,5,6))
  assert.equal(JSON.parse(f.text()).revision,6)
  clear(f)
})
test('29 unregistered readers keep cancellation, approval and independent files',hostOptions,async t=>{
  const {f,actors:[a,b,c],run}=await setup(t,{mode:'legacy',n:3})
  assert.equal(revision(await run(a)),0)
  const abort=new AbortController()
  const waiting=run(b,'read',{},abort.signal)
  await delay(40)
  abort.abort()
  fails(await waiting)
  const file_path=join(f.repo,'shared','business.json')
  writeFileSync(file_path,base)
  await f.ok(c,'read',{file_path})
  await f.ok(c,'edit',{file_path,...change})
  assert.equal(JSON.parse(readFileSync(file_path)).revision,1)
  f.gate=async(exec,cont)=>exec.name==='write'?{kind:'ask',reason:'check'}:cont()
  f.approve=async()=>'rejected'
  const other=run(c)
  fails(await run(a,'write',proposal(1)))
  assert.equal(revision(await other),0)
  assert.equal(f.text(),base)
  clear(f)
})
test('29 Windows differently cased claims wait for the initial writer',{...hostOptions,skip:hostOptions.skip||process.platform!=='win32'},async t=>{
  const {f,actors:[a,b],run}=await setup(t,{firstClaim:'Shared/Sample-Cache.json'})
  const waiting=run(b)
  await delay(70)
  assert.equal(revision(await run(a)),0)
  ok(await run(a,'edit',change))
  assert.equal(revision(await waiting),1)
  clear(f)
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
