import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Store,Notice} from '../plugin/store.js'
import {TeamRoom} from '../plugin/teamroom.js'
import {teamPresetId,agentPresetId} from '../plugin/presets.js'
import {Flow} from '../plugin/flow.js'
import {Branches} from '../plugin/branches.js'
import {MemberHealth} from '../plugin/member-health.js'
import {TaskWindows} from '../plugin/task-windows.js'
import {toolEvents} from '../plugin/task-evidence.js'
import {GroupMonitor} from '../plugin/group-monitor.js'
import {dispatch,handler} from '../plugin/index.js'

function fixture(t){
  const path=mkdtempSync(join(tmpdir(),'monitor-teams-'))
  const db=new Store(path)
  const models=['甲','乙','丙'].map(model=>({model,provider:'local',efforts:[]}))
  const ids=models.map(m=>db.save({...m,name:m.model,kind:'agent',policy:'inherit'},models))
  const team=db.save({kind:'team',name:'编辑部',leader:ids[0],members:ids.map(id=>({id}))},models)
  const root={id:'ws',title:'工作区',path,sessionIds:['main','other']}
  const agents=new Map(),calls=[]
  const ctx={agents,sessions:{get:id=>agents.get(id)?.session},workspaceRegistry:{get:()=>root,list:()=>[root],archivedSessionIds:[]}}
  const pool=new Branches(ctx,db)
  const runtime={ctx,branches:pool,catalog:async()=>models,request:async(task,a,text,media,signal,request)=>{
    const id='branch-'+task.id
    const session={id,header:{origin:'side',parentSession:task.parentSession,id,agentPreset:agentPresetId(a.id),cwd:path},seq:0}
    const events=[]
    session.snapshotEvents=()=>events
    const agent={session,status:'running',inbox:{nextTurn:[],nextStep:[]},model:{current:()=>a}}
    agents.set(id,agent)
    pool.register({agent,dispose(){}},a)
    db.sql('INSERT INTO links VALUES(?,?,?)',task.id,a.id,id)
    const emit=(type,data={})=>{
      const ev={seq:session.seq++,time:Date.now(),type,data}
      events.push(ev)
      room.group.monitor.observe(session,ev)
      return ev
    }
    room.group.control.sending(task,a,request,agent)
    emit('user/message',{source:{rpcId:request}})
    room.group.control.received(task.run,request,session)
    const call={task,a,agent,session,request,emit}
    calls.push(call)
    try{
      await f.execute?.(call)
      return {text:'已交付',model:a.model,provider:a.provider,sessionId:id,tokens:17}
    }finally{emit('turn/end');agent.status='idle'}
  }}
  const flow=new Flow(db,runtime),room=new TeamRoom(db,runtime,{},ctx)
  flow.team=room
  room.flow=flow
  flow.windows=new TaskWindows(flow,room.workspace)
  flow.health=new MemberHealth(room)
  for(const id of root.sessionIds){
    const session={id,header:{id,cwd:path,agentPreset:teamPresetId(team)},snapshotEvents:()=>[]}
    agents.set(id,{session})
    room.workspace.usePreset(session,team)
  }
  const f={db,ctx,calls,room,ids,team,agents,monitor:room.group.monitor,
    post:(session='main',target=ids[1],text='校对')=>room.sessionPost(session,{text,target}),
    wait:r=>flow.active.get(r.thread)?.job,
    api:(action,p={})=>dispatch(db,flow,runtime,{action,session:'main',bindingId:room.workspace.route('main').bindingId,team,...p},{team:room})}
  t.after(async()=>{await flow.close();await pool.close();await room.close();db.close();rmSync(path,{recursive:true,force:true})})
  return f
}

