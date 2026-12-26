import test from 'node:test'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {resolve,dirname} from 'node:path'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {dispatch} from '../plugin/index.js'
import {installPolicy,pricing,bindSession} from '../plugin/policy.js'
import {profileModel,rememberModel} from '../plugin/group-model.js'
import {Notice} from '../plugin/store.js'

const original={provider:'test',model:'负责人'}
const other={provider:'alternate',model:'负责人'}
const worker={provider:'test',model:'甲'}
const user={id:'human',role:'user',source:{kind:'user'},content:[{type:'text',text:'PRIVATE-REQUEST'}]}

// Keep the runtime provider list independent of the profile list. The
// alternate provider deliberately reuses the default model's display id.
function setup(t){
  const f=fixture(t),{ctx,main,db,team,leader,room}=f
  const catalog=[...f.models,{...other,efforts:['minimal','medium','xhigh'].map(id=>({id})),image:false}]
  const find=(provider,id)=>catalog.find(m=>m.provider===provider&&m.model===id)
  ctx.llm={
    isModelInCatalog:async(provider,id)=>!!find(provider,id),
    async resolveCallConfig(m){
      const info=find(m.provider,m.model)
      if(!info||m.reasoningEffort&&!info.efforts.some(e=>e.id===m.reasoningEffort))throw Error('private-provider-data')
      return m
    },
    async resolveModelInfo(provider,id){
      const info=find(provider,id)
      return {inputModalities:info.image?['image','text']:['text'],reasoning:{efforts:info.efforts}}
    }
  }
  room.runtime.catalog=async()=>catalog
  installPolicy(ctx,db,f.flow.health)
  let current=original
  main.model={current:()=>({...current}),select(m){
    current={...m}
    f.log('model/selection',m)
    rememberModel(f.db,main.session,m)
  }}
  main.model.select(original)
  const scope={session:main.id,bindingId:room.workspace.route(main.id).bindingId,team,leader}
  const api=(p={},action='groupModelCheck')=>dispatch(f.db,f.flow,f.room.runtime,{...scope,action,...p},{team:f.room})
  const select=target=>api({op:'select',...main.model.current(),target})
  const step=(modelSelection=main.model.current(),agent=main,messages=[user])=>
    f.hooks['agent/pre-step']({agent,modelSelection,messages,turn:7,step:1,signal:new AbortController().signal},
      ()=>({kind:'enter',messages}))
  const save=(id,patch)=>f.db.save({...f.db.profiles().find(m=>m.id===id),...patch},catalog)
  const settle=(source=main.model.current(),seq=1)=>f.hooks['session/event'](main.session,{type:'assistant/message',seq,
    data:{usage:{inputTokens:2,outputTokens:3,totalTokens:5},message:{source}}})
  return Object.assign(f,{catalog,api,select,step,save,settle,scope})
}

test('the native current selection is authoritative only for the authenticated team root',async t=>{
  const f=setup(t)
  const {main,ctx,room,db}=f
  const snapshot=db.snapshot(f.team)
  assert.equal((await f.api()).override,false)
  assert.equal((await f.step(other)).kind,'reject')
  main.model.select(other)
  const check=await f.api({op:'check'})
  assert.deepEqual(check.leaderModel,original)
  assert.equal(check.reason,'')
  assert.equal(check.override,true)
  assert.equal(check.image,false)
  assert.equal('choices' in check,false)
  assert.ok((await f.api({op:'status'})).choices.some(m=>m.provider===other.provider))
  assert.equal((await f.step()).kind,'enter')
  assert.equal((await f.step(original)).kind,'reject')
  assert.equal((await f.api({session:'other',bindingId:room.workspace.route('other').bindingId})).override,false)
  assert.deepEqual(db.snapshot(f.team),snapshot)
  for(const scope of ['native','room','ws-task']){
    const id='extra-'+scope
    const agent={id,session:{id,header:{...main.session.header,id}},model:main.model}
    ctx.agents.set(id,agent)
    bindSession(db,id,scope,snapshot,snapshot.agents[0],'',f.path)
    assert.equal((await f.step(other,agent)).kind,'reject')
    await assert.rejects(f.api({session:id,bindingId:undefined,op:'select',...other,target:'inherit'}),Notice)
  }
  main.session.header.origin='side'
  assert.equal((await f.step()).kind,'reject')
  await assert.rejects(f.select('inherit'),Notice)
  delete main.session.header.origin
  f.save(f.leader,{policy:'read'})
  assert.equal((await f.step()).kind,'enter')
  assert.match(f.guard('write'),/只读/)
})

