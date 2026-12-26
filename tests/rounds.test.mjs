import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {repositoryBinding} from '../plugin/repository-binding.js'
import {projectContext} from '../plugin/project-context.js'
import {sessionActivity} from '../plugin/session-activity.js'
import {fixture} from './dispatch-fixture.mjs'

const action=(id,member,phase='A',after=[])=>({id,task:'核查 '+id,member,phase,after})
test('plan progress follows verification gates, returns without replay and ends only on explicit archive',async t=>{
  const {f,plan,act,change,start,finish,focus,accept}=followScenario(t)
  const policy=()=>f.room.group.workflow.policy('main',f.room.workspace.route('main').bindingId,f.db.snapshot(f.team))
  const mode=progress=>act('progressMode',{progress,version:policy().version})
  const state=()=>sessionActivity(f.room,['main']).entries[0]
  const move=async(op,target,snapshot)=>{
    const {phase,revision,stamp}=snapshot||await focus()
    return change(op,{target,phase,revision,stamp})
  }
  await mode('plan')
  assert.equal(policy().progress,'plan')
  await start([action('one',f.a),action('two',f.b,'B',['one'])])
  assert.equal((await focus()).phase,'A')
  await assert.rejects(mode('qa'))
  await finish(['one'])
  assert.equal(plan().tasks[1].run,undefined)
  assert.equal(state().state,'review')
  assert.equal(state().step,'1/2')
  const first=await focus()
  await assert.rejects(move('advanceStep','B'))
  await accept(first)
  assert.equal(state().state,'advance')
  await assert.rejects(move('finishStep'))
  await move('advanceStep','B')
  await assert.rejects(move('advanceStep','B',first))
  await assert.rejects(move('backStep','A'))
  await finish(['two'])
  assert.equal(state().step,'2/2')
  assert.equal(state().state,'review')
  const runs=plan().tasks.map(t=>t.run)
  await move('backStep','A')
  assert.equal(state().step,'1/2')
  assert.equal(state().state,'review')
  await accept(await focus())
  assert.equal(state().state,'advance')
  await move('advanceStep','B')
  assert.deepEqual(plan().tasks.map(t=>t.run),runs)
  assert.equal(state().state,'review')
  await accept(await focus())
  assert.equal(state().state,'archive')
  await move('finishStep')
  assert.equal(state().state,'done')
  await mode('qa')
  assert.equal(policy().progress,'qa')
  await assert.rejects(act('draft',{goal:'新计划',tasks:[action('three',f.a)]}),/问答轮次/)
})

function scenario(t){
  const f=fixture(t)
  const workflow=()=>f.room.group.workflow
  const keys={session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId}
  const plan=()=>workflow().list('main',f.team)[0]
  const act=(op,params={})=>workflow().act({...keys,op,confirmed:true,...params})
  const change=(op,params)=>act(op,{id:plan().id,version:plan().version,...params})
  const history=(phase='A')=>change('history',{phase})
  const start=async tasks=>act('confirm',await act('draft',{goal:'模拟用户验收',tasks}))
  const finish=async ids=>{
    for(const id of ids){
      const task=plan().tasks.find(t=>t.id===id)
      assert.ok(task.run,'未执行 '+id)
      await f.deliver(task,'执行完成 '+id)
    }
  }
  return {f,plan,start,act,change,history,finish}
}

function followScenario(t){
  const s=scenario(t),{f,change}=s
  const view=async()=>{
    const data={kind:'team',active:true,canPost:true,sessionId:'main',bindingId:f.room.workspace.route('main').bindingId,team:f.team,projects:[]}
    await f.room.group.decorate(data)
    return data.workflows[0]
  }
  // This fixture installs the group tools without the global user/message hook.
  const observe=m=>f.room.group.workflow.focus.observe(f.ctx.sessions.get('main'),m)
  const post=async(id,text,reply='已记录')=>{
    f.user(id,text)
    const message=f.events.at(-1).data
    observe(message)
    await f.end(reply)
    return message
  }
  const focus=async()=>(await view()).focus
  const accept=({phase,revision,stamp})=>change('acceptStep',{phase,revision,stamp})
  const links=async()=>(await view()).turns?.map(t=>[t.phase,t.source])||[]
  return {...s,view,observe,post,focus,accept,links}
}

