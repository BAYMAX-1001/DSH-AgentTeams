import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {teamRounds37} from '../frontend/chat/round-index.mjs'
import {fixture} from './dispatch-fixture.mjs'

const proposal='这一步能把退款金额也导出来吗？'
const params=({id,version,focus:{phase,revision,stamp}})=>({id,version,phase,revision,stamp})
async function reviewed(t,parallel=false){
  const f=fixture(t)
  const scope={session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId}
  const room=()=>f.room.sessionInfo(scope.session)
  const act=(op,body)=>f.room.group.workflow.act({...scope,op,confirmed:true,...body})
  const draft=await act('draft',{goal:'实现订单导出',tasks:[
    {id:'one',member:f.a,task:'核对订单字段',phase:'A',phaseTitle:'需求确认',after:[]},
    {id:'two',member:f.b,task:'开发订单导出',phase:'B',after:['one']},
    ...parallel?[{id:'three',member:f.a,task:'检查字体',phase:'C',after:[]}]:[]
  ]})
  const plan=async()=>(await room()).workflows.find(w=>w.id===draft.id)
  const move=async(op,body)=>act(op,{...params(await plan()),...body})
  await act('confirm',{...draft,stepwise:true})
  await f.pending(1)
  await f.deliver((await plan()).tasks[0],'确认导出订单号。')
  await move('acceptStep')
  const initial=await plan()
  const post=async(id,text,check)=>{
    f.user(id,text)
    const message=f.events.at(-1).data,group=f.room.group
    group.workflow.focus.observe(f.main.session,message)
    group.workflow.focus.observe(f.main.session,message)
    group.followups.observe(f.main.session,message)
    if(check)await check()
    await f.end('负责人解释，不是用户变更。')
  }
  return {f,scope,room,act,move,plan,post,initial}
}

test('progress questions with and without punctuation preserve sign-off, unrelated turns stay out',async t=>{
  const {f,post,move,plan,initial}=await reviewed(t)
  const questions=['这一步做到哪了','这一步做到哪了？','这一步做到哪了?','这一步做到哪了。','做到哪儿了',
    '目前进度怎么样','这一步现在进展如何','这一步执行完了吗','这一步为什么没有执行','现在完成了多少']
  for(const [i,text] of questions.entries())await post('progress'+i,text)
  for(const [i,text] of ['今天星期几','谢谢！','顺便问一下，知识库能否导入 PDF','另一个问题：订单能否导出退款金额？'].entries())
    await post('side'+i,text)
  const w=await plan()
  assert.deepEqual(w.turns.map(q=>q.source),questions.map((_,i)=>'u:progress'+i))
  assert.ok(w.turns.every(q=>q.discussion&&!q.proposal))
  assert.deepEqual(w.focus,initial.focus)
  await move('advanceStep',{target:'B'})
  await f.pending(2)
  assert.doesNotMatch(f.calls[1].prompt,/进度|做到哪|星期几|知识库|退款金额/)
})

test('a possible addition is optional, never calls a worker and expires on advance',async t=>{
  const {f,post,act,move,plan,initial}=await reviewed(t)
  await post('maybe',proposal,async()=>{
    assert.match(f.room.group.workflow.focus.hint('main',proposal,'u:maybe'),/当前计划保持原范围.*纳入本步/)
    await assert.rejects(f.send([{member:'乙',task:'提前开发'}]),/保持原范围/)
  })
  await post('also','这一步能不能把退款金额也导出来')
  await post('more','能否也导出退款金额？')
  await f.restart()
  const before=await plan()
  assert.ok(before.turns.length===3&&before.turns.every(q=>q.discussion&&q.proposal))
  assert.deepEqual(before.focus,initial.focus)
  assert.deepEqual(before.requirements.changes,[])
  await move('advanceStep',{target:'B'})
  await f.pending(2)
  assert.doesNotMatch(f.calls[1].prompt,/退款/)
  await assert.rejects(act('includeStepQuestion',{...params(before),source:'u:maybe'}))
  await assert.rejects(move('includeStepQuestion',{source:'u:maybe'}))
  assert.equal((await plan()).focus.phase,'B')
})

