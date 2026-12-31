import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {fixture,item} from './dispatch-fixture.mjs'
import {host,workerHost} from './compaction-host.mjs'
import {installPolicy} from '../plugin/policy.js'
import {observeTeamInput} from '../plugin/group-input.js'

const release='发布订单到生产环境'
const wait=async()=>{for(let i=0;i<5;i++)await tick()}
const reply=(questions,choice)=>({answers:questions.map(q=>({id:q.id,selected:choice===null?[]:[q.options[choice].label]}))})
function session(t){
  const f=fixture(t,{extras:['丙']})
  f.cards=[]
  f.ctx.get=key=>key==='userQuestions'?{ask:async({agent,questions,signal})=>{
    assert.equal(f.ctx.agents.get(agent.id),agent)
    assert(!signal.aborted)
    const {promise,resolve,reject}=Promise.withResolvers()
    const card={sid:agent.id,questions,signal,answer:c=>resolve(reply(questions,c)),fail:reject}
    f.cards.push(card)
    f.respond?.(card)
    return promise
  }}:undefined
  f.input=id=>{
    f.user(id,'修复订单'+id)
    observeTeamInput(f.room.group,f.main.session,f.events.at(-1).data,{warn:assert.fail})
  }
  f.plan=async(id,member='甲',tasks=[{id:'release',member,task:release+id,after:[]}])=>{
    f.input(id)
    const d=await f.call('group_plan',{op:'draft',goal:'核对订单'+id,tasks})
    await f.end('已安排')
    await wait()
    return {session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,id:d.id,version:d.version}
  }
  f.count=table=>f.db.get('SELECT count(*) n FROM group_operation_'+table).n
  f.run=async(name,args,agent=f.main)=>{
    const exec={agent,name,arguments:args,callId:crypto.randomUUID(),signal:new AbortController().signal}
    const pre=await f.hooks['tools/pre-execute'](exec,async()=>({kind:'allow'}))
    return pre.kind==='allow'?f.hooks.guard(exec)||'executed':pre.reason
  }
  return f
}

for(const denyFirst of [true,false])for(const operation of ['deploy','git_push'])
test('144.31 simultaneous team grant and explicit rejection · '+operation+' deny first '+denyFirst,async t=>{
  const f=session(t)
  installPolicy(f.ctx,f.db,f.flow.health)
  const peer=f.ctx.agents.get('other')
  const event={role:'user',source:{kind:'user'},id:'b',content:[{type:'text',text:'修复订单B'}]}
  peer.status='running'
  peer.session.snapshotEvents=()=>[{type:'turn/start',seq:0},{type:'user/message',seq:1,data:event}]
  f.dispatch.claim({agent:peer,message:event})
  observeTeamInput(f.room.group,peer.session,event,{warn:assert.fail})
  f.input('a')
  const invoke=a=>f.run(operation,operation==='deploy'?{env:'production'}:{},a)
  const a=invoke(f.main),b=invoke(peer)
  await wait()
  assert.equal(f.cards.length,2)
  const allow=()=>f.cards.find(c=>c.sid==='main').answer(2)
  const refuse=()=>f.cards.find(c=>c.sid==='other').answer(3)
  if(denyFirst){refuse();await b;allow()}else{allow();await a;refuse()}
  assert.equal(await a,'executed')
  assert.match(await b,/拒绝/)
  assert.equal(f.count('pending'),0)
  assert.equal(f.count('answers'),2)
  assert.match(await invoke(peer),/拒绝/)
  await f.restart()
  installPolicy(f.ctx,f.db,f.flow.health)
  assert.match(await invoke(peer),/拒绝/)
  assert.equal(f.cards.length,2)
})

