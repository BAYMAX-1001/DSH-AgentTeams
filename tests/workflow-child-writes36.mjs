// DSH_BIN=... node --test tests/workflow-child-writes36.mjs
// Actual plan and script engines, subtask scheduling, SQLite, DSH file pipeline
// and compaction. Only member model answers and host routing are simulated.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {writeFileSync,readFileSync,linkSync} from 'node:fs'
import {join,resolve} from 'node:path'
import test from 'node:test'
import {setImmediate as tick,setTimeout as sleep} from 'node:timers/promises'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {nativePlanRunner} from '../plugin/native-workflow.js'
import {createScriptEngine,executeScript} from '../plugin/external-script.js'
import {submitChildren} from '../plugin/child-workflow.js'
import {workerHost} from './compaction-host.mjs'
import {mergeHost} from './merge-host-fixture.mjs'

const file='src/orders.txt'
const lines=['owner=0','orders=0','stock=0','price=0','tax=0','cost=0','discount=0','用户备注 🐟']
const format=list=>list.join('\n')+'\n'
const entry=(member,field='stock',task='必须修改 '+file+' 的 '+field+' 行')=>({id:field,member,task})
const edit=index=>({old_string:lines[index],new_string:lines[index].replace('=0','=1')})
const done=(f,{task})=>f.deliver({run:task.run,thread:task.id},'已核对各项修改。')
const options={timeout:45000}
async function exercise(t,{sessions=['main'],scope=file,readOnly=false,second=false}={},check){
  const load=createRequire(resolve(process.env.DSH_BIN))
  const f=await mergeHost(t,{file,base:format(lines)})
  const {db,room,flow}=f
  const ctx=new (load('@deepseek-ai/cordis').Context)()
  ctx.provide('profileContext',{installAnchor:load.resolve('@deepseek-ai/dsh/package.json')})
  ctx.provide('workingDirectory',{ensure:async()=>f.repo})
  ctx.provide('sandboxPolicy',{defaultMode:'read-only',resolve:({session})=>({
    mode:'read-only',workspaceRoot:f.repo,sessionId:session.id
  })})
  ctx.provide('sessionProjections',{register:async()=>({stateOf:()=>({})})})
  ctx.provide('agents',f.ctx.agents)
  for(const name of ['fs-local','subprocess-local','sandbox-local','ptc-runtime-node','subagent'])
    await ctx.plugin(load('@deepseek-ai/dsh-'+name).default,{})
  let commits=0,peak=0,active=0,version
  for(const op of ['writeText','editText']){
    const write=f.fs[op].bind(f.fs)
    f.fs[op]=async(path,body,expected,...rest)=>{
      assert.ok(expected?.version)
      if(version)assert.equal(expected.version,version)
      peak=Math.max(peak,++active)
      try{
        await f.hold?.()
        const result=await write(path,body,expected,...rest)
        await f.afterCommit?.()
        version=result.version
        assert.ok(version)
        commits++
        return result
      }finally{active--}
    }
  }
  const batches=[]
  ctx.on('workflow/end',({meta},result)=>batches.push([meta.name,result.stopReason]))
  const runner=flow.runtime.nativeWorkflow=nativePlanRunner(ctx,db)
  const engine=createScriptEngine(ctx)
  const hosts=[]
  const count=()=>({commits,peak})
  const work=room.group.workflow
  const parents=[],wait=async cond=>{
    for(const until=Date.now()+11000;Date.now()<until;){
      assert.equal(runner.stats().fallback,0)
      if(cond())return
      await sleep(10)
    }
    assert.fail(JSON.stringify({stats:runner.stats(),tasks:db.all('SELECT status,title FROM threads'),calls:f.calls.length}))
  }
  const actor=call=>{
    const a=f.agent(call.task)
    a.session.header.parentSession=call.task.parentSession
    if(!a.session.snapshotEvents()[0]?.data.content)
      a.session.snapshotEvents=()=>[{type:'user/message',data:{source:{kind:'user',rpcId:call.request},content:[{type:'text',text:call.prompt}]}}]
    return a
  }
  const connect=async call=>{
    const h=await workerHost(t,f,call)
    hosts.push(h)
    actor(call).session.snapshotEvents=()=>h.session.snapshotEvents()
    return async()=>{
      if(h.requests.length)h.chunks()
      assert.ok(await h.compact())
      assert.equal(h.session.deriveMessages()[0].source.kind,'compact-checkpoint')
    }
  }
  const script=async(parent,jobs)=>{
    const agent=actor(parent)
    const packet={engine:engine.get(),parent:agent,members:['甲','乙','丙','丁'],signal:parent.signal,
      params:{jobs},source:'return await parallel(params.jobs.map(task=>()=>agent(task)))'}
    const batch=await executeScript(packet)
    assert.deepEqual(batch.requests,jobs)
    const submit=()=>submitChildren(room.group,agent,parent,batch.requests,parent.signal)
    const promise=submit()
    promise.catch(()=>{})
    return {promise,submit,async finish(){
      const receipts=await promise
      const after=await executeScript({...packet,receipts})
      assert.deepEqual(after.requests,[])
      assert.deepEqual(after.value,jobs.map(()=>'已核对各项修改。'))
      return receipts
    }}
  }
  const child=async(parent,n,request)=>{
    const from=()=>f.calls.filter(c=>db.get('SELECT 1 FROM group_jobs WHERE run=? AND parent=?',c.task.run,parent.task.run))
    await Promise.race([wait(()=>from().length>=n),request.promise])
    const calls=from()
    assert.equal(calls.length,n)
    return calls
  }
  try{
    await tick()
    for(const session of sessions){
      const route=room.group.current(session)
      if(session!=='main')db.tx(()=>saveBinding(room,route,{path:f.repo,confirmed:true,scope:'session',
        locationVersion:locations(room,route).locationVersion}))
      const act=p=>work.act({session,team:f.team,bindingId:route.bindingId,confirmed:true,...p})
      const tasks=[{id:'A',member:f.a,task:readOnly?'只读核对订单':'必须修改 '+file+' 的 orders 行',writeScopes:scope?[scope]:[]}]
      if(second)tasks.push({id:'B',member:f.b,task:'请核对用户备注。'})
      const plan=await act({op:'draft',goal:'更新订单，保留用户备注',tasks})
      await act({...plan,op:'confirm',stepwise:false})
      await wait(()=>f.calls.some(c=>c.task.planId===plan.id&&c.member.id===f.a))
      parents.push(f.calls.find(c=>c.task.planId===plan.id&&c.member.id===f.a))
    }
    await check({f,db,parents,actor,connect,script,child,count,wait})
    await wait(()=>!runner.stats().active)
    assert.equal(runner.stats().fallback,0)
    assert.equal(batches.filter(([name])=>name==='agent-teams-batch').length,sessions.length)
    assert.ok(batches.every(([,reason])=>reason==='completed'))
    for(const table of ['group_writer_queue','group_main_writes','group_writer_checks','group_merge_conflicts'])
      assert.equal(db.get('SELECT count(*) n FROM '+table).n,0,table)
    t.diagnostic(JSON.stringify({sessions:sessions.length,batches:batches.length,actors:f.calls.length,...count(),fallback:0}))
  }finally{
    for(const h of hosts){h.dispose();f.ctx.agents.delete(h.session.id);await h.ctx.fiber.dispose()}
    await engine.close()
    await runner.close()
    await ctx.fiber.dispose()
  }
}

