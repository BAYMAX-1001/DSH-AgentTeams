import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {affectedPhases} from '../plugin/workflow-stage.js'

const task=(phase,member,task,after=[])=>({id:phase.toLowerCase(),phase,member,task,after})
const params=({id,version,focus:{phase,revision,stamp}})=>({id,version,phase,revision,stamp})
async function reviewed(t,parallel=false){
  const f=fixture(t)
  const scope={session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId}
  const act=(op,body)=>f.room.group.workflow.act({...scope,op,confirmed:true,...body})
  const draft=await act('draft',{goal:'实现订单导出',tasks:[
    task('A',f.a,'核对订单字段'),
    ...parallel?[task('B',f.b,'核查字体')]:[],
    {...task('C',f.b,'开发订单导出',['a']),phaseTitle:'开发'},
    ...parallel?[task('D',f.a,'验收导出表',['b','c'])]:[]
  ]})
  const read=async()=>(await f.room.sessionInfo('main')).workflows.find(w=>w.id===draft.id)
  const move=async(op,body)=>act(op,{...params(await read()),...body})
  await act('confirm',{...draft,stepwise:true})
  await f.pending(1)
  await f.deliver((await read()).tasks[0],'确认导出订单号。')
  await move('acceptStep')
  const initial=await read()
  const observe=message=>observeTeamInput(f.room.group,f.main.session,message)
  const post=async(id,text,check)=>{
    f.user(id,text)
    const msg=f.events.at(-1).data
    observe(msg)
    observe(msg)
    if(check)await check()
    await f.end('仅作解释，不是用户变更。')
    return msg
  }
  return {f,read,move,act,post,observe,initial,scope}
}

test('stage questions are read-only across punctuation, quotes and interruptions',async t=>{
  const {f,read,post,initial}=await reviewed(t)
  const questions=['这一步现在卡在哪儿了','这一步现在卡在哪儿了？','这一步什么时候可以交付','这一步还剩多少工作量',
    '现在什么进度了','你那边现在进展得怎么样了','这一步做完了吗？还要多久？','这一步做完了吗，还要多久',
    '现在卡在哪','材料发我看下','还有什么问题，什么时候完成？','帮我看一下目前的进度','先说说现在的情况',
    '这一步有什么风险','我就问问，不用改，可以支持退款吗？','看起来如何','把上一轮结果发我',
    '这一步“再加地区列”是什么意思？','先说说修改进展','这一步为什么没有执行？\n可以开始开发吗？',
    '这一步请分析一下「先暂停」这句话','> 再加地区列\n这一步有什么风险','开始开发？']
  for(const [i,text] of questions.entries())await post('q'+i,text,i?null:async()=>{
    await assert.rejects(f.send([{member:'乙',task:'重复开发'}]),/不派单/)
  })
  for(const [i,text] of ['另外帮忙查一下天气','我想问下另外一件事','新问题：订单字段怎么改',
    '顺便问一下，知识库能否导入 PDF','今天星期几','谢谢','分析一下「先暂停」这句话','【追加 #123】改成红色'].entries())await post('side'+i,text)
  await f.restart()
  const w=await read()
  assert.deepEqual(w.focus,initial.focus)
  assert.deepEqual(w.requirements,initial.requirements)
  assert.deepEqual(w.turns.map(q=>q.source),questions.map((_,i)=>'u:q'+i))
  assert.ok(w.turns.every(q=>q.discussion&&!q.proposal&&q.executionRound===1))
  assert.equal(f.calls.length,1)
})

