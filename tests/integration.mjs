import { spawn,execFileSync } from 'node:child_process'
import { mock,steering,progress,advanced,peakNative,projectsOverlap,projectsMixed } from './mock.mjs'
import { mkdirSync, mkdtempSync, realpathSync, readFileSync,writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
const port=39182
const host='http://127.0.0.1:'+port
const cli=process.env.DSH_BIN || resolve('node_modules/@deepseek-ai/dsh/lib/bin.js')
mkdirSync('.sandbox',{recursive:true})
// The ordinary-folder fixture must not inherit a checkout's parent .git.
const home=process.argv.includes('--ui')?resolve('.sandbox/group-ui'):realpathSync.native(mkdtempSync(resolve(tmpdir(),'dsh-agent-teams-test-')))
const env={...process.env,NO_PROXY:'localhost,127.0.0.1',no_proxy:'localhost,127.0.0.1',DSH_HOME:home,DSH_AGENTS_HOME:resolve(home,'agents'),AGENT_TEAMS_FIXTURE_KEY:'test-only'}
const patch=resolve(home,'fixture.yml')
const nested=process.argv.includes('--nested')
const local=process.argv.includes('--local')
let config=readFileSync('tests/fixture.yml','utf8')
// Test the full-access branch only in a disposable profile with a local
// deterministic provider. Do not change the user's DSH configuration.
if(process.argv.includes('--static94')){
  assert.ok(!local&&!process.argv.includes('--ui')&&process.argv.includes('--delivery-search')&&process.argv.includes('--graph94'))
  env.DSH_PERMISSION_MODE='danger-full-access'
}
const answerImages146=process.argv.includes('--batch1441')&&['--groups144','--answers10','--answers20'].some(flag=>process.argv.includes(flag))
if(answerImages146||process.argv.includes('--answer143')||process.argv.includes('--clipboard')||(process.argv.includes('--supplement99')&&!process.argv.includes('--text-leader')))config=config.replace('input: [text]','input: [text, image]')
if(local){
  const port=Number(process.env.DSH_TEST_MODEL_PORT)
  const model=process.env.DSH_TEST_MODEL
  assert.ok(Number.isInteger(port)&&port>0&&port<=65535&&/^[\w./:-]+$/.test(model||''))
  config=config.replace(':39183/v1',':'+port+'/v1').replaceAll('coder',JSON.stringify(model))
}
writeFileSync(patch,config+(nested?'\n- id: subagent\n  config:\n    maxDepth: 2\n':''))
let cookie, server, output
async function boot(){
  output=''
  server=spawn(process.execPath,[cli,'web','--patch',patch,...(process.argv.includes('--ui')?[]:['--no-open']),'--host','127.0.0.1','--port',String(port)],{env,windowsHide:true})
  for(const stream of [server.stdout,server.stderr]) stream.on('data',chunk=>{output+=chunk.toString()})
  try {
    for(let i=0;i<130;i++){
      if(server.exitCode!==null) throw Error('Server exited '+server.exitCode)
      const url=output.match(/http:\/\/127\.0\.0\.1:39182\/\?token=[\w.%-]+/)?.[0]
      if(url){
        const resp=await fetch(url,{redirect:'manual'})
        cookie=resp.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ')
        assert.ok(cookie,'Cookie missing '+resp.status)
        return
      }
      await delay(500)
    }
    throw Error('Timed out')
  } finally { console.log(output.replace(/token=\S+/g,'token=***').slice(-2000)) }
}
async function stop(){
  if(server && server.exitCode===null&&server.signalCode===null){const ended=new Promise(r=>server.once('exit',r));server.kill();await ended}
}
async function api(action,p={}){
 const r=await fetch(host+'/plugins/dsh-agent-teams-local/api',{method:'POST',headers:{cookie,origin:host,'x-dsh-teams':'1','content-type':'application/json'},body:JSON.stringify({action,...p})})
 const body=await r.text()
 if(!r.ok || !body.startsWith('{')) throw Error(r.status+' '+body.slice(0,300))
 return JSON.parse(body)
}
try {
  execFileSync(process.execPath,[cli,'plugin','--profile','web','add','./plugin','--offline','--ignore-scripts'],{env,windowsHide:true})
  await boot()
  const save=async profile=>(await api('save',{profile})).id
  if(local&&process.argv.includes('--agent-draft')){
    const {checkAgentDraftLocal}=await import('./check-agent-draft.mjs')
    await checkAgentDraftLocal({api,model:process.env.DSH_TEST_MODEL})
  }else if(local){
    const {checkLocal}=await import('./check-local.mjs')
    await checkLocal({api,save,model:process.env.DSH_TEST_MODEL})
  }else{
  const member=(name,model='coder')=>save({kind:'agent',name,provider:'lab',model,
    ...(process.argv.includes('--delivery-search')||process.argv.includes('--delivery99'))&&name==='看图'&&{policy:'custom',tools:['read','write']},
    ...process.argv.includes('--branchApproval16')&&['看图','开发'].includes(name)&&{policy:'inherit'},
    ...process.argv.includes('--picker')&&name==='看图'&&{policy:'read'}})
  const lead=await member('总监'),a=await member('看图','vision'),b=await member('开发',process.argv.includes('--branchApproval16')?'vision':'coder'),c=await member('编辑')
  const team=await save({kind:'team',dispatchMode:'direct',name:'工作组',leader:lead,members:[lead,a,b,c].map(id=>({id}))})
  const caps=(await api('list')).native
  console.log('caps',caps)
  assert.equal(caps.available,true)
  const finish=async (id,session)=>{
    let d
    for(let i=0;i<120;i++){
      await delay(200)
      d=await api('detail',{id,session})
      if(d.status!=='running')break
    }
    console.log(d.status,d.stages.map(s=>[s.name,s.state,s.stats?.tokens,s.stats?.error]),d.messages.filter(m=>m.kind==='notice').map(m=>m.text))
    return d
  }
  if(process.argv.includes('--delivery99')){
    const {checkDelivery99}=await import('./check-delivery99.mjs')
    await checkDelivery99({api,save,a,lead,host,cookie,home})
  }else if(['--picker','--delivery-search','--clipboard','--agent-draft','--leader-progress','--worker-monitor','--repositories','--conversation58'].some(flag=>process.argv.includes(flag))){
    const {checkPicker}=await import('./check-picker.mjs')
    const seedHistory=async(session,turns)=>{
      assert.ok(!local&&!process.argv.includes('--ui')&&process.argv.includes('--seed-history'))
      await stop()
      const {seedHistory97}=await import('./seed-history97.mjs')
      await seedHistory97(home,session,turns)
      const sidebar=process.argv.includes('--sidebar-cold')
      if(sidebar)for(let n=0;n<68;n++)mkdirSync(resolve(home,'sessions','workspace-'+n),{recursive:true})
      await boot()
      if(sidebar){
        // Before the browser reconnects, exercise the installed plugin's
        // cold path against the real persisted session and projection service.
        const start=performance.now()
        let status,polls=0,backendMs=0
        do{
          if(polls)await delay(60)
          const t=performance.now()
          const result=await api('sessionActivity',{sessions:[session],includeIdle:true,background:true})
          assert.equal(result.background,true)
          backendMs+=performance.now()-t
          polls++
          const row=result.entries.find(r=>r.session===session)
          assert.ok(row,'missing seeded session')
          if(polls===1)console.log('First sidebar response',JSON.stringify({ms:Math.round(backendMs),state:row.state}))
          status=row.state
          if(!result.deferred?.length)break
        }while(performance.now()-start<45000)
        assert.equal(status,'review')
        console.log('Cold sidebar',JSON.stringify({turns,polls,status,backendMs:Math.round(backendMs)}))
      }
      return cookie
    }
    await checkPicker({api,save,lead,a,b,c,team,host,cookie,home,seedHistory})
  }else if(process.argv.includes('--workspace')){
    const {checkWorkspace}=await import('./check-workspace.mjs')
    await checkWorkspace({home,team,a,b,lead,api,save,finish,boot,stop})
  }else{
  assert.deepEqual((await api('teamDirectory')).teams,[{id:team,name:'工作组'}])
  const [root,reopen]=await Promise.all([api('openTeam',{id:team}),api('openTeam',{id:team})])
  const session=root.sessionId
  assert.ok(session)
  assert.equal(reopen.sessionId,session)
  assert.equal((await api('sessionInfo',{session})).canPost,true)
  const ping={session,text:'@看图 核对文案',requestId:'mention-once'}
  const [mention,duplicate]=await Promise.all([api('sessionPost',ping),api('sessionPost',ping)])
  assert.equal(mention.run,duplicate.run)
  assert.equal(mention.target,a)
  await assert.rejects(api('sessionPost',{...ping,text:'@看图 修改文案'}))
  const reply=await finish(mention.thread)
  assert.equal(reply.status,'done')
  const feed=await api('sessionInfo',{session,run:mention.run})
  assert.equal(feed.projects.length,1)
  assert.ok(feed.messages.some(m=>m.agentId===a&&m.model==='vision'&&m.text.includes('vision')))
  await assert.rejects(api('sessionPost',{...ping,session:reply.links[0].session}))
  const group=await api('sessionPost',{session,mode:'work',text:'协作检查',requestId:'project-once'})
  assert.equal((await finish(group.thread)).status,'done')
  assert.equal((await api('sessionInfo',{session})).projects.length,2)
  const alt=(await save({kind:'team',dispatchMode:'direct',name:'另一组',leader:lead,members:[lead,b].map(id=>({id}))}))
  const other=(await api('openTeam',{id:alt})).sessionId
  assert.notEqual(other,session)
  await assert.rejects(api('openTeam',{id:alt,session}))
  await assert.rejects(api('sessionInfo',{session:other,run:mention.run}))
  assert.equal((await api('sessionInfo',{session:other})).messages.length,0)
  console.log('Session routing, exactly-once submission and isolation OK')
  // Two independent jobs on one team, same worker and identical attachment name.
  const labels=['ORDER-A-9','STOCK-B-9']
  const jobs=await Promise.all(labels.map(label=>api('sessionPost',{session,mode:'work',text:label,requestId:label,
    file:{name:'request.txt',data:Buffer.from(label).toString('base64')}})))
  assert.notEqual(jobs[0].thread,jobs[1].thread)
  const results=await Promise.all(jobs.map(j=>finish(j.thread)))
  assert.ok(projectsOverlap,'expected simultaneous work by two separate branches of the same member')
  assert.equal(projectsMixed,false,'a model request contained both project markers')
  const links=results.map(d=>d.links.map(l=>l.session))
  assert.ok(links[0].length>=3&&links[1].length>=3&&!links[0].some(s=>links[1].includes(s)))
  for(const [i,j] of jobs.entries()){
    assert.equal(results[i].status,'done')
    const content=readFileSync(resolve(home,'agent-teams-local/workspaces/teams',team,j.thread,'shared/request.txt'),'utf8')
    assert.equal(content,labels[i])
    const log=await api('sessionInfo',{session,run:j.run})
    assert.ok(log.messages.some(m=>m.kind==='reply'&&m.text.includes(labels[i])))
    assert.ok(!JSON.stringify(log.messages).includes(labels[1-i]))
  }
  console.log('Concurrent projects OK, same worker, separate sessions, files, context and replies')
  const tree=await finish((await api('start',{owner:team,mode:'tree',nativeBoard:true,text:'原生树检查',tree:[{agent:a,parent:lead,text:'主编审查'},{agent:b,parent:a,text:'校对格式'},{agent:c,parent:a,text:'清点字段'}]})).id)
  const batch=await finish((await api('start',{owner:team,mode:'batch',nativeBoard:true,text:'批量校对',batch:['甲','乙','丙','丁'],workers:[a,b],limit:2})).id)
  for(const d of [tree,batch]){
    console.log(d.native.board,d.stages.filter(s=>s.native).map(s=>[s.board?.status,s.board?.revision,s.board?.error]))
    assert.equal(caps.boardAvailable,true)
    assert.equal(d.native.board.state,'synced')
    assert.equal(d.native.board.synced,d.native.total)
    for(const s of d.stages.filter(s=>s.native)){
      assert.equal(s.board.status,'completed')
      assert.equal(s.board.revision,3)
      assert.equal(s.board.ownerId,s.session)
    }
  }
  assert.equal(tree.status,'done')
  assert.equal(tree.native.done,3)
  assert.equal(tree.native.logical,!nested)
  if(nested)assert.equal(tree.stages.find(s=>s.native&&s.agent===b).parentSession,tree.stages.find(s=>s.native&&s.agent===a).session)
  assert.equal(batch.status,'done')
  assert.equal(batch.native.done,4)
  assert.ok(batch.stages.every(s=>s.stats.tokens>0))
  assert.equal(peakNative,2)
  console.log('Tree & batch OK, actual overlapping requests',peakNative)
  const probe=await import('./mock.mjs')
  assert.equal(caps.followAvailable,true)
  const followId=(await api('start',{owner:team,mode:'tree',text:'验证原生补充',tree:[{agent:a,parent:lead,text:'WAIT-NATIVE-35'}]})).id
  for(let i=0;i<100&&!probe.waitingNative;i++)await delay(100)
  assert.ok(probe.waitingNative)
  const liveNative=await api('detail',{id:followId})
  const n=liveNative.stages.find(s=>s.native)
  assert.ok(n.canFollow)
  const supplement={id:followId,run:liveNative.run,slot:n.slot,child:n.session,text:'EXTRA-NATIVE-35',version:0}
  await assert.rejects(api('followNative',{...supplement,run:'stale'}))
  assert.equal((await api('followNative',supplement)).accepted,true)
  await assert.rejects(api('followNative',supplement))
  probe.finishNativeStep()
  const followed=await finish(followId)
  const result=followed.stages.find(s=>s.native)
  assert.equal(result.session,n.session)
  assert.equal(result.follow?.[0].received,true)
  assert.equal(result.result,'补充已生效')
  assert.equal(followed.status,'done')
  await assert.rejects(api('followNative',{...supplement,version:1}))
  console.log('Live native steering received in original fixed-model session OK')

  const failed=await finish((await api('start',{owner:team,mode:'batch',text:'检查重试',batch:['独立的成功项','NATIVE-RETRY-8'],workers:[a,b]})).id)
  assert.equal(failed.native.board.requested,false)
  assert.equal(failed.status,'blocked')
  assert.equal(failed.native.canRetry,true)
  assert.equal(failed.native.done,1)
  const first=failed.stages.find(s=>s.state==='done')
  await api('retryNative',{id:failed.id,run:failed.run})
  const fixed=await finish(failed.id)
  assert.equal(fixed.status,'done')
  assert.equal(fixed.stages.find(s=>s.slot===first.slot).attempt,1)
  const id=(await api('start',{owner:team,text:'STEER-8 运行中投递'})).id
  for(let i=0;i<80&&!steering;i++)await delay(100)
  assert.ok(steering)
  const snap=await api('detail',{id})
  const step=snap.stages.find(s=>s.agent===a&&s.phase==='执行任务')
  assert.equal(step.state,'running')
  assert.ok(step.stats.started)
  const direct={id,agent:a,run:snap.run,round:snap.collab.round,revision:snap.collab.revision,requestId:'delivery-1',text:'LIVE-SUPPLEMENT 请改为蓝色'}
  const queued=await api('direct',direct)
  assert.equal((await api('direct',direct)).mailId,queued.mailId)
  const incoming=(await api('detail',{id})).messages.find(m=>m.mailId===queued.mailId)
  console.log('投递',incoming.delivery, incoming.deliveryReason)
  progress()
  const delivered=await finish(id)
  assert.equal(delivered.status,'done')
  assert.ok(advanced)
  assert.ok(!delivered.stages.some(s=>s.phase==='处理补充'))
  assert.equal(delivered.messages.filter(m=>m.mailId===queued.mailId).length,1)
  assert.equal(delivered.messages.find(m=>m.mailId===queued.mailId).delivery,'已整合')
  const main=delivered.stages.find(s=>s.agent===a&&s.phase==='执行任务')
  assert.ok(main.stats.elapsedMs>0&&main.stats.tokens===44)
  const link=delivered.links.find(m=>m.agent===a)
  console.log('sleep',link.power,link.canSleep)
  assert.ok(link.canSleep)
  const branch=link.session
  await api('power',{session:branch,op:'sleep'})
  const state=async()=> (await api('detail',{id})).links.find(m=>m.agent===a)
  assert.equal((await state()).power,'asleep')
  await api('power',{session:branch,op:'wake'})
  assert.equal((await state()).power,'awake')
  await api('power',{session:branch,op:'sleep'})
  const follow=await finish((await api('start',{thread:id,target:a,text:'继续当前工作'})).id)
  assert.equal(follow.status,'done')
  assert.equal(follow.links.find(m=>m.agent===a).session,branch)
  assert.ok((await state()).canSleep)
  console.log('Live delivery, retry and sleep OK')
  let plan=await finish((await api('start',{owner:team,text:'复核协作控制',approval:true})).id)
  const pid=plan.id,old={id:pid,run:plan.run,slot:plan.waiting.slot,yes:true}
  const cmd=(slot,op,args={})=>({id:pid,run:plan.run,revision:plan.collab.revision,round:plan.collab.round,slot,op,...args})
  const [one,two]=plan.stages.filter(s=>s.phase==='执行任务').map(s=>s.slot)
  const get=slot=>plan.stages.find(s=>s.slot===slot)
  const change=async (...args)=>{
    await api('control',cmd(...args))
    plan=await api('detail',{id:pid})
  }
  const stale=cmd(one,'release')
  await change(one,'release')
  assert.equal(get(one).claimed,false)
  await assert.rejects(api('control',stale),/刷新/)
  await assert.rejects(api('approve',old),/过期/)
  await change(one,'claim',{target:c})
  assert.equal(get(one).agent,c)
  await change(one,'assign',{target:b})
  assert.equal(get(one).agent,b)
  assert.equal(get(two).agent,c)
  await change(one,'scopes',{writeScopes:['shared/资料']})
  await change(two,'scopes',{writeScopes:['SHARED/资料/a.md']})
  assert.ok(get(one).conflicts.length&&get(two).conflicts.length)
  await api('approve',{...old,slot:plan.waiting.slot})
  const final=await finish(pid)
  assert.equal(final.waiting.slot,'final')
  await api('approve',{...old,slot:final.waiting.slot})
  assert.equal((await finish(pid)).status,'done')
  console.log('Plan / approval / conflict / reassignment OK')
  await stop()
  await boot()
  assert.equal((await api('openTeam',{id:team})).sessionId,session)
  const restored=await api('sessionInfo',{session,run:mention.run})
  assert.equal(restored.canPost,true)
  assert.deepEqual(restored.messages,feed.messages)
  assert.equal((await api('sessionPost',ping)).run,mention.run)
  console.log('Persistent conversation replay and reuse OK')

  }
  }
} catch(e){console.log(output.replace(/token=\S+/g,'token=***').slice(-1500));throw e}finally{await stop();mock.close()}
