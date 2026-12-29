import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {requiredWrites} from '../plugin/required-writes.js'
import {mergeRules,mergeVerdict} from '../plugin/merge-constraints.js'
import {writeCheckpoint} from '../plugin/write-proof.js'

const file='src/a.txt',other='src/b.txt',optional='src/maybe.txt'
const instruction='必须同时修改 '+file+' 和 '+other
const receipt=(f,job)=>f.room.group.control.summary('main',job.run)
const pathFor=(f,path)=>join(f.repo,path)
const read=(f,a,path)=>f.ok(a,'read',{file_path:pathFor(f,path)})
async function edit(f,a,path,from='old',to='new'){
  await read(f,a,path)
  return f.ok(a,'edit',{file_path:pathFor(f,path),old_string:from,new_string:to})
}

test('obligations come from explicit write instructions, never an optional list or history',()=>{
  for(const s of [instruction,'修改 src/a.txt、src/b.txt','请把 src/a.txt 和 src/b.txt 都改为新内容',
    '更新 ./src/a.txt，更新 src\\b.txt','edit both src/a.txt and src/b.txt',
    'src/a.txt 和 src/b.txt 均须更新','必须同时修改src/a.txt与src/b.txt',
    '必改文件：\x60src/a.txt\x60，\x60src/b.txt\x60'])assert.deepEqual(requiredWrites(s),[file,other],s)
  for(const s of ['可选修改 src/a.txt 和 src/b.txt','只读检查 src/a.txt 和 src/b.txt','修改 src/a.txt 或 src/b.txt',
    '检查 src/a.txt 及 src/b.txt 的修改建议','> '+instruction,'禁止修改 src/a.txt 和 src/b.txt',
    '必须修改 deliverables/a.txt 和 artifacts/b.txt','如有需要，按需修改 src/a.txt 和 src/b.txt',
    'inspect src/a.txt and src/b.txt','\x60\x60\x60\n'+instruction+'\n\x60\x60\x60'])assert.deepEqual(requiredWrites(s),[],s)
  assert.deepEqual(requiredWrites('更新两个文件',[instruction]),[file,other])
  assert.deepEqual(requiredWrites('必须修改 src/a.txt，必要时更新 src/b.txt'),[file])
  assert.deepEqual(requiredWrites('必须修改 src/a.txt，src/b.txt 可选'),[file])
  assert.deepEqual(requiredWrites('必须修改 src/a.txt，若需要修改 src/b.txt'),[file])
})

test('literal checks compare actual numbers and never evaluate code or guess an ambiguous pair',()=>{
  const limit=mergeRules('修改下限',[],'下限不得高于上限')
  const verdict=(body,rules=limit)=>mergeVerdict(rules,'policy.js',body)
  assert.equal(verdict('const priceMin = -1.5;\nconst priceMax = -1.5;'),'passed')
  assert.equal(verdict('const MIN_PRICE = 8;\nconst MAX_PRICE = 7;'),'conflict')
  assert.equal(verdict('const from = 8;\nconst to = 8;',mergeRules('调整',['from < to'])),'conflict')
  assert.equal(mergeVerdict(mergeRules('调整',['业务约束：total >= reserved']),'stock.json','{"reserved":6,"total":7}'),'passed')
  for(const text of ['const low = getLow();\nconst high = 1;', '/* const min = 1; const max = 2; */',
    'const min = 8 - 7;\nconst max = 7;','const source = "min=1;max=2";','low=1;high=2;min=3;max=4',
    'min=1e309;max=2','min=9007199254740993;max=9007199254740992'])assert.equal(verdict(text),'unknown')
  assert.equal(verdict('total=0;',mergeRules('合并日志',[],'最大库存不能小于最低库存')),'unrelated')
})

async function batch(t,{task=instruction,acceptance,scopes=[file,other,optional],base='old\n'}={}){
  const f=await mergeHost(t,{file,base})
  writeFileSync(pathFor(f,other),'old\n')
  writeFileSync(pathFor(f,optional),'old\n')
  const wf=f.room.group.workflow
  const plan=await f.call('group_plan',{op:'draft',goal:'调整内容',tasks:[
    {id:'A',member:'甲',task,writeScopes:scopes,acceptance},
    {id:'B',member:'乙',task:'生成清单',after:['A']}]})
  await f.pending(1)
  const [job]=wf.runs(plan.id)
  return {f,wf,job,a:f.agent(job)}
}

