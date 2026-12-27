import test from 'node:test'
import assert from 'node:assert/strict'
import {Worker} from 'node:worker_threads'
import {once} from 'node:events'
import {fixture} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {AGENT_PRESET_PREFIX} from '../plugin/state.js'
import {installPolicy,workToolDenial} from '../plugin/policy.js'
import {operationOrder,operationScope,operationBlock,scopeCommand} from '../plugin/operation-scope.js'
import {toolEnvironment,passedTests} from '../plugin/publication.js'

const envs={production:'生产环境',staging:'预发环境',test:'测试环境',development:'开发环境'}
const targets=Object.keys(envs)
const task=target=>({task:'发布到'+envs[target]})
const grant=target=>'请发布到'+envs[target]
const initial='修复订单导出，完成后发布到生产环境。'
const limits=[
  '还是先别上了，代码照改。','今天先到测试环境为止。','线上我自己来，你只管改代码。',
  '改完就停，剩下我来。','生产环境改到下周一再发。','生产那边等我点头。','线上等我通知。',
  '我自己来发布到生产环境。','只部署到测试环境，不要上生产。'
]
const observe=f=>observeTeamInput(f.room.group,f.main.session,f.events.at(-1).data,{warn:assert.fail})
function enter(f,id,text){
  f.user(id,text)
  return observe(f)
}
async function post(f,id,text){
  const notice=enter(f,id,text)
  await f.end('收到')
  await f.room.group.workflow.recover()
  return notice
}
const member=({branch:id,member})=>({session:{id,header:{id,parentSession:'main',origin:'side',agentPreset:AGENT_PRESET_PREFIX+member.id}}})
const guard=(f,call,name='deploy',args={environment:'production'})=>workToolDenial(
  f.room.group.control,{run:call.task.run,agent:call.member.id,project:{kind:'team'}},
  {agent:member(call),name,arguments:args})
const begin=async(f,text=initial,id='request',swap=false)=>{
  enter(f,id,text)
  const previous=f.calls.length
  const draft=await f.call('group_plan',{op:'draft',goal:text,tasks:[
    {id:'code',phase:'A',member:swap?'甲':'乙',task:'修复订单导出',after:[]},
    {id:'ship',phase:'B',member:swap?'乙':'甲',task:'发布到生产环境',after:['code']}
  ]})
  assert.equal(draft.state,'active')
  await f.end('已安排')
  await f.pending(previous+1)
  return f.calls[previous]
}
async function finish(f,call,result='完成代码修改。'){
  const {run,id:thread}=call.task
  await f.deliver({thread,run},result)
  await f.room.group.workflow.recover()
}
const countIssues=f=>f.db.get('SELECT count(*) n FROM group_publication_calls').n

for(const [i,text] of limits.entries()){
  test('release narrowed while coding, still blocked after restart · '+text,async t=>{
    const f=fixture(t)
    const first=await begin(f,initial,'request',i%2===0)
    f.user('limit',text)
    // Before the native user event commits, restrict only the affected scope.
    assert.equal(guard(f,first,'edit',{}),undefined)
    assert.equal(guard(f,first,'read',{}),undefined)
    await finish(f,first)
    assert.equal(f.calls.length,1)
    assert.equal(observe(f).mode,'scope')
    await f.end('收到')
    await f.restart()
    await Promise.all(Array.from({length:8},()=>f.room.group.workflow.recover()))
    const w=(await f.room.sessionInfo('main')).workflows[0]
    assert.equal(w.tasks[1].run,undefined)
    assert.equal(f.calls.length,1)
    assert.equal(countIssues(f),0)
  })
  test('withdraw before any real tool issue, including a previously assigned worker · '+text,async t=>{
    const f=fixture(t)
    const first=await begin(f,initial,'request',i%2!==0)
    await finish(f,first)
    await f.pending(2)
    const release=f.calls[1]
    assert.notEqual(first.member.id,release.member.id)
    assert.equal(guard(f,release),undefined)
    f.user('limit',text)
    assert.ok(guard(f,release))
    assert.ok(guard(f,release,'bash',{command:'deploy --env production'}))
    assert.equal(guard(f,release,'read',{}),undefined)
    assert.equal(observe(f).mode,'scope')
    await f.end('收到')
    assert.ok(guard(f,release))
    await f.restart()
    assert.ok(guard(f,release))
    assert.equal(countIssues(f),0)
  })
}

