import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {apply} from '../plugin/index.js'
import {getTeamsState} from '../plugin/state.js'
import {agentPresetId,teamPresetId} from '../plugin/presets.js'
import {access,canDelegate} from '../plugin/policy.js'
import {assistantProgress} from '../plugin/team-context.js'

const models=['执行','咨询'].map(model=>({model,provider:'mock',efforts:[{id:'high'}]}))

// A temporary host exercises the real preset registration, agent/created,
// pre-step, tool guards and workspace routes. There is no model transport.
function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'teams-private-'))
  const agents=new Map(),registry=new Map(),presets=new Map(),hooks=new Map()
  let guard,dispose
  for(const id of ['one','two']){
    const path=join(root,id)
    mkdirSync(path)
    registry.set(id,{id,path,title:id,sessionIds:[],async attachSession(session){this.sessionIds.push(session)}})
  }
  const ctx={
    agents,workspaceRegistry:{get:id=>registry.get(id),list:()=>[...registry.values()],archivedSessionIds:[]},
    sessions:{get:id=>agents.get(id)?.session,async flush(){}},
    tools:{guard(fn){guard=fn}},
    effect(fn,name){if(name==='teams.store')dispose=fn()},
    on(name,fn){hooks.set(name,fn)},
    agentPresets:{
      async register(definition){presets.set(definition.id,definition);return ()=>presets.delete(definition.id)},
      async list(){return [...presets.values()]},
      presetForSession:s=>s.preset||s.header.agentPreset
    },
    sessionController:{
      async create({sessionId:id,workspaceId,agentPreset}){
        assert.ok(presets.has(agentPreset))
        const session={id,header:{id,cwd:registry.get(workspaceId).path,agentPreset},
          snapshotEvents(){assert.equal(getTeamsState().team.workspace.route(id)?.kind,'team','never read private history');return this.events||[]}}
        const agent={session,status:'idle',commands:[],ctx:{
          commands:{register:c=>agent.commands.push(c)},
          systemPrompt:{
            section(def){agent.rules=def.text;return ()=>{}},
            context(def){agent.progress=def.text;return ()=>{}}
          }
        },model:{select(model){agent.selected=model}}}
        agents.set(id,agent)
        hooks.get('agent/created')({agent,source:'startup'})
        return {sessionId:id,agentPreset}
      },
      async rename({sessionId,title}){agents.get(sessionId).session.header.title=title}
    }
  }
  const original=process.env.DSH_HOME
  try{process.env.DSH_HOME=root;apply(ctx)}finally{
    if(original===undefined)delete process.env.DSH_HOME
    else process.env.DSH_HOME=original
  }
  t.after(async()=>{await dispose();rmSync(root,{recursive:true,force:true})})
  const {db,team:room,flow,runtime}=getTeamsState()
  const calls=[]
  runtime.catalog=async()=>models
  runtime.request=async(task,a,text)=>{
    calls.push({parent:task.parentSession,id:a.id,text})
    return {text:'仅限任务窗口的答复',model:a.model,provider:a.provider}
  }
  const save=p=>db.save(p,models)
  const profile=id=>db.profiles().find(p=>p.id===id)
  const edit=(id,patch)=>save({...profile(id),...patch})
  const create=(name,extra)=>save({kind:'agent',name,model:'执行',provider:'mock',policy:'inherit',...extra})
  const lead=create('负责人'),worker=create('成员')
  const helper=create('小助理',{model:'咨询',avatar:'face-3',effort:'high',role:'分析可行性',memory:'绝不注入助手记忆'})
  const owner=save({kind:'team',name:'设计组',leader:lead,members:[{id:lead,duty:'决策'},{id:worker}],assistant:helper})
  const bind=(workspaceId='one')=>room.bindWorkspace({workspaceId,team:owner})
  const open=(workspaceId='one')=>room.openWorkspace({workspaceId,kind:'assistant'})
  const task=async(session,title)=>{
    const result=await flow.windows.createTask({session,title,requestId:randomUUID(),confirmed:true,
      text:'私有正文'+title,target:worker},models)
    await flow.active.get(result.thread)?.job
    assert.equal(db.detail(result.thread).status,'done')
    return result
  }
  return {db,room,ctx,agents,guard,hooks,presets,calls,save,edit,profile,lead,worker,helper,owner,bind,open,task}
}