test('the exact native reply promotes its source once, then only dependent work receives the requirement',async t=>{
  const {f,post,scope,room,act,move,plan}=await reviewed(t,true)
  await post('maybe',proposal)
  await post('progress','这一步做到哪了')
  const data=await room(),w=await plan(),calls=[]
  const ui=readFileSync(new URL('../frontend/chat/requirements.js',import.meta.url),'utf8')
  const action=runInNewContext(ui+'\nquestionAction',{
    teamRounds37,h:(tag,props,...children)=>typeof tag==='function'?tag(props):children,box:(_cls,label)=>label,span:(_cls,text)=>text,
    useState:value=>[value,()=>{}],useRef:current=>({current}),btn:(text,click)=>({text,click}),refresh:async()=>{},
    api:async(name,body)=>{calls.push([name,body]);return act(body.op,body)}
  })
  const reply=(snapshot,key,source=key)=>action('main',snapshot,snapshot.group.find(m=>m.originKey==='u:'+key),
    snapshot.group.find(m=>m.key==='u:'+source))
  assert.equal(reply(data,'progress'),null)
  assert.equal(reply(data,'progress','maybe'),null)
  const [[label],hint,button]=reply(data,'maybe')
  assert.equal(label,'当前计划保持原范围')
  assert.match(hint,/重新验收/)
  assert.equal(button.text,'纳入本步')
  await button.click()
  assert.deepEqual(JSON.parse(JSON.stringify(calls)),[['groupWorkflow',{...scope,op:'includeStepQuestion',
    ...params(w),source:'u:maybe',confirmed:true}]])
  const after=await plan()
  assert.match(reply(await room(),'maybe'),/已纳入本步/)
  assert.equal(after.focus.accepted,false)
  assert.ok(after.focus.keys.includes('u:maybe'))
  assert.equal(after.focus.changes.length,1)
  assert.match(after.focus.changes[0].note,/退款金额/)
  assert.doesNotMatch(after.focus.changes[0].note,/负责人解释/)
  assert.deepEqual(after.focus.changeImpact.map(r=>r.state),['recheck','pending','unaffected'])
  await assert.rejects(act('includeStepQuestion',{...params(w),source:'u:maybe'}))
  await assert.rejects(move('includeStepQuestion',{source:'u:maybe'}))
  await assert.rejects(move('advanceStep',{target:'B'}))
  await f.restart()
  assert.equal((await plan()).focus.stamp,after.focus.stamp)
  assert.equal(f.calls.length,1)
  await move('acceptStep')
  await move('advanceStep',{target:'C'})
  await f.pending(2)
  assert.doesNotMatch(f.calls[1].prompt,/退款金额/)
  await f.deliver((await plan()).tasks[2],'字体已确认')
  await move('acceptStep')
  await move('advanceStep',{target:'B'})
  await f.pending(3)
  assert.match(f.calls[2].prompt,/用户已纳入本步的要求.*退款金额/)
  assert.doesNotMatch(f.calls[2].prompt,/负责人解释|做到哪了/)
})

test('the action rejects ordinary questions, stale views and withdrawn or edited proposals',async t=>{
  const {f,post,act,move,plan}=await reviewed(t)
  await post('progress','进度如何')
  await post('maybe',proposal)
  await post('removed','这一步能否导出手机号？')
  const old=params(await plan()),source='u:maybe'
  for(const changed of [{source:'u:progress'},{confirmed:false},{bindingId:'other'},{session:'other'},{stamp:'old'},{revision:0}])
    await assert.rejects(act('includeStepQuestion',{...old,source,...changed}))
  await move('pauseStep')
  await assert.rejects(move('includeStepQuestion',{source}))
  await move('followStep')
  await assert.rejects(act('includeStepQuestion',{...old,source}))
  for(const [key,op] of [[source,'edit'],['u:removed','delete']]){
    await f.room.group.mark({session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,
      key,op,text:'替换内容',confirmed:true,version:0})
    await assert.rejects(move('includeStepQuestion',{source:key}))
  }
  const w=await plan()
  assert.ok(w.focus.accepted)
  assert.deepEqual(w.requirements.changes,[])
  assert.ok(!w.turns.some(q=>q.proposal))
})

test('a linked change remains a reference and cannot outlive its public source',async t=>{
  const {f,scope,post,move,plan}=await reviewed(t)
  await post('maybe',proposal)
  await move('includeStepQuestion',{source:'u:maybe',note:'伪造的要求'})
  assert.doesNotMatch(f.db.get('SELECT detail FROM group_stage_changes').detail,/退款金额|伪造/)
  await move('acceptStep')
  await f.room.group.mark({...scope,op:'delete',key:'u:maybe',version:0,confirmed:true})
  const w=await plan()
  assert.equal(w.focus.accepted,false)
  assert.deepEqual(w.requirements.changes,[])
  assert.equal(f.room.group.workflow.focus.stage.prompt(w,'B'),'')
})

test('a claimed supplement for a separate active assignment never reopens the plan',async t=>{
  const {f,post,plan,initial}=await reviewed(t)
  await post('invoice','新问题：排查发票编号重复',async()=>{
    await f.send([{member:'甲',task:'排查发票编号重复'}])
  })
  await f.pending(2)
  await post('follow','补充要求：只核对发票编号')
  assert.equal(f.db.get("SELECT anchor FROM group_addenda WHERE source='u:follow'").anchor,'u:invoice')
  assert.deepEqual((await plan()).focus,initial.focus)
  assert.equal((await plan()).turns,undefined)
  await post('edit','这一步做到哪了，需求改成也导出订单金额')
  const w=await plan()
  assert.equal(w.focus.accepted,false)
  assert.deepEqual(w.turns.map(q=>q.source),['u:edit'])
})