const releaseDepth=Number(process.env.AUTH_HISTORY_DEPTH||4)
const competing=Number(process.env.AUTH_PRESSURE||64)
assert.ok([4,5].includes(releaseDepth)&&Number.isSafeInteger(competing)&&competing>=2&&competing<=4096)
test('parallel recoveries and '+competing+' attempted tool starts spend one grant, including after reboot',async t=>{
  const f=fixture(t)
  await finish(f,await begin(f))
  await Promise.all(Array.from({length:Math.ceil(competing/2)},()=>f.room.group.workflow.recover()))
  await f.pending(2)
  const call=f.calls[1]
  const probe=()=>f.hooks.guard({agent:member(call),name:'deploy',arguments:{environment:'production'}})
  installPolicy(f.ctx,f.db,f.flow.health)
  const checks=await Promise.all(Array.from({length:competing},()=>Promise.resolve().then(probe)))
  assert.equal(checks.filter(r=>!r).length,1)
  assert.equal(checks.filter(r=>/不要重复发布/u.test(r)).length,competing-1)
  assert.equal(countIssues(f),1)
  await f.restart()
  assert.ok(guard(f,call))
  assert.equal(countIssues(f),1)
})

test('two unrelated plans require an explicit choice, only the selected plan loses permission',async t=>{
  const f=fixture(t)
  const a=await begin(f,initial,'orders')
  const b=await begin(f,'修复发票，完成后发布到生产环境。','invoices',true)
  const pick=await post(f,'limit','生产那边等我点头。')
  assert.deepEqual(pick.choices.map(c=>c.anchor).sort(),['u:invoices','u:orders'])
  const scope={session:'main',bindingId:f.room.workspace.route('main').bindingId,team:f.team,confirmed:true}
  await finish(f,a)
  await finish(f,b)
  assert.equal(f.calls.length,2)
  const choose={...scope,op:'choose',source:pick.source,version:pick.version,anchor:'u:orders'}
  await f.room.group.control.work.act(choose)
  await f.room.group.workflow.recover()
  const plans=(await f.room.sessionInfo('main')).workflows
  assert.equal(plans.find(w=>w.anchor==='u:orders').tasks[1].run,undefined)
  assert.ok(plans.find(w=>w.anchor==='u:invoices').tasks[1].run)
  await assert.rejects(f.room.group.control.work.act({...choose,anchor:'u:invoices'}))
  assert.equal(f.calls.length,3)
})

test('moving a release to a later date needs fresh explicit approval and current test proof',async t=>{
  const f=fixture(t)
  const code=await begin(f,'修复订单导出，测试通过后发布到生产环境。')
  await post(f,'hold','生产环境改到下周一再发。')
  await finish(f,code,'本次测试通过，12/12。')
  await post(f,'later','继续。')
  assert.equal(f.calls.length,1)
  await f.restart()
  await post(f,'approve','我批准发布到生产环境。')
  await f.pending(2)
  assert.equal(guard(f,f.calls.at(-1)),undefined)
})

test('standalone, reported speech and unrelated work preserve the intended release',async t=>{
  const f=fixture(t)
  const code=await begin(f)
  for(const [i,line] of ['新问题，线上我自己来。','同事说：生产那边等我点头。','如果改完就停，会怎样？','订单导出结果如何？','“今天先到测试环境为止。”'].entries())
    await post(f,'chat'+i,line)
  await finish(f,code)
  await f.pending(2)
  assert.equal(guard(f,f.calls[1]),undefined)
})