test('a proposal expires on revision even if the workflow returns to the same phase',async t=>{
  const {f,read,post,move,initial}=await reviewed(t)
  for(const [i,text] of ['退款金额能否增加到这一步？','这一步能否增加退款金额','这一步能把退款金额也导出来吗？',
    '能不能增加地区列','建议再加地区列','再加一列？'].entries())await post('q'+i,text)
  const before=await read()
  assert.ok(before.turns.length===6&&before.turns.every(q=>q.proposal&&q.discussion))
  assert.deepEqual(before.focus,initial.focus)
  await move('advanceStep',{target:'C'})
  await f.pending(2)
  await f.deliver((await read()).tasks[1],'已导出订单号')
  await move('acceptStep')
  await move('backStep',{target:'A'})
  await f.restart()
  const after=await read()
  assert.equal(after.focus.phase,'A')
  assert.equal(after.focus.accepted,false)
  assert.ok(!after.turns.some(q=>q.proposal))
  await assert.rejects(move('includeStepQuestion',{source:'u:q0'}))
  assert.deepEqual(after.requirements.acceptances.map(r=>r.phase),['C','A'])
  assert.deepEqual(after.requirements.acceptances.at(-1),initial.requirements.acceptances[0])
  assert.equal(f.calls.length,2)
})

test('a change preserves its original approval and affects the correct fork only once',async t=>{
  const {f,read,post,move,act,initial,scope}=await reviewed(t,true)
  await post('maybe','这一步能否增加退款金额？')
  await post('change','还有什么问题？再加地区列')
  const w=await read()
  assert.equal(w.focus.accepted,false)
  assert.equal(w.focus.revision,initial.focus.revision+1)
  assert.equal(w.focus.changes.length,1)
  const [change]=w.focus.changes
  assert.equal(change.sourceKind,'request')
  assert.equal(change.sourceKey,'u:change')
  assert.equal(change.baseRevision,initial.focus.revision)
  assert.equal(change.baseVersion,initial.version)
  assert.deepEqual(change.impact,['A','C','D'])
  assert.deepEqual(w.focus.changeImpact.map(row=>row.state),['recheck','unaffected','pending','pending'])
  assert.deepEqual(w.requirements.acceptances[0].runs,[initial.tasks[0].run])
  assert.deepEqual(w.requirements.acceptances,initial.requirements.acceptances)
  assert.doesNotMatch(f.db.get('SELECT detail FROM group_stage_changes').detail,/地区列|仅作解释/)
  await assert.rejects(act('acceptStep',params(initial)))
  await assert.rejects(act('advanceStep',{...params(initial),target:'C'}))
  await assert.rejects(move('includeStepQuestion',{source:'u:maybe'}))
  await move('acceptStep')
  const accepted=await read()
  assert.equal(accepted.requirements.acceptances.length,2)
  await f.restart()
  assert.deepEqual((await read()).requirements,accepted.requirements)
  await f.room.group.mark({...scope,op:'edit',key:'u:change',confirmed:true,version:0,text:'换成其他字段'})
  const withdrawn=await read()
  assert.equal(withdrawn.focus.accepted,false)
  assert.deepEqual(withdrawn.requirements.changes,[])
  assert.equal(f.room.group.workflow.focus.stage.prompt(withdrawn,'C'),'')
  assert.equal(f.calls.length,1)
})

test('dependency impact crosses removed and added edges without reopening the independent sibling',async t=>{
  const {f,read,move,post,act,initial}=await reviewed(t,true)
  await post('change','再加地区列')
  const before=await read()
  const replacement=[task('B','乙','核查字体'),task('C','乙','开发订单导出',['b']),
    task('D','甲','验收导出表',['b']),task('E','甲','检查地区列',['c'])]
  f.ctx.llm={stream:async function*(){
    yield {type:'text-delta',text:JSON.stringify({summary:'调整依赖',tasks:replacement})}
    yield {type:'finish',reason:{kind:'stop'}}
  }}
  const proposal=await move('suggest',{feedback:'调整后续依赖'})
  assert.deepEqual((await read()).focus,before.focus)
  await act('applyRevision',{...proposal,draftOnly:false})
  const after=await read()
  assert.deepEqual(after.focus.changes[0].impact,['A','C','D','E'])
  assert.deepEqual(after.focus.changeImpact.map(row=>row.state),['recheck','unaffected','pending','pending','pending'])
  assert.deepEqual(after.requirements.acceptances,initial.requirements.acceptances)
  const stage=f.room.group.workflow.focus.stage
  assert.equal(stage.prompt(after,'B'),'')
  for(const id of ['C','D','E'])assert.match(stage.prompt(after,id),/再加地区列/)
  await assert.rejects(act('acceptStep',params(before)))
  assert.equal(f.calls.length,1)
  // The removed intermediate node must still connect its old downstream.
  const deleted=after.tasks.filter(t=>t.phase!=='C').map(t=>({...t,after:[]}))
  assert.deepEqual(affectedPhases(deleted,'A',initial.tasks).map(p=>p.id),['A','D'])
})

