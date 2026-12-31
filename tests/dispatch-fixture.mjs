import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setImmediate as tick} from 'node:timers/promises'
import {Store} from '../plugin/store.js'
import {Flow} from '../plugin/flow.js'
import {TeamRoom} from '../plugin/teamroom.js'
import {teamPresetId} from '../plugin/presets.js'
import {installPolicy} from '../plugin/policy.js'
import {TaskWindows} from '../plugin/task-windows.js'
import {MemberHealth} from '../plugin/member-health.js'

export const item=(task,member='甲')=>({task,member})
export const parse=m=>JSON.parse(m.content[0].text.split('\n')[1])
export const reason={kind:'completed'}

// Real Flow, SQLite and team bindings. Only the DSH driver and provider are
// simulated, so jobs, approvals, public messages and receipt checks stay real.
export function fixture(t,{approval=false,extras=[],dispatchMode='direct',freshMain=false,separateWorkspace=false,workspacePath}={}){
  const models=['负责人','甲','乙',...extras].map(model=>({model,provider:'test',efforts:[],image:true}))
  const path=mkdtempSync(join(tmpdir(),'team-dispatch41-'))
  const agents=new Map(),calls=[],events=[],notices=[],hooks={},tools=new Map(),restores=[]
  const ws={id:'work',path:workspacePath??path,sessionIds:['main','other']}
  if(separateWorkspace){
    ws.path=join(path,'repo')
    mkdirSync(ws.path)
  }
  const ctx={agents,sessions:{get:id=>agents.get(id)?.session},on(name,fn){hooks[name]=fn},
    tools:{guard(fn){hooks.guard=fn}},workspaceRegistry:{get:()=>ws,list:()=>[ws],archivedSessionIds:[]},
    sessionQuery:{async observeSession(id){return {header:originals.get(id).session.header,[Symbol.dispose](){}}}},
    sessionController:{async resolveAgent(id){
      restores.push(id)
      const agent=originals.get(id)
      agents.set(id,agent)
      return {agent}
    }}}
  const f={path,calls,events,notices,ctx,restores,hooks,models}
  const runtime={ctx,catalog:async()=>models,request:async(task,member,prompt,image,signal,request)=>{
    const branch='side-'+task.id
    f.db.sql('INSERT OR IGNORE INTO links VALUES(?,?,?)',task.id,member.id,branch)
    const session={id:branch,header:{id:branch,origin:'side',parentSession:task.parentSession}}
    task.groupControl.sending(task,member,request,{session})
    task.groupControl.received(task.run,request,session,{type:'user/message',data:{source:{rpcId:request}}})
    const output=Promise.withResolvers()
    calls.push({task,member,request,prompt,image,signal,output,branch})
    const text=await Promise.race([output.promise,new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))])
    signal.throwIfAborted()
    if(text instanceof Error)throw text
    return {text,model:member.model,provider:member.provider,sessionId:branch,tokens:11}
  }}
  const start=()=>{
    const db=f.db=new Store(path)
    const flow=f.flow=new Flow(db,runtime)
    const room=f.room=new TeamRoom(db,runtime,{},ctx)
    room.flow=flow
    flow.team=room
    flow.windows=new TaskWindows(flow,room.workspace)
    flow.health=new MemberHealth(room)
    f.dispatch=room.group.dispatch
    installPolicy(ctx,db)
  }
  start()
  const [leader,a,b,...others]=models.map(m=>f.db.save({...m,kind:'agent',name:m.model,policy:'inherit'},models))
  const team=f.db.save({name:'测试',kind:'team',leader,members:[leader,a,b,...others].map(id=>({id})),approval,dispatchMode},models)
  const originals=new Map()
  for(const id of ws.sessionIds){
    const session={id,header:{id,cwd:ws.path,agentPreset:teamPresetId(team)},snapshotEvents:()=>id==='main'?events:[]}
    const agent={session,id,status:'idle',inbox:{nextTurn:[],nextStep:[]},model:{current:()=>models[0]},
      ctx:{tools:{register(d){tools.set(d.name,d);return ()=>tools.delete(d.name)}}},
      followup(m){
        assert.equal(this.id,'main')
        assert.equal(this.status,'idle')
        notices.push(m)
        log('agent/inbox/spliced',{target:'next-turn',inserted:[m]})
        this.status='running'
        log('turn/start')
        f.dispatch.claim({agent:this,message:m})
        log('user/message',m)
      }}
    originals.set(id,agent)
    agents.set(id,agent)
    f.room.workspace.usePreset(session,team,freshMain&&id==='main')
  }
  const main=agents.get('main')
  const log=(type,data={})=>events.push({type,data,time:Date.now(),seq:events.length})
  const close=async()=>{
    f.dispatch.close()
    f.dispose()
    await f.flow.close()
    await f.flow.health.close()
    await f.room.close()
    f.db.close()
  }
  f.dispose=f.room.group.install(main)
  f.restart=async({dormant=false}={})=>{
    await close()
    start()
    f.dispose=f.room.group.install(main)
    if(dormant)agents.delete(main.id)
    await f.flow.recover()
    await f.dispatch.recover()
    await tick()
  }
  f.user=(id,text,parts=[])=>{
    if(main.status!=='running')log('turn/start')
    main.status='running'
    const message={id,role:'user',source:{kind:'user'},content:[{type:'text',text},...parts]}
    f.dispatch.claim({agent:main,message})
    log('user/message',message)
  }
  f.end=async(text,why=reason,{announce=true}={})=>{
    if(text)log('assistant/message',{message:{id:randomUUID(),content:[{type:'text',text}]}})
    log('turn/end',{reason:why})
    main.status='idle'
    if(announce)f.dispatch.idle(main)
    await tick()
  }
  f.call=async(name,args,callId=randomUUID(),signal)=>JSON.parse(await tools.get(name).execute(args,{agent:main,callId,signal}))
  f.send=(tasks,...params)=>f.call('group_mention',{tasks},...params)
  f.guard=name=>hooks.guard({agent:main,name,arguments:{}})
  f.pending=async n=>{
    for(let i=0;i<30&&calls.length<n;i++)await tick()
    assert.equal(calls.length,n)
  }
  f.wait=async r=>{
    await f.flow.active.get(r.thread)?.job
    await tick()
    return f.db.detail(r.thread)
  }
  f.deliver=(r,text)=>{
    calls.find(c=>c.task.run===r.run).output.resolve(text)
    return f.wait(r)
  }
  f.act=async(r,op,extra={})=>{
    const control=f.room.group.control
    const row=control.row('main',r.run)
    return control.act({session:'main',team,bindingId:f.room.workspace.route('main').bindingId,run:r.run,thread:r.thread,
      version:control.receipt(row,f.db.snapshot(team)).version,op,confirmed:true,...extra})
  }
  f.state=r=>f.db.get('SELECT * FROM group_dispatches WHERE run=?',r.run)
  t.after(async()=>{await close();rmSync(path,{recursive:true,force:true})})
  return Object.assign(f,{main,team,a,b,leader,log,tools})
}