for(const scope of [file,'src'])test('36 parent declaration, same-profile copy and fixed member '+scope,options,t=>
  exercise(t,{scope},async({f,parents:[p],actor,script,child,count})=>{
    const batch=await script(p,[entry('甲'),entry('乙','price')])
    const jobs=await child(p,2,batch)
    const actors=[f.main,actor(p),...jobs.map(actor)]
    await Promise.all(actors.map(a=>f.ok(a,'read')))
    const members=actors.map((a,i)=>f.ok(a,'edit',edit(i)))
    const owner=scope==='src'?members.shift():null
    owner?.catch(()=>{})
    await Promise.all(members)
    assert.equal(f.text(),format(lines.map((v,i)=>i<4&&(i||!owner)?edit(i).new_string:v)))
    assert.deepEqual(count(),{commits:owner?3:4,peak:1})
    await Promise.all(actors.slice(1).map(a=>f.ok(a,'read')))
    for(const job of jobs)assert.equal((await done(f,job)).status,'done')
    const first=await batch.finish()
    assert.deepEqual(await batch.submit(),first)
    assert.equal((await done(f,p)).status,'done')
    await owner
    assert.equal(f.text(),format(lines.map((v,i)=>i<4?edit(i).new_string:v)))
    assert.equal(f.calls.length,3)
  }))

