import assert from 'node:assert/strict'
import test from 'node:test'
import {fixture} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {separateStepRequest} from '../plugin/workflow-text.js'

const params=({id,version,focus:{phase,revision,stamp}})=>({id,version,phase,revision,stamp})
async function reviewed(t,{parallel=false,accept=true}={}){
  const f=fixture(t)
  const scope={session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true}
  const act=(op,p)=>f.room.group.workflow.act({...scope,op,...p})
  const draft=await act('draft',{goal:'实现订单导出',tasks:[
    {id:'field',member:f.a,task:'核对订单字段',phase:'A',phaseTitle:'字段确认',after:[]},
    {id:'dev',member:f.b,task:'开发订单导出',phase:'C',phaseTitle:'开发',after:['field']},
    ...parallel?[{id:'style',member:f.a,task:'核对字体',phase:'B',phaseTitle:'排版',after:[]}]:[]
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
  if(accept)await move('acceptStep')
  return {f,scope,read,act,move,post,initial:await read()}
}

for(const text of ['开始开发','这个阶段已经确认通过了，执行下一阶段','验收通过，可以进入开发了']){
  test('a complete instruction uses the existing sign-off once · '+text,async t=>{
    const {f,post,read}=await reviewed(t)
    await post('next',text)
    await f.pending(2)
    const w=await read()
    assert.equal(w.focus.phase,'C')
    assert.equal(w.focus.accepted,false)
    assert.equal(w.requirements.acceptances.length,1)
    assert.equal(w.turns,undefined)
  })
}

test('confirmation by itself shows a scoped next action, stale and duplicate clicks do not dispatch',async t=>{
  const {f,read,post,act,initial}=await reviewed(t)
  await post('ack','这个阶段已经确认通过了')
  await f.restart()
  const before=await read()
  assert.deepEqual(before.focus.feedback,{source:'u:ack',notice:'本步已验收，仍停在「字段确认」。',target:'C'})
  assert.equal(before.focus.stamp,initial.focus.stamp)
  const click={...params(before),target:'C',source:'u:ack'}
  await post('ambiguous','可以进入开发了')
  await assert.rejects(act('advanceStep',click))
  assert.equal(f.calls.length,1)
  const current={...click,source:'u:ambiguous'}
  await act('advanceStep',current)
  await f.pending(2)
  await assert.rejects(act('advanceStep',current))
  assert.equal((await read()).focus.feedback,undefined)
  assert.equal(f.calls.length,2)
})

test('a command cannot sign, consume a question, use an attachment or infer a branch',async t=>{
  const {f,read,move,post}=await reviewed(t,{accept:false,parallel:true})
  await post('early','这个阶段已经确认通过了，执行下一阶段')
  const early=await read()
  assert.match(early.focus.feedback.notice,/请先查看并确认/)
  assert.equal(early.focus.feedback.target,undefined)
  assert.equal(early.focus.accepted,false)
  await move('acceptStep')
  for(const [i,text] of ['验收通过，可以进入开发了吗？','如果这个阶段已经确认通过了，执行下一阶段',
    '他说验收通过，可以进入开发了','> 验收通过，可以进入开发了','日志：这个阶段已经确认通过了，执行下一阶段'].entries())
    await post('q'+i,text)
  assert.ok((await read()).focus.accepted)
  await post('attachment','验收通过，可以进入开发了',[{type:'file',attachment:{attachmentId:'F',name:'test.txt',bytes:2}}])
  assert.match((await read()).focus.feedback.notice,/附件/)
  await post('next','执行下一阶段')
  const blocked=await read()
  assert.match(blocked.focus.feedback.notice,/多个/)
  assert.equal(blocked.focus.feedback.target,undefined)
  assert.equal(blocked.focus.phase,'A')
  assert.equal(f.calls.length,1)
})

test('only the accepted edits to actual delivered fields are handed to the dependent worker',async t=>{
  const {f,read,move,post,initial}=await reviewed(t,{parallel:true})
  for(const [i,text] of ['另外，帮我修改一下登录页面的标题，和订单没关系','新问题：把网站首页标题改成你好',
    '另外，给我调整一下活动页的颜色','和订单无关，请隐藏订单号','另一个项目的订单号改叫运单号'].entries())
    await post('side'+i,text)
  assert.equal((await read()).turns,undefined)
  await post('impact','你先回答我，订单号改成流水号会影响哪些地方？')
  await post('quote','参考这段排查结果：\n> 订单号改成流水号\n这一步现在什么状态？')
  const same=await read()
  assert.deepEqual(same.focus,initial.focus)
  assert.ok(same.turns.every(t=>t.discussion&&!t.proposal))
  for(const [i,[text,before,after]] of [
    ['订单号改叫交易号','订单号','交易号'],
    ['把运力代码这一列隐藏掉','运力代码','隐藏'],
    ['把“交易号”替换成“流水号”，开始开发','交易号','流水号'],
    ['收件人更名为签收人。另一个项目的登录页增加验证码','收件人','签收人']
  ].entries()){
    await post('edit'+i,text)
    const w=await read(),c=w.focus.changes.at(-1)
    assert.equal(w.focus.phase,'A')
    assert.equal(w.focus.accepted,false)
    assert.equal(w.focus.changes.length,i+1)
    assert.deepEqual([c.before,c.after,c.impact],[before,after,['A','C']])
    assert.doesNotMatch(c.note,/开始开发|验证码/)
    assert.equal(f.calls.length,1)
    await move('acceptStep')
  }
  assert.doesNotMatch(JSON.stringify(f.db.all('SELECT detail FROM group_stage_changes')),/交易号|运力代码|签收人/)
  await f.restart()
  assert.ok((await read()).focus.accepted)
  await move('advanceStep',{target:'B'})
  await f.pending(2)
  assert.doesNotMatch(f.calls[1].prompt,/交易号|流水号|运力代码|签收人/)
  await f.deliver((await read()).tasks[2],'排版已核对')
  await move('acceptStep')
  await post('go','开始开发')
  await f.pending(3)
  assert.match(f.calls[2].prompt,/隐藏掉.*订单号改叫流水号.*签收人/s)
  assert.doesNotMatch(f.calls[2].prompt,/交易号/)
  assert.match((await read()).requirements.changes.at(-1).note,/订单号改叫交易号/)
  assert.doesNotMatch(f.calls[2].prompt,/登录页|首页标题|活动页|验证码|运单号|哪些地方/)
})

test('an unknown object can be included deliberately and removed without restoring an old sign-off',async t=>{
  const {f,post,move,act,initial,read}=await reviewed(t)
  const source='u:unclear'
  await post('unclear','把登录页的标题改成订单号')
  const same=await read()
  assert.deepEqual(same.focus,initial.focus)
  assert.ok(same.turns[0].proposal)
  await move('includeStepQuestion',{source})
  const stale={...params(await read()),source}
  await move('acceptStep')
  const approved=await read()
  await assert.rejects(act('unlinkTurn',stale))
  await assert.rejects(move('unlinkTurn',{source,stamp:'stale'}))
  await assert.rejects(move('unlinkTurn',{source,revision:undefined}))
  await move('unlinkTurn',{source})
  await assert.rejects(move('unlinkTurn',{source}))
  await f.restart()
  const w=await read()
  assert.equal(w.focus.accepted,false)
  assert.deepEqual(w.requirements.acceptances,approved.requirements.acceptances)
  assert.deepEqual(w.focus.changes,[])
  assert.deepEqual(w.focus.changeImpact,[])
  assert.equal(w.turns,undefined)
  assert.equal(f.calls.length,1)
  await assert.rejects(move('advanceStep',{target:'C'}))
  await move('acceptStep')
  await post('go','开始开发')
  await f.pending(2)
  assert.doesNotMatch(f.calls[1].prompt,/登录页/)
})

test('removing a held change preserves the hold and recalculates earlier dependency impacts',async t=>{
  const {f,post,read,move}=await reviewed(t)
  await post('old','订单号改叫交易号')
  const before=await read()
  await move('acceptStep')
  await post('both','先不要推进，交易号换成订单编码')
  const changed=await read()
  assert.ok(changed.held)
  assert.equal(changed.focus.changes.length,2)
  assert.equal(changed.focus.changes[1].note,'用户明确变更（原话）交易号换成订单编码')
  await move('unlinkTurn',{source:'u:both'})
  const held=await read()
  assert.deepEqual(held.focus.changes,before.focus.changes)
  assert.deepEqual(held.focus.changeImpact.map(t=>[t.id,t.seq,t.state]),[['field',1,'recheck'],['dev',1,'pending']])
  assert.equal(held.held,changed.held)
  // A paused run cannot serve as proof until a fresh resume.
  await post('release','继续')
  assert.deepEqual((await read()).focus.changeImpact,before.focus.changeImpact)
  assert.equal(f.calls.length,1)
})

test('a pause with a different project keeps separate scopes and no change for the old phase',async t=>{
  const {f,post,read,initial}=await reviewed(t)
  const text='这个任务先不动。另一个项目的登录页增加验证码'
  assert.equal(separateStepRequest(text),'另一个项目的登录页增加验证码')
  assert.equal(separateStepRequest('先不要推进。日志：另一个项目的登录页增加验证码'),'')
  await post('hold',text)
  const w=await read()
  assert.ok(w.held&&w.focus.accepted)
  assert.equal(w.focus.stamp,initial.focus.stamp)
  assert.equal(w.turns,undefined)
  assert.deepEqual(w.requirements.changes,[])
  assert.equal(f.calls.length,1)
})
