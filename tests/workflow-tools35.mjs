// DSH_BIN=... node tests/native-host32.mjs --team-tools [--host-tool] [--fixed] [--installed]
// Use both default registration and an existing stock tool. Never run an
// unrestricted child even when the host has its own workflow provider.
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {DatabaseSync} from 'node:sqlite'

const host=process.argv.includes('--host-tool'),fixed=process.argv.includes('--fixed')
export const patch=host?'\n- id: workflow-ptc\n  disabled: false\n- id: tool-workflow\n  disabled: false\n':''
const state={lead:0,A:0,B:0,C:0},checked=new Set(),denied=new Set()
let jobs,goal
export function reply({model,messages,tools,res}){
  const node=model==='coder'?'lead':fixed?(model==='stock'?'B':'A'):
    JSON.stringify(messages).match(/当前动作：([ABC]) · /u)?.[1]
  assert.ok(node,'unknown member')
  const i=state[node]++
  const receipt=JSON.stringify(messages.findLast(m=>m.role==='tool')?.content??'')
  const call=(name,args)=>{
    assert.equal(tools.filter(t=>t.function.name===name).length,1,node+' '+name)
    return {tool_calls:[{index:0,id:'check_'+node+'_'+i,type:'function',function:{name,arguments:JSON.stringify(args)}}]}
  }
  const script=(source,args={})=>call('workflow',{meta:{name:'check-'+node.toLowerCase(),description:goal},script:source,args})
  let delta
  if(i===0){
    const invalid={
      lead:'return await agent("核对",{label:"未入组"})',
      A:'return await agent("核对",{label:"库存员"})',
      B:'return await agent("核对",{label:"订单员",model:"coder"})',
      C:'return await agent({id:"unknown",member:"未入组",task:"核对"})'
    }
    delta=script(invalid[node])
  }else if(i===1){
    assert.match(receipt,{lead:/固定成员/,A:/交给负责人/,B:/不能指定模型/,C:/固定成员/}[node])
    denied.add(node)
    delta=script("phase('核对');const v=await parallel(args.values.map(n=>async()=>n*2));return 'checked-'+v.join('-')",{values:[2,3,4]})
  }else{
    if(i===2){
      assert.match(receipt,/checked-4-6-8/)
      checked.add(node)
    }
    if(i===3&&node==='lead'&&fixed)assert.match(receipt,/团队计划入口/)
    // Resubmit the identical batch with a new DSH call ID after its receipt.
    if((i===2||i===3&&fixed)&&node==='lead'){
      delta=fixed?script('return await parallel(args.jobs.map(j=>()=>agent(j.task,{label:j.member})))',{jobs}):
        call('group_plan',{op:'draft',goal,tasks:jobs})
    }else{
      if(i===4&&node==='lead'&&fixed)assert.match(receipt,/已有|重复|原计划|团队计划入口/)
      delta={content:{lead:'已安排核对。',A:'订单共 33 行。',B:'库存共 44 行。',C:'已核实订单 33 行、库存 44 行。'}[node]}
    }
  }
  const base={id:'chatcmpl-tools35',object:'chat.completion.chunk',created:Math.floor(Date.now()/1000),model}
  res.writeHead(200,{'content-type':'text/event-stream'})
  for(const [part,finish_reason] of [[{role:'assistant',...delta},null],[{},delta.tool_calls?'tool_calls':'stop']])
    res.write('data: '+JSON.stringify({...base,choices:[{index:0,delta:part,finish_reason}]})+'\n\n')
  res.end('data: [DONE]\n\n')
}

export async function exercise({api,info,session,team,bindingId,lead,a,b,events,until,tasks,goal:label,home}){
  jobs=fixed?tasks.slice(0,2):tasks
  goal=label
  await api('sessionPost',{session,team,bindingId,target:lead,text:'请用工作流做多步核对，委派订单员与库存员并行核对订单与库存。',requestId:'tools35'})
  const done=await until('team scripts and plan',async()=>{
    const {workflows}=await info()
    assert.ok(workflows.length<=1)
    return workflows[0]?.state==='done'&&state.lead>=(fixed?5:4)&&workflows[0]
  })
  const n=jobs.length
  assert.deepEqual(done.tasks.map(t=>t.member),[a,b,a].slice(0,n))
  assert.deepEqual(done.tasks.map(t=>[t.status,t.versions.length]),Array(n).fill(['done',1]))
  assert.equal(new Set(done.tasks.map(t=>t.run)).size,n)
  assert.deepEqual(checked,new Set(['lead',...jobs.map(t=>t.id)]))
  assert.deepEqual(denied,checked)
  const db=new DatabaseSync(resolve(home,'agent-teams-local/teams.sqlite'),{readOnly:true})
  try{
    const count=action=>db.prepare('SELECT count(*) n FROM events WHERE action=?').get(action).n
    await until('native receipts',()=>count('原生工作流回执')===n,5000)
    assert.equal(count('原生工作流启动'),n)
    assert.equal(count('沿用固定成员调度'),0)
    assert.equal(events().filter(e=>e.name==='subagent/start').length,n)
    console.log(JSON.stringify({host,fixed,scripts:[...checked],denied:[...denied],members:n,fallback:0}))
  }finally{db.close()}
}