test('36 child reads between sibling physical save and receipt without breaking parent version chain',options,t=>
  exercise(t,{},async({f,parents:[p],actor,script,child,count})=>{
    const batch=await script(p,[entry('甲'),entry('乙','price')])
    const [a,b]=await child(p,2,batch)
    await Promise.all([p,a].map(call=>f.ok(actor(call),'read')))
    const saved=Promise.withResolvers(),release=Promise.withResolvers()
    f.afterCommit=async()=>{saved.resolve();await release.promise}
    const first=f.ok(actor(a),'edit',edit(2))
    await Promise.race([first,saved.promise])
    const read=f.ok(actor(b),'read')
    try{await Promise.race([read,sleep(180)])}finally{release.resolve()}
    await first
    assert.equal((await read).meta.lines[2].text,edit(2).new_string)
    await f.ok(actor(p),'edit',edit(1))
    await f.ok(actor(b),'edit',edit(3))
    assert.equal(f.text(),format(lines.map((v,i)=>i&&i<4?edit(i).new_string:v)))
    assert.deepEqual(count(),{commits:3,peak:1})
    for(const job of [a,b,p])await f.ok(actor(job),'read')
    for(const job of [a,b])assert.equal((await done(f,job)).status,'done')
    await batch.finish()
    assert.equal((await done(f,p)).status,'done')
  }))

test('36 parent scope frozen, undeclared target and external files denied before disk access',options,t=>
  exercise(t,{},async({f,parents:[p],actor,script,child,count})=>{
    const unapproved=await script(p,[entry('乙','other','修改 src/config.txt 的库存数量')])
    await assert.rejects(unapproved.promise,/上级已声明/)
    assert.equal(f.calls.length,1)
    const batch=await script(p,[entry('乙')])
    const [a]=await child(p,1,batch)
    const other=join(f.repo,'src','config.txt'),external=join(f.path,'config.txt'),alias=join(f.repo,'alias.txt')
    writeFileSync(other,'limit=0\n')
    writeFileSync(external,'outside\n')
    linkSync(external,alias)
    for(const file_path of [external,alias]){
      const result=await f.run(actor(a),'read',{file_path})
      assert.ok(result.isError)
      assert.doesNotMatch(JSON.stringify(result),/outside/)
    }
    await f.ok(actor(a),'read',{file_path:other})
    const denied=await f.run(actor(a),'edit',{file_path:other,old_string:'limit=0',new_string:'limit=1'})
    assert.ok(denied.isError)
    assert.match(denied.error.message,/上级已声明/)
    assert.equal(readFileSync(other,'utf8'),'limit=0\n')
    assert.equal(count().commits,0)
    for(const [i,call] of [a,p].entries()){
      await f.ok(actor(call),'read')
      await f.ok(actor(call),'edit',edit(i?1:2))
      await f.ok(actor(call),'read')
      assert.equal((await done(f,call)).status,'done')
      if(!i)await batch.finish()
    }
    assert.equal(count().commits,2)
  }))

test('36 no parent declaration is not an unrestricted write grant',options,t=>
  exercise(t,{scope:null,readOnly:true},async({f,parents:[p],actor,script,child,count})=>{
    const batch=await script(p,[entry('乙','read','只读核对订单记录')])
    const [a]=await child(p,1,batch)
    await f.ok(actor(a),'read')
    const denied=await f.run(actor(a),'edit',edit(1))
    assert.equal(denied.isError,true)
    assert.match(denied.error.message,/上级已声明/)
    assert.equal(f.text(),format(lines))
    assert.equal(count().commits,0)
    assert.equal((await done(f,a)).status,'done')
    await batch.finish()
    assert.equal((await done(f,p)).status,'done')
  }))