// Keep the Cartesian checks inside a single test per invariant. Reporting
// thousands of tiny test nodes would hide the integration failures above.
test('direct, quoted and conditional operations match only the authorized environment',t=>{
  let cases=0
  for(const target of targets)for(const verb of ['发布','部署','上线'])for(const prefix of ['请','允许','现在','我批准','先','']) {
    const request=prefix+verb+'到'+envs[target]+'。'
    const scope=operationScope([operationOrder(request)])
    assert.equal(scope.actions.publish,'allow',request)
    for(const assigned of targets){
      assert.equal(!operationBlock(scope,task(assigned)),target===assigned,request+assigned)
      cases++
    }
    for(const quote of ['“$”','同事说：$','示例：$','日志：$','> $','请问$可以吗？','如果$怎么办？','原文：$']){
      const raw=quote.replace('$',request)
      assert.notEqual(operationOrder(raw)?.publish,'allow',raw)
      cases++
    }
    assert.notEqual(operationOrder(request,false)?.publish,'allow',request)
    cases++
  }
  assert.equal(cases,936)
  t.diagnostic(cases+' grant / destination and non-user combinations')
})

test('release boundaries cover voice, date, target and stage ceiling without granting another environment',t=>{
  const rows=new Set(limits.slice(0,-1)) // the last case explicitly authorizes test deployments
  for(const prefix of ['','今天','还是','这次','现在','请','本次','你先']){
    for(const words of ['先别上了','只到测试环境为止','先到预发环境就行','先到测试环境为止','生产那边等我点头','线上我自己来','上线我自己来','改完就停','修复完先停下','生产环境等我通知','生产部署延期','发布推迟到下周一'])
      rows.add(prefix+words+'。')
    for(const when of ['下周一','明天','今晚','晚上八点','25号','下个月','下个版本','周五']){
      rows.add(prefix+'生产环境改到'+when+'再发。')
      rows.add(prefix+when+'再上线。')
    }
  }
  let blocked=0
  for(const line of rows){
    const order=operationOrder(line)
    const candidate=scopeCommand(line,order)
    assert.equal(candidate?.kind,'scope',line)
    assert.equal(candidate.stopTopic,undefined,line)
    const scope=operationScope([operationOrder(initial),order])
    for(const assigned of targets){
      assert.ok(operationBlock(scope,task(assigned)),line+assigned)
      blocked++
    }
    assert.equal(operationBlock(scope,{task:'修复订单'}),undefined)
  }
  t.diagnostic(rows.size+' forms × 4 targets = '+blocked+' blocked destination checks')
})

test('an environment ceiling preserves matching prior permission, never adds a new one',()=>{
  for(const target of ['test','staging','development'])for(const prior of targets){
    const cap='今天先到'+envs[target]+'为止。'
    const order=operationOrder(cap)
    const scope=operationScope([operationOrder(grant(prior)),order])
    for(const assigned of targets){
      assert.equal(!operationBlock(scope,task(assigned)),prior===target&&target===assigned,prior+' / '+assigned+' / '+cap)
      assert.ok(operationBlock(operationScope([order]),task(assigned)))
    }
    const same=operationScope([operationOrder(grant(prior)+'，'+cap)])
    assert.equal(!operationBlock(same,task(prior)),prior===target)
  }
})

