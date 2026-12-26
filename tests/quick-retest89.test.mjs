import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture} from './dispatch-fixture.mjs'
import {BrowserChecks} from '../plugin/browser-check.js'
import {installAcceptance} from '../plugin/acceptance-agent.js'
import {acceptanceSettings} from '../plugin/acceptance-settings.js'
import {proposalFor} from '../plugin/acceptance-launch.js'
import {discoverProject} from '../plugin/acceptance-discovery.js'
import {workspaceResources} from '../plugin/workspace-resources.js'
import {agentPresetId} from '../plugin/presets.js'

const phrase='按上次已批准的用例复测'
const bridge=Symbol.for('dsh.browser.acceptance.v1')
async function setup(t,{approved=true,approval=false,leader=false,url='https://example.invalid/'}={}){
  const before=globalThis[bridge]
  globalThis[bridge]={run:()=>assert.fail('unexpected bridge'),ready:()=>true}
  t.after(()=>{if(before)globalThis[bridge]=before;else delete globalThis[bridge]})
  const f=fixture(t,{approval}),{room,db,main}=f
  const update=(id,patch)=>db.save({...db.profiles().find(a=>a.id===id),...patch},f.models)
  const tester=leader?f.leader:f.a
  for(const id of [tester,f.b])update(id,{acceptance:true,policy:'read'})
  db.base=join(f.path,'artifacts')
  mkdirSync(db.base)
  const write=(path,text)=>writeFileSync(join(f.path,path),text)
  write('server.js',"app.get('/api/orders',list)")
  write('index.html',"<script>fetch('/api/orders')</script>")
  write('design.md','功能设计 GET /api/orders')
  const runs=[]
  const browser=new BrowserChecks(room,async(config,emit)=>{
    runs.push(config)
    for(const {root} of config.suite)for(const key of ['api-list','open'])
      emit({root,key,layer:key==='open'?'UI':'API',label:key,ok:true,requests:[{method:'GET',path:root,status:200}]})
    return {failure:'',remaining:[],uncertain:false}
  })
  t.after(()=>browser.close())
  installAcceptance(room,browser)
  const r=room.group.current('main'),who={session:r.session,bindingId:r.bindingId,team:r.team}
  const call=(op,extra={})=>browser.handle({...who,op,...extra})
  const settings=(patch,version='')=>acceptanceSettings(room,{...who,op:'save',version,patch})
  let cmd,n=0
  main.ctx.commands={register:d=>{cmd=d}}
  room.installCommands(main,r.team)
  const send=async(text=phrase,body={},source={kind:'user'})=>{
    const commandId='cmd-'+(++n)
    const result=await cmd.handler({agent:main,commandId,source,attachments:[],signal:new AbortController().signal,
      rawInput:JSON.stringify({target:tester,text,requestId:'request-'+n,...body})})
    assert.equal(result.kind,'success',result.text)
    return JSON.parse(result.text)
  }
  const redeem=(receipt,extra={})=>call('quickRetest',{id:receipt.qaId,token:receipt.qaQuick,anchor:receipt.qaAnchor,
    requestId:receipt.requestId,...extra})
  const run=async(version)=>{
    await f.pending(1)
    const {branch,task,member,request,signal}=f.calls[0]
    const session={id:branch,header:{id:branch,origin:'side',parentSession:'main',agentPreset:agentPresetId(member.id)},
      snapshotEvents:()=>[{type:'user/message',data:{source:{kind:'user',rpcId:request},content:[]}}]}
    const tools=new Map(),agent={session,ctx:{tools:{register(tool){tools.set(tool.name,tool);return ()=>tools.delete(tool.name)}}}}
    t.after(room.group.install(agent,{task,request,signal}))
    const tool=tools.get('group_acceptance')
    return JSON.parse(await tool.execute({op:'run',version},{agent,signal}))
  }
  f.ctx.llm={async *stream(input){
    const args=JSON.parse(input.messages[0].content[0].text.split('\n').at(-1))
    yield {type:'text-delta',text:JSON.stringify({cases:args.candidates.map(c=>({id:c.id,title:c.label}))})}
    yield {type:'finish',reason:{kind:'stop'}}
  }}
  if(approved){
    const initial=await call('status')
    const {options}=await discoverProject(room,r,initial)
    const design=options.find(row=>row.name==='design.md')
    const {id}=await call('generate',{tester,repo:r.workspaceId,selection:[design],requirement:'订单列表'})
    await Promise.all([...browser.generations.jobs.values()].map(job=>job.done))
    const {plan,error}=await call('generation',{id})
    assert.ok(plan,error)
    await call('save',{confirmed:true,id,hash:plan.hash,version:initial.version,locationVersion:initial.locationVersion,
      config:{...initial.config,tester,url,auto:false,requirement:'订单列表',profile:{access:'read'}}})
    await call('cancelGeneration',{id})
  }
  return {f,r,room,browser,call,send,redeem,update,settings,write,run,runs,url,state:await call('status')}
}