test('36 child contribution never substitutes for a mandatory parent write',options,t=>
  exercise(t,{},async({f,parents:[p],actor,script,child,count})=>{
    const batch=await script(p,[entry('乙')])
    const [a]=await child(p,1,batch)
    await f.ok(actor(a),'read')
    await f.ok(actor(a),'edit',edit(2))
    await f.ok(actor(a),'read')
    assert.equal((await done(f,a)).status,'done')
    await batch.finish()
    await f.ok(actor(p),'read')
    const parent=await done(f,p)
    assert.equal(parent.status,'blocked')
    assert.match(JSON.stringify(parent),/必改文件待核对/)
    assert.equal(count().commits,1)
  }))

const rounds=Number(process.env.CHILD_FILE_ROUNDS||1)
assert.ok(Number.isSafeInteger(rounds)&&rounds>=1&&rounds<=80)
for(let round=0;round<rounds;round++)test('36 two sessions, matching parent copies and fixed members after repeated compaction '+round,options,t=>
  exercise(t,{sessions:['main','other']},async({f,parents,actor,connect,script,child,count})=>{
    const batches=await Promise.all(parents.map(p=>script(p,[entry('甲'),entry('乙','price')])))
    const jobs=await Promise.all(parents.map((p,i)=>child(p,2,batches[i])))
    const actors=[f.main,...parents.flatMap((p,i)=>[p,...jobs[i]].map(actor))]
    const compactors=await Promise.all(f.calls.map(connect))
    const compact=()=>Promise.all(compactors.map(compact=>compact()))
    const read=()=>Promise.all(actors.map(a=>f.ok(a,'read')))
    const proposals=actors.map((a,i)=>(round+i)%2?['write',{content:format(lines.with(i,edit(i).new_string))}]:['edit',edit(i)])
    const retries=batches.map(b=>b.submit())
    for(const r of retries)r.catch(()=>{})
    await read()
    await compact()
    await compact()
    await Promise.all(actors.map((a,i)=>f.ok(a,...proposals[i])))
    await compact()
    await read()
    assert.equal(f.text(),format(lines.map((v,i)=>i<7?edit(i).new_string:v)))
    const repeats=await Promise.all(actors.map((a,i)=>f.run(a,...proposals[i])))
    for(const result of repeats){
      assert.equal(result.isError,true)
      assert.match(result.error.message,/拦截重复执行/)
    }
    assert.deepEqual(count(),{commits:7,peak:1})
    for(const job of jobs.flat())assert.equal((await done(f,job)).status,'done')
    for(const [i,b] of batches.entries()){
      const before=await b.finish()
      assert.deepEqual(await retries[i],before)
      assert.deepEqual(await b.submit(),before)
    }
    for(const p of parents)assert.equal((await done(f,p)).status,'done')
    assert.equal(f.calls.length,6)
    assert.equal(new Set(f.calls.map(c=>c.task.run)).size,6)
  }))


test('36 read delayed between tool guard and dispatch uses the actually observed version',options,t=>
  exercise(t,{},async({f,parents:[p],actor,script,child,count})=>{
    const batch=await script(p,[entry('乙')])
    const [a]=await child(p,1,batch)
    await f.ok(actor(p),'read')
    const queued=Promise.withResolvers(),release=Promise.withResolvers()
    const prior=f.ctx.waterfall
    f.ctx.waterfall=(...args)=>{
      const exec=args[2]
      if(args[1]==='tools/execute'&&exec.agent===actor(a)&&exec.name==='read'){
        queued.resolve()
        return release.promise.then(()=>prior(...args))
      }
      return prior(...args)
    }
    const read=f.ok(actor(a),'read')
    await Promise.race([read,queued.promise])
    try{await f.ok(actor(p),'edit',edit(1))}finally{release.resolve()}
    assert.equal((await read).meta.lines[1].text,edit(1).new_string)
    await f.ok(actor(a),'edit',edit(2))
    assert.equal(f.text(),format(lines.map((v,i)=>i&&i<3?edit(i).new_string:v)))
    assert.deepEqual(count(),{commits:2,peak:1})
    for(const job of [a,p])await f.ok(actor(job),'read')
    assert.equal((await done(f,a)).status,'done')
    await batch.finish()
    assert.equal((await done(f,p)).status,'done')
  }))
