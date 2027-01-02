import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {runInNewContext} from 'node:vm'
import {laneModel40} from '../frontend/workflow/timing.mjs'
import {exercise,done} from './workflow-write-fixture.mjs'

const source=readFileSync(new URL('../frontend/workflow/timeline.js',import.meta.url),'utf8')
const {lanePick41:pick,laneBinding41:bind}=runInNewContext(source+'\n;({lanePick41,laneBinding41})')
const options={timeout:60000,skip:!process.env.DSH_BIN&&'Set DSH_BIN to the local DSH entry point'}
test('41 workflow · a queued selection follows only the next run of its own step',options,t=>
  exercise(t,{readOnly:true,scope:null,sessions:['main','other']},async({f,parents})=>{
    const data=await f.room.sessionInfo('main'),other=await f.room.sessionInfo('other')
    const workflow=data.workflows.find(w=>w.id===parents[0].task.planId)
    const task=workflow.tasks.find(t=>t.run===parents[0].task.run)
    const model=laneModel40({workflow},data)
    const pending={...task,run:undefined,thread:undefined,versions:[],status:'queued',reason:'等待指定成员空闲'}
    const queue={...workflow,tasks:[pending]}
    const waiting=laneModel40({workflow:queue},data)
    const selected=pick(waiting.rows[0],queue)
    assert.equal(bind(selected,queue,waiting),selected)
    const live=bind(selected,workflow,model)
    assert.equal(live,task.run)
    assert.equal(live,pick(model.byRun.get(task.run),workflow))
    // A temporary filter may exclude this run; binding must already have
    // resolved against the entire workflow before filtering.
    const elsewhere=other.workflows.find(w=>w.id===parents[1].task.planId)
    assert.equal(bind(selected,elsewhere,laneModel40({workflow:elsewhere},other)),null)
    const replay={...task,run:'next',thread:undefined,versions:[...task.versions,{run:'next',ordinal:2}]}
    const retried={...workflow,tasks:[replay]}
    const next=laneModel40({workflow:retried},data)
    assert.equal(bind(selected,retried,next),null)
    assert.equal(bind(live,retried,next),task.run)
    const waitingAgain={...queue,tasks:[{...pending,versions:task.versions}]}
    const retryPick=pick(laneModel40({workflow:waitingAgain},data).rows[0],waitingAgain)
    assert.equal(bind(retryPick,retried,next),replay.run)
    for(const patch of [{member:'changed'},{task:'另一项需求'},{hidden:true},{id:'B'}]){
      const changed={...workflow,tasks:[{...task,...patch}]}
      assert.equal(bind(selected,changed,laneModel40({workflow:changed},data)),null)
    }
    const draft={...queue,tasks:[],draft:[pending]}
    const chosenDraft=pick(laneModel40({workflow:draft},data).rows[0],draft)
    assert.notEqual(bind(chosenDraft,workflow,model),task.run)
    for(const p of parents)assert.equal((await done(f,p)).status,'done')
    assert.equal(f.calls.length,2)
  }))
