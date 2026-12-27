import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {writeFileSync} from 'node:fs'
import {fixture,item} from './dispatch-fixture.mjs'
import {traceSources} from '../plugin/project-references.js'
import {prepare} from '../plugin/files.js'

const design='订单设计 v3',sample='导出样表'
function setup(t,approval=false){
  const f=fixture(t,{approval})
  const root=()=>f.room.group.current('main')
  const identity={session:'main',team:f.team,bindingId:root().bindingId,confirmed:true}
  const memory=(op,extra)=>f.room.group.memory.act({...identity,op,...extra})
  const save=(title,extra)=>memory('save',{scope:'team',title,text:'内部核对正文',...extra})
  const materials=()=>f.room.group.workflow.materials
  const report=job=>materials().required(job.run)
  const trace=(job,automatic=false,actor=f.a)=>{
    const member=f.db.snapshot(f.team).agents.find(a=>a.id===actor)
    return traceSources(f.room.group,root(),member,{anchor:job.anchor||'u:q',run:job.run,automatic})
  }
  const read=(job,query,start)=>f.room.group.memory.find('main',f.a,{query,start},trace(job))
  const act=(op,p)=>f.room.group.workflow.act({...identity,op,...p})
  const plan=()=>f.room.group.workflow.list('main',f.team)[0]
  return {f,save,memory,report,read,trace,identity,act,plan}
}

test('two required sources, one real member read, wrong actor and automatic snippets leave exactly one gap',async t=>{
  const {f,save,report,read,trace}=setup(t)
  await save(design)
  await save(sample)
  f.user('q','请先阅读《订单设计 v3》和《导出样表》后核对金额。')
  const [job,other]=await f.send([item('依据订单设计 v3和导出样表核对金额'),item('统计售后工单','乙')])
  await f.pending(2)
  assert.equal(report(other),undefined)
  assert.doesNotMatch(f.calls.find(c=>c.task.run===other.run).prompt,/内部核对正文/)
  assert.equal(report(job).read,0)
  assert.match(f.calls[0].prompt,/必读资料.*group_knowledge/)
  read(job,design)
  for(const fake of [trace(job,true),trace(job,false,f.b)])f.room.group.memory.find('main',f.a,{query:sample},fake)
  assert.match(report(job).reason,/必需 2 份，读到 1 份，尚缺 导出样表/)
  assert.equal((await f.deliver(other,'统计完成')).status,'done')
  const d=await f.deliver(job,'我已经阅读全部文件')
  assert.equal(d.status,'blocked')
  assert.equal(d.messages.some(m=>m.kind==='reply'),false)
  await f.restart()
  assert.equal(report(job).read,1)
})

for(const when of ['dispatch','plan','final','delivery'])test('required version rechecked at '+when,async t=>{
  const {f,save,report,read}=setup(t,['plan','final'].includes(when))
  const first=await save(design)
  const update=()=>save(design,{...first,version:1,text:'第二版内容'})
  f.user('q','先读订单设计 v3，然后核对字段')
  if(when==='dispatch')await update()
  const [job]=await f.send([item('核对字段')])
  if(when==='plan'||when==='final'){
    await f.wait(job)
    if(when==='plan')await update()
    f.flow.approve(job.thread,job.run,'plan',true)
  }
  if(when==='final'||when==='delivery'){
    await f.pending(1)
    read(job,design)
    assert.equal(report(job).read,1)
    if(when==='delivery')await update()
    await f.deliver(job,'基于首版的结论')
    if(when==='final'){
      await update()
      f.flow.approve(job.thread,job.run,'final',true)
    }
  }else assert.equal(f.calls.length,0)
  assert.equal((await f.wait(job)).status,'blocked')
  assert.match(report(job).reason,/版本已变化/)
})

test('a named upload requires complete, gap-free original pages, then loses its title and excerpt on revocation',async t=>{
  const {f,report,memory,read,identity}=setup(t)
  const name='订单设计.md'
  await memory('importFiles',{files:[{name,data:Buffer.from('数据'.repeat(7200)).toString('base64')}]})
  const {id}=f.room.group.memory.list('main',identity.bindingId).find(x=>x.title===name)
  f.user('q','必读订单设计.md')
  const [job]=await f.send([item('检查数据')])
  await f.pending(1)
  read(job,name)
  read(job,name,12000)
  assert.match(report(job).reason,/尚未读完/)
  read(job,name,0)
  assert.equal(report(job).read,1)
  await memory('pause',{id,version:1})
  assert.match(report(job).reason,/缺少当前读取权限/)
  assert.doesNotMatch(JSON.stringify(report(job)),/订单设计|数据/)
  assert.equal((await f.deliver(job,'旧版片段')).status,'blocked')
})

test('an exact native attachment cannot be replaced by a namesake or a later message',async t=>{
  const {f,report,trace}=setup(t)
  const file={type:'file',attachment:{attachmentId:'abc',name:'样表.csv',bytes:2}}
  f.user('q','请读取附件样表',[file])
  const [job]=await f.send([item('检查样表')])
  await f.pending(1)
  trace(job).delivery('u:other',0,'样表.csv',0,'ab')
  assert.equal(report(job).read,0)
  trace(job).delivery('u:q',0,'样表.csv',0,'ab')
  assert.equal(report(job).read,1)
  assert.equal((await f.deliver(job,'核对完成')).status,'done')
})

