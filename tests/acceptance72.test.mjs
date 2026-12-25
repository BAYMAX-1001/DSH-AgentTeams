import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture,item} from './dispatch-fixture.mjs'
import {agentPresetId} from '../plugin/presets.js'
import {BrowserChecks} from '../plugin/browser-check.js'
import {installAcceptance,acceptanceLibrary} from '../plugin/acceptance-agent.js'
import {browserNotes} from '../plugin/workspace-knowledge.js'
import {veto} from '../plugin/policy.js'

async function setup(t){
  const f=fixture(t),room=f.room
  const update=patch=>f.db.save({...f.db.profiles().find(a=>a.id===f.a),...patch},f.models)
  update({acceptance:true,policy:'read'})
  f.db.base=join(f.path,'artifacts')
  mkdirSync(f.db.base)
  writeFileSync(join(f.path,'index.html'),"<script>fetch('/api/orders')</script>")
  writeFileSync(join(f.path,'server.js'),"app.get('/api/orders',list)")
  const executions=[]
  const service=new BrowserChecks(room,async(config,emit)=>{
    executions.push(config)
    for(const {root} of config.suite)for(const key of ['api-list','open']){
      emit({key,root,layer:key==='open'?'UI':'API',label:key,ok:true,requests:[{method:'GET',path:root,status:200}]})
    }
    return {failure:'',remaining:[],uncertain:false}
  })
  service.ready=async()=>true
  t.after(()=>service.close())
  installAcceptance(room,service)
  const r=room.group.current('main')
  const identity={session:r.session,team:r.team,bindingId:r.bindingId}
  const call=(op,p={})=>service.handle({...identity,op,...p})
  const models=[]
  f.ctx.llm={async *stream(input){
    models.push(input.model)
    const args=JSON.parse(input.messages[0].content[0].text.split('\n').at(-1))
    yield {type:'text-delta',text:JSON.stringify({cases:args.candidates.map(c=>({id:c.id,title:c.label}))})}
    yield {type:'finish',reason:{kind:'stop'}}
  }}
  const generate=async(tester=f.a)=>{
    const {id}=await call('generate',{tester,repo:'work'})
    await Promise.all([...service.generations.jobs.values()].map(j=>j.done))
    return call('generation',{id})
  }
  const approve=async({plan,id},tester=f.a)=>{
    const prior=await call('status')
    return call('save',{id,config:{...prior.config,tester,url:'http://localhost:4179/',auto:false},hash:plan.hash,
      version:prior.version,locationVersion:prior.locationVersion,confirmed:true})
  }
  const worker=async(name='甲')=>{
    f.user('ask-'+name,'请验收项目')
    const [row]=await f.send([item('执行已授权验收',name)])
    await f.pending(1)
    const {branch,task,member,request,signal}=f.calls[0]
    const session={id:branch,header:{id:branch,origin:'side',parentSession:'main',agentPreset:agentPresetId(member.id)},
      snapshotEvents:()=>[{type:'user/message',data:{source:{kind:'user',rpcId:request},content:[]}}]}
    const tools=new Map(),agent={session,ctx:{tools:{register(tool){tools.set(tool.name,tool);return ()=>tools.delete(tool.name)}}}}
    const dispose=room.group.install(agent,{task,request,signal})
    t.after(dispose)
    const tool=tools.get('group_acceptance')
    const ask=async(op,extra={})=>JSON.parse(await tool.execute({op,...extra},{agent,signal}))
    return {agent,ask,row,tool}
  }
  return {f,room,r,identity,generate,approve,worker,update,executions,call,models}
}

