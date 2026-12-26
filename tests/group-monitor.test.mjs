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
    assert.ok(panel.monitor.extension)
    assert.equal(status.monitor.extension,undefined)
    delete panel.monitor.extension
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

test('answer mode scopes effort to one root, respects native changes, and skips unrelated history on a new prompt',async t=>{
  const f=fixture(t),agent=f.agents.get('main'),leader=f.ids[0]
  let selected={model:'甲',provider:'local',reasoningEffort:'medium'}
  agent.model={current:()=>selected,select:v=>{selected=v}}
  agent.status='idle'
  const main=await f.room.sessionInfo('main')
  assert.equal(main.answerMode.mode,'auto')
  const menus=await f.room.runtime.catalog()
  menus[0].efforts=['low','medium','high'].map(id=>({id}))
  const mode=(mode,p={})=>f.api('groupAnswerMode',{mode,leader,...p})
  await assert.rejects(mode('auto',{leader:f.ids[1]}),Notice)
  await assert.rejects(mode('owner'),Notice)
  await assert.rejects(mode('fast',{bindingId:'wrong'}),Notice)
  assert.equal((await mode('fast')).mode,'fast')
  assert.equal(selected.reasoningEffort,'low')
  assert.equal((await f.room.sessionInfo('other')).answerMode.mode,'auto')
  const {group}=f.room
  const original=group.timeline
  const user={type:'user/message',time:5000,data:{source:{kind:'user'},id:'prompt55',content:[{type:'text',text:'帮我核对标题'}]}}
  agent.session.snapshotEvents=()=>[{type:'turn/start',time:4900},user]
  let count=0
  group.timeline=function(...args){count++;return original.apply(this,args)}
  assert.match(group.leaderContext(agent.session),/优先简短直接回答/)
  assert.equal(count,0)
  f.db.sql('INSERT INTO group_marks VALUES(?,?,?,?)','main','u:prompt55',1,JSON.stringify({edited:true,text:'检查新标题'}))
  assert.match(group.leaderContext(agent.session),/检查新标题/)
  assert.equal(count,1)
  assert.equal((await mode('deep')).effort,'high')
  assert.match(group.leaderContext(agent.session),/核实关键事实/)
  assert.equal((await mode('auto')).mode,'auto')
  assert.equal(selected.reasoningEffort,'medium')
  await mode('fast')
  selected.reasoningEffort='high'
  await mode('auto')
  assert.equal(selected.reasoningEffort,'high')
  agent.status='running'
  await assert.rejects(mode('fast'),Notice)
  agent.status='idle'
  menus[0].efforts=[]
  assert.equal((await mode('fast')).effort,null)
  assert.equal(selected.reasoningEffort,'high')
})

test('main compaction requires a confirmed unchanged idle owner session, no pending work and the original leader',async t=>{
  const f=fixture(t),agent=f.agents.get('main'),leader=f.ids[0]
  let invoked=0
  agent.status='idle'
  agent.session.seq=300
  agent.model={current:()=>({model:'甲',provider:'local'})}
  const compact=(p={})=>f.api('groupCompactMain',{leader,seq:300,confirmed:true,...p})
  await assert.rejects(compact(),Notice)
  f.ctx.compaction={compactNow:async a=>{assert.equal(a,agent);invoked++;return {shadowedSeqs:[1,2]}}}
  assert.equal((await f.room.sessionInfo('main')).mainContext.seq,300)
  for(const p of [{leader:f.ids[1]},{seq:299},{confirmed:false},{bindingId:'b'}])await assert.rejects(compact(p),Notice)
  agent.inbox={nextTurn:[{}]}
  await assert.rejects(compact(),Notice)
  agent.inbox.nextTurn=[]
  agent.status='running'
  await assert.rejects(compact(),Notice)
  agent.status='idle'
  assert.equal(invoked,0)
  assert.deepEqual(await compact(),{count:2})
  assert.equal(invoked,1)
})

