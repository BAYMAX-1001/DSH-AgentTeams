import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {Store,Notice} from '../plugin/store.js'
import {Flow} from '../plugin/flow.js'
import {TeamRoom} from '../plugin/teamroom.js'
import {TaskWindows} from '../plugin/task-windows.js'
import {MemberHealth} from '../plugin/member-health.js'
import {Presets,agentPresetId,teamPresetId} from '../plugin/presets.js'
import {access,canDelegate} from '../plugin/policy.js'
import {workspaceRoute} from '../plugin/workspace-access.js'

const models=['主管','设计'].map(model=>({model,provider:'mock',efforts:[]}))

// Mimic the host's live session cache and durable headers separately. A
// completely blank conversation only survives a restart if flush() was called.
function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'dsh-room-workspaces-'))
  const live=new Map(),saved=new Map(),registry=new Map(),created=[],observed=[],calls=[]
  for(const id of ['alpha','beta']){
    const path=join(root,id)
    mkdirSync(path)
    registry.set(id,{id,title:'项目 '+id,path,sessionIds:[],async attachSession(session){
      if(!this.sessionIds.includes(session))this.sessionIds.push(session)
    }})
  }
  const f={root,live,saved,registry,created,observed,calls}
  const hydrate=(id,header,activePreset)=>{
    const registered=[]
    const session={id,header,activePreset,append(){assert.fail('must not inject model turns')},
      snapshotEvents(){assert.equal(f.room.workspace.route(id)?.kind,'team','never copy private/task transcripts');return this.events||[]}}
    const agent={id,session,registered,status:'idle',ctx:{commands:{register:def=>registered.push(def)}}}
    live.set(id,agent)
    f.room.installCommands(agent,f.room.workspace.route(id).team)
    return agent
  }
  const ctx=f.ctx={
    workspaceRegistry:{get:id=>registry.get(id),list:()=>[...registry.values()],archivedSessionIds:[]},
    agents:live,agentPresets:{presetForSession:s=>s.activePreset??s.header.agentPreset},
    sessions:{get:id=>live.get(id)?.session,async flush(s){saved.set(s.id,{header:{...s.header},preset:s.activePreset})}},
    sessionQuery:{async observeSession(id){
      const data=saved.get(id)
      if(!data)throw Object.assign(Error('missing'),{code:'SESSION_QUERY_SESSION_NOT_FOUND'})
      return {header:data.header,projections:{values:{agentPreset:data.preset}},[Symbol.dispose](){observed.push(id)}}
    }},
    sessionController:{
      async create({sessionId:id,workspaceId,agentPreset}){
        const route=workspaceRoute(ctx,f.db,id)
        assert.equal(route.pending,true)
        assert.equal(route.denied,undefined)
        assert.equal(route.workspaceId,workspaceId)
        const selected=f.db.profiles().find(p=>p.id===route.team).assistant
        assert.equal(route.kind==='assistant'&&selected?agentPresetId(selected):teamPresetId(route.team),agentPreset)
        assert.equal(live.has(id)||saved.has(id),false)
        created.push(id)
        const w=registry.get(workspaceId)
        await w.attachSession(id)
        hydrate(id,{id,agentPreset,cwd:w.path,isSeeded:false})
        return {sessionId:id,agentPreset}
      },
      async resolveAgent(id){
        const data=saved.get(id)
        return {agent:live.get(id)||(data&&hydrate(id,{...data.header},data.preset))}
      },
      async rename({sessionId,title}){live.get(sessionId).session.header.title=title}
    }
  }
  const runtime={ctx,catalog:async()=>models,request:async(task,a,text)=>{
    calls.push({parent:task.parentSession,id:task.id,agent:a.id,text})
    await f.onRequest?.(task,a)
    const session='branch-'+task.id+'-'+a.id
    f.db.sql('INSERT OR IGNORE INTO links VALUES(?,?,?)',task.id,a.id,session)
    f.db.sql('INSERT OR IGNORE INTO managed_branches(session,parent) VALUES(?,?)',session,task.parentSession)
    return {text:text.includes('"decision"')?JSON.stringify({decision:'accept',answer:'完成 '+task.id}):a.name+'作答 '+task.id,
      provider:a.provider,model:a.model,sessionId:session}
  }}
  const start=()=>{
    const db=f.db=new Store(root)
    const flow=f.flow=new Flow(db,runtime)
    const room=f.room=new TeamRoom(db,runtime,{ensureTeamById:async id=>teamPresetId(id),ensureAgentById:async id=>agentPresetId(id)},ctx)
    room.flow=flow
    flow.team=room
    flow.health=new MemberHealth(room)
    f.windows=flow.windows=new TaskWindows(flow,room.workspace)
  }
  const close=async()=>{await f.flow.close();await f.room.close();f.db.close();live.clear()}
  start()
  t.after(async()=>{await close();rmSync(root,{force:true,recursive:true})})
  f.restart=async()=>{await close();start()}
  const [leader,member]=models.map(({model})=>f.db.save({kind:'agent',name:model,model,provider:'mock',policy:'inherit'},models))
  Object.assign(f,{leader,member})
  const team=name=>f.db.save({kind:'team',name,leader:f.leader,members:[{id:f.leader},{id:f.member}]},models)
  f.team=team('创意组')
  f.other=team('执行组')
  f.bind=(workspaceId='alpha',team=f.team,revision)=>f.room.bindWorkspace({workspaceId,team,revision})
  f.open=(kind='team',workspaceId='alpha')=>f.room.openWorkspace({kind,workspaceId})
  f.wait=async thread=>{await f.flow.active.get(thread)?.job;return f.db.detail(thread)}
  f.create=async(session,text)=>{
    const result=await f.windows.createTask({session,text,requestId:randomUUID(),confirmed:true},models)
    assert.equal((await f.wait(result.thread)).status,'done')
    return result
  }
  return f
}

