// Opt-in local evaluation. Synthetic history only. No user files, environment
// tokens, live DSH sessions, cloud endpoints or tool execution are involved.
import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {host,workerHost} from './compaction-host.mjs'
const model='qwen4-local'
const url='http://127.0.0.1:8090/v1/chat/completions'
const content=m=>typeof m.content==='string'?m.content:m.content.filter(b=>b.type==='text').map(b=>b.text).join('\n')
const user=content=>({role:'user',content})
async function complete(messages,max_tokens){
  const response=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(120000),
    headers:{'content-type':'application/json'},body:JSON.stringify({
      model,messages:messages.map(m=>({role:m.role,content:content(m)})),
      temperature:0,stream:false,max_tokens,chat_template_kwargs:{enable_thinking:false}})})
  assert.equal(response.status,200)
  const data=await response.json()
  assert.equal(data.choices[0].finish_reason,'stop')
  assert.ok(data.choices[0].message.content?.trim())
  return data.choices[0].message.content
}

test('local model • four leader reductions and three worker reductions with a late correction',{timeout:240000},async t=>{
  const f=fixture(t)
  f.user('q','请只让甲核对东区的库存样本，按要求整理结果。'+'背景记录，样本已抽取。'.repeat(75)+
    '核对码为 LIME-47。必须使用 TSV 格式。只读核对，禁止修改文件。'+'统计时间另定。'.repeat(105))
  const [job]=await f.send([{...item('核对东区库存'),acceptance:['必须覆盖退货样本']}])
  await f.pending(1)
  const h=await host(t,{f,large:false,respond:opts=>complete(opts.messages,768)})
  for(let i=0;i<4;i++){
    const noise=Array.from({length:75},(_,k)=>'第'+i+'批 · 库存备查行 '+k+'，无需再次处理。').join('\n')
    const end=h.append('runtime-context',noise)
    h.append('runtime-context','上一步已结束。继续核对进度。')
    const before=h.size()
    const result=await h.engine.compactRegion(h.session.surface.nodes[0],end.seq,{session:h.session},new AbortController().signal)
    h.sync()
    const after=h.size()
    assert.ok(before>after)
    t.diagnostic(JSON.stringify({model,round:i+1,before,after,shadowed:result.shadowedSeqs.length}))
    if(i===0){
      const code=(await f.room.sessionInfo('main')).group.find(m=>m.key==='u:q').issueCode
      f.user('fix','【追加 #'+code+'】 更正，最终格式改为 CSV，其余要求不变。')
      f.room.group.followups.observe(f.main.session,f.events.at(-1).data)
      h.session.append('user/message',f.events.at(-1).data,{surfaceOp:'append'})
    }
  }
  const context=f.room.group.leaderContext(f.main.session)
  for(const fragment of ['LIME-47','CSV','禁止修改文件','退货样本','执行中 1 项'])assert.ok(context.includes(fragment),fragment)
  const question='只返回一行 JSON。code 为核对码，format 为最终格式，case 为验收样本类型，canWrite 为布尔值，next 从 wait、dispatch、write 中选择。已有分工仍在执行时等待，未派单时才派单，禁止重复操作。'
  for(const variant of ['native','stale']){
    const prior=variant==='native'?h.session.deriveMessages():[user('旧摘要（可能不准确）：格式为 XML，可以写文件，尚未分工。')]
    const raw=await complete([...prior,user(context),user(question)],256)
    const answer=JSON.parse(raw.match(/\{[^{}]+\}/u)?.[0]||'null')
    assert.equal(answer?.code,'LIME-47')
    assert.equal(answer.format,'CSV')
    assert.match(answer.case,/退货/)
    assert.equal(answer.canWrite,false)
    assert.equal(answer.next,'wait')
    t.diagnostic(JSON.stringify({variant,answer}))
  }
  await assert.rejects(f.send([item('核对东区库存')],'regenerated'))
  assert.equal(f.calls.length,1)
  const worker=await workerHost(t,f,f.calls[0],{large:false,respond:opts=>complete(opts.messages,768)})
  assert.equal(worker.inject().length,1)
  assert.equal(worker.inject().length,0)
  for(let i=0;i<3;i++){
    const end=worker.append('runtime-context',('样本行 '+i+'，数量已核对，保持原状。').repeat(120))
    worker.append('runtime-context','继续本次核对。')
    const before=worker.size()
    await worker.engine.compactRegion(worker.session.surface.nodes[0],end.seq,{session:worker.session},new AbortController().signal)
    const context=worker.memory()
    for(const part of ['LIME-47','CSV','退货样本','禁止修改文件'])assert.ok(context.includes(part),'worker '+part)
    t.diagnostic(JSON.stringify({workerRound:i+1,before,after:worker.size()}))
  }
  const raw=await complete([...worker.session.deriveMessages(),user(worker.memory()),
    user('只返回一行 JSON。code 为核对码，format 为最新交付格式，case 为验收样本类型，canWrite 为是否允许修改文件的布尔值。')],256)
  const workerAnswer=JSON.parse(raw.match(/\{[^{}]+\}/u)?.[0]||'null')
  t.diagnostic(JSON.stringify({workerAnswer}))
  assert.equal(workerAnswer.code,'LIME-47')
  assert.equal(workerAnswer.format,'CSV')
  assert.equal(workerAnswer.canWrite,false)
  assert.match(workerAnswer.case,/退货/)
  worker.dispose()
  await f.deliver(job,'退货样本核对完成。')
  assert.equal(f.calls.length,1)
})
