// Run from the repository root with DSH_BIN pointing to DSH's lib/bin.js.
import assert from 'node:assert/strict'
import {execFileSync,spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {continuation} from '../plugin/resume-runtime.js'

const cli=resolve(process.env.DSH_BIN||'node_modules/@deepseek-ai/dsh/lib/bin.js')
const home=realpathSync.native(mkdtempSync(join(tmpdir(),'dsh-resume-')))
const env={...process.env,DSH_HOME:home,DSH_AGENTS_HOME:join(home,'agents'),TMP:home,TEMP:home,
  NO_PROXY:'localhost,127.0.0.1',no_proxy:'localhost,127.0.0.1',AGENT_TEAMS_FIXTURE_KEY:'test-only'}
// --deadlines lets the real plugin clock expire before the provider's
// stream timeout. Keep the fast transport tests independent by default.
const deadlines=process.argv.includes('--deadlines')
const idleMs=deadlines?45000:1600
const options={env,windowsHide:true,cwd:home}
const patch=join(home,'fixture.yml')
const file='deliverables/probe.txt'
const evidence='READ-EVIDENCE-9327'
let server,host,cookie,room,leader,worker,scenario,mockError
let output=''

async function listen(server){
  // Windows can allocate a low ephemeral port (e.g. 6697) blocked by Fetch.
  // Keep both the mock model and DSH on Fetch-compatible loopback ports.
  for(let attempt=0;attempt<20;attempt++){
    const port=attempt===0?0:20000+Math.floor(Math.random()*40000)
    server.listen(port,'127.0.0.1')
    try{await once(server,'listening')}catch(e){
      if(e.code==='EADDRINUSE')continue
      throw e
    }
    if(server.address().port>10080)return server.address().port
    await new Promise(resolve=>server.close(resolve))
  }
  throw Error('Unable to allocate a local integration port')
}
async function install(){
  const modelPort=await listen(mock)
  const config=readFileSync('tests/fixture.yml','utf8')
    .replace(':39183/v1',':'+modelPort+'/v1')
    .replace('        displayName:', '        streamIdleTimeoutMs: '+idleMs+'\n        displayName:')
  assert.ok(config.includes('http://127.0.0.1:'+modelPort+'/v1')&&config.includes('streamIdleTimeoutMs: '+idleMs))
  assert.match(config,/maxRetries: 0/)
  writeFileSync(patch,config)
  execFileSync(process.execPath,[cli,'plugin','--profile','web','add',resolve('plugin'),'--offline','--ignore-scripts'],options)
}
async function shutdown(){
  if(server?.exitCode===null&&server.signalCode===null){
    const exited=once(server,'exit')
    server.kill('SIGKILL')
    await exited
  }
}
async function boot(){
  output=''
  const probe=createServer()
  const port=await listen(probe)
  await new Promise(resolve=>probe.close(resolve))
  host='http://127.0.0.1:'+port
  server=spawn(process.execPath,[cli,'web','--patch',patch,'--no-open','--host','127.0.0.1','--port',String(port)],options)
  for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{output=(output+chunk).slice(-4000)})
  for(let i=0;i<300;i++){
    if(server.exitCode!==null)throw Error('DSH exited '+server.exitCode)
    const url=output.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[\w.%-]+/)?.[0]
    if(url){
      assert.ok(url.startsWith(host+'/'),'Unexpected DSH endpoint '+host)
      const resp=await fetch(url,{redirect:'manual'}).catch(async()=>{
        await delay(800)
        return fetch(url,{redirect:'manual'})
      })
      cookie=resp.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ')
      assert.ok(cookie,'Missing DSH cookie')
      return
    }
    await delay(200)
  }
  throw Error('DSH startup timed out')
}
async function api(action,p={}){
  const r=await fetch(host+'/plugins/dsh-agent-teams-local/api',{method:'POST',signal:AbortSignal.timeout(10000),
    headers:{cookie,origin:host,'x-dsh-teams':'1','content-type':'application/json'},body:JSON.stringify({action,...p})})
  if(!r.ok)throw Error(action+' '+r.status+' '+(await r.text()).slice(0,300))
  return r.json()
}
async function bind(){
  const save=async profile=>(await api('save',{profile})).id
  leader=await save({kind:'agent',name:'负责人',provider:'lab',model:'coder',policy:'inherit',allowDelegate:true})
  worker=await save({kind:'agent',name:'测试成员',provider:'lab',model:'vision',policy:'custom',tools:['read','write'],retries:1})
  const team=await save({kind:'team',name:'续跑联测',leader,members:[leader,worker].map(id=>({id})),retries:2})
  const {workspaces}=await api('workspaceInfo')
  const {sessionId:session,bindingId}=await api('bindWorkspace',{workspaceId:workspaces[0].id,team})
  room={session,bindingId,team}
}
const view=()=>api('sessionInfo',{session:room.session})
const dir=p=>join(home,'agent-teams-local','workspaces','teams',room.team,p.thread)
const content=m=>typeof m.content==='string'?m.content:m.content.map(part=>part.text||'').join('\n')

