import {createRequire} from 'node:module'
import {randomUUID} from 'node:crypto'
import {need,Notice} from './notice.js'

// Scripts declare work. Only the normal group plan scheduler can launch it.
// A private workflow scope never delegates to a live DSH subagent service.
const route='agent-teams-script-checkpoint'
const unavailable={get:()=>undefined,close:async()=>{}}
const privateEngines=new WeakMap()
const checkpoint={
  getProvider:name=>name===route?{name}:undefined,
  startActivation({provider,prompt,agentOptions,outputSchema,signal}){
    signal.throwIfAborted()
    need(provider===route&&!agentOptions&&!outputSchema&&prompt.length===1&&
      prompt[0]?.type==='text'&&prompt[0].text==='checkpoint','工作流脚本不能直接启动成员')
    // One PTC round trip supplies a turn boundary, NOT a model execution.
    return {childId:randomUUID(),dispose:async()=>{},result:Promise.resolve({
      stopReason:'completed',output:[{type:'text',text:'ready'}]
    })}
  }
}
export function createScriptEngine(ctx){
  try{
    const load=createRequire(ctx.get('profileContext')?.installAnchor??import.meta.url)
    const Engine=load('@deepseek-ai/dsh-workflow-ptc').default
    if(typeof Engine?.prototype?.start!=='function')return unavailable
    const scope=ctx.isolate('workflowEngine')
    if(scope===ctx||scope.get('workflowEngine')!==undefined)return unavailable
    let isolated
    const owner=scope.inject(['ptcRuntime','sandboxPolicy','workingDirectory'],child=>{
      if(child.ptcRuntime.sandboxMode===undefined||child.ptcRuntime.language!=='typescript')return
      const policy=child.sandboxPolicy
      const local=child.isolate('subagents').isolate('sandboxPolicy')
      if(local.get('subagents')!==undefined||local.get('sandboxPolicy')!==undefined)return
      local.provide('subagents',checkpoint)
      local.provide('sandboxPolicy',{defaultMode:'read-only',resolve({session}){
        const {workspaceRoot}=policy.resolve({session})
        return {workspaceRoot,sessionId:session.id,mode:'read-only'}
      }})
      isolated=local
      local.effect(()=>()=>{if(isolated===local)isolated=undefined})
      local.plugin(Engine,{provider:route,maxTotalAgents:1})
    })
    let closing
    const handle={
      get(){
        const ownerScope=isolated
        const engine=closing?undefined:ownerScope?.get('workflowEngine')
        if(engine)privateEngines.set(engine,()=>!closing&&isolated===ownerScope)
        return engine
      },
      close(){return closing??=Promise.resolve(owner.dispose())}
    }
    ctx.effect(()=>handle.close)
    return handle
  }catch{return unavailable}
}

// The engine owns parsing, isolation, and execution. The guest only receives
// the approved names, arguments and completed summaries, never model settings,
// workflow tickets, file access grants, or the host's database object.
function body(source){
  return `
'use strict'
const tick=globalThis.agent, report=globalThis.log, setPhase=globalThis.phase
const {input,params,members,receipts}=globalThis.args
const records=new Map(receipts.map(r=>[r.id,r]))
const steps=[], seen=new Set()
let issue, pending=false, reports=0
const next=Promise.withResolvers()
const wait=new Promise(()=>{})
function fail(text){ issue=text; throw Error(text) }
function declare(entry,...rest){
  if(rest.length||!entry||typeof entry!=='object'||Object.keys(entry).some(k=>!['id','member','task'].includes(k)))
    fail('agent 只接受含 id、member 和 task 的对象')
  const {id,member,task}=entry
  if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,32}$/.test(id))fail('步骤编号仅支持 1 至 32 位字母、数字、短横线和下划线')
  if(seen.has(id))fail('步骤编号重复 '+id)
  if(seen.size>=128)fail('工作流最多可请求 128 项分工')
  if(!members.includes(member))fail('请指定当前团队的固定成员，步骤 '+id)
  if(typeof task!=='string'||!task.trim()||task.length>4000)fail('步骤任务为空或超过 4000 字，步骤 '+id)
  seen.add(id)
  steps.push({id,member,task:task.trim()})
  const saved=records.get(id)
  if(saved){
    if(saved.member!==member||saved.task!==task.trim())fail('已完成步骤的成员或任务已变化，步骤 '+id)
    return Promise.resolve(saved.result)
  }
  // Never throw a pause through user try/catch or convert it to a null
  // delivery. All other ready branches drain before the host RPC returns.
  if(!pending){
    pending=true
    tick('checkpoint',{label:'整理就绪分工'}).then(status=>{
      if(status!=='ready')next.reject(Error('工作流检查点失败'))
      else next.resolve({steps,waiting:true})
    },next.reject)
  }
  return wait
}
function note(send,message){
  if(typeof message!=='string'||message.length>512||++reports>128)fail('工作流日志或阶段名称超限')
  send(message)
}
function fanOut(functions){
  if(!Array.isArray(functions)||functions.length>4096)fail('请提供最多 4096 项的并行列表')
  return Promise.all(functions.map(async fn=>fn()))
}
function pipelineItems(items,...stages){
  if(!Array.isArray(items)||!stages.length||stages.some(fn=>typeof fn!=='function'))fail('请检查流水线的输入和步骤')
  return fanOut(items.map((item,i)=>async()=>{
    let value=item
    for(const fn of stages)value=await fn(value,item,i)
    return value
  }))
}
Object.assign(globalThis,{agent:declare,parallel:fanOut,pipeline:pipelineItems,
  phase:title=>note(setPhase,title),log:message=>note(report,message),args:{input,params,members:[...members]}})
const script=(async()=>{
${source}
})().then(value=>{
  if(pending)fail('请使用 await 等待所有分工完成')
  return {steps,waiting:false,value:value===undefined?null:value}
})
const result=await Promise.race([script,next.promise])
if(issue)throw Error(issue)
return result
`
}

