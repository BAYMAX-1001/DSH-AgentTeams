import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {RequirementReview,parseReview} from '../plugin/requirement-review.js'
import {deadlineLimits} from '../plugin/deadline.js'
import {browserBatchTimeout} from '../plugin/browser-check.js'
import {limitSuite,permitsApproval,acceptanceSettings} from '../plugin/acceptance-settings.js'

const change=(f,id,patch)=>f.db.save({...f.db.profiles().find(a=>a.id===id),...patch},f.models)
const scope=f=>f.room.group.current('main')
function reviewer(t,f){
  const calls=[]
  const service=f.room.group.requirements=new RequirementReview(f.room.group)
  t.after(()=>service.close())
  f.ctx.llm={async *stream(params){
    calls.push(params)
    yield {type:'text-delta',text:JSON.stringify({risks:[
      {step:'A',issue:'未经许可的修复',basis:'仅查询',suggestion:'先报告'},
      {step:'B',issue:'私有风险乙',basis:'未授权',suggestion:'核对范围'}]})}
    yield {type:'finish',reason:{kind:'stop'}}
  }}
  const flush=async()=>{
    service.flush('main')
    for(let n=0;n<50&&service.tasks.size;n++)await new Promise(resolve=>setTimeout(resolve,5))
    assert.equal(service.tasks.size,0)
    return service.list(scope(f))
  }
  return {service,calls,flush}
}

