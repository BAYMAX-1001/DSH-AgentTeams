import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {setImmediate as tick} from 'node:timers/promises'
import {Store,Notice} from '../plugin/store.js'
import {Flow} from '../plugin/flow.js'
import {TeamRoom} from '../plugin/teamroom.js'
import {TaskWindows} from '../plugin/task-windows.js'
import {teamPresetId} from '../plugin/presets.js'
import {assessReport} from '../plugin/group-quality.js'
import {fixture} from './dispatch-fixture.mjs'

const names=['负责人','大肥鱼','绯雪','QQ机器人','小黄鱼','小明']
const models=names.map(model=>({model,provider:'test',efforts:[],image:model==='大肥鱼'}))
const serial='@大肥鱼 看图，然后 @绯雪 根据结果写文案，最后 @QQ机器人 审核'
const pictures=[{type:'image',attachment:{name:'图.png',mediaType:'image/png',bytes:3}}]
const docs=[{type:'file',attachment:{name:'需求.txt',bytes:3}}]

// Only host sessions, attachment reads and model replies are simulated.
// Commands, receipts, controls, persisted jobs and recovery use production APIs.
async function setup(t){
  const root=mkdtempSync(join(tmpdir(),'group-interop-'))
  const live=new Map(),saved=new Map(),f={calls:[]}
  const ws={id:'ws',path:root,title:'项目',sessionIds:[],async attachSession(id){
    if(!this.sessionIds.includes(id))this.sessionIds.push(id)
  }}
  const ctx={
    workspaceRegistry:{get:id=>id===ws.id?ws:null,list:()=>[ws],archivedSessionIds:[]},
    sessions:{get:id=>live.get(id)?.session,async flush(s){saved.set(s.id,s.header)}},
    agents:live,agentPresets:{presetForSession:s=>s.header.agentPreset},
    sessionQuery:{async observeSession(id){
      if(!saved.has(id))throw Error('missing session')
      return {header:saved.get(id),cursor:-1,[Symbol.dispose](){}}
    }},
    sessionController:{
      async create({sessionId:id,agentPreset}){
        await ws.attachSession(id)
        const session={id,header:{id,agentPreset,cwd:ws.path},snapshotEvents:()=>[]}
        const agent={session,status:'idle',ctx:{commands:{register:def=>agent.command=def}},
          inbox:{nextTurn:[]},followup(m){this.inbox.nextTurn.push(m)}}
        live.set(id,agent)
        f.room.installCommands(agent,f.team)
        return {sessionId:id,agentPreset}
      },
      async rename(){},
      async resolveAgent(id){return {agent:live.get(id)}}
    },
    get(key){return key==='attachments'?{
      async readImage(){return {data:Buffer.from('abc')}},
      async *readFileStream(){yield Buffer.from('abc')}
    }:undefined}
  }
  const runtime={ctx,catalog:async()=>models,request:async(task,a,prompt,pic,signal,request)=>{
    const sessionId='side-'+task.id
    const session={id:sessionId,header:{origin:'side',parentSession:task.parentSession},
      snapshotEvents:()=>[{type:'user/message',data:{source:{rpcId:request}}}]}
    f.db.sql('INSERT OR IGNORE INTO links VALUES(?,?,?)',task.id,a.id,sessionId)
    f.db.sql('INSERT OR IGNORE INTO managed_branches(session,parent) VALUES(?,?)',sessionId,task.parentSession)
    task.groupControl.sending(task,a,request,{session})
    task.groupControl.received(task.run,request,session)
    const call={name:a.name,run:task.run,thread:task.id,sessionId,prompt,pic,signal}
    f.calls.push(call)
    const reply=await f.onRequest?.(call)
    signal.throwIfAborted()
    return {sessionId,text:reply??('交付-'+a.name),model:a.model,provider:a.provider}
  }}
  const start=()=>{
    const db=f.db=new Store(root)
    const flow=f.flow=new Flow(db,runtime)
    const room=f.room=new TeamRoom(db,runtime,{ensureTeamById:async id=>teamPresetId(id)},ctx)
    flow.team=room
    room.flow=flow
    flow.windows=new TaskWindows(flow,room.workspace)
  }
  const close=async()=>{
    await f.room.group.quality.close()
    await f.flow.close()
    await f.flow.windows.source.close()
    await f.room.close()
    f.db.close()
    live.clear()
  }
  start()
  t.after(async()=>{await close();rmSync(root,{force:true,recursive:true})})
  f.ids=Object.fromEntries(names.map(name=>[name,f.db.save({kind:'agent',name,model:name,provider:'test',policy:'inherit'},models)]))
  f.team=f.db.save({kind:'team',name:'团队',leader:f.ids['负责人'],members:names.map(name=>({id:f.ids[name]}))},models)
  const bound=await f.room.bindWorkspace({workspaceId:ws.id,team:f.team})
  f.session=bound.session
  f.restart=async()=>{
    await close()
    start()
    await f.flow.recover()
    await f.room.group.plan.recover()
  }
  f.drain=async()=>{
    while(f.flow.active.size)await Promise.all([...f.flow.active.values()].map(x=>x.job))
  }
  f.feed=()=>f.room.sessionInfo(f.session)
  f.project=async run=>(await f.feed()).projects.find(p=>p.run===run)
  f.post=(text,extra={})=>f.room.sessionPost(f.session,{text,...extra})
  f.command=async(p,attachments=[])=>{
    const agent=live.get(f.session)
    const result=await agent.command.handler({agent,rawInput:JSON.stringify(p),attachments,commandId:randomUUID()})
    assert.equal(result.kind,'success',result.text)
    return JSON.parse(result.text)
  }
  f.action=async(run,op,extra={})=>{
    const project=await f.project(run)
    return {session:f.session,bindingId:bound.bindingId,team:f.team,run,thread:project.thread,
      version:project.receipt.version,op,confirmed:true,...extra}
  }
  f.act=async(...args)=>f.room.group.control.act(await f.action(...args))
  return f
}

