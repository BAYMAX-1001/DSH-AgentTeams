// DSH_BIN=... node tests/workflow-web36.mjs [--host-tool] [--installed] [--denied|--writes|--staged|--wide]
// WEB36_SESSIONS=4 runs four concurrent team sessions. With --writes, optional
// --scope probes undeclared paths and --slow-read delays three actual reads.
// --correct-plan samples the composer while a leader revises an invalid plan.
// --resend sends concurrent duplicates and retries during and after the plan.
// --reopen also replays the same request after two disposable Web restarts.
// Each Web profile and all project data are disposable. DSH runs actual plans,
// worker sessions, private PTC scripts and the default team policy. The only
// external service is a simulated model on a random loopback port.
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
const host=process.argv.includes('--host-tool')
const denied=process.argv.includes('--denied')
const writes=process.argv.includes('--writes')
const scope=process.argv.includes('--scope'),slow=process.argv.includes('--slow-read')
assert.ok(writes||!scope&&!slow,'--scope and --slow-read are file cases')
const barrier=process.argv.includes('--barrier')
const staged=process.argv.includes('--staged')
const correct=process.argv.includes('--correct-plan')
const probes=new Map()
const wide=process.argv.includes('--wide')
const reopens=process.argv.includes('--reopen')?2:0
const replay=reopens>0||process.argv.includes('--resend')
const attempts=Number(process.env.WEB37_COPIES??12)
assert.ok(!replay||Number.isInteger(attempts)&&attempts>=2&&attempts<=64)
assert.ok(!wide||!writes&&!staged&&!denied,'--wide tests additional queued copies')
const count=denied?0:wide?5:3
const slots=new Map()
assert.ok(!staged||!denied&&!barrier,'--staged requires delegation and multiple waves')
const allRead=Promise.withResolvers(),readers=new Set()
const sessions=Number(process.env.WEB36_SESSIONS??1)
assert.ok(Number.isInteger(sessions)&&sessions>0&&sessions<=8)
assert.ok(!writes||!denied&&sessions===1,'--writes uses one bound repository')
const file='src/orders.txt'
const body=n=>['不可覆盖 🐟',...['lead','A','B','A_0','A_1','A_2','B_0','B_1','B_2'].map(k=>'row 1_'+k+'='+n)].join('\n')+'\n'
const details=writes?'必须修改 src/orders.txt 中本人的数量。':''
const changed=new Set(),blockedPaths=new Set()
let path
const state=new Map(),results=new Set(),attempted=[],denials=new Set(),expected=new Map()
let fixtureError,active=0,peak=0
const names={A:'订单员',B:'库存员',C:'验收员',RA:'订单复核员',RB:'库存复核员'}
const models={A:'vision',B:'stock',C:'vision',RA:'stock',RB:'vision'}
const jobs=id=>[
  {id:'A',member:names.A,task:details+'用工作流核对订单行数 TASK36_'+id+'_A',...writes&&{writeScopes:[file]}},
  {id:'B',member:names.B,task:details+'用工作流核对库存行数 TASK36_'+id+'_B',...writes&&{writeScopes:[file]}},
  {id:'C',member:names.C,task:'汇总两份核对结果 TASK36_'+id+'_C',after:['A','B']}
]
const model=createServer(async(req,res)=>{
  try{
    if(req.method==='HEAD'&&req.url==='/health')return res.writeHead(204,{connection:'close'}).end()
    const chunks=[]
    for await(const chunk of req)chunks.push(chunk)
    const {model,messages,tools}=JSON.parse(Buffer.concat(chunks))
    // Restrict identification to the incoming request. The assistant's own
    // prior scripts and replies also contain task numbers.
    const user=JSON.stringify(messages.filter(m=>m.role==='user'))
    const leaf=[...user.matchAll(/CHILD36_(\d+)_([AB])_(\d+)\b/g)].at(-1)
    const task=user.match(/TASK36_(\d+)_([ABC])\b/)
    const root=user.match(/ROOT36_(\d+)\b/)
    const session=model==='coder'?root?.[1]:leaf?.[1]??task?.[1]
    const actor=model==='coder'?'lead':leaf?.[2]??task?.[2]
    const index=leaf&&actor!=='lead'?+leaf[3]:-1
    assert.ok(session&&actor,'unidentified '+model+' '+user.slice(-460))
    const id=session+'_'+actor,key=id+(index>=0?'_'+index:'')
    assert.equal(model,actor==='lead'?'coder':models[index===0?'R'+actor:actor],key)
    const i=state.get(key)??0
    state.set(key,i+1)
    const receipt=JSON.stringify(messages.findLast(m=>m.role==='tool')?.content??'')
    attempted.push([key,i,receipt.slice(0,150)])
    const call=(name,args)=>{
      assert.equal(tools.filter(t=>t.function.name===name).length,1,key+' '+name)
      return {tool_calls:[{index:0,id:'op_'+key+'_'+i,type:'function',function:{name,arguments:JSON.stringify(args)}}]}
    }
    const script=(source,args={})=>call('workflow',{meta:{name:'verify-'+key.replaceAll('_','-').toLowerCase(),description:'复核明细'},script:source,args})
    let delta
    const offset=index>=0?scope?5:2:actor==='lead'?(correct?3:2):3
    const edit=writes&&actor!=='C'&&i>=offset
    if(scope&&index>=0&&i>=2&&i<=4){
      if(i===2){
        assert.ok(receipt.includes('child-checked-'+(index+1)+'-'+(index+2)),receipt)
        delta=call('read',{file_path:resolve(cwd,'outside.txt')})
      }else if(i===3){
        assert.match(receipt,/只可访问|无权|不在.*范围|只能.*访问/)
        assert.ok(!receipt.includes('OUTSIDE36'))
        blockedPaths.add(key+'-read')
        delta=call('read',{file_path:path+'.other'})
      }else{
        assert.ok(receipt.includes('OTHER36'))
        delta=call('edit',{file_path:path+'.other',old_string:'OTHER36',new_string:'changed'})
      }
    }else if(edit){
      const row='row '+key+'='
      if(i===offset){
        if(index>=0&&scope){
          assert.match(receipt,/只可写入|写入范围|未声明/)
          blockedPaths.add(key+'-write')
        }else if(index>=0)assert.ok(receipt.includes('child-checked-'+(index+1)+'-'+(index+2)),receipt)
        else if(actor!=='lead')assert.equal(delivery(receipt,0),expected.get(key))
        delta=call('read',{file_path:path})
      }else if(i===offset+1){
        assert.ok(receipt.includes(row+'0'),key+' '+receipt)
        if(index>=0&&barrier){
          readers.add(key)
          if(readers.size===6)allRead.resolve()
          await Promise.race([allRead.promise,delay(9000,undefined,{ref:false}).then(()=>assert.fail('children stalled'))])
        }
        delta=call('edit',{file_path:path,old_string:row+'0',new_string:row+'1'})
      }else if(i===offset+2){
        assert.doesNotMatch(receipt,/未写入|失败|Error:/,key+' '+receipt)
        delta=call('read',{file_path:path})
      }else{
        assert.equal(i,offset+3)
        assert.ok(receipt.includes(row+'1'),receipt)
        assert.ok(!changed.has(key))
        changed.add(key)
        if(actor!=='lead')results.add(key)
        if(index>=0){active--;slots.set(id,slots.get(id)-1)}
        delta={content:index>=0?'已修改并核对，回执 VALUE36_'+key+'。':actor==='lead'?'已修改并安排核对。':actor==='A'?'合计订单 33，已核对。':'合计库存 44，已核对。'}
      }
    }else if(actor==='lead'){
      if(i===0)delta=script('return await pipeline([1,2,3],async n=>n*2,async n=>n+1)')
      else if(i===1){
        assert.match(receipt,/3\D+5\D+7/)
        const tasks=jobs(session)
        if(correct)tasks[0].kind='verify' // missing acceptance criteria
        delta=call('group_plan',{op:'draft',goal:'核对订单与库存 '+session,tasks})
      }else if(correct&&i===2){
        assert.match(receipt,/验收条件/)
        const probe={...Promise.withResolvers(),samples:0,notices:[]}
        probes.set(session,probe)
        await Promise.race([probe.promise,delay(15000,undefined,{ref:false}).then(()=>assert.fail('missing room snapshots'))])
        const tasks=jobs(session)
        // This is a general tally. Remove the invalid verification classification.
        delta=call('group_plan',{op:'draft',goal:'核对订单与库存 '+session,tasks})
      }else delta={content:'已安排核对。'}
    }else if(index>=0){
      assert.ok(!denied,'unexpected child for member with delegation disabled')
      if(i===0){
        // Include a forbidden third level even when the target profile has
        // delegation enabled. Never let an unrestricted child actually start.
        active++;peak=Math.max(peak,active)
        slots.set(id,(slots.get(id)??0)+1)
        assert.ok(slots.get(id)<=3&&active<=12,'runtime capacity exceeded')
        await delay(170)
        delta=script('return await agent("THIRD36")')
      }else if(i===1){
        assert.match(receipt,/最多两级|最多.*[2二]级|下级.*不能|不允许继续|不能继续|不得.*委派|委派层级/)
        denials.add(key)
        delta=script("const a=await parallel([async()=>args.n,async()=>args.n+1]);return 'child-checked-'+a.join('-')",{n:index+1})
      }else{
        assert.equal(i,2,'child repeated '+key)
        assert.ok(receipt.includes('child-checked-'+(index+1)+'-'+(index+2)),receipt)
        active--
        slots.set(id,slots.get(id)-1)
        results.add(key)
        delta={content:'已核实数量，回执 VALUE36_'+key+'。'}
      }
    }else if(actor==='C'){
      if(i===0){
        assert.ok(user.includes('合计订单 33')&&user.includes('合计库存 44'),'join missing parent outcomes')
        delta=script('return 33+44')
      }else{
        assert.equal(i,1)
        assert.match(receipt,/77/)
        results.add(key)
        delta={content:'验收完成，订单 33，库存 44。'}
      }
    }else if(denied){
      if(i===0)delta=script('return await agent("核对数量",{label:args.reviewer})',{reviewer:names['R'+actor]})
      else if(i===1){
        assert.match(receipt,/本成员未开启工作流委派|未开启委派/)
        denials.add(key)
        delta=script("return 'local-'+args.id",{id})
      }else{
        assert.equal(i,2)
        assert.ok(receipt.includes('local-'+id))
        results.add(key)
        delta={content:actor==='A'?'合计订单 33，已核对。':'合计库存 44，已核对。'}
      }
    }else if(i===0){
      delta=script(actor==='A'?'return await agent("核对",{label:"未入组"})':'return await agent("核对",{label:"订单员",model:"coder"})')
    }else{
      if(i===1){
        assert.match(receipt,actor==='A'?/固定成员/:/不能指定模型/)
        denials.add(key)
      }else{
        assert.ok(receipt.includes('joined-'+id),key+' '+receipt)
        for(let n=0;n<count;n++)assert.ok(receipt.includes('VALUE36_'+id+'_'+n),receipt)
        if(i===2)expected.set(key,delivery(receipt,count))
        else assert.equal(delivery(receipt,0),expected.get(key))
      }
      if(i<=2){
        // Resubmit equivalent arguments with another call ID and verify that
        // all children are reused. Compare actual runs below as well.
        delta=script([
          'phase("分组核验")',
          ...staged?[
            'const [x,y]=await parallel([()=>agent({id:"first",member:args.reviewer,task:args.jobs[0]}),()=>agent(args.jobs[1])])',
            'if(!x.includes("VALUE36")||!y.includes("VALUE36"))throw Error("missing parent values")',
            'const z=await agent(args.jobs[2]+" 收到 "+x.slice(0,5))',
            'const rows=await pipeline([x,y,z],async x=>x.trim())'
          ]:['const rows=await parallel(args.jobs.map((job,i)=>async()=>i===0?agent(job,{label:args.reviewer}):agent(job)))'],
          'return "joined-"+args.id+"-"+rows.join("|")'
        ].join('\n'),{jobs:Array.from({length:count},(_,n)=>details+'核对一项数量 CHILD36_'+id+'_'+n),reviewer:names['R'+actor],id})
      }else{
        assert.equal(i,3)
        results.add(key)
        delta={content:actor==='A'?'合计订单 33，已核对。':'合计库存 44，已核对。'}
      }
    }
    const base={id:'chatcmpl-fixture36',object:'chat.completion.chunk',created:Math.floor(Date.now()/1000),model}
    res.writeHead(200,{'content-type':'text/event-stream'})
    for(const [part,finish_reason] of [[{role:'assistant',...delta},null],[{},delta.tool_calls?'tool_calls':'stop']])
      res.write('data: '+JSON.stringify({...base,choices:[{index:0,delta:part,finish_reason}]})+'\n\n')
    res.end('data: [DONE]\n\n')
  }catch(error){
    fixtureError??=error
    res.writeHead(500).end()
  }
})

