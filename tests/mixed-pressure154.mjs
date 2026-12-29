import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
const names=['甲','乙'],ids=['A','B'],path='src/limits.js',other=['src/first.txt','src/second.txt']
const format=(lo,hi)=>'const minQty = '+lo+';\n\nconst maxQty = '+hi+';\n'
const limit=Number(process.env.MIXED_LIMIT||96)
let count=0
for(const nativePolicy of [true,false])for(const method of ['edit','write'])for(const early of [false,true])for(const reverse of [false,true])for(const hi of [80,40])for(const omit of [-1,0,1]){
 if(++count>limit)break
 test('mixed '+[nativePolicy,method,early,reverse,hi,omit].join('/'),hostOptions,async t=>{
  const f=await mergeHost(t,{file:path,base:format(1,100),nativePolicy})
  const files=other.map(x=>join(f.repo,x))
  files.forEach(file=>writeFileSync(file,'old\n'))
  const wf=f.room.group.workflow
  const plan=await f.call('group_plan',{op:'draft',goal:'业务约束 minQty <= maxQty',tasks:[
   ...ids.map((id,i)=>({id,member:names[i],task:'必须同时修改 '+path+' 和 '+other[i]+'。',writeScopes:[path,other[i]]})),
   {id:'C',member:'丙',task:'汇总订单结果',after:ids}]})
  await f.pending(2)
  const jobs=ids.map(id=>wf.runs(plan.id).find(x=>x.node===id)),actors=jobs.map(f.agent)
  await Promise.all(actors.map(a=>f.ok(a,'read')))
  await Promise.all(actors.map(async(a,i)=>{
    await f.ok(a,'read',{file_path:files[i]})
    if(omit!==i)await f.ok(a,'edit',{file_path:files[i],old_string:'old',new_string:'done'+i})
  }))
  const order=reverse?[1,0]:[0,1],status=[]
  const deliver=async i=>{status[i]=(await f.deliver(jobs[i],'两个文件均已更改，检查已通过。')).status}
  for(const i of order){
    await f.ok(actors[i],method,method==='edit'?{old_string:i?'maxQty = 100':'minQty = 1',new_string:i?'maxQty = '+hi:'minQty = 60'}:{content:i?format(1,hi):format(60,100)})
    if(early)await deliver(i)
  }
  if(!early)for(const i of order)await deliver(i)
  const expected=hi>=60&&omit===-1
  await Promise.all(Array.from({length:32},()=>wf.wake('main')))
  if(expected)await f.pending(3)
  await delay(20)
  assert.equal(f.text(),format(60,hi))
  for(const i of order)assert.equal(readFileSync(files[i],'utf8'),omit===i?'old\n':'done'+i+'\n')
  if(omit>=0)assert.equal(status[omit],'blocked')
  if(hi<60)assert.equal(status[order[1]],'blocked')
  assert.equal(f.calls.length,expected?3:2)
  assert.equal(wf.runs(plan.id).filter(j=>j.node==='C').length,Number(expected))
 })
}
