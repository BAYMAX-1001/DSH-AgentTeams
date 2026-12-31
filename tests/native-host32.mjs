// DSH_BIN=/path/to/@deepseek-ai/dsh/lib/bin.js node tests/native-host32.mjs [--without-ptc]
// Real Web profile, group_plan tool, SQLite claims and PTC. Only the model is simulated.
import assert from 'node:assert/strict'
import {listenFixture,reserveWebPort} from './workflow-loopback37.mjs'
import {execFileSync, spawn} from 'node:child_process'
import {once} from 'node:events'
import {existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {createRequire} from 'node:module'
import {relative, resolve} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {setTimeout as delay} from 'node:timers/promises'

const root=resolve(import.meta.dirname,'..')
const cli=process.env.DSH_BIN?resolve(process.env.DSH_BIN):
  resolve(createRequire(import.meta.url).resolve('@deepseek-ai/dsh/package.json'),'../lib/bin.js')
const version=JSON.parse(readFileSync(resolve(cli,'../../package.json'),'utf8')).version
const baseline=process.argv.includes('--baseline')
const withoutPTC=process.argv.includes('--without-ptc')
assert.ok(!baseline||!withoutPTC,'--baseline targets the pre-integration plugin')
const tasks=[
  {id:'A',member:'订单员',task:'核对订单行数 ORDER32'},
  {id:'B',member:'库存员',task:'核对库存行数 STOCK32'},
  {id:'C',member:'订单员',task:'汇总两份核对结果 JOIN32',after:['A','B']}
]
const goal='核对订单与库存'
const requests=[]
let drafted=false, fixtureError
const gates={A:Promise.withResolvers(),B:Promise.withResolvers()}
const teamTools=process.argv.includes('--team-tools')?await import('./workflow-tools35.mjs'):null
const model=createServer(async(req,res)=>{
  if(req.method==='HEAD'&&req.url==='/health')return res.writeHead(204,{connection:'close'}).end()
  try{
    const chunks=[]
    for await(const chunk of req)chunks.push(chunk)
    const {model,messages,tools}=JSON.parse(Buffer.concat(chunks))
    if(teamTools)return teamTools.reply({model,messages,tools,res})
    const prompt=JSON.stringify(messages)
    const issue=model==='coder'&&!drafted&&prompt.includes('NATIVE32')
    if(issue){
      assert.ok(tools.some(t=>t.function.name==='group_plan'))
      drafted=true
    }
    const node=model==='coder'?'lead':prompt.match(/当前动作：([ABC]) · /u)?.[1]
    assert.ok(node,'worker prompt must identify its plan node')
    if(node!=='lead'){
      assert.equal(model,node==='B'?'stock':'vision')
      assert.ok(prompt.includes(tasks.find(t=>t.id===node).task))
      assert.ok(!prompt.includes('固定团队分工\\n'),'native ticket in member prompt')
      if(node==='C'){
        assert.ok(prompt.includes('订单共 33 行。'))
        assert.ok(prompt.includes('库存共 44 行。'))
      }
    }
    requests.push({node,model})
    await gates[node]?.promise
    const output={lead:'已安排核对。',A:'订单共 33 行。',B:'库存共 44 行。',C:'已核实订单 33 行、库存 44 行。'}[node]
    const delta=issue?{tool_calls:[{index:0,id:'call_plan32',type:'function',function:{
      name:'group_plan',arguments:JSON.stringify({op:'draft',goal,tasks})
    }}]}:{content:output}
    const base={id:'chatcmpl-fixture32',object:'chat.completion.chunk',created:Math.floor(Date.now()/1000),model}
    res.writeHead(200,{'content-type':'text/event-stream'})
    for(const [part,finish_reason] of [[{role:'assistant',...delta},null],[{},issue?'tool_calls':'stop']])
      res.write('data: '+JSON.stringify({...base,choices:[{index:0,delta:part,finish_reason}]})+'\n\n')
    res.end('data: [DONE]\n\n')
  }catch(error){
    fixtureError=error
    res.writeHead(500).end()
  }
})

async function until(label,read,timeout=30000){
  const end=Date.now()+timeout
  do{
    if(fixtureError)throw fixtureError
    if(server&&(server.exitCode!=null||server.signalCode!=null))throw Error('DSH exited')
    const result=await read()
    if(result)return result
    await delay(100)
  }while(Date.now()<end)
  assert.fail('Timed out waiting for '+label)
}

mkdirSync(resolve(root,'.sandbox'),{recursive:true})
const tmp=realpathSync.native(mkdtempSync(resolve(root,'.sandbox/host32-')))
const home=resolve(tmp,'home'),cwd=resolve(tmp,'work'),watch=resolve(tmp,'observer')
const trace=resolve(tmp,'workflow.jsonl')
const events=()=>existsSync(trace)?readFileSync(trace,'utf8').split('\n').slice(0,-1).map(line=>JSON.parse(line)):[]
const env={DSH_HOME:home,DSH_AGENTS_HOME:resolve(home,'agents'),AGENT_TEAMS_FIXTURE_KEY:'test-only',
  NO_PROXY:'localhost,127.0.0.1',no_proxy:'localhost,127.0.0.1',HOME:home,USERPROFILE:home,
  npm_config_offline:'true',npm_config_cache:resolve(tmp,'npm-cache')}
for(const key of ['PATH','SystemRoot','ComSpec','PATHEXT','TEMP','TMP','TMPDIR','LANG'])
  if(process.env[key])env[key]=process.env[key]
let server,output='',snapshot
try{
  for(const dir of [cwd,home,watch])mkdirSync(dir)
  // This second bundle only subscribes to DSH events. No change to AgentTeams or the engine.
  writeFileSync(resolve(watch,'package.json'),JSON.stringify({name:'dsh-native-observer-32',version:'1.0.0',
    type:'module',main:'index.js',dsh:{bundle:{patch:'./cordis.patch.yml'}}}))
  writeFileSync(resolve(watch,'cordis.patch.yml'),'- insert:\n    - id: observer32\n      name: dsh-native-observer-32\n')
  writeFileSync(resolve(watch,'index.js'),`
    import {appendFileSync} from 'node:fs'
    export function apply(ctx){
      const write=row=>appendFileSync(${JSON.stringify(trace)},JSON.stringify(row)+'\\n')
      write({name:'ready'})
      ctx.on('session/event',(s,e)=>{
        if(e.type==='turn/end'&&e.data?.reason?.kind==='error')
          write({name:'turn-error',session:s.id,error:e.data.reason.error?.message?.slice(0,240)})
      },{global:true})
      for(const name of ['start','phase','agent-start','agent-end','end'])
        ctx.on('workflow/'+name,({id,meta},data)=>write({name,id,workflow:meta.name,data}),{global:true})
      for(const name of ['subagent/start','subagent/end'])
        ctx.on(name,({id,runId,provider,parentSessionId,stopReason})=>
          write({name,id,runId,provider,parentSessionId,stopReason}),{global:true})
    }
  `)
  const modelPort=await listenFixture(model,'model')
  const patch=resolve(tmp,'fixture.yml')
  const config=readFileSync(resolve(root,'tests/fixture.yml'),'utf8')
    .replace(':39183/v1',':'+modelPort+'/v1').replace('id: denied','id: stock').replace('Denied Test','Stock Test')
  assert.ok(config.includes('http://127.0.0.1:'+modelPort+'/v1'))
  writeFileSync(patch,config+(teamTools?.patch??'')+(withoutPTC?'\n- id: ptc-runtime\n  disabled: true\n':''))
  // Use the installed package only as code. DSH_HOME, the database,
  // model server, observer and all sessions stay in the temporary profile.
  const packageRoot=process.argv.includes('--installed')?
    resolve(process.env.USERPROFILE??process.env.HOME,'Documents','DSH-AgentTeams','plugin'):resolve(root,'plugin')
  for(const path of [packageRoot,watch])
    execFileSync(process.execPath,[cli,'plugin','--profile','web','add',path,'--offline','--ignore-scripts'],
      {env,cwd,windowsHide:true,timeout:45000})
  const port=await reserveWebPort()
  console.log('Fixture ports',JSON.stringify({modelPort,port}))
  const origin='http://127.0.0.1:'+port
  server=spawn(process.execPath,[cli,'web','--patch',patch,'--no-open','--host','127.0.0.1','--port',String(port)],
    {env,cwd,windowsHide:true})
  for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{output+=chunk})
  const token=await until('DSH web',()=>output.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[\w.%-]+/)?.[0],60000)
  assert.equal(new URL(token).origin,origin)
  const response=await fetch(token,{redirect:'manual'})
  const cookie=response.headers.getSetCookie().map(s=>s.split(';')[0]).join('; ')
  assert.ok(cookie)
  assert.equal(events()[0]?.name,'ready')
  async function api(action,p={}){
    const r=await fetch(origin+'/plugins/dsh-agent-teams-local/api',{method:'POST',redirect:'error',
      headers:{cookie,origin,'x-dsh-teams':'1','content-type':'application/json'},
      body:JSON.stringify({action,...p}),signal:AbortSignal.timeout(15000)})
    const result=await r.json()
    assert.ok(r.ok,action+' '+JSON.stringify(result).slice(0,500))
    return result
  }
  const save=async profile=>(await api('save',{profile})).id
  const member=(name,model,allowDelegate=false)=>save({kind:'agent',name,model,provider:'lab',allowDelegate,policy:'inherit'})
  const lead=await member('负责人','coder',true),a=await member('订单员','vision'),b=await member('库存员','stock')
  const team=await save({kind:'team',name:'核对组',leader:lead,dispatchMode:'direct',members:[lead,a,b].map(id=>({id}))})
  const room=resolve(home,'agent-teams-local/workspaces/rooms',team)
  const workspace=(await api('workspaceInfo')).workspaces.find(w=>relative(room,realpathSync(w.path))==='')
  assert.ok(workspace)
  const {sessionId:session,bindingId}=await api('bindWorkspace',{workspaceId:workspace.id,team})
  const info=async()=>{
    snapshot=await api('sessionInfo',{session})
    if(!snapshot.workflows?.length){
      const failure=events().find(e=>e.name==='turn-error'&&e.session===session)
      if(failure)assert.fail('Leader failed before creating plan: '+failure.error)
    }
    return snapshot
  }
  if(teamTools){
    await teamTools.exercise({api,info,session,team,bindingId,lead,a,b,events,until,tasks,goal,home})
  }else if(process.argv.includes('--external')){
    await (await import('./external-host33.mjs')).externalHost({api,info,session,team,bindingId,lead,a,b,gates,requests,events,until,root})
  }else{
  await api('sessionPost',{session,team,bindingId,target:lead,text:'NATIVE32 请按多步计划核对订单与库存，然后汇总。',requestId:'native32'})
  await until('both fixed members',async()=>{
    await info()
    return requests.filter(r=>r.node!=='lead').length>=2
  })
  const plan=snapshot.workflows.find(w=>w.goal===goal)
  assert.ok(drafted&&plan)
  assert.deepEqual(plan.tasks.map(t=>t.member),[a,b,a])
  assert.deepEqual(plan.tasks[2].after,['A','B'])
  assert.equal(plan.tasks[2].run,undefined)
  assert.deepEqual(requests.filter(r=>r.node!=='lead').map(r=>r.node).sort(),['A','B'])
  gates.A.resolve()
  const partial=await until('one result pending',async()=>{
    const w=(await info()).workflows.find(w=>w.id===plan.id)
    return w.tasks[0].status==='done'&&w
  })
  assert.equal(partial.tasks[1].status,'running')
  assert.equal(partial.tasks[2].run,undefined,'join must wait for both fixed members')
  gates.B.resolve()
  const done=await until('dependent join',async()=>{
    const w=(await info()).workflows.find(w=>w.id===plan.id)
    return w.state==='done'&&w
  })
  assert.deepEqual(done.tasks.map(t=>[t.status,t.versions.length]),Array(3).fill(['done',1]))
  assert.equal(new Set(done.tasks.map(t=>t.run)).size,3)
  assert.deepEqual(requests.filter(r=>r.node!=='lead').map(r=>r.model).sort(),['stock','vision','vision'])
  assert.equal(requests.filter(r=>r.node!=='lead').at(-1).node,'C')
  for(const t of done.tasks){
    const job=snapshot.projects.find(r=>r.run===t.run)
    assert.equal(job.member,t.member)
    assert.equal(job.receipt.accepted,true)
  }
  const db=new DatabaseSync(resolve(home,'agent-teams-local/teams.sqlite'),{readOnly:true})
  let audit
  try{
    assert.equal(db.prepare("SELECT count(*) n FROM jobs WHERE json_extract(payload,'$.nativePending') IS NOT NULL").get().n,0)
    const query=db.prepare("SELECT thread,action,detail FROM events WHERE action LIKE '原生工作流%' OR action='沿用固定成员调度' ORDER BY rowid")
    audit=await until('workflow receipts',()=>{
      const rows=query.all()
      return (baseline||rows.some(r=>r.action==='沿用固定成员调度')||rows.filter(r=>r.action==='原生工作流回执').length>=3)&&rows
    },5000)
  }finally{db.close()}
  const traceRows=events().slice(1)
  if(baseline){
    assert.deepEqual(traceRows,[])
    assert.deepEqual(audit,[])
  }else if(withoutPTC){
    assert.deepEqual(traceRows,[])
    assert.equal(audit.length,3)
    for(const {thread} of done.tasks){
      const row=audit.find(r=>r.thread===thread)
      assert.equal(row.action,'沿用固定成员调度')
      assert.equal(row.detail,done.id+' · 宿主工作流不可用')
    }
  }else{
    const starts=traceRows.filter(r=>r.name==='start')
    assert.deepEqual(audit.filter(r=>r.action==='沿用固定成员调度'),[])
    assert.equal(starts.length,2,'expected an initial batch and a dependent batch')
    assert.equal(audit.length,6)
    const children=traceRows.filter(r=>r.name==='subagent/start')
    assert.equal(children.length,3)
    assert.equal(new Set(children.map(r=>r.id)).size,3)
    for(const [index,{id,workflow}] of starts.entries()){
      const batch=index===0?done.tasks.slice(0,2):done.tasks.slice(2)
      assert.equal(workflow,'agent-teams-batch')
      const rows=traceRows.filter(r=>r.id===id)
      assert.equal(rows[0].name,'start')
      assert.ok(rows.some(r=>r.name==='phase'))
      assert.equal(rows.at(-1).name,'end')
      assert.equal(rows.at(-1).data.stopReason,'completed')
      assert.equal(rows.at(-1).data.agentsStarted,batch.length)
      const agents=rows.filter(r=>r.name==='agent-start')
      assert.equal(agents.length,batch.length)
      for(const {data} of agents){
        assert.match(data.label,/^成员 \d+$/u)
        const child=children.find(c=>c.id===data.childId)
        assert.equal(child.provider,'agent-teams-fixed-workflow')
        assert.equal(child.parentSessionId,session)
        assert.equal(traceRows.find(r=>r.name==='subagent/end'&&r.runId===child.runId)?.stopReason,'completed')
        assert.equal(rows.find(r=>r.name==='agent-end'&&r.data.childId===data.childId)?.data.outcome,'completed')
      }
      for(const {thread} of batch){
        assert.deepEqual(audit.filter(r=>r.thread===thread).map(r=>[r.action,r.detail]),[
          ['原生工作流启动',done.id+' · '+id],['原生工作流回执',done.id+' · '+id+' · 已返回']
        ])
      }
    }
  }
  console.log(JSON.stringify({version,baseline,withoutPTC,plan:done.id,requests,workflowRuns:traceRows.filter(r=>r.name==='end'),
    fixedChildren:traceRows.filter(r=>r.name==='subagent/start').length,
    nativeAudit:audit.filter(r=>r.action.startsWith('原生')).length,fallback:audit.filter(r=>r.action==='沿用固定成员调度').length}))
  }
}catch(e){
  console.error(output.replace(/token=\S+/g,'token=***').slice(-2500))
  console.error(JSON.stringify({requests,events:events(),workflows:snapshot?.workflows,group:snapshot?.group?.slice(-2)}).slice(-3400))
  throw e
}finally{
  for(const gate of Object.values(gates))gate.resolve()
  if(server&&server.exitCode==null&&server.signalCode==null){
    const exited=once(server,'exit')
    server.kill()
    await exited
  }
  model.close()
  model.closeAllConnections()
  rmSync(tmp,{recursive:true,force:true,maxRetries:5})
}