test('built-in roles are opt-in, reuse an existing tester without changing its permissions and can be disabled per team',async t=>{
  const f=fixture(t)
  assert.equal(f.db.snapshot(f.team).reviewEnabled,false)
  assert.equal(f.db.snapshot(f.team).testerEnabled,false)
  change(f,f.a,{acceptance:true})
  const original=f.db.profiles().find(a=>a.id===f.a)
  change(f,f.team,{reviewEnabled:true,testerEnabled:true,provisionTester:true})
  assert.equal(f.db.snapshot(f.team).agents.length,3)
  assert.equal(f.db.snapshot(f.team).testerEnabled,true)
  change(f,f.team,{testerEnabled:false})
  assert.equal(f.db.snapshot(f.team).agents.some(a=>a.acceptance),false)
  assert.deepEqual(f.db.profiles().find(a=>a.id===f.a),original)
  assert.equal(f.db.snapshot(f.team).reviewEnabled,true)
})
test('provisioning an absent tester is atomic, repeatable and does not grant general shell or delegation',async t=>{
  const f=fixture(t)
  const activate=()=>change(f,f.team,{testerEnabled:true,provisionTester:true})
  activate();activate()
  const agents=f.db.snapshot(f.team).agents.filter(a=>a.acceptance)
  assert.equal(agents.length,1)
  assert.equal(agents[0].model,'负责人')
  assert.equal(agents[0].policy,'read')
  assert.equal(agents[0].allowDelegate,false)
  change(f,f.team,{testerEnabled:false})
  activate()
  assert.deepEqual(f.db.snapshot(f.team).agents.filter(a=>a.acceptance),agents)
})
test('owner review combines committed batches without blocking or exposing findings to team history',async t=>{
  const f=fixture(t),{service,calls,flush}=reviewer(t,f)
  change(f,f.team,{reviewEnabled:true})
  f.user('previous','其他问题不要带入')
  await f.end('已知悉')
  f.user('x','仅查询，不改代码 password=confidential')
  const [a]=await f.send([item('修复前端')])
  const [b]=await f.send([item('查后端','乙')])
  await f.pending(2)
  const [review]=await flush()
  assert.equal(calls.length,1)
  const content=calls[0].messages[0].content[0].text
  assert.match(content,/修复前端/)
  assert.match(content,/查后端/)
  assert.doesNotMatch(content,/其他问题|confidential/)
  assert.equal(review.count,2)
  assert.equal(review.state,'risk')
  assert.equal(review.anchor,'u:x')
  assert.equal(f.notices.length,0)
  assert.doesNotMatch(JSON.stringify(await f.room.group.feed('main',scope(f).bindingId)),/私有风险乙/)
  const req={session:'main',bindingId:scope(f).bindingId,team:f.team,anchor:review.anchor,id:review.id}
  await assert.rejects(service.act({...req,op:'draft',indices:[]}),/勾选/)
  await assert.rejects(service.act({...req,op:'draft',bindingId:'unknown',indices:[0]}))
  const draft=await service.act({...req,op:'draft',indices:[0]})
  assert.match(draft.text,/未经许可的修复/)
  assert.doesNotMatch(draft.text,/私有风险乙/)
  assert.equal(f.calls.length,2)
  await service.act({...req,op:'dismiss'})
  assert.equal(service.list(scope(f))[0].state,'seen')
  await f.deliver(a,'收到');await f.deliver(b,'已核查')
})
test('review follows total plan versions and dependencies, blocks stale drafts and does not repeat on identical input',async t=>{
  const f=fixture(t),{service,calls,flush}=reviewer(t,f)
  change(f,f.team,{reviewEnabled:true,dispatchMode:'confirm'})
  f.user('steps','只查原因')
  const tasks=[{id:'A',task:'检查',member:'甲'},{id:'B',task:'核对',member:'乙',after:['A']}]
  const w=await f.call('group_plan',{op:'draft',goal:'排查',tasks})
  const [review]=await flush()
  assert.equal(review.count,2)
  assert.match(calls[0].messages[0].content[0].text,/"after":\["A"\]/)
  const who={session:'main',team:f.team,bindingId:scope(f).bindingId}
  service.schedule('main',who.bindingId,f.team,review.anchor)
  await flush()
  assert.equal(calls.length,1)
  await f.room.group.workflow.act({...who,op:'edit',version:w.version,id:w.id,tasks:[{...tasks[0],member:f.a}]})
  await assert.rejects(service.act({...who,id:review.id,anchor:review.anchor,indices:[0],op:'draft'}),/已更新/)
  assert.equal((await flush())[0].count,1)
  assert.equal(calls.length,2)
  assert.equal(f.calls.length,0)
})
test('invalid replies cannot silently clear a review and the disabled role never calls a model',async t=>{
  assert.throws(()=>parseReview('没有问题'))
  assert.throws(()=>parseReview('{"risks":[{"issue":"N"}]}'))
  assert.deepEqual(parseReview('{"risks":[]}'),[])
  const f=fixture(t),{calls,flush}=reviewer(t,f)
  f.user('off','核对')
  const [task]=await f.send([item('检查')])
  await f.pending(1)
  assert.deepEqual(await flush(),[])
  assert.equal(calls.length,0)
  await f.deliver(task,'已完成')
})
test('a slow reviewer cannot hold a member delivery or publish a late result after the role is disabled',async t=>{
  const f=fixture(t),{service,flush}=reviewer(t,f)
  change(f,f.team,{reviewEnabled:true})
  const started=Promise.withResolvers(),finish=Promise.withResolvers()
  f.ctx.llm={async *stream(){
    started.resolve()
    await finish.promise
    yield {type:'text-delta',text:'{"risks":[{"issue":"延迟私有意见","basis":"仅调查","suggestion":"核实"}]}'}
    yield {type:'finish',reason:{kind:'stop'}}
  }}
  f.user('slow','只查原因')
  const [task]=await f.send([item('调查原因')])
  service.flush('main')
  await started.promise
  try{
    await f.pending(1)
    await f.deliver(task,'调查完成')
    assert.equal(service.list(scope(f))[0].state,'running')
    change(f,f.team,{reviewEnabled:false})
    assert.deepEqual(service.list(scope(f)),[])
  }finally{finish.resolve()}
  await flush()
  change(f,f.team,{reviewEnabled:true})
  assert.deepEqual(service.list(scope(f)),[])
  assert.doesNotMatch(JSON.stringify(f.events),/延迟私有意见/)
})
test('the private inbox hides deleted questions and never serves a different session or binding',async t=>{
  const f=fixture(t),{service,flush}=reviewer(t,f)
  change(f,f.team,{reviewEnabled:true})
  f.user('removed','不应重新出现的原文')
  const [task]=await f.send([item('核对')])
  const [review]=await flush()
  const r=scope(f)
  assert.equal(review.subject,'不应重新出现的原文')
  assert.deepEqual(service.list(f.room.group.current('other')),[])
  assert.deepEqual(service.list({...r,bindingId:'different'}),[])
  await f.room.group.mark({...r,op:'delete',key:review.anchor,version:0,confirmed:true})
  assert.deepEqual(service.list(r),[])
  await assert.rejects(service.act({...r,op:'draft',id:review.id,anchor:review.anchor,indices:[0]}),/已更新/)
  await f.pending(1)
  await f.deliver(task,'完成')
})
test('workspace grants cannot be supplied by a model and removal invalidates previous grants',async t=>{
  const f=fixture(t),r=scope(f)
  const suite=[{root:'/a',write:true,create:'/a',edit:'/a/:id',delete:'/a/:id',ops:['create','edit','delete']}]
  const [restricted]=limitSuite(suite,{allowEdit:false})
  assert.deepEqual(restricted.ops,['create','delete'])
  assert.equal(restricted.edit,undefined)
  const [read]=limitSuite(suite,{allowDelete:false})
  assert.equal(read.write,false)
  assert.equal(read.create,undefined)
  assert.equal(suite[0].write,true)
  await acceptanceSettings(f.room,{...r,version:'',op:'save',patch:{allowEdit:false}})
  assert.equal(permitsApproval(f.room,r,{mode:'isolated'}),false)
  assert.equal(permitsApproval(f.room,r,{permissions:{allowEdit:false}}),true)
  assert.equal(permitsApproval(f.room,r,{mode:'paired',permissions:{allowEdit:false}}),false)
})
test('larger test suites have bounded progress renewal without changing ordinary or explicit limits',()=>{
  const tester={acceptance:true},load={cases:30,resources:5,rounds:2}
  assert.equal(deadlineLimits(tester,{}).totalTimeout,0)
  assert.equal(deadlineLimits({}, {},load).totalTimeout,0)
  assert.equal(deadlineLimits(tester,{},load).totalTimeout,4200)
  assert.equal(deadlineLimits(tester,{totalTimeout:600},load).totalTimeout,600)
  assert.equal(deadlineLimits(tester,{}, {...load,cases:9000}).totalTimeout,14400)
  assert.ok(browserBatchTimeout([{ops:['create','page']}])>browserBatchTimeout([{ops:[]}]))
})