test('continuous follow-up requires a fresh acceptance and an explicit command for each phase through archive',async t=>{
  const {f,plan,finish,change,history,view,observe,post,focus,accept,links}=followScenario(t)
  f.user('goal','请按阶段实现导出')
  const result=await f.call('group_plan',{op:'draft',goal:'导出记录',tasks:[
    {...action('analyse','甲'),phaseTitle:'需求确认'},
    {...action('develop','乙','B',['analyse']),phaseTitle:'开发'},
    {...action('verify','甲','C',['develop']),phaseTitle:'测试'}
  ]})
  assert.ok(result.automatic&&result.stepwise)
  observe(f.events.at(-1).data)
  await f.end('已按阶段开始核对')
  assert.equal(plan().anchor,'u:goal')
  const initial=await focus()
  assert.equal(initial.phase,'A')
  assert.equal(initial.ready,false)
  await assert.rejects(accept(initial))
  await finish(['analyse'])
  assert.equal(plan().tasks[1].run,undefined)
  f.user('early','开始开发')
  observe(f.events.at(-1).data)
  await assert.rejects(f.send([{member:'乙',task:'重复派发开发'}]),/确认/)
  await f.end('尚未确认')
  assert.match((await focus()).notice,/确认/)
  assert.equal(f.calls.length,1)
  const first=await post('scope','只导出已选记录','已核对导出范围')
  observe(first)
  const before=await focus()
  await post('format','改为 CSV 文件','已核对格式')
  const review=await focus()
  assert.ok(review.ready&&!review.accepted)
  assert.ok(review.keys.includes('u:scope')&&review.keys.includes('u:format'))
  assert.equal(review.keys.filter(k=>k.startsWith('a:')).length,2)
  assert.deepEqual(review.next.map(n=>n.id),['B'])
  await assert.rejects(accept(before))
  await assert.rejects(accept({...review,stamp:before.stamp}))
  await assert.rejects(change('followStep',{phase:'B',revision:review.revision}))
  await accept(review)
  assert.equal((await focus()).accepted,true)
  await post('unrelated','新问题：下周天气')
  assert.equal((await focus()).accepted,true)
  await post('skip','开始测试')
  assert.equal((await focus()).phase,'A')
  assert.equal(f.calls.length,1)
  await post('extra','还要导出表头')
  assert.equal((await focus()).accepted,false)
  await post('stale','开始开发')
  assert.equal(f.calls.length,1)
  await accept(await focus())
  await f.restart()
  assert.equal((await focus()).accepted,true)
  assert.equal(f.calls.length,1)
  const develop=await post('develop','开始开发')
  observe(develop)
  await f.pending(2)
  assert.equal((await focus()).phase,'B')
  assert.equal((await focus()).accepted,false)
  assert.match(f.calls[1].prompt,/只导出已选记录.*改为 CSV 文件.*还要导出表头/s)
  assert.doesNotMatch(f.calls[1].prompt,/下周天气/)
  assert.doesNotMatch(f.room.group.workflow.prompt(plan().tasks[1].run,false),/只导出已选记录/)
  await finish(['develop'])
  await post('dev-note','补充字段说明')
  await post('test-early','开始测试')
  assert.equal(f.calls.length,2)
  await accept(await focus())
  assert.equal(f.calls.length,2)
  await post('test','开始测试')
  await f.pending(3)
  assert.equal((await focus()).phase,'C')
  assert.match(f.calls[2].prompt,/补充字段说明/)
  await finish(['verify'])
  assert.equal(plan().state,'done')
  await post('archive-early','进行归档')
  assert.equal((await focus()).following,true)
  await post('test-note','补充测试结论')
  await accept(await focus())
  await post('archive','进行归档')
  assert.equal((await focus()).following,false)
  assert.match((await focus()).notice,/已归档/)
  await assert.rejects(change('followStep',{phase:'C',revision:(await focus()).revision}))
  await assert.rejects(change('pauseStep',{phase:'C',revision:(await focus()).revision}),/归档/)
  await assert.rejects(change('unlinkTurn',{phase:'C',source:'u:test-note'}),/归档/)
  await post('after','另查一个问题')
  assert.deepEqual(await links(),[['A','u:scope'],['A','u:format'],['A','u:extra'],['B','u:dev-note'],['C','u:test-note']])
  assert.deepEqual((await view()).phaseTimes.map(t=>[t.phase,t.round]),[['A',1],['B',1],['C',1]])
  assert.equal((await history()).rounds.length,1)
  assert.equal(f.calls.length,3)
})

