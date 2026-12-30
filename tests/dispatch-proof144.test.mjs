import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'

const proof=async f=>(await f.room.sessionInfo('main')).group.filter(m=>m.key.startsWith('a:')).at(-1)?.dispatchCheck
const reply='【答复 #0123456789abcdef01234567】请确认下一步\n答：让甲补齐交付并修改订单。'
const claim='已经按照用户的要求派发下去修改。'
function logged(f,name,args,result,isError=false){
  const callId='call-'+f.events.length
  f.log('tool/call',{name,arguments:JSON.stringify(args),callId})
  f.log('tool/result',{message:{role:'tool',toolCallId:callId,isError,content:[{type:'text',text:JSON.stringify(result)}]}})
}

test('a second user turn cannot borrow the first dispatch for an ungrounded claim',async t=>{
  const f=fixture(t)
  f.user('one','让甲排查')
  const [a]=await f.send([item('核对订单')])
  await f.pending(1)
  await f.deliver(a,'交付')
  await f.end('已经派发给甲。')
  assert.equal(await proof(f),undefined)
  f.user('two',reply)
  await f.end(claim)
  assert.equal((await proof(f))?.state,'missing')
  assert.equal(f.calls.length,1)
  await f.restart()
  assert.equal((await proof(f))?.state,'missing')
})

test('plain mail to an idle colleague never promises execution and a real assignment still works',async t=>{
  const f=fixture(t)
  f.user('two',reply)
  const args={member:'甲',text:'补齐文件所用的订单口径见资料。'}
  await assert.rejects(f.call('group_send',{member:'甲',text:'请按已交付的口径补齐文件并修改订单。'}),/未派单.*group_mention/)
  assert.equal(f.db.get('select count(*) n from group_mail').n,0)
  const m=await f.call('group_send',args)
  assert.equal(m.status,'queued')
  assert.equal(m.dispatched,false)
  assert.match(m.notice,/未派单.*group_mention/)
  logged(f,'group_send',args,m)
  await f.end('已通知甲补齐。')
  assert.equal((await proof(f))?.state,'message')
  assert.equal(f.calls.length,0)
  f.user('three','请派发给甲补齐交付')
  await f.send([item('补齐订单交付')])
  await f.pending(1)
  await f.end('已派发给甲。')
  assert.equal(await proof(f),undefined)
  assert.equal(f.calls.length,1)
})

test('a multi-sentence work order cannot go to an empty inbox even when the leader says OK',async t=>{
  const f=fixture(t)
  f.user('two',reply)
  const args={member:'甲',text:'用户已确认方案。请补齐之前未完成的交付并更新说明。'}
  await assert.rejects(f.call('group_send',args),error=>{
    logged(f,'group_send',args,error.message,true)
    return /未派单.*group_mention/.test(error.message)
  })
  await f.end('好的。')
  assert.equal((await proof(f))?.state,'misrouted')
  assert.equal(f.db.get('select count(*) n from group_mail').n,0)
  assert.equal(f.calls.length,0)
})

test('a real dispatch in the same turn resolves a wrong tool choice exactly once',async t=>{
  const f=fixture(t)
  f.user('root',reply)
  logged(f,'group_send',{},'未派单，收件人没有本轮执行分支。',true)
  const tasks=[item('补齐订单交付')]
  const sent=await f.send(tasks)
  logged(f,'group_mention',{tasks},sent)
  await f.pending(1)
  await f.end(claim)
  assert.equal(await proof(f),undefined)
  assert.equal(f.calls.length,1)
})

for(const submit of [true,false])test('only a real review receipt proves a follow-up, submit='+submit,async t=>{
  const f=fixture(t)
  f.user('root','统计清单并请乙复核')
  const [a]=await f.send([item('统计清单')])
  await f.pending(1)
  await f.end('已派发给甲。')
  await f.deliver(a,'清单已交付')
  const args={decisions:[{run:a.run,action:'review',reason:'复核统计数量',member:'乙'}]}
  if(submit){
    logged(f,'group_review',args,await f.call('group_review',args))
    await f.pending(2)
  }else logged(f,'group_review',args,'同一文件已有并行修改',true)
  await f.end('已派发给乙复核。')
  assert.equal((await proof(f))?.state,submit?undefined:'followup')
  assert.equal(f.calls.length,submit?2:1)
})

for(const failureFirst of [true,false])test('another member accepting a job cannot hide the failed assignment, failure first='+failureFirst,async t=>{
  const f=fixture(t)
  f.user('one','请让甲乙分别核对')
  const success=[item('检查表格')]
  const failure=[item('修改订单','乙')]
  const fail=()=>logged(f,'group_mention',{tasks:failure},'无权操作',true)
  if(failureFirst)fail()
  logged(f,'group_mention',{tasks:success},await f.send(success))
  if(!failureFirst)fail()
  await f.pending(1)
  await f.end('两项工作已经派发。')
  assert.equal((await proof(f))?.state,'partial')
  assert.equal(f.calls.length,1)
})

for(const same of [true,false])test('a second task for the same member is checked independently, identical='+same,async t=>{
  const f=fixture(t)
  f.user('one','请让甲处理')
  const tasks=[item('核对第一份清单')]
  logged(f,'group_mention',{tasks:same?tasks:[item('修改第二份清单')]},'未提交',true)
  logged(f,'group_mention',{tasks},await f.send(tasks))
  await f.pending(1)
  await f.end('已派发给甲。')
  assert.equal((await proof(f))?.state,same?undefined:'partial')
  assert.equal(f.calls.length,1)
})

