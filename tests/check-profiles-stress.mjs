// Real, disposable DSH Web host and deterministic local model. Run from the repository root.
import {spawn,execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,cpSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
const cli=resolve(process.env.DSH_BIN||'node_modules/@deepseek-ai/dsh/lib/bin.js')
const read=p=>readFileSync(p,'utf8')
const version=JSON.parse(read('plugin/package.json')).version
const host='http://127.0.0.1:39518'
const base=host+'/plugins/dsh-agent-teams-local'
mkdirSync('.sandbox',{recursive:true})
const cwd=mkdtempSync(resolve('.sandbox/profiles-'))
const home=join(cwd,'home')
const env={...process.env,DSH_HOME:home,DSH_AGENTS_HOME:join(home,'agents'),NO_PROXY:'localhost,127.0.0.1',no_proxy:'localhost,127.0.0.1',AGENT_TEAMS_FIXTURE_KEY:'test-only'}
const patch=join(cwd,'fixture.yml')
cpSync('plugin',join(cwd,'plugin'),{recursive:true})
writeFileSync(patch,read('tests/fixture.yml').replace(':39183/v1',':39519/v1'))
writeFileSync(join(cwd,'mock.mjs'),read('tests/mock.mjs').replace('.listen(39183,','.listen(39519,'))
const {mock}=await import(pathToFileURL(join(cwd,'mock.mjs')))
let server,cookie
const start=performance.now()
function passed(label){console.log('PASS',label,Math.round(performance.now()-start)+'ms')}
async function boot(){
  let output=''
  server=spawn(process.execPath,[cli,'web','--patch',patch,'--no-open','--host','127.0.0.1','--port','39518'],{cwd,env,windowsHide:true})
  for(const stream of [server.stdout,server.stderr])stream.on('data',x=>{output+=x})
  for(let i=0;i<180;i++){
    if(server.exitCode!==null)throw Error('DSH exited '+server.exitCode)
    const url=output.match(/http:\/\/127\.0\.0\.1:39518\/\?token=[\w.%-]+/)?.[0]
    if(url){
      const r=await fetch(url,{redirect:'manual'})
      cookie=r.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ')
      assert.ok(cookie)
      return
    }
    await delay(250)
  }
  throw Error('No DSH startup URL')
}
async function stop(){
  if(server?.exitCode===null){
    const exit=new Promise(r=>server.once('exit',r))
    server.kill()
    await exit
  }
}
async function api(action,params={}){
  const r=await fetch(base+'/api',{method:'POST',headers:{cookie,origin:host,'x-dsh-teams':'1','content-type':'application/json'},body:JSON.stringify({action,...params}),signal:AbortSignal.timeout(15000)})
  const text=await r.text()
  if(!r.ok)throw Error(action+' '+r.status+' '+text.slice(0,260))
  return JSON.parse(text)
}
async function wait(id){
  for(let i=0;i<100;i++){
    const d=await api('detail',{id})
    if(d.status==='done')return d
    if(!['running','queued','recovering'].includes(d.status))throw Error('Unexpected run state '+d.status)
    await delay(180)
  }
  throw Error('No completed reply')
}
const save=(profile,successors)=>api('save',{profile,successors}).then(x=>x.id)
const profiles=()=>api('list').then(d=>d.profiles)
const get=id=>profiles().then(a=>a.find(p=>p.id===id))
const agent=(name,opts)=>save({kind:'agent',name,provider:'lab',model:'coder',...opts})
const team=(name,leader,ids)=>({kind:'team',name,leader,members:ids.map((id,i)=>({id,duty:['统筹','核对数量','复核','汇总'][i]}))})
const open=id=>api('openTeam',{id}).then(r=>r.sessionId)
try{
  execFileSync(process.execPath,[cli,'plugin','--profile','web','add','./plugin','--offline','--ignore-scripts'],{cwd,env,windowsHide:true,timeout:60000})
  await boot()
  const loaded=JSON.parse(read(join(home,'agent-teams-local','last-loaded.json')))
  assert.equal(loaded.version,version)
  const page=await fetch(base+'/diagnostics',{headers:{cookie}})
  assert.ok(page.ok)
  assert.ok((await page.text()).includes(version))
  assert.equal((await profiles()).length,0)
  passed('A01 DSH version and diagnostics '+version)
  const a=await agent('核对甲',{role:'只读核对数量'})
  const original=await get(a)
  assert.equal(original.role,'只读核对数量')
  assert.equal(original.policy,'read')
  assert.equal(original.model,'coder')
  assert.equal(original.allowDelegate,false)
  assert.deepEqual(original.tools,[])
  await assert.rejects(agent('核对甲'),/已存在/)
  await assert.rejects(agent('无效绑定',{vision:true}),/图片/)
  passed('A02 save, reread, default policy and invalid models')
  const draft=opts=>api('generateAgent',{provider:'lab',model:'coder',requirement:'帮我写一名门店助手',...opts})
  const {questions}=await draft()
  assert.ok(questions.length)
  const preview=await draft({answers:questions.map(({question})=>({question,answer:'只写中文摘要'}))})
  assert.match(preview.profile.role,/只写中文摘要/)
  assert.equal((await profiles()).length,1)
  passed('A03 clarification and disposable draft')
  const standalone=await draft({requirement:'名字为临时作者，限定中文，只返回一行标题，不调用工具，不需要追问'})
  assert.ok(standalone.profile)
  const extra=await save({...standalone.profile,name:'临时作者',provider:'lab',model:'coder',vision:false,policy:'none'})
  const solo=await wait((await api('start',{owner:extra,text:'写一个订单标题'})).id)
  assert.ok(solo.messages.some(m=>m.kind==='reply'&&m.model==='coder'))
  passed('A04 manual draft edits and independent reply')
  const lead=await agent('总监',{allowDelegate:true}),b=await agent('复核乙',{model:'vision',policy:'none'}),c=await agent('汇总丙')
  const ids=[lead,a,b,c]
  const group=await save(team('验收组',lead,ids))
  const room=await open(group)
  const who=()=>api('identity',{session:room})
  const check=async id=>{
    const {members,speaker,canPost}=await who()
    assert.equal(speaker.id,id)
    assert.equal(canPost,true)
    assert.deepEqual(members.filter(x=>x.isLeader).map(x=>x.id),[id])
    assert.deepEqual(members.map(x=>x.id).sort(),ids.toSorted())
  }
  await check(lead)
  assert.ok((await Promise.all(Array.from({length:8},()=>open(group)))).every(x=>x===room))
  const old=await get(group)
  assert.deepEqual(old.members.map(x=>x.duty).sort(),['统筹','核对数量','复核','汇总'].sort())
  await assert.rejects(save(team('重名成员',lead,[lead,a,a])),/重复/)
  await assert.rejects(save(team('组外负责人',extra,ids)),/负责人/)
  await assert.rejects(save(team('空团队',lead,[])),/20/)
  await assert.rejects(save(team('过大团队',lead,Array(21).fill(lead))),/20/)
  await assert.rejects(save({...old,dispatchMode:'mystery'}),/委派/)
  assert.deepEqual(await get(group),old)
  passed('A05 team roster, leader, eight simultaneous opens and invalid edits')
  const alone=await save(team('单人验收组',c,[c]))
  const only=await open(alone)
  assert.equal((await api('identity',{session:only})).members.length,1)
  await assert.rejects(api('sessionPost',{session:only,text:'@核对甲 请核对',requestId:'A06-foreign'}))
  passed('A06 singleton cannot route a foreign member')
  const sole=await get(c)
  await assert.rejects(save({...sole,enabled:false}),/接任/)
  await assert.rejects(save({...sole,enabled:false},[{team:alone,revision:(await get(alone)).revision,successor:a}]),/接任/)
  assert.deepEqual(await get(c),sole)
  assert.equal((await api('identity',{session:only})).speaker.id,c)
  passed('A07 no valid replacement leaves leader active')
  const ask=async(name,id,model,requestId)=>{
    const receipt=await api('sessionPost',{session:room,text:'@'+name+' 现在由谁负责',requestId})
    assert.equal(receipt.target,id)
    const detail=await wait(receipt.thread)
    assert.ok(detail.messages.some(m=>m.agentId===id&&m.model===model))
    const feed=await api('sessionInfo',{session:room,run:receipt.run})
    const reply=feed.messages.find(m=>m.agentId===id&&m.model===model)
    assert.equal(reply?.name,name)
    return {run:receipt.run,reply}
  }
  const verifyHistory=async({run,reply})=>{
    const feed=await api('sessionInfo',{session:room,run})
    assert.ok(feed.messages.some(m=>m.agentId===reply.agentId&&m.name===reply.name&&m.model===reply.model&&m.text===reply.text))
  }
  const leaderReply=await ask('总监',lead,'coder','old-leader')
  const branch=await api('teamsession',{id:group,agent:b})
  assert.notEqual(branch.sessionId,room)
  const {workspaces}=await api('workspaceInfo')
  const target=workspaces[0]
  const workspace=await api('bindWorkspace',{workspaceId:target.id,team:group})
  assert.equal((await api('identity',{session:workspace.sessionId})).speaker.id,lead)
  const updated={...old,leader:b,autoPlan:false,dispatchMode:'confirm'}
  await save(updated)
  await assert.rejects(save(old),/刷新/)
  const refreshed=await api('identity',{session:workspace.sessionId})
  assert.equal(refreshed.speaker.id,b)
  assert.equal((await api('openTeam',{id:group,session:workspace.sessionId})).sessionId,workspace.sessionId)
  passed('A08 workspace route changed in place')
  const previous=await who()
  assert.equal(previous.canPost,true)
  assert.equal(previous.speaker.id,b)
  await assert.rejects(api('openTeam',{id:group,session:branch.sessionId}),/负责人|会话/)
  assert.equal((await api('identity',{session:branch.sessionId})).canPost,false)
  assert.equal((await api('openTeam',{id:group,session:room})).sessionId,room)
  assert.equal(await open(group),room)
  await check(b)
  assert.equal((await who()).speaker.model,'vision')
  const successorReply=await ask('复核乙',b,'vision','new-leader')
  await verifyHistory(leaderReply)
  passed('A08 both model replies under original sender names')
  const current=await get(group)
  assert.equal(current.autoPlan,false)
  assert.equal(current.dispatchMode,'confirm')
  assert.equal((await get(b)).policy,'none')
  passed('A08 edit leader, verify model, settings, session and stale rejection')
  const secondary=await save(team('并行组',b,[b,a]))
  const secondaryRoom=await open(secondary)
  const next=await get(secondary),former=await get(b)
  const choices=[{team:group,revision:current.revision,successor:lead},{team:secondary,revision:next.revision,successor:a}]
  await assert.rejects(save({...former,enabled:false},choices.slice(1)),/接任/)
  await assert.rejects(save({...former,enabled:false},[choices[0],{...choices[1],revision:0}]),/刷新/)
  assert.deepEqual(await get(group),current)
  assert.deepEqual(await get(secondary),next)
  await save({...former,enabled:false},choices)
  await check(lead)
  assert.equal((await api('identity',{session:secondaryRoom})).speaker.id,a)
  assert.equal((await get(b)).enabled,false)
  assert.equal((await who()).members.find(x=>x.id===b).enabled,false)
  passed('A07-A08 two-team atomic replacement and disable')
  await stop()
  await boot()
  await check(lead)
  assert.equal(await open(group),room)
  assert.equal(await open(secondary),secondaryRoom)
  assert.equal((await api('identity',{session:secondaryRoom})).speaker.id,a)
  assert.equal((await get(b)).enabled,false)
  assert.deepEqual(await get(a),original)
  await verifyHistory(leaderReply)
  await verifyHistory(successorReply)
  passed('A02-A08 restart continuity')
  for(let i=0;i<16;i++){
    const author=i%2===0?a:lead
    const edit={...await get(group),leader:author}
    const writes=await Promise.allSettled([save(edit),save(edit)])
    assert.equal(writes.filter(x=>x.status==='fulfilled').length,1)
    assert.match(writes.find(x=>x.status==='rejected').reason.message,/刷新/)
    assert.equal(await open(group),room)
    await check(author)
    assert.equal((await api('identity',{session:workspace.sessionId})).speaker.id,author)
    assert.equal(await open(secondary),secondaryRoom)
  }
  passed('A08 sixteen leader transitions under simultaneous saves, no duplicate roots')
  const active=await get(lead)
  await save({...active,name:'新总监',model:'vision'})
  await check(lead)
  assert.equal(await open(group),room)
  assert.equal((await who()).speaker.name,'新总监')
  assert.equal((await who()).speaker.model,'vision')
  await verifyHistory(leaderReply)
  await verifyHistory(successorReply)
  passed('A08 rename, model edit and retained earlier authors')
  await api('remove',{profile:await get(lead),successors:[{team:group,revision:(await get(group)).revision,successor:a}]})
  assert.equal(await open(group),room)
  assert.equal((await who()).speaker.id,a)
  assert.equal((await who()).members.some(m=>m.id===lead),false)
  await verifyHistory(leaderReply)
  await verifyHistory(successorReply)
  passed('A08 explicit deletion of leader in isolated fixture, successor and immutable history')
}finally{
  await stop()
  mock.close()
  mock.closeAllConnections()
}