test('a binding is idempotent, has a separate assistant and never adopts an old team room',async t=>{
  const f=fixture(t)
  const legacy=await f.room.ensureRoom(f.team)
  const [a,b,c]=await Promise.all([f.bind(),f.bind(),f.bind('beta')])
  assert.equal(a.session,b.session)
  assert.notEqual(a.session,c.session)
  assert.equal(f.created.length,2)
  const [p,q]=await Promise.all([f.open('assistant'),f.open('assistant')])
  assert.equal(p.session,q.session)
  assert.notEqual(p.session,a.session)
  assert.equal((await f.room.openTeam(f.team,a.session)).sessionId,a.session)
  await assert.rejects(f.room.openTeam(f.team,p.session),Notice)
  const info=f.room.workspaceInfo({workspaceId:'alpha'})
  assert.equal(info.bindings.length,1)
  assert.equal(info.bindings[0].session,a.session)
  assert.equal(info.bindings[0].assistantSession,p.session)
  assert.deepEqual(info.workspaces,[{id:'alpha',name:'项目 alpha',path:f.registry.get('alpha').path}])
  for(const route of [a,c,p]){
    assert.equal(route.revision,1)
    assert.equal(route.thread,null)
    const identity=f.room.identity(route.session)
    const feed=await f.room.sessionInfo(route.session)
    assert.equal(identity.kind,route.kind)
    assert.equal(identity.workspaceName,'项目 '+route.workspaceId)
    assert.equal(feed.workspaceName,identity.workspaceName)
    assert.equal(identity.canPost,route!==p)
    assert.equal(feed.canPost,route!==p)
    assert.notEqual(feed.thread,legacy.thread)
    assert.equal(feed.workspaceId,route.workspaceId)
    assert.equal(f.live.get(route.session).registered.length,route===p?0:1)
    assert.equal(canDelegate(access(f.ctx,f.db,f.live.get(route.session).session),f.team),false)
  }
  await assert.rejects(f.room.sessionPost(p.session,{text:'@设计 私聊'}),/私聊/)
  await assert.rejects(f.room.sessionPost(a.session,{text:'普通消息',mode:'work'}),/新任务/)
  await assert.rejects(f.windows.createTask({session:p.session,text:'私聊'},models),/确认/)
  assert.equal(f.calls.length,0)
  assert.equal(f.saved.size,3)
})

test('empty roots and completed task sessions restore by ID after closing both host and plugin caches',async t=>{
  const f=fixture(t)
  const a=await f.bind(),p=await f.open('assistant')
  const task=await f.create(p.session,'仅转交这条摘要')
  const count=f.calls.length
  assert.equal(f.saved.size,3)
  assert.ok(f.calls.every(x=>x.parent===task.session))
  await f.restart()
  assert.equal((await f.room.workspace.checkSource(p.session)).kind,'assistant')
  assert.equal(f.live.size,0)
  const cold=await f.room.sessionInfo(task.session)
  assert.equal(cold.thread,task.thread)
  assert.equal(cold.currentTask.thread,task.thread)
  assert.equal(cold.canPost,true)
  assert.equal((await f.open('assistant')).session,p.session)
  assert.equal((await f.open()).session,a.session)
  assert.equal((await f.windows.openTask({session:p.session,thread:task.thread})).session,task.session)
  assert.deepEqual(new Set(f.observed),new Set([a.session,p.session,task.session]))
  assert.equal(f.created.length,3)
  assert.equal(f.calls.length,count)
  const assistant=await f.room.sessionInfo(p.session)
  assert.deepEqual(assistant.messages,[])
  assert.deepEqual(assistant.projects,[])
  assert.equal(assistant.receipts.length,1)
  assert.equal(assistant.receipts[0].thread,task.thread)
  const group=await f.room.sessionInfo(a.session)
  assert.deepEqual(group.tasks,[])
  assert.deepEqual(group.receipts,[])
  assert.ok(!JSON.stringify(group).includes(task.thread))
})

