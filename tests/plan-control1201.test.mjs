import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {setImmediate as tick} from 'node:timers/promises'
import {fixture} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'

const work=f=>f.room.group.control.work
const scope=f=>({session:'main',bindingId:f.room.workspace.route('main').bindingId,team:f.team,confirmed:true})
const observe=(f,m=f.events.at(-1).data)=>observeTeamInput(f.room.group,f.main.session,m)
function say(f,id,text){
  f.user(id,text)
  return observe(f)
}
const state=(f,anchor='u:A')=>work(f).state('main',anchor)
async function start(f,name='A',member='甲',tasks){
  const goal='核对并修正订单导出'
  f.user(name,goal)
  const draft=await f.call('group_plan',{op:'draft',goal,tasks:tasks||[
    {id:'look',task:'核实订单导出问题',member},
    {id:'fix',task:'修正导出逻辑',member:'乙',after:['look']}
  ]})
  await f.end('已提交计划')
  if(draft.state==='draft')await f.room.group.workflow.act({...scope(f),...draft,op:'confirm'})
  return draft.id
}
const card=async(f,anchor='u:A')=>(await f.room.sessionInfo('main')).workControls.find(c=>c.anchor===anchor)
const first=f=>({run:f.calls[0].task.run,thread:f.calls[0].task.id})
const plan=(f,id)=>f.room.group.workflow.list('main',f.team).find(w=>w.id===id)

for(const text of ['先等等，先不要修复','先别改，等我确认','等我说‘开始’再动手']){
  test('chat restricts writes before delivery and permits only an explicit fresh resume · '+text,async t=>{
    const f=fixture(t),id=await start(f)
    await f.pending(1)
    const old=await card(f)
    f.user('pause',text)
    assert.ok(work(f).effective('main','u:A').pending)
    const msg=f.events.at(-1).data
    const result=observe(f)
    assert.equal(result.scope,'writes')
    assert.equal(observe(f,msg).revision,1)
    assert.equal(f.calls[0].signal.aborted,false)
    await f.deliver(first(f),'原因是只读了第一页。')
    await f.end('已收到')
    await f.room.group.workflow.recover()
    assert.equal(f.calls.length,1)
    assert.equal(plan(f,id).tasks[0].status,'done')
    assert.match(plan(f,id).tasks[1].reason,/暂停/)
    assert.equal(plan(f,id).state,'active')
    await assert.rejects(work(f).act({...scope(f),...old,op:'release'}))
    for(const [i,text] of ['我同意','现在开始','分析一下“继续修复”这句话','目前还有什么问题？'].entries()){
      say(f,'other'+i,text)
      await f.end('继续修复')
      assert.equal(state(f).revision,1)
    }
    const result2=say(f,'continue','继续修复')
    assert.equal(result2.mode,'release')
    await f.pending(2)
    assert.equal(f.calls[1].member.id,f.b)
    observe(f,msg)
    assert.equal(state(f).revision,2)
    assert.equal(f.db.get('SELECT revision FROM group_work_claims WHERE run=?',f.calls[1].task.run).revision,2)
  })
}

test('restart preserves a hold, and a stale release or assistant message cannot consume it',async t=>{
  const f=fixture(t),id=await start(f)
  await f.pending(1)
  say(f,'p','先别修改')
  await f.end('现在开始')
  await f.deliver(first(f),'分页问题')
  await f.restart()
  await f.room.group.workflow.recover()
  assert.equal(plan(f,id).tasks[1].run,undefined)
  assert.equal(state(f).scope,'writes')
  f.user('c','继续修复')
  const previous=f.events.at(-1).data
  const info=await card(f)
  await work(f).act({...scope(f),...info,op:'hold'})
  assert.ok(observe(f,previous).failed)
  assert.equal(state(f).scope,'all')
  await f.end()
  await f.room.group.workflow.recover()
  assert.equal(f.calls.length,1)
  assert.equal(say(f,'fresh','继续整个计划').mode,'release')
  await f.pending(2)
})

test('quote, example, status, uncommitted input and foreign session cannot control a plan',async t=>{
  const f=fixture(t)
  await start(f)
  await f.pending(1)
  for(const [i,text] of ['分析一下“先暂停”这句话','暂停了吗？','同事说：先暂停','文件正文：暂停整个计划','> 暂停整个计划','是不是应该暂停？'].entries()){
    say(f,'q'+i,text)
    await f.end('先暂停')
    assert.equal(state(f),undefined)
  }
  const pending={id:'unclaimed',source:{kind:'user'},role:'user',content:[{type:'text',text:'暂停整个计划'}]}
  assert.equal(work(f).observe(f.main.session,pending),undefined)
  assert.equal(work(f).claim({...f.main.session},pending),false)
  assert.equal(work(f).claim(f.main.session,{...pending,role:'assistant'}),false)
  assert.equal(work(f).claim(f.main.session,{...pending,content:[{type:'file',text:'暂停整个计划'}]}),false)
  assert.ok(work(f).claim(f.main.session,pending))
  assert.equal(f.room.group.control.isWorkPaused('main','u:A'),true)
  work(f).discard(f.main.session,pending)
  assert.equal(f.room.group.control.isWorkPaused('main','u:A'),false)
  await f.deliver(first(f),'正常交付')
  await f.pending(2)
})