test('144.31 two live plans keep independent answers across later work and recovery',async t=>{
  const f=session(t)
  await f.plan('a')
  await f.plan('b','乙')
  f.cards[0].answer(1)
  await wait()
  assert.deepEqual(f.calls.map(c=>c.member.name),['甲'])
  assert.equal(f.count('pending'),1)
  f.cards[1].answer(3)
  await wait()
  await f.deliver({thread:f.calls[0].task.id,run:f.calls[0].task.run},'完成')
  await f.restart()
  await f.room.group.plan.recover()
  await f.plan('c','丙',[{id:'read',member:'丙',task:'核对订单',after:[]}])
  assert.deepEqual(f.calls.map(c=>c.member.name),['甲','丙'])
  assert.equal(f.cards.length,2)
  assert.equal(f.count('pending'),0)
})

test('144.31 previously open card survives defaults, restart and a late answer',async t=>{
  const f=session(t)
  await f.plan('a')
  const b=await f.plan('b','乙')
  f.cards[0].answer(1)
  await wait()
  await f.deliver({thread:f.calls[0].task.id,run:f.calls[0].task.run},'完成')
  await f.restart()
  await f.room.group.plan.recover()
  await wait()
  assert.equal(f.calls.length,1)
  f.cards[1].answer(2)
  await wait()
  assert.equal(f.count('answers'),1)
  assert.equal(f.count('pending'),1)
  const retries=Array.from({length:16},()=>f.room.group.instructions.approvals.retry({...b,resume:true}))
  await wait()
  assert.equal(f.cards.length,3)
  f.cards[2].answer(3)
  await Promise.all(retries)
  assert.equal(f.count('pending'),0)
  assert.equal(f.calls.length,1)
})

test('144.31 skipped Web cards stay quiet even after restart, manual retry is coalesced',async t=>{
  const f=session(t)
  f.respond=c=>c.answer(null)
  const a=await f.plan('a')
  await f.plan('b','乙')
  await f.restart()
  await Promise.all(Array.from({length:64},()=>f.room.group.workflow.recover()))
  await f.room.group.instructions.approvals.retry({...a,resume:true})
  assert.equal(f.cards.length,2)
  assert.equal(f.count('pending'),2)
  assert.equal(f.calls.length,0)
  f.respond=c=>c.answer(0)
  await Promise.all(Array.from({length:64},()=>f.room.group.instructions.approvals.retry(a)))
  await wait()
  assert.equal(f.cards.length,3)
  assert.equal(f.calls.length,1)
  assert.equal(f.count('pending'),1)
})

test('144.31 completion of a pending prerequisite does not duplicate a batch question',async t=>{
  const f=session(t)
  await f.plan('a','甲',[
    {id:'check',member:'甲',task:'核对订单',after:[]},
    {id:'push',member:'乙',task:'提交代码并推送',after:[]},
    {id:'release',member:'丙',task:release,after:['check']}
  ])
  const {task}=f.calls[0]
  await f.deliver({run:task.run,thread:task.id},'检查完成')
  await wait()
  assert.equal(f.cards.length,1)
  f.cards[0].answer(3)
  await wait()
  assert.equal(f.count('answers'),2)
  assert.equal(f.calls.length,1)
})

test('144.31 long batch preserves full details and one native decision',async t=>{
  const f=session(t)
  await f.plan('a','甲',Array.from({length:10},(_,i)=>({id:'item'+i,member:'甲',task:release+'核对'.repeat(1550)+'订单'+i,after:[]})))
  assert.equal(f.cards.length,1)
  assert.equal(f.cards[0].questions.length,1)
  const {detail}=f.cards[0].questions[0]
  assert(detail.length>30000)
  for(let i=0;i<10;i++)assert(detail.includes('订单'+i))
  f.cards[0].answer(3)
  await wait()
  assert.equal(f.count('answers'),10)
  assert.equal(f.calls.length,0)
})

test('144.31 reordered tool input is single use, distinct content remains independent',async t=>{
  const f=session(t)
  installPolicy(f.ctx,f.db,f.flow.health)
  f.input('a')
  f.respond=c=>c.answer(1)
  const mail=arg=>f.run('send_email',arg)
  const first={to:'nobody@example.invalid',content:'订单',extra:{a:1,b:2}}
  const replay={extra:{b:2,a:1},content:'订单',to:first.to}
  const results=await Promise.all(Array.from({length:32},(_,i)=>mail(i%2?first:replay)))
  assert.equal(results.filter(s=>s==='executed').length,1)
  await f.restart()
  installPolicy(f.ctx,f.db,f.flow.health)
  assert.match(await mail(replay),/重复/)
  assert.equal(await mail({...first,content:'订单2'}),'executed')
  assert.equal(f.cards.length,1)
  assert.equal(f.count('uses'),2)
})

