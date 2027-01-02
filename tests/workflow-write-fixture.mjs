// Actual plan and script engines, subtask scheduling, SQLite, DSH file pipeline
// and compaction. Only member model answers and host routing are simulated.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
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
async function exercise(t,{sessions=['main'],scope=file,readOnly=false,second=false,sharedRepo,task,allowConflict=false,unbound=false,batchStop='completed'}={},check){
  const load=createRequire(resolve(process.env.DSH_BIN))
  const f=await mergeHost(t,{file,base:format(lines),sharedRepo,unbound})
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
      if(sharedRepo)assert.equal(path.targetKey.toLowerCase(),f.pathname.toLowerCase())
      else if(version)assert.equal(expected.version,version)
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
      const tasks=[{id:'A',member:f.a,task:task??(readOnly?'只读核对订单':'必须修改 '+file+' 的 orders 行'),writeScopes:scope?[scope]:[]}]
      if(second)tasks.push({id:'B',member:f.b,task:'请核对用户备注。'})
      const plan=await act({op:'draft',goal:'更新订单，保留用户备注',tasks})
      await act({...plan,op:'confirm',stepwise:false})
      await wait(()=>f.calls.some(c=>c.task.planId===plan.id&&c.member.id===f.a))
      parents.push(f.calls.find(c=>c.task.planId===plan.id&&c.member.id===f.a))
    }
    await check({f,db,parents,actor,connect,script,child,count,wait,engine})
    await wait(()=>!runner.stats().active)
    assert.equal(runner.stats().fallback,0)
    assert.equal(batches.filter(([name])=>name==='agent-teams-batch').length,sessions.length)
    for(const [name,reason] of batches)assert.equal(reason,name==='agent-teams-batch'?batchStop:'completed')
    for(const table of ['group_writer_queue','group_main_writes','group_writer_checks',...(allowConflict?[]:['group_merge_conflicts'])])
      assert.equal(db.get('SELECT count(*) n FROM '+table).n,0,table)
    const stats={sessions:sessions.length,batches:batches.length,actors:f.calls.length,...count(),fallback:0}
    t.diagnostic(JSON.stringify(stats))
    return stats
  }finally{
    for(const h of hosts){h.dispose();f.ctx.agents.delete(h.session.id);await h.ctx.fiber.dispose()}
    await engine.close()
    await runner.close()
    await ctx.fiber.dispose()
  }
}

export {exercise,file,lines,format,entry,edit,done}
