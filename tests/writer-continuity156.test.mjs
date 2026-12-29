import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {installPolicy} from '../plugin/policy.js'
import {locations,saveBinding} from '../plugin/browser-locations.js'

const file='src/orders.txt',base='first=old\nmiddle\nlast=old\n'
const expected='first=new\nmiddle\nlast=new\n'
async function pair(t,{name=file,original=base,nativePolicy=true,cross=false,late=false,required=true}={}){
  const f=await mergeHost(t,{file:name,base:original,nativePolicy})
  const wf=f.room.group.workflow
  const job=(id,member)=>({id,member,task:(required?'必须修改 '+name:'调整订单')+' 第'+id+'处',writeScopes:[name]})
  const start=async(session,tasks)=>{
    const invoke=body=>wf.act({session,team:f.team,bindingId:f.room.workspace.route(session).bindingId,confirmed:true,...body})
    const draft=await invoke({op:'draft',goal:'协作修改订单',tasks:[...tasks,
      {id:'C',member:f.a,task:'只读核对结果',after:tasks.map(j=>j.id)}]})
    await invoke({...draft,op:'confirm',stepwise:false})
    return draft.id
  }
  const a=job('A',f.a),b=job('B',f.b)
  if(cross){
    const route=f.room.group.current('other')
    f.db.tx(()=>saveBinding(f.room,route,{path:f.repo,confirmed:true,scope:'session',locationVersion:locations(f.room,route).locationVersion}))
  }
  const id=await start('main',cross?[a]:[a,b]),right=cross?await start('other',[b]):id
  await f.pending(2)
  const leftJob=wf.runs(id).find(j=>j.node==='A'),rightJob=wf.runs(right).find(j=>j.node==='B')
  const x=f.agent(leftJob),y=f.agent(rightJob)
  if(cross)y.session.header.parentSession='other'
  await f.ok(x,'read')
  if(!late)await f.ok(y,'read')
  return {f,id,leftJob,rightJob,x,y}
}
async function tails(f,id,count){
  const wf=f.room.group.workflow
  await Promise.all(Array.from({length:4},()=>wf.wake('main')))
  assert.equal(wf.runs(id).filter(j=>j.node==='C').length,count)
}
const change=(f,actor,old_string,new_string)=>f.ok(actor,'edit',{old_string,new_string})

for(const cross of [false,true])for(const nativePolicy of [false,true])for(const mode of ['write','edit','late'])
test('verified peer change retains both receipts '+[cross,nativePolicy,mode],hostOptions,async t=>{
  const {f,id,leftJob,rightJob,x,y}=await pair(t,{cross,nativePolicy,late:mode==='late'})
  await change(f,x,'first=old','first=new')
  await f.ok(y,'read')
  if(mode==='write')await f.ok(y,'write',{content:expected})
  else await change(f,y,'last=old','last=new')
  assert.equal(f.text(),expected)
  assert.equal((await f.deliver(leftJob,'已修改首行')).status,'done')
  assert.equal((await f.deliver(rightJob,'已修改末行')).status,'done')
  await tails(f,id,1)
})

for(const mode of ['lost-origin','lost-followup','external','revert','confirmed'])
test('reassignment rechecks the exact retained version and both receipts '+mode,hostOptions,async t=>{
  const {f,id,leftJob,rightJob,x,y}=await pair(t)
  await change(f,x,'first=old','first=new')
  await f.ok(y,'read')
  if(mode==='revert')await change(f,y,'first=new','first=old')
  else await change(f,y,'last=old','last=new')
  await f.deliver(rightJob,'已完成')
  await f.restart()
  installPolicy(f.ctx,f.db,f.flow.health)
  await f.room.group.plan.recover()
  const next=await f.act(leftJob,'reassign',{target:f.b})
  await f.pending(3)
  if(mode.startsWith('lost-'))f.db.sql('DELETE FROM workspace_write_proofs WHERE event IN (SELECT id FROM workspace_tool_events WHERE run=?)',
    mode==='lost-origin'?leftJob.run:rightJob.run)
  if(mode==='external')writeFileSync(f.pathname,base)
  await f.ok(f.agent(next),'read')
  await f.ok(f.agent(next),'read')
  const ok=mode==='confirmed'
  assert.equal((await f.deliver(next,'已核对两处改动')).status,ok?'done':'blocked')
  await tails(f,id,ok?1:0)
  assert.equal(f.calls.length,ok?4:3)
  assert.equal(f.db.get("SELECT count(*) n FROM workspace_tool_events WHERE name IN ('write','edit')").n,2)
})

for(const required of [true,false])for(const access of ['items','items.length','rows','rows.length'])
test('contract on reread '+[required,access],hostOptions,async t=>{
  const original='function read(){return {items:[1],size:1}}\n\nfunction count(){return read().size}\n'
  const {f,id,leftJob,rightJob,x,y}=await pair(t,{name:'src/orders.js',original,required})
  await change(f,x,'items:[1]','rows:[1]')
  assert.equal((await f.deliver(leftJob,'已修改返回字段')).status,'done')
  await f.ok(y,'read')
  await change(f,y,'read().size','read().'+access)
  const ok=access.startsWith('rows')
  assert.equal((await f.deliver(rightJob,'已修改调用')).status,ok?'done':'blocked')
  if(!ok)assert.equal(f.room.group.control.summary('main',rightJob.run).code,'merge_business')
  await tails(f,id,ok?1:0)
})
