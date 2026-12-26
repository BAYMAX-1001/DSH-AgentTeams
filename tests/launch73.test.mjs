import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createServer} from 'node:http'
import {setTimeout as delay} from 'node:timers/promises'
import {siteReady} from '../plugin/acceptance-services.js'
import {discoverProject} from '../plugin/acceptance-discovery.js'
import {homeKey} from '../plugin/workspace-knowledge.js'
import {fixture} from './dispatch-fixture.mjs'
import {BrowserChecks} from '../plugin/browser-check.js'
import {installAcceptance,acceptanceGuide,acceptanceLibrary} from '../plugin/acceptance-agent.js'
import {requestAcceptance} from '../plugin/acceptance-mention.js'
import {acceptanceSettings} from '../plugin/acceptance-settings.js'
import {qaProgress} from '../plugin/acceptance-progress.js'
import {agentPresetId} from '../plugin/presets.js'
import {draftFor} from '../plugin/acceptance-launch.js'
import {workspaceResources} from '../plugin/workspace-resources.js'

const key=Symbol.for('dsh.browser.acceptance.v1')
async function setup(t){
  const web=createServer((req,res)=>res.end('ok'))
  await new Promise(resolve=>web.listen(0,'127.0.0.1',resolve))
  const url='http://127.0.0.1:'+web.address().port+'/'
  t.after(()=>web.close())
  const before=globalThis[key]
  globalThis[key]={run(){throw Error('no unapproved run')},ready:()=>true}
  t.after(()=>{if(before)globalThis[key]=before;else delete globalThis[key]})
  const f=fixture(t),room=f.room
  const update=(id,patch)=>f.db.save({...f.db.profiles().find(a=>a.id===id),...patch},f.models)
  update(f.a,{acceptance:true,policy:'read'})
  f.db.base=join(f.path,'artifacts')
  mkdirSync(f.db.base)
  writeFileSync(join(f.path,'server.js'),"app.get('/api/orders',list)")
  writeFileSync(join(f.path,'index.html'),"<script>fetch('/api/orders')</script>")
  writeFileSync(join(f.path,'design.md'),'功能设计 GET /api/orders')
  const service=new BrowserChecks(room,async()=>assert.fail('No execution before confirmation'))
  t.after(()=>service.close())
  installAcceptance(room,service)
  const r=room.group.current('main')
  const who={session:r.session,team:r.team,bindingId:r.bindingId}
  const call=(op,params)=>service.handle({...who,op,...params})
  const launch=async v=>call('launch',{revision:(v||await call('readiness')).revision,requestId:'qa-test'})
  const setEnvironment=async url=>{
    const config=await workspaceResources(room,{...who,op:'status'})
    await workspaceResources(room,{...who,op:'save',...config,confirmed:true,environments:[{id:'local',url}]})
  }
  f.ctx.llm={async *stream(input){
    const args=JSON.parse(input.messages[0].content[0].text.split('\n').at(-1))
    yield {type:'text-delta',text:JSON.stringify({cases:args.candidates.map(c=>({id:c.id,title:c.label}))})}
    yield {type:'finish',reason:{kind:'stop'}}
  }}
  return {f,room,service,r,call,update,launch,setEnvironment,url}
}
function mention(ctx,actor,text,intent){
  const {f,room,r}=ctx
  const target=f.db.snapshot(r.team).agents.find(a=>a.id===actor)
  return requestAcceptance(room,r,target,text,{}, {commandId:'ui-'+intent,attachments:[]},intent)
}
for(const manual of [true,false])test('document request can run offline, preserves chosen tester and never grants execution, review='+manual, async t=>{
  const ctx=await setup(t)
  const {f,room,update,call,r,service}=ctx
  update(f.b,{acceptance:true,policy:'read'})
  delete globalThis[key]
  const who={session:r.session,bindingId:r.bindingId,team:r.team}
  await acceptanceSettings(room,{...who,op:'save',version:'',patch:{autoPlan:false,reviewCases:manual}})
  const result=await mention(ctx,f.b,'请生成订单查询的测试用例','cases')
  const card=await call('discovery',{id:result.qaId})
  assert.equal(card.requirement,'请生成订单查询的测试用例')
  assert.equal(card.intent,'cases')
  assert.equal(card.settings.reviewCases,manual)
  assert.equal(card.name,result.name)
  assert.equal(card.prior,undefined)
  const args={id:result.qaId,requirement:card.requirement,confirmed:true,reviewCases:manual}
  await assert.rejects(call('chooseProject',{...args,services:['invalid']}),/不会启动/)
  await call('chooseProject',args)
  const job=draftFor(service,r)
  await job.done
  assert.ok(job.plan,job.state.error)
  assert.equal(job.plan.ai.tester,f.b)
  const finish={id:job.id,hash:job.plan.hash,confirmed:true}
  if(manual){
    assert.equal(qaProgress(service,r).anchor,result.qaAnchor)
    assert.equal(qaProgress(service,r).plan,false)
    await assert.rejects(call('acceptDraft',finish),/没有执行授权/)
    await call('finishCases',finish)
  }else await job.dispatched
  assert.equal(qaProgress(service,r).phase,'complete',job.launch.autoError)
  assert.equal((await call('status')).version,'')
  assert.equal(f.calls.length,0)
  assert.equal(service.jobs.size,0)
  const list=await acceptanceLibrary(room,who)
  assert.equal(list.items[0].documentOnly,true)
  assert.equal(list.items[0].tester,f.b)
  assert.match((await call('report',{id:job.id,name:'cases.md'})).text,/本次验收用例/)
  assert.match((await call('report',{id:job.id,name:'design.md'})).text,/交付设计说明/)
  await assert.rejects(call('report',{id:job.id,name:'report.html'}))
  await assert.rejects(call('finishCases',finish))
})
test('a tester mention freezes the target, supports feedback and queues exactly one execution after approval',async t=>{
  const ctx=await setup(t)
  const {f,update,call,r,service,url}=ctx
  update(f.b,{acceptance:true,policy:'read'})
  const request=()=>mention(ctx,f.b,'请测试订单列表','run')
  const [a,b]=await Promise.all([request(),request()])
  assert.equal(a.qaId,b.qaId)
  const card=await call('discovery',{id:a.qaId})
  await call('chooseProject',{id:a.qaId,url,requirement:card.requirement,confirmed:true})
  const job=draftFor(service,r)
  await job.done
  assert.ok(job.plan,job.state.error)
  assert.equal(f.calls.length,0)
  assert.equal(job.plan.ai.tester,f.b)
  const finish={id:job.id,hash:job.plan.hash,confirmed:true}
  await assert.rejects(call('finishCases',finish))
  await call('acceptDraft',finish)
  await f.pending(1)
  assert.equal(f.calls[0].member.id,f.b)
  assert.equal(f.calls.length,1)
  assert.equal(qaProgress(service,r).anchor,a.qaAnchor)
  assert.equal(qaProgress(service,r).stage,'execute')
})
test('confirmed @ receipt keeps the selected file roles and final scope, without a second assignment or private payloads',async t=>{
  const ctx=await setup(t)
  const {f,call,r,service}=ctx
  const card=await mention(ctx,f.a,'请生成订单用例','cases')
  const lookup={anchor:card.qaAnchor,tester:f.a}
  assert.deepEqual(await call('submission',lookup),{})
  const {id}=await call('refreshProject',{id:card.qaId})
  const {options}=await call('discovery',{id})
  const file=options.find(item=>item.name==='design.md')
  const data=Buffer.from('GET /api/orders\nPRIVATE_DOCUMENT_CONTENT').toString('base64')
  const args={id,confirmed:true,materials:[file.id],testIds:[file.id],requirement:'跨页订单查询',
    uploads:[{name:'需求.md',kind:'design',data},{name:'历史用例.csv',kind:'tests',data}],brief:'本轮设计内容'}
  await call('chooseProject',args)
  const job=draftFor(service,r)
  const sent=await call('submission',lookup)
  assert.equal(sent.progress.id,job.id)
  assert.equal(sent.submission.requirement,args.requirement)
  assert.equal(sent.progress.materials,4)
  assert.doesNotMatch(JSON.stringify(sent),/PRIVATE_DOCUMENT_CONTENT|本轮设计内容|R0VUIC9hcGk|[A-Za-z]:\\\\/)
  assert.doesNotMatch(JSON.stringify(qaProgress(service,r)),/历史用例|需求.md/)
  assert.deepEqual(await call('submission',{...lookup,tester:f.b}),{})
  assert.deepEqual(await call('submission',{...lookup,anchor:'c:another'}),{})
  await assert.rejects(call('submission',{...lookup,bindingId:'other'}),/当前团队主会话/)
  await job.done
  assert.ok(job.plan,job.state.error)
  const labels=rows=>rows.map(x=>[x.kind,x.source,x.name].join('|')).sort()
  assert.deepEqual(labels(sent.submission.files),labels(job.plan.ai.meta))
  await call('finishCases',{id:job.id,hash:job.plan.hash,confirmed:true})
  const saved=await call('submission',lookup)
  assert.deepEqual(saved.submission,sent.submission)
  assert.equal(saved.progress.phase,'complete')
  assert.equal(f.calls.length,0)
})
test('a capability revoked while selecting materials never falls back to another tester',async t=>{
  const ctx=await setup(t)
  const {f,update,call,url}=ctx
  update(f.b,{acceptance:true,policy:'read'})
  const a=await mention(ctx,f.b,'测试一下订单列表','run')
  update(f.b,{acceptance:false})
  await assert.rejects(call('chooseProject',{id:a.qaId,url,confirmed:true}),/测试工程师|验收权限/)
  assert.equal(f.calls.length,0)
})
test('a confirmed @ retest hands the tester only failed modules, without relearning or widening the scope',async t=>{
  const ctx=await setup(t)
  const {f,call,r,room,url,service}=ctx
  await acceptanceSettings(room,{session:r.session,bindingId:r.bindingId,team:r.team,op:'save',version:'',patch:{autoLearn:false}})
  writeFileSync(join(f.path,'server.js'),"app.get('/api/orders',list);app.get('/api/bills',list)")
  writeFileSync(join(f.path,'index.html'),"<script>fetch('/api/orders');fetch('/api/bills')</script>")
  const first=await call('generate',{tester:f.a,repo:r.workspaceId})
  await Promise.all([...service.generations.jobs.values()].map(job=>job.done))
  const {plan}=await call('generation',{id:first.id})
  const prior=await call('status')
  const {version}=await call('save',{confirmed:true,id:first.id,hash:plan.hash,version:prior.version,locationVersion:prior.locationVersion,
    config:{...prior.config,tester:f.a,url,auto:false,autoLearn:false,profile:{access:'read'}}})
  const calls=[]
  service.execute=async(config,emit)=>{
    calls.push(config.suite.map(x=>x.root))
    for(const {root} of config.suite)for(const key of ['api-list','open']){
      const ok=!(calls.length===1&&root==='/api/orders'&&key==='open')
      emit({root,key,layer:key==='open'?'UI':'API',label:key,ok,error:ok?'':'控件未找到',requests:[{method:'GET',path:root,status:200}]})
      if(!ok)return {failure:'open',remaining:[],uncertain:false}
    }
    return {failure:'',remaining:[],uncertain:false}
  }
  await call('run',{version})
  await Promise.all([...service.jobs.values()].map(job=>job.done))
  const failed=(await call('status')).history[0]
  assert.deepEqual(failed.retryRoots,['/api/orders'])
  const card=await mention(ctx,f.a,'重新测试刚才失败的用例','rerun')
  const {prior:approved}=await call('discovery',{id:card.qaId})
  assert.equal(approved.retry.id,failed.id)
  const choose={id:card.qaId,confirmed:true,reuse:true,hash:plan.hash}
  await assert.rejects(call('chooseProject',{...choose,retryId:'foreign'}),/可复测/)
  await call('chooseProject',{...choose,retryId:approved.retry.id})
  const receipt=await call('submission',{anchor:card.qaAnchor,tester:f.a})
  assert.equal(receipt.progress.reuse,true)
  assert.deepEqual(receipt.submission.files,approved.materials)
  await f.pending(1)
  const {branch,task,member,request,signal}=f.calls[0]
  const session={id:branch,header:{id:branch,origin:'side',parentSession:'main',agentPreset:agentPresetId(member.id)},
    snapshotEvents:()=>[{type:'user/message',data:{source:{kind:'user',rpcId:request},content:[]}}]}
  const tools=new Map(),agent={session,ctx:{tools:{register(tool){tools.set(tool.name,tool);return ()=>tools.delete(tool.name)}}}}
  t.after(room.group.install(agent,{task,request,signal}))
  const tool=tools.get('group_acceptance')
  const result=JSON.parse(await tool.execute({op:'run',version,root:'/api/bills'},{agent,signal}))
  assert.equal(result.retryOf,failed.id)
  assert.equal(result.last.status,'通过',result.last.note)
  assert.deepEqual(calls,[['/api/bills','/api/orders'],['/api/orders']])
  assert.equal(f.db.get('SELECT count(*) n FROM browser_reviews').n,0)
  assert.equal(f.db.get('SELECT count(*) n FROM browser_controls').n,0)
})
test('checklist gates disabled members and missing assistant at click time without trusting client state',async t=>{
  const {call,update,launch,f}=await setup(t)
  const v=await call('readiness')
  assert.ok(v.ready,JSON.stringify(v.items))
  assert.equal(v.target.id,f.a)
  assert.equal(v.action,'inspect')
  delete globalThis[key]
  await assert.rejects(launch(v),/启动条件/)
  assert.equal((await call('readiness')).items.find(i=>i.name==='浏览器助手').level,'block')
  update(f.a,{acceptance:false})
  assert.equal((await call('readiness')).items.find(i=>i.name==='测试成员').level,'block')
  assert.equal(f.calls.length,0)
})
test('one click posts to the original chat and prepares an isolated session draft, explicit review then dispatches execution',async t=>{
  const {f,call,r,launch,setEnvironment,service,url}=await setup(t)
  await setEnvironment(url)
  const v=await call('readiness')
  assert.equal(v.action,'prepare')
  const card=await launch(v)
  assert.equal(card.action,'choose')
  assert.equal(f.calls.length,0)
  assert.equal(draftFor(service,r),undefined)
  const selected=(await call('discovery',card)).options.find(x=>x.name==='design.md')
  const first=await call('chooseProject',{id:card.id,url,confirmed:true,materials:[selected.id]})
  await f.pending(1)
  assert.equal(f.calls[0].member.id,f.a)
  assert.equal(f.calls[0].task.parentSession,'main')
  assert.ok(acceptanceGuide.includes('测试工程师验收手册'))
  assert.ok(JSON.stringify(f.calls[0].prompt).includes('接口检查先读列表'))
  await assert.rejects(launch(v),/启动条件/)
  const draft=draftFor(service,r)
  await draft.done
  const preview=await call('generation',{id:draft.id})
  assert.ok(preview.plan,preview.error)
  assert.ok(preview.plan.design.docs.some(x=>x.path.includes('design.md')))
  assert.equal(preview.proposal.url,url)
  assert.equal((await call('status')).version,'')
  const input={id:draft.id,hash:preview.plan.hash}
  await assert.rejects(call('acceptDraft',input),/预览/)
  await assert.rejects(call('acceptDraft',{...input,session:'other',confirmed:true}),/团队主会话|预览/)
  f.calls[0].output.resolve('请核对草案')
  const task=await call('acceptDraft',{...input,confirmed:true,url:'https://example.invalid/'})
  await f.pending(2)
  assert.notEqual(task.run,first.run)
  const st=await call('status')
  assert.equal(st.config.url,preview.proposal.url)
  assert.equal(st.config.tester,f.a)
  assert.equal(st.config.auto,false)
  assert.equal(st.running,undefined)
  assert.equal(draftFor(service,r),undefined)
  await assert.rejects(call('acceptDraft',{...input,confirmed:true}),/预览/)
  assert.equal((await call('readiness')).action,'execute')
})
async function reviewFixture(t){
  const ctx=await setup(t)
  const {launch,call,f,r,url,service}=ctx
  const card=await launch()
  const design=(await call('discovery',card)).options.find(x=>x.name==='design.md')
  const uploads=[{kind:'tests',name:'checks.md',data:Buffer.from('核对订单字段').toString('base64')}]
  await call('chooseProject',{id:card.id,url,confirmed:true,uploads,materials:[design.id],requirement:'检查订单',brief:'本次设计稿'})
  await f.pending(1)
  const job=draftFor(service,r)
  await job.done
  assert.ok(job.plan,job.state.error)
  const read=()=>call('generation',{id:job.id})
  const base={id:job.id,hash:job.plan.hash},original=job.plan
  return {...ctx,base,read,original,job}
}
test('owner feedback uses the original project and suite, waits for a new confirmation and can restore the last version',async t=>{
  const {call,f,job,read,original,base,url}=await reviewFixture(t)
  const inputs=[]
  f.ctx.llm.stream=async function*(input){
    const args=JSON.parse(input.messages[0].content[0].text.split('\n').at(-1))
    inputs.push(args)
    yield {type:'text-delta',text:JSON.stringify({cases:args.candidates.map((c,i)=>({id:c.id,title:i?c.label:'校验订单列表'})),
      manual:[{title:'跨页核对',steps:['比较两页的编号'],expected:'没有重复订单'}]})}
    yield {type:'finish',reason:{kind:'stop'}}
  }
  const focus=original.design.cases[0].id
  await call('reviseDraft',{...base,focus,feedback:'增加跨页核对\npassword=example123',url:'https://example.invalid/',tester:'other',reviewCases:false})
  await job.done
  const revised=await read()
  assert.ok(revised.review,revised.revisionError?.message)
  assert.equal(inputs[0].review.focus.id,focus)
  assert.ok(inputs[0].review.previous.some(c=>c.priorId===focus))
  assert.match(inputs[0].review.feedback,/增加跨页核对/)
  assert.doesNotMatch(JSON.stringify(inputs),/example123/)
  assert.match(JSON.stringify(inputs),/核对订单字段/)
  assert.match(JSON.stringify(inputs),/本次设计稿/)
  assert.equal(revised.proposal.url,url)
  assert.equal(revised.proposal.automatic,false)
  assert.notEqual(revised.plan.hash,base.hash)
  assert.deepEqual(revised.review.diff.added,['M-1'])
  assert.ok(revised.review.diff.changed.some(row=>row.from===focus))
  assert.doesNotMatch(revised.review.markdown,/跨页核对/)
  assert.match(revised.cases,/跨页核对/)
  await assert.rejects(call('acceptDraft',{...base,confirmed:true}),/草案已变化/)
  await assert.rejects(call('restoreDraft',base),/草案已变化/)
  assert.equal((await call('status')).version,'')
  await call('restoreDraft',{...base,hash:revised.plan.hash})
  assert.deepEqual((await read()).plan,original)
  assert.equal(f.calls.length,1)
  await call('reviseDraft',{...base,feedback:'增加跨页核对'})
  await job.done
  f.calls[0].output.resolve('请核对草案')
  await call('acceptDraft',{...base,hash:job.plan.hash,confirmed:true})
  await f.pending(2)
  assert.equal((await call('approved')).plan.hash,job.plan.hash)
})
test('failed and unchanged feedback keeps the original draft and never reinterprets the feedback as permission',async t=>{
  const {call,f,read,job,base,original}=await reviewFixture(t)
  for(const args of [{feedback:' '},{feedback:'检查',focus:'M-9000'},{feedback:'调整',hash:'obsolete'},{feedback:'检查',session:'other'}])
    await assert.rejects(call('reviseDraft',{...base,...args}))
  await call('reviseDraft',{...base,feedback:'补充边界'})
  await job.done
  assert.match((await read()).revisionError.message,/未改动/)
  f.ctx.llm.stream=async function*(){throw Error('failed')}
  await call('reviseDraft',{...base,feedback:'补充跨页边界'})
  await job.done
  assert.equal((await read()).revisionError.feedback,'补充跨页边界')
  assert.equal(job.plan,original)
  writeFileSync(join(f.path,'design.md'),'新设计文档')
  await call('reviseDraft',{...base,feedback:'核对'})
  await job.done
  assert.match((await read()).revisionError.message,/变更|变化|失效/)
  assert.equal(job.plan,original)
  assert.equal((await call('status')).version,'')
  assert.equal(f.calls.length,1)
})
test('a pending revision blocks both stale approval and concurrent submissions, cancellation cannot resurrect the draft',async t=>{
  const {call,job,f,base,read,r,service}=await reviewFixture(t)
  let release,entered
  const wait=new Promise(resolve=>{release=resolve})
  const start=new Promise(resolve=>{entered=resolve})
  f.ctx.llm.stream=async function*(){entered();await wait;yield {type:'text-delta',text:'{}'}}
  await call('reviseDraft',{...base,feedback:'增加边界用例'})
  await start
  try{
    assert.equal((await read()).revising,true)
    await assert.rejects(call('reviseDraft',{...base,feedback:'第二条'}),/正在按意见修订/)
    await assert.rejects(call('acceptDraft',{...base,confirmed:true}),/正在按意见修订/)
    await call('dismissDraft',base)
  }finally{release()}
  await job.done
  assert.equal(draftFor(service,r),undefined)
  assert.equal((await call('status')).version,'')
})
test('a changed project cannot inherit approval and only its originating session can dismiss a draft',async t=>{
  const {call,r,launch,setEnvironment,service,url}=await setup(t)
  await setEnvironment(url)
  const {id}=await launch()
  await call('chooseProject',{id,confirmed:true,url})
  const job=draftFor(service,r)
  await job.done
  assert.ok(job.plan,job.state.error)
  await setEnvironment('http://localhost:4141/')
  await assert.rejects(call('acceptDraft',{id:job.id,hash:job.plan.hash,confirmed:true}),/变化/)
  await call('dismissDraft',{id:job.id})
  assert.equal(draftFor(service,r),undefined)
  assert.equal((await call('status')).version,'')
})

