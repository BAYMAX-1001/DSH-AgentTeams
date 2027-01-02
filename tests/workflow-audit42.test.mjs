// DSH_BIN=... node --test tests/workflow-audit42.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {laneModel40} from '../frontend/workflow/timing.mjs'
import {recoverNativeAudit} from '../plugin/native-audit.js'
import {exercise,done} from './workflow-write-fixture.mjs'

const opt={timeout:60000,skip:!process.env.DSH_BIN&&'Set DSH_BIN to the local DSH entry point'}
const scope={sessions:['main','other'],readOnly:true,scope:null}
const gaps=db=>db.all("SELECT thread FROM events WHERE action='原生工作流回执缺失'")
const view=async(f,p)=>{
  const data=await f.room.sessionInfo(p.task.parentSession)
  const workflow=data.workflows.find(w=>w.id===p.task.planId)
  const chain={...data.callChains.find(c=>c.key===workflow.anchor),workflow}
  return laneModel40(chain,data).byRun.get(p.task.run)
}
test('42 workflow · restart classifies unfinished audit without issuing or touching another live wave',opt,t=>
  exercise(t,scope,async({f,db,parents:[a,b],wait})=>{
    assert.equal((await done(f,a)).status,'done')
    await wait(()=>db.get("SELECT 1 FROM events WHERE thread=? AND action='原生工作流回执'",a.task.id))
    const receipt=db.get("SELECT uniqueKey FROM events WHERE thread=? AND action='原生工作流回执'",a.task.id)
    assert.match(receipt.uniqueKey,/^native-receipt:/)
    const insert=token=>db.sql("INSERT INTO group_native_audit(token,run,thread,plan,batch,pid) VALUES(?,?,?,?,?,?)",
      token,a.task.run,a.task.id,a.task.planId,randomUUID(),process.pid)
    // Simulate failure before and after the actual receipt commit, including
    // multiple interrupted pages. The other session is still executing.
    insert(receipt.uniqueKey.slice('native-receipt:'.length))
    for(let n=0;n<35;n++)insert(randomUUID())
    const start=()=>recoverNativeAudit(db,()=>assert.fail('audit recovery'))
    const stops=[start(),start()]
    try{
      await wait(()=>gaps(db).length===35)
      assert.ok(gaps(db).every(r=>r.thread===a.task.id))
      assert.equal(db.get('SELECT count(*) n FROM group_native_audit WHERE missing=0').n,1)
      const row=await view(f,a)
      assert.equal(row.tone,'done')
      assert.equal(row.project.receipt.nativeAudit?.state,'missing')
      assert.equal((await view(f,b)).project.receipt.nativeAudit,undefined)
      assert.equal((await done(f,b)).status,'done')
      await wait(()=>!db.get('SELECT 1 FROM group_native_audit WHERE missing=0'))
      assert.equal(gaps(db).length,35)
      assert.equal(f.calls.length,2)
      assert.equal(db.get('SELECT sum(attempt) n FROM stages').n,2)
    }finally{for(const stop of stops)stop()}
  }))

test('42 workflow · lost native diagnostic cannot invalidate a delivered step',opt,t=>
  exercise(t,scope,async({f,db,parents:[a,b],wait})=>{
    const sql=db.sql.bind(db)
    db.sql=(q,...params)=>{
      if(q.startsWith('INSERT OR IGNORE INTO events(')&&params[1]===a.task.id&&params[3]==='原生工作流回执')
        throw Error('simulated missing host diagnostic')
      return sql(q,...params)
    }
    try{
      await Promise.all([done(f,a),done(f,b)])
      await wait(()=>!db.get('SELECT 1 FROM group_native_audit WHERE missing=0'))
      assert.deepEqual(gaps(db).map(e=>e.thread),[a.task.id])
      assert.equal((await view(f,a)).project.receipt.nativeAudit?.state,'missing')
      assert.equal((await view(f,b)).project.receipt.nativeAudit,undefined)
      assert.equal(db.get("SELECT count(*) n FROM group_workflows WHERE state='done'").n,2)
      assert.equal(f.calls.length,2)
    }finally{db.sql=sql}
  }))

test('42 workflow · distinguish missing evidence from missing history and preserve sibling state',opt,t=>
  exercise(t,scope,async({f,db,parents:[a,b],wait})=>{
    await Promise.all([done(f,a),done(f,b)])
    await wait(()=>!db.get('SELECT 1 FROM group_native_audit WHERE missing=0'))
    assert.equal(db.sql('DELETE FROM group_deliveries WHERE run=?',a.task.run).changes,1)
    assert.equal(db.sql('DELETE FROM group_execution_logs WHERE run=?',b.task.run).changes,1)
    const first=await view(f,a),second=await view(f,b)
    assert.equal(first.project.receipt.state,'unconfirmed')
    assert.equal(first.project.receipt.accepted,false)
    assert.equal(first.label,'交付待核对')
    assert.equal(second.tone,'done')
    assert.equal(second.partial,true)
    assert.equal(second.project.receipt.accepted,true)
    assert.equal(f.calls.length,2)
  }))