test('cold private sessions keep their own speaker, verify the stored preset and never follow the speaker into another team',async t=>{
  const f=fixture(t)
  const agent=f.db.save({kind:'agent',name:'咨询师',model:'设计',provider:'mock'},models)
  for(const id of [f.team,f.other])f.db.save({...f.db.profiles().find(a=>a.id===id),assistant:agent},models)
  const root=await f.bind(),chat=await f.open('assistant')
  const task=await f.create(chat.session,'确认交给团队的摘要')
  await f.restart()
  const cold=await f.room.sessionInfo(chat.session)
  assert.equal(cold.speaker.id,agent)
  assert.equal(cold.leader,f.leader)
  assert.equal(cold.receipts[0].thread,task.id)
  assert.equal(f.live.size,0)
  const saved=f.saved.get(chat.session)
  saved.preset=teamPresetId(f.team)
  assert.ok((await f.room.sessionInfo(chat.session)).denied)
  assert.deepEqual((await f.room.sessionInfo(chat.session)).receipts,[])
  await assert.rejects(f.open('assistant'),Notice)
  await assert.rejects(f.room.workspace.checkSource(chat.session),Notice)
  saved.preset=agentPresetId(agent)
  assert.equal((await f.open('assistant')).session,chat.session)
  await f.bind('alpha',f.other,root.revision)
  const replacement=await f.open('assistant')
  assert.notEqual(replacement.session,chat.session)
  assert.equal(replacement.assistantId,agent)
  assert.deepEqual((await f.room.sessionInfo(replacement.session)).tasks,[])
  assert.ok((await f.room.sessionInfo(chat.session)).denied)
})

test('a role edit during private preset preparation invalidates the reservation before any DSH creation',async t=>{
  const f=fixture(t)
  f.db.save({...f.db.profiles().find(a=>a.id===f.team),assistant:f.member},models)
  const root=await f.bind()
  const started=Promise.withResolvers(),finish=Promise.withResolvers()
  f.room.presets.ensureAgentById=async id=>{started.resolve();await finish.promise;return agentPresetId(id)}
  const opening=f.open('assistant')
  await started.promise
  const reserved=f.room.workspace.get(root.bindingId).assistantSession
  f.db.save({...f.db.profiles().find(a=>a.id===f.member),role:'新角色'},models)
  finish.resolve()
  await assert.rejects(opening,Notice)
  assert.ok(f.room.workspace.route(reserved).denied)
  assert.deepEqual(f.created,[root.session])
  const safe=await f.open('assistant')
  assert.notEqual(safe.session,reserved)
  assert.equal(safe.generation,2)
  assert.equal((await f.open()).session,root.session)
})

test('switching teams keeps the previous task and blocks stale roots and revisions',async t=>{
  const f=fixture(t)
  const a=await f.bind(),p=await f.open('assistant')
  const task=await f.create(a.session,'保留任务')
  await assert.rejects(f.bind('alpha',f.other),/刷新/)
  const next=await f.bind('alpha',f.other,a.revision)
  assert.equal(next.revision,2)
  assert.notEqual(next.bindingId,a.bindingId)
  assert.notEqual(next.session,a.session)
  await assert.rejects(f.bind('alpha',f.team,1),/刷新/)
  await assert.rejects(f.room.openWorkspace({workspaceId:'alpha',bindingId:a.bindingId}),/刷新/)
  assert.equal(f.room.workspaceInfo().bindings.length,1)
  assert.equal(f.room.workspace.get(a.binding).active,false)
  for(const s of [a.session,p.session]){
    assert.ok(f.room.workspace.route(s).denied)
    assert.equal((await f.room.sessionInfo(s)).canPost,false)
    await assert.rejects(f.room.sessionPost(s,{text:'@设计 已失效'}),Notice)
  }
  assert.equal(f.room.workspace.route(task.session).denied,undefined)
  assert.equal(f.room.identity(task.session).thread,task.id)
  assert.equal((await f.room.sessionInfo(task.session)).team,f.team)
  assert.deepEqual((await f.room.sessionInfo(next.session)).tasks,[])
  await assert.rejects(f.windows.openTask({session:next.session,thread:task.id}),Notice)
  assert.equal((await f.windows.openTask({session:task.session,thread:task.id})).session,task.session)
})

