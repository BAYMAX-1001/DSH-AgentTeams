import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {Notice} from '../plugin/notice.js'
import {traceSources} from '../plugin/project-references.js'

const design='订单设计 v3',receipt='收据模板'
async function setup(t){
  const f=fixture(t)
  const root=f.room.group.current('main')
  const scope={session:'main',team:f.team,bindingId:root.bindingId,confirmed:true}
  const save=(title,options)=>f.room.group.memory.act({...scope,op:'save',scope:'team',title,text:'仅阅读者可见正文',...options})
  const first=await save(design)
  const materials=f.room.group.workflow.materials
  const report=job=>materials.required(job.run)
  const call=job=>f.calls.find(c=>c.task.run===job.run)
  const read=job=>{
    const trace=traceSources(f.room.group,root,call(job).member,{anchor:job.anchor,run:job.run})
    return f.room.group.memory.find('main',call(job).member.id,{query:design},trace)
  }
  return {f,root,scope,save,first,report,call,read,materials}
}

for(const request of ['先阅读《订单设计 v3》，再核对字段','按《订单设计 v3》核对字段，不要修改代码',
  '先读《订单设计 v3》。不要修改代码。','不要修改代码,请查阅“订单设计 v3”','先读《订单设计 v3》但不要修改代码']){
  test('scope a prohibition independently · '+request,async t=>{
    const {f,report}=await setup(t)
    f.user('q',request)
    const [job]=await f.send([item('核对订单字段')])
    await f.pending(1)
    assert.equal(report(job).total,1)
  })
}

for(const reverse of [false,true])test('explicit reader beats dispatch order and unrelated title mentions · '+reverse,async t=>{
  const {f,report,call,read}=await setup(t)
  f.user('q','请乙先看《订单设计 v3》，核对字段，甲查后端错误')
  const duties=[item('排查后端错误'),item('核对订单字段','乙')]
  if(reverse)duties.reverse()
  const jobs=await f.send(duties)
  await f.pending(2)
  const a=jobs.find(x=>x.member==='甲'),b=jobs.find(x=>x.member==='乙')
  assert.equal(report(a),undefined)
  assert.doesNotMatch(call(a).prompt,/仅阅读者可见正文|用户点名的必读资料/)
  assert.match(call(b).prompt,/用户点名的必读资料/)
  assert.equal(report(b).read,0)
  read(b)
  assert.equal(report(b).read,1)
})

test('distinct readers and titles survive a negative clause, pasted example and forwarded content',async t=>{
  const {f,save,report}=await setup(t)
  await save(receipt)
  await save('旧版说明')
  f.user('q','请甲先看《收据模板》，不要读《旧版说明》，@乙 按《订单设计 v3》核对字段。\n引用：乙读《旧版说明》\n\n“甲读《订单设计 v3》”')
  const [b,a]=await f.send([item('核对字段','乙'),item('检查收据')])
  await f.pending(2)
  assert.deepEqual(report(a).missing,[{name:receipt,status:'unread'}])
  assert.deepEqual(report(b).missing,[{name:design,status:'unread'}])
})

test('unique duty match wins, ambiguous duty or missing named reader goes back to leader',async t=>{
  const {f}=await setup(t)
  f.user('q','请乙阅读《订单设计 v3》')
  await assert.rejects(f.send([item('读取订单设计 v3')]),/负责人明确/)
  f.user('r','先读《订单设计 v3》')
  await assert.rejects(f.send([item('核对数据'),item('核对数据','乙')]),/负责人明确/)
  assert.equal(f.calls.length,0)
  f.user('s','按《订单设计 v3》核对字段')
  const [a,b]=await f.send([item('排查后端错误'),item('核对字段','乙')])
  await f.pending(2)
  assert.equal(f.room.group.workflow.materials.required(a.run),undefined)
  assert.equal(f.room.group.workflow.materials.required(b.run).total,1)
})