test('an independent private preset speaks as itself without taking over leadership or joining projects',async t=>{
  const f=fixture(t)
  const group=await f.bind(),chat=await f.open(),second=await f.bind('two'),another=await f.open('two')
  assert.notEqual(chat.session,another.session)
  assert.notEqual(group.session,second.session)
  assert.equal((await f.open()).session,chat.session)
  const agent=f.agents.get(chat.session)
  assert.equal(agent.session.header.agentPreset,agentPresetId(f.helper))
  assert.equal(f.agents.get(group.session).session.header.agentPreset,teamPresetId(f.owner))
  assert.match(f.presets.get(agentPresetId(f.helper)).plugins[0].config.prefix,/分析可行性/)
  assert.doesNotMatch(f.presets.get(teamPresetId(f.owner)).plugins[0].config.prefix,/小助理|分析可行性/)
  assert.deepEqual(agent.selected,{provider:'mock',model:'咨询',reasoningEffort:'high'})
  assert.deepEqual(agent.commands,[])
  const info=await f.room.sessionInfo(chat.session),identity=f.room.identity(chat.session)
  for(const current of [group,chat,identity,info,f.room.workspaceInfo().bindings[0],await f.room.sessionInfo(group.session)]){
    assert.equal(current.assistantId,f.helper)
    assert.equal(current.assistantName,'小助理')
    assert.equal(current.assistantEnabled,true)
  }
  for(const current of [identity,info]){
    assert.equal(current.leader,f.lead)
    assert.equal(current.canPost,false)
    assert.deepEqual(current.speaker,{id:f.helper,name:'小助理',avatar:'face-3',model:'咨询',provider:'mock',isLeader:false})
    assert.deepEqual(current.members.map(m=>m.id),[f.lead,f.worker])
  }
  assert.deepEqual(info.messages,[])
  assert.deepEqual(info.projects,[])
  const link=access(f.ctx,f.db,agent.session)
  assert.equal(link.denied,null)
  assert.equal(link.a.id,f.helper)
  assert.equal(canDelegate(link,f.owner),false)
  assert.deepEqual(link.snap.agents.map(a=>a.id),[f.lead,f.worker])
  for(const name of ['read','glob','write','team_dispatch','team_send','subagent','skill','run_code','mcp__test__tool']){
    assert.match(f.guard({agent,name,arguments:{name:'私聊不进入审计'}}),/私聊/)
  }
  assert.doesNotMatch(JSON.stringify(f.db.all('SELECT detail FROM events')),/私聊不进入审计/)
  await assert.rejects(f.room.sessionPost(chat.session,{text:'@成员 不可发送'}),/私聊/)
  assert.equal(f.calls.length,0)
  const result=await f.task(chat.session,'仅明确确认的摘要')
  assert.equal(f.room.identity(result.session).speaker.id,f.lead)
  assert.ok(f.calls.length&&f.calls.every(c=>c.parent===result.session&&c.id!==f.helper))
  assert.doesNotMatch(JSON.stringify(f.db.detail(result.id).snapshot),/小助理|分析可行性|绝不注入助手记忆/)
  assert.deepEqual((await f.room.sessionInfo(group.session)).tasks,[])
  assert.deepEqual((await f.room.sessionInfo(another.session)).tasks,[])
  assert.equal((await f.room.sessionInfo(chat.session)).receipts[0].thread,result.thread)
  await assert.rejects(f.room.sessionInfo(chat.session,result.run),/其他会话/)
})