for(const stopped of [true,false])test((stopped?'stopped':'failed')+' attempts survive restart and cannot release the next phase',async t=>{
  const {f,plan,act,focus,accept,post,history}=followScenario(t)
  const draft=await act('draft',{goal:'核对范围',tasks:[action('inspect',f.a),action('code',f.b,'B',['inspect'])]})
  await act('confirm',{...draft,stepwise:true})
  const [job]=plan().tasks
  if(stopped){
    await f.act(job,'stop')
    await f.wait(job)
  }else await f.deliver(job,new Error('模拟执行失败'))
  const status=plan().tasks[0].status
  assert.equal(status,stopped?'interrupted':'blocked')
  await f.restart()
  const review=await focus()
  assert.equal(review.ready,false)
  await assert.rejects(accept(review))
  await post('retry','进入步骤 B')
  assert.equal((await focus()).phase,'A')
  const [original]=(await history()).rounds[0].tasks
  assert.deepEqual([original.run,original.status],[job.run,status])
  assert.equal(plan().tasks[1].run,undefined)
  assert.equal(f.calls.length,1)
})

test('workers in a plan delegated during clarification hold the original phase until they finish',async t=>{
  const {f,act,plan,finish,observe}=followScenario(t)
  const draft=await act('draft',{goal:'验收前补充核对',tasks:[action('analyse',f.a),action('code',f.b,'B',['analyse'])]})
  await act('confirm',{...draft,stepwise:true})
  const main=plan()
  await finish(['analyse'])
  const view=async()=> (await f.room.sessionInfo('main')).workflows.find(w=>w.id===main.id).focus
  assert.equal((await view()).ready,true)
  f.user('extra','补查两份资料')
  observe(f.events.at(-1).data)
  await f.call('group_plan',{op:'draft',goal:'核对资料',tasks:[action('one','甲'),action('two','乙')]})
  await f.end('两份资料已派发')
  await f.pending(3)
  const child=f.room.group.workflow.list('main',f.team).find(w=>w.anchor==='u:extra')
  const review=await view()
  assert.equal(review.ready,false)
  await assert.rejects(act('acceptStep',{id:main.id,version:main.version,phase:'A',stamp:review.stamp,revision:review.revision}))
  await f.deliver(child.tasks[0],'第一份完成')
  assert.equal((await view()).ready,false)
  await f.deliver(child.tasks[1],'第二份完成')
  assert.equal((await view()).ready,true)
})

test('explicit stepwise plans recheck the actual reviewed file before accepting or starting development',async t=>{
  const {f,plan,act,focus,accept,post}=followScenario(t)
  const draft=await act('draft',{goal:'核对范围',tasks:[action('inspect',f.a),{...action('code',f.b,'B',['inspect']),phaseTitle:'开发'}]})
  await act('confirm',{...draft,stepwise:true})
  const [task]=plan().tasks
  const dir=join(f.db.base,'workspaces','teams',f.team,task.thread,'deliverables')
  mkdirSync(dir,{recursive:true})
  const file=join(dir,'scope.md')
  writeFileSync(file,'已核对的范围')
  await f.deliver(task,'验收文件 deliverables/scope.md')
  assert.equal(plan().tasks[0].versions[0].files[0].name,'scope.md')
  const review=await focus()
  writeFileSync(file,'未经核对的范围')
  await assert.rejects(accept(review))
  writeFileSync(file,'已核对的范围')
  await accept(await focus())
  writeFileSync(file,'再次改动')
  await post('changed','开始开发')
  assert.equal((await focus()).phase,'A')
  assert.equal((await focus()).accepted,false)
  assert.equal(plan().tasks[1].run,undefined)
  assert.equal(f.calls.length,1)
})

