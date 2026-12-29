import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {dispatch} from '../plugin/index.js'

const last=async f=>(await f.room.sessionInfo('main')).group.filter(m=>m.key.startsWith('a:')).at(-1)?.dispatchCheck
const log=(f,name,args,isError)=>{
  const callId='call-'+f.events.length
  f.log('tool/call',{name,arguments:JSON.stringify(args),callId})
  f.log('tool/result',{message:{role:'tool',toolCallId:callId,isError,content:[]}})
}

test('receiptless dispatch promises are flagged even with a later qualifying clause',async t=>{
  const f=fixture(t)
  for(const [i,line] of ['已让甲立刻开跑：任务已提交后台，让它直接读取交付目录。','任务已提交后台。',
    '甲已经接单，正在修改。','已安排甲开始工作。','已派发给甲，如果有结果我会告诉你。',
    '已派发给甲，之前的订单继续核对。','已派发给甲，尚未看到结果。','我已经委派给甲，如果遇到失败再处理。',
    '已通知甲补交，我会继续跟进。','我已派单，预计稍后完成。'].entries()){
    f.user('q'+i,'安排甲修改订单')
    await f.end(line)
    assert.equal((await last(f))?.state,'missing',line)
  }
  await f.restart()
  assert.equal((await last(f))?.state,'missing')
  assert.equal(f.calls.length,0)
})

test('questions, corrections, orders, denials and past work remain ordinary conversation',async t=>{
  const f=fixture(t)
  for(const [i,line] of ['甲已经接单了吗？','已让甲开工，实际上没有派单。','订单已经接单，待商户处理。',
    '如果甲已经接单，我就稍后汇总。','之前已让甲修改，如果有消息会同步。','没有派单，稍后再处理。',
    '你说“已派单”，实际还没有。','你说甲已接单。','我会让甲开工。','已交给甲，实际未提交。',
    '已提交后台了吗？','任务已提交后台，实际上尚未派单。'].entries()){
    f.user('q'+i,'普通问答')
    await f.end(line)
    assert.equal(await last(f),undefined,line)
  }
})

test('a successful read-only plan listing cannot erase a previous failed plan submission',async t=>{
  const f=fixture(t)
  f.user('q','安排甲检查订单')
  log(f,'group_plan',{op:'draft'},true)
  log(f,'group_plan',{op:'list'},false)
  await f.end('收到。')
  assert.equal((await last(f))?.state,'rejected')
  assert.equal(f.calls.length,0)
})

test('a shared call ID and distinct duplicate IDs do not multiply assignments under contention',async t=>{
  const f=fixture(t)
  f.user('q','安排甲和乙分别核对')
  const tasks=[item('核对甲区订单'),item('核对乙区订单','乙')]
  const admitted=await Promise.all(Array.from({length:64},()=>f.send(tasks,'shared-id')))
  for(const rows of admitted)assert.deepEqual(rows,admitted[0])
  const copies=await Promise.allSettled(Array.from({length:64},(_,i)=>f.send(tasks,'dup-'+i)))
  assert.equal(copies.filter(a=>a.status==='fulfilled').length,0)
  await f.pending(2)
  assert.equal(f.db.get('SELECT count(*) n FROM group_dispatches').n,2)
  assert.equal(new Set(f.calls.map(c=>c.task.run)).size,2)
})

test('concurrent approval clicks after a restart admit exactly one action for each pending member',async t=>{
  const f=fixture(t,{approval:true})
  f.user('q','按地区核对订单')
  const jobs=[]
  for(let i=0;i<4;i++)jobs.push(...await f.send([item('核对地区 '+i+' 的金额'),item('核对地区 '+i+' 的明细','乙')]))
  for(const job of jobs)assert.equal((await f.wait(job)).waiting.slot,'plan')
  await f.end('等待审批。')
  await f.restart()
  const pending=async()=>(await f.room.sessionInfo('main')).projects.filter(p=>p.waiting?.slot==='plan')
  assert.equal((await pending()).length,8)
  const invoke=(job,yes)=>dispatch(f.db,f.flow,f.room.runtime,{action:'approve',id:job.thread,run:job.run,session:'main',
    team:f.team,bindingId:f.room.group.current('main').bindingId,slot:'plan',yes,controlRevision:0},{team:f.room})
  const result=await Promise.allSettled(Array.from({length:64},(_,i)=>jobs.map((job,j)=>invoke(job,(j+i)%2===0))).flat())
  assert.equal(result.filter(a=>a.status==='fulfilled').length,8)
  await f.pending(4)
  assert.equal((await pending()).length,0)
  assert.equal(f.db.get('SELECT count(*) n FROM decisions').n,8)
  assert.deepEqual(f.calls.map(c=>c.task.run).sort(),jobs.filter((_,i)=>i%2===0).map(j=>j.run).sort())
  for(const job of jobs.filter((_,i)=>i%2===0)){
    assert.equal((await f.deliver(job,'已核对')).waiting.slot,'final')
    await assert.rejects(invoke(job,true))
  }
  assert.equal(f.calls.length,4)
})