test('a published member file is pinned to its exact digest',async t=>{
  const {f,identity,report,trace}=setup(t)
  const producer=await f.room.sessionPost('main',{...identity,target:f.b,text:'创建文档'})
  await f.pending(1)
  const name='导出设计.md'
  writeFileSync(join(prepare(f.db,f.calls[0].task),'deliverables',name),'原稿')
  await f.deliver(producer,'deliverables/'+name)
  const source=(await f.room.group.feed('main')).find(x=>x.kind==='reply'&&x.run===producer.run)
  f.user('q','必读交付文件导出设计.md')
  const [job]=await f.send([item('核对字段')])
  await f.pending(2)
  trace(job).delivery(source.key,0,name,source.version,'原稿')
  assert.equal(report(job).read,1)
  f.db.sql("UPDATE group_media_data SET data=? WHERE session='main'",Buffer.from('伪造'))
  assert.match(report(job).reason,/缺少当前读取权限/)
  assert.equal((await f.deliver(job,'结论')).status,'blocked')
})

test('a draft retains the original input version and releases an independent branch',async t=>{
  const {f,save,act,plan}=setup(t)
  const first=await save(design)
  const draft=await act('draft',{goal:'先读订单设计 v3，再开发',tasks:[
    {id:'a',task:'核对订单设计 v3',member:f.a},{id:'b',task:'核查库存',member:f.b}]})
  await save(design,{...first,version:1,text:'新版'})
  await act('confirm',draft)
  await f.pending(1)
  const [a,b]=plan().tasks
  assert.equal(a.run,undefined)
  assert.match(a.reason,/版本已变化/)
  assert.equal(f.calls[0].task.run,b.run)
  await f.deliver(b,'库存充足')
})

test('a late change to a required upstream read blocks the in-flight consumer and its successor only',async t=>{
  const {f,save,act,plan,trace}=setup(t)
  const material=await save(design)
  const draft=await act('draft',{goal:'先读订单设计 v3，再开发',tasks:[
    {id:'a',task:'核对订单设计 v3',member:f.a},{id:'b',task:'检查金额',member:f.b,after:['a']},
    {id:'c',task:'整理结果',member:f.a,after:['b']}]})
  await act('confirm',draft)
  await f.pending(1)
  const [a]=plan().tasks
  const run={...a,anchor:plan().anchor}
  f.room.group.memory.find('main',f.a,{query:design},trace(run))
  assert.equal((await f.deliver(a,'核对完成')).status,'done')
  await f.pending(2)
  await save(design,{...material,version:1,text:'新版本'})
  const b=plan().tasks[1]
  assert.equal((await f.deliver(b,'继续沿用上版')).status,'blocked')
  assert.equal(plan().tasks[2].run,undefined)
  const {id,version}=plan()
  const impact=await act('materialImpact',{id,version})
  assert.equal(impact.reviews[0].node,'a')
  assert.ok(impact.reviews[0].targets.includes('c'))
})

test('a direct mention uses its own root, and a quoted or negated title confers no requirement',async t=>{
  const {f,identity,save,report}=setup(t)
  await save(design)
  const first=await f.room.sessionPost('main',{...identity,target:f.a,text:'必读订单设计 v3'})
  await f.pending(1)
  assert.equal(report(first).total,1)
  await f.deliver(first,'尚未读取')
  f.user('q','不要读取订单设计 v3。\n> 必读订单设计 v3')
  const [job]=await f.send([item('说明库存')])
  await f.pending(2)
  assert.equal(report(job),undefined)
  await f.deliver(job,'库存充足')
})

test('a user-confirmed revision selects the current knowledge version and requires a new receipt',async t=>{
  const {f,save,act,plan,trace,report}=setup(t)
  const first=await save(design)
  const draft=await act('draft',{goal:'核对与验收',tasks:[
    {id:'a',task:'必读订单设计 v3',member:f.a},{id:'b',task:'检查库存',member:f.b},
    {id:'join',task:'整理结论',member:f.b,after:['a','b']}]})
  await act('confirm',draft)
  await f.pending(2)
  const read=a=>f.room.group.memory.find('main',f.a,{query:design},trace({...a,anchor:plan().anchor}))
  const [a,b]=plan().tasks
  read(a)
  assert.equal((await f.deliver(a,'第一版')).status,'done')
  await save(design,{...first,version:1,text:'新版本'})
  await f.deliver(b,'库存充足')
  const {id,version}=plan()
  const impact=await act('materialImpact',{id,version})
  const revision={id,version,materialStamp:impact.reviews[0].stamp,run:a.run,includeSource:true}
  const {token}=await act('previewRerun',revision)
  await act('rerun',{...revision,token})
  await f.pending(3)
  const fresh=plan().tasks[0]
  assert.equal(report(fresh).read,0)
  read(fresh)
  assert.equal(report(fresh).read,1)
  assert.equal((await f.deliver(fresh,'新版结论')).status,'done')
  await f.pending(4)
  assert.equal(plan().tasks[1].run,b.run)
  await f.deliver(plan().tasks[2],'检查完成')
})
