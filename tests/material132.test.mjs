import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {directives} from '../plugin/material-instructions.js'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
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


for(const text of [
  '甲负责后端，乙负责字段，只有乙需要看《订单设计 v3》。',
  '甲查代码就好，设计资料《订单设计 v3》请乙看完再动手。',
  '甲查代码就好，订单设计 v3 交给乙先读。',
  '甲查后端，《订单设计 v3》，请 @乙 看完再核对。',
  '先看《订单设计 v3》再核对字段，这件事交给乙；甲只负责排查后端。',
  '甲和乙分头处理，字段核对的人必须先读《订单设计 v3》。',
  '甲排查后端，不要参考《订单设计 v3》，乙按《订单设计 v3》核对字段。',
  '请先让乙通读《订单设计 v3》，再与甲核对字段。'
])test('material reaches only the actual reader · '+text,async t=>{
  const {f,report,call}=await setup(t)
  f.user('q',text)
  const [b,a]=await f.send([item('核对订单字段','乙'),item('排查后端错误')])
  await f.pending(2)
  assert.equal(report(a),undefined)
  assert.doesNotMatch(call(a).prompt,/用户点名的必读资料|仅阅读者可见正文/)
  assert.match(call(b).prompt,/版本 v1。用户点名的必读资料/)
  assert.deepEqual(report(b).missing,[{name:design,status:'unread'}])
})

for(const text of ['《订单设计 v3》两个人都要先读，甲查后端、乙核对字段。','甲和乙共同阅读《订单设计 v3》',
  '《订单设计 v3》，由甲、乙一起先读。','所有成员都要先读《订单设计 v3》'])test('co-reading binds individual receipts · '+text,async t=>{
  const {f,report,read,call}=await setup(t)
  f.user('q',text)
  const [a,b]=await f.send([item('排查后端错误'),item('核对订单字段','乙')])
  await f.pending(2)
  for(const job of [a,b]){
    assert.equal(report(job).read,0)
    assert.match(call(job).prompt,/用户点名的必读资料/)
  }
  read(b)
  assert.equal(report(b).read,1)
  assert.equal(report(a).read,0)
  read(a)
  assert.equal(report(a).read,1)
})

test('an ambiguous, incomplete or unknown reader cannot silently inherit the previous assignment',async t=>{
  const {f}=await setup(t)
  for(const [index,text] of ['甲查代码，《订单设计 v3》交给丙先读','甲查代码，丙先读《订单设计 v3》',
    '甲和乙一起阅读《订单设计 v3》','《订单设计 v3》两个人都要先读','请乙阅读《订单设计 v3》'].entries()){
    f.user('q'+index,text)
    await assert.rejects(f.send([item('核对字段')]),/负责人明确/)
  }
  assert.equal(f.calls.length,0)
  const duplicate=directives('请甲阅读《订单设计 v3》',[{name:'甲',id:'a'},{name:'甲',id:'b'}])
  assert.ok(duplicate[0].unknown)
})

for(const separator of ['，','、'])test('late reader markers remain local to each document · '+separator,async t=>{
  const {f,save,report}=await setup(t)
  await save(receipt)
  f.user('q','《订单设计 v3》请乙阅读'+separator+'《收据模板》交给甲核对。')
  const [a,b]=await f.send([item('检查收据'),item('核对字段','乙')])
  await f.pending(2)
  assert.deepEqual(report(a).missing,[{name:receipt,status:'unread'}])
  assert.deepEqual(report(b).missing,[{name:design,status:'unread'}])
})

test('the member label is tied to the exact assignment and current proof',()=>{
  const src=readFileSync(new URL('../frontend/acceptance/references.js',import.meta.url),'utf8')
  const h=(...args)=>args
  const draw=runInNewContext(src+'\nrequiredEvidence129',{h,box:h,span:h,btn:h,format:String})
  const label=status=>JSON.stringify(draw('main',{members:[{name:'乙',id:'b'}]},[{name:design,status,version:'v1'}],
    [],null,()=>({member:'b',phaseTitle:'需求确认'})))
  assert.match(label('read'),/步骤 需求确认 · 要求 乙 阅读 · 已核实 乙 完整读取/)
  assert.doesNotMatch(label('changed'),/已核实 乙/)
  assert.doesNotMatch(label('unavailable'),/要求 乙/)
})