test('quick questions and task @ commands only project into their own conversation and real run',async t=>{
  const f=fixture(t)
  const a=await f.bind(),b=await f.bind('beta')
  const quick=await f.room.sessionPost(a.session,{text:'@设计 一条快问',requestId:'shared-id'})
  assert.equal((await f.wait(quick.thread)).status,'done')
  assert.equal((await f.room.sessionInfo(a.session)).projects[0].thread,quick.thread)
  assert.deepEqual((await f.room.sessionInfo(b.session)).projects,[])
  await assert.rejects(f.room.sessionInfo(b.session,quick.run),/其他会话/)
  const task=await f.create(a.session,'制作一个图标')
  const sibling=await f.create(a.session,'修改一个按钮')
  const agent=f.live.get(task.session)
  const [command]=agent.registered
  const p={target:f.member,targetName:'设计',thread:task.thread,run:task.run,windowRevision:1,text:'补充边框',requestId:'shared-id'}
  const send=p=>command.handler({agent,rawInput:JSON.stringify(p),commandId:randomUUID()})
  assert.equal((await send({...p,session:sibling.session})).kind,'error')
  assert.equal((await send({...p,bindingId:b.bindingId})).kind,'error')
  await assert.rejects(f.room.sessionPost(a.session,p),Notice)
  assert.equal((await send({...p,thread:sibling.thread})).kind,'error')
  assert.equal((await send({...p,run:sibling.run})).kind,'error')
  const ack=await send(p)
  assert.equal(ack.kind,'success',ack.text)
  const receipt=JSON.parse(ack.text)
  assert.equal(receipt.thread,task.thread)
  assert.equal(receipt.target,f.member)
  assert.equal(receipt.requestId,p.requestId)
  assert.notEqual(receipt.run,task.run)
  assert.equal(receipt.delivery,'已提交')
  assert.equal((await f.wait(task.thread)).status,'done')
  assert.equal(f.db.get('SELECT payload FROM jobs WHERE run=?',receipt.run).payload,'{}')
  assert.equal((await send({...p,requestId:'stale'})).kind,'error')
  const detail=await f.room.sessionInfo(task.session)
  assert.deepEqual(detail.projects.map(p=>p.member),[f.leader,f.member])
  assert.equal(detail.projects[1].name,'设计')
  assert.ok(detail.messages.every(m=>m.thread===task.thread))
  assert.equal(detail.currentTask.run,receipt.run)
  const first=await f.room.sessionInfo(task.session,task.run)
  assert.equal(first.projects[0].member,f.leader)
  assert.ok(first.messages.every(m=>m.run===task.run))
  const final=await f.room.sessionInfo(task.session,receipt.run)
  assert.equal(final.projects[0].member,f.member)
  assert.ok(final.messages.some(m=>m.kind==='reply'&&m.agentId===f.member))
  assert.ok(!JSON.stringify(await f.room.sessionInfo(sibling.session)).includes('补充边框'))
  assert.equal(f.calls.filter(x=>x.text.includes('补充边框')).length,1)
  assert.equal(f.calls.at(-1).parent,task.session)
  await assert.rejects(f.room.sessionInfo(task.session,sibling.run),Notice)
  await assert.rejects(f.room.sessionInfo(task.session,quick.run),Notice)
  await assert.rejects(f.room.sessionInfo(a.session,receipt.run),Notice)
  await f.restart()
  const restored=await f.room.sessionInfo(task.session,receipt.run)
  assert.equal(restored.projects[0].member,f.member)
  assert.equal(restored.messages.find(m=>m.kind==='reply').agentId,f.member)
})

test('a replacement leader gets fresh team and assistant roots without inheriting historical private tasks',async t=>{
  const f=fixture(t)
  const root=await f.bind(),privateRoot=await f.open('assistant')
  const task=await f.create(privateRoot.session,'旧身份的任务')
  const team=f.db.profiles().find(x=>x.id===f.team)
  f.db.save({...team,leader:f.member},models)
  for(const original of [root,privateRoot,task]){
    assert.ok(f.room.workspace.route(original.session).denied)
    assert.equal((await f.room.sessionInfo(original.session)).canPost,false)
    await assert.rejects(f.room.sessionPost(original.session,{text:'@主管 变更'}),Notice)
  }
  const fresh=await f.open('assistant'),group=await f.open()
  assert.equal(fresh.generation,2)
  assert.equal(group.generation,2)
  assert.notEqual(fresh.session,privateRoot.session)
  assert.notEqual(group.session,root.session)
  assert.equal(fresh.leader,f.member)
  assert.equal(f.room.identity(fresh.session).speaker.name,'设计')
  assert.deepEqual((await f.room.sessionInfo(fresh.session)).receipts,[])
  assert.deepEqual((await f.room.sessionInfo(group.session)).tasks,[])
  assert.equal(f.calls.length,2)
})

