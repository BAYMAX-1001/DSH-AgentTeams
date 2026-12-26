import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {prepare} from '../plugin/files.js'
import {fixture,item} from './dispatch-fixture.mjs'

const identity=f=>({session:'main',team:f.team,bindingId:f.room.group.current('main').bindingId})
const context=f=>f.room.group.leaderContext(f.main.session)
const view=f=>f.room.sessionInfo('main')
const worker=(f,i)=>f.room.group.workerPrompt(f.calls[i].task,f.calls[i].member)
const record=f=>f.room.group.followups.observe(f.main.session,f.events.at(-1).data)
const withdraw=(f,key)=>f.room.group.mark({...identity(f),op:'delete',key,confirmed:true,version:0})
async function start(f,key,side){
  f.user(key,'核对退款设计文档和交付，范围为'+side)
  const [job]=await f.send([{...item('核对金额'+side),acceptance:['覆盖'+side+'样本']}])
  await f.pending(key==='A'?1:2)
  return job
}
async function pair(t){
  const f=fixture(t),a=await start(f,'A','东区'),b=await start(f,'B','西区')
  const code=(await view(f)).group.find(m=>m.key==='u:A').issueCode
  return {f,a,b,code}
}

test('same-topic dispatches to the same worker stay on separate human questions before and after a claim',async t=>{
  const {f,a,b,code}=await pair(t)
  const g=f.room.group
  assert.match(f.calls[0].prompt,/范围为东区/)
  assert.match(f.calls[1].prompt,/范围为西区/)
  assert.doesNotMatch(f.calls[1].prompt,/东区/)
  f.db.sql('INSERT INTO group_progress VALUES(?,?,?,?)',a.run,'p','已核实东区订单',Date.now())
  f.db.sql('INSERT INTO group_progress VALUES(?,?,?,?)',b.run,'p','已核实西区订单',Date.now())
  f.db.sql('INSERT INTO group_progress VALUES(?,?,?,?)',a.run,'unsafe','secret=不可注入',Date.now())
  await f.end('西区已登记')
  const text='【追加 #'+code+'】 也核对退款时效'
  const message={id:'extra',source:{kind:'user'},content:[{type:'text',text}]}
  f.log('turn/start',{turn:7})
  f.dispatch.claim({agent:f.main,message})
  const before=g.leaderContext(f.main.session,{key:'u:extra',turn:7,text})
  assert.match(before,/已核实东区订单/)
  assert.doesNotMatch(before,/西区|不可注入/)
  f.main.status='running'
  f.log('user/message',message)
  record(f)
  const transcript=structuredClone(f.events)
  for(const result of [context(f),await worker(f,0)]){
    assert.match(result,/范围为东区/)
    assert.match(result,/也核对退款时效/)
    assert.match(result,/覆盖东区样本/)
    assert.doesNotMatch(result,/西区|不可注入/)
  }
  assert.doesNotMatch(await worker(f,1),/东区|时效/)
  const own=await f.call('group_history',{current:true,source:'u:A'})
  assert.match(own.text,/东区/)
  await assert.rejects(f.call('group_history',{current:true,source:'u:B'}))
  assert.deepEqual(f.events,transcript)
  const summary=(await view(f)).taskContexts
  assert.equal(summary.length,2)
  assert.deepEqual(summary.map(x=>x.sources),[['u:extra'],[]])
  assert.ok(summary.every(x=>x.runs===1&&x.checks===1&&x.records>=2))
  assert.doesNotMatch(JSON.stringify(summary),/东区|西区|不可注入|退款/)
  assert.deepEqual((await f.room.sessionInfo('other')).taskContexts,[])
})

test('matching filenames select only this question’s publication and recover from durable links',async t=>{
  const {f,a,b,code}=await pair(t)
  for(const [i,job,side] of [[0,a,'东区'],[1,b,'西区']]){
    writeFileSync(join(prepare(f.db,f.calls[i].task),'deliverables','退款设计文档.md'),side+'采用单笔结算')
    await f.deliver(job,side+'录入完成 deliverables/退款设计文档.md')
  }
  assert.match(context(f),/西区采用单笔结算/)
  assert.doesNotMatch(context(f),/东区/)
  f.user('similar','核对退款设计文档和交付，范围为北区')
  assert.doesNotMatch(context(f),/单笔结算|录入完成/)
  f.user('extra','【追加 #'+code+'】 核对退款设计文档和交付')
  record(f)
  const previous=(await view(f)).taskContexts
  assert.ok(previous.every(x=>x.deliveries===1))
  await f.restart()
  assert.deepEqual((await view(f)).taskContexts,previous)
  assert.match(context(f),/东区采用单笔结算/)
  assert.doesNotMatch(context(f),/西区|北区/)
  const reply=(await view(f)).group.find(m=>m.run===a.run&&m.kind==='reply')
  await withdraw(f,reply.key)
  assert.doesNotMatch(context(f),/录入完成|单笔结算/)
  await withdraw(f,'u:extra')
  assert.equal(context(f),'')
  assert.deepEqual((await view(f)).taskContexts[0].sources,[])
})

test('unresolved follow-ups, stale bindings, withdrawn sources and revoked readers cannot expand a task',async t=>{
  const {f,a}=await pair(t)
  f.user('ambiguous','顺便告诉我，历史订单也受影响吗？')
  record(f)
  assert.doesNotMatch(context(f),/东区|西区/)
  assert.ok((await view(f)).taskContexts.every(x=>!x.sources.length))
  await f.room.group.followups.act({...identity(f),confirmed:true,op:'select',source:'u:ambiguous',anchor:'u:A'})
  assert.match(context(f),/范围为东区/)
  assert.doesNotMatch(context(f),/西区/)
  const member=f.db.profiles().find(a=>a.id===f.a)
  f.db.save({...member,policy:'none'},f.models)
  assert.doesNotMatch(await worker(f,0),/范围为东区|历史订单/)
  f.db.sql("UPDATE group_dispatches SET binding='obsolete' WHERE run=?",a.run)
  assert.doesNotMatch(context(f),/东区|西区/)
  assert.deepEqual((await view(f)).taskContexts.map(x=>x.anchor),['u:B'])
  await withdraw(f,'u:B')
  assert.deepEqual((await view(f)).taskContexts,[])
})
