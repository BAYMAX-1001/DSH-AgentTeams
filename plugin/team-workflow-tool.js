import {createHash,randomUUID} from 'node:crypto'
import {need} from './notice.js'

// Only an installed team session may consume this definition. Never enable
// the general-purpose host workflow provider for a team, even temporarily.
const installed=new WeakMap()
const stale='工作流所属会话、成员或分工已变化，请核对当前任务。'
export const isTeamWorkflow=exec=>exec.name==='workflow'&&installed.has(exec.agent?.session)

const guide='workflow 使用隔离的 DSH 引擎执行前台脚本。用 args 传数据，支持 phase、log、parallel、pipeline 和 return。文件操作用本人的 read、edit、write。'
const ownerGuide='需要成员时用 group_plan 编排依赖。workflow 的 agent("任务",{label:"固定成员名"}) 只向原计划入口提交一批就绪分工，返回提交凭据。多阶段脚本请用已启用的团队工作流。'
const memberGuide='用 await agent("任务",{label:"固定成员名"}) 等待团队子任务，省略第二个参数使用本人临时副本。parallel 同时最多执行三个。不得指定其他模型。子任务只能在本步骤声明的文件范围内读后写，外发等操作交给负责人。'
const leafGuide='已到团队委派第二级。只能用脚本处理数据，不得再次派单。只读写本分工允许的资料，不能执行命令或外发。'
export const teamWorkflowGuide=(member,leaf=false,allowed=true)=>guide+(leaf?leafGuide:member?
  allowed?memberGuide:'当前成员仅可在本步骤内执行工作流计算，分工请交给负责人。':ownerGuide)

export function installTeamWorkflow(group,agent,branch,run){
  const tools=agent.ctx.tools
  const session=agent.session
  const handle={group,branch}
  // A host may already provide the name. Its validated calls take the
  // same private route in tools/execute as calls to the local definition.
  const exists=tools.getAll?.(agent)?.some(t=>t.name==='workflow')
  const dispose=exists?null:tools.register({
    name:'workflow',description:teamWorkflowGuide(!!branch,run?.request.startsWith('["group",')&&JSON.parse(run.request)[4]==='workflow-child',
      branch?.task.snap.agents.find(m=>m.id===run?.member)?.allowDelegate),
    parameters:{type:'object',additionalProperties:false,required:['script','meta'],properties:{
      script:{type:'string',description:'JavaScript 函数体，最后用 return 返回可序列化结果。'},
      meta:{type:'object',additionalProperties:true,required:['name','description'],properties:{
        name:{type:'string'},description:{type:'string'}}},
      args:{type:'object',additionalProperties:true},run_in_background:{type:'boolean'}
    }},
    output:{schema:{type:'object',additionalProperties:true},render:(_,v)=>[{type:'text',text:JSON.stringify(v.result)}]},
    execute(){throw Error('团队工作流调度器未就绪。')}
  })
  installed.set(session,handle)
  return ()=>{
    if(installed.get(session)===handle)installed.delete(session)
    dispose?.()
  }
}

// Retain no script, arguments, tool result or raw call ID. The private
// engine attests the absence of child requests, never the guest's output.
export function computationStamp(request,id,args){
  if(!request||typeof id!=='string'||!id||typeof args?.script!=='string'||args.run_in_background)return
  return createHash('sha256').update(JSON.stringify([request,id,args.script,args.args??{},args.meta])).digest('hex')
}

export async function teamWorkflow(room,exec,authorize,computed){
  const {agent,arguments:args}=exec,session=agent.session
  const handle=installed.get(session)
  need(handle&&handle.group===room.group,stale)
  const {group,branch}=handle
  const signal=AbortSignal.any([exec.signal,branch?.signal].filter(Boolean))
  const scope=()=>{
    signal.throwIfAborted()
    need(!room.closing&&installed.get(session)===handle&&agent.session===session&&authorize(),stale)
    const now=group.scope(agent,branch)
    need(!now.notice,stale)
    return now
  }
  const key=s=>JSON.stringify([s.sid,s.binding,s.anchor,s.snap.id,s.actor.id,s.parent,s.snap.agents.map(m=>[m.id,m.name,m.enabled,m.revision])])
  const first=scope(),initial=key(first)
  const names=first.snap.agents.filter(m=>m.enabled&&m.id!==first.snap.leader).map(m=>m.name)
  const members=names.filter((name,i)=>names.indexOf(name)===i&&names.lastIndexOf(name)===i)
  need(!args.run_in_background,'团队内的脚本在前台运行，请移除 run_in_background。后台分工请使用团队计划。')
  need(typeof args.script==='string'&&args.script.trim()&&Buffer.byteLength(args.script)<=64000,'工作流正文为空或过长。')
  const {executeScript}=await import('./external-script.js')
  let runId,agentsStarted=0
  const receipts=[],source=adapt(args.script,branch?first.actor.name:null)
  let packet
  for(;;){
    need(key(scope())===initial,stale)
    packet=await executeScript({engine:group.external?.engine.get(),parent:agent,members,receipts,signal,
      name:args.meta.name,params:args.args??{},source,onStart:id=>{runId=id}})
    need(key(scope())===initial,stale)
    if(!branch||!packet.requests.length)break
    need(receipts.length+packet.requests.length<=16,'一个工作流最多请求 16 项子任务。')
    const {submitChildBatch}=await import('./child-workflow.js')
    const batch=await submitChildBatch(group,agent,branch,packet.requests,signal)
    agentsStarted+=batch.agentsStarted
    receipts.push(...batch.receipts)
  }
  let result=packet.value
  if(packet.requests.length){
    // Never invoke workflow.act with panel privileges. Route the proposed
    // assignments through the actual group_plan tool including all guards,
    // approvals, user-turn checks, deduplication and fixed-member validation.
    const id='workflow-'+randomUUID()
    const draft={op:'draft',goal:args.meta.description||args.meta.name,tasks:packet.requests.map(t=>({...t,after:[]}))}
    const batch=await group.ctx.tools.execute({agent,signal,toolStep:exec.toolStep,
      calls:[{type:'tool-call',id,name:'group_plan',arguments:JSON.stringify(draft)}]})
    const one=batch.results[0]
    need(one?.callId===id&&one.result,stale)
    if(one.result.isError)return one.result
    result={plan:one.result.value,notice:'已通过团队计划入口处理本批分工，请按实际回执核对。未执行脚本后续阶段，不要重新派单。'}
  }
  if(branch&&!packet.requests.length&&!receipts.length&&!agentsStarted)computed?.(exec,branch)
  return {isError:false,value:{kind:'foreground',runId,agentsStarted,result}}
}

// Preserve the native args object. The existing private engine accepts only
// checkpoint RPCs. Its host also verifies the roster and every task after
// the guest returns, irrespective of how the script constructs its request.
function adapt(source,self){
  return `
let serial=0
const enqueue=globalThis.agent
const invoke=(task,opts={})=>{
  if(typeof task==='object'&&task!==null)return enqueue(task)
  if(!opts||typeof opts!=='object'||Array.isArray(opts)||Object.keys(opts).some(k=>!['label','phase'].includes(k)))
    throw Error('请用 label 指定团队内的固定成员，不能指定模型或新建智能体。')
  const name=opts.label===undefined?${JSON.stringify(self)}:opts.label
  if(typeof name!=='string')throw Error('请用 label 指定团队内的固定成员。')
  return enqueue({id:'step'+(++serial),member:name,task})
}
const inputArgs=globalThis.args.params
globalThis.args=inputArgs
globalThis.agent=invoke
return await (async()=>{
`+source+`
})()
`
}