test('approved reruns require an explicit choice, preserve the read boundary and suppress repeated clicks',async t=>{
  const {f,r,call,launch,service,url}=await setup(t)
  const prior=await call('status')
  const {id}=await call('generate',{tester:f.a,repo:r.workspaceId})
  await Promise.all([...service.generations.jobs.values()].map(j=>j.done))
  const {plan}=await call('generation',{id})
  await call('save',{confirmed:true,id,hash:plan.hash,locationVersion:prior.locationVersion,version:prior.version,
    config:{...prior.config,tester:f.a,auto:false,profile:{access:'read'},url:url}})
  const v=await call('readiness')
  assert.equal(v.action,'execute')
  assert.ok(v.ready)
  const both=await Promise.allSettled([launch(v),launch(v)])
  assert.equal(both.filter(x=>x.status==='fulfilled').length,1)
  const card=both.find(x=>x.status==='fulfilled').value
  assert.equal(card.action,'choose')
  const saved=(await call('discovery',{id:card.id})).prior
  assert.equal(saved.hash,plan.hash)
  assert.equal(f.calls.length,0)
  await assert.rejects(call('chooseProject',{id:card.id,confirmed:true,reuse:true,hash:'old'}),/原用例/)
  await call('chooseProject',{id:card.id,confirmed:true,reuse:true,hash:saved.hash})
  await f.pending(1)
  assert.equal((await call('status')).config.profile.access,'read')
  assert.equal((await call('readiness')).ready,false)
  assert.equal(draftFor(service,r),undefined)
  assert.equal(f.calls[0].member.id,f.a)
  assert.match(JSON.stringify(f.calls[0].prompt),/执行当前主会话已确认的验收/)
})