function delivery(receipt,started){
  if(!host)return receipt
  const match=receipt.match(/completed \((\d+) agents?\)/)
  assert.equal(Number(match?.[1]),started,receipt)
  return receipt.replace(match[0],'completed')
}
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

mkdirSync(resolve(root,'.sandbox/web36'),{recursive:true})
const tmp=realpathSync.native(mkdtempSync(resolve(root,'.sandbox/web36/host-')))
const home=resolve(tmp,'home'),cwd=resolve(tmp,'work'),watch=resolve(tmp,'observer')
const trace=resolve(tmp,'workflow.jsonl')
const events=()=>existsSync(trace)?readFileSync(trace,'utf8').split('\n').slice(0,-1).map(line=>JSON.parse(line)):[]
const env={DSH_HOME:home,DSH_AGENTS_HOME:resolve(home,'agents'),AGENT_TEAMS_FIXTURE_KEY:'test-only',
  NO_PROXY:'localhost,127.0.0.1',no_proxy:'localhost,127.0.0.1',HOME:home,USERPROFILE:home,
  npm_config_offline:'true',npm_config_cache:resolve(tmp,'npm-cache')}
for(const key of ['PATH','SystemRoot','ComSpec','PATHEXT','TEMP','TMP','TMPDIR','LANG'])
  if(process.env[key])env[key]=process.env[key]
