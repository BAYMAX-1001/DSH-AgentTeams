import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture} from './dispatch-fixture.mjs'
import {BrowserChecks} from '../plugin/browser-check.js'
import {installAcceptance} from '../plugin/acceptance-agent.js'
import {proposalFor} from '../plugin/acceptance-launch.js'
import {acceptanceIntent} from '../plugin/acceptance-mention.js'

test('explicit tester actions are distinct from questions, examples, history and cancellations',()=>{
  const intents=[
    ['run',['测试一下订单模块','对刚刚开发的订单管理模块进行完整测试。','请帮我做浏览器验收','验收一下这个页面',
      '先生成测试用例，然后执行','请对购物车功能进行测试，输出测试报告','帮我测下批量导入','Run the API tests',
      '测试一下订单模块是否可以正常使用','帮我把下单页面测一下','生成并执行一组测试用例','请执行 E2E']],
    ['cases',['生成测试用例','帮我重新生成一份订单管理的测试用例文档','先生成测试用例，暂不执行','只写接口用例','Write test cases',
      '生成后台测试用例','请根据前后端代码生成测试用例','分析本次需求，生成测试用例']],
    ['rerun',['重新测试刚才失败的用例','请复测订单功能','重跑上次那批用例','rerun the failing tests']],
    [undefined,['上次为什么失败','你认为这个设计合理吗','上次测试结果是什么','请分析测试失败的原因','不要执行测试',
      '不要生成测试用例','请解释如何生成测试用例','说说“测试一下”这句话','> 生成测试用例\n这个要求可行吗？',
      '帮我看看上次的验收报告','复测结果如何','今天好忙','测试报告','What did the tests find?','你会不会编写测试用例']]
  ]
  for(const [key,lines] of intents)for(const line of lines)assert.equal(acceptanceIntent(line),key,line)
})

const bridge=Symbol.for('dsh.browser.acceptance.v1')
function setup(t){
  const prior=globalThis[bridge]
  globalThis[bridge]={run(){assert.fail('did not confirm')},ready:()=>true}
  t.after(()=>{if(prior)globalThis[bridge]=prior;else delete globalThis[bridge]})
  const f=fixture(t),{room,db,models}=f
  const tester=(id,acceptance)=>db.save({...db.profiles().find(a=>a.id===id),acceptance,policy:'read'},models)
  tester(f.a,true)
  tester(f.b,true)
  db.base=join(f.path,'artifacts')
  mkdirSync(db.base)
  writeFileSync(join(f.path,'server.js'),"app.get('/api/orders',list)")
  writeFileSync(join(f.path,'订单管理.md'),'GET /api/orders')
  writeFileSync(join(f.path,'用户导入.md'),'Import users')
  const service=new BrowserChecks(room,async()=>assert.fail('no execution before confirmation'))
  t.after(()=>service.close())
  installAcceptance(room,service)
  const r=room.group.current('main'),agent=f.ctx.agents.get('main')
  let command,seq=0
  agent.ctx.commands={register:definition=>{command=definition}}
  room.installCommands(agent,r.team)
  const send=(text,requestId,target=f.b,attachments=[])=>command.handler({agent,commandId:'cmd-'+ ++seq,attachments,
    rawInput:JSON.stringify({target,requestId,text}),signal:new AbortController().signal})
  const call=(op,id)=>service.handle({session:r.session,bindingId:r.bindingId,team:r.team,op,id})
  return {f,r,send,call,service,tester}
}
test('user command opens the selected tester and topic only once, with no chat job or execution before confirmation',async t=>{
  const {f,r,send,call,service}=setup(t)
  f.user('orders','开发订单管理模块')
  await f.end('已处理')
  f.user('users','开发用户导入')
  await f.end('已处理')
  const text='测试一下订单管理模块'
  const [a,b]=await Promise.all([send(text,'first'),send(text,'first')])
  assert.equal(a.kind,'success',a.text)
  assert.deepEqual(b,a)
  const receipt=JSON.parse(a.text)
  assert.equal(receipt.target,f.b)
  assert.equal(receipt.qaAnchor,'c:cmd-1')
  const prop=proposalFor(service,r)
  assert.equal(prop.requested,false)
  assert.equal(prop.tester,f.b)
  assert.equal(prop.anchor,receipt.qaAnchor)
  assert.equal(prop.id,receipt.qaId)
  const info=await call('discovery',prop.id)
  assert.equal(info.requirement,text)
  assert.equal(info.intent,'run')
  assert.equal(info.recommended,'u:orders')
  assert.ok(info.options.find(d=>d.name==='订单管理.md')?.suggested)
  assert.equal(info.options.find(d=>d.name==='用户导入.md')?.suggested,false)
  assert.equal((await send('复测','first')).kind,'error')
  assert.equal((await send('复测','second')).kind,'error')
  assert.equal(proposalFor(service,r).id,prop.id)
  assert.equal(f.calls.length,0)
  await call('dismissProject',prop.id)
  assert.equal(proposalFor(service,r),undefined)
  assert.deepEqual(await send(text,'first'),a)
  assert.equal(proposalFor(service,r),undefined)
  assert.equal(JSON.parse((await send('复测','new')).text).qaIntent,'rerun')
})
test('unavailable browser fails closed on a run, yet cases-only preparation can proceed',async t=>{
  const {f,r,send,call,service}=setup(t)
  delete globalThis[bridge]
  const failed=await send('执行浏览器验收','unavailable')
  assert.equal(failed.kind,'error')
  assert.match(failed.text,/浏览器助手/)
  assert.equal(proposalFor(service,r),undefined)
  assert.match((await send('测试一下'+'内容'.repeat(605),'long')).text,/1200/)
  assert.match((await send('测试一下','file',f.a,[{type:'file'}])).text,/上传资料/)
  f.user('users','完善用户导入')
  await f.end('完成')
  const one=await send('只生成订单导出的测试用例','draft')
  assert.equal(one.kind,'success',one.text)
  const discovery=await call('discovery',JSON.parse(one.text).qaId)
  assert.equal(discovery.intent,'cases')
  assert.equal(discovery.recommended,'')
  assert.equal(f.calls.length,0)
})
test('ordinary questions, non-test personnel and server-created instructions retain normal delivery',async t=>{
  const {f,r,send,service,tester}=setup(t)
  const question=await send('上次为什么失败','consult')
  assert.equal(question.kind,'success',question.text)
  assert.ok(JSON.parse(question.text).run)
  tester(f.a,false)
  const ordinary=await send('执行浏览器验收','regular',f.a)
  assert.equal(ordinary.kind,'success',ordinary.text)
  assert.ok(JSON.parse(ordinary.text).run)
  const internal=await f.room.sessionPost('main',{target:f.b,text:'执行浏览器验收',requestId:'qa-launch-internal'})
  assert.ok(internal.run)
  assert.equal(proposalFor(service,r),undefined)
})
