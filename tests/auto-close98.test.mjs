import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {confirmDelivery} from '../plugin/delivery-close.js'
import {pendingActivity} from '../plugin/session-activity.js'
import {informational} from '../plugin/completion-policy.js'

const read=async f=>f.room.sessionInfo('main')
const ack=data=>data.group.find(m=>m.key==='u:root').delivery80
async function deliver(t,request,opts={}){
  const f=fixture(t)
  f.user('root',request)
  const [a]=await f.send([{...item(opts.task||'整理资料'),...opts.criteria?{acceptance:['给出依据']}:{} }])
  await f.pending(1)
  await f.end('已派发')
  await f.deliver(a,opts.body||'这是整理后的完整内容。')
  if(opts.action)await f.call('group_review',{decisions:[{run:a.run,action:opts.action,reason:'核对原始要求'}]})
  await f.end(opts.summary||'以下是主要结论和资料整理。')
  return f
}

test('ordinary articles and answers finish without registering user acceptance, and reopen stays open',async t=>{
  for(const request of ['介绍一下模型的工作原理','让甲写一篇评论','查一下人物生平','分析这种方式的优缺点，出一份分析报告']){
    const f=await deliver(t,request),data=await read(f)
    assert.match(parse(f.notices.at(-1)).results[0].decisionHint,/无需询问/)
    assert.equal(ack(data)?.automatic,true,request)
    assert.equal(pendingActivity(data).pending,0)
    assert.equal(f.db.all('SELECT * FROM group_user_acceptance').length,0)
    await f.restart()
    assert.equal(ack(await read(f)).automatic,true)
    const p={session:'main',bindingId:data.bindingId,anchor:'u:root',team:f.team,confirmed:true,op:'reopen',...ack(data)}
    await confirmDelivery(f.room.group,p)
    await assert.rejects(confirmDelivery(f.room.group,p))
    const reopened=await read(f)
    assert.equal(ack(reopened).closed,false)
    assert.equal(pendingActivity(reopened).pending,1)
  }
})

test('unknown, implementation, explicit decision, blocked evidence and changed assignments stay open',async t=>{
  for(const request of ['核对订单导出','分析报错并修复','介绍系统，等我确认','帮我写一份测试报告','写一篇文章并发布','查一下访问密钥','整理资料并发邮件','介绍一下，顺便帮我改一下代码','查一下银行卡'])
    assert.equal(informational(request),false,request)
  for(const options of [{task:'修改代码并提交'},{body:'已记录。'},{summary:'核对结果证据不足。'},{action:'ask'},{summary:'请确认交付范围。'},{criteria:true}]){
    const f=await deliver(t,'写一篇评论',options)
    if(options.criteria){
      assert.ok(parse(f.notices.at(-1)).reviewRequired)
      await f.end('证据不足，尚未完成。')
    }
    const d=await read(f)
    assert.notEqual(ack(d)?.closed,true)
    assert.equal(pendingActivity(d).pending,1,JSON.stringify({options,leader:d.group[0].leaderTasks,dispatch:d.projects[0].dispatchState}))
  }
})

test('all live siblings need a receipt before the result can settle',async t=>{
  const f=fixture(t)
  f.user('root','对比两个方案的优缺点')
  const [a,b]=await f.send([item('方案一'),item('方案二','乙')])
  await f.pending(2)
  await f.end('已分工')
  await f.deliver(a,'方案一覆盖更好')
  assert.equal(ack(await read(f)),undefined)
  await f.deliver(b,'方案二更快')
  await f.end('两份对比结果如下。')
  assert.equal(ack(await read(f)).automatic,true)
})