test('worker log retains only bounded verified events with per-request alerts and pending tool diagnostics',async t=>{
  const f=fixture(t),ready=Promise.withResolvers(),release=Promise.withResolvers()
  f.execute=async c=>{ready.resolve(c);await release.promise}
  const {run}=await f.post()
  const {agent,request,emit}=await ready.promise
  try{
    const timeline=async()=> (await f.room.sessionInfo('main')).projects.find(p=>p.run===run).execution.monitor
    const fire=(kind,x={})=>f.monitor.deadline({kind,run,request,ts:Date.now(),...x})
    const frame=frame=>f.monitor.stream({agent,frame})
    emit('step/start')
    const idle=(await timeline()).lastProgressAt
    frame({type:'start',attemptId:1})
    assert.equal((await timeline()).activity.action,'等待模型响应')
    assert.equal((await timeline()).lastProgressAt,idle)
    frame({type:'chunk',attemptId:1,index:0,chunk:{type:'reasoning-delta',text:'NEVER-STORE-PRIVATE'}})
    assert.equal((await timeline()).activity.action,'模型正在生成')
    for(let i=0;i<42;i++){emit('step/start');emit('assistant/message',{message:{content:'NEVER-STORE-TEXT'}})}
    const before=await timeline()
    assert.equal(before.truncated,true)
    assert.equal(before.events.length,64)
    const trace=toolEvents(f.db),exec={name:'read',arguments:{key:'NEVER-STORE-PATH'}}
    const link={project:{kind:'team'},thread:agent.session.id.replace(/^branch-/,''),agent:f.ids[1]}
    trace.begin(exec,link)
    trace.end(exec,false)
    trace.begin({name:'browser_click',arguments:{token:'NEVER-STORE-ARG'}},link)
    fire('warning75',{request:'unrelated'})
    assert.equal((await timeline()).level,'info')
    fire('warning75');fire('warning75')
    const warned=await timeline()
    assert.equal(warned.events.filter(e=>e.label.includes('75%')).length,1)
    assert.equal(warned.level,'warning')
    assert.equal(warned.lastSuccess,'读取文件')
    fire('renewed')
    assert.equal((await timeline()).level,'info')
    fire('warning90')
    fire('expired',{reason:'idle'})
    fire('failed',{unconfirmed:true})
    const failed=await timeline()
    assert.equal(failed.level,'danger')
    assert.match(failed.detail,/浏览器操作/)
    assert.match(failed.advice,/缺少成功回执/)
    assert.doesNotMatch(JSON.stringify(f.db.all('SELECT * FROM group_execution_logs')),/NEVER-STORE/)
    assert.equal((await f.room.sessionInfo('other')).projects.length,0)
    fire('warning90')
    assert.deepEqual(await timeline(),failed)
  }finally{release.resolve()}
})

test('live worker activity reports concurrent operations, failed receipts and real stages without raw inputs',async t=>{
  const f=fixture(t),ready=Promise.withResolvers(),release=Promise.withResolvers()
  f.execute=async c=>{ready.resolve(c);await release.promise}
  const job=await f.post(),{run}=job
  const {task,agent,emit,a}=await ready.promise
  const trace=toolEvents(f.db),link={project:{kind:'team'},thread:task.id,agent:a.id}
  const info=async()=>(await f.room.sessionInfo('main')).projects.find(p=>p.run===run)
  const activity=async()=>(await info()).execution.monitor.activity
  try{
    emit('step/start');emit('request/header')
    assert.equal((await activity()).action,'等待模型响应')
    assert.equal((await activity()).steps,1)
    const read={name:'read',arguments:{file_path:'PRIVATE-ARG/src/task.js'}}
    const test={name:'pwsh',arguments:{command:'npm test -- --name PRIVATE-ARG'}}
    trace.begin(read,link);trace.begin(test,link)
    const live=await activity()
    assert.match(live.action,/正在读取源码、运行测试.*并行 2 项/)
    trace.end(read,false)
    assert.equal((await activity()).action,'正在运行测试')
    trace.end(test,true)
    assert.equal((await activity()).recent.at(-1).state,'failed')
    for(let i=0;i<7;i++){
      const op={name:'group_project',arguments:{op:'impact',query:'PRIVATE-ARG'}}
      trace.begin(op,link);trace.end(op,false)
    }
    const denied={name:'edit',arguments:{file_path:'PRIVATE-ARG/tests/file.ts'}}
    trace.begin(denied,link,'权限不足')
    const unsafe={name:'bash',arguments:{command:'npm test && echo PRIVATE-ARG'}}
    trace.begin(unsafe,link);trace.end(unsafe,false)
    const update={name:'group_progress'}
    trace.begin(update,link);trace.end(update,false)
    emit('step/start');emit('request/context')
    const view=await activity()
    assert.equal(view.action,'等待模型响应')
    assert.equal(view.steps,2)
    assert.deepEqual(view.recent.slice(-3).map(t=>[t.label,t.state,t.count]),[
      ['分析代码影响','done',7],['编辑文件','denied',1],['运行命令','done',1]])
    const data=await f.room.sessionInfo('main')
    const project=data.projects.find(p=>p.run===run)
    Object.assign(project,{workflow:'w',node:'b'})
    data.workflows=[{id:'w',tasks:[{id:'a',phase:'one'},{id:'b',phase:'two',phaseTitle:'核对订单',run},
      {id:'c',phase:'two'},{id:'d',phase:'three'}]}]
    f.monitor.decorate(data)
    assert.equal(project.execution.monitor.activity.stage,'计划第 2 / 3 步 · 核对订单')
    assert.doesNotMatch(JSON.stringify(f.db.all('SELECT * FROM group_execution_logs')),/PRIVATE-ARG|task\.js|npm test|核对订单/)
    assert.ok((await f.room.group.workerPrompt(task,a)).includes('group_progress'))
    assert.equal(agent.session.header.origin,'side')
  }finally{release.resolve();await f.wait(job)}
  assert.equal((await activity()).action,null)
})