async function until(fn){
  for(let i=0;i<100;i++){
    if(await fn())return
    await tick()
  }
  assert.fail('expected worker state was not reached')
}

function block(f,name){
  const gate=Promise.withResolvers()
  f.onRequest=async({name:actor,signal})=>{
    if(actor!==name)return
    await Promise.race([gate.promise,new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))])
  }
  return gate
}

test('a native claim joins one durable plan, delivers only to named members and is idempotent across reloads',async t=>{
  const f=await setup(t)
  const p={target:f.ids['大肥鱼'],targetName:'大肥鱼',text:serial.slice(5),requestId:'single'}
  const [a,b]=await Promise.all([f.command(p,pictures),f.command(p,pictures)])
  assert.deepEqual(a,b)
  await f.drain()
  const feed=await f.feed()
  assert.equal(feed.callChains.length,1)
  assert.equal(feed.callChains[0].key,'r:'+a.run)
  assert.deepEqual(feed.group.filter(m=>m.mine).map(m=>m.text),[serial])
  assert.equal(feed.group[0].media[0].name,'图.png')
  assert.deepEqual(feed.projects.map(p=>p.receipt.state),['done','done','done'])
  assert.deepEqual(f.calls.map(c=>c.name),['大肥鱼','绯雪','QQ机器人'])
  assert.deepEqual(f.calls.map(c=>c.pic?.data),['YWJj',undefined,undefined])
  assert.match(f.calls[1].prompt,/交付-大肥鱼/)
  assert.match(f.calls[2].prompt,/交付-绯雪/)
  await f.restart()
  const replay=await f.post(serial,{requestId:'single',image:{name:'图.png',mediaType:'image/png',data:'YWJj'}})
  assert.equal(replay.run,a.run)
  assert.equal(f.calls.length,3)
  await assert.rejects(f.post(serial,{requestId:'single'}),/不同内容/)
})

test('a long prerequisite is referenced by its published reply key and unrelated turns stay outside the worker prompt',async t=>{
  const f=await setup(t)
  f.onRequest=({name})=>name==='大肥鱼'?'前序结论'+'证据'.repeat(7500)+'末尾信息':undefined
  const request=await f.post(serial)
  await f.drain()
  const feed=await f.feed(),first=feed.group.find(m=>m.run===request.run&&m.kind==='reply')
  const prompt=f.calls[1].prompt
  assert.ok(prompt.length<3000)
  assert.ok(first.text.endsWith('末尾信息')&&prompt.includes(first.key))
  assert.match(prompt,/前序结论/)
  assert.doesNotMatch(prompt,/末尾信息/)
  assert.doesNotMatch(f.calls[2].prompt,/前序结论|末尾信息/)
})

test('text-only members keep relevant predecessor details without being told to call an unavailable lookup',async t=>{
  const f=await setup(t)
  const member=f.db.profiles().find(p=>p.id===f.ids['绯雪'])
  f.db.save({...member,policy:'none'},models)
  f.onRequest=({name})=>name==='大肥鱼'?'直接交付'+'证据'.repeat(1500)+'末尾信息':undefined
  await f.post(serial)
  await f.drain()
  assert.match(f.calls[1].prompt,/末尾信息/)
  assert.doesNotMatch(f.calls[1].prompt,/group_history|group_knowledge/)
})

test('one named member still accepts a compact @ without a space',async t=>{
  const f=await setup(t)
  const a=await f.post('@大肥鱼看图')
  const b=await f.command({target:f.ids['大肥鱼'],targetName:'大肥鱼',text:'@大肥鱼看图'})
  await f.drain()
  assert.deepEqual([a.target,b.target],[f.ids['大肥鱼'],f.ids['大肥鱼']])
  assert.deepEqual(f.calls.map(c=>c.name),['大肥鱼','大肥鱼'])
  assert.ok(f.calls.every(c=>c.prompt.endsWith('看图')))
})