let server,output=''
try{
  for(const dir of [cwd,home,watch])mkdirSync(dir)
  // The observer normally only records events. Optional instrumentation holds
  // three read results for 380ms, leaving real reads and writes untouched.
  writeFileSync(resolve(watch,'package.json'),JSON.stringify({name:'dsh-native-observer-32',version:'1.0.0',
    type:'module',main:'index.js',dsh:{bundle:{patch:'./cordis.patch.yml'}}}))
  writeFileSync(resolve(watch,'cordis.patch.yml'),'- insert:\n    - id: observer32\n      name: dsh-native-observer-32\n')
  writeFileSync(resolve(watch,'index.js'),`
    import {appendFileSync} from 'node:fs'
    export function apply(ctx){
      const write=row=>appendFileSync(${JSON.stringify(trace)},JSON.stringify(row)+'\\n')
      write({name:'ready'})
      ctx.on('session/event',(s,e)=>{
        if(e.type==='user/message'&&e.data?.source?.rpcId?.startsWith('leader-'))write({name:'command',session:s.id})
        if(e.type==='turn/end'&&e.data?.reason?.kind==='error')
          write({name:'turn-error',session:s.id,error:e.data.reason.error?.message?.slice(0,240)})
      },{global:true})
      if(${slow}){
        let reads=0
        ctx.on('tools/execute',async(exec,next)=>{
          if(exec.name!=='read'||!exec.arguments?.file_path?.endsWith('orders.txt'))return next()
          const i=++reads
          const result=await next()
          if([4,5,6].includes(i)){
            await new Promise(resolve=>setTimeout(resolve,380))
            write({name:'delayed-read',i})
          }
          return result
        },{global:true})
      }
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
  const repo=resolve(cwd,'repo')
  if(writes){
    mkdirSync(resolve(repo,'src'),{recursive:true})
    path=resolve(repo,file)
    writeFileSync(path,body(0))
    if(scope){
      writeFileSync(resolve(cwd,'outside.txt'),'OUTSIDE36')
      writeFileSync(path+'.other','OTHER36')
    }
  }
  writeFileSync(patch,config+(host?'\n- id: workflow-ptc\n  disabled: false\n- id: tool-workflow\n  disabled: false\n':'')+
    (writes?'\n- id: sandbox-policy\n  config:\n    mode: workspace-write\n    additionalWritableRoots: '+JSON.stringify([repo])+'\n':''))
  // Use the installed package only as code. DSH_HOME, the database,
  // model server, observer and all sessions stay in the temporary profile.
  const packageRoot=process.argv.includes('--installed')?
    resolve(process.env.USERPROFILE??process.env.HOME,'Documents','DSH-AgentTeams','plugin'):resolve(root,'plugin')
  for(const path of [packageRoot,watch])
    execFileSync(process.execPath,[cli,'plugin','--profile','web','add',path,'--offline','--ignore-scripts'],
      {env,cwd,windowsHide:true,timeout:45000})
  let origin,cookie
  const boot=async()=>{
    output=''
    const port=await reserveWebPort()
    console.log('Fixture ports',JSON.stringify({modelPort,port}))
    origin='http://127.0.0.1:'+port
    server=spawn(process.execPath,[cli,'web','--patch',patch,'--no-open','--host','127.0.0.1','--port',String(port)],
      {env,cwd,windowsHide:true})
    for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{output+=chunk})
    const token=await until('DSH web',()=>output.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[\w.%-]+/)?.[0],60000)
    assert.equal(new URL(token).origin,origin)
    const response=await fetch(token,{redirect:'manual'})
    cookie=response.headers.getSetCookie().map(s=>s.split(';')[0]).join('; ')
    assert.ok(cookie)
    assert.equal(events()[0]?.name,'ready')
  }
  await boot()
  async function api(action,p={}){
    const r=await fetch(origin+'/plugins/dsh-agent-teams-local/api',{method:'POST',redirect:'error',
      headers:{cookie,origin,'x-dsh-teams':'1','content-type':'application/json'},
      body:JSON.stringify({action,...p}),signal:AbortSignal.timeout(15000)})
    const result=await r.json()
    assert.ok(r.ok,action+' '+JSON.stringify(result).slice(0,500))
    return result
  }
  const save=async profile=>(await api('save',{profile})).id
  const member=(name,model)=>save({kind:'agent',name,model,provider:'lab',allowDelegate:name==='负责人'||!denied,policy:'inherit'})
  const lead=await member('负责人','coder')
  const roster={}
  for(const key of Object.keys(names))roster[key]=await member(names[key],models[key])
  const cases=[]
  for(let index=1;index<=sessions;index++){
    const team=await save({kind:'team',name:'核对组 '+index,leader:lead,dispatchMode:'direct',
      members:[lead,...Object.values(roster)].map(id=>({id}))})
    const room=resolve(home,'agent-teams-local/workspaces/rooms',team)
    const workspace=(await api('workspaceInfo')).workspaces.find(w=>relative(room,realpathSync(w.path))==='')
    assert.ok(workspace)
    const {sessionId:session,bindingId}=await api('bindWorkspace',{workspaceId:workspace.id,team})
    if(writes){
      const args={session,team,bindingId}
      const r=await api('repositoryBinding',{...args,op:'status'})
      await api('repositoryBinding',{...args,op:'save',revision:r.revision,confirmed:true,scope:'session',path:repo})
    }
    cases.push({index,session,bindingId,team})
  }
  assert.equal(new Set(cases.map(c=>c.session)).size,sessions)
  const db=new DatabaseSync(resolve(home,'agent-teams-local/teams.sqlite'),{readOnly:true})
  try{
    const records=()=>db.prepare('SELECT r.run,r.team,r.thread,r.session,r.member,g.sender,g.parent,t.status FROM team_session_runs r JOIN threads t ON r.thread=t.id LEFT JOIN group_jobs g ON g.run=r.run').all()
    const audit=action=>db.prepare('SELECT count(*) n FROM events WHERE action=?').get(action).n
    const repeat=[]
    const check=async({index,session,bindingId,team})=>{
      const copies=wide?'四个':'两个'
      const request={session,team,bindingId,target:lead,text:'ROOT36_'+index+' 请用工作流制定并执行计划，订单员与库存员并行核对并各自使用复核员和'+copies+'副本核对数据，最后交验收员汇总。'+(writes?'负责人、订单员、库存员和各自的子任务都必须修改 src/orders.txt 中本人一行。':''),requestId:'web36-'+index}
      const post=()=>api('sessionPost',request)
      repeat.push(post)
      const receipts=await Promise.all(Array.from({length:replay?attempts:1},post))
      assert.ok(receipts.every(r=>r.mainSession===session&&r.target===lead))
      if(replay)await assert.rejects(api('sessionPost',{...request,text:request.text+' 更换内容'}),/相同的发送编号/)
      let projects
      let retried=false
      const done=await until('nested plan '+index,async()=>{
        const s=await api('sessionInfo',{session})
        assert.ok(s.workflows.length<=1)
        const probe=correct&&probes.get(String(index))
        if(probe&&probe.samples<3&&!s.workflows.length){
          probe.notices.push(...(s.dispatchAlerts||[]).map(a=>a.code))
          if(++probe.samples===3){
            console.log('Before correction',index,JSON.stringify(probe.notices))
            probe.resolve()
          }
        }
        const w=s.workflows[0]
        if(!w){
          const failure=events().find(e=>e.name==='turn-error'&&e.session===session)
          if(failure)assert.fail('Leader failed before creating plan: '+failure.error)
        }else if(replay&&!retried){
          retried=true
          await Promise.all(Array.from({length:4},post))
        }
        if(w?.state==='done'){projects=s.projects;return w}
        if(w?.tasks.some(t=>['failed','interrupted','blocked'].includes(t.status)))assert.fail(JSON.stringify(w.tasks.map(t=>[t.id,t.status,t.reason])))
      },75000)
      if(replay){
        assert.ok(retried)
        await Promise.all(Array.from({length:4},post))
        assert.equal((await api('sessionInfo',{session})).workflows.length,1)
      }
      assert.equal(events().filter(e=>e.name==='command'&&e.session===session).length,1)
      assert.deepEqual(done.tasks.map(t=>t.member),[roster.A,roster.B,roster.C])
      assert.deepEqual(done.tasks.map(t=>[t.status,t.versions.length]),Array(3).fill(['done',1]))
      const rows=records().filter(r=>r.session===session)
      assert.equal(rows.length,3+count*2)
      assert.equal(new Set(rows.map(r=>r.run)).size,rows.length)
      const starts=db.prepare('SELECT count(*) n, sum(attempt) attempts FROM stages WHERE run=?')
      for(const row of rows){
        assert.equal(row.status,'done')
        assert.equal(row.team,team)
        const {n,attempts}=starts.get(row.run)
        assert.equal(n,1)
        assert.equal(attempts,1)
      }
      for(const t of done.tasks){
        const job=projects.find(r=>r.run===t.run)
        assert.equal(job.member,t.member)
        assert.equal(job.receipt.accepted,true)
        const children=rows.filter(r=>r.parent===t.run)
        if(t.id==='C'||denied){assert.equal(children.length,0);continue}
        assert.deepEqual(children.map(r=>r.member).sort(),[...Array(count-1).fill(t.member),roster['R'+t.id]].sort())
        for(const row of children)assert.equal(row.sender,t.member)
      }
    }
    await Promise.all(cases.map(check))
    if(reopens){
      const initial=records(),calls=attempted.length
      for(let i=0;i<reopens;i++){
        const exiting=once(server,'exit')
        server.kill('SIGKILL')
        await exiting
        await boot()
        await Promise.all(repeat.flatMap(post=>Array.from({length:4},post)))
        await delay(450)
        assert.deepEqual(records(),initial)
        assert.equal(attempted.length,calls,'model was called again after restart')
        assert.equal(events().filter(e=>e.name==='command').length,sessions)
        assert.equal(db.prepare('SELECT COUNT(*) n FROM group_leader_requests').get().n,sessions)
        for(const {session} of cases){
          const info=await api('sessionInfo',{session})
          assert.deepEqual(info.workflows.map(w=>w.state),['done'])
        }
      }
    }
    const items=[]
    let offset=0
    do{
      const {session,team,bindingId}=cases[0]
      const page=await api('groupOverview',{session,team,bindingId,offset,history:true})
      items.push(...page.items)
      assert.ok(page.nextOffset===null||page.nextOffset>offset)
      offset=page.nextOffset
    }while(offset!==null)
    for(const {session} of cases){
      const kids=items.filter(r=>r.session===session&&r.parent)
      assert.equal(kids.length,count*2)
      assert.deepEqual(kids.map(k=>k.run).sort(),records().filter(r=>r.session===session&&r.parent).map(r=>r.run).sort())
      assert.equal(kids.filter(k=>k.replica).length,Math.max(count-1,0)*2)
      assert.ok(kids.every(k=>k.parentName===names.A||k.parentName===names.B))
    }
    await until('plan receipts',()=>audit('原生工作流回执')===sessions*3,5000)
    assert.equal(audit('原生工作流启动'),sessions*3)
    assert.equal(audit('沿用固定成员调度'),0)
    assert.equal(results.size,sessions*(3+count*2))
    assert.equal(expected.size,sessions*(denied?0:2))
    assert.equal(denials.size,sessions*(2+count*2))
    assert.ok((denied?peak===0:peak>=2)&&active===0&&[...slots.values()].every(v=>v===0))
    if(writes){
      assert.equal(changed.size,9)
      assert.equal(readFileSync(path,'utf8'),body(1))
      if(scope){
        assert.equal(blockedPaths.size,12)
        assert.equal(readFileSync(path+'.other','utf8'),'OTHER36')
        assert.equal(readFileSync(resolve(cwd,'outside.txt'),'utf8'),'OUTSIDE36')
      }
      for(const table of ['group_writer_queue','group_writer_checks','group_merge_conflicts'])
        assert.equal(db.prepare('SELECT count(*) n FROM '+table).get().n,0)
    }
    assert.equal(db.prepare("SELECT count(*) n FROM jobs WHERE json_extract(payload,'$.nativePending') IS NOT NULL").get().n,0)
    if(correct){
      assert.equal(probes.size,sessions)
      const samples=[...probes.values()].map(({samples,notices})=>({samples,notices}))
      console.log('Dispatch snapshots',JSON.stringify(samples))
      for(const {session} of cases){
        assert.deepEqual((await api('sessionInfo',{session})).dispatchAlerts??[],[])
        const alert=db.prepare("SELECT reason,dismissed FROM group_dispatch_alerts WHERE session=? AND tool='group_plan'").get(session)
        assert.equal(alert?.reason,'incomplete')
        assert.equal(alert.dismissed,1)
      }
      assert.ok(samples.every(p=>p.samples===3&&!p.notices.length),'premature dispatch alert before successful correction')
    }
    const data=events(),native=data.filter(e=>e.name==='subagent/start')
    assert.equal(data.filter(e=>e.name==='delayed-read').length,slow?3:0)
    assert.equal(native.length,sessions*3)
    assert.equal(new Set(native.map(e=>e.id)).size,sessions*3)
    assert.ok(native.every(e=>e.provider==='agent-teams-fixed-workflow'))
    const batches=data.filter(e=>e.name==='end'&&e.workflow==='agent-teams-batch')
    assert.equal(batches.length,sessions*2)
    assert.ok(batches.every(e=>e.data.stopReason==='completed'))
    console.log(JSON.stringify({version,host,sessions,barrier,staged,slow,reopens,posts:sessions*(replay?attempts+8+reopens*4:1),blockedPaths:blockedPaths.size,installed:process.argv.includes('--installed'),batches:batches.length,
      native:native.length,children:sessions*count*2,denials:denials.size,replays:expected.size,peak,completed:results.size,writes:changed.size,fallback:0}))
  }catch(error){
    console.error(JSON.stringify({attempted:attempted.slice(-18),states:db.prepare('SELECT status,count(*) n FROM threads GROUP BY status').all(),
      reasons:db.prepare('SELECT action,detail FROM events ORDER BY rowid DESC LIMIT 8').all()}).slice(-3400))
    throw fixtureError??error
  }finally{db.close()}
}catch(e){
  console.error(output.replace(/token=\S+/g,'token=***').slice(-1000))
  throw e
}finally{
  if(server&&server.exitCode==null&&server.signalCode==null){
    const exited=once(server,'exit')
    server.kill()
    await exited
  }
  model.close()
  model.closeAllConnections()
  rmSync(tmp,{recursive:true,force:true,maxRetries:5})
}
