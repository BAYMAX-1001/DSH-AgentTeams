import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync,truncateSync,appendFileSync,linkSync} from 'node:fs'
import {join} from 'node:path'
import {fixture} from './dispatch-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {LargeInspection} from '../plugin/group-writer-inspect.js'
import {planContinuations144,continueAction144} from '../frontend/composer/continue-plan.mjs'

const name='Orders.md',alias=process.platform==='win32'?'orders.md':name
const large=12*1024*1024+1
async function setup(t,same=false,size=large){
  const f=fixture(t),repo=join(f.path,'repo'),path=join(repo,name)
  mkdirSync(repo,{recursive:true})
  writeFileSync(path,'file body')
  truncateSync(path,size)
  for(const sid of ['main','other']){
    const route=f.room.group.current(sid)
    f.db.tx(()=>saveBinding(f.room,route,{path:repo,confirmed:true,scope:'session',locationVersion:locations(f.room,route).locationVersion}))
  }
  const old=await f.room.sessionPost(same?'main':'other',{text:'@甲 修改 '+name,writeScopes:[name]})
  await f.pending(1)
  const {request}=f.db.get('SELECT request FROM group_deliveries WHERE run=?',old.run)
  f.db.sql("INSERT INTO workspace_tool_events(run,agent,slot,request,path,name,state,started,ended) VALUES(?,?,'legacy',?,'','pwsh','running',?,NULL)",
    old.run,f.a,request,Date.now()-20)
  await f.restart()
  const releases=()=>f.db.get('SELECT count(*) n FROM group_writer_releases').n
  return {f,old,path,releases}
}

for(const mode of ['same','cross','cancel','changed','revoked','revised','link'])
test('large interrupted file needs a fresh authorized decision '+mode,async t=>{
  const {f,old,path,releases}=await setup(t,mode==='same')
  const wf=f.room.group.workflow
  const act=(body,signal)=>wf.act({session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true,...body},null,signal)
  const draft=await act({op:'draft',goal:'修改订单',tasks:[{id:'One',member:f.b,task:'修改 '+alias,writeScopes:[alias]}]})
  await act({...draft,op:'confirm',stepwise:false})
  const choice=planContinuations144(await f.room.sessionInfo('main')).find(x=>x.w.id===draft.id)
  const request={...continueAction144(choice).body,fileRecovery:true}
  if(mode==='link')linkSync(path,path+'.linked')
  const {fileBlock:b}=await act(request)
  if(mode==='link'){
    assert.ok(!b.canInspect)
    assert.equal(releases(),0)
    return
  }
  assert.ok(b.canInspect)
  const inspect={...request,fileInspect:b.inspectToken}
  const {fileReview:review}=await act(inspect)
  assert.ok(review.sources[0].checked.includes(alias))
  assert.ok(!JSON.stringify(review).includes('file body'))
  assert.equal(releases(),0)
  const approval={...inspect,fileApproval:review.token}
  const controller=new AbortController(),scan=LargeInspection.prototype.scan
  let scans=0
  t.mock.method(LargeInspection.prototype,'scan',async function(signal){
    scans++
    assert.equal(f.db.db.isTransaction,false)
    const hash=await scan.call(this,signal)
    if(mode==='changed')appendFileSync(path,'!')
    if(mode==='cancel')controller.abort()
    if(mode==='revoked')f.db.sql("UPDATE conversation_routes SET state='archived' WHERE session='other'")
    if(mode==='revised')f.db.sql('UPDATE group_workflows SET version=version+1 WHERE id=?',draft.id)
    return hash
  })
  const valid=['same','cross'].includes(mode)
  const results=await Promise.allSettled(Array.from({length:valid?12:1},()=>act(approval,controller.signal)))
  if(valid){
    assert.ok(results.some(r=>r.status==='fulfilled'))
    await f.pending(2)
  }
  assert.equal(scans,1)
  assert.equal(wf.runs(draft.id).length,Number(valid))
  assert.equal(releases(),Number(valid))
  assert.equal(f.calls.length,valid?2:1)
  assert.equal(f.db.detail(old.thread).status,'interrupted')
})

for(const mode of ['approved','declined','changed','case'])
test('direct @ during large-file recovery '+mode,async t=>{
  const {f,old,path,releases}=await setup(t,false,mode==='case'?100:large)
  let command,asks=0
  const agent=f.ctx.agents.get('main')
  agent.ctx.commands={register(def){command=def;return ()=>{}}}
  f.room.installCommands(agent,f.team)
  f.ctx.get=key=>key==='userQuestions'?{ask:async({questions:[q]})=>{
    asks++
    assert.equal(releases(),0)
    assert.equal(f.db.db.isTransaction,false)
    assert.ok(q.detail.includes('已核对当前版本')&&!q.detail.includes('file body'))
    if(mode==='changed')appendFileSync(path,'new')
    return {answers:[{id:q.id,selected:[mode==='declined'?q.intent.reject:q.intent.approve]}]}
  }}:undefined
  const post=()=>command.handler({agent,rawInput:JSON.stringify({text:'@甲 修改 '+alias,requestId:'one'}),
    commandId:'request',source:{kind:'user'},signal:new AbortController().signal})
  const result=await post()
  const valid=mode==='approved'||mode==='case'
  assert.equal(result.kind,valid?'success':'error',result.text)
  if(valid){
    assert.equal((await post()).text,result.text)
    await f.pending(2)
  }
  assert.equal(asks,1)
  assert.equal(releases(),Number(valid))
  assert.equal(f.calls.length,valid?2:1)
  assert.equal(f.db.detail(old.thread).status,'interrupted')
})
