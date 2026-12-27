import assert from 'node:assert/strict'
import test from 'node:test'
import {fixture} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {listActivity} from '../plugin/session-activity.js'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const params=({id,version,focus:{phase,revision,stamp}})=>({id,version,phase,revision,stamp})
async function reviewed(t,generic=false){
  const f=fixture(t)
  const scope={session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true}
  const act=(op,p)=>f.room.group.workflow.act({...scope,op,...p})
  const draft=await act('draft',{goal:generic?'订单问题':'实现订单导出',tasks:[
    {id:'field',member:f.a,task:generic?'核对订单筛选':'核对订单字段',phase:'A',phaseTitle:generic?'需求确认':'字段确认',after:[]},
    {id:'dev',member:f.b,task:'开发订单导出',phase:'C',phaseTitle:'开发',after:['field']}
  ]})
  const read=async()=>(await f.room.sessionInfo('main')).workflows.find(w=>w.id===draft.id)
  const move=async(op,p)=>act(op,{...params(await read()),...p})
  const post=async(id,text,extra=[])=>{
    f.user(id,text,extra)
    const message=f.events.at(-1).data
    for(let i=0;i<2;i++)observeTeamInput(f.room.group,f.main.session,message)
    await f.end('已收到')
  }
  await act('confirm',{...draft,stepwise:true})
  await f.pending(1)
  await f.deliver((await read()).tasks[0],'确认导出订单号、金额、运力代码和收件人。')
  await move('acceptStep')
  return {f,scope,read,act,move,post,initial:await read()}
}


test('explicit edits, additions and a compound instruction reach the signed downstream request',async t=>{
  const {f,read,move,post,act}=await reviewed(t)
  for(const [i,[text,before,after]] of [
    ['导出的订单号统一叫交易号','订单号','交易号'],
    ['麻烦把交易号的表头改成编号','交易号','编号'],
    ['字段名称调整一下：编号 → 订单编号','编号','订单编号'],
    ['订单编号保留，另加一列支付渠道','新增列','支付渠道'],
    ['验收通过，开始开发，顺便把订单编号改叫流水号。','订单编号','流水号']
  ].entries()){
    await post('edit'+i,text)
    const w=await read(),last=w.focus.changes.at(-1)
    assert.deepEqual([last.before,last.after,last.impact],[before,after,['A','C']])
    assert.equal(w.focus.accepted,false)
    assert.equal(f.calls.length,1)
    await move('acceptStep')
  }
  const receipts=()=>move('materialImpact',{changeSeq:5})
  assert.deepEqual((await receipts()).items,[])
  await post('advance','刚确认完字段了，现在请直接开始下一步开发。')
  await f.pending(2)
  assert.match(f.calls[1].prompt,/支付渠道.*订单号改叫流水号/s)
  assert.doesNotMatch(f.calls[1].prompt,/交易号|表头改成编号|订单编号/)
  const w=await read(),record=await receipts()
  assert.match(w.requirements.changes.map(c=>c.note).reverse().join(' '),/统一叫交易号.*表头改成编号.*订单编号.*支付渠道.*改叫流水号/s)
  assert.equal(record.items.length,1)
  assert.equal(record.items[0].node,'dev')
  assert.equal(record.items[0].version,w.version)
  assert.ok(record.items[0].accepted)
  await assert.rejects(act('materialImpact',{...params(w),changeSeq:9}))
  const input=f.db.all('SELECT * FROM group_stage_inputs')
  assert.doesNotMatch(JSON.stringify(input),/交易号|流水号/)
  f.db.sql('UPDATE group_deliveries SET accepted=NULL WHERE run=?',f.calls[1].task.run)
  assert.deepEqual((await receipts()).items,[])
})