test('changed host metadata, moved roots, missing or archived sessions never silently create substitutes',async t=>{
  const f=fixture(t)
  await assert.rejects(f.bind('unregistered'),Notice)
  const a=await f.bind()
  const live=f.live.get(a.session).session
  for(const origin of ['side','subagent']){
    live.header.origin=origin
    assert.ok(f.room.workspace.route(a.session).denied)
    await assert.rejects(f.open(),Notice)
  }
  delete live.header.origin
  live.activePreset=teamPresetId(f.other)
  assert.equal(f.room.identity(a.session).canPost,false)
  await assert.rejects(f.open(),Notice)
  delete live.activePreset
  const entry=f.registry.get('alpha')
  const original=entry.path
  entry.path=f.registry.get('beta').path
  await assert.rejects(f.open(),Notice)
  entry.path=original
  f.ctx.workspaceRegistry.archivedSessionIds.push(a.session)
  await assert.rejects(f.open(),/归档/)
  f.ctx.workspaceRegistry.archivedSessionIds.length=0
  entry.sessionIds=[]
  await assert.rejects(f.open(),/工作区/)
  await entry.attachSession(a.session)
  assert.equal((await f.open()).session,a.session)
  await f.restart()
  f.saved.get(a.session).preset=teamPresetId(f.other)
  await assert.rejects(f.open(),Notice)
  await assert.rejects(f.room.workspace.checkSource(a.session),Notice)
  assert.equal((await f.room.sessionInfo(a.session)).canPost,false)
  f.saved.delete(a.session)
  await assert.rejects(f.open(),Notice)
  assert.deepEqual(f.created,[a.session])
  assert.equal(f.calls.length,0)
})

test('reconciliation after an interrupted create uses a durable session or retries its exact reservation',async t=>{
  const f=fixture(t)
  const api=f.ctx.sessionController
  const create=api.create
  api.create=async input=>{
    const value=await create(input)
    await f.ctx.sessions.flush(f.live.get(value.sessionId).session)
    throw Error('lost acknowledgement')
  }
  await assert.rejects(f.bind(),/保留原编号/)
  const [first]=f.created
  assert.equal(f.room.workspace.route(first).pending,true)
  assert.equal(f.room.identity(first).canPost,false)
  await f.restart()
  api.create=create
  assert.equal((await f.open()).session,first)
  assert.deepEqual(f.created,[first])
  let reserved
  api.create=async input=>{reserved=input.sessionId;throw Error('before creation')}
  await assert.rejects(f.open('assistant'),/保留原编号/)
  assert.equal(f.room.workspace.route(reserved).pending,true)
  await f.restart()
  api.create=create
  const restored=await f.open('assistant')
  assert.equal(restored.session,reserved)
  assert.deepEqual(f.created,[first,reserved])
  assert.equal(restored.pending,false)
  assert.equal(f.saved.size,2)
})