test('144.31 question service failure is retriable on the same turn',async t=>{
  const f=session(t)
  installPolicy(f.ctx,f.db,f.flow.health)
  f.input('a')
  f.respond=c=>c.fail(new Error('provider unavailable'))
  assert.match(await f.run('deploy',{env:'production'}),/未获授权/)
  f.respond=c=>c.answer(0)
  assert.equal(await f.run('deploy',{env:'production'}),'executed')
  assert.equal(f.cards.length,2)
})

test('144.31 partially overlapping batches ask only for the new operation',async t=>{
  const f=session(t)
  installPolicy(f.ctx,f.db,f.flow.health)
  f.input('a')
  const first=Promise.all([f.run('git_push',{}),f.run('git_commit',{})])
  await wait()
  const second=Promise.all([f.run('deploy',{env:'test'}),f.run('git_push',{})])
  await wait()
  assert.equal(f.cards.length,1)
  f.cards[0].answer(0)
  assert.deepEqual(await first,['executed','executed'])
  await wait()
  assert.equal(f.cards.length,2)
  assert.equal(f.cards[1].questions[0].question,'该操作涉及“发布”，是否允许？')
  f.cards[1].answer(0)
  const [deploy,push]=await second
  assert.equal(deploy,'executed')
  assert.match(push,/重复/)
})

for(const name of ['git_push','deploy'])test('144.31 revoking a spent default cannot reissue '+name,async t=>{
  const f=session(t)
  installPolicy(f.ctx,f.db,f.flow.health)
  f.input('a')
  f.respond=c=>c.answer(1)
  const args=name==='deploy'?{env:'production'}:{}
  assert.equal(await f.run(name,args),'executed')
  const r=f.room.workspace.route('main'),approvals=f.room.group.instructions.approvals
  const list=approvals.defaults(r,f.db.snapshot(f.team))
  approvals.revoke({session:'main',team:f.team,bindingId:r.bindingId,id:list.entries[0].id,confirmed:true,version:list.version})
  assert.match(await f.run(name,args),/重复/)
  assert.equal(f.cards.length,1)
})

test('144.31 identical external effects from two members share a receipt, distinct targets do not',async t=>{
  const f=session(t)
  installPolicy(f.ctx,f.db,f.flow.health)
  f.input('a')
  f.respond=c=>c.answer(0)
  await f.send(['甲','乙'].map(m=>item('推送代码，发布订单到生产环境，外发给客户',m)))
  await f.pending(2)
  const workers=await Promise.all(f.calls.map(c=>workerHost(t,f,c)))
  try{
    for(const [name,args] of [['git_push',{}],['deploy',{env:'production'}],['send_email',{to:'a@example.invalid'}]]){
      assert.equal(await f.run(name,args,workers[0].agent),'executed')
      assert.match(await f.run(name,args,workers[1].agent),/重复/)
    }
    assert.equal(await f.run('send_email',{to:'b@example.invalid'},workers[1].agent),'executed')
  }finally{for(const w of workers)w.dispose()}
  assert.equal(f.cards.length,1)
})

test('144.31 equivalent direct release never asks again before or after compaction',async t=>{
  const f=session(t)
  f.input('a')
  f.respond=c=>c.answer(0)
  const h=await host(t,{f})
  const [job]=await f.send([item(release)])
  await f.pending(1)
  await f.deliver(job,'完成')
  await assert.rejects(f.send([item(release+'。')]),/相同分工/)
  for(let n=0;n<4;n++){
    if(n)h.chunks()
    assert.ok(await h.compact())
    h.sync()
  }
  await assert.rejects(f.send([item('请'+release)]),/相同分工/)
  assert.equal(f.cards.length,1)
  assert.equal(f.calls.length,1)
})