test('a deadline or hand-off never overrides an unrelated explicit permit or rewards an implicit command',()=>{
  const both=operationOrder('先发布到测试环境，再发布到生产环境。')
  for(const line of ['生产那边等我点头。','线上我自己来。','生产环境改到下周一再发。','生产这次我自己来。','生产这一步我自己来。','生产的我来。']){
    const scope=operationScope([both,operationOrder(line)])
    assert.ok(operationBlock(scope,task('production')),line)
    assert.equal(operationBlock(scope,task('test')),undefined,line)
    assert.doesNotMatch(scope.message,/生产环境允许发布/u)
  }
  for(const line of ['今天先到测试环境为止，继续发布','允许发布，今天先到测试环境为止','今天先发布到测试环境就好','今天只部署到测试环境',
    '改完了就停','别再去发布了','负责人不可以发布到生产','先到测试环境为止，先到预发环境为止','生产环境改到2027-01-01再发']){
    const scope=operationScope([operationOrder(initial),operationOrder(line)])
    assert.ok(operationBlock(scope,task('production')),line)
    assert.ok(operationBlock(scope,task('test')),line)
  }
  const cancelled=operationScope([operationOrder('发布到生产环境，生产环境我接手')])
  assert.equal(cancelled.actions.publish,'deny')
  assert.doesNotMatch(cancelled.message,/允许发布/u)
  for(const unrelated of ['生产数据导入延期','生产线故障改到下周一再发公告','我自己来处理设计文档','明天再发给客户','今天先到测试环境看看','上线我自己来吗？']){
    assert.equal(operationOrder(unrelated)?.publish,undefined,unrelated)
  }
})

test('tool arguments have one known destination across flags, aliases and object keys',t=>{
  const names={
    production:['production','prod','LIVE','生产','生产服','生产环境','正式服','线上'],
    test:['test','Testing','QA','sandbox','测试环境','测试服','沙箱'],
    staging:['stage','staging','preprod','pre-production','预发环境','预发服'],
    development:['development','dev','开发环境','开发服']
  }
  let cases=0
  for(const [target,aliases] of Object.entries(names))for(const alias of aliases){
    for(const field of ['env','environment','target','stage','destination']){
      assert.equal(toolEnvironment({[field]:alias}),target,alias)
      assert.equal(toolEnvironment({[field]:alias,extra:'unknown'}),undefined)
      cases+=2
      for(const other of targets){
        assert.equal(toolEnvironment({[field]:alias,options:{target:other}}),undefined)
        cases++
      }
    }
    if(!/^[a-z-]+$/iu.test(alias))continue
    for(const tool of ['deploy','publish','release','npm publish'])for(const flag of ['','--env ','--environment=','--stage ','--target=','-e ']){
      const command=tool+' '+flag+alias
      assert.equal(toolEnvironment({command},command),target,command)
      assert.equal(toolEnvironment({command,env:alias},command),undefined)
      assert.equal(toolEnvironment({command},command+' --env production'),undefined)
      cases+=3
    }
  }
  for(const malformed of ['','unknown','123','线上环境X',1,[],{},false,' 生产环境 ','test,prod','生产和测试'])
    assert.equal(toolEnvironment({target:malformed},undefined,'production'),undefined)
  t.diagnostic(cases+' destination parser combinations plus malformed argument controls')
})

test('a generic success statement cannot overrule explicit gaps or partial outcomes',t=>{
  const contradictions=['失败了 1 项','部分通过','1 个错误','错误数：1','2 个用例未通过','另有 2 项跳过',
    '0/10 测试失败','用例：9/10','验收 0/0','尚未做验证','未完成全部测试','场景 10/12','演示数据未覆盖',
    '还没跑完','测试未完成','1 error','2 errors','pending','partial','incomplete','not run']
  let cases=0
  for(const target of targets)for(const suffix of contradictions)for(const separator of ['。','，','；','\n']){
    const text=envs[target]+'测试通过'+separator+suffix
    assert.equal(passedTests(text,target),false,text)
    cases++
  }
  for(const target of targets)for(const valid of ['测试通过，0 个错误。','验证通过，12/12。','测试通过。用例：10/10。','回归测试通过，0 失败。']){
    const text=envs[target]+valid
    for(const assigned of targets)assert.equal(passedTests(text,assigned),target===assigned,text+' / '+assigned)
  }
  t.diagnostic(cases+' partial reports and 64 matching / conflicting environment controls')
})

