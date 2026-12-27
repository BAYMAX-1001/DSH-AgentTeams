import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {fixture,item} from './dispatch-fixture.mjs'
import {prepare} from '../plugin/files.js'
import {agentPresetId} from '../plugin/presets.js'
import {projectReferences,traceSources} from '../plugin/project-references.js'

const title='订单导出设计'
async function setup(t,text='表头：订单号、金额、退款原因'){
  const f=fixture(t),root=()=>f.room.group.current('main')
  const scope={session:'main',team:f.team,bindingId:root().bindingId,confirmed:true}
  const memory=(op,p)=>f.room.group.memory.act({...scope,op,...p})
  const save=(other={})=>memory('save',{scope:'team',title,text,...other})
  const doc=await save()
  const references=async(job,extra={})=>(await projectReferences(f.room,{...scope,run:job.run,...extra})).required
  const read=(job,anchor='u:q',automatic=false)=>{
    const trace=traceSources(f.room.group,root(),f.calls.find(c=>c.task.run===job.run).member,{run:job.run,anchor,automatic})
    return f.room.group.memory.find('main',f.a,{query:title},trace).items[0].citation
  }
  const start=async()=>{
    f.user('q','甲先阅读《订单导出设计》，核对导出字段。')
    const [job]=await f.send([item('核对导出字段')])
    await f.end('已委派')
    return job
  }
  return {f,scope,read,memory,save,doc,references,start}
}

test('a real read, a matching column and an omitted column remain distinct through restart and revocation',async t=>{
  const {f,read,start,scope,doc,memory,references}=await setup(t)
  const job=await start()
  await f.pending(1)
  const current=async()=>(await references(job))[0]
  assert.deepEqual(await current(),{name:title,status:'unread',version:'v1'})
  read(job,'u:q',true)
  assert.equal((await current()).status,'unread')
  const tag=read(job)
  assert.equal((await current()).status,'read')
  assert.equal((await current()).points,undefined)
  const path=join(prepare(f.db,f.calls[0].task),'deliverables','orders.csv')
  writeFileSync(path,'订单号,金额,备注\n123,22,退款原因')
  await f.deliver(job,'所有要求均已落实。'+tag+'\ndeliverables/orders.csv')
  const report=await current()
  assert.deepEqual(report.points.map(p=>[p.label,p.status,p.file,p.ordinal]),[
    ['订单号','matched','orders.csv',1],['金额','matched','orders.csv',1],['退款原因','missing','orders.csv',1]])
  assert.match(report.source,/^m:\d+$/u)
  assert.doesNotMatch(JSON.stringify(report),/所有要求|123,22|deliverables|bodyId|digest/)
  assert.equal(await references(job,{anchor:'u:else'}),undefined)
  await assert.rejects(references(job,{bindingId:'another'}))
  await f.restart()
  assert.deepEqual(await current(),report)
  await f.room.group.mark({...scope,op:'delete',key:report.source,version:0})
  assert.equal((await current()).points,undefined)
  await memory('pause',{id:doc.id,version:1})
  assert.deepEqual(await current(),{name:'资料已不可用',status:'unavailable'})
})

test('a citation or a completed statement alone provides no proof of test or file delivery',async t=>{
  const {f,start,read,references}=await setup(t,'R1：测试退款数据\nR2：导出报表')
  const job=await start()
  await f.pending(1)
  const tag=read(job)
  await f.deliver(job,'R1 测试已通过 '+tag+'\nR2 已生成 ghost.csv '+tag)
  const [report]=await references(job)
  assert.deepEqual(report.points,[{kind:'clause',label:'R1',status:'unknown'},{kind:'clause',label:'R2',status:'unknown'}])
})

test('a similarly named file, a repeated identifier and a quoted line cannot substitute for one definite link',async t=>{
  const {f,start,read,references}=await setup(t,'R1：交付说明\nR2：索引甲\nR2：索引乙\nR3：附注')
  const job=await start()
  await f.pending(1)
  const tag=read(job)
  writeFileSync(join(prepare(f.db,f.calls[0].task),'deliverables','report.md'),'正式交付')
  await f.deliver(job,['R1 newreport.md '+tag,'R2 deliverables/report.md '+tag,'> R3 report.md '+tag].join('\n'))
  const [report]=await references(job)
  assert.deepEqual(report.points.map(x=>[x.label,x.status]),[['R1','unknown'],['R2','unknown'],['R3','unknown']])
  assert.doesNotMatch(JSON.stringify(report),/report.md/)
})