const mock=createServer((req,res)=>{
  respond(req,res).catch(e=>{
    mockError??=e
    res.destroy()
  })
})
async function respond(req,res){
  const chunks=[]
  for await(const chunk of req)chunks.push(chunk)
  const {model,messages,tools}=JSON.parse(Buffer.concat(chunks))
  const s=scenario
  const base={model,id:'chatcmpl-resume',created:Math.floor(Date.now()/1000),object:'chat.completion.chunk'}
  res.writeHead(200,{'content-type':'text/event-stream'})
  const part=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({...base,choices:[{index:0,delta,finish_reason}]})+'\n\n')
  function end(delta,reason){
    part({role:'assistant',...delta})
    part({},reason)
    res.end('data: [DONE]\n\n')
  }
  function call(name,args){
    assert.ok(tools.some(t=>t.function.name===name),'Tool unavailable '+name)
    const f={name,arguments:JSON.stringify(args)}
    end({tool_calls:[{index:0,id:'call_'+s.tag+'_'+name,type:'function',function:f}]},'tool_calls')
  }
  if(model==='coder'){
    const index=messages.findLastIndex(m=>m.role==='user'&&content(m).includes(s.ask))
    assert.ok(index>=0,'Missing leader request '+s.tag)
    const prompt=content(messages[index])
    if(prompt.includes('【团队任务回执】')){
      if(s.tag==='READ'){
        const path='deliverables/'+s.first.run+'/summary.md'
        const results=messages.slice(index+1).filter(m=>m.role==='tool').map(content)
        if(!results.length)return call('group_permissions',{tool:'write',file:path})
        assert.ok(results[0].includes('"permitted":true')&&results[0].includes('"phase":"receipt"'),results[0].slice(0,350))
        if(results.length===1)return call('write',{file_path:path,content:'RECEIPT-OUTPUT'})
        if(results.length===2)return call('read',{file_path:path})
        assert.ok(results.at(-1).includes('RECEIPT-OUTPUT'),results.at(-1).slice(0,280))
        console.log('Main receipt checked permission, saved and read its own report')
      }
      s.receipts.push(prompt)
      return end({content:'SUMMARY-'+s.tag},'stop')
    }
    if(messages.slice(index+1).some(m=>m.role==='tool'))return end({content:'ACK-'+s.tag},'stop')
    s.dispatches++
    return call('group_mention',{tasks:[{member:'测试成员',task:s.task}]})
  }
  assert.equal(model,'vision')
  const step=++s.calls
  const users=messages.filter(m=>m.role==='user').map(content)
  assert.equal(users.filter(x=>x.includes(s.task)).length,1,'Original task missing or replayed')
  assert.equal(users.filter(x=>x===continuation).length,s.stalls,'Expected a single fixed instruction after interruption')
  if(step===1){
    const state=await view()
    const ask=state.group.find(m=>m.mine&&m.text.includes(s.ask))
    assert.ok(ask)
    s.first=state.projects.find(p=>p.anchor===ask.key)
    assert.ok(s.first?.sessionId,'Missing side session')
    assert.ok(s.first.receipt.acceptedAt)
    if(s.tool==='read'){
      writeFileSync(join(dir(s.first),'shared/input.txt'),evidence,{flag:'wx'})
      return call('read',{file_path:'shared/input.txt'})
    }
    if(s.tool==='write')return call('write',{file_path:file,content:'written once'})
  }
  if(s.tool==='read'){
    const results=messages.filter(m=>m.role==='tool'&&content(m).includes(evidence))
    assert.equal(results.length,1,'The read result must survive in the original side session')
    if(s.tag==='CHANGED'||s.tag==='LATE_CHANGE'&&s.stalls===1)
      writeFileSync(join(dir(s.first),'shared/input.txt'),'changed during interruption')
  }
  if(s.tool==='write')assert.equal(readFileSync(join(dir(s.first),file),'utf8'),'written once')
  if(!s.stalls||s.tag==='EXHAUST'||['TWICE','LATE_CHANGE'].includes(s.tag)&&s.stalls===1){
    // DSH receives a valid first chunk, then silence or a broken connection.
    s.stalls++
    const start=Date.now()
    part({role:'assistant',content:s.tag==='EXTEND'?'RESULT-':'PARTIAL-'+s.tag})
    res.once('close',()=>{s.durations.push(Date.now()-start)})
    if(s.tag==='EXTEND'){
      await delay(12000)
      part({content:'EXTEND'})
      await delay(4200)
      part({},'stop')
      res.end('data: [DONE]\n\n')
    }
    if(s.tag==='DISCONNECT'){
      await delay(100)
      res.destroy()
    }
    return
  }
  end({content:'RESULT-'+s.tag},'stop')
}
async function waitFor(check){
  let state
  for(let n=0;n<(deadlines?300:200);n++){
    if(mockError)throw mockError
    state=await view()
    if(check(state))return state
    await delay(100)
  }
  assert.fail(scenario.tag+' timed out '+JSON.stringify(state.projects.map(p=>[p.status,p.receipt?.label])))
}
async function run(tag,tool){
  const s=scenario={tag,tool,ask:'ASK-RESUME-'+tag,task:'TASK-RESUME-'+tag,calls:0,stalls:0,durations:[],dispatches:0,receipts:[]}
  const post=await api('sessionPost',{...room,target:leader,text:'请安排成员处理 '+s.ask,requestId:s.ask})
  assert.equal(post.mainSession,room.session)
  const stop=tag==='STOP',success=['READ','IDLE','DISCONNECT','RESTART','MEMBER_IDLE','EXTEND','TWICE'].includes(tag)
  const resumed=success&&tag!=='EXTEND'||tag==='EXHAUST'||tag==='LATE_CHANGE'
  const resumes=tag==='TWICE'?2:Number(resumed)
  const first=await waitFor(()=>s.stalls>0)
  if(tag==='RESTART'){
    // Kill only our disposable web process while the read has completed but the reply is still streaming.
    await waitFor(state=>state.group.some(m=>m.agent===leader&&m.text==='ACK-'+tag))
    await delay(400)
    assert.equal(s.durations.length,0)
    await shutdown()
    await boot()
  }else if(stop){
    const {run,thread,receipt}=first.projects.find(p=>p.run===s.first.run)
    await api('groupControl',{...room,run,thread,version:receipt.version,op:'stop',confirmed:true})
  }
  const final=await waitFor(state=>s.durations.length===s.stalls&&
    state.projects.some(p=>p.run===s.first.run&&['done','blocked','interrupted','cancelled'].includes(p.status))&&
    state.group.some(m=>m.agent===leader&&m.text==='ACK-'+tag)&&
    (stop||state.group.some(m=>m.agent===leader&&m.text==='SUMMARY-'+tag)))
  const projects=final.projects.filter(p=>p.anchor===s.first.anchor)
  assert.equal(projects.length,1)
  const [p]=projects
  const {receipt:r}=p
  console.log(tag,p.status,r.label,r.resumeReason||'',{attempt:r.attempt,resumes:r.resumes,calls:s.calls,tools:r.toolCount})
  assert.equal(p.sessionId,s.first.sessionId)
  assert.equal(p.run,s.first.run)
  assert.equal(p.thread,s.first.thread)
  assert.equal(p.kind,'group')
  assert.equal(p.sender,leader)
  assert.equal(p.member,worker)
  assert.equal(s.dispatches,1)
  assert.equal(s.receipts.length,stop?0:1)
  assert.equal(final.group.filter(m=>m.replyTo===p.anchor&&m.agent===leader).length,s.receipts.length)
  assert.equal(s.stalls,['EXHAUST','TWICE','LATE_CHANGE'].includes(tag)?2:1)
  assert.equal(s.durations.length,s.stalls)
  if(tag==='TWICE'){
    const {checkpoint,events}=p.execution.monitor
    assert.equal(checkpoint.completedTools,1)
    assert.equal(checkpoint.remaining,0)
    assert.equal(events.filter(e=>e.label==='已核对检查点').length,2)
  }
  if(deadlines){
    const events=p.execution.monitor.events
    assert.equal(p.execution.monitor.level,{MEMBER_IDLE:'recovered',TOTAL:'danger',EXTEND:'info'}[tag])
    const labels=events.map(e=>e.label)
    console.log(tag,'timeline',labels.join(' → '))
    assert.ok(labels.includes('达到时限的 75%'))
    assert.ok(labels.includes('达到时限的 90%'))
    assert.ok(labels.includes({MEMBER_IDLE:'无进展超时',TOTAL:'分工总时限已到',EXTEND:'已延长单步时限'}[tag]))
    assert.ok(s.durations.every(ms=>ms>=14000&&ms<idleMs),'Unexpected member runtime')
    assert.ok(!JSON.stringify(events).includes('PARTIAL-'))
  }else if(!stop&&!['DISCONNECT','RESTART'].includes(tag))
    assert.ok(s.durations.every(ms=>ms>=idleMs-200),'Stream closed before idle timeout')
  assert.equal(s.calls,1+Number(!!tool)+resumes)
  assert.equal(r.toolCount,Number(!!tool))
  assert.equal(r.attempt,1+resumes)
  assert.equal(r.resumes,r.attempt-1)
  if(tag==='RESTART')assert.equal(r.resumeReason,'服务恢复')
  else if(tag==='MEMBER_IDLE')assert.equal(r.resumeReason,'成员无进展超时')
  else if(tag==='DISCONNECT')assert.ok(['连接异常','响应流关闭'].includes(r.resumeReason))
  else if(resumed)assert.equal(r.resumeReason,'模型请求超时')
  assert.equal(r.accepted,true)
  assert.equal(r.acceptedAt,s.first.receipt.acceptedAt)
  assert.equal(r.started,s.first.receipt.started)
  assert.equal(r.request!==s.first.receipt.request,resumed)
  const detail=await api('detail',{id:p.thread,session:room.session})
  assert.deepEqual(detail.links.map(l=>l.session),[p.sessionId])
  assert.equal(detail.stages.length,1)
  assert.equal(detail.messages.filter(m=>m.kind==='step').length,1)
  const branch=final.group.filter(m=>m.run===p.run)
  assert.equal(branch.filter(m=>m.kind==='user').length,1)
  const replies=branch.filter(m=>m.kind==='reply')
  assert.equal(replies.length,Number(success))
  assert.ok(!final.group.some(m=>m.text.includes('PARTIAL-'+tag)||m.text.includes(continuation)))
  if(success){
    assert.equal(p.status,'done')
    assert.equal(r.state,'done')
    assert.equal(replies[0].key,'m:'+r.replySeq)
    assert.equal(replies[0].agent,worker)
    assert.equal(replies[0].text,'RESULT-'+tag)
    assert.ok(s.receipts[0].includes('RESULT-'+tag))
    assert.ok(s.receipts[0].includes(p.run))
  }else if(tag==='CHANGED'||tag==='LATE_CHANGE'){
    assert.equal(r.code,'read_changed')
    assert.equal(r.label,'文件版本待核对')
  }else if(stop)assert.equal(r.state,'stopped')
  else{
    assert.equal(p.status,'blocked')
    assert.equal(r.code,'timeout')
    assert.equal(r.label,tag==='TOTAL'?'团队分工总超时（15 秒）':'模型响应流空闲超时')
  }
}
try{
  await install()
  await boot()
  await bind()
  const configure=async options=>{
    const profile=(await api('list')).profiles.find(p=>p.id===worker)
    await api('save',{profile:{...profile,...options}})
  }
  if(process.argv.includes('--repeat')){
    await configure({retries:2})
    await run('TWICE','read')
    await run('LATE_CHANGE','read')
  }else if(deadlines){
    await configure({idleTimeout:15})
    await run('MEMBER_IDLE')
    await configure({idleTimeout:0,totalTimeout:15})
    await run('TOTAL')
    await configure({timeout:15,totalTimeout:30})
    await run('EXTEND')
  }else{
    await run('RESTART','read')
    await run('DISCONNECT')
    await run('READ','read')
    await run('CHANGED','read')
    await run('IDLE')
    await run('EXHAUST')
    await run('WRITE','write')
    await run('STOP')
    await configure({retries:0})
    await run('DISABLED')
    // The second retry must revalidate the first attempt's file even
    // when the intervening model call made no tool calls at all.
    await configure({retries:2})
    await run('TWICE','read')
    await run('LATE_CHANGE','read')
  }
  if(mockError)throw mockError
} catch(e){
  console.error(output.replace(/token=\S+/g,'token=***').slice(-1200))
  throw e
} finally {
  await shutdown()
  mock.close()
  mock.closeAllConnections()
  rmSync(home,{recursive:true,force:true,maxRetries:5})
}
