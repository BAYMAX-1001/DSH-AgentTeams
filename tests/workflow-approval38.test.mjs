// Each run keeps a real DSH workflow in flight while a second instruction
// arrives. The host and user replies are local fixtures. No publication tool
// is registered. Only its policy and one-use record are exercised.
import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {lifecycle,entry,start,checkpoint,until} from './workflow-recover36-host.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {workToolDenial} from '../plugin/policy.js'

const order={kind:'task',goal:'核对订单并发布',scope:['订单'],acceptance:['校验结果'],prohibitions:[],next:['发布订单']}
const tasks=[{member:'乙',task:'发布订单'}]
const cases=[
  ['once',0,2],['session',1,2],['team',2,2],['refused',3,2],['target refused',0,4]
]
for(const tool of ['group_mention','group_plan'])
for(const [label,choice,target] of tool==='group_plan'?[...cases,['unconfirmed'],['question'],['manual',0,2]]:cases)
test('38 workflow · concurrent registration, approval and retries · '+tool+' · '+label,{...hostOptions,timeout:60000},async t=>{
  const f=await mergeHost(t),env=await lifecycle(f)
  const confirmed=label!=='question'&&label!=='unconfirmed'
  const allowed=confirmed&&choice!==3&&target!==4
  const count=table=>f.db.get('SELECT count(*) AS n FROM '+table).n
  let active
  try{
    const plan=tool==='group_plan',manual=label==='manual'
    const request=plan?{op:'draft',goal:'核对订单并发布',tasks:[{id:'release',...tasks[0],after:[]}]}:{tasks}
    const parent=await start(f,env)
    active=await checkpoint(t,f,parent)
    const inbox=[],cards=[],drafts=[]
    f.main.followup=f.main.steer=message=>{
      inbox.push(message)
      f.log('agent/inbox/spliced',{target:'next-turn',start:0,inserted:[message]})
      f.log('agent/inbox/spliced',{target:'next-turn',start:0,inserted:[],removedCount:1})
    }
    const post=()=>f.room.sessionPost('main',{target:f.leader,team:f.team,requestId:'release-1',
      bindingId:f.room.workspace.route('main').bindingId,text:plan?'请制定计划让乙核对并发布订单。':'请安排乙处理订单。'})
    const retry=()=>Promise.all(Array.from({length:32},post))
    await retry()
    assert.equal(inbox.length,1)
    f.main.status='running'
    f.log('turn/start')
    f.dispatch.claim({agent:f.main,message:inbox[0]})
    f.log('user/message',inbox[0])
    observeTeamInput(f.room.group,f.main.session,inbox[0],{warn:assert.fail})
    for(const name of ['group_intent',tool])f.ctx.tools.register(f.tools.get(name))
    const get=f.ctx.get
    const ask=async({questions})=>{
      cards.push(questions.map(q=>q.header))
      if(questions[0].header==='确认计划'){
        const id=f.db.get("SELECT id FROM group_workflows WHERE state='draft'").id
        const draft=f.room.group.workflow.read(id)
        drafts.push([draft.policy.mode,draft.tasks.length,draft.draft.length,f.calls.length,count('group_operation_answers')])
        await retry()
        const q=questions[0]
        return {answers:[{id:q.id,selected:[q.options[confirmed?0:1].label]}]}
      }
      await tick()
      await retry()
      return {answers:questions.map((q,i)=>({id:q.id,selected:[q.options[i?target:choice].label]}))}
    }
    const service=name=>name==='userQuestions'?{ask}:get(name)
    if(!manual)f.ctx.get=service
    const intent=label==='question'?{...order,question:'需要发布哪批订单？'}:order
    const calls=[{id:'record',name:'group_intent',arguments:JSON.stringify(intent)},
      {id:'worker',name:tool,arguments:JSON.stringify(request)}]
    const {results}=await f.ctx.tools.execute({agent:f.main,signal:AbortSignal.timeout(15000),calls})
    assert.equal(results[0].result.isError,false,results[0].result.error?.message)
    const result=results[1].result
    assert.equal(result.isError,plan?label==='question':!allowed,result.error?.message)
    if(plan){
      if(label==='question')assert.match(result.error.message,/尚待确认/)
      else{
        assert.deepEqual(drafts,manual?[]:[['confirm',0,1,1,0]])
        const {id,version,state}=JSON.parse(result.value)
        assert.equal(state,confirmed&&!manual?'active':'draft')
        assert.equal(f.room.group.workflow.read(id).policy.mode,'confirm')
        if(confirmed){
          const confirm=()=>f.room.group.workflow.act({op:'confirm',id,version,session:'main',team:f.team,
            bindingId:f.room.workspace.route('main').bindingId,confirmed:true})
          if(manual){
            assert.equal(f.calls.length,1)
            assert.equal(count('group_operation_answers'),0)
            await retry()
            f.ctx.get=service
            assert.equal((await confirm()).state,'active')
          }
          await assert.rejects(confirm())
          await until(()=>count('group_operation_answers')===1)
        }
      }
    }
    await active.compact(3)
    await retry()
    const copies=await Promise.allSettled(Array.from({length:32},()=>f.call(tool,request)))
    assert.equal(copies.filter(r=>r.status==='fulfilled').length,0)
    const expected=[]
    if(plan&&!manual&&label!=='question')expected.push(['确认计划'])
    if(confirmed)expected.push(['操作授权','发布目标'])
    assert.deepEqual(cards,expected)
    if(!plan)assert.equal(count('group_publication_claims'),Number(allowed))
    assert.equal(count('group_operation_pending'),0)
    assert.equal(count('group_operation_defaults'),Number(allowed&&choice!==0))
    if(allowed){
      await until(()=>f.calls.length===2)
      const worker=f.calls[1]
      assert.equal(worker.member.id,f.b)
      const guard=env=>{
        let issue
        return workToolDenial(f.room.group.control,{run:worker.task.run,agent:f.b,project:{kind:'team'}},
          {name:'deploy',agent:f.agent(worker.task),arguments:{env}},record=>{issue=record})||issue?.()||undefined
      }
      assert.match(guard('production'),/不符/)
      assert.equal(guard('staging'),undefined)
      assert.match(guard('staging'),/重复|已发出/)
      await f.deliver(entry(worker),'预发布目标已核对。')
    }
    await f.deliver(entry(parent),'订单已核对。')
    await until(()=>!f.flow.active.size&&!env.runner.stats().active)
    assert.equal(env.runner.stats().fallback,0)
    assert.equal(env.children.length,1+Number(plan&&allowed))
    await active.close()
    active=null
    for(let i=0;i<2;i++){
      await f.restart()
      await retry()
      assert.equal(inbox.length,1)
      assert.equal(count('group_leader_requests'),1)
      assert.equal(count('group_workflows'),1+Number(plan&&label!=='question'))
      if(!plan)assert.equal(count('group_publication_claims'),Number(allowed))
      assert.equal(count('group_operation_answers'),Number(confirmed))
      assert.equal(f.calls.length,1+Number(allowed))
      assert.deepEqual(cards,expected)
      assert.equal(f.db.get('PRAGMA integrity_check').integrity_check,'ok')
    }
  }finally{
    await active?.close()
    await env.close()
  }
})
