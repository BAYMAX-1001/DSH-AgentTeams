import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import {fixture} from './dispatch-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {agentPresetId} from '../plugin/presets.js'
import {installPolicy} from '../plugin/policy.js'

export const hostOptions={skip:!process.env.DSH_BIN&&'Set DSH_BIN to the local DSH entry point',timeout:30000}

// Real DSH tools, versioned local file operations and execution pipeline.
// Only host routing, user decisions and the model transport are simulated.
export async function mergeHost(t,{base='const first=1;\nconst second=2;\n',extras=['丙','丁'],file='src/orders.js',nativePolicy=true,nativeReadLimits=false,beforePolicy,separateWorkspace=false,sharedRepo,unbound=false}={}){
  const req=createRequire(process.env.DSH_BIN)
  const load=name=>import(pathToFileURL(req.resolve('@deepseek-ai/'+name)))
  const {ToolExecutionPipeline,executeToolBatch}=await load('dsh-tools/pipeline')
  const {Context}=await load('cordis')
  const {LocalFileSystem}=await load('dsh-fs-local')
  const toolFs=await load('dsh-tool-fs')
  const observations=nativePolicy&&await load('dsh-fs-observation-policy')
  const f=fixture(t,{extras,separateWorkspace,workspacePath:unbound?sharedRepo:undefined})
  const {ctx,hooks}=f
  // Shared fixtures pre-seed once before launching independent DSH workers.
  const repo=f.repo=sharedRepo??join(f.path,'repo')
  f.file=file
  f.pathname=join(repo,file)
  mkdirSync(dirname(f.pathname),{recursive:true})
  if(!sharedRepo)writeFileSync(f.pathname,base)
  f.text=()=>readFileSync(f.pathname,'utf8')
  const fs=f.fs=new LocalFileSystem(new Context(),{cwd:repo,diffBasisMaxBytes:1048576})
  const audit=f.audit=[],native={},tools=new Map()
  const record=(phase,exec)=>audit.push({phase,name:exec.name,callId:exec.callId,session:exec.agent?.session.id})
  ctx.workingDirectory={get:s=>s.header.cwd,ensure:async agent=>agent.session.header.cwd}
  ctx.fs=fs
  // A Cordis service lookup can return a fresh proxy for the same provider.
  ctx.get=name=>name==='fs'?new Proxy(fs,{}):name==='approval'?{
    async request(query){
      record('approval',{...query,name:query.toolName})
      return f.approve?.(query)??'rejected'
    }
  }:undefined
  ctx.emit=(name,...args)=>{
    native[name]?.(...args)
    hooks[name]?.(...args)
  }
  ctx.waterfall=(...args)=>{
    if(typeof args[0]!=='string')args.shift()
    const name=args.shift()
    const fallback=args.pop(),exec=args[0]
    if(name.startsWith('tools/'))record(name,exec)
    const next=()=>native[name]?native[name](...args,fallback):fallback()
    const policy=()=>name==='tools/pre-execute'&&f.gate?f.gate(exec,next):next()
    return hooks[name]?hooks[name](...args,policy):policy()
  }
  ctx.events={dispatch:(_,[,name])=>hooks[name]?[hooks[name]]:[]}
  ctx.logger={warn:message=>assert.fail(message)}
  ctx.tools.register=tool=>tools.set(tool.name,tool)
  ctx.tools.checkGuards=exec=>{
    record('guard',exec)
    const reason=hooks.guard(exec)
    if(reason)return {kind:'deny',reason}
  }
  if(nativePolicy)observations.apply({effect(){},on(name,fn){native[name]=fn}})
  toolFs.apply({...ctx,inject(){}},{read:true,write:true,edit:true,applyPatch:false,readImage:false,
    ...nativeReadLimits?toolFs.Config({readImage:false,applyPatch:false}):
      {readLimit:2000,readMaxLineLength:4000,readMaxBytes:1048576,readStreamMinSize:1048576}})
  const pipeline=new ToolExecutionPipeline(ctx,tools)
  const invoke=async input=>{
    const entry=await pipeline.prepare(input)
    const outcome=entry.kind==='dispatch'?await pipeline.dispatch(entry.exec):entry
    return pipeline.complete(entry.exec,outcome)
  }
  f.invokeNative=invoke
  ctx.tools.execute=async input=>{
    for(const call of input.calls)record('nested',{name:call.name,callId:call.id,agent:input.agent})
    return executeToolBatch(input,pipeline)
  }
  beforePolicy?.(f)
  installPolicy(ctx,f.db,f.flow.health)
  const route=f.room.group.current('main')
  if(!unbound)f.db.tx(()=>saveBinding(f.room,route,{path:repo,confirmed:true,scope:'session',locationVersion:locations(f.room,route).locationVersion}))
  f.user('q','核对订单导出')
  const actors=new Map()
  f.agent=job=>{
    if(actors.has(job.run))return actors.get(job.run)
    const {branch,member,request,task}=f.calls.find(c=>c.task.run===job.run)
    const cwd=f.db.detail(task.id).cwd
    mkdirSync(cwd,{recursive:true})
    const actor={id:branch,ctx,session:{id:branch,header:{id:branch,origin:'side',parentSession:'main',cwd,agentPreset:agentPresetId(member.id)},
      snapshotEvents:()=>[{type:'user/message',data:{source:{kind:'user',rpcId:request}}}]}}
    actors.set(job.run,actor)
    return actor
  }
  let id=0
  f.run=(agent,name,args={},signal=AbortSignal.timeout(10000))=>
    invoke({agent,name,callId:'native-'+(++id),arguments:{file_path:f.pathname,...args},signal})
  f.ok=async(...args)=>{
    const result=await f.run(...args)
    assert.equal(result.isError,false,result.error?.message)
    return result
  }
  return f
}