test('a live task command acknowledges only its own corrections, preserving the original project recipient',async t=>{
  const f=fixture(t)
  const root=await f.bind()
  const started=Promise.withResolvers(),finish=Promise.withResolvers()
  f.onRequest=async(task,a)=>{if(a.id===f.member){started.resolve();await finish.promise}}
  const task=await f.windows.createTask({session:root.session,text:'更新需求',requestId:'create',confirmed:true},models)
  await started.promise
  const agent=f.live.get(task.session)
  const send=async(target,text)=>{
    const commandId='cmd-'+randomUUID()
    const response=await agent.registered[0].handler({agent,commandId,
      rawInput:JSON.stringify({thread:task.thread,run:task.run,windowRevision:1,target,text})})
    assert.equal(response.kind,'success',response.text)
    const receipt=JSON.parse(response.text)
    assert.equal(receipt.requestId,commandId)
    assert.equal(receipt.target,target)
    assert.equal(receipt.run,task.run)
    assert.ok(receipt.mailId)
    return receipt
  }
  let member,leader
  try{
    member=await send(f.member,'请增加图例')
    leader=await send(f.leader,'验收请仔细核对')
    assert.notEqual(member.mailId,leader.mailId)
    const current=await f.room.sessionInfo(task.session)
    assert.equal(current.messages.find(m=>m.mailId===member.mailId).delivery,'已排队')
    assert.equal(current.messages.find(m=>m.mailId===leader.mailId).delivery,'已记录')
    assert.deepEqual((await f.room.sessionInfo(root.session)).messages,[])
  }finally{finish.resolve()}
  assert.equal((await f.wait(task.id)).status,'done')
  const feed=await f.room.sessionInfo(task.session)
  assert.deepEqual(feed.projects.map(p=>p.member),[f.leader])
  assert.equal(feed.messages.find(m=>m.mailId===member.mailId).delivery,'已整合')
  assert.equal(feed.messages.filter(m=>m.mailId===leader.mailId).length,1)
})
function publicMessage(id,text){
  return {type:'user/message',time:1,data:{id,source:{kind:'user'},content:[{type:'text',text}]}}
}
test('group delegation uses one visible root, fixed model, real receipts and stable call identity',async t=>{
  const f=fixture(t),root=await f.bind(),second=await f.bind('beta')
  const agent=f.live.get(root.session)
  const first=publicMessage('first','only in Alpha')
  agent.session.events=[first,publicMessage('second','do some work')]
  const tools=new Map()
  agent.ctx.tools={register:d=>{tools.set(d.name,d);return ()=>tools.delete(d.name)}}
  const dispose=f.room.group.install(agent)
  const run=(tasks,callId='id1',caller=agent)=>tools.get('group_mention').execute({tasks},{agent:caller,callId})
  const item={member:'设计',task:'核对首页'}
  await assert.rejects(run([item],undefined,f.live.get(second.session)))
  for(const task of [[item,{member:'访客',task:'test'}],[item,item],[{member:'主管',task:'self'}],[]])await assert.rejects(run(task))
  assert.equal(f.calls.length,0)
  const [a,b]=await Promise.all([run([item]),run([item])])
  assert.deepEqual(JSON.parse(a),JSON.parse(b))
  assert.equal(JSON.parse(a)[0].status,'done')
  assert.equal(f.calls.length,1)
  assert.equal(f.created.length,2)
  assert.equal(f.calls[0].agent,f.member)
  assert.match(f.calls[0].text,/only in Alpha/)
  await assert.rejects(run([{...item,task:'另一份'}]))
  const chat=await f.room.sessionInfo(root.session)
  assert.equal(chat.projects[0].anchor,'u:second')
  assert.equal(chat.projects[0].sender,f.leader)
  assert.equal(chat.projects[0].accepted,true)
  assert.equal(chat.projects[0].model,'设计')
  assert.ok(chat.projects[0].stats.elapsedMs>=0)
  assert.equal(chat.projects[0].stats.state,'done')
  assert.equal(chat.callChains[0].source,'u:second')
  assert.equal(chat.callChains[0].captain,true)
  assert.equal(chat.callChains[0].nodes[0].run,chat.projects[0].run)
  assert.deepEqual((await f.room.sessionInfo(second.session)).callChains,[])
  assert.ok(chat.projects[0].sessionId)
  assert.equal(chat.group.at(-1).agent,f.member)
  assert.equal(chat.messages.at(-1).model,'设计')
  assert.deepEqual((await f.room.sessionInfo(second.session)).group,[])
  assert.equal(f.windows.listTasks({session:root.session}).tasks.length,0)
  dispose()
  assert.equal(tools.size,0)
})

test('all public group text is readable, excluding other groups, tasks, helper, tools and reasoning',async t=>{
  const f=fixture(t),root=await f.bind(),other=await f.bind('beta'),assistant=await f.open('assistant')
  const agent=f.live.get(root.session)
  agent.session.events=[publicMessage('zero','very first public message'),...Array.from({length:60},(_,i)=>publicMessage(String(i),'message '+i)),
    {type:'assistant/message',time:5,data:{message:{id:'lead',content:[{type:'reasoning',text:'NEVER SHARE'},{type:'text',text:'visible answer'}]}}},
    {...publicMessage('other','NEVER SHARE'),data:{...publicMessage('bad','NEVER SHARE').data,source:{kind:'runtime-context'}}},
    {type:'tool/result',data:{text:'NEVER SHARE'}}]
  f.live.get(other.session).session.events=[publicMessage('other','NEVER SHARE')]
  await f.create(root.session,'NEVER SHARE')
  await f.create(assistant.session,'NEVER SHARE')
  const old=await f.room.sessionPost(root.session,{text:'@设计 previous group query'})
  await f.wait(old.thread)
  const now=await f.room.sessionPost(root.session,{text:'@设计 last group query'})
  await f.wait(now.thread)
  const prompt=f.calls.at(-1).text
  assert.match(prompt,/very first public message/)
  assert.match(prompt,/previous group query/)
  assert.match(prompt,/visible answer/)
  assert.doesNotMatch(prompt,/NEVER SHARE/)
  assert.equal((await f.room.sessionInfo(assistant.session)).group,undefined)
  assert.equal(f.calls.filter(c=>c.id===now.thread).length,1)
  assert.equal(f.calls.at(-1).agent,f.member)
})