test('leader retry carries the original duty and opens a fresh receipt, reassign is forbidden',async t=>{
  const {f,report,read}=await setup(t)
  f.user('q','请甲先读《订单设计 v3》')
  const [job]=await f.send([item('核对字段')])
  await f.pending(1)
  await f.end('已分工')
  read(job)
  assert.equal(report(job).read,1)
  await f.deliver(job,new Notice('TIMEOUT'))
  const decide=(action,member)=>f.call('group_review',{decisions:[{run:job.run,action,member,reason:'上次超时，核对内容'}]})
  await assert.rejects(decide('reassign','乙'),/勿自行改派/)
  const [retry]=(await decide('retry')).receipts
  await f.pending(2)
  assert.equal(report(retry).read,0)
  assert.equal(report(job).read,1)
})

test('user-confirmed replacement gets the same original but needs a new personal read',async t=>{
  const {f,report,read}=await setup(t)
  f.user('q','请甲先读《订单设计 v3》')
  const [job]=await f.send([item('核对字段')])
  await f.pending(1)
  read(job)
  await f.deliver(job,new Notice('TIMEOUT'))
  const again=await f.act(job,'reassign',{target:f.b})
  await f.pending(2)
  assert.equal(report(again).read,0)
  assert.equal(report(job).read,1)
  read({...again,anchor:job.anchor})
  assert.equal(report(again).read,1)
})

test('ambiguous names withhold all namesakes from unrelated automatic context',async t=>{
  const {f,save,report,call}=await setup(t)
  await save(design,{scope:'group',text:'另一份同名正文'})
  f.user('q','请乙先看《订单设计 v3》，甲查后端错误')
  const [a,b]=await f.send([item('排查订单设计 v3 相关后端错误'),item('核对字段','乙')])
  await f.pending(1)
  assert.equal(report(a),undefined)
  assert.doesNotMatch(call(a).prompt,/另一份同名正文|仅阅读者可见正文/)
  assert.match(report(b).reason,/同名资料/)
  assert.equal((await f.wait(b)).status,'blocked')
})

test('named native images are not auto-forwarded to a sibling, common images still are',async t=>{
  const {f,call,report}=await setup(t)
  const image=name=>({type:'image',attachment:{name,mediaType:'image/png',bytes:3,attachmentId:name}})
  f.ctx.get=key=>key==='attachments'?{readImage:async()=>({data:Buffer.from('abc')})}:undefined
  f.user('q','请乙先看《原图.png》，甲查后端错误，不要读取《旧图.png》',[image('原图.png'),image('通用.png'),image('旧图.png')])
  const [a,b]=await f.send([item('检查后端'),item('核对金额','乙')])
  await f.pending(2)
  assert.equal(call(a).image.name,'通用.png')
  assert.deepEqual(call(b).image.map(x=>x.name),['原图.png','通用.png'])
  assert.equal(report(a),undefined)
  assert.equal(report(b).read,0)
})

for(const revoke of [false,true])test('pin exact reader across a workflow, recheck only dependent branch · revoke '+revoke,async t=>{
  const {f,first,scope,save,report,read}=await setup(t)
  const flow=f.room.group.workflow
  const act=(op,values)=>flow.act({...scope,op,...values})
  const plan=()=>flow.list('main',f.team)[0]
  const draft=await act('draft',{goal:'请乙先看《订单设计 v3》，核对字段，甲查后端错误',tasks:[
    {id:'a',member:f.a,task:'排查后端错误'},{id:'b',member:f.b,task:'核对字段'},
    {id:'c',member:f.b,task:'整理字段',after:['b']},{id:'d',member:f.a,task:'整理错误',after:['a']}]})
  await act('confirm',draft)
  await f.pending(2)
  const [a,b]=plan().tasks
  assert.equal(report(a),undefined)
  read({...b,anchor:plan().anchor})
  assert.equal(report(b).read,1)
  await f.deliver(b,'核对完成')
  await f.pending(3)
  if(revoke)await f.room.group.memory.act({...scope,op:'pause',id:first.id,version:1})
  else await save(design,{...first,version:1,text:'修订正文'})
  await f.deliver(a,'排查完毕')
  await f.pending(4)
  const {tasks,id,version}=plan()
  assert.equal((await f.deliver(tasks[3],'错误在后端')).status,'done')
  assert.equal((await f.deliver(tasks[2],'字段信息')).status,'blocked')
  const impact=await act('materialImpact',{id,version})
  assert.deepEqual(impact.reviews.map(x=>x.targets),[['c']])
  if(revoke)assert.doesNotMatch(JSON.stringify(impact.reviews),/订单设计|仅阅读者/)
})