test('pausing follow-up excludes unrelated turns and manual corrections survive restart without dispatch',async t=>{
  const {f,plan,start,change,finish,view,focus,post,observe,links}=followScenario(t)
  await start([action('analyse',f.a),action('develop',f.b,'B',['analyse'])])
  await finish(['analyse','develop'])
  const initial=await view(),before=f.calls.length
  assert.equal(initial.focus,undefined)
  await change('followStep',{phase:'A',revision:0})
  f.user('clarify','再核对异常现象')
  const message=f.events.at(-1).data
  observe(message)
  assert.match(f.room.group.leaderContext(f.ctx.sessions.get('main')),/核查 analyse/)
  await f.end('确认异常现象')
  await post('other','新任务：再核对异常现象')
  await post('separate','另一个问题：什么时候出发')
  await post('append','【追加 #123】补充另一项工作')
  await change('pauseStep',{phase:'A',revision:(await focus()).revision})
  await post('bad','暂停跟进期间另问')
  assert.deepEqual(await links(),[['A','u:clarify']])
  await change('followStep',{phase:'A',revision:(await focus()).revision})
  assert.equal((await focus()).following,true)
  await change('linkTurn',{phase:'B',source:'u:other'})
  await assert.rejects(change('linkTurn',{phase:'A',source:'u:other'}))
  await assert.rejects(change('linkTurn',{phase:'A',source:'u:ghost'}))
  await assert.rejects(change('linkTurn',{phase:'Z',source:'u:bad'}))
  await assert.rejects(change('unlinkTurn',{phase:'B',source:'u:clarify'}))
  await assert.rejects(change('linkTurn',{phase:'B',source:'u:bad',bindingId:'other'}))
  assert.equal(plan().version,initial.version)
  await f.restart()
  assert.deepEqual(await links(),[['A','u:clarify'],['B','u:other']])
  await change('unlinkTurn',{phase:'A',source:'u:clarify'})
  observe(message)
  assert.deepEqual(await links(),[['B','u:other']])
  await change('linkTurn',{phase:'B',source:'u:clarify'})
  assert.deepEqual(await links(),[['B','u:clarify'],['B','u:other']])
  assert.equal(f.calls.length,before)
})

test('discarded legacy plans use their last draft snapshot only in the owning session history',async t=>{
  const {f,plan,act,change}=scenario(t)
  await act('draft',{goal:'不执行',tasks:[action('inspect',f.a)]})
  const w=plan()
  await change('discard')
  assert.equal(plan(),undefined)
  await f.restart()
  const data={sessionId:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,group:[],projects:[]}
  f.room.group.workflow.decorate(data)
  assert.equal(data.workflows.length,0)
  assert.equal(data.archivedPlans[0].tasks[0].task,'核查 inspect')
  assert.equal(data.archivedPlans[0].archived,true)
  assert.equal(data.archivedPlans[0].id,w.id)
  const other={...data,bindingId:'other',archivedPlans:undefined}
  f.room.group.workflow.decorate(other)
  assert.equal(other.archivedPlans,undefined)
  await assert.rejects(act('confirm',{id:w.id,version:w.version+1}))
  assert.equal(f.calls.length,0)
})