test('pausing an accepted call drains its answer and holds the relay until continued',async t=>{
  const f=await setup(t),gate=block(f,'大肥鱼')
  const a=await f.post(serial)
  await until(()=>f.calls.length===1)
  assert.equal((await f.project(a.run)).receipt.accepted,true)
  await f.act(a.run,'pause')
  gate.resolve()
  await until(()=>f.db.detail(a.thread).messages.some(m=>m.kind==='reply'))
  assert.equal((await f.project(a.run)).receipt.state,'paused')
  assert.equal((await f.project(a.steps[1].run)).receipt.state,'queued')
  assert.equal(f.calls.length,1)
  await f.act(a.run,'continue')
  await f.drain()
  assert.deepEqual(f.calls.map(c=>c.name),['大肥鱼','绯雪','QQ机器人'])
})

test('a queued pause survives closing and reopening the store, and stale controls cannot replay it',async t=>{
  const f=await setup(t),gate=block(f,'大肥鱼')
  const a=await f.post(serial)
  const next=a.steps[1]
  await until(()=>f.calls.length===1)
  await f.act(next.run,'pause')
  gate.resolve()
  await f.drain()
  assert.equal(f.calls.length,1)
  await f.restart()
  assert.equal((await f.project(next.run)).receipt.state,'paused')
  const p=await f.action(next.run,'continue')
  await f.room.group.control.act(p)
  await f.drain()
  await assert.rejects(f.room.group.control.act(p),Notice)
  await f.restart()
  assert.deepEqual(f.calls.map(c=>c.name),['大肥鱼','绯雪','QQ机器人'])
  assert.equal((await f.feed()).callChains.length,1)
})

for(const op of ['retry','reassign'])test('a failed middle step can '+op+' once and release only its waiting successor',async t=>{
  const f=await setup(t)
  f.onRequest=({name})=>{if(name==='绯雪')throw new Notice('模拟网络错误')}
  const a=await f.command({text:serial,requestId:'order'},[...pictures,...docs])
  await f.drain()
  const step=a.steps[1]
  assert.deepEqual((await f.feed()).projects.map(p=>p.receipt.state),['done','failed','stopped'])
  f.onRequest=()=> '新交付-'+op
  const p=await f.action(step.run,op,op==='reassign'?{target:f.ids['小明']}:{})
  const result=await f.room.group.control.act(p)
  await assert.rejects(f.room.group.control.act(p),Notice)
  await f.drain()
  const name=op==='reassign'?'小明':'绯雪'
  assert.deepEqual(f.calls.map(c=>c.name),['大肥鱼','绯雪',name,'QQ机器人'])
  assert.equal(f.calls[2].pic,null)
  assert.match(f.calls[2].prompt,/交付-大肥鱼/)
  assert.ok(f.calls[3].prompt.includes('新交付-'+op))
  assert.equal(f.db.detail(result.thread).messages[0].file,'需求.txt')
  const feed=await f.feed()
  assert.equal(feed.callChains.length,1)
  const nodes=feed.callChains[0].nodes
  assert.equal(nodes.find(n=>n.run===a.steps[2].run).parent,result.run)
  assert.equal(nodes.find(n=>n.run===result.run).via,op)
  assert.equal(nodes.find(n=>n.run===result.run).parent,step.run)
  assert.equal((await f.project(step.run)).receipt.state,'replaced')
  assert.equal((await f.project(a.steps[2].run)).receipt.state,'done')
})

test('stopping a queued member preserves an independent parallel branch and prevents the join',async t=>{
  const f=await setup(t),gate=block(f,'小黄鱼')
  const a=await f.command({target:f.ids['小黄鱼'],targetName:'小黄鱼',text:'@小明 分别评审，然后 @绯雪 汇总，最后 @QQ机器人 审核'})
  await until(()=>f.calls.length===2)
  await f.act(a.steps[2].run,'stop')
  gate.resolve()
  await f.drain()
  assert.deepEqual(f.calls.map(c=>c.name),['小黄鱼','小明'])
  await f.restart()
  assert.deepEqual((await f.feed()).projects.map(p=>p.receipt.state),['done','done','stopped','stopped'])
  assert.equal(f.calls.length,2)
})

test('a restart with an in-flight side request seals the old attempt until reviewed',async t=>{
  const f=await setup(t)
  block(f,'绯雪')
  const a=await f.post(serial)
  await until(()=>f.calls.length===2)
  await f.restart()
  assert.deepEqual((await f.feed()).projects.map(p=>p.receipt.state),['done','interrupted','stopped'])
  assert.deepEqual(f.calls.map(c=>c.name),['大肥鱼','绯雪'])
  f.onRequest=null
  await f.act(a.steps[1].run,'retry')
  await f.drain()
  assert.deepEqual(f.calls.map(c=>c.name),['大肥鱼','绯雪','绯雪','QQ机器人'])
})