test('a rejected acceptance-only decision is not a failure to create a follow-up',async t=>{
  const f=fixture(t)
  f.user('one','核对表格')
  const [a]=await f.send([item('检查表格')])
  await f.pending(1)
  await f.end('已派单')
  await f.deliver(a,'已检查')
  logged(f,'group_review',{decisions:[{run:a.run,action:'accept',reason:'证据未齐'}]},'缺证据',true)
  await f.end('验收未通过。')
  assert.equal(await proof(f),undefined)
})

test('regular mail, a hypothetical, a quoted claim or a denial do not generate a dispatch failure',async t=>{
  const f=fixture(t)
  for(const [i,text] of ['已通知甲。','没有派发任务。','如果已派发给甲，请等待。','你说「已经派发下去修改」，实际没有。','稍后再派发。','我将派发给甲。','我会把工作分配给甲。','已完成分析。','之前已经派发过，当前没有再次派发。'].entries()){
    f.user('q'+i,'普通咨询')
    if(!i)await f.call('group_send',{member:'甲',text:'供参考，会议时间已定。'})
    if(i===2)logged(f,'group_plan',{op:'list'},'查询失败',true)
    await f.end(text)
    assert.equal(await proof(f),undefined,text)
  }
})

test('when a failed host call bypasses the plugin handler, the user still sees a scoped failure',async t=>{
  const f=fixture(t)
  f.user('one','让甲修改订单')
  logged(f,'group_mention',{tasks:[item('修改订单')]},'PRIVATE-CONTENT',true)
  await f.end('好的。')
  const p=await proof(f)
  assert.equal(p?.state,'rejected')
  assert.doesNotMatch(JSON.stringify(p),/PRIVATE/)
})

test('an interrupted owner cannot silently swallow the second assignment or a sibling of its batch',async t=>{
  const f=fixture(t)
  f.user('one','更新订单')
  await f.send([{...item('修改订单'),writeScopes:['orders.js']}])
  await f.pending(1)
  await f.end('已派发。')
  await f.restart()
  f.user('two','修正文件')
  const batch=[item('检查资料'),{...item('修正分页','乙'),writeScopes:['orders.js']}]
  await assert.rejects(f.send(batch),/同一文件已有并行修改/)
  assert.equal(f.calls.length,1)
  const info=await f.room.sessionInfo('main')
  assert.match(info.dispatchAlerts?.[0]?.reason||'',/原分工已中断/)
  assert.doesNotMatch(info.dispatchAlerts[0].reason,/继续计划/)
  assert.equal(info.workflows?.length||0,0)
  await f.end('已派单。')
  assert.equal((await proof(f))?.state,'missing')
})

test('failed direct call with an interrupted owner gives a record lookup, never a phantom plan',async t=>{
  const f=fixture(t)
  f.user('one','更新订单')
  await f.send([item('修改 orders.js')])
  await f.pending(1)
  await f.end('已派发。')
  await f.restart()
  f.user('two','修正文件')
  const args={tasks:[{...item('修正分页','乙'),writeScopes:['orders.js']}]}
  const error=await f.call('group_mention',args).then(()=>assert.fail('unexpected dispatch'),e=>e)
  assert.match(error.message,/原分工已中断/)
  logged(f,'group_mention',args,error.message,true)
  await f.end('派单未成功。')
  const p=await proof(f)
  assert.equal(p.state,'rejected')
  assert.equal(p.interruptedFile,true)
  assert.match(p.detail,/@成员/)
  assert.doesNotMatch(p.detail,/继续计划/)
  assert.equal(f.calls.length,1)
})

test('the second dispatch reports waiting for an exclusive path, then starts once after release',async t=>{
  const f=fixture(t)
  f.user('one','让甲先修改')
  const [a]=await f.send([{...item('修改订单'),writeScopes:['src']}])
  await f.pending(1)
  await f.end('已派发')
  f.user('two','让乙修改')
  const [b]=await f.send([{...item('修改订单分页','乙'),writeScopes:['src/orders.js']}])
  await f.end('乙已经开始执行。')
  assert.equal(f.calls.length,1)
  assert.equal(b.waitingForFile,true)
  assert.equal((await proof(f))?.state,'waiting')
  await f.deliver(a,'交付')
  await f.pending(2)
  assert.equal(await proof(f),undefined)
  assert.equal(f.calls[1].task.run,b.run)
})

test('same session, two turns and the same existing text file work before and after settlement',hostOptions,async t=>{
  const f=await mergeHost(t)
  const [a]=await f.send([item('修改 src/orders.js')])
  await f.pending(1)
  await f.end('已派发')
  f.user('two','继续修改')
  const [b]=await f.send([item('修改 src/orders.js 的第二项','乙')])
  await f.pending(2)
  await Promise.all([f.ok(f.agent(a),'read'),f.ok(f.agent(b),'read')])
  await Promise.all([f.ok(f.agent(a),'edit',{old_string:'first=1',new_string:'first=11'}),
    f.ok(f.agent(b),'edit',{old_string:'second=2',new_string:'second=22'})])
  assert.equal(f.text(),'const first=11;\nconst second=22;\n')
  await f.deliver(a,'完成')
  await f.deliver(b,'完成')
  await f.end('两项完成')
  f.user('three','第三次修改')
  await f.send([item('修改 src/orders.js')])
  await f.pending(3)
})