test('sending and switching recheck availability, current choice, identity, queue and budget',async t=>{
  const f=setup(t)
  await assert.rejects(f.select({provider:'unknown',model:'负责人'}),/不可用/)
  await assert.rejects(f.select({...other,reasoningEffort:'unknown'}),/推理档位/)
  await assert.rejects(f.api({op:'select',...other,target:worker}),Notice)
  await assert.rejects(f.api({op:'select',...original,target:worker,leader:f.a}),Notice)
  f.main.inbox.nextTurn.push(user)
  await assert.rejects(f.select(other),/当前回复/)
  f.main.inbox.nextTurn.length=0
  f.main.status='running'
  await assert.rejects(f.select(other),/当前回复/)
  f.main.status='idle'
  assert.deepEqual(f.main.model.current(),original)
  const pending=Promise.withResolvers(),arrived=Promise.withResolvers()
  const before=f.room.runtime.catalog
  f.room.runtime.catalog=()=>{arrived.resolve();return pending.promise}
  const request=f.select(other)
  await arrived.promise
  f.main.model.select(worker)
  pending.resolve(f.catalog)
  await assert.rejects(request,Notice)
  assert.deepEqual(f.main.model.current(),worker)
  f.room.runtime.catalog=before
  const picked=await f.select(other)
  assert.equal(picked.provider,other.provider)
  f.catalog.pop()
  assert.match((await f.api({op:'check'})).reason,/不可用/)
  f.main.session.seq=37
  assert.equal((await f.step(undefined,undefined,[user,{id:'notice',source:{kind:'runtime-context'}}])).kind,'reject')
  const {rejection}=await f.api()
  assert.deepEqual(rejection,{seq:37,turn:7,step:1,messageIds:['human'],reason:(await f.api()).reason})
  assert.doesNotMatch(JSON.stringify(f.db.all('SELECT * FROM group_model_state')),/PRIVATE-REQUEST|private-provider-data/)
  assert.equal((await f.select('inherit')).override,false)
  assert.deepEqual(f.main.model.current(),original)
})

test('override prices and limits apply to the actual provider, with the same leader and team totals',async t=>{
  const f=setup(t)
  f.save(f.leader,{costLimit:2})
  await assert.rejects(f.select(other),/单价/)
  pricing(f.db,{...other,inRate:1000,outRate:3000,budget:5})
  pricing(f.db,{...original,inRate:1,outRate:1})
  await f.select(other)
  assert.equal((await f.step()).kind,'enter')
  f.settle()
  const row=f.db.get("SELECT * FROM meter WHERE session='main'")
  assert.equal(row.owner,f.team)
  assert.equal(row.agent,f.leader)
  assert.equal(row.provider,other.provider)
  assert.equal(row.fee,.011)
  assert.match((await f.api()).reason,/Token/)
  assert.equal((await f.step()).kind,'reject')
  await f.select('inherit')
  assert.equal((await f.step()).kind,'enter')
  f.save(f.team,{budget:5})
  assert.match((await f.api()).reason,/测试 已达到 Token/)
  assert.equal((await f.step()).kind,'reject')
  f.save(f.team,{budget:0})
  f.save(f.leader,{costLimit:.01})
  assert.match((await f.api()).reason,/费用预算/)
})

test('answer effort stays with the active provider and native effort edits survive auto mode',async t=>{
  const f=setup(t),mode=mode=>f.api({mode},'groupAnswerMode')
  const picked={...other,reasoningEffort:'medium'}
  f.main.model.select(picked)
  assert.equal((await mode('fast')).effort,'minimal')
  assert.deepEqual(f.main.model.current(),{...other,reasoningEffort:'minimal'})
  assert.equal((await mode('deep')).effort,'xhigh')
  await mode('auto')
  assert.deepEqual(f.main.model.current(),picked)
  await mode('fast')
  f.main.model.select({...other,reasoningEffort:'xhigh'})
  await mode('auto')
  assert.equal(f.main.model.current().reasoningEffort,'xhigh')
  await mode('fast')
  await f.select('inherit')
  assert.equal((await f.room.sessionInfo('main')).answerMode.mode,'auto')
  await f.select(other)
  assert.equal((await f.room.sessionInfo('main')).answerMode.mode,'auto')
  assert.deepEqual(profileModel(f.db.snapshot(f.team).agents.find(m=>m.id===f.leader)),original)
})