test('one round per approved batch, including concurrent members and delayed joins, never per draft edit',async t=>{
  const {f,plan,act,change,history,finish}=scenario(t)
  const tasks=[{id:'start',phase:'A',task:'分头检查',members:[f.a,f.b],duties:['核对前端','核对后端']},action('join',f.a,'A',['start'])]
  await act('draft',{goal:'模拟用户验收',tasks})
  await change('edit',{tasks})
  assert.deepEqual((await history()).rounds,[])
  assert.ok(plan().draft.every(t=>t.round===0&&t.phaseRound===0))
  await change('confirm')
  await f.pending(2)
  await finish(['start__2'])
  const first=(await history()).rounds
  assert.equal(first.length,1)
  assert.deepEqual(first[0].tasks.map(t=>t.round),[1,1,1])
  await change('append',{tasks:[action('probe',f.b,'A',['join'])]})
  await change('edit',{tasks:[action('probe2',f.b,'A',['join'])]})
  await finish(['start','join'])
  const before=plan()
  assert.ok(before.tasks.every(t=>t.round===1&&t.phaseRound===1))
  assert.deepEqual((await history()).rounds[0].tasks.map(t=>t.id),['start','start__2','join'])
  await change('confirm')
  await finish(['probe2'])
  const {rounds,graphs}=await history()
  assert.deepEqual(rounds.map(r=>r.round),[2,1])
  assert.ok(graphs.length>rounds.length)
  assert.deepEqual(rounds[1].tasks.map(t=>t.run),before.tasks.map(t=>t.run))
  assert.deepEqual(rounds[0].tasks.map(t=>t.round),[1,1,1,2])
  assert.ok(rounds.every(r=>r.tasks.every(t=>t.status==='done'&&t.thread&&!t.pending&&t.phaseRound===r.round)))
  assert.equal(rounds[1].created,first[0].created)
  await f.restart()
  assert.deepEqual((await history()).rounds,rounds)
  assert.ok(plan().tasks.every(t=>t.phaseRound===2))
  assert.equal(f.calls.length,4)
})

test('reruns preserve exact attempt numbers per phase, unrelated plans and reuse, including pre-index upgrade',async t=>{
  const {f,plan,start,act,change,history,finish}=scenario(t)
  await start([action('a',f.a),action('b',f.b),action('c',f.a,'A',['a']),action('d',f.b,'B',['c']),action('e',f.b,'E')])
  await finish(['a','b','c','e','d'])
  const original=plan()
  const [a,b,c,d]=original.tasks
  const preview=await change('previewRerun',{run:a.run,includeSource:true})
  await assert.rejects(act('rerun',{...preview,confirmed:false}))
  assert.equal((await history()).rounds.length,1)
  await act('rerun',preview)
  const pending=plan()
  assert.deepEqual(pending.tasks.map(t=>t.round),[2,1,2,2,1])
  assert.deepEqual(pending.tasks.map(t=>t.phaseRound),[2,2,2,2,1])
  await finish(['a','c','d'])
  const second=plan()
  const again=await change('previewRerun',{run:a.run,includeSource:false})
  await act('rerun',again)
  await finish(['c','d'])
  const third=plan()
  assert.deepEqual(third.tasks.map(t=>t.round),[2,1,3,3,1])
  assert.deepEqual(third.tasks.map(t=>t.versions.map(v=>v.round)),[[1,2],[1],[1,2,3],[1,2,3],[1]])
  const {rounds}=await history()
  assert.deepEqual(rounds.map(r=>r.round),[3,2,1])
  assert.deepEqual(rounds.map(r=>r.tasks.map(t=>t.run)),[
    [second.tasks[0].run,b.run,third.tasks[2].run],[second.tasks[0].run,b.run,second.tasks[2].run],[a.run,b.run,c.run]
  ])
  assert.deepEqual((await history('B')).rounds.map(r=>r.tasks[0].run),[third.tasks[3].run,second.tasks[3].run,d.run])
  assert.ok((await history('B')).rounds.every(r=>r.inputs.some(i=>i.id==='c'&&i.phase==='A'&&i.title)))
  assert.deepEqual((await history('E')).rounds.map(r=>r.round),[1])
  await assert.rejects(change('history',{phase:'A',session:'other',bindingId:f.room.workspace.route('other').bindingId}))
  f.db.db.exec('DROP TABLE group_workflow_rounds')
  await f.restart()
  const simplify=rs=>rs.map(r=>[r.round,r.version,r.tasks.map(t=>[t.id,t.round,t.run])])
  assert.deepEqual(simplify((await history()).rounds),simplify(rounds))
  assert.deepEqual(plan().tasks.map(t=>t.versions.map(v=>v.round)),[[1,2],[1],[1,2,3],[1,2,3],[1]])
  assert.equal(f.db.get('SELECT count(*) n FROM group_workflow_rounds').n,0)
  await change('append',{tasks:[action('next',f.a,'B',['d'])]})
  await change('confirm')
  await finish(['next'])
  assert.deepEqual((await history('B')).rounds.map(r=>r.round),[4,3,2,1])
  assert.deepEqual((await history()).rounds.map(r=>r.round),[3,2,1])
})

