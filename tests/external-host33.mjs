// node tests/native-host32.mjs --external [--installed]
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
export async function externalHost({api,info,session,team,bindingId,lead,a,b,gates,requests,events,until,root}){
  const base={session,team,bindingId}
  const act=(op,data={})=>api('externalWorkflow',{...base,op,...data})
  const register=async name=>{
    const source=readFileSync(resolve(root,'examples/team-workflows',name+'.workflow.js'),'utf8')
    const {item}=await act('save',{name,source})
    assert.equal(item.enabled,false)
    assert.equal((await act('read',{id:item.id})).item.source,source)
    return (await act('toggle',{id:item.id,version:item.version,enabled:true})).item
  }
  const calc=await register('数据质量统计')
  const pure=await act('run',{id:calc.id,version:calc.version,requestId:'stat1',input:'{"rows":[{"id":"A","amount":1},{"id":"A","amount":2},{"id":"B","amount":5}]}'})
  const status=async id=>{
    const r=(await act('list')).runs.find(v=>v.id===id)
    if(r.status==='failed')throw Error(r.message)
    return r
  }
  const report=await until('calculation',async()=>{
    const r=await status(pure.run)
    return r.status==='done'&&JSON.parse(r.message)
  })
  assert.deepEqual(report,{rows:3,invalid:[],duplicates:['A'],total:5})
  assert.equal(requests.length,0)
  await register('订单审核')
  const cmd={...base,target:lead,text:'使用「订单审核」工作流，处理今天的订单文件。',requestId:'cmd-dup-33'}
  const starts=await Promise.all(Array.from({length:12},()=>api('sessionPost',cmd)))
  assert.ok(starts.every(r=>r.matched&&r.run===starts[0].run))
  const id=starts[0].run
  await until('parallel',async()=>{
    const state=await status(id)
    assert.notEqual(state.status,'waiting',state.message)
    return requests.filter(r=>r.node!=='lead').length===2
  })
  const first=await status(id)
  assert.deepEqual(requests.filter(r=>r.node!=='lead').map(r=>r.node).sort(),['A','B'])
  gates.A.resolve()
  await until('partial reply',async()=>(await info()).workflows.find(w=>w.id===first.planId)?.tasks[0].status==='done')
  await new Promise(resolve=>setTimeout(resolve,2700))
  assert.equal((await status(id)).planId,first.planId)
  assert.ok(!requests.find(r=>r.node==='C'))
  gates.B.resolve()
  const result=await until('dependent result',async()=>{
    const r=await status(id)
    return r.status==='done'&&r
  })
  assert.notEqual(result.planId,first.planId)
  assert.match(result.message,/已核实订单 33 行、库存 44 行。/)
  const data=await info()
  assert.equal(data.externalRuns[0].id,id)
  const plan=data.workflows.find(w=>w.id===first.planId)
  const second=data.workflows.find(w=>w.id===result.planId)
  assert.deepEqual([...plan.tasks,...second.tasks].map(t=>t.member),[a,b,a])
  assert.equal(new Set([...plan.tasks,...second.tasks].map(t=>t.run)).size,3)
  assert.deepEqual(requests.filter(r=>r.node!=='lead').map(r=>r.node).sort(),['A','B','C'])
  const trace=events()
  const batches=trace.filter(e=>e.name==='end'&&e.workflow==='agent-teams-batch')
  assert.deepEqual(batches.map(e=>e.data.agentsStarted),[2,1])
  const frames=trace.filter(e=>e.name==='end'&&e.workflow==='team-script')
  assert.equal(frames.length,4)
  assert.ok(frames.every(e=>e.data.stopReason==='completed'))
  console.log(JSON.stringify({status:result.status,report,requests,batches:batches.length,frames:frames.length,dedup:starts.length}))
}