test('a paused successor stays resumable after the first member fails and a retry succeeds',async t=>{
  const f=await setup(t),gate=block(f,'大肥鱼')
  const wait=f.onRequest
  f.onRequest=async call=>{await wait(call);throw new Notice('网络超时')}
  const a=await f.post(serial)
  await until(()=>f.calls.length===1)
  await f.act(a.steps[1].run,'pause')
  gate.resolve()
  await f.drain()
  f.onRequest=null
  await f.act(a.run,'retry')
  await f.drain()
  const successor=await f.project(a.steps[1].run)
  assert.equal(successor.receipt.state,'paused')
  assert.ok(successor.receipt.actions.includes('continue'))
  await f.act(successor.run,'continue')
  await f.drain()
  assert.deepEqual(f.calls.map(c=>c.name),['大肥鱼','大肥鱼','绯雪','QQ机器人'])
})

test('a supplement submitted in flight reaches the same member and the join takes the corrected answer',async t=>{
  const f=await setup(t),gate=block(f,'大肥鱼')
  const a=await f.post(serial)
  await until(()=>f.calls.length===1)
  await f.act(a.run,'supplement',{text:'按新的数字更正'})
  f.onRequest=({name})=>name==='大肥鱼'?'修订稿-42':undefined
  gate.resolve()
  await f.drain()
  assert.deepEqual(f.calls.map(c=>c.name),['大肥鱼','大肥鱼','绯雪','QQ机器人'])
  assert.match(f.calls[1].prompt,/按新的数字更正/)
  assert.match(f.calls[2].prompt,/"text":"修订稿-42"/)
  assert.deepEqual((await f.project(a.run)).receipt.supplements.map(x=>x.status),['done'])
})

test('a live stop affects only that sibling and never promotes the join',async t=>{
  const f=await setup(t)
  block(f,'小明')
  const a=await f.post('@小黄鱼 @小明 分别评审，然后 @绯雪 汇总')
  await until(()=>f.calls.length===2)
  await f.act(a.steps[1].run,'stop')
  await f.drain()
  assert.deepEqual((await f.feed()).projects.map(p=>p.receipt.state),['done','stopped','stopped'])
  assert.equal(f.calls.length,2)
  assert.ok(f.calls.find(c=>c.name==='小明').signal.aborted)
})

test('a text-first plan retains the upload for the visual sibling and concurrent retries dispatch it just once',async t=>{
  const f=await setup(t)
  f.onRequest=({name})=>{if(name==='大肥鱼')throw new Notice('网络超时')}
  const a=await f.command({text:'@小明 整理思路，@大肥鱼 看图，然后 @绯雪 汇总'},pictures)
  await f.drain()
  assert.deepEqual(f.calls.map(c=>c.pic?.data),[undefined,'YWJj'])
  assert.equal((await f.feed()).group[0].media[0].name,'图.png')
  f.onRequest=null
  const p=await f.action(a.steps[1].run,'retry')
  const settled=await Promise.allSettled([f.room.group.control.act(p),f.room.group.control.act(p)])
  assert.equal(settled.filter(r=>r.status==='fulfilled').length,1)
  assert.ok(settled.find(r=>r.status==='rejected').reason instanceof Notice)
  await f.drain()
  assert.deepEqual(f.calls.map(c=>c.name),['小明','大肥鱼','大肥鱼','绯雪'])
  assert.deepEqual(f.calls.map(c=>c.pic?.data),[undefined,'YWJj','YWJj',undefined])
  assert.match(f.calls.at(-1).prompt,/"text":"交付-小明"/)
  assert.match(f.calls.at(-1).prompt,/"text":"交付-大肥鱼"/)
})

test('negative or quoted wording is never interpreted as authorization to contact another member',async t=>{
  const f=await setup(t)
  for(const text of ['@大肥鱼 只看图，不要再由 @绯雪 写文案','@大肥鱼 说明“然后 @绯雪 写文案”含义',
    '@大肥鱼 复述\n```txt\n随后 @绯雪 写文案\n```']){
    try{await f.post(text)}catch(e){assert.ok(e instanceof Notice)}
  }
  await f.drain()
  assert.ok(f.calls.every(c=>c.name==='大肥鱼'))
})