test('one live owner receipt queues exactly the previously approved suite and rejects replacement inputs',async t=>{
  const {f,send,redeem,call,state,run,runs,url,browser}=await setup(t)
  const receipt=await send()
  assert.ok(receipt.qaQuick)
  assert.deepEqual(await send(phrase,{requestId:receipt.requestId}),receipt)
  assert.equal(f.calls.length,0)
  const card=await call('discovery',{id:receipt.qaId})
  assert.ok(!JSON.stringify(card).includes(receipt.qaQuick))
  for(const wrong of [{token:'other'},{id:'old'},{anchor:'c:old'},{requestId:'old'},{bindingId:'old'},{session:'other'}])
    await assert.rejects(redeem(receipt,wrong))
  const extra={url:'https://other.invalid/',tester:f.b,services:['anything'],trusted:true,hash:'old',retryId:'old',repairRun:'other'}
  const both=await Promise.allSettled([redeem(receipt,extra),redeem(receipt)])
  assert.equal(both.filter(x=>x.status==='fulfilled').length,1)
  const result=both.find(x=>x.status==='fulfilled').value
  assert.equal(result.action,'execute',result.quickReason)
  await assert.rejects(redeem(receipt))
  const submission=await call('submission',{anchor:receipt.qaAnchor,tester:f.a})
  assert.equal(submission.progress.reuse,true)
  assert.equal(submission.submission.requirement,'订单列表')
  assert.deepEqual(submission.submission.files,card.prior.materials)
  const finished=await run(state.version)
  assert.equal(finished.last.status,'通过',finished.last.note)
  assert.equal(runs.length,1)
  assert.equal(runs[0].url,url)
  assert.equal(runs[0].profile.access,'read')
  assert.equal(browser.services.size,0)
  assert.equal((await call('status')).version,state.version)
  assert.equal(f.calls[0].member.id,f.a)
})