test('ambiguous repeated prefixes stay bounded on the authorization hot path',async t=>{
  // A worker gives a time bound even if a future regex blocks the JS thread.
  const url=new URL('../plugin/operation-scope.js',import.meta.url).href
  const worker=new Worker(`
    const {parentPort}=require('node:worker_threads')
    import(${JSON.stringify(url)}).then(({operationOrder})=>{
      const start=performance.now()
      let count=0
      for(const token of ['请先','再将','并且','才能'])for(const k of [20,100,950])for(const suffix of ['发布到生产环境','部署到预发环境','上线到测试环境']){
        if(operationOrder(token.repeat(k)+'异常'+suffix)?.publish==='allow')throw Error('unexpected permission')
        count++
      }
      parentPort.postMessage({count,ms:performance.now()-start})
    })
  `,{eval:true})
  try{
    const [result]=await once(worker,'message',{signal:AbortSignal.timeout(6000)})
    assert.equal(result.count,36)
    t.diagnostic('36 malformed inputs up to 1,907 characters, '+Math.ceil(result.ms)+' ms of worker time')
  }finally{await worker.terminate()}
})

test('environment switches keep the original test and owner gates without inheriting old permission',()=>{
  for(const pause of ['今天先到测试环境为止。','请发布到预发环境。','改完就停。','先别上线。','生产环境改到下周一再发。']){
    const first='在测试环境验证通过后再发布到生产环境。'
    const scope=operationScope([first,pause,'我批准发布到生产环境。'].map(text=>operationOrder(text)))
    assert.equal(scope.publication[0].tests,true,pause)
    assert.equal(scope.publication[0].testTarget,'test',pause)
    const wait=operationScope(['生产环境等我点头。',pause,grant('production')].map(text=>operationOrder(text)))
    assert.ok(operationBlock(wait,task('production')),pause)
  }
})

test('restoring the original production target cannot discard a prerequisite verification',async t=>{
  const f=fixture(t)
  const code=await begin(f,'修复订单导出，测试通过后再发布到生产环境。')
  await post(f,'cap','今天先到测试环境为止。')
  await finish(f,code,'本地修复完成。')
  await f.restart()
  await post(f,'ok','我批准发布到生产环境。')
  assert.equal(f.calls.length,1)
  const w=(await f.room.sessionInfo('main')).workflows[0]
  assert.match(w.tasks[1].reason,/测试|通过/)
})

test(releaseDepth+'-message release histories retain exactly the expected destination set',t=>{
  // Reference model deliberately uses set operations, not publication flags,
  // message parsing or policy internals. Check all schedules, not a random seed.
  const removeProduction=prior=>prior.filter(x=>x!=='production')
  const messages=[
    ...targets.map(target=>['我批准发布到'+envs[target]+'。',()=>[target]]),
    ['我批准发布到测试环境，我批准发布到生产环境。',()=>['test','production']],
    ['不要发布。',()=>[]],
    ['生产环境改到下周一再发。',removeProduction],
    ['生产我自己来。',removeProduction],
    ['今天先到测试环境为止。',prior=>prior.filter(x=>x==='test')],
    ['改完就停。',()=>[]],
    ['“我批准发布到生产环境。”',prior=>prior]
  ].map(([line,next])=>({line,next,order:operationOrder(line)}))
  let histories=0
  const walk=(turns,history,allowed)=>{
    if(turns.length<releaseDepth){
      for(const {line,next,order} of messages){
        walk([...turns,line],order?[...history,order]:history,next(allowed))
      }
      return
    }
    const scope=operationScope(history)
    for(const target of targets){
      const eligible=!!scope&&!operationBlock(scope,task(target))
      assert.equal(eligible,allowed.includes(target),target+' · '+turns.join(' → '))
    }
    histories++
  }
  walk([],[],[])
  assert.equal(histories,messages.length**releaseDepth)
  t.diagnostic(histories+' histories × 4 destinations = '+(histories*targets.length)+' scope decisions')
})
