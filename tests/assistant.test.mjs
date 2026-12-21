import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {apply} from '../plugin/index.js'
import {getTeamsState} from '../plugin/state.js'
import {agentPresetId,teamPresetId} from '../plugin/presets.js'
import {installTeamContext} from '../plugin/team-context.js'
import {replyGuidance} from '../plugin/reply-guidance.js'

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
  return {db,room,ctx,agents,guard,hooks,presets,calls,save,edit,profile,lead,worker,helper,owner,bind}
}

test('direct answers apply to both presets, restored chats and legacy teams without disabling delegation',async t=>{
  const f=fixture(t)
  const {session}=await f.bind()
  await f.room.presets.ensureAgentById(f.worker)
  const prefix=id=>f.presets.get(id).plugins.find(p=>p.id==='persona').config.prefix
  assert.match(replyGuidance,/直接给出答案.*不要主动提及内部技能名、工具名/)
  assert.match(replyGuidance,/真实回执.*失败.*待审批.*明确询问技术细节.*据实回答/)
  for(const id of [agentPresetId(f.worker),teamPresetId(f.owner)]){
    assert.ok(prefix(id).includes(replyGuidance))
    assert.doesNotMatch(prefix(id),/group_mention|team_dispatch/)
  }
  const main=f.agents.get(session)
  assert.ok(main.rules().includes(replyGuidance))
  const read=(id,live)=>{
    let rules
    installTeamContext({systemPrompt:{section(def){rules=def.text}}},id,live)
    return rules()
  }
  const history='已用 `group_mention` 实际 @ 两位成员。'
  main.session.events=[{type:'assistant/message',data:{message:{id:'old',content:[{type:'text',text:history}]}}}]
  const restored=read(f.owner,main.session)
  assert.match(restored,/group_self_check/)
  assert.match(restored,/group_mention/)
  assert.ok(restored.endsWith(replyGuidance))
  assert.ok(!restored.includes(history))
  assert.equal(main.session.snapshotEvents()[0].data.message.content[0].text,history)
  const legacy=read(f.owner)
  assert.match(legacy,/team_dispatch_batch/)
  assert.ok(legacy.endsWith(replyGuidance))
  assert.equal(read('missing'),'')
  assert.match(read('other',main.session),/无法确认/)
})

test('task windows and member turns retain technical questions, code, raw replies and receipts',async t=>{
  const f=fixture(t)
  const {session}=await f.bind()
  const flow=f.room.flow
  const text='请解释这行代码：`group_mention({tasks})`，用了什么工具？'
  const answer='这里调用的是 `group_mention`。'
  const prompts=[]
  f.room.runtime.request=async(_task,a,prompt)=>{
    prompts.push([a.id,prompt])
    return {text:answer,model:a.model,provider:a.provider}
  }
  const task=await flow.windows.createTask({session,text,target:f.worker,requestId:randomUUID(),confirmed:true},models)
  await flow.active.get(task.thread)?.job
  const window=f.agents.get(task.session)
  assert.ok(window.rules().includes(replyGuidance))
  assert.ok(window.progress().includes(text))
  assert.ok(window.progress().includes(answer))
  await flow.windows.followTask({thread:task.thread,session:task.session,run:task.run,text,target:f.lead,requestId:randomUUID()},models)
  await flow.active.get(task.thread)?.job
  assert.deepEqual(prompts.map(([id])=>id),[f.worker,f.lead])
  for(const [,prompt] of prompts)assert.ok(prompt.includes(replyGuidance)&&prompt.includes(text))
  const detail=f.db.detail(task.thread)
  assert.equal(detail.status,'done')
  assert.deepEqual(detail.messages.filter(m=>m.kind==='reply').map(m=>m.text),[answer,answer])
  assert.deepEqual(flow.windows.listTasks({session}).receipts.map(r=>[r.status,r.text]),[['done',answer],['done',answer]])
})

test('old assistant assignments stay inert, do not leak into profiles and cannot block standalone removal',async t=>{
  const f=fixture(t)
  assert.equal('assistant' in f.profile(f.owner),false)
  f.db.sql("UPDATE profiles SET data=json_set(data,'$.assistant',?) WHERE id=?",f.helper,f.owner)
  const a=await f.bind()
  assert.equal('assistant' in f.profile(f.owner),false)
  assert.equal('assistantSession' in f.room.workspace.get(a.bindingId),false)
  assert.equal('assistantId' in f.room.identity(a.session),false)
  f.db.remove(f.profile(f.helper))
  assert.equal(f.profile(f.helper),undefined)
  f.edit(f.owner,{assistant:'deleted-id'})
  assert.equal(f.db.get("SELECT json_type(data,'$.assistant') old FROM profiles WHERE id=?",f.owner).old,null)
  assert.equal((await f.room.sessionInfo(a.session)).canPost,true)
})

