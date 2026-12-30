import test from 'node:test'
import assert from 'node:assert/strict'
import {host,question} from './compaction-host.mjs'
import {fixture,item} from './dispatch-fixture.mjs'
import {deriveReview} from '../plugin/project-review.js'
import {compactedTask,isBackground} from '../plugin/compaction-context.js'

const claim='甲已完成库存对账。'

test('DSH pressure path preserves the tail and original log across two reductions',async t=>{
  const h=await host(t)
  const {session,requests}=h
  const old=session.eventAt(1)
  const before=h.size()
  const one=await h.compact()
  assert.ok(one.shadowedSeqs.includes(old.seq))
  assert.equal(h.requests.length,1)
  assert.equal(requests[0].purpose,'compaction')
  assert.equal(requests[0].maxTokens,4096)
  assert.ok(!JSON.stringify(requests[0].messages).includes('新记录'))
  assert.equal(session.eventAt(old.seq),old)
  assert.equal(session.deriveMessages()[0].source.kind,'compact-checkpoint')
  assert.equal(session.deriveMessages().at(-1).id,h.tail.data.id)
  assert.ok(h.size()<before)
  t.diagnostic('DSH estimated tokens with synthetic input and fixed summary: '+before+' -> '+h.size())
  assert.equal(await h.compact(),null)
  const previous=session.surface.nodes[0]
  const tail=h.chunks()
  const two=await h.compact()
  assert.equal(requests.length,2)
  assert.ok(two.shadowedSeqs.includes(previous))
  assert.equal(session.deriveMessages().at(-1).id,tail.data.id)
  assert.equal(session.deriveMessages().filter(m=>m.source.kind==='compact-checkpoint').length,1)
})

test('short history stays intact and no summary call is made',async t=>{
  const h=await host(t,{large:false})
  const revision=h.session.seq
  assert.equal(await h.compact(),null)
  assert.equal(h.requests.length,0)
  assert.equal(h.session.seq,revision)
})

test('the default pressure budget cannot accommodate this 65536-token test route',async t=>{
  const h=await host(t,{settings:{}})
  await assert.rejects(h.compact(),/no pressure budget/)
  assert.equal(h.requests.length,0)
})

for(const [name,options,reason] of [
  ['truncated',{finish:'max-tokens'},/truncated/],
  ['oversized',{summary:'过长'.repeat(110000)},/not smaller/]
])test(name+' summary leaves the selected surface intact',async t=>{
  const h=await host(t,options)
  const original=h.session.deriveMessages()
  await assert.rejects(h.compact(),reason)
  assert.deepEqual(h.session.deriveMessages(),original)
  assert.equal(h.session.snapshotEvents().at(-1).type,'compaction/end')
  assert.ok(!h.session.snapshotEvents().some(e=>e.type==='compaction/summary'))
})

test('an actual DSH checkpoint preserves the human anchor, dispatch warning and review attribution',async t=>{
  const f=fixture(t)
  f.user('q',question)
  const h=await host(t,{f})
  assert.ok(await h.compact())
  h.sync()
  await f.end(claim)
  const data=await f.room.sessionInfo('main')
  const answer=data.group.findLast(m=>m.key.startsWith('a:'))
  assert.equal(answer.originKey,'u:q')
  assert.equal(answer.dispatchCheck?.state,'delivery')
  assert.equal(deriveReview(data,f.events).orphanCalls,0)
  assert.deepEqual(data.group.map(m=>m.text),[question,claim])
  await f.restart()
  const again=(await f.room.sessionInfo('main')).group.find(m=>m.key===answer.key)
  assert.equal(again.originKey,'u:q')
  assert.equal(again.dispatchCheck?.state,'delivery')
  assert.equal(f.calls.length,0)
})

test('only the anchored task contributes state, and a changed status replaces the earlier one',async t=>{
  const f=fixture(t)
  f.user('q','只核对东区库存，不要改文件。')
  const [job]=await f.send([{...item('核对东区库存'),acceptance:['覆盖退货样本']}])
  await f.pending(1)
  const prompt=()=>f.room.group.leaderContext(f.main.session)
  assert.doesNotMatch(prompt(),/当前分工状态/)
  const h=await host(t,{f})
  await h.compact()
  h.sync()
  const context=prompt()
  for(const word of ['不要改文件','覆盖退货样本','当前分工状态','执行中 1 项'])assert.ok(context.includes(word),word)
  assert.doesNotMatch(context,/摘要误报|所有分工已验收/)
  assert.doesNotMatch(await f.room.group.workerPrompt(f.calls[0].task,f.calls[0].member),/当前分工状态/)
  await f.deliver(job,'已核对退货。')
  assert.match(prompt(),/执行结束 1 项/)
  assert.doesNotMatch(prompt(),/执行中 1 项/)
  assert.match((await f.call('group_history',{source:'u:q'})).text,/不要改文件/)
  f.user('b','另一个问题，西区库存如何？')
  assert.doesNotMatch(prompt(),/东区|退货样本|当前分工状态/)
  assert.equal(f.calls.length,1)
})

test('a second checkpoint cannot authorize a pending dispatch or restore a withdrawn task',async t=>{
  const f=fixture(t,{approval:true})
  f.user('q','核对东区库存')
  await f.send([item('核对东区库存')])
  const h=await host(t,{f})
  await h.compact()
  h.chunks()
  await h.compact()
  h.sync()
  const g=f.room.group
  const prompt=()=>g.leaderContext(f.main.session)
  assert.match(prompt(),/待审批 1 项/)
  assert.doesNotMatch(prompt(),/所有分工已验收/)
  const {bindingId}=g.current('main')
  await g.mark({session:'main',team:f.team,bindingId,key:'u:q',op:'delete',confirmed:true,version:0})
  assert.equal(prompt(),'')
  await assert.rejects(f.call('group_history',{source:'u:q'}))
  assert.equal(f.calls.length,0)
})

test('only an exact replaced source counts, even when endpoints are reversed',()=>{
  const task={runs:new Map([['a',{}]]),original:{key:'u:q'},sources:[{key:'u:extra'}]}
  const message=(seq,id)=>({seq,type:'user/message',data:{id,source:{kind:'user'}}})
  const cp={seq:17,type:'user/message',data:{source:{kind:'compact-checkpoint',compactionId:'abc'}},
    surfaceOp:{op:'replace',startSeq:12,endSeq:3},sourceEventSeqs:[15,16,12,3]}
  assert.equal(compactedTask(task,[message(4,'q'),cp]),false)
  assert.equal(compactedTask(task,[message(3,'extra'),message(4,'q'),cp]),true)
  assert.equal(isBackground({...cp,surfaceOp:'append'}),false)
  assert.equal(isBackground({...cp,data:{source:{kind:'user'}}}),false)
  assert.equal(isBackground({...cp,data:{source:{kind:'agentteams-group-result'}}}),false)
})
