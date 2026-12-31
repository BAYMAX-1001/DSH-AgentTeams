// Run actual DSH PTC plans. Only the model adapter and host routing are local.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {setImmediate as tick,setTimeout as delay} from 'node:timers/promises'
import {nativePlanRunner} from '../plugin/native-workflow.js'
import {providerName} from '../plugin/native-workflow-provider.js'
import {workerHost} from './compaction-host.mjs'
import {submitChildren} from '../plugin/child-workflow.js'

export async function until(done){
  for(let i=0;i<1000&&!done();i++)await delay(10)
  assert.ok(done(),'workflow did not advance')
}

export async function lifecycle(f){
  const load=createRequire(process.env.DSH_BIN)
  const {Context}=load('@deepseek-ai/cordis')
  const ctx=new Context(),starts=[],children=[]
  ctx.provide('profileContext',{installAnchor:load.resolve('@deepseek-ai/dsh/package.json')})
  ctx.provide('workingDirectory',{ensure:async()=>f.repo})
  ctx.provide('sandboxPolicy',{defaultMode:'read-only',resolve:({session})=>({
    mode:'read-only',workspaceRoot:f.repo,sessionId:session.id
  })})
  ctx.provide('sessionProjections',{register:async()=>({stateOf:()=>({})})})
  ctx.provide('agents',f.ctx.agents)
  for(const name of ['fs-local','subprocess-local','sandbox-local','ptc-runtime-node','subagent'])
    await ctx.plugin(load('@deepseek-ai/dsh-'+name).default,{})
  ctx.on('workflow/start',({meta})=>starts.push(meta.name))
  ctx.on('subagent/start',({provider})=>children.push(provider),{global:true})
  const runner=f.flow.runtime.nativeWorkflow=nativePlanRunner(ctx,f.db)
  await tick()
  return {starts,children,runner,async close(){
    await f.flow.close()
    await runner.close()
    await ctx.fiber.dispose()
    delete f.flow.runtime.nativeWorkflow
  }}
}

export const entry=c=>({run:c.task.run,thread:c.task.id})
export const childRows=(f,parent)=>f.db.all(
  'SELECT j.parent,j.run,s.thread,s.member,s.request,t.status FROM group_jobs j JOIN team_session_runs s ON s.run=j.run JOIN threads t ON t.run=j.run WHERE j.parent=? ORDER BY s.rowid',
  parent.task.run)

export async function start(f,env,{write=false,session='main',approve=false}={}){
  await f.end('已核对订单。')
  const w=f.room.group.workflow
  const act=p=>w.act({session,team:f.team,bindingId:f.room.workspace.route(session).bindingId,confirmed:true,...p})
  const node={id:'Owner',member:f.a,task:'请用工作流核对订单和库存。'}
  if(write)Object.assign(node,{task:'请用工作流核对并修改 '+f.file+' 的订单标题。',writeScopes:[f.file]})
  const draft=await act({op:'draft',goal:'订单核对',tasks:[node]})
  await act({...draft,op:'confirm',stepwise:false})
  if(approve){
    await until(()=>w.runs(draft.id).some(r=>r.status==='approval')||f.calls.some(c=>c.task.planId===draft.id))
    const [row]=w.runs(draft.id)
    if(row.status==='approval')f.flow.approve(row.thread,row.run,'plan',true)
  }
  await until(()=>f.calls.some(c=>c.task.planId===draft.id))
  const parent=f.calls.find(c=>c.task.planId===draft.id)
  assert.ok(env.starts.includes('agent-teams-batch'))
  assert.ok(env.children.length&&env.children.every(p=>p===providerName))
  assert.equal(env.runner.stats().fallback,0)
  return parent
}

export async function checkpoint(t,f,call){
  const h=await workerHost(t,f,call)
  const actor=f.agent(call.task)
  actor.session.snapshotEvents=()=>h.session.snapshotEvents()
  const compact=async(n=3)=>{
    for(let k=0;k<n;k++){
      if(h.requests.length)h.chunks()
      assert.ok(await h.compact())
      assert.equal(h.session.deriveMessages()[0].source.kind,'compact-checkpoint')
    }
  }
  return {actor,compact,async close(){
    h.dispose()
    f.ctx.agents.delete(call.branch)
    await h.ctx.fiber.dispose()
  }}
}

// A repeated activation may return a cached delivery or an in-flight notice.
// A notice is not an authorization to issue a second request.
export function invoke(f,parent,requests,extraSignal){
  const {task,request,signal}=parent
  const combined=extraSignal?AbortSignal.any([signal,extraSignal]):signal
  return submitChildren(f.room.group,f.agent(task),{task,request,signal},requests,combined)
}
export function begin(f,parent,requests,extraSignal){
  const result=invoke(f,parent,requests,extraSignal)
  const early=result.then(()=>assert.fail('workflow returned before delivery'))
  early.catch(()=>{})
  return {result,async received(count){
    await Promise.race([early,until(()=>childRows(f,parent).length>=count&&f.calls.length>=1+count)])
    const runs=childRows(f,parent).map(r=>r.run)
    const calls=f.calls.filter(c=>runs.includes(c.task.run))
    assert.equal(calls.length,count)
    return calls
  }}
}
