import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {fixture,item} from './dispatch-fixture.mjs'
import {prepare} from '../plugin/files.js'
import {projectReferences,traceSources} from '../plugin/project-references.js'

const old='订单设计 v2',latest='订单设计 v3',api='接口约定'
async function setup(t){
  const f=fixture(t)
  const root=()=>f.room.group.current('main')
  const scope={session:'main',team:f.team,bindingId:root().bindingId,confirmed:true}
  const save=(title,values)=>f.room.group.memory.act({...scope,op:'save',scope:'team',title,text:title+' 正文',...values})
  const first=await save(old)
  await save(latest)
  const doc=await save(api)
  const read=(job,query,anchor=job.anchor)=>{
    const member=f.calls.find(x=>x.task.run===job.run).member
    const trace=traceSources(f.room.group,root(),member,{run:job.run,anchor})
    return f.room.group.memory.find('main',member.id,{query},trace).items[0].citation
  }
  const review=async job=>(await projectReferences(f.room,{...scope,run:job.run})).required
  return {f,scope,first,doc,save,read,review}
}

const cases=[
  ['甲和乙分别阅读《接口约定》和《订单设计 v3》。',[api],[latest]],
  ['乙、甲分别读《订单设计 v3》、《接口约定》。',[api],[latest]],
  ['《接口约定》和《订单设计 v3》分别由乙和甲阅读。',[latest],[api]],
  ['甲与乙分别读接口约定和订单设计 v3。',[api],[latest]],
  ['甲看《接口约定》，乙看《订单设计 v3》，两人都要读《订单设计 v2》做对照。',[old,api],[old,latest]],
  ['甲和乙都要读《订单设计 v3》，甲还需对照《接口约定》。',[api,latest],[latest]],
  ['甲对比《订单设计 v2》和《订单设计 v3》，乙读《接口约定》。',[old,latest],[api]],
  ['甲读《接口约定》，乙读《订单设计 v3》，再共同对照《订单设计 v2》。',[api,old],[latest,old]]
]
for(const reverse of [false,true])for(const [text,a,b] of cases)test('per-reader sources '+reverse+' · '+text,async t=>{
  const {f}=await setup(t)
  f.user('q',text)
  const tasks=[item('检查接口'),item('核对字段','乙')]
  const jobs=await f.send(reverse?tasks.reverse():tasks)
  await f.pending(2)
  for(const job of jobs){
    const expected=job.member==='甲'?a:b
    const report=f.room.group.workflow.materials.required(job.run)
    assert.deepEqual(report.missing.map(x=>x.name).sort(),[...expected].sort())
    assert.equal(report.read,0)
    const {prompt}=f.calls.find(x=>x.task.run===job.run)
    for(const other of [old,latest,api])if(!expected.includes(other))assert.ok(!prompt.includes(other+' 正文'))
  }
})

test('missing, duplicate and ambiguous readers do not fall back to dispatch order',async t=>{
  const {f}=await setup(t)
  for(const [i,text] of ['甲和乙分别读《接口约定》','甲和甲分别阅读《接口约定》和《订单设计 v2》',
    '《接口约定》由后者先看。','甲与乙分别读《订单设计 v3》、《订单设计 v2》和《接口约定》。'].entries()){
    f.user('q'+i,text)
    await assert.rejects(f.send([item('检查接口'),item('核对字段','乙')]),/负责人明确/)
  }
  assert.equal(f.calls.length,0)
})

test('a missing source cannot inherit a similarly named version or shift a second reader',async t=>{
  const {f,save,review}=await setup(t)
  await save('订单设计')
  f.user('q','甲和乙分别读《订单设计 v4》和《接口约定》')
  const [b,a]=await f.send([item('查找文件','乙'),item('查找设计')])
  await f.pending(2)
  assert.deepEqual(await review(a),[{status:'unverified',name:'未匹配到原件'}])
  assert.deepEqual(await review(b),[{status:'unread',name:api,version:'v1'}])
  assert.match(f.calls.find(x=>x.task.run===a.run).prompt,/缺少来源时注明未核实/)
})

