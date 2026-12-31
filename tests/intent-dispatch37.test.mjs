import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {fixture,item} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {workToolDenial} from '../plugin/policy.js'
import {AGENT_PRESET_PREFIX} from '../plugin/state.js'

const order={kind:'task',goal:'修复订单并发布',scope:['订单'],acceptance:['校验结果'],prohibitions:[],next:['发布订单']}
const release=item('发布订单')
const answers=(questions,choice=0,target=0)=>({answers:questions.map((q,i)=>({
  id:q.id,selected:[q.options[i?target:choice].label]
}))})
const count=(f,t='group_dispatches')=>f.db.get('SELECT count(*) n FROM '+t).n
const current=f=>f.call('group_intent',{op:'get'})
function setup(t,{input='安排甲处理订单',choice=0,target=0}={}){
  const f=fixture(t)
  f.user('first',input)
  observeTeamInput(f.room.group,f.main.session,f.events.at(-1).data,{warn:assert.fail})
  f.asks=[]
  f.ctx.get=name=>name==='userQuestions'?{ask:async({questions})=>{
    f.asks.push(questions)
    await f.before?.(questions)
    return answers(questions,choice,target)
  }}:undefined
  return f
}
function guard(f,env,call=f.calls[0],consume=false){
  const {branch:id,member}=call
  const agent={session:{id,header:{id,parentSession:'main',origin:'side',agentPreset:AGENT_PRESET_PREFIX+member.id}}}
  let issue
  return workToolDenial(f.room.group.control,{run:call.task.run,agent:member.id,project:{kind:'team'}},
    {name:'deploy',agent,arguments:{env}},record=>{issue=record})||consume&&issue?.()||undefined
}
for(const timing of ['first','parallel','during'])for(const choice of [0,1,2])
test('native dispatch approval and intent registration · '+timing+' · '+choice,async t=>{
  const f=setup(t,{choice,target:3})
  const record=()=>f.call('group_intent',order)
  if(timing==='first')await record()
  if(timing==='during')f.before=record
  const sent=f.send([release])
  if(timing==='parallel')await record()
  const [job]=await sent
  assert.equal(job.status,'submitted')
  assert.deepEqual(f.asks.map(q=>q.map(x=>x.header)),[['操作授权','发布目标']])
  assert.equal(count(f),1)
  assert.equal(count(f,'group_operation_answers'),1)
  assert.equal(count(f,'group_operation_defaults'),choice?1:0)
  assert.equal(count(f,'group_operation_pending'),0)
  assert.equal(count(f,'group_dispatch_alerts'),0)
  assert.equal((await current(f)).state,'started')
  await f.pending(1)
  assert.match(guard(f,'test'),/不符/)
  assert.equal(guard(f,'production',f.calls[0],true),undefined)
  assert.match(guard(f,'production',f.calls[0],true),/重复|已发出/)
})
for(const delegated of [true,false])test('DSH batch scheduler · intent plus publication · delegation enabled '+delegated,hostOptions,async t=>{
  const f=await mergeHost(t)
  if(!delegated)f.db.save({...f.db.profiles().find(a=>a.id===f.leader),policy:'read',allowDelegate:false},f.models)
  for(const name of ['group_intent','group_mention'])f.ctx.tools.register(f.tools.get(name))
  const get=f.ctx.get,cards=[]
  f.ctx.get=name=>name==='userQuestions'?{ask:async({questions})=>{
    cards.push(questions.map(q=>q.header))
    await tick()
    return answers(questions,0,2)
  }}:get(name)
  const calls=[{id:'record',name:'group_intent',arguments:JSON.stringify(order)},
    {id:'worker',name:'group_mention',arguments:JSON.stringify({tasks:[release]})}]
  const {results}=await f.ctx.tools.execute({agent:f.main,signal:AbortSignal.timeout(15000),calls})
  for(const {result} of results)assert.equal(result.isError,false,result.error?.message)
  await f.pending(1)
  assert.deepEqual(cards,[...delegated?[]:[['委派授权']],['操作授权','发布目标']])
  assert.equal(count(f),1)
  assert.equal(guard(f,'staging'),undefined)
  assert.match(guard(f,'production'),/不符/)
  assert.equal(f.audit.filter(a=>a.phase==='approval').length,0)
})

