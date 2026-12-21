import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {Store,Notice} from '../plugin/store.js'
import {Flow} from '../plugin/flow.js'
import {SessionBridge} from '../plugin/session-bridge.js'
import {GroupChat} from '../plugin/group-chat.js'
import {GroupPlan,parseGroupPlan} from '../plugin/group-plan.js'
import {callChains} from '../plugin/call-chain.js'

const names=['负责人','大肥鱼','绯雪','QQ机器人','小明','小黄鱼']
const agents=names.map(name=>({name,id:name,enabled:true}))
const parse=(text,extra={})=>parseGroupPlan({agents},{text,...extra})
const rows=p=>p.steps.map(x=>[x.member.name,x.stage,x.todo])
const serial='@大肥鱼 看图，然后 @绯雪 根据结果写文案，最后 @QQ机器人 审核'
const shared='@小黄鱼 @小明 分别评审'
const image={name:'图.png',data:'YWJj',mediaType:'image/png'}
const file={name:'备注.txt',data:'YWJj'}

test('a claimed native @ and a raw @ produce the same parallel and sequential plan',()=>{
  assert.deepEqual(parse(serial),parse('看图，然后 @绯雪 根据结果写文案，最后 @QQ机器人 审核',{target:'大肥鱼',targetName:'大肥鱼'}))
  assert.deepEqual(rows(parse(serial)),[['大肥鱼',1,'看图'],['绯雪',2,'根据结果写文案'],['QQ机器人',3,'审核']])
  assert.deepEqual(parse(shared),parse('@小明 分别评审',{target:'小黄鱼'}))
  assert.deepEqual(rows(parse('＠小黄鱼、＠小明 分别评审，再由 @绯雪 汇总')),[
    ['小黄鱼',1,'分别评审'],['小明',1,'分别评审'],['绯雪',2,'汇总']])
  assert.deepEqual(rows(parse('@大肥鱼 看图，@绯雪 写文，随后 @小明 复核')),[
    ['大肥鱼',1,'看图'],['绯雪',1,'写文'],['小明',2,'复核']])
  assert.deepEqual(rows(parse('@小黄鱼 看图→@小明 复核')), [['小黄鱼',1,'看图'],['小明',2,'复核']])
})

test('no secondary calls from prose, mailboxes, quoted examples, links or code',()=>{
  for(const text of ['@小明 请检查','讨论 @小明 方案','@小明 例子：“然后 @绯雪 写文案”','@小明 a@绯雪.com',
    '@小明 读 `@绯雪 示例`','@小明 https://example.com/@绯雪 测试','@小明 复述\n> @绯雪 写\n',
    '@小明 代码\n```txt\n然后 @绯雪 写\n```'])
    assert.equal(parse(text),undefined,text)
  for(const text of ['@小明 先询问 @绯雪 是否可用','@小明 @小明 核对','@小明 看，然后 @未知 核对',
    '@小明 @大肥鱼 @绯雪 @小黄鱼 评审','@小明 看，然后 @绯雪','@小明 画图，@大肥鱼呀 核对'])
    assert.throws(()=>parse(text),Notice,text)
  assert.equal(parse(serial,{quote:{}}),undefined)
  assert.throws(()=>parse(serial,{target:'小明',targetName:'旧名'}),Notice)
  assert.throws(()=>parseGroupPlan({agents:agents.map(a=>({...a,enabled:a.id!=='绯雪'}))},{text:serial}),Notice)
})

