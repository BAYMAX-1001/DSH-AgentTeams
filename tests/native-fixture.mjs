import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {Store} from '../plugin/store.js'
import {Flow} from '../plugin/flow.js'
import {installPolicy} from '../plugin/policy.js'
import {agentPresetId} from '../plugin/presets.js'

export const models=['lead','group','alpha','beta'].map(model=>({provider:'local',model,efforts:[]}))

export function fixture(t,{depth=2,capacity=4,answer=()=>({}),running}={}){
  const dir=mkdtempSync(join(tmpdir(),'dsh-native-unit-'))
  const db=new Store(dir)
  const ids=models.map(({model})=>db.save({kind:'agent',name:model,provider:'local',model,policy:'inherit'},models))
  const [leader,group,alpha,beta]=ids
  const owner=db.save({kind:'team',name:'test',leader,members:ids.map(id=>({id}))},models)
  const roots=new Map(),sessions=new Map(),listeners=new Map(),calls=[],summaries=[],guards=[]
  let active=0,peak=0,disposed=0
  const ctx={
    on(event,fn,opts){
      if(!listeners.has(event))listeners.set(event,[])
      listeners.get(event)[opts?.prepend?'unshift':'push'](fn)
    },
    get(name){return ctx[name]},
    tools:{guard(fn){guards.push(fn)}},
    workingDirectory:{get:session=>session.header.cwd},
    sessionController:{
      async resolveAgent(id){return {agent:roots.get(id)}},
      async rename(){}
    },
    subagents:{
      maxActiveSubagents:capacity,
      resolveMaxDepth:()=>depth,
      getProvider:name=>name==='spawn'?{continuable:true,inheritsParentContext:false,
        capabilities:{agentOptions:true,agentPreset:true,depthLimit:true}}:undefined,
      rootOf:agent=>roots.get(agent.id),
      capacityOf:()=>({running:active,limit:capacity}),
      async startActivation(spec){
        assert.equal(spec.provider,'spawn')
        assert.equal(spec.delivery,'caller')
        assert.equal(spec.maxDepth,depth)
        assert.ok(roots.has(spec.parent.id)||sessions.get(spec.parent.id)?.live)
        assert.ok(active<capacity)
        const {childId:id,agentOptions,agentPreset,parent,cwd}=spec
        const header={id,parentSession:parent.id,agentPreset,cwd,origin:'subagent',delegationDepth:(parent.session.header.delegationDepth||0)+1}
        assert.ok(header.delegationDepth<=depth)
        const session={id,header},agent={id,session},controller=new AbortController()
        const call={...spec,agent,live:true}
        calls.push(call)
        sessions.set(id,call)
        const accepted='msg-'+randomUUID()
        const messages=[{id:accepted,source:{kind:'agent-message',senderSessionId:parent.id},content:spec.prompt}]
        const payload={agent,messages,signal:controller.signal,modelSelection:agentOptions}
        const dispatch=i=>listeners.get('agent/pre-step')[i]?.(payload,()=>dispatch(i+1))??Promise.resolve({kind:'enter',messages})
        peak=Math.max(peak,++active)
        const result=(async()=>{
          try{
            const decision=await dispatch(0)
            if(decision.kind!=='enter')return {stopReason:'refusal',output:[]}
            call.promptText=decision.messages.flatMap(m=>m.content.map(b=>b.text)).join('\n')
            const gate=(name,args={})=>guards[0]({name,agent,arguments:args})
            call.policy={file:gate('read',{file_path:'shared/data.txt'}),outside:gate('read',{file_path:'../private'}),write:gate('write'),shell:gate('run_code'),spawn:gate('subagent'),board:gate('team_task_update'),send:gate('send_message')}
            const {timeout=5,stopReason='completed',source=agentOptions,text='result-'+agentOptions.model}=await answer(call)
            running?.(call)
            await delay(timeout,null,{signal:controller.signal})
            const output=[{type:'text',text}]
            for(const fn of listeners.get('session/event'))fn(session,{type:'assistant/message',seq:7,data:{message:{content:output,source},usage:{inputTokens:5,outputTokens:2}}})
            return {stopReason,output}
          }catch(e){
            if(controller.signal.aborted)return {stopReason:'aborted',output:[]}
            throw e
          }finally{
            active--
            call.live=false
          }
        })()
        return {childId:id,name:'agent-'+calls.length,messageId:accepted,result,async dispose(){disposed++;controller.abort();await result}}
      }
    }
  }
  const runtime={
    ctx,
    team:{leaderSession:async()=>'fixed-team'},
    presets:{ensureAgentById:async id=>agentPresetId(id)},
    async createBranch(parentSession,cwd,agentPreset){
      const id='root-'+randomUUID()
      roots.set(id,{id,session:{id,header:{id,origin:'side',parentSession,cwd,agentPreset}}})
      return {sessionId:id}
    },
    async request(task,a,text){summaries.push(text);return {text:'summary',provider:a.provider,model:a.model}}
  }
  const flow=new Flow(db,runtime)
  installPolicy(ctx,db)
  const tree={owner,mode:'tree',text:'overall',tree:[
    {agent:group,parent:leader,text:'group-task'},
    {agent:alpha,parent:group,text:'alpha-task'},
    {agent:beta,parent:group,text:'beta-task'}
  ]}
  const batch={owner,mode:'batch',text:'repeat',batch:['task1','task2','task3','task4','task5'],workers:[alpha,beta],limit:2}
  const finish=async id=>{
    await flow.active.get(id)?.job
    return flow.native.decorate(db.detail(id))
  }
  t.after(async()=>{await flow.close();db.close();rmSync(dir,{recursive:true,force:true})})
  return {db,flow,ctx,ids,group,leader,alpha,beta,owner,calls,summaries,roots,tree,batch,finish,
    get peak(){return peak},get active(){return active},get disposed(){return disposed}}
}