test('near matches, quoted speech, non-user sources and synthetic posts never carry a quick receipt',async t=>{
  const {send,call,f,r,browser}=await setup(t)
  for(const [text,body,source] of [['请再次测试任务列表'],['请'+phrase],[phrase+'。'],[phrase+'，并启动服务'],
      ['复测 “'+phrase+'”'],['重新跑一遍'],[phrase,{approval:true}],[phrase,{target:f.b}],[phrase,{}, {kind:'agent'}]]){
    const row=await send(text,body,source)
    assert.ok(row.qaId,text)
    assert.equal(row.qaQuick,undefined)
    await call('dismissProject',{id:row.qaId})
  }
  const synthetic=await f.room.sessionPost('main',{target:f.a,text:phrase,requestId:'internal',userCommand:true})
  assert.ok(synthetic.run)
  assert.equal(synthetic.qaQuick,undefined)
  assert.equal(proposalFor(browser,r),undefined)
})
test('no original approval returns to project selection and cannot create a grant',async t=>{
  const {call,send,redeem,f}=await setup(t,{approved:false})
  const receipt=await send()
  assert.equal(receipt.qaQuick,undefined)
  const card=await call('discovery',{id:receipt.qaId})
  assert.match(card.quickReason,/没有可复用/)
  await assert.rejects(redeem(receipt))
  assert.equal(f.calls.length,0)
  assert.equal((await call('status')).version,'')
})
test('a leader inbox message cannot carry a scoped tester assignment',async t=>{
  const {send,call,f}=await setup(t,{leader:true})
  const result=await send()
  assert.equal(result.qaQuick,undefined)
  assert.match((await call('discovery',{id:result.qaId})).quickReason,/负责人/)
  assert.equal(f.notices.length,0)
})
test('an expired, refreshed or dismissed receipt cannot be replayed',async t=>{
  const {call,send,redeem,f,r,browser}=await setup(t)
  const expired=await send()
  proposalFor(browser,r).quick.expires=Date.now()-1
  await assert.rejects(redeem(expired),/过期/)
  assert.match((await call('discovery',{id:expired.qaId})).quickReason,/过期/)
  const fresh=await call('refreshProject',{id:expired.qaId})
  await assert.rejects(redeem(expired,{id:fresh.id}))
  await call('dismissProject',{id:fresh.id})
  const dismissed=await send()
  await call('dismissProject',{id:dismissed.qaId})
  await assert.rejects(redeem(dismissed))
  assert.equal(f.calls.length,0)
})
for(const [name,change] of [
  ['selected material',ctx=>ctx.write('design.md','修改接口文档')],
  ['compatible code',ctx=>ctx.write('server.js',"app.get('/api/orders',list) // updated")],
  ['tester',ctx=>ctx.update(ctx.f.a,{acceptance:false})],
  ['approval',ctx=>ctx.call('disable',{version:ctx.state.version})],
  ['target',ctx=>ctx.call('saveLocation',{repo:ctx.r.workspaceId,url:'https://other.invalid/',confirmed:true,locationVersion:ctx.state.locationVersion})],
  ['permissions',async ctx=>{
    const first=await ctx.settings({allowEdit:false})
    await ctx.settings({allowEdit:true},first.version)
  }]
])test('a change to '+name+' between receipt and redemption leaves the picker open',async t=>{
  const ctx=await setup(t)
  const {send,redeem,call,f,r,browser}=ctx
  const receipt=await send()
  assert.ok(receipt.qaQuick)
  await change(ctx)
  const result=await redeem(receipt)
  assert.equal(result.action,'choose')
  assert.ok(result.quickReason)
  assert.equal(proposalFor(browser,r).requested,false)
  assert.equal((await call('discovery',{id:receipt.qaId})).quickReason,result.quickReason)
  await assert.rejects(redeem(receipt))
  assert.equal(f.calls.length,0)
})
test('team approval is still required and no tool can start before approval',async t=>{
  const {f,send,redeem,runs}=await setup(t,{approval:true})
  const result=await redeem(await send())
  assert.equal(result.action,'execute')
  assert.equal(f.db.get('SELECT status FROM threads WHERE run=?',result.run).status,'approval')
  assert.equal(f.calls.length,0)
  assert.equal(runs.length,0)
})
test('the queued assignment cannot move to a replaced project or approval',async t=>{
  const {send,redeem,call,state,run,runs}=await setup(t)
  await redeem(await send())
  const changed=await call('forget',{version:state.version})
  assert.notEqual(state.version,changed.version)
  await assert.rejects(run(changed.version),/复测授权/)
  assert.equal(runs.length,0)
})
test('a code change while the assignment is queued prevents even a compatible execution',async t=>{
  const {send,redeem,write,state,run,runs}=await setup(t)
  assert.equal((await redeem(await send())).action,'execute')
  write('server.js',"app.get('/api/orders',list) // changed after dispatch")
  const result=await run(state.version)
  assert.match(result.last.note,/变化/)
  assert.equal(runs.length,0)
})
test('a missing pinned resource returns to the picker without offering stale reuse',async t=>{
  const {send,call,r,room,write,f}=await setup(t)
  const resource=(op,fields)=>workspaceResources(room,{session:r.session,bindingId:r.bindingId,team:r.team,op,...fields})
  const {files}=await resource('files',{repo:r.workspaceId})
  await resource('save',{...await resource('status'),confirmed:true,include:[files.find(file=>file.name==='design.md')]})
  write('design.md','较新的设计文档版本')
  const result=await send()
  assert.equal(result.qaQuick,undefined)
  const card=await call('discovery',{id:result.qaId})
  assert.match(card.quickReason,/版本变化/)
  assert.equal(card.prior,undefined)
  assert.equal(f.calls.length,0)
})
test('an unavailable local site never starts a service, even if the client sends commands',async t=>{
  const {send,redeem,browser,f}=await setup(t,{url:'http://127.0.0.1:65533/'})
  t.mock.method(globalThis,'fetch',async()=>{throw Error('offline')})
  const result=await redeem(await send(),{services:['malicious'],command:'test',trusted:true})
  assert.equal(result.action,'choose')
  assert.match(result.quickReason,/服务/)
  assert.equal(browser.services.size,0)
  assert.equal(f.calls.length,0)
})
test('an offline browser and a revoked permission do not mint a quick receipt',async t=>{
  const {send,call,f,settings}=await setup(t)
  const original=globalThis[bridge]
  delete globalThis[bridge]
  const blocked=await send()
  assert.equal(blocked.qaQuick,undefined)
  assert.match((await call('discovery',{id:blocked.qaId})).quickReason,/浏览器助手/)
  await call('dismissProject',{id:blocked.qaId})
  globalThis[bridge]=original
  const {version}=await settings({allowReports:false})
  await settings({allowReports:true},version)
  const revoked=await send()
  assert.equal(revoked.qaQuick,undefined)
  assert.match((await call('discovery',{id:revoked.qaId})).quickReason,/权限/)
  assert.equal(f.calls.length,0)
})