function setup(t){
  const dir=mkdtempSync(join(process.cwd(),'.test-group-plan-'))
  const models=names.map(model=>({model,provider:'mock',efforts:[],image:model==='大肥鱼'}))
  const f={calls:[],paused:new Set(),stopped:new Set(),models,dir}
  const start=()=>{
    const db=f.db=new Store(dir)
    if(!f.team){
      const ids=f.ids=Object.fromEntries(names.map(name=>[name,db.save({kind:'agent',name,model:name,provider:'mock'},models)]))
      f.team=db.save({kind:'team',name:'团队',leader:ids['负责人'],members:names.map(n=>({id:ids[n]}))},models)
    }
    const runtime={catalog:async()=>models,request:async(task,a,text,pic,signal)=>{
      f.calls.push({name:a.name,pic,text,run:task.run})
      const response=await f.onRequest?.(a.name,signal)
      return {text:response??('结果-'+a.name)}
    }}
    const flow=f.flow=new Flow(db,runtime)
    const binding=f.binding={session:'root',team:f.team,kind:'team',active:true,bindingId:'bind',bindingRevision:1}
    const room=f.room=flow.team={flow,db,runtime,ctx:{},workspace:{route:()=>binding},settle:(_id,run)=>f.plan.settle(run)}
    room.sessions=new SessionBridge(room)
    room.sessions.check=async()=>({session:{id:'root'}})
    room.sessions.current=()=>!f.stale
    room.group=new GroupChat(room)
    const plan=f.plan=room.group.plan=new GroupPlan(room)
    room.group.control={owns:()=>false,isPaused:(_sid,r)=>f.paused.has(r),isStopped:(_sid,r)=>f.stopped.has(r)}
    room.group.workerPrompt=async task=>plan.prompt(task.run)
    f.send=async(text,parts={},other={},invocation)=>{
      const snap=db.snapshot(f.team),p={text,requestId:'request',...other}
      return plan.post('root',binding,snap,p,plan.parse(snap,p),parts,invocation)
    }
  }
  start()
  f.drain=async()=>{
    while(f.flow.active.size)await Promise.all(Array.from(f.flow.active.values(),v=>v.job))
  }
  f.status=r=>f.db.detail(r.thread).status
  f.restart=async()=>{await f.flow.close();f.db.close();start();await f.flow.recover();await f.plan.recover()}
  t.after(async()=>{await f.flow.close();f.db.close();rmSync(dir,{recursive:true,force:true})})
  return f
}

test('concurrent duplicate sends launch once, hand off real answers, keep approved attachments and display one user turn',async t=>{
  const f=setup(t)
  const [a,b]=await Promise.all([f.send(serial,{image,file}),f.send(serial,{image,file})])
  assert.deepEqual(a,b)
  assert.equal(a.steps.length,3)
  assert.equal(a.plan,'r:'+a.run)
  await f.drain()
  assert.deepEqual(f.calls.map(c=>c.name),['大肥鱼','绯雪','QQ机器人'])
  assert.deepEqual(f.calls.map(c=>c.pic?.data),['YWJj',undefined,undefined])
  assert.match(f.calls[1].text,/结果-大肥鱼/)
  assert.match(f.calls[2].text,/结果-绯雪/)
  assert.deepEqual(a.steps.map(r=>f.status(r)),['done','done','done'])
  for(const r of a.steps)assert.equal(readFileSync(join(f.db.detail(r.thread).cwd,'shared',file.name),'utf8'),'abc')
  await assert.rejects(f.send(serial,{image}),/不同内容/)
  const items=f.room.group.timeline('root',f.db.snapshot(f.team))
  f.plan.timeline('root',items)
  assert.deepEqual(items.filter(m=>m.mine).map(m=>m.text),[serial])
  assert.ok(items.every(item=>item.anchor===a.plan))
  const projects=a.steps.map(s=>({run:s.run,member:s.target,kind:'mention'}))
  f.plan.decorate({sessionId:'root',team:f.team,projects})
  assert.deepEqual(projects.map(p=>p.todo),['看图','根据结果写文案','审核'])
  const trees=callChains(projects,items,f.ids['负责人'])
  assert.equal(trees.length,1)
  assert.deepEqual(trees[0].nodes.map(n=>n.parent),[null,a.run,a.steps[1].run])
  assert.equal(f.plan.count('root',a.plan),3)
  assert.equal(f.plan.count('other',a.plan),0)
  assert.deepEqual(f.plan.scope(a.steps[1].run).chain,a.steps.map(s=>s.target))
})

test('a join waits for every sibling and receives both results even if they finish in reverse order',async t=>{
  const f=setup(t)
  const gate=Promise.withResolvers()
  f.onRequest=name=>name==='小黄鱼'?gate.promise:undefined
  const a=await f.send(shared+'，然后 @绯雪 汇总')
  await f.flow.active.get(a.steps[1].thread).job
  assert.equal(f.status(a.steps[2]),'queued')
  assert.deepEqual(f.calls.map(c=>c.name),['小黄鱼','小明'])
  gate.resolve('小黄鱼独立意见')
  await f.drain()
  assert.match(f.calls[2].text,/小黄鱼独立意见/)
  assert.match(f.calls[2].text,/结果-小明/)
  assert.deepEqual(a.steps[2].parents,a.steps.slice(0,2).map(r=>r.run))
})