test('one DSH retry is separate from branch attempts, persists and exposes only same-group facts',async t=>{
  const f=fixture(t),ready=Promise.withResolvers(),release=Promise.withResolvers()
  const other=await f.post('other',f.ids[1],'另一群的私有内容')
  await f.wait(other)
  f.execute=async c=>{
    c.emit('step/start')
    c.emit('request/header',{header:{config:{provider:'provider',model:'actual',apiKey:'secret-header'}}})
    c.emit('request/context',{contextWindow:2000})
    c.emit('assistant/message',{message:{source:{model:'actual',provider:'provider'},content:'secret-text'},
      usage:{inputTokens:100,cacheReadTokens:70,cacheWriteTokens:30,outputTokens:55}})
    if(c.a.id!==f.ids[1])return
    const trace=toolEvents(f.db),exec={name:'read',arguments:{path:'secret-path'}}
    trace.begin(exec,{project:{kind:'team'},thread:c.task.id,agent:c.a.id})
    trace.end(exec,false)
    f.db.sql('INSERT INTO group_progress VALUES(?,?,?,?)',c.task.run,'progress','已完成第一轮',Date.now())
    const ev=c.emit('llm/retry',{retryId:'private-id',retry:1,maxRetries:3,mode:'normal',delayMs:3200,
      failure:{code:'RATE_LIMIT',message:'secret-reason'}})
    f.monitor.observe(c.session,ev)
    ready.resolve(c)
    await release.promise
  }
  const r=await f.post(),c=await ready.promise
  try{
    const sibling=await f.post('main',f.ids[2])
    await f.wait(sibling)
    const before=f.calls.length
    const members=await f.monitor.status('main')
    const x=members[1].executions[0]
    assert.equal(x.run,r.run)
    assert.equal(x.label,'等待请求重试')
    assert.equal(x.llmRetry.scheduled,1)
    assert.equal(x.llmRetry.started,0)
    assert.equal(x.llmRetry.current.reason,'限流')
    assert.equal(x.actualModel,'actual')
    assert.equal(x.tools[0].name,'read')
    assert.equal(x.tools[0].state,'done')
    assert.equal(x.progress,'已完成第一轮')
    assert.equal(x.context.pressureTokens,200)
    assert.equal(x.context.contextWindow,2000)
    assert.equal(x.branchAttempts,1)
    assert.equal(members[2].executions[0].llmRetry.scheduled,0)
    assert.doesNotMatch(JSON.stringify(members),/secret|另一群|private-id|branch-/)
    await assert.rejects(f.monitor.status('main',{run:other.run}),Notice)
    c.emit('llm/retry-started',{retry:1})
    const panel=(await f.room.sessionInfo('main')).projects.find(p=>p.run===r.run).execution
    const status=(await f.monitor.status('main',{run:r.run}))[1].executions[0]
    assert.equal(status.label,'请求重试中')
    assert.equal(status.llmRetry.started,1)
    assert.deepEqual({...status,elapsedMs:0},{...panel,elapsedMs:0})
    assert.equal(f.calls.length,before)
    const page=await f.api('groupOverview')
    assert.deepEqual(page.items.map(x=>x.run),[r.run])
  }finally{release.resolve()}
  await f.wait(r)
  f.room.group.monitor=new GroupMonitor(f.room.group)
  const after=(await f.room.group.monitor.status('main',{run:r.run}))[1].executions[0]
  assert.equal(after.delivered,true)
  assert.equal(after.llmRetry.current,null)
  assert.equal(after.llmRetry.started,1)
  assert.doesNotMatch(JSON.stringify(f.db.all('SELECT * FROM group_samples')),/secret|private-id/)
})

test('manual compaction rechecks ownership, host capability, idle state, branch and revision, retaining group history',async t=>{
  const f=fixture(t),r=await f.post()
  await f.wait(r)
  const project=async()=> (await f.room.sessionInfo('main')).projects[0]
  const original=await project()
  assert.match(original.compact.reason,/未提供/)
  assert.equal(original.execution.actualModel,null)
  const {agent,session}=f.calls[0]
  let count=0
  f.ctx.compaction={compactNow:async(a,signal)=>{
    assert.equal(a,agent)
    assert.equal(signal.aborted,false)
    count++
    f.calls[0].emit('compaction/summary',{provider:'local',model:'乙',usage:{inputTokens:20,outputTokens:5}})
    return {shadowedSeqs:[1,2,3],shadowedTokenCount:120}
  }}
  const p=await project()
  assert.ok(p.compact.allowed)
  const input={branch:session.id,thread:p.thread,run:p.run,version:p.receipt.version,seq:p.compact.seq,confirmed:true}
  const go=extra=>f.api('groupCompact',{...input,...extra})
  for(const extra of [{branch:'main'},{version:'expired'},{seq:99},{confirmed:false},{session:'other'}])
    await assert.rejects(go(extra),Notice)
  agent.inbox.nextStep.push({})
  await assert.rejects(go(),Notice)
  agent.inbox.nextStep.length=0
  f.ctx.workspaceRegistry.archivedSessionIds.push(session.id)
  await assert.rejects(go(),Notice)
  f.ctx.workspaceRegistry.archivedSessionIds.length=0
  const previous=(await f.room.sessionInfo('main')).group
  assert.equal(count,0)
  assert.deepEqual(await go(),{count:3,tokens:120})
  assert.deepEqual((await f.room.sessionInfo('main')).group,previous)
  assert.equal(f.db.get('SELECT sum(tokens) n FROM meter WHERE session=?',session.id).n,25)
  await assert.rejects(go(),Notice)
  assert.equal(count,1)
})

test('owner overview resolves only a verified native team root and stays out of model responses',async t=>{
  const f=fixture(t)
  const one=await f.post('main'),two=await f.post('other',f.ids[2],'仅限另一群')
  await Promise.all([f.wait(one),f.wait(two)])
  const rows=(await f.api('groupOverview',{history:true})).items
  assert.equal(rows.length,2)
  const other=rows.find(r=>r.session==='other')
  assert.equal(other.title,'仅限另一群')
  assert.deepEqual(await f.api('groupLocate',other),{sessionId:'other',thread:two.thread,run:two.run})
  await assert.rejects(f.api('groupLocate',{...other,thread:one.thread}),Notice)
  assert.doesNotMatch(JSON.stringify(await f.monitor.status('main')),/仅限另一群/)
  f.ctx.workspaceRegistry.archivedSessionIds=['other']
  assert.equal((await f.api('groupOverview',{history:true})).items.length,1)
  await assert.rejects(f.api('groupLocate',other),Notice)
  let code
  await handler(()=>assert.fail('non-owner reached management endpoint'))({},{
    writeHead:c=>{code=c},end(){}},{principal:{kind:'guest'}})
  assert.equal(code,403)
})