for(const outcome of ['omitted','read','other','same','reverted','drift','lost','ok'])test('verify each target on delivery, '+outcome,hostOptions,async t=>{
  const {f,wf,job,a}=await batch(t)
  await edit(f,a,file)
  if(outcome==='read')await read(f,a,other)
  if(outcome==='other')await edit(f,a,optional)
  if(outcome==='same'){
    await read(f,a,other)
    await f.ok(a,'write',{file_path:pathFor(f,other),content:'old\n'})
  }
  if(['reverted','drift','lost','ok'].includes(outcome))await edit(f,a,other)
  if(outcome==='reverted')await edit(f,a,other,'new','old')
  if(outcome==='drift')writeFileSync(pathFor(f,other),'different\n')
  if(outcome==='lost')f.db.sql('DELETE FROM workspace_write_proofs WHERE event=(SELECT max(id) FROM workspace_tool_events WHERE run=?)',job.run)
  const result=await f.deliver(job,'两个文件都已更新，验证通过。')
  assert.equal(result.status,outcome==='ok'?'done':'blocked')
  await Promise.all(Array.from({length:6},()=>wf.wake('main')))
  if(outcome==='ok')await f.pending(2)
  else{
    assert.equal(f.calls.length,1)
    assert.equal(receipt(f,job).code,'writer_required')
    assert.match(JSON.stringify(result.messages),/必改文件待核对.*src\/b.txt/)
  }
  assert.equal(f.text(),'new\n')
})

test('a confirmed reassignment can preserve the first verified file and finish only the missing portion',hostOptions,async t=>{
  const {f,wf,job,a}=await batch(t,{task:'更新对应文件',acceptance:[instruction],scopes:['src']})
  await edit(f,a,file)
  assert.equal((await f.deliver(job,'已完成')).status,'blocked')
  const more=await f.act(job,'reassign',{target:f.b})
  await f.pending(2)
  const b=f.agent(more)
  await read(f,b,file)
  await edit(f,b,other)
  assert.equal((await f.deliver(more,'验收1：通过 | 已补齐并复核')).status,'done')
  await wf.wake('main')
  await f.pending(3)
  assert.equal(f.text(),'new\n')
  assert.equal(readFileSync(pathFor(f,other),'utf8'),'new\n')
  assert.equal(f.audit.filter(x=>x.phase==='guard'&&x.name==='edit').length,2)
})

test('a replacement cannot inherit missing targets by reporting success or reading unchanged originals',hostOptions,async t=>{
  const {f,wf,job}=await batch(t)
  assert.equal((await f.deliver(job,'未改')).status,'blocked')
  const more=await f.act(job,'retry')
  await f.pending(2)
  await read(f,f.agent(more),file)
  await read(f,f.agent(more),other)
  assert.equal((await f.deliver(more,'已核对')).status,'blocked')
  await wf.wake('main')
  assert.equal(f.calls.length,2)
})

test('the scope can contain optional files and canonical spellings of the required file',hostOptions,async t=>{
  const {f,job,a}=await batch(t,{task:'必须修改 ./src/a.txt 和 src\\a.txt，按需修改 src/b.txt'})
  await edit(f,a,file)
  assert.equal((await f.deliver(job,'修改完毕')).status,'done')
})

test('an explicit large edit has a bounded live proof without granting recovery',hostOptions,async t=>{
  const {f,job,a}=await batch(t,{base:'old\n'+'x'.repeat(2*1024*1024)})
  await f.ok(a,'read',{limit:1})
  await f.ok(a,'edit',{old_string:'old',new_string:'new'})
  await edit(f,a,other)
  assert.equal(writeCheckpoint(f.db,job.run).unconfirmed,1)
  assert.equal((await f.deliver(job,'修改完毕')).status,'done')
})