function step(entry,members){
  const {id,member,task}=entry??{}
  need(typeof id==='string'&&/^[A-Za-z0-9_-]{1,32}$/.test(id),'工作流步骤编号无效')
  need(typeof member==='string'&&members.has(member),'固定成员已变化，请检查工作流')
  need(typeof task==='string'&&task.trim()===task&&task&&task.length<=4000,'工作流步骤内容无效')
  return {id,member,task}
}

const within=(data,bytes)=>Buffer.byteLength(JSON.stringify(data))<=bytes
export async function executeScript({engine,parent,source,input='',params={},members,receipts=[],signal,name='工作流',onStart}){
  signal?.throwIfAborted()
  need(privateEngines.get(engine)?.()&&parent?.session&&parent.id===parent.session.id,'DSH 只读工作流引擎或主会话暂不可用')
  need(typeof source==='string'&&source.trim()&&Buffer.byteLength(source)<=65536,'工作流正文为空或超过 64 KiB')
  need(Array.isArray(members)&&members.every(m=>typeof m==='string'&&m.trim())&&
    new Set(members).size===members.length,'固定成员名称重复或无效')
  const roster=new Set(members)
  need(Array.isArray(receipts)&&receipts.length<=128,'工作流回执数量超限')
  const done=new Map()
  for(const r of receipts){
    const item=step(r,roster)
    need(typeof r.result==='string'&&!done.has(item.id),'工作流回执缺失或重复')
    done.set(item.id,{...item,result:r.result})
  }
  const args={input,params,members,receipts:[...done.values()]}
  need(within(args,4*1024*1024),'工作流参数和回执合计超过 4 MiB')
  const timeout=AbortSignal.timeout(12000)
  const combined=signal?AbortSignal.any([signal,timeout]):timeout
  let run,outcome
  try{
    run=engine.start({parent,signal:combined,args,script:body(source),subagentProvider:route,maxTotalAgents:1,
      meta:{name:'team-script',description:String(name).trim().slice(0,100)||'工作流'}})
    onStart?.(run.id)
    outcome=await run.result
  }catch(error){
    signal?.throwIfAborted()
    if(error.code==='SCRIPT_PARSE')throw new Notice('工作流语法错误，'+error.message.slice(0,200))
    throw new Notice('DSH 工作流启动失败，请检查只读运行环境')
  }finally{await run?.dispose()}
  signal?.throwIfAborted()
  need(!timeout.aborted,'工作流脚本运行超时')
  need(outcome?.stopReason==='completed','工作流脚本执行失败，'+String(outcome?.error||'运行已中断').split('\n')[0].slice(0,240))
  // Validate every declaration outside the guest. Untrusted script output
  // can neither invent a delivery nor drop an earlier completed assignment.
  const {steps,waiting,value}=outcome.value??{}
  need(Array.isArray(steps)&&steps.length<=128,'工作流返回的步骤无效')
  const requests=[],seen=new Set()
  for(const row of steps){
    const entry=step(row,roster)
    need(!seen.has(entry.id),'工作流步骤编号重复')
    seen.add(entry.id)
    const old=done.get(entry.id)
    if(!old)requests.push(entry)
    else need(entry.member===old.member&&entry.task===old.task,'已完成步骤的成员或任务已变化')
  }
  need([...done.keys()].every(id=>seen.has(id)),'工作流未复用全部已完成步骤，请核对分支条件')
  need(waiting===(requests.length>0),'工作流返回的检查点与分工不一致')
  if(requests.length)return {requests,value:null}
  need(value!==undefined&&within(value,65536),'工作流返回值为空或超过 64 KiB')
  return {requests,value}
}