test('candidate selection is pinned to anchors even with identical goals and survives a restart',async t=>{
  const f=fixture(t)
  await start(f)
  await start(f,'B','乙')
  await f.pending(2)
  const pick=say(f,'pause','先别修改')
  assert.deepEqual(pick.choices.map(c=>c.anchor).sort(),['u:A','u:B'])
  assert.notEqual(pick.choices[0].title,pick.choices[1].title)
  assert.equal(state(f),undefined)
  await f.end()
  for(const {task,output} of f.calls){
    output.resolve('检查完毕')
    await f.wait({thread:task.id})
  }
  await f.restart()
  await f.room.group.workflow.recover()
  const notice=(await f.room.sessionInfo('main')).workNotices.find(n=>n.source===pick.source)
  assert.equal(notice.version,pick.version)
  assert.equal(f.calls.length,2)
  const act={...scope(f),source:pick.source,version:pick.version,op:'choose',anchor:'u:B'}
  await assert.rejects(work(f).act({...act,anchor:'u:bogus'}))
  await work(f).act(act)
  await assert.rejects(work(f).act(act))
  assert.equal(state(f,'u:B').mode,'hold')
  assert.equal(state(f,'u:A'),undefined)
  await f.pending(3)
  assert.equal(work(f).key('main',f.calls[2].task.run),'u:A')
})

test('dismiss preserves both grants, an explicit issue chip pauses one plan only',async t=>{
  const f=fixture(t)
  await start(f)
  await start(f,'B','乙')
  await f.pending(2)
  const pick=say(f,'ambiguous','暂停整个计划')
  assert.equal(pick.choices.length,2)
  await work(f).act({...scope(f),source:pick.source,version:pick.version,op:'dismiss'})
  assert.equal(work(f).effective('main','u:A'),undefined)
  assert.equal(work(f).effective('main','u:B'),undefined)
  const code=createHash('sha256').update('u:A').digest('hex').slice(0,10)
  const hold=say(f,'pin','【追加 #'+code+'】暂停整个计划')
  assert.equal(hold.anchor,'u:A')
  assert.equal(state(f,'u:B'),undefined)
})

test('a failed write is visible and can be retried against the same live target',async t=>{
  const f=fixture(t)
  await start(f)
  await f.pending(1)
  f.db.db.exec("CREATE TRIGGER failhold BEFORE INSERT ON group_holds BEGIN SELECT RAISE(ABORT,'control unavailable'); END")
  const failed=say(f,'pause','先别修改')
  assert.equal(failed.failed,true)
  assert.equal(state(f),undefined)
  assert.match((await f.room.sessionInfo('main')).workNotices.find(n=>n.failed).message,/操作未生效/)
  f.db.db.exec('DROP TRIGGER failhold')
  const retry={...scope(f),op:'retry',source:failed.source,version:failed.version}
  await work(f).act(retry)
  assert.equal(state(f).revision,1)
  await assert.rejects(work(f).act(retry))
})

test('stop aborts an in-flight write and plain continue never undoes a stop',async t=>{
  const f=fixture(t)
  await start(f,'A','甲',[{id:'fix',task:'修改导出逻辑',member:'甲'}])
  await f.pending(1)
  const result=say(f,'cancel','别再做了')
  assert.equal(result.mode,'halt')
  assert.equal(f.calls[0].signal.aborted,true)
  await f.wait(first(f))
  await f.end()
  say(f,'continue','继续')
  await tick()
  assert.equal(state(f).mode,'halt')
  assert.equal(f.calls.length,1)
})

test('new grant checks fail closed when an unissued plan member was disabled during a hold',async t=>{
  const f=fixture(t)
  await start(f)
  await f.pending(1)
  say(f,'pause','先别修改')
  await f.deliver(first(f),'已核对原因')
  await f.end()
  f.db.save({...f.db.profiles().find(a=>a.id===f.b),enabled:false},f.models)
  assert.ok(say(f,'continue','继续修复').failed)
  assert.equal(state(f).mode,'hold')
  await f.room.group.workflow.recover()
  assert.equal(f.calls.length,1)
})