test('message menu is versioned, can quote to the leader, cannot edit workers or affect execution evidence',async t=>{
  const f=fixture(t),root=await f.bind(),other=await f.bind('beta')
  const {session,bindingId}=root,team=f.team
  const o=await f.room.sessionPost(session,{text:'@设计 原内容'})
  await f.wait(o.thread)
  const feed=async()=> (await f.room.sessionInfo(session)).group
  const [user,reply]=await feed()
  const cmd=(op,m,extra={})=>f.room.group.mark({session,bindingId,team,key:m.key,version:m.version,op,...extra})
  await assert.rejects(cmd('edit',reply,{text:'冒充成员'}))
  await assert.rejects(cmd('pin',user,{session:other.session,bindingId:other.bindingId}))
  await cmd('pin',reply)
  await assert.rejects(cmd('solved',reply))
  await cmd('emoji',(await feed())[1],{emoji:'👍'})
  await cmd('solved',(await feed())[1])
  const current=(await feed())[1]
  assert.ok(current.pin&&current.solved&&current.emoji==='👍')
  const hand={bindingId,team,target:f.leader,text:'请接手',quote:{key:current.key,version:current.version,kind:'hand'}}
  await assert.rejects(f.room.sessionPost(other.session,{...hand,bindingId:other.bindingId}))
  const o2=await f.room.sessionPost(session,hand)
  await f.wait(o2.thread)
  const trees=(await f.room.sessionInfo(session)).callChains
  assert.equal(trees.length,1)
  assert.equal(trees[0].nodes[1].via,'hand')
  assert.equal(trees[0].nodes[1].parent,o.run)
  assert.equal(trees[0].nodes[1].run,o2.run)
  assert.equal(f.calls.at(-1).agent,f.leader)
  assert.match(f.calls.at(-1).text,/交给负责人 · 设计/)
  await cmd('edit',user,{text:'新内容'})
  assert.equal((await feed())[0].text,'新内容')
  await assert.rejects(cmd('delete',current))
  await cmd('delete',current,{confirmed:true})
  await assert.rejects(f.room.sessionPost(session,hand))
  assert.equal((await feed())[1].text,'')
  assert.ok(f.db.detail(o.thread).messages.some(m=>m.text==='原内容'))
  assert.equal(f.windows.listTasks({session}).tasks.length,0)
})

test('live clocks, failed execution and isolated call history after reloading the team',async t=>{
  const f=fixture(t),root=await f.bind(),other=await f.bind('beta')
  const start=Promise.withResolvers(),done=Promise.withResolvers()
  f.onRequest=async()=>{start.resolve();await done.promise;throw new Notice('请求超时')}
  const task=await f.room.sessionPost(root.session,{text:'@设计 检查截图'})
  await start.promise
  try{
    const chat=await f.room.sessionInfo(root.session)
    assert.equal(chat.projects[0].status,'running')
    assert.equal(chat.projects[0].stats.state,'running')
    assert.equal(chat.callChains[0].nodes[0].run,task.run)
    assert.equal(chat.callChains[0].captain,false)
  }finally{done.resolve()}
  await f.wait(task.thread)
  await f.restart()
  await f.open()
  const after=await f.room.sessionInfo(root.session)
  assert.equal(after.projects[0].status,'blocked')
  assert.equal(after.projects[0].stats.error,'请求超时')
  assert.equal(after.callChains[0].nodes[0].run,task.run)
  await f.open('team','beta')
  assert.deepEqual((await f.room.sessionInfo(other.session)).callChains,[])
})

test('the picker lists whole teams while worker definitions stay callable and roster filtering unwinds',async t=>{
  const f=fixture(t)
  const defs=new Map([['foreign',{id:'foreign',name:'设计'}]])
  const registry={
    async list(){return [...defs.values()]},
    async register(d){defs.set(d.id,d);return ()=>defs.delete(d.id)}
  }
  const original=registry.list
  const p=new Presets({agentPresets:registry},f.db)
  await p.start()
  assert.deepEqual(new Set((await registry.list()).map(r=>r.id)),new Set(['foreign',teamPresetId(f.team),teamPresetId(f.other)]))
  assert.ok(defs.get(await p.ensureAgentById(f.member)))
  assert.ok(defs.get(teamPresetId(f.team)).description.includes('主管'))
  assert.equal(defs.get(teamPresetId(f.team)).plugins.some(p=>p.id==='delegation'),false)
  await p.dispose()
  assert.equal(registry.list,original)
  assert.deepEqual([...defs.keys()],['foreign'])
})

