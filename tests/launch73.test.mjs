import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture} from './dispatch-fixture.mjs'
import {BrowserChecks} from '../plugin/browser-check.js'
import {installAcceptance,acceptanceGuide} from '../plugin/acceptance-agent.js'
import {draftFor} from '../plugin/acceptance-launch.js'
import {workspaceResources} from '../plugin/workspace-resources.js'

const key=Symbol.for('dsh.browser.acceptance.v1')
async function setup(t){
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
  return {f,room,service,r,call,update,launch,setEnvironment}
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
  const {f,call,r,launch,setEnvironment,service}=await setup(t)
  await setEnvironment('http://localhost:4179/')
  const v=await call('readiness')
  assert.equal(v.action,'prepare')
  const first=await launch(v)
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
  assert.equal(preview.proposal.url,'http://localhost:4179/')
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
  const {call,r,launch,setEnvironment,service}=await setup(t)
  await setEnvironment('http://localhost:4179/')
  await launch()
  const job=draftFor(service,r)
  await job.done
  assert.ok(job.plan,job.state.error)
  await setEnvironment('http://localhost:4141/')
  await assert.rejects(call('acceptDraft',{id:job.id,hash:job.plan.hash,confirmed:true}),/变化/)
  await call('dismissDraft',{id:job.id})
  assert.equal(draftFor(service,r),undefined)
  assert.equal((await call('status')).version,'')
})

test('an approved launch skips preparation, preserves the read boundary and suppresses repeated clicks',async t=>{
  const {f,r,call,launch,service}=await setup(t)
  const prior=await call('status')
  const {id}=await call('generate',{tester:f.a,repo:r.workspaceId})
  await Promise.all([...service.generations.jobs.values()].map(j=>j.done))
  const {plan}=await call('generation',{id})
  await call('save',{confirmed:true,id,hash:plan.hash,locationVersion:prior.locationVersion,version:prior.version,
    config:{...prior.config,tester:f.a,auto:false,profile:{access:'read'},url:'http://localhost:4179/'}})
  const v=await call('readiness')
  assert.equal(v.action,'execute')
  assert.ok(v.ready)
  const both=await Promise.allSettled([launch(v),launch(v)])
  assert.equal(both.filter(x=>x.status==='fulfilled').length,1)
  await f.pending(1)
  assert.equal((await call('status')).config.profile.access,'read')
  assert.equal((await call('readiness')).ready,false)
  assert.equal(draftFor(service,r),undefined)
  assert.equal(f.calls[0].member.id,f.a)
  assert.match(JSON.stringify(f.calls[0].prompt),/执行当前主会话已确认的验收/)
})

test('the member can inspect a project with no site but cannot start generation or receive another member’s mandate',async t=>{
  const {f,call,service,r,launch,update}=await setup(t)
  const state=await call('readiness')
  update(f.b,{acceptance:true,policy:'read'})
  update(f.a,{acceptance:false})
  await assert.rejects(launch(state),/条件已变化/)
  const next=await call('readiness')
  assert.equal(next.target.id,f.b)
  assert.equal((await launch(next)).action,'inspect')
  await f.pending(1)
  assert.equal(f.calls[0].member.id,f.b)
  assert.equal(draftFor(service,r),undefined)
  assert.equal((await call('status')).version,'')
})
