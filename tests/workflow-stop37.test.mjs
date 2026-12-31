// DSH_BIN must point to the installed DSH lib/bin.js. Each test starts
// a native plan and suspends its child at a real persisted checkpoint.
import assert from 'node:assert/strict'
import test from 'node:test'
import {setImmediate as tick,setTimeout as delay} from 'node:timers/promises'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {childRows,start,invoke,checkpoint,lifecycle,until} from './workflow-recover36-host.mjs'

const jobs=Array.from({length:6},(_,i)=>({id:'check'+i,member:'乙',task:'核对库存编号 '+i}))
const outcome=p=>p.then(()=>assert.fail('cancelled work must not return a delivery'),e=>e)
const options={...hostOptions,timeout:45000}

async function exercise(t,run){
  const f=await mergeHost(t),env=await lifecycle(f),hosts=[]
  const worker=async call=>{
    const h=await checkpoint(t,f,call)
    hosts.push(h)
    await h.compact()
    return h
  }
  try{
    f.db.save({...f.db.profiles().find(p=>p.id===f.team),approval:true},f.models)
    const p=await start(f,env,{approve:true})
    const h=await worker(p)
    const rows=()=>childRows(f,p)
    const waiting=n=>until(()=>f.flow.childApprovals?.size===n&&rows().filter(r=>r.status==='approval').length===n)
    const finish=async kid=>{
      f.flow.approve(kid.thread,kid.run,'plan',true)
      await until(()=>f.calls.some(c=>c.task.run===kid.run))
      await worker(f.calls.find(c=>c.task.run===kid.run))
      await f.deliver(kid,'库存为 22。')
      await until(()=>f.db.detail(kid.thread).waiting?.slot==='final'&&f.flow.childApprovals.has(kid.run))
    }
    await run({f,p,h,rows,waiting,finish})
    if(f.flow.active.has(p.task.id))f.flow.stop(p.task.id)
    await until(()=>!f.flow.active.size&&!f.flow.childApprovals.size)
    assert.equal(f.db.get('SELECT count(*) n FROM jobs WHERE waiting IS NOT NULL').n,0)
    assert.equal(f.db.get('PRAGMA integrity_check').integrity_check,'ok')
    assert.equal(env.runner.stats().started,1)
    assert.equal(env.runner.stats().fallback,0)
  }finally{
    for(const host of hosts)await host.close()
    await env.close()
  }
}

for(const slot of ['plan','final'])test('37 stopping a child at '+slot+' releases the original workflow and its duplicate',options,t=>
  exercise(t,async({f,p,h,rows,waiting,finish})=>{
    const pending=outcome(invoke(f,p,[jobs[0]]))
    await waiting(1)
    const [kid]=rows()
    if(slot==='final')await finish(kid)
    const duplicate=outcome(invoke(f,p,[{...jobs[0],id:'again'}]))
    await h.compact()
    const ticket=f.flow.childApprovals.get(kid.run)
    // Simulate failure after clearing the approval in the stop transaction.
    // Neither the persisted decision nor the in-memory waiter may change.
    f.db.db.exec(`CREATE TEMP TRIGGER interrupt_stop BEFORE UPDATE OF status ON threads
      WHEN NEW.status='cancelled' BEGIN SELECT RAISE(ABORT,'stop rollback'); END`)
    try{await assert.rejects(f.act(kid,'stop'),/stop rollback/)}
    finally{f.db.db.exec('DROP TRIGGER interrupt_stop')}
    await tick()
    assert.equal(f.flow.childApprovals.get(kid.run),ticket)
    assert.equal(f.db.detail(kid.thread).waiting.slot,slot)
    const stops=await Promise.allSettled(Array.from({length:4},()=>f.act(kid,'stop')))
    assert.equal(stops.filter(r=>r.status==='fulfilled').length,1)
    await Promise.race([Promise.all([pending,duplicate]),delay(3000,null,{ref:false}).then(()=>assert.fail('parent still suspended'))])
    assert.equal(f.flow.childApprovals.size,0)
    assert.equal(f.db.detail(kid.thread).status,'cancelled')
    assert.equal(f.db.get('SELECT answer FROM decisions WHERE run=? AND slot=?',kid.run,slot).answer,'reject')
    assert.throws(()=>f.flow.approve(kid.thread,kid.run,slot,true))
    await assert.rejects(invoke(f,p,[jobs[0]]))
    assert.equal(rows().length,1)
    assert.equal(f.calls.length,slot==='plan'?1:2)
    assert.equal(f.db.detail(p.task.id).status,'running')
  }))

test('37 stopping a full wave of pending approvals admits the next three without aborting the parent',options,t=>
  exercise(t,async({f,p,h,rows,waiting})=>{
    const pending=outcome(invoke(f,p,jobs))
    await waiting(3)
    const first=rows()
    assert.equal(first.length,3)
    await h.compact()
    await Promise.all(first.map(k=>f.act(k,'stop')))
    await until(()=>rows().length===6)
    await waiting(3)
    assert.deepEqual(rows().map(r=>r.status),['cancelled','cancelled','cancelled','approval','approval','approval'])
    for(const k of rows().slice(3))f.flow.approve(k.thread,k.run,'plan',false)
    await pending
    assert.equal(f.calls.length,1)
    assert.equal(f.flow.childApprovals.size,0)
    assert.equal(f.db.detail(p.task.id).status,'running')
  }))

test('37 a group halt cancels plan and final approvals together without starting queued children',options,t=>
  exercise(t,async({f,p,h,rows,waiting,finish})=>{
    const pending=outcome(invoke(f,p,jobs))
    await waiting(3)
    await finish(rows()[1])
    await h.compact()
    const work=f.room.group.control.work,session='main'
    const anchor=work.key(session,p.task.run)
    const info=work.info(session,anchor,work.rows(session,f.team).get(anchor))
    const halt=()=>work.act({session,team:f.team,bindingId:f.room.workspace.route(session).bindingId,
      anchor,version:info.version,op:'halt',confirmed:true})
    const a=await halt()
    assert.equal(a.mode,'halt')
    await pending
    await assert.rejects(halt())
    await until(()=>!f.flow.active.size&&!f.flow.childApprovals.size)
    assert.equal(rows().length,3)
    for(const child of rows()){
      assert.equal(child.status,'cancelled')
      for(const slot of ['plan','final'])assert.throws(()=>f.flow.approve(child.thread,child.run,slot,true))
    }
    assert.equal(f.calls.length,2)
    assert.equal(f.db.detail(p.task.id).status,'interrupted')
  }))
