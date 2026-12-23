import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {dispatch,handler} from '../plugin/index.js'

const model={provider:'lab',model:'coder',image:false,efforts:[]}
const request={action:'generateAgent',provider:'lab',model:'coder',requirement:'帮我创建一名产品助理'}
const question={question:'主要交付什么？',options:['验收标准','设计稿']}
const draft={name:'产品助理',role:'你负责整理验收标准，按场景列出可验证的结果。',policy:'read'}
function fixture(...results){
  const calls=[]
  const runtime={catalog:async()=>[model],ctx:{llm:{async *stream(params){
    calls.push(params)
    const result=results.shift()
    if(result instanceof Error)throw result
    if(typeof result==='function')return yield* result(params)
    yield {type:'text-delta',text:typeof result==='string'?result:JSON.stringify(result)}
    yield {type:'finish',reason:{kind:'stop'}}
  }}}}
  // No database, team, profile or other service is available during a draft.
  return {calls,run:(p={},signal)=>dispatch(null,{},runtime,{...request,...p},{},signal)}
}
test('new agents can ask targeted questions and use a custom reply without a team',async()=>{
  const {run,calls}=fixture({questions:[question]},draft)
  const {questions}=await run()
  assert.deepEqual(questions,[question])
  const answers=[{question:question.question,answer:'按验收场景列成表格'}]
  const result=await run({answers,supplement:'简体中文'})
  assert.equal(result.profile.policy,'read')
  assert.equal(result.profile.role,draft.role)
  const call=calls[1]
  assert.equal(call.provider,'lab')
  assert.equal(call.tools,undefined)
  assert.equal(call.messages.length,1)
  const text=call.messages[0].content[0].text
  assert.deepEqual(JSON.parse(text.split('\n').at(-1)),{requirement:request.requirement,answers,supplement:'简体中文'})
  assert.match(text,/不得再返回问题/)
})
test('draft ignores ownership, elevated permissions, memory, model override and hidden reasoning',async()=>{
  const attack={...draft,id:'existing',provider:'other',model:'other',memory:'隐私',tools:['pwsh'],policy:'inherit',
    enabled:false,skillMode:'inherit',mcpMode:'inherit',allowDelegate:true,needsImages:true}
  const {run,calls}=fixture('<think>隐私</think>\n~~~json\n'+JSON.stringify(attack)+'\n~~~')
  const result=await run({requirement:'产品助理\npassword: dont-transmit'})
  assert.equal(calls.length,1)
  assert.doesNotMatch(JSON.stringify(calls),/dont-transmit/)
  assert.deepEqual(result.profile,{name:draft.name,role:draft.role,enabled:true,provider:'lab',model:'coder',
    channel:'web',allowDelegate:false,effort:'',kind:'agent',policy:'none'})
  assert.equal(result.needsImages,true)
})
test('invalid options, invalid name and a second question round get one repair',async()=>{
  for(const invalid of [{questions:[{...question,options:['x','x']}]},{questions:[null]},
    {...draft,name:'a\nb'},'not json']){
    const {run,calls}=fixture(invalid,draft)
    assert.equal((await run()).profile.name,draft.name)
    assert.equal(calls.length,2)
  }
  const {run,calls}=fixture({questions:[question]},{questions:[question]})
  await assert.rejects(run({answers:[{question:question.question,answer:'验收标准'}]}),/仍在追问.*重试一次/)
  assert.equal(calls.length,2)
})
test('selects up to three distinct usable questions, preserving the recommended option',async()=>{
  const extra={question:'服务谁？',options:['研发','研发','产品','管理','设计','市场']}
  const {run,calls}=fixture({questions:[{question:'bad',options:['only']},question,question,extra,
    {question:'目录？',options:['按流程','按模块']},{question:'字数？',options:['长','短']}]})
  const result=await run()
  assert.equal(calls.length,1)
  assert.deepEqual(result.questions.map(q=>q.question),['主要交付什么？','服务谁？','目录？'])
  assert.deepEqual(result.questions[1].options,['研发','产品','管理','设计'])
})
test('handles raw newlines, localized punctuation, trailing commas and question arrays',async()=>{
  const {run,calls}=fixture('{"name"："文案助理"，"role":"保留，原样：\n第二行",}')
  assert.equal((await run()).profile.role,'保留，原样：\n第二行')
  assert.equal(calls.length,1)
  assert.deepEqual((await fixture([question]).run()).questions,[question])
})
test('a broken JSON reply switches to a line protocol for both questions and final profiles',async()=>{
  const {run,calls}=fixture('{"questions":[{"question":"broken', '问题：主要交付什么？\n选项：验收标准\n选项：设计稿',
    'unexpected', '名称：产品助理\n权限：inherit\n识图：是\n建议：使用视觉模型\n角色要求：第一行\n第二行含有 "引号"')
  assert.deepEqual((await run()).questions,[question])
  const value=await run({answers:[{question:question.question,answer:'中文表格'}]})
  assert.equal(value.profile.role,'第一行\n第二行含有 "引号"')
  assert.equal(value.profile.policy,'none')
  assert.equal(value.needsImages,true)
  assert.equal(calls.length,4)
  assert.match(calls[1].messages[0].content[0].text,/改用纯文本/)
  assert.doesNotMatch(calls[1].messages[0].content[0].text,/broken|严格的 JSON 对象/)
  assert.match(calls[3].messages[0].content[0].text,/中文表格/)
})
test('does not mistake unrelated prose, incomplete configuration or refusal for a draft',async()=>{
  for(const text of ['你好','名称：未完成','{"name":"a","role":"partial','<think>草稿</think>']){
    const {run,calls}=fixture(text,text)
    await assert.rejects(run(),/输入已保留/)
    assert.equal(calls.length,2)
  }
  const {run,calls}=fixture(async function*(){yield {type:'finish',reason:{kind:'refusal'}}})
  await assert.rejects(run(),/拒绝生成/)
  assert.equal(calls.length,1)
})
test('request validation, cancellation and unregistered model stop before any inference',async()=>{
  const {run,calls}=fixture(draft)
  for(const input of [{requirement:' '},{requirement:'a'.repeat(4001)},{answers:[{question:'内容',answer:''}]},
    {answers:Array(4).fill({})},{model:'other'},{provider:'other'},{supplement:'a'.repeat(2001)}]){
    await assert.rejects(run(input))
  }
  await assert.rejects(run({},AbortSignal.abort()),/停止/)
  assert.equal(calls.length,0)
})
test('provider errors do not leak details or retry a denied request',async()=>{
  const {run,calls}=fixture(async function*(){
    yield {type:'finish',reason:{kind:'error',failure:{status:403,message:'PRIVATE'}}}
  })
  await assert.rejects(run(),e=>e.message.includes('403')&&!/PRIVATE|负责人/.test(e.message))
  assert.equal(calls.length,1)
})
test('cut output is discarded and recovered with a compact retry',async()=>{
  const {run,calls}=fixture(async function*(){
    yield {type:'text-delta',text:'{"name":"PARTIAL'}
    yield {type:'finish',reason:{kind:'length'}}
  },draft)
  assert.equal((await run()).profile.name,draft.name)
  assert.equal(calls.length,2)
  assert.doesNotMatch(JSON.stringify(calls[1]),/PARTIAL/)
})
test('closing the owner request cancels model generation and suppresses a stale write',async()=>{
  const res=new EventEmitter()
  const req={headers:{'content-type':'application/json','x-dsh-teams':'1'},method:'POST',
    async *[Symbol.asyncIterator](){yield Buffer.from(JSON.stringify(request))}}
  const {run,calls}=fixture(async function*({signal}){
    res.destroyed=true
    res.emit('close')
    yield {type:'finish',reason:{kind:'stop'}}
  })
  await handler((params,signal)=>run(params,signal))(req,res,{principal:{kind:'owner'}})
  assert.equal(calls[0].signal.aborted,true)
  assert.equal(res.listenerCount('close'),0)
})
