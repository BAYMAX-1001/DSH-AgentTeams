import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
import {fixture,parse} from './dispatch-fixture.mjs'
import {agentPresetId} from '../plugin/presets.js'
import {impactIntent,cycleIntent,impactGate} from '../plugin/leader-cycle.js'

const extra='如果是之前修改导致的，顺便检查一下其他模块有没有类似问题'
const interfaces='查明原因之后，看看同类接口是否存在相同问题'
const check='检查一下订单导出问题'
const order=check+'，'+extra
const evidence='验收1：通过 | 对比提交 abc1234 的前后结果，确认是之前修改导致的，分页数量少了38行。'
const current=f=>parse(f.notices.at(-1))
const root=async(f,key='u:A')=>(await f.room.sessionInfo('main')).group.find(m=>m.key===key)
const tasks=async f=>(await root(f)).leaderTasks
const decide=(f,job,action='accept',reason='已核对实际分页和订单数量')=>
  f.call('group_review',{decisions:[{run:job.run,action,reason}]})
const submit=async(f,text=order,ack='收到，马上安排。')=>{
  f.user('A',text)
  await f.end(ack)
  await f.pending(1)
  return {run:f.calls[0].task.run,thread:f.calls[0].task.id}
}
const add=async(f,text=extra,id='B')=>{
  f.user(id,text)
  f.room.group.followups.observe(f.main.session,f.events.at(-1).data)
  await f.end('已登记')
}

function guard(f,i){
  const {branch,member,task}=f.calls[i]
  const cwd=f.db.detail(task.id).cwd
  mkdirSync(cwd,{recursive:true})
  f.ctx.workingDirectory={get:()=>cwd}
  const session={id:branch,header:{id:branch,origin:'side',parentSession:'main',cwd,agentPreset:agentPresetId(member.id)}}
  return (name,file_path='deliverables/fix.js')=>f.hooks.guard({name,agent:{session},arguments:{file_path}})
}

test('only explicit conditional checks and bounded targets create investigate steps',()=>{
  for(const [text,requires,impact] of [[extra,'change','其他模块'],[interfaces,'cause','同类接口'],
    ['若是上次代码改动引起的，看看其它服务有无同样的缺陷','change','其它服务']]){
    const parsed=impactIntent(text)
    assert.equal(parsed.kind,'investigate')
    assert.equal(parsed.requires,requires)
    assert.equal(parsed.impact,impact)
    assert.equal(parsed.similar,true)
    assert.equal(cycleIntent(text),undefined)
  }
  for(const s of ['假设'+extra,'“'+extra+'”','请问'+extra,extra+'？',extra+'，并修复同类问题',extra+'，等我同意',
    extra.replace('其他模块','其他线上支付接口'),extra.replace('之前修改','新需求'),interfaces+'，顺便启动测试',
    '检查同类接口是否有类似问题','如果明天有空，看看其他模块是否有类似问题'])assert.equal(impactIntent(s),undefined,s)
  for(const s of ['可能是之前修改导致的','如果是之前修改导致的先处理','复现后可能是之前修改导致的',
    '对比显示“确认是之前修改导致的”是此前留言','对比结果未确认是上次修改引起的','对比后确认之前修改，原因还在分析','对比后确认是上次修改引起的说法不成立','确认是之前修改导致的','对比确认是之前修改导致的，但另一处复现与之前修改无关'])
    assert.equal(impactGate('change',s),'unknown',s)
})

test('an explicit prior-change check runs once from the actual delivery and stays read-only',async t=>{
  const f=fixture(t),a=await submit(f)
  assert.match(f.calls[0].prompt,/是否由之前修改导致/)
  assert.equal((await root(f)).intent.explicitRepair,false)
  assert.match((await tasks(f)).items[1].title,/其他模块是否存在同类问题/)
  await f.deliver(a,evidence)
  assert.equal(current(f).impact.gate,'met')
  assert.equal(current(f).impact.eligible,true)
  const [one,two]=await Promise.all([decide(f,a),decide(f,a)])
  assert.deepEqual(one,two)
  const [job]=one.receipts
  await f.pending(2)
  const spec=f.room.group.review.spec(job.run)
  assert.equal(spec.cycle,'impact')
  assert.equal(spec.similar,true)
  assert.equal(spec.userRepair,undefined)
  assert.match(f.calls[1].prompt,/其他模块.*类似的问题/)
  const veto=guard(f,1)
  for(const name of ['write','edit','bash','group_mention','group_acceptance'])assert.ok(veto(name),name)
  assert.equal(veto('read'),undefined)
  await f.end('继续核查同类问题')
  await f.deliver(job,'验收1：通过 | 逐项比对列表分页参数，另外两个模块没有相同缺陷。')
  assert.deepEqual((await decide(f,job)).receipts,[])
  await f.end('未发现同类问题')
  await f.restart()
  assert.equal((await tasks(f)).state,'done')
  assert.equal(f.calls.length,2)
})