test('private identities retire immediately on speaker, role, model or enablement changes, even if reverted',async t=>{
  const f=fixture(t)
  const group=await f.bind(),first=await f.open()
  assert.throws(()=>f.edit(f.owner,{assistant:'missing'}),/已启用/)
  assert.throws(()=>f.edit(f.owner,{assistant:f.owner}),/已启用/)
  assert.throws(()=>f.db.remove(f.profile(f.helper)),/私聊助手/)
  f.edit(f.helper,{avatar:'face-4'})
  assert.equal(f.room.identity(first.session).speaker.avatar,'face-4')
  assert.equal((await f.open()).session,first.session)
  const oldClient=f.profile(f.owner)
  delete oldClient.assistant
  f.save(oldClient)
  assert.equal(f.profile(f.owner).assistant,f.helper)
  f.edit(f.owner,{assistant:f.worker})
  f.edit(f.owner,{assistant:f.helper})
  assert.ok(f.room.workspace.route(first.session).denied)
  assert.equal(f.room.workspaceInfo().bindings[0].assistantSession,null)
  let chat=await f.open()
  assert.notEqual(chat.session,first.session)
  for(const change of [{role:'新角色'},{model:'执行'},{effort:''},{name:'助理改名'}]){
    const before=chat
    f.edit(f.helper,change)
    assert.ok(f.room.workspace.route(before.session).denied)
    assert.ok(access(f.ctx,f.db,f.agents.get(before.session).session).denied)
    assert.equal((await f.room.sessionInfo(before.session)).canPost,false)
    assert.equal(f.agents.get(before.session).progress(),'')
    await assert.rejects(f.room.workspace.checkSource(before.session))
    await assert.rejects(f.task(before.session,'不可复用'))
    chat=await f.open()
    assert.notEqual(chat.session,before.session)
    assert.equal((await f.bind()).session,group.session)
  }
  assert.equal(f.room.identity(first.session).speaker.name,'小助理')
  f.edit(f.helper,{enabled:false})
  assert.ok(f.room.workspace.route(chat.session).denied)
  assert.equal(f.room.workspaceInfo().bindings[0].assistantEnabled,false)
  await assert.rejects(f.open(),/私聊助手不可用/)
  assert.throws(()=>f.edit(f.owner,{assistant:f.helper}),/已启用/)
  assert.equal((await f.bind()).session,group.session)
  f.edit(f.helper,{enabled:true})
  assert.notEqual((await f.open()).session,chat.session)
  f.edit(f.owner,{assistant:f.worker})
  const memberChat=await f.open()
  assert.equal(memberChat.leader,f.lead)
  assert.equal(f.room.identity(memberChat.session).speaker.id,f.worker)
  assert.equal(f.agents.get(memberChat.session).session.header.agentPreset,agentPresetId(f.worker))
  f.edit(f.owner,{assistant:f.lead})
  const explicit=await f.open()
  assert.equal(f.agents.get(explicit.session).session.header.agentPreset,agentPresetId(f.lead))
  f.edit(f.owner,{assistant:''})
  f.db.sql("UPDATE profiles SET data=json_remove(data,'$.assistant') WHERE id=?",f.owner)
  assert.equal(f.profile(f.owner).assistant,'')
  const legacy=await f.open()
  assert.notEqual(legacy.session,explicit.session)
  assert.equal(legacy.assistantId,f.lead)
  assert.equal(f.agents.get(legacy.session).session.header.agentPreset,teamPresetId(f.owner))
  assert.equal((await f.room.sessionInfo(legacy.session)).speaker.id,f.lead)
  assert.equal(f.calls.length,0)
  f.db.remove(f.profile(f.helper))
})

