import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {planContinuations144,continueAction144} from '../frontend/composer/continue-plan.mjs'
import {fixture} from './dispatch-fixture.mjs'
import {agentPresetId} from '../plugin/presets.js'
import {Notice} from '../plugin/store.js'
import {runInNewContext} from 'node:vm'
import {toolEvents} from '../plugin/task-evidence.js'
import {reportProgress} from '../plugin/group-progress.js'

async function interrupted(t,{ambiguous=false,interruption='NETWORK',plan=false}={}){
  const f=fixture(t)
  const scope={team:f.team,session:'main',bindingId:f.room.workspace.route('main').bindingId,confirmed:true}
  let job
  if(plan){
    const wf=f.room.group.workflow
    const draft=await wf.act({...scope,op:'draft',goal:'检查交付',tasks:[
      {id:'A',task:'生成记录',member:f.a},{id:'B',task:'查看结果',after:['A'],member:f.b}]})
    await wf.act({...scope,op:'confirm',...draft})
    job=wf.runs(draft.id)[0]
  }else job=await f.room.sessionPost('main',{text:'PRIVATE-ORIGINAL',target:f.a})
  await f.pending(1)
  const {task,branch,member,signal,request,output}=f.calls[0],root=f.db.detail(task.id).cwd
  const file='deliverables/PRIVATE-result.txt',path=join(root,file)
  const events=[
    {seq:0,type:'turn/start',data:{turn:1}},
    {seq:1,type:'user/message',surfaceOp:'append',data:{source:{kind:'user',rpcId:request},role:'user',content:[{type:'text',text:'PRIVATE'}]}},
    {seq:2,type:'tool/call',data:{name:'write',arguments:JSON.stringify({file_path:file})}},
    {seq:3,type:'turn/end',data:{turn:1}}
  ]
  const session={id:branch,header:{id:branch,origin:'side',parentSession:'main',cwd:root,agentPreset:agentPresetId(member.id)},snapshotEvents:()=>events}
  f.ctx.workingDirectory={get:s=>s.header.cwd}
  const agent={session,status:'idle',inbox:{nextTurn:[],nextStep:[]}}
  f.ctx.agents.set(branch,agent)
  mkdirSync(join(root,'deliverables'),{recursive:true})
  const write={name:'write',signal,arguments:{file_path:file},agent}
  assert.equal(f.hooks.guard(write),undefined)
  writeFileSync(path,'verified')
  f.hooks['tools/result'](write,ambiguous?{}:{isError:false})
  if(interruption==='TIMEOUT')f.room.group.monitor.log.deadline({run:job.run,request,kind:'expired',reason:'step'})
  output.resolve(Object.assign(new Notice('PRIVATE error'),{interruption,writes:{issue:'busy'}}))
  assert.equal((await f.wait(job)).status,'blocked')
  const info=async ()=>(await f.room.sessionInfo('main')).projects.find(p=>p.run===job.run)
  const p=await info()
  const submit=extra=>f.room.group.control.act({op:'recheckWrites',confirmed:true,request,member:f.a,thread:job.thread,run:job.run,
    team:f.team,session:'main',bindingId:f.room.workspace.route('main').bindingId,version:p.receipt.version,...extra})
  return {f,p,submit,info,path,events,session,branch,agent}
}

test('concurrent owner rechecks save one snapshot without replaying the interrupted request',async t=>{
  const {f,p,submit,info,path}=await interrupted(t)
  assert.ok(p.receipt.mayRecheckWrites,JSON.stringify(p.receipt))
  assert.equal(p.receipt.recovery.allowed,false)
  assert.match(p.execution.monitor.checkpoint.writeIssue,/仍在运行/)
  const attempts=await Promise.allSettled([submit(),submit()])
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1,JSON.stringify(attempts.map(x=>x.reason?.message)))
  const current=await info()
  assert.equal(current.status,'blocked')
  assert.equal(current.execution.monitor.checkpoint.writes.verified,true)
  assert.equal(current.execution.monitor.checkpoint.revision,1)
  assert.equal(current.receipt.recovery.allowed,true)
  assert.ok(current.receipt.actions.includes('remaining'))
  assert.notEqual(current.receipt.version,p.receipt.version)
  assert.equal(readFileSync(path,'utf8'),'verified')
  assert.doesNotMatch(JSON.stringify(current.execution.monitor),/PRIVATE/)
  assert.equal(f.calls.length,1)
})

function observe({f,branch,session,events},during=()=>{}){
  let closed=0
  f.ctx.agents.delete(branch)
  const previous=f.ctx.sessionQuery.observeSession
  f.ctx.sessionQuery.observeSession=async id=>{
    if(id!==branch)return previous(id)
    return {header:session.header,cursor:events.length-1,data:{async readEvents(a,b){
      during()
      return events.slice(a,b)
    }},[Symbol.dispose](){closed++}}
  }
  return ()=>closed
}