test('missing site still opens the scoped picker before dispatching a task',async t=>{
  const {f,call,service,r,launch,update}=await setup(t)
  const state=await call('readiness')
  update(f.b,{acceptance:true,policy:'read'})
  update(f.a,{acceptance:false})
  await assert.rejects(launch(state),/条件已变化/)
  const next=await call('readiness')
  assert.equal(next.target.id,f.b)
  const card=await launch(next)
  assert.equal(card.action,'choose')
  assert.equal((await call('discovery',{id:card.id})).sites.length,0)
  assert.equal(f.calls.length,0)
  assert.equal(draftFor(service,r),undefined)
  assert.equal((await call('status')).version,'')
})

async function localApp(f){
  const socket=createServer()
  await new Promise(ok=>socket.listen(0,'127.0.0.1',ok))
  const port=socket.address().port
  await new Promise(ok=>socket.close(ok))
  writeFileSync(join(f.path,'server.js'),"require('node:http').createServer((req,res)=>res.end('orders')).listen("+port+",'127.0.0.1')")
  writeFileSync(join(f.path,'package.json'),JSON.stringify({scripts:{dev:'node server.js'}}))
  return 'http://127.0.0.1:'+port+'/'
}
test('mixed frontend backend discovery prioritizes UI, treats scripts as data and does not leak secrets',async t=>{
  const {room,r,call,f}=await setup(t)
  for(const dir of ['前端','后端','脚本','私有'])mkdirSync(join(f.path,dir))
  const write=(file,data)=>writeFileSync(join(f.path,file),data)
  write('前端/package.json','{"scripts":{"dev":"vite"}}')
  write('前端/vite.config.ts','export default { server: { port: 5231 } }')
  write('前端/openapi.yaml','openapi: 3.0.0')
  write('后端/pom.xml','<project/>')
  write('后端/application.yml','server:\n  port: 8734\n')
  write('脚本/package.json','{"scripts":{"dev":"node server.js && echo FAKE_PRIVATE_VALUE"}}')
  write('私有/.env','PORT=1234\nTOKEN=FAKE_PRIVATE_VALUE')
  write('compose.yaml','services:\n  app:\n    ports:\n      - "9008:80"')
  const view=await discoverProject(room,r,await call('status'))
  assert.equal(view.sites[0].url,'http://127.0.0.1:5231/')
  assert.equal(view.summary.specs,1)
  assert.ok(view.sites.some(s=>s.url.includes(':8734/')))
  assert.ok(view.sites.some(s=>s.url.includes(':9008/')))
  assert.equal(view.services.filter(s=>s.args.length).length,1)
  assert.doesNotMatch(JSON.stringify(view),/FAKE_PRIVATE_VALUE|1234\//)
  assert.equal(f.calls.length,0)
})
test('a trusted selection cannot override a disabled workspace service permission',async t=>{
  const {call,launch,f,service,r,room}=await setup(t)
  const url=await localApp(f)
  await acceptanceSettings(room,{...r,op:'save',version:'',patch:{allowServices:false}})
  const {id}=await launch()
  const {services}=await call('discovery',{id})
  assert.equal(services[0].canStart,false)
  await assert.rejects(call('chooseProject',{id,url,services:[services[0].id],confirmed:true,trusted:true}),/未允许启动/)
  assert.equal(service.services.size,0)
  assert.equal(f.calls.length,0)
})
test('unconfigured app discovery requires explicit owner consent and stops its own service on dismissal',async t=>{
  const {call,launch,f,service,r}=await setup(t)
  const url=await localApp(f)
  const first=await launch()
  assert.equal(first.action,'choose')
  assert.equal(f.calls.length,0)
  const {id}=first
  const project=await call('discovery',{id})
  assert.equal(project.sites[0].url,url)
  assert.ok(project.services[0].canStart)
  const pick={id,url,services:[project.services[0].id],confirmed:true}
  await assert.rejects(call('chooseProject',pick),/信任/)
  await assert.rejects(call('chooseProject',{...pick,trusted:true,services:['inject']}),/入口/)
  await assert.rejects(call('chooseProject',{...pick,trusted:true,url:'https://example.invalid/'}),/本地端口/)
  await assert.rejects(call('chooseProject',{...pick,trusted:true,materials:['not-in-project']}),/资料已变化/)
  assert.equal(await siteReady(url),false)
  assert.equal((await call('chooseProject',{...pick,trusted:true})).action,'prepare')
  assert.equal(await siteReady(url),true)
  assert.equal(service.services.size,1)
  await assert.rejects(call('chooseProject',pick),/测试成员正在处理上一条指令/)
  const job=draftFor(service,r)
  await job.done
  assert.ok(job.plan,job.state.error)
  assert.equal((await call('status')).homeUrl,'')
  await call('dismissDraft',{id:job.id})
  for(let i=0;i<30&&await siteReady(url);i++)await delay(100)
  assert.equal(await siteReady(url),false)
  assert.equal(service.services.size,0)
})
test('project choice is scoped, rejects changed code and a disabled tester, and is cancellable',async t=>{
  const {call,launch,f,update}=await setup(t)
  const url=await localApp(f)
  const {id}=await launch()
  const {services}=await call('discovery',{id})
  const choice={id,services:[services[0].id],confirmed:true,trusted:true,url}
  await assert.rejects(call('discovery',{id,session:'elsewhere'}))
  writeFileSync(join(f.path,'server.js'),'throw Error("modified")')
  await assert.rejects(call('chooseProject',choice),/入口或代码/)
  update(f.a,{acceptance:false})
  await assert.rejects(call('chooseProject',choice),/开启验收权限/)
  assert.equal((await call('dismissProject',{id})).dismissed,true)
  await assert.rejects(call('discovery',{id}),/过期/)
  assert.equal(f.calls.length,0)
})
test('ambiguous environments offer choices and a custom homepage is saved on approval only',async t=>{
  const {room,call,launch,service,r,url,f}=await setup(t)
  const who={session:r.session,team:r.team,bindingId:r.bindingId}
  await workspaceResources(room,{...who,op:'save',version:'',locationVersion:'',confirmed:true,repos:[],
    environments:[{id:'test',url:'https://example.invalid/'},{id:'local',url:'http://localhost:4455/'}]})
  const {id}=await launch()
  const options=await call('discovery',{id})
  assert.equal(options.sites.length,2)
  await assert.rejects(call('chooseProject',{id,confirmed:true,url:'http://example.invalid/'}),/本机或 HTTPS/)
  await call('chooseProject',{id,confirmed:true,url,requirement:'核对订单'})
  const job=draftFor(service,r)
  await job.done
  await f.pending(1)
  f.calls[0].output.resolve('请核对草案')
  assert.equal(job.launch.config.url,url)
  assert.equal(job.launch.config.requirement,'核对订单')
  assert.ok(job.plan,job.state.error)
  await call('acceptDraft',{id:job.id,confirmed:true,hash:job.plan.hash})
  assert.equal((await call('status')).homeUrl,url)
  assert.equal((await call('readiness')).action,'execute')
})
test('an already occupied port is left alone and cannot be stopped as a managed process',async t=>{
  const {call,launch,f,url,service}=await setup(t)
  writeFileSync(join(f.path,'server.js'),"http.listen("+new URL(url).port+")")
  const {id}=await launch()
  const project=await call('discovery',{id})
  await assert.rejects(call('chooseProject',{id,confirmed:true,url,services:[project.services[0].id],trusted:true}),/已有服务/)
  assert.equal(service.services.size,0)
  assert.equal(await siteReady(url),true)
  await assert.rejects(call('stopServices'))
  assert.equal(await siteReady(url),true)
})
test('manual choices include older delivery versions, isolate knowledge and never edit workspace defaults',async t=>{
  const {call,r,launch,service,url,room,f,setEnvironment}=await setup(t)
  await setEnvironment(url)
  for(const [id,home] of [['订单知识',homeKey(r)],['订单机密','other']]){
    f.db.sql('INSERT INTO group_memory VALUES(?,?,?,?,?,?,?,1,?)',id,r.team,'main','team',null,id,'订单字段说明',Date.now())
    f.db.sql("INSERT INTO group_memory_home VALUES(?,?,0,'notes')",id,home)
  }
  room.group.feed=async()=>[...[1,2].map(n=>({kind:'reply',key:'a:'+n,version:n,run:'run'+n,
    fileVersions:{0:n},media:[{name:'订单设计.md',index:0,bytes:12}]})),{mine:true,text:'验收订单查询'}]
  room.group.media.download=async()=>({name:'订单设计.md',data:Buffer.from('接口设计').toString('base64')})
  const {id}=await launch()
  const card=await call('discovery',{id})
  assert.equal(card.ask,'验收订单查询')
  assert.ok(card.options.some(x=>x.name==='订单知识'))
  assert.ok(!card.options.some(x=>x.name==='订单机密'))
  assert.deepEqual(card.options.filter(x=>x.ordinal).map(x=>x.ordinal),[2,1])
  const resources=()=>workspaceResources(room,{session:r.session,team:r.team,bindingId:r.bindingId,op:'status'})
  assert.equal((await resources()).include.length,0)
  await call('chooseProject',{id,confirmed:true,url,materials:['订单知识']})
  const job=draftFor(service,r)
  await job.done
  assert.ok(job.plan,job.state.error)
  assert.deepEqual((await resources()).include,[])
  assert.ok(job.plan.ai.meta.some(x=>x.id==='订单知识'))
  assert.ok(!job.plan.ai.meta.some(x=>x.name==='订单设计.md'))
})

test('manual choices replace pinned defaults, search beyond 12, upload both roles and detect changed files before approval',async t=>{
  const {call,r,launch,service,url,room,f}=await setup(t)
  for(let i=0;i<30;i++)writeFileSync(join(f.path,'manual'+i+'.md'),'GET /api/orders')
  const who={session:r.session,team:r.team,bindingId:r.bindingId}
  const file=(await workspaceResources(room,{...who,op:'files',repo:r.workspaceId})).files.find(f=>f.name==='design.md')
  await workspaceResources(room,{...who,op:'save',version:'',locationVersion:'',confirmed:true,
    environments:[{id:'local',url}],include:[file],exclude:[],repos:[]})
  const {id}=await launch()
  const card=await call('discovery',{id})
  assert.equal(card.options.find(x=>x.name==='design.md').pinned,true)
  assert.ok(card.options.length>29)
  const item=card.options.at(-1)
  const data=Buffer.from('需求设计 测试用例 GET /api/orders').toString('base64')
  const uploads=[{kind:'design',name:'订单.md',data},{kind:'tests',name:'历史用例.csv',data}]
  await call('chooseProject',{id,confirmed:true,url,materials:[item.id],testIds:[item.id],uploads})
  const job=draftFor(service,r)
  await job.done
  assert.ok(job.plan,job.state.error)
  assert.deepEqual(job.plan.ai.meta.map(x=>[x.name,x.kind]),[['订单.md','design'],['历史用例.csv','tests'],[item.name,'tests']])
  assert.equal((await workspaceResources(room,{...who,op:'status'})).include[0].name,'design.md')
  writeFileSync(join(f.path,item.name),'CHANGED')
  await assert.rejects(call('acceptDraft',{id:job.id,confirmed:true,hash:job.plan.hash}),/变化/)
})

test('choosing a question never silently switches to a newer unrelated message or stale version',async t=>{
  const {call,launch,room,url,f}=await setup(t)
  const rows=[{key:'u:orders',mine:true,text:'订单导出数量'},{key:'u:profile',mine:true,text:'个人信息设置'}]
  room.group.feed=async()=>rows
  const {id}=await launch()
  const card=await call('discovery',{id})
  assert.deepEqual(card.questions.map(q=>q.id),['u:profile','u:orders'])
  rows.push({key:'a:orders',replyTo:'u:orders',text:'按新增的支付条件导出'})
  await assert.rejects(call('chooseProject',{id,url,confirmed:true,questions:['u:orders']}),/新内容/)
  assert.equal(f.calls.length,0)
  const updated=await call('refreshProject',{id})
  const newest=await call('discovery',{id:updated.id})
  assert.equal(newest.questions.find(x=>x.id==='u:orders').count,2)
  await assert.rejects(call('discovery',{id}),/过期/)
})

for(const reviewDocuments of [true,false])for(const reviewCases of [true,false])
test('new request with document review '+reviewDocuments+' and case review '+reviewCases+' only uses its own issue',async t=>{
  const {call,r,launch,service,url,room,f,setEnvironment}=await setup(t)
  await setEnvironment(url)
  room.group.feed=async()=>[
    {key:'u:1',mine:true,text:'订单导出功能'},
    {key:'u:2',mine:true,text:'无关的工时统计'},
    {key:'u:3',mine:true,text:'追加跨页导出',followup:{anchor:'u:1'}},
    {key:'a:2',originKey:'u:2',text:'不相关的其他工时数据'},
    {key:'a:1',replyTo:'u:1',text:'订单导出本次按筛选条件'},
    {key:'m:2',anchor:'u:1',kind:'reply',text:'成员已交付跨页实现'},
    {key:'a:3',originKey:'u:3',text:'追加结果已交付'},
    {key:'u:4',mine:true,text:'已删除的内容',deleted:true}
  ]
  const outputs=[],generate=f.ctx.llm.stream
  f.ctx.llm.stream=async function*(input){
    const text=input.messages[0].content[0].text
    outputs.push(text)
    if(!text.startsWith('AT_QA_DESIGN_V1'))return yield*generate(input)
    yield {type:'text-delta',text:'# 订单设计\n核对订单导出及跨页'}
    yield {type:'finish',reason:{kind:'stop'}}
  }
  const {id}=await launch()
  const card=await call('discovery',{id})
  assert.equal(card.questions.length,2)
  assert.equal(card.recommended,'')
  assert.equal(outputs.length,0)
  const params={id,confirmed:true,url,reviewDocuments,reviewCases,questions:['u:1'],authorizeExecution:!reviewCases}
  await assert.rejects(call('chooseProject',{...params,questions:['u:4']}),/所选问题/)
  if(!reviewCases)await assert.rejects(call('chooseProject',{...params,authorizeExecution:false}),/授权/)
  if(reviewDocuments){
    await call('designDraft',params)
    for(let n=0;n<100&&(await call('designState',{id})).busy;n++)await delay(15)
    const result=await call('designState',{id})
    assert.match(result.text,/订单设计/)
    params.brief=result.text+'\n人工修订的条件'
    assert.equal(draftFor(service,r),undefined)
    assert.equal(f.calls.length,0)
  }
  await call('chooseProject',params)
  const job=draftFor(service,r)
  await job.done
  assert.ok(job.plan,job.state.error)
  assert.ok(outputs[0].includes('追加结果已交付'))
  assert.ok(outputs[0].includes('成员已交付跨页实现'))
  assert.doesNotMatch(outputs.join(' '),/工时|已删除的内容/)
  assert.match(outputs[1],reviewDocuments?/人工修订的条件/:/核对订单导出及跨页/)
  if(reviewCases){
    const state=await call('generation',{id:job.id})
    assert.match(state.design,/核对订单导出及跨页/)
    assert.match(state.cases,/本次验收用例/)
    assert.equal((await call('status')).version,'')
    assert.equal(job.dispatched,undefined)
  }else{
    await job.dispatched
    assert.equal(job.launch.autoError,undefined)
    assert.ok((await call('status')).version)
    await f.pending(1)
    assert.match(JSON.stringify(f.calls[0].prompt),/执行当前主会话已确认的验收/)
  }
})
