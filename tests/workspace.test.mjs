import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {Store,Notice} from '../plugin/store.js'
import {Flow} from '../plugin/flow.js'
import {TeamRoom} from '../plugin/teamroom.js'
import {TaskWindows} from '../plugin/task-windows.js'
import {MemberHealth} from '../plugin/member-health.js'
import {Presets,agentPresetId,teamPresetId} from '../plugin/presets.js'
import {access,canDelegate,installPolicy} from '../plugin/policy.js'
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
    const agent={id,session,registered,status:'idle',ctx:{commands:{register:def=>registered.push(def)}},
      inbox:{nextTurn:[],nextStep:[]},followup(m){this.inbox.nextTurn.push(m)},steer(m){this.inbox.nextStep.push(m)}}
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
        assert.equal(teamPresetId(route.team),agentPreset)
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
  const runtime={ctx,catalog:async()=>models,request:async(task,a,text,_image,_signal,request)=>{
    calls.push({parent:task.parentSession,id:task.id,agent:a.id,text})
    await f.onRequest?.(task,a)
    const session='branch-'+task.id+'-'+a.id
    f.db.sql('INSERT OR IGNORE INTO links VALUES(?,?,?)',task.id,a.id,session)
    f.db.sql('INSERT OR IGNORE INTO managed_branches(session,parent) VALUES(?,?)',session,task.parentSession)
    if(task.groupControl){
      const branch={id:session,header:{origin:'side',parentSession:task.parentSession}}
      task.groupControl.sending(task,a,request,{session:branch})
      f.room.group.monitor.observe(branch,{type:'user/message',seq:1,data:{source:{rpcId:request}}})
    }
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

test('addressing the leader stays on the native root, deduplicates and respects personal handling',async t=>{
  const f=fixture(t)
  const {session}=await f.bind()
  const agent=f.live.get(session)
  const post={target:f.leader,text:'你来继承这个会话，不要分给别人',requestId:'once'}
  const receipt=await f.room.sessionPost(session,post)
  assert.equal(receipt.mainSession,session)
  assert.deepEqual(await f.room.sessionPost(session,post),receipt)
  assert.equal(agent.inbox.nextTurn.length,1)
  const user=agent.inbox.nextTurn[0]
  assert.equal(user.content[0].text,'@主管 '+post.text)
  agent.inbox.nextTurn.length=0
  agent.session.events=[{type:'user/message',data:user}]
  assert.deepEqual(await f.room.sessionPost(session,post),receipt)
  assert.equal(agent.inbox.nextTurn.length,0)
  let guard
  installPolicy({...f.ctx,tools:{guard:cb=>{guard=cb}},on(){},workingDirectory:{get:s=>s.header.cwd}},f.db)
  const check=name=>guard({agent,name,arguments:{file_path:join(f.root,'report.txt')}})
  for(const tool of ['pwsh','read','write','edit','apply_patch'])assert.equal(check(tool),undefined,tool)
  for(const tool of ['group_mention','group_self_check','group_send'])assert.match(check(tool),/亲自处理/)
  for(const tool of ['spawn_agent','qqbot_send_file'])assert.ok(check(tool))
  agent.status='running'
  await f.room.sessionPost(session,{text:'@主管 安排设计协助',requestId:'another'})
  assert.equal(agent.inbox.nextStep.length,1)
  agent.session.events.push({type:'user/message',data:agent.inbox.nextStep[0]})
  assert.equal(check('group_mention'),undefined)
  assert.equal(f.calls.length,0)
  assert.deepEqual(f.created,[session])
  assert.equal(f.db.get('SELECT count(*) AS n FROM team_session_runs').n,0)
})

test('leader inputs keep DSH attachments, and a read-only profile still cannot write or run commands',async t=>{
  const f=fixture(t)
  const {session}=await f.bind()
  const agent=f.live.get(session)
  const request={target:f.leader,text:'请查看压缩包',requestId:'zip',file:{name:'报告.zip',data:'YWJj'}}
  f.ctx.get=name=>name==='attachments'?{async saveFile({name,data}){
    assert.equal(data.toString(),'abc')
    return {name,bytes:data.length,attachmentId:'file-1'}
  }}:undefined
  await assert.rejects(f.room.sessionPost(session,{...request,file:{name:'../outside.zip',data:'YWJj'}}),Notice)
  await assert.rejects(f.room.sessionPost(session,{...request,image:[{}]}),Notice)
  await f.room.sessionPost(session,request)
  const [msg]=agent.inbox.nextTurn
  assert.deepEqual(msg.content[1],{type:'file',attachment:{name:'报告.zip',bytes:3,attachmentId:'file-1'}})
  await assert.rejects(f.room.sessionPost(session,{...request,text:'不能重复使用编号'}),Notice)
  assert.equal(agent.inbox.nextTurn.length,1)
  const profile=f.db.profiles().find(p=>p.id===f.leader)
  f.db.save({...profile,policy:'read'},models)
  let guard
  installPolicy({...f.ctx,tools:{guard:cb=>{guard=cb}},on(){},workingDirectory:{get:s=>s.header.cwd}},f.db)
  for(const name of ['write','edit','pwsh','apply_patch']){
    assert.match(guard({agent,name,arguments:{file_path:'report.txt'}}),/只读/)
  }
})

test('a binding is idempotent and creates only a team root',async t=>{
  const f=fixture(t)
  const legacy=await f.room.ensureRoom(f.team)
  const [a,b,c]=await Promise.all([f.bind(),f.bind(),f.bind('beta')])
  assert.equal(a.session,b.session)
  assert.notEqual(a.session,c.session)
  assert.equal(f.created.length,2)
  await assert.rejects(f.open('assistant'),Notice)
  assert.equal((await f.room.openTeam(f.team,a.session)).sessionId,a.session)
  const info=f.room.workspaceInfo({workspaceId:'alpha'})
  assert.equal(info.bindings.length,1)
  assert.equal(info.bindings[0].session,a.session)
  assert.deepEqual(f.room.workspace.pairs().filter(p=>['alpha','beta'].includes(p.workspaceId)).map(p=>p.preset),
    [teamPresetId(f.team),teamPresetId(f.team)])
  assert.equal('assistantSession' in info.bindings[0],false)
  assert.deepEqual(info.workspaces,[{id:'alpha',name:'项目 alpha',path:f.registry.get('alpha').path}])
  for(const route of [a,c]){
    assert.equal(route.revision,1)
    assert.equal(route.thread,null)
    const identity=f.room.identity(route.session)
    const feed=await f.room.sessionInfo(route.session)
    assert.equal(identity.kind,route.kind)
    assert.equal(identity.workspaceName,'项目 '+route.workspaceId)
    assert.equal(feed.workspaceName,identity.workspaceName)
    assert.equal(identity.canPost,true)
    assert.equal(feed.canPost,true)
    assert.notEqual(feed.thread,legacy.thread)
    assert.equal(feed.workspaceId,route.workspaceId)
    assert.equal(f.live.get(route.session).registered.length,1)
    assert.equal(canDelegate(access(f.ctx,f.db,f.live.get(route.session).session),f.team),false)
  }
  await assert.rejects(f.room.sessionPost(a.session,{text:'普通消息',mode:'work'}),/新任务/)
  assert.equal(f.calls.length,0)
  assert.equal(f.saved.size,2)
})

test('empty roots and completed task sessions restore by ID after closing both host and plugin caches',async t=>{
  const f=fixture(t)
  const a=await f.bind(),p=await f.bind('beta')
  const task=await f.create(p.session,'仅转交这条摘要')
  const count=f.calls.length
  assert.equal(f.saved.size,3)
  assert.ok(f.calls.every(x=>x.parent===task.session))
  await f.restart()
  assert.equal((await f.room.workspace.checkSource(p.session)).kind,'team')
  assert.equal(f.live.size,0)
  const cold=await f.room.sessionInfo(task.session)
  assert.equal(cold.thread,task.thread)
  assert.equal(cold.currentTask.thread,task.thread)
  assert.equal(cold.canPost,true)
  assert.equal((await f.open('team','beta')).session,p.session)
  assert.equal((await f.open()).session,a.session)
  assert.equal((await f.windows.openTask({session:p.session,thread:task.thread})).session,task.session)
  assert.deepEqual(new Set(f.observed),new Set([a.session,p.session,task.session]))
  assert.equal(f.created.length,3)
  assert.equal(f.calls.length,count)
  const separate=await f.room.sessionInfo(p.session)
  assert.equal(separate.receipts.length,1)
  assert.equal(separate.receipts[0].thread,task.thread)
  const group=await f.room.sessionInfo(a.session)
  assert.deepEqual(group.tasks,[])
  assert.deepEqual(group.receipts,[])
  assert.ok(!JSON.stringify(group).includes(task.thread))
})

test('an existing independent task from a retired source can reopen without sharing it with the group',async t=>{
  const f=fixture(t)
  const main=await f.bind(),old='session-'+randomUUID()
  const task=await f.create(main.session,'这是旧任务')
  const link=f.db.get('SELECT * FROM bindings WHERE session=?',main.session)
  f.db.sql("INSERT INTO conversation_routes VALUES(?,?,'assistant',?,NULL,NULL,?,1,1,'ready',?)",old,main.bindingId,f.leader,'historical',Date.now())
  f.db.sql("INSERT INTO bindings VALUES(?,'ws-assistant',?,?,?,?,?)",old,link.owner,link.agent,'',link.root,link.signature)
  f.db.sql('UPDATE conversation_routes SET source=? WHERE session=?',old,task.session)
  f.db.sql('UPDATE workspace_tasks SET source=? WHERE thread=?',old,task.thread)
  f.db.sql('UPDATE workspace_task_outbox SET source=? WHERE thread=?',old,task.thread)
  const count=f.calls.length
  await f.restart()
  assert.ok(f.room.workspace.route(old).denied)
  const info=await f.room.sessionInfo(task.session)
  assert.equal(info.sourceRetired,true)
  assert.equal(info.currentTask.thread,task.thread)
  assert.equal((await f.windows.openTask({session:task.session,thread:task.thread})).session,task.session)
  await assert.rejects(f.windows.openTask({session:main.session,thread:task.thread}))
  const current=await f.room.sessionInfo(main.session)
  assert.deepEqual(current.tasks,[])
  assert.deepEqual(current.receipts,[])
  assert.equal(f.calls.length,count)
})

test('switching teams keeps the previous task and blocks stale roots and revisions',async t=>{
  const f=fixture(t)
  const a=await f.bind()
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
  for(const s of [a.session]){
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

test('a replacement leader continues the group, without taking over independent task windows',async t=>{
  const f=fixture(t)
  const root=await f.bind()
  const task=await f.create(root.session,'旧身份的任务')
  const team=f.db.profiles().find(x=>x.id===f.team)
  f.db.save({...team,leader:f.member},models)
  assert.ok(f.room.workspace.route(task.session).denied)
  assert.equal((await f.room.sessionInfo(task.session)).canPost,false)
  await assert.rejects(f.room.sessionPost(task.session,{text:'@主管 变更'}),Notice)
  const group=await f.open()
  assert.equal(group.generation,root.generation)
  assert.equal(group.session,root.session)
  assert.equal(group.leader,f.member)
  assert.equal(f.room.identity(group.session).speaker.name,'设计')
  const info=await f.room.sessionInfo(group.session)
  assert.equal(info.canPost,true)
  assert.equal(info.receipts[0].thread,task.thread)
  assert.equal(info.tasks[0].thread,task.thread)
  assert.equal(f.calls.length,2)
  const answer=await f.room.sessionPost(group.session,{text:'@主管 请协助'})
  assert.equal(answer.target,f.leader)
  assert.equal((await f.wait(answer.thread)).status,'done')
})

test('only a fresh team root receives the session default, and revocation survives reopen and restart',async t=>{
  const f=fixture(t),[main,same]=await Promise.all([f.bind(),f.bind()])
  const {session,bindingId}=main
  assert.equal(session,same.session)
  const state=async id=>(await f.room.sessionInfo(id)).sessionGrant
  assert.equal(await state(session),true)
  assert.equal(f.db.snapshot(f.team,session,bindingId).sessionGrantRevision,1)
  assert.equal(f.db.snapshot(f.team).agents.some(a=>a.sessionGrant),false)
  assert.equal(f.db.snapshot(f.team,session,'other').agents.some(a=>a.sessionGrant),false)
  const job=await f.create(session,'新会话委派测试')
  assert.equal(f.db.get('SELECT count(*) n FROM group_session_grants').n,1)
  assert.notEqual(job.session,session)
  const snap=f.db.snapshot(f.team)
  f.db.tx(()=>{
    f.db.setSessionGrant(session,bindingId,snap,false)
    f.db.initSessionGrant(session,bindingId,snap,snap.agents.find(a=>a.id===snap.leader))
  })
  assert.equal(await state((await f.open()).session),false)
  const other=await f.bind('beta')
  assert.equal(await state(other.session),true)
  await f.restart()
  assert.equal(await state((await f.open()).session),false)
  assert.equal(await state((await f.open('team','beta')).session),true)
  const leader=f.db.profiles().find(p=>p.id===f.leader)
  f.db.save({...leader,name:'主管更新'},models)
  assert.equal(await state(other.session),false)
  assert.equal(await state((await f.open('team','beta')).session),false)
})

test('preset grant needs proof of a new chat, respects text-only mode and never migrates between teams',async t=>{
  const f=fixture(t),w=f.registry.get('alpha'),ws=f.room.workspace
  const make=async(id,fresh)=>{
    const session={id,header:{id,cwd:w.path},activePreset:teamPresetId(f.team),snapshotEvents:()=>[]}
    f.live.set(id,{session,status:'idle'})
    ws.usePreset(session,f.team,fresh)
    await w.attachSession(id)
    return session
  }
  const old=await make('restored',false)
  ws.usePreset(old,f.team,true)
  assert.equal((await f.room.sessionInfo(old.id)).sessionGrant,false)
  const chat=await make('fresh',true)
  assert.equal((await f.room.sessionInfo(chat.id)).sessionGrant,true)
  chat.activePreset=teamPresetId(f.other)
  ws.usePreset(chat,f.other,true)
  assert.equal((await f.room.sessionInfo(chat.id)).sessionGrant,false)
  const leader=f.db.profiles().find(p=>p.id===f.leader)
  f.db.save({...leader,policy:'none',allowDelegate:false},models)
  const restricted=await make('textonly',true)
  assert.equal((await f.room.sessionInfo(restricted.id)).sessionGrant,false)
  assert.equal(f.db.get('SELECT count(*) n FROM group_session_grants').n,1)
})

async function blank29(t){
  const f=fixture(t),w=f.registry.get('alpha')
  const lead=f.db.profiles().find(a=>a.id===f.leader)
  f.db.save({...lead,allowDelegate:false},models)
  await f.bind()
  const id='blank-'+randomUUID(),events=[{seq:0,type:'permission/preset'}]
  const session={id,header:{id,cwd:w.path,isSeeded:false,agentPreset:'standard'},inheritedEventCount:0,
    snapshotEvents:(a,b)=>events.slice(a,b)}
  const boundary={openTurnStartSeq:null,lastTurn:0}
  f.ctx.agents.turnBoundaryOf=()=>boundary
  await w.attachSession(id)
  const select=(team,fresh=false)=>{
    session.activePreset=team?teamPresetId(team):'standard'
    f.live.set(id,{session,status:'idle'})
    f.room.workspace.usePreset(session,team,fresh)
  }
  const state=async expected=>{
    const data=await f.room.sessionInfo(id)
    assert.equal(data.sessionGrant,expected)
    assert.equal(data.groupDelegate,expected)
    return data.bindingId
  }
  return {f,session,events,boundary,id,select,state}
}

for(const enabled of [true,false])test('29 blank same-team reselect keeps the session choice across restarts '+enabled,async t=>{
  const {f,id,select,state}=await blank29(t)
  select(f.team,true)
  const first=await state(true)
  f.db.tx(()=>f.db.setSessionGrant(id,first,f.db.snapshot(f.team),enabled))
  for(let i=0;i<4;i++){
    select()
    assert.equal(f.room.workspace.route(id),null)
    if(i%2===0)await f.restart()
    select(f.team)
    const current=await state(enabled)
    assert.notEqual(current,first)
    assert.equal(f.db.snapshot(f.team,id,first).sessionGrantRevision,undefined)
    assert.ok(f.db.snapshot(f.team,id,current).sessionGrantRevision>1)
    select(f.team)
    assert.equal(await state(enabled),current)
  }
})

for(const enabled of [true,false])test('29 pre-upgrade blank with a removed binding respects prior choice '+enabled,async t=>{
  const {f,id,select,state}=await blank29(t)
  select(f.team,true)
  const first=await state(true)
  if(!enabled)f.db.tx(()=>f.db.setSessionGrant(id,first,f.db.snapshot(f.team),false))
  select()
  f.db.sql('DELETE FROM group_blank_grants WHERE session=?',id)
  await f.restart()
  select(f.team)
  await state(enabled)
})

test('29 selecting another team never transfers the choice, returning restores only the original team',async t=>{
  const {f,select,state}=await blank29(t)
  select(f.team,true)
  await state(true)
  select(f.other)
  await state(false)
  select(f.team)
  await state(true)
})

test('29 host reuses a verified blank after restart without a creation event',async t=>{
  const {f,select,state,id}=await blank29(t)
  select(f.team)
  const b=await state(true)
  await f.restart()
  select(f.team)
  assert.equal(await state(true),b)
  assert.equal(f.db.snapshot(f.team,id,b).sessionGrantRevision,1)
})

for(const reason of ['history','command','user','running','other team','revision','workspace','missing boundary','unknown event'])
test('29 blank recovery excludes '+reason,async t=>{
  const {f,select,state,events,boundary,session,id}=await blank29(t)
  select(f.team,true)
  await state(true)
  select()
  if(reason==='history')boundary.lastTurn=1
  if(reason==='running')boundary.openTurnStartSeq=0
  if(reason==='command'||reason==='user'||reason==='unknown event')
    events.push({seq:1,type:reason==='user'?'user/message':reason==='command'?'command/run':'unknown/event'})
  if(reason==='revision'){
    const team=f.db.profiles().find(a=>a.id===f.team)
    f.db.save({...team,role:'changed'},models)
  }
  if(reason==='missing boundary')delete f.ctx.agents.turnBoundaryOf
  if(reason==='workspace'){
    const w=f.registry.get('beta')
    session.header.cwd=w.path
    await w.attachSession(id)
  }
  select(reason==='other team'?f.other:f.team)
  await state(false)
})

test('manual team fork gets a new root in its original workspace without inheriting live tasks or accepting side sessions',async t=>{
  const f=fixture(t),base=await f.bind(),w=f.registry.get('alpha'),ws=f.room.workspace
  const create=async(id,patch={},valid=true)=>{
    const events=[{seq:0,type:'turn/start'},{seq:1,type:'turn/end'},{seq:2,type:'session/end-seed',data:{inherited:valid}}]
    const session={id,header:{id,agentPreset:teamPresetId(f.team),cwd:w.path,isSeeded:true,...patch},
      inheritedEventCount:2,snapshotEvents:(a,b)=>events.slice(a,b)}
    f.live.set(id,{status:'idle',session})
    ws.usePreset(session,f.team,true)
    await w.attachSession(id)
    assert.equal(f.db.get('SELECT 1 FROM group_session_grants WHERE session=?',id),undefined)
    return session
  }
  const child=await create('child')
  const route=ws.route(child)
  assert.equal(route.team,f.team)
  assert.equal(route.workspaceId,'alpha')
  assert.ok(!route.denied&&route.presetRoot)
  assert.notEqual(route.bindingId,ws.route(base.session).bindingId)
  ws.usePreset(child,f.team)
  assert.equal(ws.route(child).bindingId,route.bindingId)
  assert.equal((await f.room.sessionInfo(child.id)).canPost,true)
  const job=await f.room.sessionPost(child.id,{target:f.member,text:'独立分工'})
  assert.equal((await f.wait(job.thread)).status,'done')
  assert.equal(f.db.get('SELECT count(*) n FROM team_session_runs WHERE session=?',base.session).n,0)
  for(const [id,scope] of [['legacy-branch','native-team'],['personal-branch','native']]){
    f.db.sql('INSERT INTO bindings SELECT ?,?,owner,agent,thread,root,signature FROM bindings WHERE session=?',id,scope,child.id)
    const session=await create(id)
    assert.equal(ws.route(session),null)
    ws.usePreset(session,f.team)
    assert.equal(!!ws.route(session)?.presetRoot,scope==='native-team')
  }
  for(const [id,patch] of Object.entries({side:{origin:'side'},agent:{origin:'subagent'},rewind:{origin:'rewind'},
    parent:{parentSession:base.session},wrong:{agentPreset:teamPresetId(f.other)},fake:{}})){
    assert.equal(ws.route(await create(id,patch,id!=='fake')),null)
  }
})

test('profile edits, replacing and deleting the previous leader keep both preset and workspace roots writable',async t=>{
  const f=fixture(t),{session}=await f.bind()
  const extra='extra',w=f.registry.get('alpha')
  const blank={id:extra,header:{id:extra,agentPreset:teamPresetId(f.team),cwd:w.path},snapshotEvents:()=>[]}
  await w.attachSession(extra)
  f.live.set(extra,{status:'idle',session:blank})
  f.room.workspace.usePreset(blank,f.team)
  const selected=[]
  for(const sid of [session,extra])f.live.get(sid).model={select:m=>selected.push([sid,m.model])}
  const profile=id=>f.db.profiles().find(p=>p.id===id)
  const update=(id,patch)=>f.db.save({...profile(id),...patch},models)
  const first=await f.room.sessionPost(session,{target:f.member,text:'原始委派'})
  assert.equal((await f.wait(first.thread)).status,'done')
  update(f.member,{name:'新设计',role:'负责素材'})
  assert.equal(selected.length,0)
  update(f.leader,{model:'设计',name:'主理人',role:'负责验收'})
  assert.deepEqual(selected.sort(),[[session,'设计'],[extra,'设计']].sort())
  update(f.team,{members:[{id:f.leader,duty:'检查'},{id:f.member}]})
  assert.equal((await f.open()).session,session)
  assert.equal(f.room.identity(extra).speaker.name,'主理人')
  const replacement=f.db.save({kind:'agent',name:'新主管',provider:'mock',model:'主管',policy:'inherit'},models)
  for(const id of [f.team,f.other])update(id,{leader:replacement,members:[{id:replacement},{id:f.member}]})
  f.db.remove(profile(f.leader))
  for(const sid of [session,extra]){
    const info=await f.room.sessionInfo(sid)
    assert.equal(info.canPost,true)
    assert.equal(info.leader,replacement)
    assert.equal(info.projects.length,sid===session?1:0)
    assert.equal(f.room.identity(sid).speaker.name,'新主管')
    assert.equal(access(f.ctx,f.db,f.live.get(sid).session).agent,replacement)
    const run=await f.room.sessionPost(sid,{text:'@新设计 检查'})
    assert.equal((await f.wait(run.thread)).status,'done')
    assert.equal(f.calls.at(-1).parent,sid)
  }
  assert.equal((await f.open()).session,session)
  assert.equal(f.created.length,1)
})

for(const op of ['disable','delete'])test(op+' requires explicit atomic handover in every team and preserves the main conversation',async t=>{
  const f=fixture(t),{session}=await f.bind(),db=f.db
  const get=id=>db.profiles().find(a=>a.id===id)
  const original=get(f.leader)
  const extra=db.save({kind:'agent',name:'接任者',model:'主管',provider:'mock',policy:'inherit'},models)
  const third=db.save({kind:'team',name:'补充团队',leader:f.leader,members:[{id:f.leader},{id:extra}]},models)
  const teams=db.profiles().filter(t=>t.kind==='team'&&t.leader===f.leader)
  const choices=teams.map(t=>({team:t.id,revision:t.revision,successor:t.id===third?extra:f.member}))
  assert.ok(choices.length>1)
  const run=picks=>op==='disable'?db.save({...original,enabled:false},models,picks):db.remove(original,picks,models)
  assert.throws(()=>run(),/接任者/)
  assert.throws(()=>run(choices.slice(1)),/接任者/)
  const replaceLast=patch=>[...choices.slice(0,-1),{...choices.at(-1),...patch}]
  assert.throws(()=>run(replaceLast({revision:0})),/刷新/)
  assert.throws(()=>run(replaceLast({successor:f.member})),/接任/)
  assert.throws(()=>run(replaceLast({successor:f.leader})),/接任/)
  db.save({...get(extra),enabled:false},models)
  assert.throws(()=>run(choices),/接任/)
  assert.throws(()=>db.save({...get(third),leader:extra},models),/已启用/)
  assert.deepEqual(get(f.leader),original)
  for(const t of teams)assert.deepEqual(get(t.id),t)
  assert.equal(db.get('SELECT COUNT(*) n FROM group_leader_history WHERE session=?',session).n,0)
  assert.equal(f.room.workspace.route(session).leader,f.leader)
  db.save({...get(extra),enabled:true},models)
  run(choices)
  for(const pick of choices){
    const current=get(pick.team)
    assert.equal(current.leader,pick.successor)
    assert.equal(current.revision,pick.revision+1)
    assert.equal(current.members.some(m=>m.id===f.leader),op==='disable')
  }
  if(op==='disable')assert.equal(get(f.leader).enabled,false)
  else assert.equal(get(f.leader),undefined)
  assert.equal((await f.open()).session,session)
  assert.equal((await f.room.sessionInfo(session)).canPost,true)
  assert.equal(f.room.identity(session).speaker.name,'设计')
})

test('a legacy readonly leader root is repaired on startup, even if a newer default exists',async t=>{
  const f=fixture(t),root=await f.bind()
  const old=f.room.sessions.binding(root.session)
  f.db.save({...f.db.profiles().find(p=>p.id===f.team),leader:f.member},models)
  f.db.sql('UPDATE bindings SET agent=?,signature=? WHERE session=?',old.agent,old.signature,root.session)
  f.db.sql('UPDATE conversation_routes SET current=0,leader=? WHERE session=?',old.agent,root.session)
  const other=await f.open()
  assert.notEqual(other.session,root.session)
  await f.restart()
  assert.equal((await f.open()).session,other.session)
  assert.equal((await f.room.sessionInfo(root.session)).canPost,true)
  assert.equal((await f.room.openTeam(f.team,root.session)).leader,f.member)
  await f.bind('alpha',f.other,root.revision)
  assert.equal((await f.room.sessionInfo(root.session)).canPost,false)
})

test('a busy main turn cannot borrow new permissions during handover',async t=>{
  const f=fixture(t),{session}=await f.bind(),agent=f.live.get(session),selected=[]
  agent.model={select:m=>selected.push(m)}
  let guard
  installPolicy({...f.ctx,tools:{guard:cb=>{guard=cb}},on(){},workingDirectory:{get:s=>s.header.cwd}},f.db,f.flow.health)
  agent.status='running'
  f.db.save({...f.db.profiles().find(p=>p.id===f.team),leader:f.member},models)
  assert.equal(selected[0].model,'设计')
  assert.match(guard({agent,name:'pwsh',arguments:{}}),/下一轮/)
  agent.status='idle'
  f.room.workspace.syncLeader(agent)
  assert.equal(selected[0].model,'设计')
  assert.equal(guard({agent,name:'pwsh',arguments:{}}),undefined)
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
  await assert.rejects(f.bind('beta'),/保留原编号/)
  assert.equal(f.room.workspace.route(reserved).pending,true)
  await f.restart()
  api.create=create
  const restored=await f.open('team','beta')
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
  const [submitted]=JSON.parse(a)
  assert.equal(submitted.status,'submitted')
  assert.equal(submitted.anchor,'u:second')
  assert.equal((await f.wait(submitted.thread)).status,'done')
  assert.equal(f.calls.length,1)
  assert.equal(f.created.length,2)
  assert.equal(f.calls[0].agent,f.member)
  assert.doesNotMatch(f.calls[0].text,/only in Alpha/)
  assert.match(f.calls[0].text,/group_history/)
  await assert.rejects(run([{...item,task:'另一份'}]))
  const chat=await f.room.sessionInfo(root.session)
  assert.equal(chat.projects[0].run,submitted.run)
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

test('all public group text is readable, excluding other groups, tasks, tools and reasoning',async t=>{
  const f=fixture(t),root=await f.bind(),other=await f.bind('beta')
  const agent=f.live.get(root.session)
  agent.session.events=[publicMessage('zero','very first public message'),...Array.from({length:60},(_,i)=>publicMessage(String(i),'message '+i)),
    {type:'assistant/message',time:5,data:{message:{id:'lead',content:[{type:'reasoning',text:'NEVER SHARE'},{type:'text',text:'visible answer'}]}}},
    {...publicMessage('other','NEVER SHARE'),data:{...publicMessage('bad','NEVER SHARE').data,source:{kind:'runtime-context'}}},
    {type:'tool/result',data:{text:'NEVER SHARE'}}]
  f.live.get(other.session).session.events=[publicMessage('other','NEVER SHARE')]
  await f.create(root.session,'NEVER SHARE')
  await f.create(other.session,'NEVER SHARE')
  const old=await f.room.sessionPost(root.session,{text:'@设计 previous group query'})
  await f.wait(old.thread)
  const now=await f.room.sessionPost(root.session,{text:'@设计 last group query'})
  await f.wait(now.thread)
  const prompt=f.calls.at(-1).text
  assert.doesNotMatch(prompt,/very first public message|previous group query|visible answer/)
  const visible=f.room.group.format(await f.room.group.feed(root.session)).join('\n')
  assert.match(visible,/very first public message/)
  assert.match(visible,/previous group query/)
  assert.match(visible,/visible answer/)
  assert.doesNotMatch(visible,/NEVER SHARE/)
  assert.doesNotMatch(prompt,/NEVER SHARE/)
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
  assert.equal(o2.mainSession,session)
  assert.equal(o2.thread,undefined)
  const trees=(await f.room.sessionInfo(session)).callChains
  assert.equal(trees.length,1)
  assert.equal(trees[0].nodes.length,1)
  assert.equal(f.calls.at(-1).agent,f.member)
  assert.match(f.live.get(session).inbox.nextTurn[0].content[0].text,/交给负责人 · 设计/)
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
  await assert.rejects(f.room.openWorkspace({workspaceId:'alpha',kind:'assistant',bindingId:r.bindingId}))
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

const removal=({workspaceId,bindingId,team,revision})=>({action:'unbindWorkspace',workspaceId,bindingId,team,revision,confirmed:true})

test('removing orphan bindings preserves DSH and QQ data, survives restart and allows a fresh binding',async t=>{
  const {dispatch}=await import('../plugin/index.js')
  const {readFileSync,writeFileSync}=await import('node:fs')
  const f=fixture(t)
  const api=p=>dispatch(f.db,f.flow,f.room.runtime,p,{team:f.room,ctx:f.ctx})
  const room=await f.room.ensureRoom(f.team)
  const alpha=f.registry.get('alpha'),beta=f.registry.get('beta')
  alpha.path=room.workspace
  beta.path=join(f.root,'.dsh-qqbot','workspace')
  mkdirSync(beta.path,{recursive:true})
  const a=await f.bind(),b=await f.bind('beta')
  const task=await f.create(a.session,'保留任务和历史')
  const paths=[join(alpha.path,'shared','report.txt'),join(beta.path,'notes.txt'),join(f.root,'.dsh-qqbot','prefs.json')]
  const content=['原目录文件','QQ 目录文件',JSON.stringify({sessionIds:{example:b.session}})]
  paths.forEach((path,i)=>writeFileSync(path,content[i]))
  const info=()=>api({action:'workspaceInfo'})
  assert.ok((await info()).bindings.every(row=>row.teamMissing===false))
  await assert.rejects(api(removal(a)),/原团队仍然存在/)
  await api({action:'remove',profile:f.db.profiles().find(p=>p.id===f.team)})
  f.registry.delete('alpha') // An old plugin room can already be absent from DSH.
  const orphans=(await info()).bindings
  assert.equal(orphans.length,2)
  assert.ok(orphans.every(row=>row.teamMissing&&row.name==='历史团队'))
  const history=()=>['conversation_routes','bindings','workspace_tasks','team_session_runs','threads','messages','team_rooms']
    .map(table=>f.db.all('SELECT * FROM '+table+' ORDER BY rowid'))
  const before=history(),registered=[...beta.sessionIds]
  assert.deepEqual(await api(removal(a)),{workspaceId:'alpha',bindingId:a.bindingId,removed:true})
  assert.deepEqual((await info()).bindings.map(row=>row.id),[b.bindingId])
  await assert.rejects(api(removal(a)),/已变更/)
  await api(removal(b))
  assert.deepEqual((await info()).bindings,[])
  assert.deepEqual(history(),before)
  assert.deepEqual(beta.sessionIds,registered)
  assert.equal(f.registry.get('beta'),beta)
  assert.equal(f.registry.has('alpha'),false)
  assert.equal(f.db.get("SELECT count(*) n FROM events WHERE action='移除工作区绑定'").n,2)
  await f.restart()
  assert.deepEqual((await info()).bindings,[])
  assert.deepEqual(paths.map(path=>readFileSync(path,'utf8')),content)
  assert.ok(f.saved.has(a.session)&&f.saved.has(task.session)&&f.saved.has(b.session))
  assert.equal(f.room.workspace.get(a.bindingId).active,false)
  assert.equal((await f.room.sessionInfo(b.session)).canPost,false)
  assert.equal(f.room.workspace.route(task.session).active,false)
  await assert.rejects(f.bind('beta',f.other,b.revision),/已变更/)
  const next=await api({action:'bindWorkspace',workspaceId:'beta',team:f.other})
  assert.equal(next.revision,b.revision+1)
  assert.notEqual(next.bindingId,b.bindingId)
  assert.notEqual(next.session,b.session)
  await assert.rejects(api(removal(b)),/已变更/)
  assert.deepEqual((await info()).bindings.map(row=>row.id),[next.bindingId])
  assert.deepEqual(beta.sessionIds,[b.session,next.session])
})

test('orphan removal requires exact confirmation and waits for the selected workspace to go idle',async t=>{
  const f=fixture(t),a=await f.bind(),b=await f.bind('beta')
  const task=await f.create(a.session,'测试任务')
  const quick=await f.room.sessionPost(a.session,{text:'@设计 测试群聊',requestId:'test-group'})
  await f.wait(quick.thread)
  f.db.remove(f.db.profiles().find(p=>p.id===f.team))
  const remove=overrides=>f.room.unbindWorkspace({...removal(a),...overrides})
  for(const bad of [{confirmed:false},{confirmed:1},{bindingId:b.bindingId},{workspaceId:'beta'},
    {team:f.other},{revision:undefined},{revision:a.revision+1}])assert.throws(()=>remove(bad),Notice)
  const blocked=()=>assert.throws(()=>remove(),/正在处理/)
  const agent=f.live.get(a.session)
  agent.status='running'
  blocked()
  agent.status='idle'
  agent.inbox.nextTurn.push({})
  blocked()
  agent.inbox.nextTurn.pop()
  f.room.workspace.opening.set(a.session,Promise.resolve())
  blocked()
  f.room.workspace.opening.delete(a.session)
  for(const thread of [task.thread,quick.thread]){
    for(const status of ['running','queued','recovering','approval']){
      f.db.sql('UPDATE threads SET status=? WHERE id=?',status,thread)
      blocked()
    }
    f.db.sql("UPDATE threads SET status='done' WHERE id=?",thread)
  }
  f.windows.source.busy.add(task.thread)
  blocked()
  f.windows.source.busy.delete(task.thread)
  assert.equal(f.room.workspaceInfo().bindings.length,2)
  f.live.get(b.session).status='running'
  assert.equal(remove().removed,true)
  assert.deepEqual(f.room.workspaceInfo().bindings.map(row=>row.id),[b.bindingId])
})