test('selecting a team in a blank workspace tab does not displace the default group or share history',async t=>{
  const f=fixture(t),def=await f.bind(),ws=f.registry.get('alpha')
  const sid='preset-'+randomUUID()
  const session={id:sid,header:{id:sid,cwd:ws.path,agentPreset:'default'},activePreset:teamPresetId(f.other),snapshotEvents(){return []}}
  f.live.set(sid,{session})
  const use=team=>f.room.workspace.usePreset(session,team)
  use(f.other)
  assert.ok(f.room.workspace.route(session).denied)
  await ws.attachSession(sid)
  assert.equal((await f.room.sessionInfo(sid)).canPost,true)
  session.activePreset='default'
  assert.ok(f.room.workspace.route(session).denied)
  use()
  assert.equal(f.room.workspace.route(session),null)
  session.activePreset=teamPresetId(f.team)
  use(f.team)
  const r=f.room.workspace.route(session)
  assert.ok(r.presetRoot&&!r.denied)
  assert.notEqual(r.bindingId,def.bindingId)
  use(f.team)
  assert.equal(f.room.workspace.route(sid).bindingId,r.bindingId)
  assert.equal((await f.open()).session,def.session)
  const assistant=await f.room.openWorkspace({workspaceId:'alpha',kind:'assistant',bindingId:r.bindingId})
  assert.equal(assistant.bindingId,r.bindingId)
  assert.equal((await f.room.openWorkspace({workspaceId:'alpha',bindingId:r.bindingId})).session,sid)
  await f.ctx.sessions.flush(session)
  await f.restart()
  assert.equal((await f.room.sessionInfo(sid)).canPost,true)
  f.saved.get(sid).preset='default'
  await assert.rejects(f.room.workspace.checkSource(sid))
})

test('leader can read status, dispatch actual parallel self checks and replay the same receipts',async t=>{
  const f=fixture(t)
  const another=f.db.save({kind:'agent',name:'复核',provider:'mock',model:'主管',policy:'inherit'},models)
  const team=f.db.save({kind:'team',name:'测试',leader:f.leader,members:[f.leader,f.member,another].map(id=>({id}))},models)
  const root=await f.bind('alpha',team),agent=f.live.get(root.session),tools=new Map()
  agent.session.events=[publicMessage('check','检查这三个子智能体是否能调用')]
  agent.ctx.tools={register:d=>{tools.set(d.name,d);return ()=>tools.delete(d.name)}}
  const dispose=f.room.group.install(agent)
  const run=async(name,args={})=>JSON.parse(await tools.get(name).execute(args,{agent,callId:randomUUID()}))
  assert.equal((await run('group_status')).length,3)
  await assert.rejects(run('group_self_check',{members:['其他团队']}))
  assert.equal(f.calls.length,0)
  let parallel=0,peak=0
  f.onRequest=async()=>{parallel++;peak=Math.max(peak,parallel);await new Promise(r=>setTimeout(r,15));parallel--}
  const first=await run('group_self_check')
  assert.equal(peak,2)
  assert.equal(first.receipts.length,2)
  assert.ok(first.receipts.every(x=>x.status==='done'&&x.result==='有响应'&&x.reply))
  assert.deepEqual(await run('group_self_check'),first)
  assert.equal(f.calls.length,2)
  assert.ok(f.calls.every(c=>c.agent!==f.leader&&!c.text.includes('检查这三个子智能体是否能调用')))
  assert.equal((await run('group_status')).filter(m=>m.result==='有响应').length,2)
  assert.equal((await f.room.sessionInfo(root.session)).callChains[0].nodes.length,2)
  agent.session.events.push(publicMessage('again','请再自测一次'))
  f.onRequest=async(_,m)=>{if(m.id===another)throw new Notice('本次模型不可用')}
  const mixed=await run('group_self_check')
  assert.equal(mixed.receipts.filter(r=>r.result==='有响应').length,1)
  assert.equal(mixed.receipts.find(r=>r.member==='设计').status,'done')
  assert.equal(mixed.receipts.find(r=>r.member==='复核').reply,undefined)
  assert.equal((await run('group_status')).filter(m=>m.result==='有响应').length,1)
  dispose()
})