async function workAction(f,run,op,extra={}){
  const d=await f.feed()
  const w=d.workControls.find(w=>w.allRuns.includes(run))
  return {session:f.session,bindingId:d.bindingId,team:f.team,anchor:w.anchor,version:w.version,op,confirmed:true,...extra}
}
test('a whole hold blocks new steps, selective wake drains only the designated run, other requests continue',async t=>{
  const f=await setup(t)
  const gate=block(f,'大肥鱼')
  const p=await f.post(serial)
  const [one,two,three]=p.steps
  await until(()=>f.calls.length===1)
  const work=f.room.group.control.work
  const action=await workAction(f,one.run,'hold')
  await assert.rejects(work.act({...action,confirmed:false}),Notice)
  await work.act(action)
  await assert.rejects(work.act(action),Notice)
  const single=await f.post('@小明 其他工作')
  await until(async()=> (await f.project(single.run)).status==='done')
  gate.resolve()
  await tick()
  assert.equal((await f.project(one.run)).receipt.paused,true)
  await assert.rejects(work.act(await workAction(f,one.run,'wake',{run:single.run})),Notice)
  await work.act(await workAction(f,one.run,'wake',{run:one.run}))
  await until(async()=> (await f.project(one.run)).status==='done')
  assert.equal((await f.project(two.run)).status,'queued')
  await f.restart()
  assert.equal((await f.project(two.run)).receipt.paused,true)
  await f.room.group.control.work.act(await workAction(f,two.run,'wake',{run:two.run}))
  await f.drain()
  assert.equal((await f.project(two.run)).status,'done')
  assert.equal((await f.project(three.run)).status,'queued')
  await f.room.group.control.work.act(await workAction(f,three.run,'release'))
  await f.drain()
  assert.equal((await f.project(three.run)).status,'done')
  assert.deepEqual(f.calls.map(c=>c.name),['大肥鱼','小明','绯雪','QQ机器人'])
})
test('stopping a dispatch seals active and queued work and release cannot silently replay it',async t=>{
  const f=await setup(t)
  block(f,'大肥鱼')
  const p=await f.post(serial)
  await until(()=>f.calls.length===1)
  const work=f.room.group.control.work
  const action=await workAction(f,p.run,'halt')
  await assert.rejects(work.act({...action,bindingId:'gone'}),Notice)
  await work.act(action)
  await f.drain()
  assert.equal(f.calls[0].signal.aborted,true)
  const first=await f.project(p.run)
  assert.equal(first.receipt.actions.includes('retry'),false)
  assert.ok((await f.feed()).projects.every(p=>!['running','queued'].includes(p.status)))
  await work.act(await workAction(f,p.run,'release'))
  assert.ok((await f.project(p.run)).receipt.actions.includes('retry'))
  assert.equal(f.calls.length,1)
})
test('confirmed leader takeover receives bounded progress and a stale handoff cannot duplicate work',async t=>{
  const f=await setup(t)
  f.onRequest=({run})=>{
    f.db.sql('INSERT INTO group_progress VALUES(?,?,?,?)',run,'progress','已分析模块 A',Date.now())
    throw new Notice('TIMEOUT')
  }
  const first=await f.post('@大肥鱼 分析模块')
  await f.drain()
  const p=await f.action(first.run,'takeover')
  await assert.rejects(f.room.group.control.act({...p,confirmed:false}),Notice)
  f.onRequest=null
  const next=await f.room.group.control.act(p)
  await f.drain()
  assert.equal(next.mainSession,f.session)
  const messages=f.room.ctx.agents.get(f.session).inbox.nextTurn
  assert.equal(messages.length,1)
  assert.match(messages[0].content[0].text,/已分析模块 A/)
  assert.equal((await f.project(first.run)).receipt.state,'replaced')
  await assert.rejects(f.room.group.control.act(p),Notice)
  assert.equal(messages.length,1)
  assert.equal(f.calls.length,1)
})