test('a tester can request project materials in chat but cannot supply a target or grant approval',async t=>{
  const key=Symbol.for('dsh.browser.acceptance.v1'),before=globalThis[key]
  globalThis[key]={ready:()=>true,run(){assert.fail('no execution')}}
  t.after(()=>{if(before)globalThis[key]=before;else delete globalThis[key]})
  const {worker,room,r,call,executions}=await setup(t)
  const {ask}=await worker()
  assert.equal((await ask('ask',{url:'https://example.invalid/',confirmed:true})).awaitingProject,true)
  const proposal=room.browser.proposals.get(JSON.stringify([r.session,r.bindingId]))
  assert.equal(proposal.requested,true)
  assert.equal(proposal.sites.length,0)
  assert.equal((await ask('ask')).awaitingProject,true)
  await assert.rejects(ask('run'),/尚未确认/)
  await call('dismissProject',{id:proposal.id})
  assert.equal((await ask('status')).approved,false)
  assert.deepEqual(executions,[])
})

test('a designated tester uses its own model and can run exactly once under the approved plan, with linked evidence',async t=>{
  const {f,room,r,identity,generate,approve,worker,executions,models}=await setup(t)
  const generation=await generate()
  assert.ok(generation.plan,generation.error)
  assert.equal(generation.plan.ai.tester,f.a)
  assert.equal(models[0],'甲')
  const {agent,ask,row}=await worker()
  assert.deepEqual((await ask('history')).reports,[])
  assert.equal((await ask('status')).approved,false)
  await assert.rejects(ask('run'),/确认用例/)
  const {version}=await approve(generation)
  assert.ok((await ask('cases')).total>=2)
  assert.equal((await ask('status')).version,version)
  assert.ok(!f.hooks.guard({agent,name:'group_acceptance',arguments:{op:'status'}}))
  await assert.rejects(ask('run',{version:'old'}),/授权已变化/)
  const result=await ask('run',{version,url:'https://example.invalid/'})
  assert.equal(result.last.status,'通过',result.last.note)
  assert.deepEqual(result.coverage.map(x=>[x.layer,x.verified]),[['API',1],['UI',1]])
  assert.equal(result.steps,2)
  assert.equal(result.cleanup,'已核实无遗留')
  assert.equal(result.screenshots,0)
  assert.equal(executions[0].url,'http://localhost:4179/')
  assert.equal((await ask('run',{version})).assignment,result.assignment)
  assert.equal((await ask('result')).last.id,result.assignment)
  assert.equal(executions.length,1)
  const reports=await acceptanceLibrary(room,{...identity,run:row.run})
  assert.equal(reports.items[0].id,result.assignment)
  const history=await ask('history')
  assert.equal(history.reports[0].id,result.assignment)
  assert.equal(history.reports[0].status,'通过')
  assert.equal(history.reports[0].version,undefined)
  assert.equal(executions.length,1)
  assert.equal((await acceptanceLibrary(room,{...identity,run:'other'})).items.length,0)
  assert.equal((await acceptanceLibrary(room,{...identity,session:'other',bindingId:room.group.current('other').bindingId})).items.length,0)
  assert.ok(browserNotes(f.db,r).some(n=>n.text.includes(result.assignment)&&n.text.includes('通过')))
  await f.deliver(row,'已核对报告')
  await assert.rejects(ask('run',{version}))
})

test('ordinary workers and dialogue-only profiles have no acceptance capability',async t=>{
  const {worker,f,generate}=await setup(t)
  const {row,tool}=await worker('乙')
  assert.equal(tool,undefined)
  assert.match(veto({enabled:true,policy:'inherit'},'group_acceptance',{}),/未授予/)
  assert.match(veto({enabled:true,acceptance:true,policy:'none'},'group_acceptance',{}),/仅允许/)
  assert.match((await generate(f.b)).error,/未获授权/)
  await f.deliver(row,'未获授权')
})

test('a reassigned member cannot reuse approval or launch after the profile changes',async t=>{
  const {generate,approve,update,call,executions,f}=await setup(t)
  const generation=await generate()
  await assert.rejects(approve(generation,f.b),/未获授权/)
  const {version}=await approve(generation)
  update({role:'新任务'})
  await assert.rejects(call('run',{version}),/测试智能体/)
  await assert.rejects(approve(generation),/测试智能体/)
  update({acceptance:false})
  assert.equal(f.db.snapshot(f.team).agents.find(a=>a.id===f.a).acceptance,undefined)
  assert.equal(executions.length,0)
})
