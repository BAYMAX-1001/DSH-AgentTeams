import {fixture} from './dispatch-fixture.mjs'
export const job=call=>({run:call.task.run,thread:call.task.id})
export async function workflow(t,action='核对订单导出记录'){
  const f=fixture(t)
  f.user('A','核实订单导出，复核后提交结论')
  const d=await f.call('group_plan',{op:'draft',goal:'核对订单导出',tasks:[
    {id:'a',member:'甲',task:action},
    {id:'b',member:'乙',task:'复核排查结论',after:['a']}
  ]})
  await f.end('已安排')
  if(d.state==='draft')await f.room.group.workflow.act({...d,session:'main',team:f.team,
    bindingId:f.room.workspace.route('main').bindingId,op:'confirm',confirmed:true})
  await f.pending(1)
  return f
}
