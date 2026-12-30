import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {writeFileSync,readFileSync} from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {locations,saveBinding} from '../plugin/browser-locations.js'
const file='src/orders.txt',other='src/report.txt',base='first=old\nlast=old\n'
const kinds=['direct','mention','plan']
const pairs=kinds.flatMap(a=>kinds.map(b=>[a,b]))
for(const [first,second] of pairs)for(const variant of ['same','different','peer','dir']){
 test(first+' -> '+second+' '+variant,hostOptions,async t=>{
  const f=await mergeHost(t,{file,base})
  writeFileSync(join(f.repo,other),base)
  const issued=[]
  async function assign(kind,num){
   const member=num===2&&['peer','dir'].includes(variant)?'乙':'甲'
   const path=num===2&&variant==='different'?other:file
   const task='修改 '+path+' 的 '+(num===1?'first':'last')
   const scope=variant==='dir'?'src':path
   if(kind==='plan'){
    const p=await f.call('group_plan',{op:'draft',goal:'更新订单'+num,tasks:[{id:'A',member,task,writeScopes:[scope]}]})
    issued.push(p.id)
   }else if(kind==='direct') await f.send([{member,task,writeScopes:[scope]}])
   else await f.room.sessionPost('main',{text:'@'+member+' '+task,writeScopes:[scope]})
  }
  await assign(first,1)
  await f.pending(1)
  await f.end('已提交')
  f.user('two',(second==='plan'?'再创建一个独立计划':'另有新的独立需求')+'，更新订单末行')
  observeTeamInput(f.room.group,f.main.session,f.events.at(-1).data,{warn:assert.fail})
  await assign(second,2)
  await wait(20)
  const n=f.calls.length
  const reason=f.db.get('SELECT reason FROM group_workflow_wait WHERE workflow=?',issued.at(-1)||'')?.reason
  const q=f.db.get('SELECT count(*) n FROM group_writer_queue').n
  const finish=async (i,field,path)=>{
   const c=f.calls[i], j={run:c.task.run,thread:c.task.id}, a=f.agent(j)
   await f.ok(a,'read',{file_path:join(f.repo,path)})
   await f.ok(a,'edit',{file_path:join(f.repo,path),old_string:field+'=old',new_string:field+'=new'})
   assert.equal((await f.deliver(j,'已修改 '+field)).status,'done')
  }
  await finish(0,'first',file)
  for(let k=0;k<80&&f.calls.length<2;k++)await wait(10)
  const queued=variant!=='peer'
  assert.equal(n,queued?1:2)
  assert.equal(q,Number(queued&&second!=='plan'))
  if(queued&&second==='plan')assert.match(reason,variant==='dir'?/并行修改/:/指定成员空闲/)
  assert.equal(f.calls.length,2)
  await finish(1,'last',variant==='different'?other:file)
  assert.equal(f.text(),variant==='different'?'first=new\nlast=old\n':'first=new\nlast=new\n')
  if(variant==='different')assert.equal(readFileSync(join(f.repo,other),'utf8'),'first=old\nlast=new\n')
  assert.equal(f.calls.length,2)
 })
}
async function plan(f,sid,member,path,field){
 const wf=f.room.group.workflow
 const act=args=>wf.act({session:sid,team:f.team,bindingId:f.room.workspace.route(sid).bindingId,confirmed:true,...args})
 const draft=await act({op:'draft',goal:'核对订单'+field,tasks:[{id:'W',member,task:'修改 '+path+' 的 '+field,writeScopes:[path]}]})
 return act({...draft,op:'confirm',stepwise:false})
}
async function finish(f,i,field,path=file,sid='main'){
 const c=f.calls[i],j={run:c.task.run,thread:c.task.id},a=f.agent(j)
 a.session.header.parentSession=sid
 await f.ok(a,'read',{file_path:join(f.repo,path)})
 await f.ok(a,'edit',{file_path:join(f.repo,path),old_string:field+'=old',new_string:field+'=new'})
 assert.equal((await f.deliver(j,'已完成')).status,'done')
}
test('waiting direct vs fresh plan',hostOptions,async t=>{
 const f=await mergeHost(t,{file,base})
 writeFileSync(join(f.repo,'report.txt'),base)
 const [a,b]=await f.send([{member:'甲',task:'修改 '+file+' 的 first',writeScopes:['src']},{member:'乙',task:'修改 '+file+' 的 last',writeScopes:['src']}])
 await f.pending(1)
 assert.equal(f.db.get('SELECT COUNT(*) n FROM group_writer_queue').n,1)
 await f.end('已提交')
 f.user('other-task','另建一个计划，派乙修改 report.txt 的 first')
 await plan(f,'main',f.b,'report.txt','first')
 await wait(50)
 await finish(f,0,'first')
 await wait(40)
 assert.equal(f.calls.length,2)
 assert.equal(f.calls.filter(c=>c.member.id===f.b&&f.flow.active.has(c.task.id)).length,1)
 assert.equal(f.room.group.control.summary('main',b.run).code,'member_wait')
 await finish(f,1,'first','report.txt')
 await f.pending(3)
 assert.equal(f.calls[2].task.run,b.run)
 await finish(f,2,'last')
 assert.equal(f.text(),'first=new\nlast=new\n')
})
test('same agent across main sessions',hostOptions,async t=>{
 const f=await mergeHost(t,{file,base})
 const route=f.room.group.current('other')
 f.db.tx(()=>saveBinding(f.room,route,{path:f.repo,confirmed:true,scope:'session',locationVersion:locations(f.room,route).locationVersion}))
 await plan(f,'main',f.a,file,'first')
 await f.pending(1)
 await plan(f,'other',f.a,file,'last')
 await wait(20)
 await f.pending(2)
 await finish(f,0,'first')
 await finish(f,1,'last',file,'other')
 assert.equal(f.text(),'first=new\nlast=new\n')
})
