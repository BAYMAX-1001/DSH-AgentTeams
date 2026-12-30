import test from 'node:test'
import assert from 'node:assert/strict'
import {archiveAdvice} from '../plugin/native-archive.js'

function setup(){
  const ctrl=new AbortController(),agent={status:'idle'},calls=[],prompts=[]
  const p={session:'root',team:'team',leader:'lead',bindingId:'binding',kind:'plan',
    id:'plan',version:7,phase:'last',stamp:'proof',revision:33}
  const focus={phase:p.phase,revision:p.revision,stamp:p.stamp,following:true,accepted:true,next:[]}
  const w={id:p.id,version:p.version,anchor:'w:plan',state:'done',draft:[],goal:'发布记录',focus,
    snapshot:{todos:[{kind:'archive',actions:['finishStep']}]}}
  const data={sessionId:p.session,team:p.team,bindingId:p.bindingId,leader:p.leader,workflows:[w],active:true,canPost:true}
  const host={ask:async({questions:[q]})=>{
    prompts.push(q)
    const answer=await mock.reply(q)
    return {answers:[{id:q.id,...answer}]}
  }}
  const room={ctx:{agents:new Map([[p.session,agent]]),get:()=>host},sessionInfo:async()=>data,
    db:{snapshot:()=>({id:p.team,leader:p.leader,agents:[{id:p.leader}]})},
    group:{current:()=>({team:p.team}),workflow:{act:async body=>{calls.push(body);return {state:'done'}}}},
    sessions:{postLeader:async(sid,route,snap,actor,request,text)=>calls.push({sid,actor:actor.id,request,text})}}
  const mock={agent,ctrl,room,w,p,data,calls,prompts,ask:()=>archiveAdvice(room,p,ctrl.signal),
    reply:q=>({selected:[q.options[0].label]})}
  return mock
}
test('native finish is specific to one question, bound root, plan version and acceptance',async()=>{
  const f=setup()
  assert.deepEqual(await f.ask(),{choice:'closed'})
  assert.equal(f.prompts.length,1)
  assert.equal(f.prompts[0].detail,undefined)
  assert.deepEqual(f.prompts[0].options.map(o=>o.label),['完成并归档（推荐）','查看详情','稍后处理'])
  const {leader,kind,...ticket}=f.p
  assert.deepEqual(f.calls,[{...ticket,op:'finishStep',confirmed:true}])
})
for(const [label,change] of Object.entries({
  'route':f=>f.data.bindingId='other','leader':f=>f.data.leader='x','revision':f=>f.w.focus.revision++,
  'evidence':f=>f.w.focus.stamp='new','acceptance':f=>f.w.focus.accepted=false,
  'second gate':f=>f.w.snapshot.todos.push({kind:'approval'}),'halt':f=>f.w.held='停止',
  'owner':f=>f.room.ctx.agents.set(f.p.session,{status:'idle'}),'abort':f=>f.ctrl.abort()
}))test('stale archive answer refused after '+label,async()=>{
  const f=setup()
  f.reply=()=>{change(f);return {selected:['完成并归档']}}
  await assert.rejects(f.ask())
  assert.deepEqual(f.calls,[])
})
test('only one native prompt per root, including simultaneous windows',async()=>{
  const f=setup(),pending=Promise.withResolvers()
  f.reply=()=>pending.promise
  const answers=Array.from({length:12},()=>f.ask())
  pending.resolve({selected:['完成并归档']})
  const choices=await Promise.all(answers)
  assert.equal(choices.filter(x=>x.choice==='closed').length,1)
  assert.equal(f.calls.length,1)
  assert.equal(f.prompts.length,1)
})
test('skipping, postponing, mixed and malformed replies cannot finish or send a message',async()=>{
  const f=setup()
  for(const a of [{selected:[]},{selected:['稍后处理']},{id:'old',selected:['完成并归档']},
    {selected:['完成并归档'],custom:'调整'},{selected:['完成并归档','查看详情']},{selected:['核对通过']}]){
    f.reply=()=>a
    assert.deepEqual(await f.ask(),{choice:'later'})
  }
  f.reply=()=>{throw Object.assign(Error(),{code:'ASK_CANCELLED'})}
  assert.deepEqual(await f.ask(),{choice:'later'})
  assert.deepEqual(f.calls,[])
})
test('free text that coincides with an option stays a reply, never an archive command',async()=>{
  const f=setup()
  f.reply=()=>({selected:[],custom:'完成并归档'})
  assert.deepEqual(await f.ask(),{choice:'sent'})
  assert.equal(f.calls.length,1)
  assert.equal(f.calls[0].actor,'lead')
  assert.equal(f.calls[0].op,undefined)
  assert.match(f.calls[0].text,/意见是\n完成并归档$/)
  f.room.sessions.postLeader=async()=>{throw Error('offline')}
  assert.deepEqual(await f.ask(),{choice:'unsent',text:'完成并归档'})
})
test('a delivery needing verification recommends details and never repeats the summary',async()=>{
  const f=setup()
  Object.assign(f.p,{kind:'delivery',anchor:'u:ok'})
  f.data.group=[{mine:true,key:'u:ok',text:'请提交报告',delivery80:{version:7,revision:33,documents:{missing:['report']}}},
    {text:'不应重复显示的负责人汇总'}]
  assert.deepEqual(await f.ask(),{choice:'details'})
  assert.equal(f.prompts[0].options[0].label,'查看详情（推荐）')
  assert.doesNotMatch(JSON.stringify(f.prompts),/不应重复/)
  assert.deepEqual(f.calls,[])
})
