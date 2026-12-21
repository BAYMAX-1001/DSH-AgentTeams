import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {Store} from '../plugin/store.js'
import {Flow} from '../plugin/flow.js'
import {installPolicy} from '../plugin/policy.js'
import {nativeAccess} from '../plugin/native-access.js'
import {agentPresetId} from '../plugin/presets.js'

const models=['lead','group','alpha','beta'].map(model=>({provider:'local',model,efforts:[]}))

// Session-local fake of the public Team API. It deliberately has no direct
// journal write facility, and enforces live identity, revisions and blockers.
function boardFixture(f,{version=7,onWrite,initiallyOn=false,capacity=256}={}){
  const {ctx,roots,calls}=f
  const boards=new Map(),writes=[]
  const rootOf=a=>{
    if(roots.get(a.id)===a)return a
    const call=calls.find(c=>c.agent===a&&c.live)
    if(!call)throw Object.assign(Error('not live'),{code:'UNAUTHORIZED'})
    return rootOf(call.parent)
  }
  const state=a=>{
    const root=rootOf(a)
    if(!boards.has(root.id))boards.set(root.id,{enabled:initiallyOn,tasks:[]})
    return boards.get(root.id)
  }
  function fail(code){throw Object.assign(Error(code),{code})}
  const check=a=>state(a).enabled?state(a):fail('TEAM_DISABLED')
  const event=(agent,action,task)=>{
    const value={agent:agent.id,action,root:rootOf(agent).id,task:structuredClone(task)}
    writes.push(value)
    onWrite?.(value)
    return value.task
  }
  ctx.agents={get:id=>roots.get(id)||calls.find(c=>c.agent.id===id&&c.live)?.agent}
  ctx.subagents.rootOf=rootOf
  ctx.sessions={async flush(){return true}}
  ctx.sessionProjections={getProjections(session,keys){
    assert.deepEqual(keys,['agentTeam'])
    const board=state(roots.get(session.id))
    return {values:{agentTeam:board},meta:{agentTeam:{registered:true,error:false,stateVersion:version}}}
  }}
  ctx.agentTeams={
    isEnabled:a=>state(a).enabled,
    async setEnabled(a,enabled,signal){
      signal.throwIfAborted()
      if(a!==rootOf(a)||a.session.header.origin!=='side')fail('TEAM_LEAD_REQUIRED')
      state(a).enabled=enabled
      event(a,'enabled')
    },
    listTasks:a=>structuredClone(check(a).tasks.filter(x=>x.status!=='deleted')),
    getTask(a,id){return structuredClone(check(a).tasks.find(x=>x.id===id)||fail('TEAM_TASK_NOT_FOUND'))},
    async createTask(a,req,signal){
      signal.throwIfAborted()
      const board=check(a)
      if(board.tasks.length>=capacity)fail('TEAM_TASK_LIMIT')
      if(req.blockedBy.some(id=>!board.tasks.find(t=>t.id===id)))fail('TEAM_TASK_NOT_FOUND')
      const task={...structuredClone(req),subject:req.subject.trim(),description:req.description.trim(),id:'task-'+(board.tasks.length+1),revision:1,status:'pending'}
      board.tasks.push(task)
      return event(a,'create',task)
    },
    async updateTask(a,req,signal){
      signal.throwIfAborted()
      const board=check(a),task=board.tasks.find(x=>x.id===req.taskId)
      if(!task)fail('TEAM_TASK_NOT_FOUND')
      if(task.revision!==req.expectedRevision)fail('TEAM_TASK_STALE_REVISION')
      if(req.action==='claim'||req.action==='reassign'){
        if(task.blockedBy.some(id=>board.tasks.find(t=>t.id===id)?.status!=='completed'))fail('TEAM_TASK_BLOCKED')
        if(task.status!=='pending')fail('TEAM_TASK_ALREADY_CLAIMED')
        task.ownerId=req.action==='claim'?a.id:req.owner
        task.status='in_progress'
      }else if(req.action==='complete'||req.action==='release'){
        if(task.status!=='in_progress'||(a!==rootOf(a)&&a.id!==task.ownerId))fail('TEAM_TASK_UNAUTHORIZED')
        if(req.action==='release')delete task.ownerId
        task.status=req.action==='complete'?'completed':'pending'
      }else if(req.action==='edit')Object.assign(task,{subject:req.subject.trim(),description:req.description.trim()})
      else fail('TEAM_TASK_INVALID_TRANSITION')
      task.revision++
      return event(a,req.action,task)
    }
  }
  return {boards,writes}
}
function fixture(t,{depth=2,capacity=4,answer=()=>({}),running}={}){
  const dir=mkdtempSync(join(tmpdir(),'dsh-native-unit-'))
  const db=new Store(dir)
  const ids=models.map(({model})=>db.save({kind:'agent',name:model,provider:'local',model,policy:'inherit'},models))
  const [leader,group,alpha,beta]=ids
  const owner=db.save({kind:'team',name:'test',leader,members:ids.map(id=>({id}))},models)
  const roots=new Map(),sessions=new Map(),listeners=new Map(),calls=[],summaries=[],guards=[]
  let active=0,peak=0,disposed=0
  const ctx={
    on(event,fn,opts){
      if(!listeners.has(event))listeners.set(event,[])
      listeners.get(event)[opts?.prepend?'unshift':'push'](fn)
    },
    get(name){return ctx[name]},
    tools:{guard(fn){guards.push(fn)}},
    workingDirectory:{get:session=>session.header.cwd},
    sessionController:{
      async resolveAgent(id){return {agent:roots.get(id)}},
      async rename(){}
    },
    subagents:{
      maxActiveSubagents:capacity,
      resolveMaxDepth:()=>depth,
      getProvider:name=>name==='spawn'?{continuable:true,inheritsParentContext:false,
        capabilities:{agentOptions:true,agentPreset:true,depthLimit:true}}:undefined,
      rootOf:agent=>roots.get(agent.id),
      capacityOf:()=>({running:active,limit:capacity}),
      async startActivation(spec){
        assert.equal(spec.provider,'spawn')
        assert.equal(spec.delivery,'caller')
        assert.equal(spec.maxDepth,depth)
        assert.ok(roots.has(spec.parent.id)||sessions.get(spec.parent.id)?.live)
        assert.ok(active<capacity)
        const {childId:id,agentOptions,agentPreset,parent,cwd}=spec
        const header={id,parentSession:parent.id,agentPreset,cwd,origin:'subagent',delegationDepth:(parent.session.header.delegationDepth||0)+1}
        assert.ok(header.delegationDepth<=depth)
        const session={id,header},agent={id,session},controller=new AbortController()
        const call={...spec,agent,live:true}
        calls.push(call)
        sessions.set(id,call)
        const accepted='msg-'+randomUUID()
        const messages=[{id:accepted,source:{kind:'agent-message',senderSessionId:parent.id},content:spec.prompt}]
        const payload={agent,messages,signal:controller.signal,modelSelection:agentOptions}
        const dispatch=i=>listeners.get('agent/pre-step')[i]?.(payload,()=>dispatch(i+1))??Promise.resolve({kind:'enter',messages})
        peak=Math.max(peak,++active)
        const result=(async()=>{
          try{
            const decision=await dispatch(0)
            if(decision.kind!=='enter')return {stopReason:'refusal',output:[]}
            call.promptText=decision.messages.flatMap(m=>m.content.map(b=>b.text)).join('\n')
            const gate=(name,args={})=>guards[0]({name,agent,arguments:args})
            call.policy={file:gate('read',{file_path:'shared/data.txt'}),outside:gate('read',{file_path:'../private'}),write:gate('write'),shell:gate('run_code'),spawn:gate('subagent'),board:gate('team_task_update'),send:gate('send_message')}
            const {timeout=5,stopReason='completed',source=agentOptions,text='result-'+agentOptions.model}=await answer(call)
            running?.(call)
            await delay(timeout,null,{signal:controller.signal})
            const output=[{type:'text',text}]
            for(const fn of listeners.get('session/event'))fn(session,{type:'assistant/message',seq:7,data:{message:{content:output,source},usage:{inputTokens:5,outputTokens:2}}})
            return {stopReason,output}
          }catch(e){
            if(controller.signal.aborted)return {stopReason:'aborted',output:[]}
            throw e
          }finally{
            active--
            call.live=false
          }
        })()
        return {childId:id,name:'agent-'+calls.length,messageId:accepted,result,async dispose(){disposed++;controller.abort();await result}}
      }
    }
  }
  const runtime={
    ctx,
    team:{leaderSession:async()=>'fixed-team'},
    presets:{ensureAgentById:async id=>agentPresetId(id)},
    async createBranch(parentSession,cwd,agentPreset){
      const id='root-'+randomUUID()
      roots.set(id,{id,session:{id,header:{id,origin:'side',parentSession,cwd,agentPreset}}})
      return {sessionId:id}
    },
    async request(task,a,text){summaries.push(text);return {text:'summary',provider:a.provider,model:a.model}}
  }
  const flow=new Flow(db,runtime)
  installPolicy(ctx,db)
  const tree={owner,mode:'tree',text:'overall',tree:[
    {agent:group,parent:leader,text:'group-task'},
    {agent:alpha,parent:group,text:'alpha-task'},
    {agent:beta,parent:group,text:'beta-task'}
  ]}
  const batch={owner,mode:'batch',text:'repeat',batch:['task1','task2','task3','task4','task5'],workers:[alpha,beta],limit:2}
  const finish=async id=>{
    await flow.active.get(id)?.job
    return flow.native.decorate(db.detail(id))
  }
  t.after(async()=>{await flow.close();db.close();rmSync(dir,{recursive:true,force:true})})
  return {db,flow,ctx,ids,group,leader,alpha,beta,owner,calls,summaries,roots,tree,batch,finish,
    get peak(){return peak},get active(){return active},get disposed(){return disposed}}
}