async function workflow(f,tasks,autoRepair=false){
  const root={session:f.session,team:f.team,bindingId:(await f.feed()).bindingId}
  const w=f.room.group.workflow
  const plan=await w.act({...root,op:'draft',goal:'检查交付',tasks,autoRepair})
  assert.equal(f.calls.length,0)
  await w.act({...root,...plan,op:'confirm',confirmed:true})
  await f.drain()
  return {root,plan,list:()=>w.list(f.session,f.team).find(x=>x.id===plan.id)}
}
test('quoted, duplicate and fenced acceptance examples cannot pass a real review',()=>{
  const sample='~~~text\n验收1：通过 | 示例\n~~~\n> 验收2：通过 | 引用\n验收3：通过 | 版本一\n验收3：通过 | 版本二\n验收4：未通过 | 缺少说明'
  assert.deepEqual(assessReport(['a','b','c','d'],sample).map(r=>r.passed),[null,null,null,false])
})
test('missing evidence blocks only its successors and a versioned human check releases them once',async t=>{
  const f=await setup(t)
  const {root,list}=await workflow(f,[
    {id:'a',task:'评审输入框',member:f.ids['绯雪'],kind:'review',acceptance:['未超宽','支持键盘']},
    {id:'b',task:'发布建议',after:['a'],member:f.ids['QQ机器人']},
    {id:'c',task:'独立检查',member:f.ids['小明']}])
  assert.equal(f.calls.length,2)
  const a=list().tasks[0]
  assert.equal(a.quality.status,'pending')
  assert.ok(f.calls.find(c=>c.name==='绯雪').prompt.includes('验收1'))
  const q=f.room.group.quality
  const form={...root,version:a.quality.version,run:a.run,confirmed:true,evidence:['实际测试 360px','键盘选择通过']}
  await assert.rejects(q.confirm({...form,evidence:['','']}),Notice)
  await assert.rejects(q.confirm({...form,bindingId:'other'}),Notice)
  await q.confirm(form)
  await assert.rejects(q.confirm(form),Notice)
  await f.drain()
  assert.deepEqual(f.calls.map(c=>c.name).sort(),['小明','绯雪','QQ机器人'].sort())
  assert.equal(list().tasks[0].quality.author,'用户补充核验')
})
test('failed review triggers one authorized repair pair before the downstream summary',async t=>{
  const f=await setup(t)
  let first=true
  f.onRequest=({name})=>{
    if(name==='绯雪'&&first){first=false;return '验收1：未通过 | 缺交付文件'}
    return '验收1：通过 | 已核对内容'
  }
  const {list}=await workflow(f,[
    {id:'a',task:'实现',member:f.ids['大肥鱼'],kind:'develop',acceptance:['交付文件']},
    {id:'b',task:'审核',member:f.ids['绯雪'],kind:'review',after:['a'],acceptance:['交付文件']},
    {id:'c',task:'汇总',member:f.ids['小明'],after:['b']}],true)
  assert.deepEqual(f.calls.map(c=>c.name),['大肥鱼','绯雪','大肥鱼','绯雪','小明'])
  assert.equal(list().tasks.length,5)
  assert.equal(list().state,'done')
  const a=list().tasks[0],review=list().tasks.at(-1)
  const card=(await f.feed()).group.find(m=>m.run===a.run&&m.kind==='reply')
  assert.equal(review.quality.status,'passed')
  f.db.sql('INSERT INTO group_marks VALUES(?,?,?,?)',f.session,card.key,1,'{"deleted":true}')
  assert.equal(f.room.group.quality.result(review.run).status,'stale')
  assert.equal(list().state,'active')
})
test('repair is opt-in, failed evidence cannot be overwritten by a human confirmation',async t=>{
  const f=await setup(t)
  f.onRequest=()=> '验收1：未通过 | 无法读取'
  const {root,list}=await workflow(f,[{id:'a',task:'验收文件',kind:'verify',member:f.ids['绯雪'],acceptance:['可读']}])
  assert.equal(f.calls.length,1)
  const a=list().tasks[0]
  assert.equal(a.quality.status,'failed')
  await assert.rejects(f.room.group.quality.confirm({...root,run:a.run,version:1,evidence:['是'],confirmed:true}),Notice)
})
test('changed deliverable invalidates upstream review and recovery restores only missing records',async t=>{
  const f=await setup(t)
  let file
  f.onRequest=({thread,name})=>{
    if(name==='绯雪'){
      const dir=join(f.db.base,'workspaces','teams',f.team,thread,'deliverables')
      mkdirSync(dir,{recursive:true})
      file=join(dir,'check.txt')
      writeFileSync(file,'v1')
      return 'deliverables/check.txt\n验收1：通过 | 文件内容已核对'
    }
    return '验收1：通过 | 输出与要求一致'
  }
  const {list,plan}=await workflow(f,[
    {id:'a',task:'交付',member:f.ids['绯雪'],kind:'develop',acceptance:['清单']},
    {id:'b',task:'复审',after:['a'],member:f.ids['小明'],kind:'review',acceptance:['清单']}])
  const [a,b]=list().tasks
  assert.equal(b.quality.status,'passed')
  assert.equal(f.db.get('SELECT count(*) n FROM group_media WHERE run=?',a.run).n,1)
  f.db.sql('DELETE FROM group_verdicts WHERE run=?',b.run)
  f.db.sql("UPDATE group_workflows SET state='active' WHERE id=?",plan.id)
  await f.room.group.plan.recover()
  assert.equal(list().tasks[1].quality.status,'passed')
  writeFileSync(file,'v2')
  assert.deepEqual(list().tasks.map(t=>t.quality.status),['stale','stale'])
  assert.equal(f.calls.length,2)
})