test('a worker retains its own model and a later native change receives the original summary',async t=>{
  const f=setup(t)
  f.user('first','核对数字')
  const [run]=await f.send([item('核对')])
  await f.pending(1)
  await f.end('已委派')
  f.main.model.select(other)
  assert.equal(f.calls[0].member.model,worker.model)
  assert.equal(f.calls[0].member.provider,worker.provider)
  await f.deliver(run,'核对为 17')
  assert.equal(f.notices.length,1)
  assert.equal(parse(f.notices[0]).results[0].result,'核对为 17')
  assert.equal((await f.step(other,f.main,[f.notices[0]])).kind,'enter')
  assert.match(f.guard('write'),/回执/)
  await f.end('核对完成')
  assert.equal(f.state(run).state,'done')
})

test('restart preserves a recorded override, leader changes reset cold roots and charge the issuing leader',async t=>{
  const f=setup(t)
  f.main.model.select(other)
  await f.restart()
  f.room.workspace.syncLeader(f.main)
  assert.deepEqual(f.main.model.current(),other)
  f.save(f.leader,{name:'主管'})
  assert.deepEqual(f.main.model.current(),other)
  f.ctx.agents.delete('main')
  f.save(f.team,{leader:f.a})
  f.save(f.team,{leader:f.leader})
  f.ctx.agents.set('main',f.main)
  f.room.workspace.syncLeader(f.main)
  assert.deepEqual(f.main.model.current(),original)
  f.main.model.select(other)
  installPolicy(f.ctx,f.db,f.flow.health)
  f.main.status='running'
  assert.equal((await f.step()).kind,'enter')
  f.save(f.team,{leader:f.a})
  assert.deepEqual(f.main.model.current(),worker)
  assert.match(f.guard('write'),/下一轮/)
  f.settle(other)
  assert.equal(f.db.get('SELECT agent FROM meter').agent,f.leader)
})

test('a prior native selection survives upgrade but global defaults and seed history do not',async t=>{
  const f=setup(t),{main,db,room}=f
  const migrate=()=>{
    db.sql('DELETE FROM group_model_state')
    room.workspace.syncLeader(main)
  }
  main.model.select(other)
  migrate()
  assert.deepEqual(main.model.current(),other)
  f.events.length=0
  migrate()
  assert.deepEqual(main.model.current(),original)
  main.model.select(other)
  main.session.inheritedEventCount=f.events.length
  main.session.snapshotEvents=(offset=0)=>f.events.slice(offset)
  migrate()
  assert.deepEqual(main.model.current(),original)
})

// Optional integration with the actual host model fold, without a network,
// account, transport or modifications to the installed DSH packages.
if(process.env.DSH_BIN)test('DSH pending and lastUsed projections retain the exact next route across restore',async t=>{
  const entry=resolve(dirname(process.env.DSH_BIN),'../../dsh-agent/lib/index.js')
  const {AgentModel,modelSelectionProjectionDefinition:fold}=await import(pathToFileURL(entry))
  const f=setup(t),{main,room}=f
  let state=fold.init()
  main.session.append=(type,data)=>{
    f.log(type,data)
    state=fold.apply(state,f.events.at(-1))
    if(type==='model/selection')rememberModel(f.db,main.session,data)
  }
  const create=()=>new AgentModel(()=>state,main.session,worker)
  main.model=create()
  main.model.select(original)
  await f.select(other)
  main.session.append('request/header',{header:{config:original}})
  assert.deepEqual(main.model.current(),other)
  main.session.append('request/header',{header:{config:{...other,reasoningEffort:'medium'},adapterDefaults:{reasoningEffort:true}}})
  assert.equal(state.pending,null)
  main.model=create()
  room.workspace.syncLeader(main)
  assert.deepEqual(main.model.current(),other)
  assert.equal((await f.step()).kind,'enter')
})