for(const inherited of [true,false])test('retired private history rejects model steps, tools and delegation with inherited preset='+inherited,async t=>{
  const f=fixture(t)
  const main=await f.bind()
  const id='session-'+randomUUID(),actor=inherited?f.lead:f.helper
  const preset=inherited?teamPresetId(f.owner):agentPresetId(f.helper)
  const ws=f.ctx.workspaceRegistry.get('one')
  const original=f.db.get('SELECT * FROM bindings WHERE session=?',main.session)
  f.db.sql("INSERT INTO conversation_routes VALUES(?,?,'assistant',?,NULL,NULL,?,1,1,'ready',?)",id,main.bindingId,f.lead,'historical',Date.now())
  f.db.sql("INSERT INTO bindings VALUES(?,'ws-assistant',?,?,?,?,?)",id,f.owner,actor,'',ws.path,original.signature)
  await ws.attachSession(id)
  const session={id,header:{id,cwd:ws.path,agentPreset:preset}}
  const agent={session,model:{select(){assert.fail('no private model selection')}},ctx:{}}
  f.agents.set(id,agent)
  f.hooks.get('agent/created')({agent,source:'startup'})
  assert.ok(f.room.workspace.route(id).denied)
  assert.equal(f.room.identity(id).isTeamRoot,false)
  const modelSelection={model:f.profile(actor).model,provider:'mock'}
  assert.deepEqual(await f.hooks.get('agent/pre-step')({agent,modelSelection},()=>true),{kind:'reject'})
  assert.ok(f.guard({agent,name:'read',arguments:{}}))
  await assert.rejects(f.room.sessionPost(id,{text:'@成员 私密内容'}))
  await assert.rejects(f.room.sessionInfo(id))
  await assert.rejects(f.room.flow.windows.createTask({session:id,requestId:'old',text:'do not transfer',confirmed:true},models))
  await assert.rejects(f.room.openWorkspace({workspaceId:'one',kind:'assistant'}))
  assert.equal(f.calls.length,0)
  assert.equal(f.db.get('SELECT title FROM conversation_routes WHERE session=?',id).title,'historical')
  assert.equal((await f.bind()).session,main.session)
})

test('team model, changing preset and budget remain enforced after removing the private role',async t=>{
  const f=fixture(t)
  f.edit(f.lead,{budget:3})
  const main=await f.bind(),agent=f.agents.get(main.session)
  const step=modelSelection=>f.hooks.get('agent/pre-step')({agent,modelSelection},()=>true)
  assert.equal(await step(agent.selected),true)
  assert.deepEqual(await step({provider:'mock',model:'咨询'}),{kind:'reject'})
  agent.session.preset=agentPresetId(f.helper)
  assert.deepEqual(await step(agent.selected),{kind:'reject'})
  delete agent.session.preset
  assert.equal(await step(agent.selected),true)
  f.hooks.get('session/event')(agent.session,{type:'assistant/message',seq:1,data:{
    usage:{totalTokens:3},message:{source:agent.selected,content:'正文不计入用量记录'}
  }})
  assert.deepEqual(await step(agent.selected),{kind:'reject'})
  const charge=f.db.get('SELECT * FROM meter WHERE session=?',main.session)
  assert.equal(charge.agent,f.lead)
  assert.equal(charge.owner,f.owner)
  assert.doesNotMatch(JSON.stringify(charge),/正文/)
})

test('chat leaves the decision to the leader, manual probes remain metered and deduplicated',async t=>{
  const f=fixture(t)
  const r=await f.bind(),other=await f.bind('two')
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
  await assert.rejects(health.panel({...check,session:other.session}))
  assert.ok(health.roster(other.session,other.bindingId).every(m=>!m.checked))
  assert.ok((await health.panel(check)).members.every(m=>m.checked))
  assert.equal(requests.length,2)
  assert.equal(f.guard({agent:f.agents.get(r.session),name:'write',arguments:{file_path:'report.md'}}),undefined)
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