test('single rework keeps the previous execution addressable and omits withdrawn content and private grants',async t=>{
  const {f,start,plan,history,finish}=scenario(t)
  await start([action('a',f.a)])
  await finish(['a'])
  const old=plan().tasks[0]
  await f.act(old,'rework',{text:'补测'})
  await finish(['a'])
  const current=plan().tasks[0]
  assert.notEqual(current.run,old.run)
  assert.deepEqual(current.versions.map(v=>[v.run,v.round]),[[old.run,1],[current.run,2]])
  const reply=f.room.group.plan.answer({...old,session:'main'})
  f.db.sql('INSERT INTO group_marks(session,item,version,data) VALUES(?,?,?,?)','main','m:'+reply.seq,1,JSON.stringify({deleted:true}))
  const {rounds}=await history()
  assert.deepEqual(rounds.map(r=>r.tasks[0].run),[current.run,old.run])
  assert.equal(rounds[1].tasks[0].reason,'交付已移除')
  assert.equal(plan().tasks[0].versions[0].available,false)
  assert.doesNotMatch(JSON.stringify(rounds),/eligible|replay|执行完成 a/)
})

test('automatic repair and its review share a new round, leaving the rejected run in its original round',async t=>{
  const {f,act,plan,history,finish}=scenario(t)
  const workflow=f.room.group.workflow
  Object.assign(f.room.group.quality,{
    settle(){},
    result:run=>workflow.step(run)?.node==='review'?{status:'failed',issues:['缺少输出']}:{status:'passed'},
    passed:run=>workflow.step(run)?.node!=='review'
  })
  const tasks=[{...action('review',f.a),kind:'review',acceptance:['需要输出']},action('publish',f.b,'B',['review'])]
  await act('confirm',await act('draft',{goal:'自动检查',tasks,autoRepair:true}))
  await finish(['review'])
  const [fix,retest]=plan().tasks.slice(2)
  await finish([fix.id,retest.id,'publish'])
  assert.equal(plan().state,'done')
  const {rounds}=await history()
  assert.deepEqual(rounds.map(r=>r.tasks.map(t=>[t.kind,t.round])),[
    [['review',1],['fix',2],['review',2]],[['review',1]]
  ])
  assert.equal(rounds[1].tasks[0].quality.status,'failed')
  assert.equal(rounds[0].tasks[2].quality.status,'passed')
  assert.equal((await history('B')).rounds.length,1)
})