test('field evidence from the current delivery can require a choice even under a generic stage title',async t=>{
  const {post,read,move}=await reviewed(t,true)
  await post('ask','如果订单号改成交易号，工作量大吗？')
  assert.ok(!(await read()).turns?.some(t=>t.decision))
  await post('action','把这个字段改成交易号')
  const w=await read()
  assert.ok(w.turns.some(t=>t.decision&&t.source==='u:action'))
  await assert.rejects(move('advanceStep',{target:'C'}),/未确认/)
})

test('an unclear column holds only advancement, with an in-place keep action and no silent replay',async t=>{
  const {f,post,read,move,act}=await reviewed(t)
  await post('ask','把这个字段改成交易号')
  const w=await read()
  assert.ok(w.turns[0].decision)
  const badge=async()=>(await listActivity(f.room,['main'])).entries[0]
  assert.equal((await badge()).state,'decision')
  assert.ok(w.focus.accepted)
  await assert.rejects(move('advanceStep',{target:'C'}),/未确认/)
  await post('go','开始开发')
  const data=await f.room.sessionInfo('main'),after=await read()
  assert.match(after.focus.notice,/未确认/)
  assert.equal(after.focus.phase,'A')
  assert.ok(after.focus.accepted)
  const src=readFileSync(new URL('../frontend/chat/requirements.js',import.meta.url),'utf8')
  const render=runInNewContext(src+'\nIncludeStepQuestion',{
    h:(tag,props,...children)=>children,span:(_cls,text)=>text,useState:v=>[v,()=>{}],
    useRef:current=>({current}),btn:(text,click)=>({text,click}),refresh:async()=>{},
    api:async(_,body)=>act(body.op,body)
  })
  const choices=render({sid:'main',data,w:after,source:'u:ask',decision:true})
  assert.ok(choices.find(b=>b.text==='按新要求开发'))
  await choices.find(b=>b.text==='沿用已验收版本').click()
  assert.equal(f.calls.length,1)
  assert.ok((await read()).focus.accepted)
  assert.equal((await badge()).state,'advance')
  await assert.rejects(move('includeStepQuestion',{source:'u:ask',decision:'new'}))
  await move('advanceStep',{target:'C'})
  await f.pending(2)
  assert.doesNotMatch(f.calls[1].prompt,/交易号/)
})

test('new requirements revoke acceptance and protect a second independent decision across a restart',async t=>{
  const {f,post,read,move,act}=await reviewed(t)
  await post('a','这一列不要了')
  await post('b','把这个字段改成交易号')
  const stale={...params(await read()),source:'u:b',decision:'keep'}
  await move('includeStepQuestion',{source:'u:a',decision:'new'})
  assert.ok(!(await read()).focus.accepted)
  await assert.rejects(act('includeStepQuestion',stale))
  await assert.rejects(move('acceptStep'),/未确认/)
  await f.restart()
  await move('includeStepQuestion',{source:'u:b',decision:'keep'})
  await move('acceptStep')
  await post('advance','开始开发')
  await f.pending(2)
  assert.match(f.calls[1].prompt,/这一列不要了/)
  assert.doesNotMatch(f.calls[1].prompt,/交易号/)
  await assert.rejects(move('includeStepQuestion',{source:'u:a',decision:'new'}))
})

test('consultations, other scopes and quotes do not block a real transition',async t=>{
  const {f,post,read}=await reviewed(t)
  for(const [i,text] of [
    '如果订单号改成交易号，工作量大吗？','客户问：“把订单号换成交易号”会影响什么？',
    '另外一个项目的导出也要加一列客户编号，和这边无关。','库存报表增加一列商品编码。','这个字段改成交易号有何影响？'
  ].entries())await post('q'+i,text)
  const w=await read()
  assert.ok(w.focus.accepted)
  assert.ok(!w.turns?.some(q=>q.decision))
  await post('next','现在请直接开始下一步开发。')
  await f.pending(2)
  assert.doesNotMatch(f.calls[1].prompt,/交易号|客户编号|商品编码/)
})
