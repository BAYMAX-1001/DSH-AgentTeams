import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'

async function accepted(t){
  const f=fixture(t)
  const scope={session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId}
  const act=(op,fields={})=>f.room.group.workflow.act({...scope,op,confirmed:true,...fields})
  const view=async()=> (await f.room.sessionInfo('main')).workflows[0]
  const draft=await act('draft',{goal:'修复订单导出',tasks:[
    {id:'first',phase:'A',phaseTitle:'需求确认',task:'核对订单字段',member:f.a,after:[]},
    {id:'next',phase:'B',phaseTitle:'开发',task:'实现订单导出',member:f.b,after:['first']}]})
  await act('confirm',{...draft,stepwise:true})
  await f.pending(1)
  const plan=await view()
  await f.deliver(plan.tasks[0],'核对完成，包含订单号。')
  const move=async(op,p={})=>{
    const {id,version,focus:{phase,revision,stamp}}=await view()
    return act(op,{id,version,phase,revision,stamp,...p})
  }
  await move('acceptStep')
  const initial=(await view()).focus
  assert.ok(initial.accepted)
  const post=async(id,text,media=false)=>{
    f.user(id,text)
    const msg=f.events.at(-1).data
    if(media)msg.content.push({type:'file',name:'new.md'})
    const focus=f.room.group.workflow.focus
    focus.observe(f.main.session,msg)
    focus.observe(f.main.session,msg)
    await f.end('说明完毕。')
  }
  return {f,post,view,move,initial}
}

test('unrelated interruptions stay outside the reviewed phase, pure questions appear only in history',async t=>{
  const {f,post,view,move,initial}=await accepted(t)
  await post('side','顺便问一下，知识库可以导入 PDF 吗？')
  await post('explicit','新问题：订单有哪些字段？')
  await post('why','这一步为什么要核对订单号？')
  await f.restart()
  const w=await view()
  assert.deepEqual(w.turns.map(l=>[l.source,l.discussion]),[['u:why',true]])
  assert.equal(w.focus.stamp,initial.stamp)
  assert.equal(w.focus.accepted,true)
  assert.equal(w.focus.keys.includes('u:why'),false)
  await move('advanceStep',{target:'B'})
  await f.pending(2)
  assert.doesNotMatch(JSON.stringify(f.calls[1].prompt),/这一步为什么|知识库可以/)
})
test('questions about prior or possible execution do not authorize work or revoke acceptance',async t=>{
  const {f,post,view,initial}=await accepted(t)
  await post('status','这一步为什么没有执行？')
  assert.equal((await view()).focus.accepted,true)
  await post('act','这一步现在可以执行吗？')
  await post('maybe','能否增加退款字段？')
  const w=await view()
  assert.deepEqual(w.focus,initial)
  assert.deepEqual(w.turns.map(t=>[t.source,!!t.proposal]),[['u:status',false],['u:act',false],['u:maybe',true]])
  assert.equal(f.calls.length,1)
})
test('removing a display-only question does not revoke the accepted delivery',async t=>{
  const {post,view,move,initial}=await accepted(t)
  await post('extra','订单字段为什么这样定？')
  await move('unlinkTurn',{source:'u:extra'})
  const w=await view()
  assert.equal(w.focus.accepted,true)
  assert.equal(w.focus.stamp,initial.stamp)
  assert.equal(w.turns?.length||0,0)
})
test('an attached reference on a question preserves the accepted delivery',async t=>{
  const {post,view,initial}=await accepted(t)
  await post('ask','订单号是什么？',true)
  const w=await view()
  assert.deepEqual(w.focus,initial)
  assert.ok(w.turns[0].discussion&&!w.turns[0].proposal)
})
for(const [text,media] of [['需求改成也导出订单金额'],['请增加退款字段'],['这一步是什么？另外改掉导出格式'],['请按这份文件调整字段',true]]){
  test('scope or evidence changes still block advancement: '+text,async t=>{
    const {f,post,view,move}=await accepted(t)
    await post('change',text,media)
    assert.equal((await view()).focus.accepted,false)
    await assert.rejects(move('advanceStep',{target:'B'}))
    assert.equal(f.calls.length,1)
  })
}