test('a failed sibling leaves independent work alone, retry releases downstream once and retains the first receipt',async t=>{
  const f=setup(t)
  f.onRequest=name=>{if(name==='小明')throw new Notice('未完成')}
  const text=shared+'，然后 @绯雪 汇总'
  const a=await f.send(text)
  await f.drain()
  assert.deepEqual(a.steps.map(f.status),['done','blocked','cancelled'])
  assert.throws(()=>f.plan.canReplace(a.steps[1].run,a.steps[0].target),Notice)
  assert.throws(()=>f.plan.canReplace(a.steps[2].run,a.steps[2].target),Notice)
  let retry
  f.flow.start({owner:f.team,target:f.ids['大肥鱼'],text:'重新评审'},f.models,null,{parentSession:'root',groupTarget:true,onBegin:task=>{
    retry=task.run
    f.room.sessions.record(task,'root','mention',f.ids['大肥鱼'],'retry')
    f.plan.replace(a.steps[1].run,retry,task.id,f.ids['大肥鱼'])
  }})
  await f.drain()
  f.plan.settle(retry)
  await f.plan.recover()
  assert.deepEqual(f.calls.map(c=>c.name),['小黄鱼','小明','大肥鱼','绯雪'])
  assert.match(f.calls.at(-1).text,/结果-大肥鱼/)
  assert.deepEqual(await f.send(text),a)
  assert.equal(f.status(a.steps[2]),'done')
})

test('a paused join survives a restart and multiple settlement signals',async t=>{
  const f=setup(t)
  const gate=Promise.withResolvers()
  f.onRequest=name=>name==='大肥鱼'?gate.promise:undefined
  const a=await f.send(serial)
  f.paused.add(a.run)
  gate.resolve('已读图片')
  await f.drain()
  assert.deepEqual(a.steps.map(f.status),['done','queued','queued'])
  await f.restart()
  assert.equal(f.calls.length,1)
  f.paused.clear()
  f.plan.settle(a.run)
  f.plan.settle(a.run)
  await f.drain()
  await f.restart()
  assert.deepEqual(f.calls.map(c=>c.name),['大肥鱼','绯雪','QQ机器人'])
  assert.deepEqual(await f.send(serial),a)
})

test('the approval and stop paths never release downstream prematurely',async t=>{
  const f=setup(t)
  const a=await f.send(serial,{},{approval:true})
  await f.drain()
  assert.deepEqual(a.steps.map(f.status),['approval','queued','queued'])
  f.flow.approve(a.thread,a.run,'plan',true)
  await f.drain()
  assert.deepEqual(a.steps.map(f.status),['approval','queued','queued'])
  f.flow.approve(a.thread,a.run,'final',false)
  await f.drain()
  assert.deepEqual(a.steps.map(f.status),['rejected','cancelled','cancelled'])
  assert.equal(f.calls.length,1)
})

test('deleted or empty output and a changed session stop dependent calls',async t=>{
  for(const reason of ['empty','deleted','stale']){
    const f=setup(t)
    const gate=Promise.withResolvers()
    f.onRequest=()=>gate.promise
    const a=await f.send(serial)
    f.paused.add(a.run)
    gate.resolve(reason==='empty'?'  ':'结果')
    await f.drain()
    if(reason==='deleted'){
      const seq=f.db.get("SELECT seq FROM messages WHERE thread=? AND json_extract(data,'$.kind')='reply'",a.thread).seq
      f.db.sql("INSERT INTO group_marks VALUES('root',?,1,?)",'m:'+seq,JSON.stringify({deleted:true}))
    }
    if(reason==='stale')f.stale=true
    f.paused.clear()
    f.plan.settle(a.run)
    await f.drain()
    assert.equal(f.calls.length,1)
    assert.deepEqual(a.steps.map(f.status),['done','cancelled','cancelled'])
  }
})

test('preflight and a failed reservation leave no partial jobs or launches',async t=>{
  const f=setup(t)
  await assert.rejects(f.send(shared,{image}),/没有可接收/)
  await assert.rejects(f.send(serial,{file:{...file,name:'../bad'}}),/文件名无效|附件不可用/)
  await assert.rejects(f.send(serial,{},{},{signal:AbortSignal.abort()}))
  const record=f.room.sessions.record.bind(f.room.sessions)
  f.room.sessions.record=(...args)=>{
    record(...args)
    if(args[3]===f.ids['绯雪'])throw new Notice('模拟写入失败')
  }
  await assert.rejects(f.send(serial),/模拟写入失败/)
  assert.equal(f.calls.length,0)
  for(const table of ['team_session_runs','jobs','threads','group_steps','group_plans'])
    assert.equal(f.db.get('SELECT count(*) n FROM '+table).n,0)
})
