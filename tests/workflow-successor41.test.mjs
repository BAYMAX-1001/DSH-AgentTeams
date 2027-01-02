// DSH_BIN=... node --test tests/workflow-successor41.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {Notice} from '../plugin/store.js'
import {exercise,entry,done} from './workflow-write-fixture.mjs'
import {laneModel40} from '../frontend/workflow/timing.mjs'

const options={timeout:60000,skip:!process.env.DSH_BIN&&'Set DSH_BIN to the local DSH entry point'}
const identity=call=>({run:call.task.run,thread:call.task.id})
const position=row=>[row.run,row.parent,row.depth,row.replica,row.index]
for(const steps of [['retry','reassign'],['reassign','retry']]){
  test('41 workflow · '+steps.join(' then ')+' keeps delegates and preceding attempts distinct',options,t=>
    exercise(t,{readOnly:true,scope:null},async({f,parents:[parent],script,child,wait,db})=>{
      const batch=await script(parent,[entry('甲','stock','核对库存数量'),entry('乙','price','核对订单金额')])
      const jobs=await child(parent,2,batch)
      for(const job of jobs)assert.equal((await done(f,job)).status,'done')
      assert.deepEqual(await batch.finish(),await batch.submit())
      const view=async()=>{
        const data=await f.room.sessionInfo('main')
        const workflow=data.workflows.find(w=>w.id===parent.task.planId)
        const chain={...data.callChains.find(c=>c.key===workflow.anchor),workflow}
        return {data,chain,...laneModel40(chain,data)}
      }
      const initial=await view()
      assert.equal(initial.rows.length,3)
      assert.equal(initial.rows.filter(r=>r.replica).length,1)
      const original=initial.rows.map(position)
      let call=parent
      for(const [i,op] of steps.entries()){
        const previous=identity(call)
        assert.equal((await f.deliver(previous,new Notice('NETWORK'))).status,'blocked')
        const next=await f.act(previous,op,op==='reassign'?{target:f.b}:{})
        await wait(()=>f.calls.some(c=>c.task.run===next.run))
        call=f.calls.find(c=>c.task.run===next.run)
        const {data,chain,rows,byRun}=await view()
        assert.equal(chain.workflow.tasks[0].run,next.run)
        assert.equal(rows.length,4+i)
        assert.deepEqual(rows.slice(0,3).map(position),original)
        assert.equal(rows.at(-1),byRun.get(next.run))
        const row=byRun.get(next.run)
        assert.equal(row.previousRun,previous.run)
        assert.equal(row.successor,op==='retry'?'重试':'改派')
        assert.deepEqual([row.parent,row.depth,!!row.replica,row.index],['',0,false,0])
        assert.deepEqual(rows.filter(r=>r.live).map(r=>r.run),[next.run])
        assert.ok(byRun.get(previous.run).end)
        // The matching receipt links suffice when an older snapshot lacks the chain.
        const legacy=laneModel40({...chain,nodes:[]},data)
        assert.deepEqual(legacy.rows.map(position),rows.map(position))
        await assert.rejects(f.act(previous,op,op==='reassign'?{target:f.b}:{}))
      }
      assert.equal((await done(f,call)).status,'done')
      const final=await view()
      assert.deepEqual(final.rows.slice(0,3).map(position),original)
      assert.ok(final.rows.every(r=>!r.live))
      assert.equal(final.rows.at(-1).tone,'done')
      assert.equal(f.calls.length,5)
      assert.equal(db.get('SELECT count(*) n FROM group_deliveries').n,5)
    }))
}
