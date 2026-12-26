import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {projectReferences} from '../plugin/project-references.js'
import {projectContext} from '../plugin/project-context.js'
import {repositoryBinding} from '../plugin/repository-binding.js'
import {agentPresetId} from '../plugin/presets.js'
import {deliveryExcerpt,prerequisite} from '../plugin/group-history.js'
import {taskPrompt} from '../plugin/task-context.js'
import {referenceSummary85} from '../frontend/projects/metrics.mjs'

const title='退款口径',body='退回金额按实付金额扣除已用优惠后统计。'
function setup(t){
  const f=fixture(t),r=f.room.group.current('main')
  const identity={session:r.session,team:r.team,bindingId:r.bindingId}
  const save=(extra={})=>f.room.group.memory.act({...identity,op:'save',scope:'team',confirmed:true,title,text:body,...extra})
  const refs=(args={})=>projectReferences(f.room,{...identity,anchor:'u:q',...args})
  const prompt=()=>f.room.group.leaderContext(f.main.session)
  const read=async()=> (await f.call('group_knowledge',{query:title})).items[0]
  const remove=key=>f.room.group.mark({...identity,op:'delete',key,version:0,confirmed:true})
  return {f,r,save,refs,prompt,read,remove,identity}
}

test('provision, a real lookup and citation are distinct, recoverable facts scoped to an exact version',async t=>{
  const {f,save,refs,prompt,read}=setup(t)
  const {id}=await save()
  f.user('q','查知识库，说明退款口径')
  assert.ok(prompt().includes(body))
  const [entry]=(await refs()).items
  assert.deepEqual([entry.provided,entry.read,entry.cited],[true,false,false])
  assert.equal((await refs({id:entry.id})).detail.text,body)
  assert.equal((await refs()).items[0].read,false,'opening the panel is not an agent read')
  const result=await read()
  assert.match(result.citation,/^【资料#[0-9a-f]{16}】$/)
  assert.equal(result.text,body)
  const [looked]=(await refs()).items
  assert.deepEqual([looked.provided,looked.read,looked.cited],[true,true,false])
  assert.equal(looked.chars,body.length)
  await f.end('按实付金额统计。'+result.citation)
  assert.equal((await refs()).items[0].cited,true)
  await f.restart()
  assert.equal((await refs()).items[0].cited,true)
  await save({id,version:1,text:'退款和原价需要分开计入报表。'})
  const old=(await refs({id:entry.id})).detail
  assert.equal(old.status,'changed')
  assert.equal(old.cited,false)
  assert.equal(old.text,'')
  f.user('other','再次查看退款口径')
  const later=await read()
  assert.notEqual(later.citation,result.citation)
  await f.end('旧版引文 '+result.citation+'\n~~~\n'+later.citation+'\n~~~')
  assert.equal((await refs({anchor:'u:other'})).items[0].cited,false)
})

test('legacy provider flags do not count as read until a new tool lookup',async t=>{
  const {f,save,refs,prompt,read}=setup(t)
  await save()
  f.user('q','查知识库，说明退款口径')
  prompt()
  const [entry]=(await refs()).items
  f.room.db.sql("UPDATE project_references SET read=1,entry=json_remove(entry,'$.window','$.readAt') WHERE id=?",entry.id)
  const [legacy]=(await refs()).items
  assert.ok(legacy.legacy&&!legacy.read&&!legacy.cited&&!legacy.provided)
  await read()
  assert.equal((await refs()).items[0].read,true)
})

test('ordinary member continuations reuse only their own exact, provided window and permit explicit rereads',async t=>{
  const {f,r,save,refs}=setup(t)
  const {id}=await save()
  const authority='查知识库，整理退款'
  f.user('q',authority)
  const [a,b]=await f.send([item('整理退款'),item('整理退款','乙')])
  await f.pending(2)
  const g=f.room.group
  for(const c of f.calls)assert.ok(c.prompt.includes(body))
  const call=f.calls.find(c=>c.task.run===a.run)
  const again=()=>g.workerPrompt(call.task,call.member)
  const repeated=await again()
  assert.ok(!repeated.includes(body))
  assert.match(repeated,/退款口径.*已提供/)
  const info=await refs({run:a.run})
  assert.equal(info.optimization.reused,1)
  assert.match(referenceSummary85(info.optimization).detail,/沿用 1 处/)
  assert.ok(!info.items[0].read&&info.items[0].provided)
  const review=projectContext(g,r,call.member,'逐条复核退款',{member:true,authority,anchor:'u:q',run:a.run})
  assert.ok(review.includes(body))
  const {branch,task,member,request,signal}=call
  const session={id:branch,header:{id:branch,origin:'side',parentSession:'main',agentPreset:agentPresetId(member.id)},
    snapshotEvents:()=>[{type:'user/message',data:{source:{kind:'user',rpcId:request},content:[]}}]}
  const tools=new Map(),agent={session,ctx:{tools:{register(tool){tools.set(tool.name,tool);return ()=>tools.delete(tool.name)}}}}
  const dispose=g.install(agent,{task,request,signal})
  const fetch=async()=>JSON.parse(await tools.get('group_knowledge').execute({query:title},{agent,signal})).items[0]
  const read=await fetch()
  assert.equal(read.text,body)
  assert.deepEqual(await fetch(),read)
  dispose()
  await f.deliver(a,'退款金额已核实。'+read.citation)
  await f.deliver(b,'参考另一人的标记。'+read.citation)
  assert.equal((await refs({run:a.run})).items[0].cited,true)
  const [other]=(await refs({run:b.run})).items
  assert.equal(other.cited,false)
  assert.equal(other.read,false)
  await save({id,version:1,text:'改为退款按月归集，按支付渠道分列。'})
  const changed=projectContext(g,r,member,'整理退款',{member:true,authority,anchor:'u:q',run:a.run})
  assert.match(changed,/按月归集/)
  assert.doesNotMatch(changed,/已用优惠|已提供/)
})

test('same-title differences require distinct full texts and disappear when either source is revoked',async t=>{
  const {f,identity,save,prompt,refs}=setup(t)
  await save()
  const note=await save({text:'退款统一按原价金额进行核算。'})
  f.user('q','查知识库，说明退款口径')
  prompt()
  const initial=(await refs()).items
  assert.equal(initial.length,2)
  assert.ok(initial.every(i=>i.conflict&&!i.read&&i.provided))
  await f.room.group.memory.act({...identity,op:'pause',id:note.id,version:1,confirmed:true})
  const items=(await refs()).items
  assert.ok(items.every(i=>!i.conflict))
  const hidden=items.find(i=>i.status==='unavailable')
  assert.ok(!hidden.preview&&!hidden.provided&&!hidden.read&&!hidden.cited)
  assert.equal((await refs({id:hidden.id})).detail.text,'')
})

test('a locator reuses provided notes, never counts source names as reads, and exact ranges remain readable',async t=>{
  const {f,identity,save,prompt,refs,remove}=setup(t)
  const path=join(f.path,'repo'),file='refund.ts'
  mkdirSync(path)
  const original='const refund=123;\n'.repeat(1100)
  writeFileSync(join(path,file),original)
  const {revision}=await repositoryBinding(f.room,{...identity,op:'status'})
  await repositoryBinding(f.room,{...identity,op:'save',scope:'session',confirmed:true,revision,path})
  await save()
  f.user('q','核对退款接口代码和知识库')
  assert.ok(prompt().includes(body))
  const {materials}=await f.call('group_project',{op:'locate',query:'退款'})
  assert.match(materials,/退款口径.*已提供/)
  assert.ok(!materials.includes(body))
  const source=async()=> (await refs()).items.find(x=>x.name===file)
  const hint=await source()
  assert.ok(!hint.read&&!hint.provided)
  await assert.rejects(f.call('group_project',{op:'read',file}),/授权/)
  assert.equal((await source()).read,false)
  f.ctx.permissionPresets={current:()=>'danger-full-access'}
  const page=offset=>f.call('group_project',{op:'read',file,offset})
  const start=await page(0),next=await page(start.next)
  assert.equal(start.text+next.text,original)
  assert.equal((await source()).offset,start.next)
  assert.equal((await source()).partial,true)
  assert.deepEqual(await page(0),start)
  assert.equal((await source()).repeats,0)
  assert.deepEqual(await page(0),start)
  assert.equal((await source()).repeats,1)
  await f.end('结果见 '+start.citation)
  assert.equal((await source()).cited,true)
  await remove('u:q')
  const stale=(await refs({id:hint.id})).detail
  assert.ok(!stale.cited&&!stale.preview&&!stale.read)
  assert.equal(stale.text,'')
})

test('long replies expose compact verbatim findings and blockers with scoped access to the original',async t=>{
  const {f}=setup(t)
  const report=['开头 🚀'.repeat(900),'结论：已核对首页与汇总表','阻塞：历史订单缺少批次号','正文'.repeat(2500),'批次尾注'].join('\n')
  const summary=deliveryExcerpt(report,420)
  assert.ok(summary.length<=420&&summary.isWellFormed())
  for(const s of ['已核对首页与汇总表','历史订单缺少批次号','批次尾注'])assert.ok(summary.includes(s))
  assert.match(prerequisite({text:report,seq:3},1).text,/历史订单缺少批次号/)
  f.user('q','汇总说明')
  const [a]=await f.send([item('整理清单')])
  await f.pending(1)
  await f.end('已安排')
  await f.deliver(a,report)
  const [result]=parse(f.notices[0]).results
  assert.ok(result.partial&&result.result.length<=5000)
  assert.equal(result.compressed,true)
  assert.equal(result.originalLength,report.length)
  assert.match(result.result,/历史订单缺少批次号/)
  let original='',offset=0
  do{
    const part=await f.call('group_history',{source:result.source,offset})
    original+=part.text
    offset=part.next
  }while(offset)
  assert.equal(original,report)
})

test('long histories retain a representative update per branch and ignore untrusted later progress',()=>{
  const records=[{run:'b',text:'另一分工已收齐材料',kind:'progress',key:'p:0'},
    ...Array.from({length:50},(_,i)=>({run:'a',text:'统计进度 '+i,kind:'progress',key:'p:'+(i+1)})),
    {run:'a',text:'secret=不能注入',kind:'progress',key:'p:99'}]
  const shown=taskPrompt({original:{key:'u:q',text:'核对材料'},checks:new Set(),records,sources:[]})
  assert.match(shown,/统计进度 49/)
  assert.match(shown,/另一分工已收齐材料/)
  assert.doesNotMatch(shown,/不能注入|统计进度 48/)
})