test('late, forged or duplicate advance messages cannot borrow a later sign-off',async t=>{
  const {f,read,post,observe,move,initial}=await reviewed(t)
  f.user('late','开始开发')
  const late=f.events.at(-1).data
  await f.end('旧轮次')
  observe(late)
  assert.deepEqual((await read()).focus,initial.focus)
  f.user('read','现在进度呢')
  const real=f.events.at(-1).data
  observe({...real,content:[{type:'text',text:'开始开发'}]})
  observe(real)
  await f.end('只读')
  await post('change','再加地区列')
  const rejected=await post('early','开始开发')
  await move('acceptStep')
  observe(rejected)
  observe(late)
  assert.equal((await read()).focus.phase,'A')
  assert.equal(f.calls.length,1)
  await post('go','开始开发')
  await f.pending(2)
  assert.equal((await read()).focus.phase,'C')
  assert.match(f.calls[1].prompt,/再加地区列/)
  assert.doesNotMatch(f.calls[1].prompt,/现在进度呢|仅作解释/)
})

test('chat controls invalidate old buttons but never create a change or delete sign-off',async t=>{
  const {f,read,post,act,initial}=await reviewed(t)
  await post('hold','暂停整个计划')
  const paused=await read()
  assert.ok(paused.held)
  assert.equal(paused.focus.ready,false)
  assert.equal(paused.focus.stamp,initial.focus.stamp)
  await post('blocked','开始开发')
  assert.equal((await read()).focus.phase,'A')
  await post('release','继续')
  const resumed=await read()
  assert.equal(resumed.held,'')
  assert.ok(resumed.focus.accepted)
  assert.deepEqual(resumed.requirements,initial.requirements)
  assert.equal(resumed.turns,undefined)
  await assert.rejects(act('advanceStep',{...params(initial),target:'C'}))
  assert.equal(f.calls.length,1)
})

test('two plans with the same goal never share a generic change or advance command',async t=>{
  const {f,post,read,act,initial}=await reviewed(t)
  const other=await act('draft',{goal:initial.goal,tasks:[task('A',f.a,'核对订单字段')]})
  await act('confirm',other)
  await f.pending(2)
  await post('change','再加地区列')
  await post('go','开始开发')
  const w=await read()
  assert.deepEqual(w.requirements,initial.requirements)
  assert.equal(w.focus.phase,'A')
  assert.equal(w.turns,undefined)
  assert.match(w.focus.notice,/其他计划/)
  assert.equal(f.calls.length,2)
})

test('a new execution round pins each question to its original run and protects old acceptance',async t=>{
  const {f,read,move,post,act,initial}=await reviewed(t)
  await post('first','现在进度呢')
  const preview=await move('previewRerun',{run:initial.tasks[0].run,includeSource:true})
  await act('rerun',preview)
  await f.pending(2)
  const next=await read()
  assert.equal(next.focus.accepted,false)
  await f.deliver(next.tasks[0],'核对订单字段第二版')
  await post('second','现在进度呢')
  await f.restart()
  const after=await read()
  assert.deepEqual(after.turns.map(q=>[q.source,q.executionRound]),[['u:first',1],['u:second',2]])
  assert.ok(after.turns[0].position<after.turns[1].position)
  const history=await move('history')
  assert.deepEqual(history.rounds.map(frame=>frame.tasks[0].run),[next.tasks[0].run,initial.tasks[0].run])
  assert.deepEqual((await read()).focus,after.focus)
  assert.deepEqual(after.requirements.acceptances,initial.requirements.acceptances)
  await assert.rejects(act('acceptStep',params(initial)))
  assert.equal(f.calls.length,2)
})