async function failed143(t,decision){
  const f=await setup(t)
  f.onRequest=({name})=>name==='绯雪'?'验收1：未通过 | 无法读取\n验收2：通过 | 原格式正确':'已汇总'
  const {root,list}=await workflow(f,[
    {id:'a',task:'核对文件',kind:'verify',member:f.ids['绯雪'],acceptance:['可读','格式']},
    {id:'b',task:'汇总',member:f.ids['小明'],after:['a']}])
  const w=list(),a=w.tasks[0]
  assert.equal(a.quality.status,'failed')
  assert.equal(f.calls.length,1)
  const form={...root,version:a.quality.version,workflow:w.id,planVersion:w.version,run:a.run,confirmed:true,
    decision,evidence:['重新打开文档可读，内容共二十行','']}
  return {f,list,form,check:(opts={},signal)=>f.room.group.quality.confirm({...form,...opts},signal)}
}
test('failed plan allows explicit versioned acceptance once and preserves the failed review',async t=>{
  const {f,list,form,check}=await failed143(t,'acceptFailed')
  for(const stale of [{version:0},{workflow:'other'},{planVersion:0},{bindingId:'x'},{confirmed:false},{decision:undefined}])
    await assert.rejects(check(stale),Notice)
  const results=await Promise.allSettled(Array.from({length:20},()=>check({evidence:['','']})))
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1,results[0].reason?.stack)
  await f.drain()
  assert.deepEqual(f.calls.map(c=>c.name),['绯雪','小明'])
  const w=list()
  assert.equal(w.state,'done')
  const q=w.tasks[0].quality
  assert.equal(q.author,'用户人工验收')
  assert.equal(q.previous.criteria[0].evidence,'无法读取')
  assert.equal(q.criteria[1].evidence,'原格式正确')
  assert.equal(f.db.all('SELECT * FROM group_verdicts WHERE run=?',form.run).length,2)
})
test('supplemental recheck validates evidence without replay, blocks duplicate and stale results',async t=>{
  const {f,list,check}=await failed143(t,'recheck')
  const proof='重新打开文档可读，内容共二十行'
  let result,requests=0
  f.room.ctx.llm={async *stream(input){
    requests++
    assert.equal(input.tools,undefined)
    assert.ok(!input.messages[0].content[0].text.includes('原格式正确'))
    yield {type:'text-delta',text:JSON.stringify({items:result})}
    yield {type:'finish',reason:{kind:'stop'}}
  }}
  for(const items of [[],[{id:1,passed:true,quote:'来自另一份交付'}],[{id:1,passed:false,quote:proof}]]){
    result=items
    await assert.rejects(check(),Notice)
    assert.equal(list().tasks[0].quality.version,1)
  }
  result=[{id:1,passed:true,quote:proof}]
  for(const invalid of [proof+'，测试失败','计划明天再打开文档','尚未验证可以打开',proof+'，password: secret'])
    await assert.rejects(check({evidence:[invalid,'']}),Notice)
  assert.equal(requests,3)
  assert.equal(f.calls.length,1)
  const results=await Promise.allSettled(Array.from({length:32},()=>check()))
  assert.equal(requests,4)
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1,results[0].reason?.stack)
  await f.drain()
  assert.deepEqual(f.calls.map(c=>c.name),['绯雪','小明'])
  assert.equal(list().state,'done')
  assert.equal(list().tasks[0].quality.author,'负责人只读复验')
  assert.ok(f.calls[1].prompt.includes(proof))
  assert.doesNotMatch(f.room.group.quality.prompt(f.calls[1].run,false),/重新打开文档/)
})
test('a concurrent delivery edit invalidates an in-flight supplement and blocks dependencies',async t=>{
  const {f,list,form,check}=await failed143(t,'recheck')
  const key=(await f.feed()).group.find(m=>m.run===form.run&&m.kind==='reply').key
  f.room.ctx.llm={async *stream(){
    f.db.sql('INSERT INTO group_marks VALUES(?,?,?,?)',f.session,key,1,'{"deleted":true}')
    yield {type:'text-delta',text:JSON.stringify({items:[{id:1,passed:true,quote:form.evidence[0]}]})}
    yield {type:'finish',reason:{kind:'stop'}}
  }}
  await assert.rejects(check(),Notice)
  await f.drain()
  assert.equal(list().tasks[0].quality.status,'stale')
  assert.equal(f.calls.length,1)
})

test('automatic plan retains independent approvals after manual acceptance, including across restart',async t=>{
  const f=fixture(t,{approval:true})
  f.user('documents','请核对文档然后汇总')
  const plan=await f.call('group_plan',{op:'draft',goal:'核对文档',tasks:[
    {id:'a',task:'核对文档',member:'甲',kind:'verify',acceptance:['可读']},
    {id:'b',task:'汇总',member:'乙',after:['a']}]})
  assert.equal(plan.automatic,true)
  const [a]=f.room.group.workflow.runs(plan.id)
  assert.equal((await f.wait(a)).waiting.slot,'plan')
  f.flow.approve(a.thread,a.run,'plan',true)
  await f.pending(1)
  assert.equal((await f.deliver(a,'验收1：未通过 | 缺少本地文件')).waiting.slot,'final')
  f.flow.approve(a.thread,a.run,'final',true)
  await f.wait(a)
  assert.equal(f.room.group.quality.result(a.run).status,'failed')
  await f.restart()
  const form={session:'main',bindingId:f.room.workspace.route('main').bindingId,team:f.team,run:a.run,
    version:1,workflow:plan.id,planVersion:plan.version,decision:'acceptFailed',confirmed:true,
    evidence:['用户已核对纸质文档，允许按现状汇总。password: only-for-test']}
  await f.room.group.quality.confirm(form)
  const [,b]=f.room.group.workflow.runs(plan.id)
  assert.equal((await f.wait(b)).waiting.slot,'plan')
  assert.equal(f.calls.length,1)
  f.flow.approve(b.thread,b.run,'plan',true)
  await f.pending(2)
  assert.match(f.calls[1].prompt,/用户已核对纸质文档/)
  assert.doesNotMatch(f.calls[1].prompt,/only-for-test/)
  assert.equal((await f.deliver(b,'已按纸质文档汇总')).waiting.slot,'final')
  f.flow.approve(b.thread,b.run,'final',true)
  await f.wait(b)
  await f.restart()
  await f.room.group.plan.recover()
  assert.equal(f.room.group.workflow.read(plan.id).state,'done')
  assert.equal(f.room.group.quality.result(a.run).previous.status,'failed')
  await assert.rejects(f.room.group.quality.confirm(form),Notice)
  assert.equal(f.calls.length,2)
})