test('a rejected or unknown precondition cannot be granted by a fabricated reviewer reason and is not left pending',async t=>{
  for(const [extraText,body,gate] of [[extra,'对比发现与之前修改无关，实际是请求漏传页码。','unmet'],
    [extra,'对比发现可能是之前修改导致的，尚未证实。','unknown'],
    [extra,'确认是上次修改导致的。','unknown'],
    [interfaces,'分页存在不同表现，根因尚未确认。','unknown']]){
    const f=fixture(t),a=await submit(f,check)
    await add(f,extraText)
    await f.deliver(a,'验收1：通过 | '+body)
    assert.equal(current(f).impact?.gate,gate,body)
    assert.equal(current(f).impact.eligible,false)
    assert.match(current(f).leaderPlan.next,/跳过|暂停/)
    assert.deepEqual((await decide(f,a,'accept',evidence)).receipts,[])
    await f.end('本次没有继续追查')
    await f.restart()
    const follow=await root(f,'u:B')
    assert.equal(follow.followup.state,gate)
    assert.equal(follow.intent.state,gate==='unmet'?'done':'confirm')
    assert.equal((await tasks(f)).state,gate==='unmet'?'done':'waiting')
    assert.equal(f.calls.length,1)
  }
})

test('same-interface addenda require evidence and preserve scope through rework',async t=>{
  const f=fixture(t),a=await submit(f,check)
  await add(f,interfaces)
  await add(f,interfaces,'C')
  await f.deliver(a,'验收1：通过 | 对比接口响应，确认根因是取数遗漏了分页参数。')
  assert.equal(current(f).impact?.gate,'met')
  const [job]=(await decide(f,a)).receipts
  await f.pending(2)
  await f.end('核查同类接口')
  await f.deliver(job,'还没有查完')
  await assert.rejects(decide(f,job),/验收项/)
  const [revision]=(await decide(f,job,'rework','补充同类接口的分页核查依据')).receipts
  await f.pending(3)
  assert.equal(f.room.group.review.spec(revision.run).similar,true)
  assert.match(f.calls[2].prompt,/同类接口.*类似的问题/)
  assert.ok(guard(f,2)('edit'))
  await f.end('继续补证')
  await f.deliver(revision,'验收1：通过 | 对比接口分页实现，两处都正确传递了参数。')
  assert.deepEqual((await decide(f,revision)).receipts,[])
  await f.end('核查完成')
  for(const id of ['B','C'])assert.equal((await root(f,'u:'+id)).followup.nextRun,revision.run)
})

test('a subsequent check reads the original diagnosis even if a different module has a different cause',async t=>{
  for(const original of [true,false]){
    const f=fixture(t),a=await submit(f,check)
    await add(f,interfaces)
    const other='验收1：通过 | 对比发现根因是请求漏传页码。'
    await f.deliver(a,original?evidence:other)
    const [first]=(await decide(f,a)).receipts
    await f.pending(2)
    await f.end('继续核查')
    await add(f,extra,'C')
    await f.deliver(first,original?other:evidence)
    assert.equal(current(f).impact?.eligible,original)
    const result=await decide(f,first)
    assert.equal(result.receipts.length,original?1:0)
    if(original){
      await f.pending(3)
      assert.match(f.calls[2].prompt,/其他模块.*类似的问题/)
    }
  }
})

test('a human hold or approval gate still wins before or during admission',async t=>{
  for(const action of ['hold','approval']){
    const f=fixture(t),a=await submit(f,check)
    await add(f)
    if(action==='hold')await add(f,'先暂停一下，等我确认。','C')
    await f.deliver(a,evidence)
    assert.equal(!!current(f).impact?.eligible,action==='approval')
    const catalog=Promise.withResolvers()
    f.room.runtime.catalog=()=>catalog.promise
    const response=decide(f,a)
    if(action==='approval'){
      const {workflow}=f.room.group,binding=f.room.workspace.route('main').bindingId,snap=f.db.snapshot(f.team)
      workflow.setPolicy('main',binding,snap,{...workflow.policy('main',binding,snap),mode:'confirm'})
    }
    catalog.resolve(f.models)
    assert.deepEqual((await response).receipts,[])
    assert.equal(f.calls.length,1)
  }
})