test('phase change invalidates a signature and reaches only dependent duties',async t=>{
  const {f,plan,act,change,finish,focus,accept}=followScenario(t)
  const draft=await act('draft',{goal:'导出',tasks:[action('one',f.a),action('two',f.b,'B',['one']),
    action('three',f.a,'C',['two']),action('other',f.b,'D')]})
  await act('confirm',{...draft,stepwise:true})
  await finish(['one'])
  await accept(await focus())
  const first=await focus()
  assert.deepEqual(first.impact.map(i=>i.id),['A','B','C'])
  const record={phase:'A',revision:first.revision,stamp:first.stamp,note:'增加地区列',condition:'逐行核对',deliverable:'订单.csv'}
  await change('stageChange',record)
  await assert.rejects(change('stageChange',record))
  const again=await focus()
  assert.equal(again.accepted,false)
  assert.notEqual(again.stamp,first.stamp)
  assert.equal(again.changes[0].condition,record.condition)
  const stage=f.room.group.workflow.focus.stage
  assert.match(stage.prompt(plan(),'C'),/增加地区列/)
  assert.equal(stage.prompt(plan(),'D'),'')
  assert.equal((await change('stageReport',again)).stamp,'')
  await accept(again)
  const accepted=await focus()
  await change('advanceStep',{phase:accepted.phase,revision:accepted.revision,stamp:accepted.stamp,target:'B'})
  assert.equal((await focus()).phase,'B')
  assert.equal((await focus()).changes[0].deliverable,'订单.csv')
  assert.ok(plan().tasks.find(t=>t.id==='two').run)
})

test('repository drift invalidates both the preview and the last signature before a dependent launch',async t=>{
  const {f,plan,act,change,finish,focus}=followScenario(t)
  const g=f.room.group,r=g.current('main'),path=join(f.path,'src')
  mkdirSync(path)
  const identity={session:r.session,team:r.team,bindingId:r.bindingId}
  const {revision}=await repositoryBinding(f.room,{...identity,op:'status'})
  await repositoryBinding(f.room,{...identity,op:'save',confirmed:true,scope:'session',revision,path})
  const file=join(path,'RefundDesign.md'),topic='查阅退款设计文档'
  writeFileSync(file,'退款设计第一次')
  const draft=await act('draft',{goal:topic,tasks:[action('analyse',f.a),action('code',f.b,'B',['analyse'])]})
  await act('confirm',{...draft,stepwise:true})
  f.ctx.permissionPresets={current:()=>'danger-full-access'}
  const leader=f.db.snapshot(f.team).agents.find(a=>a.id===f.leader)
  assert.match(projectContext(g,r,leader,topic,{session:f.main.session,anchor:plan().anchor}),/RefundDesign/)
  await finish(['analyse'])
  const first=await focus()
  const before=await change('stageReport',first)
  assert.ok(before.items.some(i=>i.name==='RefundDesign.md'&&i.read&&i.status==='current'))
  writeFileSync(file,'退款设计第二次更新')
  await assert.rejects(change('acceptStep',{...first,materialStamp:before.stamp}),/资料版本/)
  const reviewed=await change('stageReport',first)
  assert.ok(reviewed.items.some(i=>i.status==='changed'&&i.current!==i.version))
  await change('acceptStep',{...first,materialStamp:reviewed.stamp})
  const accepted=await focus()
  assert.equal(accepted.accepted,true)
  writeFileSync(file,'第三次修改，与前两次不同')
  await change('advanceStep',{...accepted,target:'B'})
  assert.equal((await focus()).phase,'A')
  assert.equal((await focus()).accepted,false)
  assert.equal(plan().tasks[1].run,undefined)
})

test('direct downstream worker receives the public parent file and no unrelated project output',async t=>{
  const {f,plan,act,finish,focus,accept,change}=followScenario(t)
  const draft=await act('draft',{goal:'核对订单设计文档',tasks:[action('design',f.a),action('code',f.b,'B',['design'])]})
  await act('confirm',{...draft,stepwise:true})
  const [task]=plan().tasks
  const dir=join(f.db.base,'workspaces','teams',f.team,task.thread,'deliverables')
  mkdirSync(dir,{recursive:true})
  writeFileSync(join(dir,'scope.md'),'逐行校验订单明细')
  await f.deliver(task,'验收文件 deliverables/scope.md')
  const source=await focus(),report=await change('stageReport',source)
  await change('acceptStep',{...source,materialStamp:report.stamp})
  await change('advanceStep',{...await focus(),target:'B'})
  await f.pending(2)
  assert.match(f.calls[1].prompt,/逐行校验订单明细/)
  await finish(['code'])
})
