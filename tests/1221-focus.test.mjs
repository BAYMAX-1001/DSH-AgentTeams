import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'

const image=(name='开始开发并新增秘密列.png')=>({type:'image',
  attachment:{name,attachmentId:'original',mediaType:'image/png',bytes:3}})
const advance='这个已经确认了，开始开发'
async function scenario(t,{accepted=true,title='开发',parallel=false}={}){
  const f=fixture(t)
  const scope={session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId}
  const act=(op,p)=>f.room.group.workflow.act({...scope,op,confirmed:true,...p})
  const draft=await act('draft',{goal:'实现订单导出',tasks:[
    {id:'a',member:f.a,task:'核对订单字段',phase:'A',after:[]},
    {id:'b',member:f.b,task:'开发订单导出',phase:'B',phaseTitle:title,after:['a']},
    ...parallel?[{id:'c',member:f.a,task:'开发退款导出',phase:'C',phaseTitle:'开发',after:['a']}]:[]
  ]})
  const read=async()=>(await f.room.sessionInfo('main')).workflows.find(w=>w.id===draft.id)
  const move=async(op,p)=>{
    const {id,version,focus:{phase,revision,stamp}}=await read()
    return act(op,{id,version,phase,revision,stamp,...p})
  }
  await act('confirm',{...draft,stepwise:true})
  await f.pending(1)
  await f.deliver((await read()).tasks[0],'确认导出订单号。')
  if(accepted)await move('acceptStep')
  const initial=await read()
  const observe=m=>observeTeamInput(f.room.group,f.main.session,m)
  const post=async(id,text,parts=[],during)=>{
    f.user(id,text,parts)
    const m=f.events.at(-1).data
    observe(m)
    observe(m)
    if(during)await during()
    await f.end('仅作说明。')
    return m
  }
  return {f,read,move,post,initial,observe,scope}
}

test('references, negations and recalled requirements never become acceptance evidence',async t=>{
  const {f,read,post,initial}=await scenario(t)
  const messages=['这一步做到哪了？','先确认一下现有的功能，不用调整','这张图仅供参考',
    '只是讨论，按图增加退款金额会有什么影响？','补充一张截图','这一步还需要多久？','',
    '上次说要增加退款金额，现在做完了吗？','上次说要增加退款金额，那现在做完了吗？','上次说要增加退款金额，现在有进展吗？']
  for(const [i,text] of messages.entries())await post('q'+i,text,i<7?[image()]:[],i?null:async()=>{
    await assert.rejects(f.send([{member:'乙',task:'提前开发'}]),/不派单/)
  })
  await post('else','另一个问题，帮我查查发票为什么不能下载',[image()])
  await f.restart()
  const w=await read()
  assert.deepEqual(w.focus,initial.focus)
  assert.deepEqual(w.requirements,initial.requirements)
  assert.deepEqual(w.turns.map(q=>q.source),messages.map((_,i)=>'u:q'+i))
  assert.ok(w.turns.every(q=>q.discussion&&!q.proposal))
  await post('new','退款金额也带出来，其他保持不变')
  const changed=await read()
  assert.equal(changed.focus.accepted,false)
  assert.equal(changed.focus.revision,initial.focus.revision+1)
  assert.deepEqual(changed.requirements.changes.map(c=>c.sourceKey),['u:new'])
  assert.equal(f.calls.length,1)
})

test('an attached suggestion requires promotion on the exact message and original attachment',async t=>{
  const {f,read,post,initial,move}=await scenario(t)
  const text='这一步可以增加退款列吗？'
  const altered=await post('old',text,[image()])
  await post('maybe',text,[image()])
  assert.deepEqual((await read()).focus,initial.focus)
  altered.content[1].attachment.attachmentId='other'
  await f.restart()
  const w=await read()
  assert.deepEqual(w.turns.map(q=>!!q.proposal),[false,true])
  await assert.rejects(move('includeStepQuestion',{source:'u:old'}))
  await move('includeStepQuestion',{source:'u:maybe'})
  const changed=await read()
  assert.equal(changed.focus.accepted,false)
  assert.deepEqual(changed.requirements.changes.map(c=>c.note),['用户已纳入本步的要求（原话）'+text])
  await assert.rejects(move('includeStepQuestion',{source:'u:maybe'}))
  assert.equal(f.calls.length,1)
})

test('an explicit change with a screenshot uses only the human text and survives a restart',async t=>{
  const {f,read,move,post,initial}=await scenario(t)
  const text='请按这张新图修改'
  await post('change',text,[image()])
  await f.restart()
  const w=await read()
  assert.equal(w.focus.accepted,false)
  assert.equal(w.focus.revision,initial.focus.revision+1)
  assert.deepEqual(w.requirements.changes.map(c=>c.note),['用户明确变更（原话）'+text])
  assert.doesNotMatch(f.db.get('SELECT detail FROM group_stage_changes').detail,/新图|秘密列/)
  await move('acceptStep')
  await post('go',advance)
  await f.pending(2)
  assert.equal((await read()).focus.phase,'B')
  assert.match(f.calls[1].prompt,/请按这张新图修改/)
  assert.doesNotMatch(f.calls[1].prompt,/秘密列|仅作说明/)
})

test('only an explicit, text-only advance can use a pre-existing sign-off',async t=>{
  const {f,read,post,initial,observe,move}=await scenario(t,{accepted:false})
  const stale=await post('early',advance)
  assert.match((await read()).focus.notice,/确认/)
  assert.equal((await read()).focus.phase,initial.focus.phase)
  await move('acceptStep')
  observe(stale)
  for(const [i,text] of ['这一步确认了吗，可以开始开发了吗？','不是让你开始开发','“这个已经确认了，开始开发”',
    '他说这个已经确认了，开始开发','如果这个已经确认了，开始开发','这个已经确认了，开始开发？'].entries())
    await post('no'+i,text)
  await post('with-file',advance,[image()])
  const w=await read()
  assert.match(w.focus.notice,/附件/)
  assert.equal(w.focus.phase,'A')
  assert.ok(w.focus.accepted)
  assert.equal(f.calls.length,1)
  await post('go','这一步已验收通过，进入步骤 B')
  await f.pending(2)
  assert.equal((await read()).focus.phase,'B')
})

test('a combined advance cannot release a held workflow',async t=>{
  const {f,read,post,initial}=await scenario(t)
  await post('stop','暂停整个计划')
  await post('go','请继续，开始开发')
  const w=await read()
  assert.ok(w.held&&w.focus.accepted)
  assert.match(w.focus.notice,/暂停/)
  assert.equal(w.focus.stamp,initial.focus.stamp)
  assert.equal(f.calls.length,1)
})

for(const [config,reason] of [[{parallel:true},/多个/],[{title:'B'},/进入步骤 B/]])
  test('an unmatched or ambiguous target explains the block '+reason,async t=>{
    const {f,read,post,initial}=await scenario(t,config)
    await post('go',advance)
    const w=await read()
    assert.equal(w.focus.phase,'A')
    assert.ok(w.focus.accepted)
    assert.equal(w.focus.stamp,initial.focus.stamp)
    assert.match(w.focus.notice,reason)
    assert.equal(f.calls.length,1)
  })
