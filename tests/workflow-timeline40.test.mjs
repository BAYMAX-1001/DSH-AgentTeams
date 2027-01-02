// DSH_BIN=... node --test tests/workflow-timeline40.test.mjs
// Use real plan runs and real write receipts as the source for every projection.
import test from 'node:test'
import assert from 'node:assert/strict'
import {exercise,entry,edit,lines,format,done} from './workflow-write-fixture.mjs'
import {laneIndex40,laneModel40,laneSpans40,signal40} from '../frontend/workflow/timing.mjs'
import {attachDispatchChecks} from '../plugin/dispatch-proof.js'

const options={timeout:60000,skip:!process.env.DSH_BIN&&'Set DSH_BIN to the local DSH entry point'}
function current(data,id){
  const workflow=data.workflows.find(w=>w.id===id)
  assert.ok(workflow)
  return {...data.callChains.find(c=>c.key===workflow.anchor),key:workflow.anchor,source:workflow.anchor,workflow}
}
test('40 workflow · live replicas and waits remain scoped through compaction, writes, replay and delivery',options,t=>
  exercise(t,{sessions:['main','other']},async({f,parents,actor,connect,script,child,count})=>{
    const requests=await Promise.all(parents.map(p=>script(p,[entry('甲'),entry('乙','price')])))
    const groups=await Promise.all(parents.map((p,i)=>child(p,2,requests[i])))
    const compact=await Promise.all(f.calls.map(connect))
    const actors=[f.main,...parents.flatMap((p,i)=>[p,...groups[i]].map(actor))]
    const snapshot=async complete=>{
      for(const [i,session] of ['main','other'].entries()){
        const data=await f.room.sessionInfo(session)
        const parent=parents[i].task,chain=current(data,parent.planId)
        const index=laneIndex40(data),before=JSON.stringify(data)
        const model=laneModel40(chain,data,index),row=model.byRun.get(parent.run)
        const jobs=groups[i].map(p=>p.task.run)
        assert.equal(model.rows.length,3)
        assert.deepEqual(model.rows.map(r=>r.run).sort(),[parent.run,...jobs].sort())
        assert.equal(model.rows.filter(r=>r.replica).length,1)
        assert.ok(jobs.every(run=>model.byRun.get(run).parent===parent.run))
        if(!complete){
          assert.equal(row.tone,'wait')
          assert.equal(row.label,'等待回复')
          assert.equal(row.project.execution.waitingFor.length,2)
        }else{
          assert.ok(model.rows.every(r=>r.tone==='done'&&!r.live&&r.start&&r.end>=r.start))
          for(const r of model.rows)for(const s of laneSpans40(r,r.end))
            assert.ok(s.from>=r.start&&s.from<s.to&&s.to<=r.end)
        }
        for(let j=0;j<50;j++)assert.deepEqual(laneModel40(chain,data,index),model)
        assert.equal(JSON.stringify(data),before)
        const hidden=structuredClone(data)
        hidden.projects.find(p=>p.run===jobs[0]).execution.task=null
        const removed=laneModel40(chain,hidden).byRun.get(jobs[0])
        assert.deepEqual([removed.hidden,removed.project,removed.start,removed.events.length],[true,null,null,0])
      }
    }
    await snapshot(false)
    for(const a of actors)await f.ok(a,'read')
    for(let i=0;i<3;i++)await Promise.all(compact.map(fn=>fn()))
    await snapshot(false)
    await Promise.all(actors.map((a,i)=>f.ok(a,'edit',edit(i))))
    for(const a of actors)await f.ok(a,'read')
    for(const job of groups.flat())assert.equal((await done(f,job)).status,'done')
    for(const b of requests)assert.deepEqual(await b.finish(),await b.submit())
    for(const p of parents)assert.equal((await done(f,p)).status,'done')
    await snapshot(true)
    assert.equal(f.text(),format(lines.map((v,i)=>i<7?edit(i).new_string:v)))
    assert.equal(f.calls.length,6)
    assert.deepEqual(count(),{commits:7,peak:1})
  }))

test('40 workflow · delayed plan registration proves only matching dispatch, never earlier delivery or unrelated claims',options,t=>
  exercise(t,{readOnly:true,scope:null},async({f,parents:[p]})=>{
    assert.equal((await done(f,p)).status,'done')
    const data=await f.room.sessionInfo('main')
    const chain=current(data,p.task.planId)
    const project=data.projects.find(x=>x.run===p.task.run)
    const step=chain.workflow.tasks.find(t=>t.run===project.run)
    const check=(text,overrides={},failed=false)=>{
      const answer={key:'a:answer',originKey:'u:q',text,agent:data.leader,time:project.created-5000}
      const input={...data,group:[answer],projects:[{...project,anchor:'u:q',...overrides}],
        workflows:[{...chain.workflow,anchor:'u:q'}]}
      attachDispatchChecks(input,[{type:'user/message',data:{source:{kind:'user'},id:'q'}},
        {type:'tool/call',data:{callId:'c',name:'group_plan',arguments:{op:'draft'}}},
        {type:'tool/result',data:{message:{toolCallId:'c',isError:failed}}},
        {type:'assistant/message',data:{message:{id:'answer'}}},{type:'turn/end',data:{reason:{kind:'completed'}}}])
      return answer.dispatchCheck?.state
    }
    assert.equal(check('已安排核对。'),undefined)
    for(const key of ['workflow','anchor','run','thread','node','member'])
      assert.equal(check('已安排核对。',{[key]:'other'}),'missing',key)
    assert.equal(check('已安排核对。',{},true),'rejected')
    assert.ok(check('成员已交付。'))
    assert.equal(signal40(step,{...project,execution:{...project.execution,waiting:true}}).tone,'done')
    const stopped=signal40(step,{...project,status:'interrupted',receipt:{},execution:{waiting:true,reason:'服务中断'}})
    assert.deepEqual([stopped.label,stopped.live,stopped.reason],['已中断',false,'服务中断'])
    assert.equal(f.calls.length,1)
  }))