test('published files and citations bind only to the reader, version and source on that line',async t=>{
  const {f,read,review,save,first}=await setup(t)
  f.user('q','甲对比《订单设计 v2》和《订单设计 v3》，还需查阅《接口约定》。')
  const [job]=await f.send([item('核对差异')])
  await f.pending(1)
  const left=read(job,old),right=read(job,latest),third=read(job,api)
  const dir=join(prepare(f.db,f.calls[0].task),'deliverables')
  for(const name of ['old.md','new.md'])writeFileSync(join(dir,name),'交付文件 '+name)
  await f.deliver(job,['旧版 deliverables/old.md '+left,'新版 deliverables/new.md '+right,
    '对照结论 '+left+' '+right,'> 引用 '+third].join('\n'))
  const before=await review(job)
  const byName=name=>before.find(x=>x.name===name)
  assert.deepEqual(byName(old).files,[{name:'old.md',ordinal:1}])
  assert.deepEqual(byName(latest).files,[{name:'new.md',ordinal:1}])
  assert.match(byName(old).source,/^m:\d+$/)
  assert.equal(byName(api).source,undefined)
  await f.restart()
  assert.deepEqual(await review(job),before)
  await save(old,{...first,version:1,text:'新内容'})
  const after=await review(job)
  assert.deepEqual(after.find(x=>x.name===old),{name:old,status:'changed',version:'v1',current:'v2'})
  assert.deepEqual(after.find(x=>x.name===latest),byName(latest))
})

test('changing a personal supplement affects only its assignment and consumers, even with a common source',async t=>{
  const {f,read,doc,save,scope}=await setup(t)
  const flow=f.room.group.workflow
  const act=(op,p)=>flow.act({...scope,op,...p})
  const plan=()=>flow.list('main',f.team)[0]
  const draft=await act('draft',{goal:'甲和乙都要读《订单设计 v3》，甲还需对照《接口约定》。',tasks:[
    {id:'b',member:f.b,task:'检查字段'},{id:'a',member:f.a,task:'检查接口'},
    {id:'fields',member:f.b,task:'汇总字段',after:['b']},{id:'summary',member:f.a,task:'汇总接口',after:['a']}]})
  await act('confirm',draft)
  await f.pending(2)
  const {anchor,tasks:[b,a]}=plan()
  read(b,latest,anchor)
  const common=read(a,latest,anchor),extra=read(a,api,anchor)
  await f.deliver(a,'已对照 '+common+' '+extra)
  await f.pending(3)
  await save(api,{...doc,version:1,text:'接口变更'})
  assert.equal((await f.deliver(b,'字段核对完成')).status,'done')
  await f.pending(4)
  const {tasks}=plan()
  assert.equal((await f.deliver(tasks[2],'字段汇总完成')).status,'done')
  assert.equal((await f.deliver(tasks[3],'沿用旧结论')).status,'blocked')
  const {id,version}=plan()
  const impact=await act('materialImpact',{id,version})
  assert.deepEqual(impact.affected,['a','summary'])
  assert.deepEqual(impact.reviews.map(x=>x.targets),[['summary']])
  assert.equal(impact.required.find(x=>x.node==='a'&&x.name===latest).cited,true)
})

test('receipt view distinguishes a cited output from missing proof',()=>{
  const src=readFileSync(new URL('../frontend/acceptance/references.js',import.meta.url),'utf8')
  const h=(...args)=>args
  const draw=runInNewContext(src+'\nrequiredEvidence129',{h,box:h,span:h,btn:h,format:String})
  const render=item=>JSON.stringify(draw('main',{members:[{id:'a',name:'甲'}]},[item],[],null,()=>({member:'a',task:'核对字段'})))
  assert.match(render({name:old,status:'read',version:'v1',cited:true,source:'m:7',files:[{name:'old.md',ordinal:2}]}),
    /查看交付.*核对字段.*old.md 第 2 版/)
  assert.match(render({name:api,status:'read'}),/成果依据未核实/)
  assert.match(render({status:'unverified'}),/来源未核实/)
})