test('private model, budget, active preset and independent source are enforced again on every turn',async t=>{
  const f=fixture(t)
  await f.bind()
  const chat=await f.open(),agent=f.agents.get(chat.session)
  const step=modelSelection=>f.hooks.get('agent/pre-step')({agent,modelSelection},()=>true)
  assert.equal(await step(agent.selected),true)
  assert.deepEqual(await step({provider:'mock',model:'执行'}),{kind:'reject'})
  agent.session.preset=teamPresetId(f.owner)
  assert.deepEqual(await step(agent.selected),{kind:'reject'})
  assert.equal(agent.progress(),'')
  await assert.rejects(f.open())
  await assert.rejects(f.room.workspace.checkSource(chat.session))
  assert.ok((await f.room.sessionInfo(chat.session)).denied)
  delete agent.session.preset
  assert.equal(await step(agent.selected),true)
  f.edit(f.helper,{budget:3})
  f.hooks.get('session/event')(agent.session,{type:'assistant/message',seq:1,data:{
    usage:{totalTokens:3},message:{source:agent.selected,content:'私聊正文不计入用量记录'}
  }})
  assert.deepEqual(await step(agent.selected),{kind:'reject'})
  const charge=f.db.get('SELECT * FROM meter WHERE session=?',chat.session)
  assert.equal(charge.agent,f.helper)
  assert.equal(charge.owner,f.owner)
  assert.equal(charge.thread,'')
  assert.doesNotMatch(JSON.stringify(charge),/私聊正文/)
})

