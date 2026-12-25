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
import {installAcceptance,acceptanceGuide} from '../plugin/acceptance-agent.js'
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