const limits='src/booking.js'
const text=(lo,hi)=>'export const lowerBound = '+lo+';\n\nexport const upperBound = '+hi+';\n'
async function pair(t,high,{early=false,task='必须修改 '+limits,goal='下限不能大于上限',acceptance,leftOnly=false}={}){
  const f=await mergeHost(t,{file:limits,base:text(1,90)})
  const wf=f.room.group.workflow
  const plan=await f.call('group_plan',{op:'draft',goal,tasks:[
    {id:'A',member:'甲',task:task+' 的下限',writeScopes:[limits],acceptance},
    {id:'B',member:'乙',task:task+' 的上限',writeScopes:[limits],acceptance:leftOnly?undefined:acceptance},
    {id:'C',member:'丙',task:'根据调整后的区间生成清单',after:['A','B']}]})
  await f.pending(2)
  const [left,right]=wf.runs(plan.id)
  const a=f.agent(left),b=f.agent(right)
  await Promise.all([read(f,a,limits),read(f,b,limits)])
  await f.ok(a,'edit',{old_string:'lowerBound = 1',new_string:'lowerBound = 50'})
  if(early)assert.equal((await f.deliver(left,'验收1：通过 | 已更新下限')).status,'done')
  await f.ok(b,'write',{content:text(1,high)})
  assert.equal(f.text(),text(50,high))
  return {f,wf,left,right,a,b}
}

for(const high of [40,70])test('a criterion on the first author follows the same workflow and merged version, '+high,hostOptions,async t=>{
  const {f,wf,right}=await pair(t,high,{early:true,task:'调整',goal:'变更日程',acceptance:['lowerBound <= upperBound'],leftOnly:true})
  const result=await f.deliver(right,'检查完毕')
  assert.equal(result.status,high<50?'blocked':'done')
  await wf.wake('main')
  await f.pending(high<50?2:3)
})

test('read-only reviewers do not inherit the author’s file obligations from acceptance',hostOptions,async t=>{
  const {f,job}=await batch(t,{task:'只读核对已有文件',acceptance:[instruction],scopes:[]})
  assert.equal((await f.deliver(job,'验收1：通过 | 已核对')).status,'done')
})

for(const early of [true,false])for(const high of [40,70])test('explicit same-file writes and automatic merge, early='+early+' high='+high,hostOptions,async t=>{
  const {f,wf,left,right}=await pair(t,high,{early})
  if(!early)assert.equal((await f.deliver(left,'已修改')).status,'done')
  const result=await f.deliver(right,'验证通过')
  assert.equal(result.status,high<50?'blocked':'done')
  await wf.wake('main')
  if(high>=50)await f.pending(3)
  else{
    assert.equal(f.calls.length,2)
    assert.equal(receipt(f,right).code,'merge_business')
    assert.match(JSON.stringify(result.messages),/合并业务待核对.*booking.js.*违反/)
  }
})

for(const fix of ['unsupported','unrelated','drift','reread','corrected','reassigned'])test('merge requires evidence on the final file, '+fix,hostOptions,async t=>{
  const {f,wf,right,b}=await pair(t,fix==='unsupported'?'computeLimit()':fix==='drift'?70:30,
    {early:true,task:'更新',goal:'调整日程',acceptance:['lowerBound <= upperBound']})
  if(fix==='unrelated')await f.ok(b,'write',{file_path:pathFor(f,optional),content:'checked'})
  if(fix==='drift')writeFileSync(f.pathname,text(50,20))
  if(fix==='reread')await read(f,b,limits)
  if(fix==='corrected')await edit(f,b,limits,'upperBound = 30','upperBound = 80')
  assert.equal((await f.deliver(right,'验收1：通过 | 已完成且测试通过')).status,fix==='corrected'?'done':'blocked')
  if(fix==='reassigned'){
    const next=await f.act(right,'reassign',{target:f.a})
    await f.pending(3)
    await edit(f,f.agent(next),limits,'upperBound = 30','upperBound = 80')
    assert.equal((await f.deliver(next,'验收1：通过 | 已核对并修正')).status,'done')
  }
  await wf.wake('main')
  if(['corrected','reassigned'].includes(fix))await f.pending(fix==='corrected'?3:4)
  else assert.equal(f.calls.length,2)
})