test('stopping a plan while a recheck is running invalidates the result and the old user confirmation',async t=>{
  const {f,form,check,list}=await failed143(t,'recheck')
  const work=f.room.group.control.work
  f.room.ctx.llm={async *stream(){
    await work.act(await workAction(f,form.run,'halt'))
    yield {type:'text-delta',text:JSON.stringify({items:[{id:1,passed:true,quote:form.evidence[0]}]})}
    yield {type:'finish',reason:{kind:'stop'}}
  }}
  await assert.rejects(check(),Notice)
  assert.ok(list().held)
  await assert.rejects(check({decision:'acceptFailed',planVersion:list().version}),Notice)
  await work.act(await workAction(f,form.run,'release'))
  await assert.rejects(check({decision:'acceptFailed'}),Notice)
  assert.equal(list().tasks[0].quality.status,'failed')
  assert.equal(f.calls.length,1)
})

test('cancelled recheck releases the run, accounts for usage and never replays on restart',async t=>{
  const {f,form,check}=await failed143(t,'recheck')
  const entered=Promise.withResolvers()
  f.room.ctx.llm={async *stream({signal}){
    yield {type:'usage',usage:{inputTokens:4,outputTokens:3}}
    entered.resolve()
    await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))
    yield {type:'finish',reason:{kind:'stop'}}
  }}
  const cancelled=assert.rejects(check(),Notice)
  await entered.promise
  await f.restart()
  await cancelled
  assert.equal(f.db.get("SELECT tokens FROM meter WHERE session LIKE 'quality-%'").tokens,7)
  assert.equal(f.room.group.quality.result(form.run).status,'failed')
  assert.equal(f.calls.length,1)
  await check({decision:'acceptFailed'})
  await f.drain()
  assert.equal(f.calls.length,2)
})

test('a delayed recheck cannot undo a concurrent manual acceptance or dispatch the next task twice',async t=>{
  const {f,form,check,list}=await failed143(t,'recheck')
  const started=Promise.withResolvers(),finish=Promise.withResolvers()
  f.room.ctx.llm={async *stream(){
    started.resolve()
    await finish.promise
    yield {type:'text-delta',text:JSON.stringify({items:[{id:1,passed:true,quote:form.evidence[0]}]})}
    yield {type:'finish',reason:{kind:'stop'}}
  }}
  const older=assert.rejects(check(),Notice)
  await started.promise
  try{await check({decision:'acceptFailed',evidence:['用户已确认纸质版本','']})}
  finally{finish.resolve()}
  await older
  await f.drain()
  assert.equal(list().tasks[0].quality.author,'用户人工验收')
  assert.equal(f.calls.length,2)
  assert.match(f.calls[1].prompt,/用户已确认纸质版本/)
  assert.doesNotMatch(f.calls[1].prompt,/重新打开文档可读/)
})

test('a missing model, cancelled request or withdrawn leader authority cannot approve a failed delivery',async t=>{
  const {f,form,check,list}=await failed143(t,'recheck')
  let requests=0
  f.room.ctx.llm={async *stream(){
    requests++
    const leader=f.db.profiles().find(a=>a.id===f.ids['负责人'])
    f.db.save({...leader,policy:'none',allowDelegate:false},models)
    yield {type:'text-delta',text:JSON.stringify({items:[{id:1,passed:true,quote:form.evidence[0]}]})}
    yield {type:'finish',reason:{kind:'stop'}}
  }}
  await assert.rejects(check({},AbortSignal.abort()),Notice)
  f.room.runtime.catalog=async()=>[]
  await assert.rejects(check(),/模型/)
  assert.equal(requests,0)
  f.room.runtime.catalog=async()=>models
  await assert.rejects(check(),Notice)
  await assert.rejects(check({decision:'acceptFailed'}),Notice)
  assert.equal(requests,1)
  assert.equal(list().tasks[0].quality.version,1)
  assert.equal(f.calls.length,1)
})