test('assistant progress is limited to recent title and status data for this root and current private source',async t=>{
  const f=fixture(t)
  const group=await f.bind(),first=await f.open(),other=await f.bind('two')
  await f.task(first.session,'旧私聊不可见')
  f.edit(f.helper,{role:'新咨询角色'})
  const current=await f.open(),agent=f.agents.get(current.session)
  const main=await f.task(group.session,'团队标题'),mine=await f.task(current.session,'我的标题')
  const hidden=await f.task(group.session,'已归档不可见')
  await f.task(other.session,'其他工作区不可见')
  f.room.flow.windows.archiveTask({session:group.session,thread:hidden.id,archived:true,run:hidden.run,windowRevision:1})
  const instructions=agent.rules()
  assert.match(instructions,/最多 8 项/)
  assert.match(instructions,/禁止使用工具/)
  assert.ok(instructions.includes('### 任务 1 · 任务名称\n- **说明** 具体要求与交付物\n- **验收** 可核对的验收条件'))
  assert.match(instructions,/从任务 1 开始依次递增/)
  assert.doesNotMatch(instructions,/```json/)
  assert.doesNotMatch(instructions,/团队标题|我的标题/)
  const summary=agent.progress()
  assert.match(summary,/团队标题/)
  assert.match(summary,/我的标题/)
  assert.doesNotMatch(summary,/不可见|私有正文|仅限任务窗口的答复|绝不注入助手记忆/)
  for(const id of [f.owner,group.session,current.session,mine.id,main.run])assert.ok(!summary.includes(id))
  const progress=assistantProgress(f.db,current,f.ctx)
  assert.equal(progress.length,2)
  assert.ok(progress.every(p=>p.status==='done'&&p.steps>=1&&p.completed===p.steps))
  assert.deepEqual(assistantProgress(f.db,{...current,team:'other'},f.ctx),[])
  assert.deepEqual(assistantProgress(f.db,{...current,bindingId:other.bindingId},f.ctx),[])
  assert.deepEqual(assistantProgress(f.db,{...current,session:group.session},f.ctx),[])
  assert.equal(f.agents.get(group.session).progress(),'')
  f.ctx.workspaceRegistry.archivedSessionIds.push(mine.session)
  assert.doesNotMatch(agent.progress(),/我的标题/)
  f.ctx.workspaceRegistry.archivedSessionIds.pop()
  f.ctx.workspaceRegistry.archivedSessionIds.push(group.session)
  assert.doesNotMatch(agent.progress(),/团队标题/)
  assert.match(agent.progress(),/我的标题/)
  f.ctx.workspaceRegistry.archivedSessionIds.push(current.session)
  assert.equal(agent.progress(),'')
})

test('chat leaves the decision to the leader, manual probes remain metered and deduplicated',async t=>{
  const f=fixture(t)
  const r=await f.bind(),other=await f.bind('two'),priv=await f.open()
  const requests=[]
  f.ctx.llm={async *stream(p){
    requests.push(p)
    yield {type:'text-delta',text:'private reply'}
    yield {type:'usage',usage:{inputTokens:2,outputTokens:1,totalTokens:3}}
    yield {type:'finish',reason:{kind:'stop'}}
  }}
  const step=async(text,session=r.session,kind='user')=>{
    const messages=[{role:'user',source:{kind},content:[{type:'text',text}]}]
    const agent=f.agents.get(session)
    return (await f.hooks.get('agent/pre-step')({agent,modelSelection:agent.selected,messages,step:1,signal:new AbortController().signal},
      async()=>({kind:'enter',messages}))).messages
  }
  const example='测试团队成员是否存活'
  await step('不要'+example)
  await step(example,priv.session)
  await step(example,r.session,'runtime-context')
  const state=await step('团队成员状态')
  assert.match(JSON.stringify(state),/未检测/)
  assert.equal(requests.length,0)
  const out=await step('检查这三个子智能体是否能调用')
  assert.match(JSON.stringify(out),/group_self_check/)
  assert.match(JSON.stringify(await step(example)),/group_self_check/)
  assert.equal(requests.length,0)
  await Promise.all([1,2].map(()=>f.room.flow.health.test(r.session,r.bindingId,null,false)))
  assert.match(JSON.stringify(await step(example)),/有响应/)
  assert.doesNotMatch(JSON.stringify(out),/private reply/)
  assert.equal(requests.length,1)
  assert.equal(requests[0].model,'执行')
  assert.equal(requests[0].tools,undefined)
  assert.equal(requests[0].messages[0].content[0].text,'连接检测。请仅回复 OK。')
  assert.equal(f.db.get('SELECT tokens FROM meter WHERE agent=?',f.worker).tokens,3)
  assert.equal(f.db.list().length,0)
  assert.ok((await f.room.sessionInfo(r.session)).members.length===2)
  const health=f.room.flow.health
  const check={confirmed:true,session:r.session,bindingId:r.bindingId}
  await assert.rejects(health.panel({...check,confirmed:false}))
  await assert.rejects(health.panel({...check,session:priv.session}))
  await assert.rejects(health.panel({...check,session:other.session}))
  assert.ok(health.roster(other.session,other.bindingId).every(m=>!m.checked))
  assert.ok((await health.panel(check)).members.every(m=>m.checked))
  assert.equal(requests.length,2)
  assert.ok(f.guard({agent:f.agents.get(r.session),name:'write',arguments:{}}))
  assert.ok(f.guard({agent:f.agents.get(r.session),name:'team_dispatch',arguments:{}}))
  assert.equal(f.calls.length,0)
})

test('disabled, over-budget, failed and changed models cannot be presented as live',async t=>{
  const f=fixture(t)
  const {session,bindingId}=await f.bind()
  let sent=0
  f.ctx.llm={async *stream(){sent++;yield {type:'finish',reason:{kind:'error'}}}}
  const read=async()=> (await f.room.flow.health.test(session,bindingId,null,false)).find(a=>a.id===f.worker)
  assert.equal((await read()).result,'调用失败')
  f.edit(f.worker,{model:'咨询',budget:1})
  f.db.sql('INSERT INTO meter VALUES(?,?,?,?,?,?,?,?,?,?,?,?)','fixture',1,Date.now(),'',f.owner,f.worker,'mock','咨询',1,1,2,null)
  assert.equal((await read()).state,'预算受限')
  assert.equal((await read()).checked,null)
  f.edit(f.worker,{enabled:false})
  assert.equal((await read()).state,'已停用')
  assert.equal(sent,1)
})