test('after a restart a timeout can be rechecked by observing the closed branch without waking it',async t=>{
  const state=await interrupted(t,{interruption:'TIMEOUT'})
  const {f,submit,info}=state,closed=observe(state)
  await f.restart()
  const first=await info()
  assert.equal(first.execution.monitor.checkpoint.reason,'单步超时')
  const result=await submit({version:first.receipt.version})
  assert.ok(result.verified)
  assert.equal(closed(),1)
  await f.restart()
  const latest=await info()
  assert.equal(latest.status,'blocked')
  assert.equal(latest.execution.monitor.checkpoint.reason,'单步超时')
  assert.equal(latest.execution.monitor.checkpoint.revision,1)
  assert.equal(latest.execution.monitor.checkpoint.writes.verified,true)
  assert.equal(f.calls.length,1)
  assert.equal(f.restores.includes(state.branch),false)
})

test('drift is sticky even if the original file is later restored, and no write is replayed',async t=>{
  const {f,submit,info,path}=await interrupted(t)
  writeFileSync(path,'modified by owner')
  const result=await submit()
  assert.equal(result.verified,false)
  assert.match(result.reason,/不同/)
  assert.equal(readFileSync(path,'utf8'),'modified by owner')
  writeFileSync(path,'verified')
  const current=await info()
  assert.equal(current.receipt.mayRecheckWrites,undefined)
  assert.equal(current.receipt.recovery.allowed,false)
  await assert.rejects(submit({version:current.receipt.version}),Notice)
  assert.equal(f.calls.length,1)
})

test('a stale request, wrong owner scope, new turn, busy branch or changed membership never updates the receipt',async t=>{
  const {f,p,agent,session,submit,info,events}=await interrupted(t)
  for(const extra of [{confirmed:false},{request:'other'},{member:f.b},{session:'other'},{bindingId:'other'},{run:'other'}])
    await assert.rejects(submit(extra),Notice)
  agent.status='running'
  await assert.rejects(submit(),Notice)
  agent.status='idle'
  session.header.parentSession='other'
  await assert.rejects(submit(),Notice)
  session.header.parentSession='main'
  events.push({seq:4,type:'turn/start',data:{turn:2}})
  await assert.rejects(submit(),Notice)
  events.pop()
  const old=f.db.profiles().find(a=>a.id===f.a)
  f.db.save({...old,policy:'none'},f.models)
  const changed=await info()
  assert.notEqual(p.receipt.version,changed.receipt.version)
  await assert.rejects(submit({version:changed.receipt.version}),Notice)
  assert.equal((await info()).execution.monitor.checkpoint.revision,undefined)
  assert.equal(f.calls.length,1)
})

test('a hold acquired while the host is reading history prevents a stale check and disposes the observation',async t=>{
  const state=await interrupted(t)
  const {f,p,info,submit}=state
  const closed=observe(state,()=>{
    const anchor=f.room.group.control.work.key('main',p.run)
    f.db.sql('INSERT INTO group_holds VALUES(?,?,?,?,?)','main',anchor,1,'hold','[]')
  })
  await assert.rejects(submit(),Notice)
  assert.equal(closed(),1)
  assert.equal((await info()).execution.monitor.checkpoint.revision,undefined)
  assert.equal(f.calls.length,1)
})

test('unknown writes and mismatched tool arguments remain blocked, even with a file on disk',async t=>{
  for(const ambiguous of [true,false]){
    const {f,p,submit,info,events}=await interrupted(t,{ambiguous})
    if(ambiguous){
      assert.equal(p.receipt.mayRecheckWrites,undefined)
      await assert.rejects(submit(),Notice)
    }else{
      events[2].data.arguments=JSON.stringify({file_path:'../PRIVATE-unrelated'})
      const result=await submit()
      assert.equal(result.verified,false)
      assert.match(result.reason,/逐项对应/)
    }
    const current=await info()
    assert.equal(current.receipt.recovery.allowed,false)
    assert.doesNotMatch(JSON.stringify(current.execution.monitor),/PRIVATE/)
    assert.equal(f.calls.length,1)
  }
})

