import { spawn,execFileSync } from 'node:child_process'
import { mock,held,overlap } from './mock.mjs'
import { mkdirSync, mkdtempSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
const port=39182
const host='http://127.0.0.1:'+port
const cli=process.env.DSH_BIN || resolve('node_modules/@deepseek-ai/dsh/lib/bin.js')
mkdirSync('.sandbox',{recursive:true})
const home=process.argv.includes('--ui')?resolve('.sandbox/group-ui'):mkdtempSync(resolve('.sandbox/check-'))
const env={...process.env,NO_PROXY:'localhost,127.0.0.1',no_proxy:'localhost,127.0.0.1',DSH_HOME:home,DSH_AGENTS_HOME:resolve('.sandbox/agents'),AGENT_TEAMS_FIXTURE_KEY:'test-only'}
let cookie, server, output
async function boot(){
  output=''
  server=spawn(process.execPath,[cli,'web','--patch',resolve('tests/fixture.yml'),...(process.argv.includes('--ui')?[]:['--no-open']),'--host','127.0.0.1','--port',String(port)],{env,windowsHide:true})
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
  if(server && server.exitCode===null){const ended=new Promise(r=>server.once('exit',r));server.kill();await ended}
}
async function api(action,p={}){
 const r=await fetch(host+'/plugins/dsh-agent-teams-local/api',{method:'POST',headers:{cookie,origin:host,'x-dsh-teams':'1','content-type':'application/json'},body:JSON.stringify({action,...p})})
 const body=await r.text()
 if(!r.ok || !body.startsWith('{')) throw Error(r.status+' '+body.slice(0,300))
 return JSON.parse(body)
}
async function run(p,expected='done'){
 const {id}=await api('start',p)
 for(let i=0;i<120;i++){
   await delay(250)
   const data=await api('detail',{id})
   if(data.status!=='running'){
     console.log(data.status,data.messages.map(m=>[m.kind,m.text?.slice(0,100)]))
     assert.equal(data.status,expected)
     return data
   }
 }
  throw Error('timeout')
}
async function runTeam(p){
  await api('teamchat',p)
  let data
  for(let i=0;i<300;i++){
    await delay(200)
    data=await api('team',{id:p.id})
    if(data.status!=='running')break
  }
  console.log('team',data.status,data.messages.map(m=>[m.kind,m.name,m.text?.slice(0,60)]))
  assert.notEqual(data.status,'running')
  return data
}
const img={mediaType:'image/png',name:'test.png',data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='}
try {
  execFileSync(process.execPath,[cli,'plugin','--profile','web','add','./plugin','--offline','--ignore-scripts'],{env,windowsHide:true})
  await boot()
  if (process.argv.includes('--ui')) {
    const people=(await api('list')).profiles
    if(!people.length){
      const save=async profile=>(await api('save',{profile})).id
      const lead=await save({name:'大肥鱼',kind:'agent',model:'coder',provider:'lab'})
      const dev=await save({name:'小黄鱼',kind:'agent',model:'vision',provider:'lab',vision:true})
      const id=await save({name:'群聊演示',kind:'team',members:[{id:lead},{id:dev}],leader:lead})
      await runTeam({id,text:'你好'})
    }
    console.log('UI ready')
    await Promise.race([delay(420000,undefined,{ref:false}),new Promise(r=>process.stdin.once('data',r))])
    process.stdin.pause()
  } else {
  const {models,profiles}=await api('list')
  console.log('Catalog',models.map(m=>[m.model,m.image]))
  async function save(profile) {
    const old=profiles.find(a=>a.name===profile.name)
    return (await api('save',{profile:{...old,...profile}})).id
  }
  const v=await save({kind:'agent',name:'看图',role:'图片识别',provider:'lab',model:'vision',vision:true})
  const c=await save({kind:'agent',name:'开发',provider:'lab',model:'coder'})
  const l=await save({kind:'agent',name:'总监',allowDelegate:true,provider:'lab',model:'coder'})
  const denied=await save({kind:'agent',name:'未授权',provider:'lab',model:'denied'})
  assert.ok(!(await api('list')).profiles.some(p=>p.kind==='team'))
  await assert.rejects(api('start',{owner:c,text:'拒绝',image:img}),/图片/)
  await api('price',{provider:'lab',model:'coder',inRate:2,outRate:4})
  const chat=await run({owner:c,text:'你好',file:{name:'first.txt',data:'YWJj'}})
  assert.equal(chat.files[0].path,'shared/first.txt')
  assert.equal(chat.messages.at(-1).model,'coder')
  const observed=await api('list')
  console.log('Meter and tools',observed.usage.models,observed.tools.length,observed.tools.slice(0,9))
  assert.equal(observed.usage.agents.find(m=>m.id===c)?.tokens,22)
  const guard=await run({owner:c,text:'TOOL-CHECK'})
  assert.ok(guard.audit.some(e=>e.action==='拒绝工具'&&e.detail.includes('任务工作目录')))
  const allowed=await run({owner:c,text:'TOOL-READ',file:{name:'input.txt',data:'YWJj'}})
  assert.ok(allowed.audit.some(e=>e.action==='工具完成'&&e.detail==='read'))
  const vision=await run({owner:v,text:'图片',image:img})
  assert.match(vision.messages.at(-1).text,/image received/)
  const rejected=await run({owner:denied,text:'check authorization'},'blocked')
  assert.ok(!rejected.messages.some(m=>m.kind==='reply'))
  assert.match(rejected.messages.at(-1).text,/授权/)
  const t=await save({kind:'team',name:'测试团队',leader:l,members:[v,c,l].map(id=>({id,duty:id===c?'写代码':'协作'}))})
  for (const id of [c,v,l]) {
    const row=(await api('presets')).presets.find(p=>p.id==='agentteams-agent-'+id)
    assert.ok(row&&!row.broken,'agent preset missing or broken: '+(row?.broken||'missing'))
  }
  const teamPreset=(await api('presets')).presets.find(p=>p.id==='agentteams-team-'+t)
  assert.ok(teamPreset&&!teamPreset.broken,'team preset missing or broken: '+(teamPreset?.broken||'missing'))
  const task=await run({owner:t,text:'检查截图',image:img})
  assert.equal(task.links.length,3)
  assert.equal(task.messages.find(m=>m.phase==='读取原图' && m.kind==='reply').model,'vision')
  assert.ok(task.messages.some(m=>m.model==='coder' && m.text.includes('text received')))
  assert.ok(!task.messages.some(m=>m.model==='coder' && m.text.includes('image received')))
  assert.equal(task.messages.at(-1).phase,'已验收')
  assert.equal(task.collab.canRework,true)
  const mail=await run({owner:t,text:'MAIL-CHECK'})
  const peers=mail.messages.filter(m=>m.kind==='peer')
  console.log('Incoming peer messages',peers,mail.audit.filter(e=>e.detail.includes('team_')))
  assert.deepEqual(peers.map(m=>[m.agentId,m.toId,m.delivery]),[[v,c,'已答复'],[c,v,'已送达']])
  assert.equal(peers[1].text,'格式为 JSON')
  assert.ok(mail.stages.some(s=>s.phase==='整合答复'&&s.agent===v))
  await api('rework',{id:task.id,run:task.run,agent:c,text:'改为新格式'})
  let revised
  for(let i=0;i<80;i++){
    await delay(200)
    revised=await api('detail',{id:task.id})
    if(revised.status!=='running')break
  }
  assert.equal(revised.status,'done')
  assert.equal(revised.collab.round,2)
  for(const folder of ['member-1-v1','member-2-v1','member-2-v2'])assert.ok(existsSync(resolve(task.cwd,'deliverables',task.run.slice(0,8),folder)))
  assert.deepEqual(revised.stages.filter(s=>s.phase==='执行任务').map(s=>[s.agent,s.version]),[[v,1],[c,2]])
  const room=await run({owner:t,text:'方案',mode:'room'})
  assert.equal(room.stages.length,3)
  const pending=await run({owner:t,text:'手动批准',approval:true},'approval')
  assert.equal(pending.waiting.slot,'plan')
  await api('upload',{id:pending.id,file:{name:'manual.txt',data:'YWJj'}})
  await api('memo',{id:pending.id,text:'补充说明'})
  const crash=await api('start',{owner:c,text:'CRASH-CHECK'})
  for(let i=0;i<40&&!held;i++)await delay(150)
  assert.ok(held)
  await delay(500)
  await stop()
  await boot()
  let resumed
  for(let i=0;i<60;i++){
    resumed=await api('detail',{id:crash.id})
    if(!['running','recovering'].includes(resumed.status))break
    await delay(250)
  }
  console.log('Crash result',resumed.status,resumed.stages.map(s=>s.state),resumed.messages.map(m=>m.text))
  assert.equal(resumed.status,'done')
  assert.equal(resumed.links.length,1)
  assert.equal(resumed.messages.filter(m=>m.kind==='reply').length,1)
  const review=await api('detail',{id:pending.id})
  assert.equal(review.waiting.slot,'plan')
  assert.equal(review.memory,'补充说明')
  assert.equal((await api('download',{id:pending.id,path:'shared/manual.txt'})).data,'YWJj')
  for (const slot of ['plan','final']){
    await api('approve',{id:pending.id,run:pending.run,slot,yes:true})
    let d
    for(let i=0;i<90;i++){
      await delay(200)
      d=await api('detail',{id:pending.id})
      if(d.status!=='running')break
    }
    assert.equal(d.status,slot==='plan'?'approval':'done')
    assert.equal(d.stages.length,4)
  }
  assert.equal((await api('list')).profiles.find(a=>a.id===t).members.length,3)
  const next=await run({thread:chat.id,text:'继续'})
  assert.deepEqual(next.links,chat.links)
  assert.match(next.messages.at(-1).text,/turns 2/)
  const again=await run({owner:t,text:'项目二'})
  assert.deepEqual(again.snapshot,task.snapshot)
  assert.notEqual(again.id,task.id)
  assert.ok(!again.links.some(link=>task.links.some(old=>old.session===link.session)))
  const totalTeam=async id=>(await api('list')).usage.owners.find(o=>o.id===id)?.tokens||0
  const prior=await totalTeam(t)
  const roomInfo=await api('team',{id:t})
  assert.equal(roomInfo.members.length,3)
  assert.ok(existsSync(roomInfo.workspace))
  assert.ok(roomInfo.workspaceId)
  const leaderChat=await runTeam({id:t,text:'你好团队'})
  assert.ok(leaderChat.messages.some(m=>m.kind==='reply'&&m.name==='总监'))
  assert.ok(leaderChat.leaderSession)
  const managed=await api('identity',{session:leaderChat.leaderSession})
  assert.equal(managed.speaker.id,l)
  assert.equal(managed.team,t)
  assert.equal(managed.members.length,3)
  const direct=await runTeam({id:t,text:'检查接口',target:c,targetName:'开发'})
  assert.deepEqual(direct.messages.filter(m=>m.run===direct.run&&m.kind==='reply').map(m=>m.agentId),[c])
  assert.ok(direct.messages.some(m=>m.kind==='user'&&m.to==='开发'))
  assert.ok(direct.messages.some(m=>m.kind==='reply'&&m.name==='开发'))
  const delegated=await runTeam({id:t,text:'TEAM-DELEGATE 请安排开发处理'})
  assert.equal(delegated.status,'done')
  assert.ok(delegated.messages.some(m=>m.run===delegated.run&&m.kind==='step'&&m.child&&m.name==='开发'&&m.agentId===c))
  assert.ok(delegated.messages.some(m=>m.run===delegated.run&&m.kind==='reply'&&m.name==='开发'))
  assert.ok(delegated.messages.some(m=>m.run===delegated.run&&m.kind==='reply'&&m.name==='总监'))
  const listed=(await api('list')).threads
  assert.ok(!listed.some(x=>x.id===roomInfo.thread))
  assert.equal((await totalTeam(t))-prior,88,'all four room replies belong to the team')
  const group=await runTeam({id:t,text:'BATCH-CHECK 共同完成'})
  const multi=group.messages.find(m=>m.run===group.run&&m.child)?.child
  assert.ok(multi,'multi-worker child missing')
  const project=await api('detail',{id:multi})
  assert.equal(project.status,'done')
  assert.equal(project.stages.filter(s=>s.phase==='执行任务').length,2)
  assert.equal(project.links.length,3)
  assert.equal(overlap,true,'two independent DSH requests should overlap')
  const edit=async(id,patch)=>api('save',{profile:{...(await api('list')).profiles.find(p=>p.id===id),...patch}})
  const t2=await save({kind:'team',name:'审批组',approval:true,leader:l,members:[{id:l},{id:c}]})
  await runTeam({id:t2,text:'暖场'})
  const heldRoom=await runTeam({id:t2,text:'TEAM-DELEGATE 请安排开发处理'})
  const child=heldRoom.messages.find(m=>m.run===heldRoom.run&&m.child)?.child
  assert.ok(child,'no child task')
  const childDetail=await api('detail',{id:child})
  assert.equal(childDetail.status,'approval')
  assert.equal(childDetail.waiting.slot,'plan')
  assert.equal(childDetail.links.length,0)
  await api('approve',{id:child,run:childDetail.run,slot:'plan',yes:true})
  let checked
  for(let i=0;i<70;i++){
    await delay(250)
    checked=await api('detail',{id:child})
    if(checked.status!=='running')break
  }
  assert.equal(checked.waiting?.slot,'final')
  assert.equal(checked.links.length,1)
  await api('approve',{id:child,run:childDetail.run,slot:'final',yes:true})
  await delay(350)
  assert.equal((await api('detail',{id:child})).status,'done')
  assert.ok((await api('team',{id:t2})).messages.some(m=>m.kind==='reply'&&m.child===child))
  const directApproval=await runTeam({id:t2,text:'@开发 待审批'})
  assert.equal(directApproval.status,'approval')
  await api('approve',{id:directApproval.thread,run:directApproval.run,slot:'plan',yes:false})
  await edit(l,{policy:'none'})
  const t3=await save({kind:'team',name:'仅对话组',leader:l,members:[{id:l},{id:c}]})
  await runTeam({id:t3,text:'暖场'})
  const no=await runTeam({id:t3,text:'TEAM-DELEGATE 请安排开发处理'})
  assert.ok(!no.messages.some(m=>m.child))
  assert.ok((await api('list')).usage.events.some(e=>e.action==='拒绝工具'&&e.detail.startsWith('team_dispatch')))
  await edit(l,{policy:'read'})
  const oldLeader=delegated.leaderSession,oldWorker=direct.members.find(m=>m.id===c).session
  await edit(t,{leader:c})
  const swapped=await runTeam({id:t,text:'新负责人'})
  assert.equal(swapped.status,'done')
  assert.notEqual(swapped.leaderSession,oldWorker)
  assert.notEqual((await api('teamsession',{id:t,agent:l})).sessionId,oldLeader)
  const fileTest=await runTeam({id:t,text:'看图',image:img,file:{name:'spec.txt',data:'YWJj'}})
  assert.equal(fileTest.status,'done')
  assert.ok(fileTest.messages.some(m=>m.run===fileTest.run&&m.kind==='reply'&&m.model==='vision'&&m.text.includes('image received')))
  assert.ok(existsSync(resolve(fileTest.workspace,'shared/spec.txt')))
  assert.ok(fileTest.files.some(f=>f.path==='shared/spec.txt'))
  assert.ok(!task.cwd.startsWith(fileTest.workspace))
  console.log('DSH integration OK')
  }
} catch (error) { console.error('SERVER OUTPUT (last 5000):\n' + output.replace(/token=\S+/g,'token=***').slice(-5000)); throw error } finally {await stop();mock.close()}
