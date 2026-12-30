import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {workflow,job} from './plan-setup19.mjs'
import {fixture,record,worker,timeout,completed} from './checkpoint-fixture19.mjs'
import {host} from './checkpoint-host19.mjs'
import {DshRuntime} from '../plugin/runtime.js'
import {agentPresetId} from '../plugin/presets.js'
for(const reason of [completed,timeout,{kind:'interrupted'}])for(const n of [0,1,3,8]){
 test('recover live workflow from branch receipt '+reason.kind+' '+n,async t=>{
  const f=await workflow(t),first=f.calls[0],branch=fixture()
  const {provider,model}=first.member
  Object.assign(worker,{provider,model})
  const message={role:'user',id:'m-'+first.request,source:{kind:'user',rpcId:first.request},content:[{type:'text',text:first.prompt}]}
  const seedEvents=record([],{reason,message})
  const tail=seedEvents.splice(-3)
  const h=await host(t,{sessionId:first.branch,seedEvents,settings:{modelPolicies:[{provider,model,thresholdRatio:0.8,headroomTokens:8192,maxTokens:4096,retainTokens:4096}]}})
  for(let i=0;i<n;i++){
   if(i)h.chunks()
   assert.ok(await h.compact())
  }
  for(const e of tail)h.session.append(e.type,e.data,{surfaceOp:e.surfaceOp})
  branch.events.push(...h.session.snapshotEvents())
  branch.session.id=first.branch
  Object.assign(branch.session.header,{id:first.branch,parentSession:'main',agentPreset:agentPresetId(first.member.id)})
  branch.ctx.agents=new Map([[first.branch,branch.agent]])
  branch.agent.model.current=()=>first.member
  let inspected=0,err=''
  f.flow.runtime.inspectRequest=async(...args)=>{
    inspected++
    try{return await new DshRuntime(branch.ctx,f.db).inspectRequest(...args)}
    catch(e){err=e.resume?.reason||e.message;throw e}
  }
  await f.restart()
  await Promise.all([f.room.group.workflow.recover(),f.room.group.workflow.recover()])
  for(let i=0;i<350&&f.calls.length<2&&f.db.detail(job(first).thread).status!=='blocked';i++)await delay(10)
  const row=f.db.detail(job(first).thread)
  assert.equal(inspected,1)
  assert.equal(branch.prompts.length+branch.followups.length,0)
  assert.equal(f.calls.length,2)
  if(reason===completed){
   assert.equal(row.status,'done')
   assert.equal(f.calls[1].member.id,f.b)
   assert.equal(err,'')
  }else{
   assert.equal(f.calls[1].task.run,first.task.run)
   assert.equal(f.calls[1].branch,first.branch)
   assert.equal(err,reason===timeout?'TIMEOUT':'INTERRUPTED')
  }
 })
}