test('live phases distinguish model delay, pending tool, dependency waits and explicit blockage',async t=>{
  const f=fixture(t)
  const job=await f.room.sessionPost('main',{text:'核对两组数据',target:f.a})
  await f.pending(1)
  const {task,member,request}=f.calls[0],{run}=job
  const trace=toolEvents(f.db),link={project:{kind:'team'},run,thread:task.id,agent:member.id}
  const monitor=f.room.group.monitor
  const activity=async()=> (await f.room.sessionInfo('main')).projects.find(p=>p.run===run).execution.monitor.activity
  monitor.log.event({run,request},'stream/start',Date.now())
  assert.equal((await activity()).phase,'等待模型')
  const exec={name:'read',arguments:{file_path:'PRIVATE.md'}}
  trace.begin(exec,link)
  const during=await activity()
  assert.equal(during.phase,'工具执行')
  assert.match(during.next,/等待工具回执/)
  assert.doesNotMatch(JSON.stringify(during),/PRIVATE/)
  trace.end(exec,false,link)
  const item={run,status:'running',waitingFor:['another'],reason:'等待乙交付'}
  monitor.log.views('main',f.team)(item)
  assert.equal(item.monitor.activity.phase,'等待依赖')
  assert.equal(item.monitor.activity.stalledSince,undefined)
  reportProgress(f.db,run,'blocked',{text:'等待资料',blocker:'缺少文件'})
  const blocked=await activity()
  assert.equal(blocked.phase,'成员汇报受阻')
  assert.match(blocked.advice,/补充要求/)
  assert.doesNotMatch(JSON.stringify(blocked),/缺少文件/)
  await f.deliver(job,'完成')
  assert.equal((await activity()).action,null)
})

test('only an explicit click submits a read-only check and repeated clicks share the pending request',async()=>{
  const code=readFileSync(new URL('../frontend/tasks/deadlines.js',import.meta.url),'utf8')
  let release
  const gate=new Promise(resolve=>{release=resolve})
  const calls=[],messages=[]
  const component=runInNewContext(code.slice(code.indexOf('function RecheckWrites113('),code.indexOf('function workerActivity('))+';RecheckWrites113',{
    useRef:current=>({current}),useState:v=>[v,message=>messages.push(message)],box:(cls,...items)=>items,
    h:(type,props,text)=>({type,props,text}),api:(name,params)=>{calls.push({name,params});return gate},refresh:()=>{}
  })
  const [button]=component({sid:'main',data:{team:'t',bindingId:'b'},p:{run:'r',thread:'th',member:'a',
    receipt:{request:'q',version:'v'}}})
  assert.equal(calls.length,0)
  const one=button.props.onClick()
  await button.props.onClick()
  assert.equal(calls.length,1)
  assert.equal(calls[0].name,'groupControl')
  assert.equal(calls[0].params.op,'recheckWrites')
  assert.equal(calls[0].params.request,'q')
  assert.equal(calls[0].params.version,'v')
  release({verified:true})
  await one
  assert.ok(messages.some(x=>/未重发任务/.test(x)))
})

test('a late DSH workspace change notification is valid only for read-only review of the same turn',async t=>{
  const {latestDelivery}=await import('../plugin/resume-runtime.js')
  const {events,session,submit,p,f}=await interrupted(t)
  const note={seq:4,type:'workspace/changes',data:{turn:2}}
  events.push(note)
  await assert.rejects(submit(),Notice)
  note.data.turn=1
  assert.equal(latestDelivery(session,events,p.receipt.request),undefined)
  events.push({seq:5,type:'user/message',data:{source:{kind:'user'}}})
  await assert.rejects(submit(),Notice)
  events.pop()
  assert.equal((await submit()).verified,true)
  assert.equal(f.calls.length,1)
})

test('continue plan checks write evidence first and never treats verification as a delivery',async t=>{
  for(const ambiguous of [true,false]){
    const {f,p,path,submit}=await interrupted(t,{plan:true,ambiguous})
    const data=()=>f.room.sessionInfo('main')
    const [target]=planContinuations144(await data())
    assert.equal(target.kind,'check')
    assert.deepEqual(continueAction144(target,[]),{run:p.run,check:true})
    assert.ok(!target.w.tasks[1].run)
    const scope={team:f.team,session:'main',bindingId:f.room.workspace.route('main').bindingId,confirmed:true}
    const flow=f.room.group.workflow
    await assert.rejects(flow.act({...scope,op:'resumePending',id:target.w.id,version:target.w.version,pendingOnly:true}))
    if(ambiguous)await assert.rejects(submit(),Notice)
    else assert.equal((await submit()).verified,true)
    const [after]=planContinuations144(await data())
    assert.equal(after.kind,ambiguous?'check':'failed')
    assert.equal(continueAction144(after,[]).api,undefined)
    if(!ambiguous)assert.ok(after.p.receipt.actions.includes('remaining'))
    assert.equal(after.w.tasks[0].run,p.run)
    assert.ok(!after.w.tasks[1].run)
    assert.equal(f.calls.length,1)
    assert.equal(readFileSync(path,'utf8'),'verified')
  }
})