test('native tree uses the live group leader, returns child reports and limits all native roles to local reads',async t=>{
  const f=fixture(t)
  const id=f.flow.start(f.tree,models)
  const d=await f.finish(id)
  assert.equal(d.status,'done',JSON.stringify(d.messages))
  assert.equal(d.native.logical,false)
  assert.equal(d.native.done,3)
  assert.equal(d.links.length,1)
  assert.equal(f.peak,3)
  const [group,...children]=f.calls
  assert.equal(group.parent.id,d.native.rootSession)
  assert.equal(group.agentPreset,agentPresetId(f.group))
  for(const call of children)assert.equal(call.parent.id,group.childId)
  assert.match(group.promptText,/result-alpha/)
  assert.match(group.promptText,/result-beta/)
  assert.match(f.summaries[0],/result-group/)
  for(const [i,call] of f.calls.entries()){
    assert.equal(call.policy.file,undefined)
    assert.ok(call.policy.write&&call.policy.spawn&&call.policy.outside&&call.policy.shell&&call.policy.board&&call.policy.send)
    assert.ok(nativeAccess(f.ctx,f.db,call.agent.session).denied)
    assert.equal(d.stages[i].stats.tokens,7)
    assert.equal(d.stages[i].session,call.childId)
    assert.equal(d.stages[i].parentSession,call.parent.id)
    assert.equal(call.agentPreset,agentPresetId(d.stages[i].agent))
    assert.equal(call.agentOptions.model,d.stages[i].model)
  }
  assert.ok(nativeAccess(f.ctx,f.db,group.parent.session).denied)
  assert.equal(f.db.get('SELECT count(*) n FROM meter').n,3)
  assert.equal(f.db.get('SELECT payload FROM jobs WHERE run=?',d.run).payload,'{}')
})
test('depth one retains all assignments and marks the logical handoff explicitly',async t=>{
  const f=fixture(t,{depth:1})
  const d=await f.finish(f.flow.start(f.tree,models))
  assert.equal(d.status,'done',JSON.stringify(d.messages))
  assert.equal(d.native.logical,true)
  assert.equal(f.calls.length,3)
  assert.ok(f.calls.every(a=>a.parent.id===d.native.rootSession))
  assert.match(f.calls.at(-1).promptText,/result-alpha/)
  assert.equal(d.stages[1].nativeDepth,1)
  assert.equal(d.stages[1].depth,2)
})
test('batch respects capacity, isolates failures and retries only failed items',async t=>{
  let first=true
  const f=fixture(t,{capacity:2,answer:call=>{
    if(call.promptText.includes('task2')&&first){first=false;return {stopReason:'max-tokens'}}
    return {}
  }})
  const id=f.flow.start({...f.batch,limit:6},models)
  const d=await f.finish(id)
  assert.equal(d.status,'blocked',JSON.stringify(d.messages))
  assert.equal(f.peak,2)
  assert.equal(d.native.canRetry,true)
  assert.equal(d.native.done,4)
  assert.match(d.stages[1].error,/max-tokens/)
  assert.equal(f.summaries.length,0)
  assert.throws(()=>f.flow.native.retry({id,run:'stale'}))
  f.flow.native.retry({id,run:d.run})
  const retried=await f.finish(id)
  assert.equal(retried.status,'done',JSON.stringify(retried.messages))
  assert.equal(retried.native.done,5)
  assert.equal(f.calls.length,6)
  assert.equal(retried.stages[1].attempt,2)
  assert.equal(retried.stages[1].previous[0].session,d.stages[1].session)
  assert.equal(retried.stages[1].previous[0].stats.tokens,7)
  assert.equal(retried.stages[1].stats.tokens,7)
  assert.equal(f.db.get('SELECT sum(tokens) n FROM meter').n,42)
  assert.equal(retried.stages[0].session,d.stages[0].session)
  assert.equal(f.roots.size,1)
  assert.throws(()=>f.flow.native.retry({id,run:d.run}))
})
test('stop disposes a live child, preserves completed work and resumes remaining items',async t=>{
  const started=Promise.withResolvers()
  let slow=true
  const f=fixture(t,{running:c=>{if(c.promptText.includes('task2'))started.resolve()},answer:c=>slow&&c.promptText.includes('task2')?{timeout:20000}:{}})
  const id=f.flow.start({...f.batch,limit:1},models)
  await started.promise
  f.flow.stop(id)
  const d=await f.finish(id)
  assert.equal(d.status,'interrupted')
  assert.equal(d.native.done,1)
  assert.equal(f.active,0)
  assert.equal(f.disposed,1)
  slow=false
  f.flow.resume(id)
  const after=await f.finish(id)
  assert.equal(after.status,'done')
  assert.equal(after.native.done,5)
  assert.equal(f.calls.length,6)
  assert.equal(d.stages[0].session,after.stages[0].session)
})
test('approval never starts child work early and final approval reuses recorded results',async t=>{
  const f=fixture(t)
  const id=f.flow.start({...f.batch,approval:true},models)
  const d=await f.finish(id)
  assert.equal(d.waiting.slot,'plan')
  assert.equal(f.calls.length,0)
  f.flow.approve(id,d.run,'plan',true,'approved')
  const pending=await f.finish(id)
  assert.equal(pending.waiting.slot,'final')
  assert.ok(f.calls.every(c=>c.promptText.includes('approved')))
  f.flow.approve(id,d.run,'final',true)
  assert.equal((await f.finish(id)).status,'done')
  assert.equal(f.calls.length,5)
  assert.equal(f.summaries.length,1)
})
test('rejects cycles, outsiders, duplicate workers, unsupported limits, images and unavailable providers',t=>{
  const f=fixture(t)
  const {tree,batch,leader,beta,group,owner}=f
  const bad=[
    {...tree,tree:[{agent:group,parent:beta,text:'forward'}]},
    {...tree,tree:[tree.tree[0],tree.tree[0]]},
    {...tree,tree:[{agent:leader,parent:leader,text:'cycle'}]},
    {...tree,tree:[{agent:'other',parent:leader,text:'outside'}]},
    {...batch,workers:[group,group]}, {...batch,limit:9},{...batch,limit:1.5},
    {...batch,batch:Array(101).fill('too many')},{...tree,image:{}},{...tree,target:group}
  ]
  for(const p of bad)assert.throws(()=>f.flow.native.prepare(p,f.db.snapshot(owner)))
  f.ctx.subagents=undefined
  assert.equal(f.flow.native.capabilities().available,false)
  assert.throws(()=>f.flow.native.prepare(batch,f.db.snapshot(owner)),/不可用/)
  assert.equal(f.calls.length,0)
})
test('an incorrect response model cannot be accepted as another member',async t=>{
  const f=fixture(t,{answer:()=>({source:{provider:'local',model:'lead'}})})
  const d=await f.finish(f.flow.start({...f.batch,batch:['task1']},models))
  assert.equal(d.status,'blocked')
  assert.equal(d.native.failed,1)
  assert.match(d.stages[0].error,/模型/)
  assert.equal(f.summaries.length,0)
})
test('a user concurrency cap of one takes precedence over an available second level',async t=>{
  const f=fixture(t)
  const d=await f.finish(f.flow.start({...f.tree,limit:1},models))
  assert.equal(d.status,'done')
  assert.equal(d.native.logical,true)
  assert.equal(d.native.limit,1)
  assert.equal(f.peak,1)
  assert.match(f.calls.at(-1).promptText,/result-beta/)
})
test('a third native level uses each actual parent while reserving slots for its descendants',async t=>{
  const f=fixture(t,{depth:3,capacity:3})
  const tree=f.tree.tree.map((s,i)=>i===2?{...s,parent:f.alpha}:s)
  const d=await f.finish(f.flow.start({...f.tree,tree},models))
  assert.equal(d.status,'done',JSON.stringify(d.messages))
  assert.equal(d.native.logical,false)
  assert.equal(f.peak,3)
  assert.equal(f.calls[1].parent.id,f.calls[0].childId)
  assert.equal(f.calls[2].parent.id,f.calls[1].childId)
  assert.match(f.calls[0].promptText,/result-alpha/)
  assert.match(f.calls[1].promptText,/result-beta/)
})
test('retrying an incomplete group preserves its successful sibling and uses a new live parent',async t=>{
  let fail=true
  const f=fixture(t,{answer:c=>c.agentOptions.model==='alpha'&&fail?{stopReason:'error'}:{}})
  const id=f.flow.start(f.tree,models)
  const d=await f.finish(id)
  assert.equal(d.status,'blocked')
  assert.equal(d.stages[2].state,'done')
  assert.equal(d.stages[1].state,'failed')
  assert.equal(f.summaries.length,0)
  fail=false
  f.flow.native.retry({id,run:d.run})
  const after=await f.finish(id)
  assert.equal(after.status,'done',JSON.stringify(after.messages))
  assert.equal(after.stages[2].session,d.stages[2].session)
  assert.equal(f.calls.filter(c=>c.agentOptions.model==='beta').length,1)
  assert.equal(after.stages[1].parentSession,after.stages[0].session)
  assert.match(f.calls.at(-2).promptText,/result-beta/)
})
test('two projects with the same members have distinct roots and immutable bindings',async t=>{
  const f=fixture(t)
  const ids=['one','two'].map(text=>f.flow.start({...f.batch,text,batch:[text]},models))
  const [d1,d2]=await Promise.all(ids.map(id=>f.finish(id)))
  assert.equal(d1.status,'done')
  assert.equal(d2.status,'done')
  assert.notEqual(d1.native.rootSession,d2.native.rootSession)
  for(const d of [d1,d2]){
    const s=d.stages[0]
    const binding=f.db.get('SELECT * FROM bindings WHERE session=?',s.session)
    assert.equal(binding.thread,d.id)
    assert.equal(JSON.parse(binding.signature).parent,d.native.rootSession)
    assert.equal(f.db.get('SELECT thread FROM meter WHERE session=?',s.session).thread,d.id)
    assert.throws(()=>f.flow.start({owner:f.owner,text:'reuse',thread:d.id},models),/原生项目/)
  }
})
test('a capacity race waits and retries reservation without substituting an ordinary session',async t=>{
  const f=fixture(t)
  const sub=f.ctx.subagents,start=sub.startActivation.bind(sub)
  let reserved
  sub.startActivation=async spec=>{
    if(!reserved){
      reserved=spec.childId
      throw Object.assign(new Error('busy'),{code:'ACTIVATION_LIMIT_REACHED'})
    }
    assert.equal(spec.childId,reserved)
    return start(spec)
  }
  const d=await f.finish(f.flow.start({...f.batch,batch:['task']},models))
  assert.equal(d.status,'done')
  assert.equal(d.stages[0].session,reserved)
  assert.equal(d.messages.filter(m=>m.text.includes('等待空位')).length,1)
  assert.equal(d.stages[0].waitingForCapacity,undefined)
  assert.equal(f.calls.length,1)
  assert.equal(f.summaries.length,1)
})
test('member-specific denials remain effective inside the read-only ceiling',async t=>{
  const f=fixture(t)
  const profile=f.db.profiles().find(a=>a.id===f.alpha)
  f.db.save({...profile,policy:'none'},models)
  const d=await f.finish(f.flow.start({...f.batch,batch:['a','b']},models))
  assert.equal(d.status,'done')
  assert.ok(f.calls[0].policy.file)
  assert.equal(f.calls[1].policy.file,undefined)
  assert.ok(f.calls.every(c=>c.policy.write&&c.policy.spawn))
})
test('opt-in board mirrors nested dependencies and real child owners on its own project root only',async t=>{
  const f=fixture(t),{boards,writes}=boardFixture(f)
  assert.equal(f.flow.native.capabilities().boardAvailable,true)
  const id=f.flow.start({...f.tree,nativeBoard:true,approval:true},models)
  const pending=await f.finish(id)
  assert.equal(pending.native.board.state,'pending')
  assert.equal(writes.length,0)
  f.flow.approve(id,pending.run,'plan',true)
  const d=await f.finish(id)
  assert.equal(d.status,'approval',JSON.stringify(d.messages))
  assert.equal(d.native.board.state,'synced',JSON.stringify(d.native.board))
  assert.equal(d.native.board.synced,3)
  assert.equal(boards.size,1)
  assert.equal(boards.has('fixed-team'),false)
  assert.ok(writes.every(w=>w.root===d.native.rootSession))
  const tasks=boards.get(d.native.rootSession).tasks
  assert.equal(tasks.length,3)
  for(const s of d.stages.filter(s=>s.native)){
    const task=tasks.find(x=>x.id===s.board.id)
    assert.equal(task.ownerId,s.session)
    assert.match(task.description,/来源为固定团队工作台/)
    assert.ok(task.description.includes(s.todo))
    assert.ok(task.description.includes(d.run))
    assert.equal(task.status,'completed')
    assert.equal(task.revision,3)
    assert.equal(s.board.revision,3)
    assert.deepEqual(task.writeScopes,[])
    assert.ok(writes.find(w=>w.action==='claim'&&w.task.id===task.id&&w.agent===s.session))
  }
  assert.deepEqual(tasks.find(t=>t.id===d.stages[0].board.id).blockedBy,d.stages.slice(1,3).map(s=>s.board.id))
  const count=writes.length
  f.flow.approve(id,pending.run,'final',true)
  assert.equal((await f.finish(id)).status,'done')
  assert.equal(writes.length,count)
  const second=await f.finish(f.flow.start({...f.batch,batch:['x'],nativeBoard:true},models))
  assert.equal(second.native.board.state,'synced')
  assert.notEqual(second.native.rootSession,d.native.rootSession)
  assert.equal(boards.get(second.native.rootSession).tasks.length,1)
  assert.equal(boards.get(d.native.rootSession).tasks.length,3)
})
test('opt-out, missing service and unknown projection version preserve execution without changing Team mode',async t=>{
  const f=fixture(t)
  const run=flag=>f.finish(f.flow.start({...f.batch,batch:['one'],nativeBoard:flag},models))
  assert.equal(f.flow.native.capabilities().boardAvailable,false)
  const absent=await run(true)
  assert.equal(absent.status,'done')
  assert.equal(absent.native.board.state,'unavailable')
  const {writes}=boardFixture(f,{version:99})
  for(const flag of [false,undefined,'true']){
    const d=await run(flag)
    assert.equal(d.status,'done')
    assert.equal(d.native.board.state,'off')
  }
  const unsupported=await run(true)
  assert.equal(unsupported.status,'done')
  assert.equal(unsupported.native.board.state,'unavailable')
  assert.equal(writes.length,0)
})
test('retry reuses existing native task ids, releases failed work and leaves finished revisions alone',async t=>{
  let fail=true
  const f=fixture(t,{answer:c=>c.promptText.includes('task1')&&fail?{stopReason:'error'}:{}})
  const {boards,writes}=boardFixture(f)
  const id=f.flow.start({...f.batch,batch:['task1','task2'],nativeBoard:true},models)
  const d=await f.finish(id)
  const tasks=boards.get(d.native.rootSession).tasks
  assert.equal(d.status,'blocked')
  assert.equal(tasks[0].status,'pending')
  assert.match(tasks[0].subject,/待重试/)
  assert.equal(tasks[1].status,'completed')
  const oldOwner=d.stages[0].session
  fail=false
  f.flow.native.retry({id,run:d.run})
  const after=await f.finish(id)
  assert.equal(after.status,'done')
  assert.equal(after.native.board.synced,2)
  assert.equal(writes.filter(w=>w.action==='create').length,2)
  assert.equal(writes.filter(w=>w.action==='enabled').length,1)
  assert.equal(tasks[1].revision,3)
  assert.equal(tasks[0].status,'completed')
  assert.doesNotMatch(tasks[0].subject,/待重试/)
  assert.equal(tasks[0].ownerId,after.stages[0].session)
  assert.notEqual(tasks[0].ownerId,oldOwner)
})
test('external revisions are preserved, never interpreted as local completion or overwritten',async t=>{
  let boards
  const f=fixture(t,{answer:c=>{
    const task=boards.get(c.parent.id).tasks[0]
    task.revision++
    task.subject='external change'
    return {}
  }})
  const fixtureBoard=boardFixture(f)
  boards=fixtureBoard.boards
  const d=await f.finish(f.flow.start({...f.batch,batch:['single'],nativeBoard:true},models))
  assert.equal(d.status,'done')
  assert.equal(d.native.board.state,'conflict')
  assert.equal(d.native.board.conflicts,1)
  assert.equal(boards.get(d.native.rootSession).tasks[0].subject,'external change')
  assert.equal(fixtureBoard.writes.filter(w=>w.action==='complete').length,0)
})
test('a manually disabled board stays disabled when failed members retry',async t=>{
  let boards,first=true
  const f=fixture(t,{answer:c=>{
    if(!first)return {}
    first=false
    boards.get(c.parent.id).enabled=false
    return {stopReason:'error'}
  }})
  const b=boardFixture(f)
  boards=b.boards
  const id=f.flow.start({...f.batch,batch:['task1'],nativeBoard:true},models)
  const d=await f.finish(id)
  assert.equal(d.native.board.state,'disabled')
  f.flow.native.retry({id,run:d.run})
  const after=await f.finish(id)
  assert.equal(after.status,'done')
  assert.equal(after.native.board.enabled,false)
  assert.equal(b.writes.filter(w=>w.action==='enabled').length,1)
})
test('uncertain DSH append is verified against the live task before flushing, never replayed',async t=>{
  const f=fixture(t)
  const {writes}=boardFixture(f,{initiallyOn:true,onWrite:w=>{
    if(w.action!=='enabled')throw Object.assign(Error('uncertain'),{code:'TEAM_TASK_PERSISTENCE_UNCONFIRMED'})
  }})
  const d=await f.finish(f.flow.start({...f.batch,batch:['one'],nativeBoard:true},models))
  assert.equal(d.status,'done')
  assert.equal(d.native.board.state,'synced')
  assert.deepEqual(writes.map(w=>w.action),['create','claim','complete'])
})
test('an exhausted DSH task board never blocks independent batch execution',async t=>{
  const f=fixture(t),{writes}=boardFixture(f,{capacity:1})
  const d=await f.finish(f.flow.start({...f.batch,batch:['one','two'],nativeBoard:true},models))
  assert.equal(d.status,'done')
  assert.equal(d.native.board.state,'partial')
  assert.match(d.native.board.error,/上限/)
  assert.equal(d.native.board.synced,1)
  assert.equal(writes.filter(w=>w.action==='create').length,1)
  assert.equal(f.calls.length,2)
})
test('a stopped activation releases its board owner, and resume reuses that same task',async t=>{
  const started=Promise.withResolvers()
  let slow=true
  const f=fixture(t,{running:()=>started.resolve(),answer:()=>({timeout:slow?15000:2})})
  const {writes,boards}=boardFixture(f)
  const id=f.flow.start({...f.batch,batch:['wait'],nativeBoard:true},models)
  await started.promise
  f.flow.stop(id)
  const d=await f.finish(id)
  const task=boards.get(d.native.rootSession).tasks[0]
  assert.equal(d.status,'interrupted')
  assert.equal(task.status,'pending')
  assert.equal(task.ownerId,undefined)
  assert.match(task.subject,/已中断/)
  assert.equal(f.flow.native.activations.size,0)
  slow=false
  f.flow.resume(id)
  const after=await f.finish(id)
  assert.equal(after.status,'done')
  assert.equal(after.stages[0].board.id,task.id)
  assert.equal(task.status,'completed')
  assert.equal(writes.filter(w=>w.action==='create').length,1)
  assert.equal(f.flow.native.activations.size,0)
})
test('a stale root instance has no authority to enable Team mode',async t=>{
  const f=fixture(t),{writes}=boardFixture(f)
  f.ctx.agents.get=id=>({id})
  const d=await f.finish(f.flow.start({...f.batch,batch:['x'],nativeBoard:true},models))
  assert.equal(d.status,'done')
  assert.equal(d.native.board.state,'unauthorized')
  assert.equal(writes.length,0)
})
test('a conflicting deleted board entry cannot be recreated on retry',async t=>{
  let fail=true
  const f=fixture(t,{answer:()=>fail?{stopReason:'error'}:{}})
  const {boards,writes}=boardFixture(f)
  const id=f.flow.start({...f.batch,batch:['one'],nativeBoard:true},models)
  const d=await f.finish(id)
  const original=boards.get(d.native.rootSession).tasks[0]
  original.status='deleted'
  original.revision++
  fail=false
  f.flow.native.retry({id,run:d.run})
  const after=await f.finish(id)
  assert.equal(after.status,'done')
  assert.equal(after.native.board.conflicts,1)
  assert.equal(writes.filter(w=>w.action==='create').length,1)
  assert.equal(original.status,'deleted')
})
for(const complete of [true,false])test('cold restart '+(complete?'reuses an authenticated durable turn exactly once':'requires review of an ambiguous partial turn'),async t=>{
  const f=fixture(t,{answer:()=>({stopReason:'aborted'})})
  const id=f.flow.start({...f.batch,batch:['task1']},models)
  const initial=await f.finish(id)
  const s=initial.stages[0],call=f.calls[0]
  assert.equal(initial.status,'blocked')
  const header=call.agent.session.header
  const events=[
    {seq:2,type:'user/message',data:{id:s.messageId,source:{kind:'agent-message',senderSessionId:s.parentSession}}},
    {seq:7,type:'assistant/message',data:{message:{source:call.agentOptions,content:[{type:'text',text:'durable'}]},usage:{inputTokens:5,outputTokens:2}}},
    {seq:8,type:'turn/end',data:{reason:{kind:complete?'completed':'interrupted'}}}
  ]
  let closed=false
  f.ctx.sessionPersistence={
    async stat(session){assert.equal(session,s.session);return {header}},
    async open(session,access){
      assert.equal(session,s.session)
      assert.equal(access,'read')
      return {read:async()=>({events}),close:async()=>{closed=true}}
    }
  }
  // Simulate the persisted checkpoint immediately before the stage's commit.
  f.db.sql("UPDATE threads SET status='recovering' WHERE id=?",id)
  f.db.sql("UPDATE stages SET state='running' WHERE run=? AND slot=?",initial.run,s.slot)
  await f.flow.recover()
  const d=await f.finish(id)
  assert.equal(closed,true)
  assert.equal(f.calls.length,1)
  assert.equal(f.db.get('SELECT sum(tokens) n FROM meter').n,7)
  if(complete){
    assert.equal(d.status,'done',JSON.stringify(d.messages))
    assert.equal(d.stages[0].result,'durable')
    assert.equal(d.stages[0].attempt,1)
    assert.match(f.summaries[0],/durable/)
  }else{
    assert.equal(d.status,'blocked')
    assert.equal(d.native.canRetry,true)
    assert.match(d.stages[0].error,/手动重试/)
    assert.equal(f.summaries.length,0)
  }
})