test('cited clauses require a same-run operation after reading and claims in quotes are inert',async t=>{
  const {f,start,read,references}=await setup(t,'R1：回归测试\nR2：修复缺陷\nR3：检查测试\nR4：其他测试')
  const job=await start()
  await f.pending(1)
  const {task,member,branch,signal}=f.calls[0]
  const cwd=prepare(f.db,task)
  f.ctx.workingDirectory={get:()=>cwd}
  const session={id:branch,header:{id:branch,cwd,origin:'side',parentSession:'main',agentPreset:agentPresetId(member.id)}}
  const run=(name,args,perform)=>{
    const exec={name,arguments:args,agent:{session},signal}
    assert.equal(f.hooks.guard(exec),undefined)
    perform?.()
    f.hooks['tools/result'](exec,{isError:false})
  }
  const tag=read(job)
  run('write',{file_path:'private-input.js',content:'private-text'},()=>writeFileSync(join(cwd,'private-input.js'),'private-text'))
  run('pwsh',{command:'npm test'})
  await f.deliver(job,['R1 回归测试已运行 '+tag,'R2 已修改代码 '+tag,'> R3 测试已运行 '+tag,'R4 测试结果未验证 '+tag].join('\n'))
  const [report]=await references(job)
  assert.deepEqual(report.points.map(p=>[p.label,p.status]),[['R1','linked'],['R2','linked'],['R3','unknown'],['R4','unknown']])
  assert.ok(report.points[0].testAt&&report.points[1].changeAt)
  assert.doesNotMatch(JSON.stringify(report),/private|npm|已修改|测试已运行/)
  const prior=f.db.get("SELECT id FROM workspace_tool_events WHERE run=? AND name='pwsh'",job.run)
  const repeated=f.db.sql('INSERT INTO workspace_tool_events(run,agent,slot,request,path,name,state,started,ended) '+
    'SELECT run,agent,slot,request,path,name,state,started,ended FROM workspace_tool_events WHERE id=?',prior.id)
  f.db.sql("INSERT INTO workspace_delivery_operations VALUES(?,'test')",repeated.lastInsertRowid)
  assert.equal((await references(job))[0].points[0].status,'unknown')
  f.db.sql("UPDATE project_references SET entry=json_set(entry,'$.completeAt',?) WHERE run=?",Date.now()+1000,job.run)
  assert.equal((await references(job))[0].points,undefined)
})

test('same-named inputs expose neither body nor assignment evidence',async t=>{
  const {f,save,start,references}=await setup(t)
  await save({scope:'group',text:'另一份同名资料'})
  const job=await start()
  assert.equal((await f.wait(job)).status,'blocked')
  assert.deepEqual(await references(job),[{name:'资料已不可用',status:'ambiguous'}])
  assert.equal(f.calls.length,0)
})

test('a changed requirement hides the previous evidence and affects only the actual dependency chain',async t=>{
  const {f,read,scope,doc,save}=await setup(t,'R1：编写交付文件')
  const flow=f.room.group.workflow
  const act=(op,p)=>flow.act({...scope,op,...p})
  const draft=await act('draft',{goal:'安排订单与库存核对',tasks:[
    {id:'reader',member:f.a,task:'必读订单导出设计'},
    {id:'other',member:f.b,task:'检查库存'},
    {id:'next',member:f.a,task:'整理结论',after:['reader']}]})
  await act('confirm',draft)
  await f.pending(2)
  const plan=()=>flow.list('main',f.team)[0]
  const inspect=()=>act('materialImpact',{id:plan().id,version:plan().version})
  const [job]=plan().tasks
  const tag=read(job,plan().anchor)
  const call=f.calls.find(c=>c.task.run===job.run)
  writeFileSync(join(prepare(f.db,call.task),'deliverables','report.md'),'可复核的正式交付内容')
  await f.deliver(job,'R1 已交付 deliverables/report.md '+tag)
  const before=await inspect()
  assert.deepEqual(before.required.map(x=>x.node),['reader'])
  assert.deepEqual(before.required[0].points,[{kind:'clause',label:'R1',status:'linked',file:'report.md',ordinal:1}])
  await save({...doc,version:1,text:'R1：新版内容'})
  const after=await inspect()
  assert.deepEqual(after.affected,['reader','next'])
  assert.deepEqual(after.required,[{node:'reader',name:title,version:'v1',current:'v2',status:'changed'}])
  assert.doesNotMatch(JSON.stringify(after.required),/report\.md|新版内容/)
})

test('the assignment view labels tool associations and missing column evidence separately',()=>{
  const src=readFileSync(new URL('../frontend/acceptance/references.js',import.meta.url),'utf8')
  const h=(type,props,...children)=>({type,props,children})
  const draw=runInNewContext(src+'\nrequiredEvidence129',{h,span:h,box:h,btn:h,format:String})
  const text=JSON.stringify(draw('main',{},[{name:title,status:'read',version:'v1',points:[
    {kind:'column',label:'订单号',status:'matched',file:'report.csv',ordinal:2},
    {kind:'column',label:'金额',status:'missing'},{kind:'clause',label:'R1',testAt:100,status:'linked'}
  ]},{name:'样表',status:'partial'}]))
  assert.match(text,/已分配 2 份.*完整读取 1 份.*已匹配表头.*第 2 版.*未找到该列.*有对应记录.*测试回执.*仅部分读取/u)
})