test('one-off approval retained on standalone retry after a failed registration, never applicable to extra work',async t=>{
  const f=setup(t)
  await f.call('group_intent',order)
  const submit=f.dispatch.submit
  f.dispatch.submit=()=>{throw Error('simulated reservation conflict')}
  await assert.rejects(f.send([release]),/reservation conflict/)
  f.dispatch.submit=submit
  assert.equal(count(f),0)
  assert.equal(count(f,'group_operation_answers'),1)
  assert.equal(count(f,'group_publication_claims'),0)
  await assert.rejects(f.send([release,item('修改发票','乙')]),/尚待确认/)
  assert.equal(count(f),0)
  await f.send([release])
  assert.equal(f.asks.length,1)
  await f.pending(1)
  assert.match(guard(f,'production'),/不符/)
  assert.equal(guard(f,'test'),undefined)
})
test('one native card covers a mixed batch including acceptance, no extra assignment',async t=>{
  const f=setup(t)
  await f.call('group_intent',order)
  await f.send([{...release,acceptance:['核对版本号']},item('检查日志','乙')])
  assert.equal(f.asks.length,1)
  const {detail}=f.asks[0][0]
  for(const s of ['发布订单','核对版本号','乙','检查日志'])assert.ok(detail.includes(s),s)
  await f.pending(2)
  assert.equal(count(f,'group_publication_claims'),1)
})
test('64 parallel calls start at most one publication on the approved turn',async t=>{
  const f=setup(t)
  f.before=async()=>{await tick();await f.call('group_intent',order)}
  const requests=await Promise.allSettled(Array.from({length:64},()=>f.send([release])))
  assert.equal(requests.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(f.asks.length,1)
  assert.equal(count(f),1)
  assert.equal(count(f,'group_operation_answers'),1)
  assert.equal(count(f,'group_publication_claims'),1)
  assert.equal(count(f,'group_operation_pending'),0)
  await f.pending(1)
})
for(const mode of ['refuse','skip','environment refused','service down','cancelled','question','hold','unclear','prohibit','edited','expired'])
test('native operation never overrides '+mode,async t=>{
  const f=setup(t,{choice:mode==='refuse'?3:1,target:mode==='environment refused'?4:2,
    input:mode==='prohibit'?'处理订单，不要发布':'处理订单'})
  const record=async kind=>f.call('group_intent',{...order,kind,...mode==='question'&&{question:'是哪批订单？'}})
  if(mode!=='question')await record(['unclear','hold'].includes(mode)?mode:'task')
  if(mode==='service down')f.ctx.get=()=>undefined
  if(mode==='skip')f.ctx.get=()=>({ask:async({questions})=>({answers:questions.map(q=>({id:q.id,selected:[]}))})})
  f.before=async()=>{
    if(mode==='question')await record('task')
    if(mode==='expired')f.user('new','改为核对库存')
    if(mode==='edited')f.events.find(e=>e.type==='user/message').data.content[0].text='先不发布'
    if(mode==='cancelled'){
      const {bindingId}=f.room.workspace.route('main')
      await f.room.group.intents.act({session:'main',bindingId,team:f.team,source:'u:first',op:'cancel',confirmed:true})
    }
  }
  await assert.rejects(f.send([release]))
  assert.equal(count(f),0)
  assert.equal(count(f,'group_operation_defaults'),0)
  assert.equal(count(f,'group_publication_claims'),0)
  if(mode==='refuse'||mode==='environment refused'||mode==='service down'||mode==='skip'){
    const reason=f.db.get("select reason from group_dispatch_alerts where tool='group_mention'")?.reason
    assert.equal(reason,mode==='skip'?'operationSkipped':mode==='service down'?'operationUnavailable':'operationDenied')
  }
})
for(const policy of ['never','ask'])test('DSH tool denial is separate from operation approval · '+policy,async t=>{
  const f=fixture(t)
  f.log('approval/policy',{policy})
  f.user('q','安排甲处理订单')
  f.log('tool/call',{name:'group_mention',callId:'m',arguments:JSON.stringify({tasks:[release]})})
  f.log('tool/result',{message:{toolCallId:'m',isError:true,content:[{type:'text',text:'the user rejected tool "group_mention"'}]}})
  await f.end('未派单。')
  const check=(await f.room.sessionInfo('main')).group.findLast(m=>m.dispatchCheck)?.dispatchCheck
  assert.equal(check?.state,'rejected')
  assert.match(check.detail,policy==='never'?/已关闭本会话的工具审批/:/DSH 已拒绝/)
  assert.equal(count(f),0)
})
