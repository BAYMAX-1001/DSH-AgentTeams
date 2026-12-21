import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {Store,Notice} from '../plugin/store.js'
import {Flow} from '../plugin/flow.js'
import {DshRuntime} from '../plugin/runtime.js'
import {projectTools} from '../plugin/collab.js'

async function until(check){
  for(let i=0;i<400;i++){if(check())return;await delay(5)}
  assert.fail('condition not reached')
}
function fixture(t,{plan=[['A'],['B'],['C',['A']]],work,review,approval=false,delegate=true,workspace=false}={}){
  const dir=mkdtempSync(join(tmpdir(),'dsh-worker-')),db=new Store(dir)
  const models=['L','A','B','C','D','E'].map(model=>({model,provider:'mock',efforts:[]}))
  const ids=Object.fromEntries(models.map(({model})=>[model,db.save({kind:'agent',provider:'mock',model,name:model,
    allowDelegate:model==='L'&&delegate},models)]))
  const owner=db.save({kind:'team',name:'team',leader:ids.L,members:Object.values(ids).map(id=>({id}))},models)
  const calls=[],reviews=[],locks=[],flows=[]
  const lock=()=>{const item=Promise.withResolvers();locks.push(item);return item}
  const runtime={request:async(task,a,text,image,signal,key,meta)=>{
    const args={task,a,text,signal,key,meta,db,ids,lock,owner}
    if(text.includes('仅规划，不执行'))return {text:JSON.stringify({tasks:plan.map(([member,after=[],writeScopes=[]])=>({member,task:'工作'+member,after,writeScopes}))})}
    if(text.includes('核对交付依据')){
      reviews.push(args)
      return {text:JSON.stringify(review?.(args)||{decision:'accept',answer:'验收通过'})}
    }
    calls.push(args)
    const result=await work?.(args)
    return typeof result==='object'?result:{text:result??a.name+'交付'}
  }}
  let flow
  const open=()=>{flow=new Flow(db,runtime);flows.push(flow);return flow}
  const id=open().start({owner,text:'项目',approval},models,null,workspace?{workspaceBinding:'workspace'}:{})
  const detail=()=>flow.live.decorate(flow.collab.decorate(db.detail(id)))
  const row=(name,d=detail())=>d.stages.find(s=>s.phase==='执行任务'&&!s.archived&&s.name===name)
  const command=(name,d=detail())=>({id,run:d.run,round:d.collab.round,revision:d.collab.revision,agent:row(name,d).agent,slot:row(name,d).slot})
  const worker=(name,op,args={})=>flow.collab.worker({...command(name),op,...args})
  const done=async()=>{await flow.active.get(id)?.job;return detail()}
  const approve=()=>{const d=detail();flow.approve(id,d.run,d.waiting.slot,true)}
  t.after(async()=>{
    for(const item of locks)item.resolve()
    for(const f of flows)await f.close()
    db.close()
    rmSync(dir,{recursive:true,force:true})
  })
  return {id,flow,open,db,ids,owner,runtime,row,command,worker,detail,done,approve,calls,reviews,lock}
}
function toolsFor({task,a,key,meta,signal,db}){
  const session={id:a.id+'-'+key}
  db.sql('INSERT INTO links VALUES(?,?,?)',task.id,a.id,session.id)
  const tools=new Map()
  const agent={session,ctx:{tools:{register(tool){tools.set(tool.name,tool);return ()=>tools.delete(tool.name)}}}}
  const dispose=projectTools(db,agent,task,a,key,meta,signal)
  const invoke=(name,args)=>{
    const tool=tools.get(name)
    return ()=>tool.execute(args,{agent,callId:name})
  }
  return {dispose,invoke,session}
}

test('stop drains a single worker, allows independent progress, and quarantines stale results and inline messages',async t=>{
  let a,b,mail
  const f=fixture(t,{workspace:true,plan:[['A'],['B'],['C',['A']],['D',['B']]],work:async({a:actor,meta,lock})=>{
    if(actor.name==='A'&&meta.actorVersion===1){
      a=lock()
      await a.promise // deliberately ignore abort and return an obsolete reply
      return {text:'迟到内容',applied:[mail]}
    }
    if(actor.name==='B'){b=lock();await b.promise}
  }})
  const {flow,id,db,row,command,worker,calls,detail,done}=f
  await until(()=>a&&b)
  const old=command('A'),oldSlot=row('A').stageSlot,first=calls[0]
  assert.equal(row('A').canStop,true)
  assert.equal(row('C').canStop,false)
  for(const args of [{run:'old'},{round:2},{revision:undefined},{agent:f.ids.B},{slot:row('C').slot},{op:'retry'}])
    assert.throws(()=>flow.collab.worker({...old,op:'stop',...args}))
  flow.collab.hold({...command('A'),paused:true})
  assert.ok(!first.signal.aborted)
  mail=flow.collab.direct({...command('A'),text:'仅本次有效'})
  db.sql("INSERT INTO live_mail VALUES(?,?,?,'accepted')",mail,first.key,'session-A')
  assert.throws(()=>flow.collab.worker({...old,op:'stop'}),/刷新/)
  worker('A','stop')
  assert.ok(first.signal.aborted)
  assert.equal(calls[1].signal.aborted,false)
  assert.equal(detail().collab.stopping,1)
  assert.equal(row('A').state,'stopping')
  assert.equal(row('A').held,false)
  assert.equal(row('A').canRetry,false)
  assert.equal(row('A').canAssign,false)
  assert.equal(detail().messages.find(m=>m.mailId===mail).delivery,'已取消')
  assert.throws(()=>flow.live.verify(first.task.run,first.key,'session-A',[
    {type:'user/message',seq:1,data:{source:{kind:'user',rpcId:mail}}},{type:'assistant/message',seq:2}
  ]),/外部消息/)
  for(const op of ['stop','retry','assign'])assert.throws(()=>worker('A',op))
  assert.throws(()=>flow.collab.direct({...command('A'),text:'不得补充'}),/停止/)
  assert.throws(()=>flow.collab.hold({...command('A'),paused:false}),/停止/)
  b.resolve()
  await until(()=>row('D').state==='done')
  assert.equal(row('C').state,'pending')
  a.resolve()
  await until(()=>row('A').canRetry&&flow.queueState(id).paused)
  assert.equal(detail().collab.stopped,1)
  assert.equal(row('A').state,'stopped')
  assert.equal(db.get('SELECT result FROM stages WHERE slot=?',oldSlot).result,null)
  assert.equal(db.get('SELECT state FROM project_mail WHERE id=?',mail).state,'cancelled')
  assert.ok(!detail().messages.some(m=>m.text==='迟到内容'))
  const retry=command('A')
  worker('A','retry')
  assert.throws(()=>flow.collab.worker({...retry,op:'retry'}),/刷新/)
  const d=await done()
  assert.equal(d.status,'done')
  const next=calls.filter(c=>c.a.name==='A').at(-1)
  assert.notEqual(next.key,first.key)
  assert.notEqual(next.meta.output,first.meta.output)
  assert.equal(row('A').slot,old.slot)
  assert.equal(row('A').stageSlot,next.meta.slot)
  assert.equal(row('A').outputPath,next.meta.output)
  assert.deepEqual(row('C').depends,[old.slot])
  assert.match(calls.at(-1).text,/A：A交付/)
  assert.equal(db.get('SELECT state FROM stages WHERE slot=?',oldSlot).state,'stopped')
  assert.equal(d.collab.stopped,0)
  assert.deepEqual(calls.map(c=>c.a.name),['A','B','D','A','C'])
})

test('reassignment checks membership and budget, invalidates old approvals and revises downstream ownership',async t=>{
  let wait
  const f=fixture(t,{approval:true,work:async({a,lock})=>{if(a.name==='A'){wait=lock();await wait.promise}}})
  const {flow,db,ids,id,done,row,detail,approve,worker,calls}=f
  const {run}=await done()
  assert.throws(()=>worker('A','stop'))
  approve()
  await until(()=>wait&&row('B').state==='done')
  worker('A','stop')
  wait.resolve()
  await until(()=>row('A').canRetry)
  assert.deepEqual(new Set(row('A').workerCandidates),new Set([ids.D,ids.E]))
  db.sql("UPDATE profiles SET data=json_set(data,'$.enabled',0) WHERE id=?",ids.D)
  assert.deepEqual(row('A').workerCandidates,[ids.E])
  for(const id of [ids.L,ids.A,ids.B,ids.C,ids.D,'nonmember'])
    assert.throws(()=>worker('A','assign',{target:id}))
  db.sql("UPDATE profiles SET data=json_set(data,'$.costLimit',1) WHERE id=?",ids.E)
  assert.throws(()=>worker('A','assign',{target:ids.E}),/预算/)
  db.sql("UPDATE profiles SET data=json_set(data,'$.costLimit',0) WHERE id=?",ids.E)
  const original=row('A').slot
  worker('A','assign',{target:ids.E})
  assert.equal((await done()).waiting.slot,'plan-r2')
  assert.match(detail().waiting.details,/E · 工作A/)
  assert.equal(row('E').slot,original)
  assert.deepEqual(row('C').after,['E'])
  assert.ok(!calls.some(c=>c.a.name==='E'))
  assert.throws(()=>flow.approve(id,run,'plan',true),/过期/)
  approve()
  assert.equal((await done()).waiting.slot,'final')
  assert.match(calls.at(-1).text,/E：E交付/)
  assert.equal(calls.filter(c=>c.a.name==='B').length,1)
  approve()
  assert.equal((await done()).status,'done')
})

test('cancellation waits for the related answer session, rejects old tools and keeps its dependent main task intact',async t=>{
  let primary,answer,send,reply
  const f=fixture(t,{plan:[['A'],['B',['A']],['C']],work:async args=>{
    const {a,meta,lock}=args
    if(a.name==='A'&&meta.actorVersion===1){
      primary=lock()
      const tools=toolsFor(args)
      send=tools.invoke('team_send',{member:'B',text:'请核对'})
      try{await send();await primary.promise}finally{tools.dispose()}
    }
    if(meta.replyTo){
      answer=lock()
      const tools=toolsFor(args)
      reply=tools.invoke('team_reply',{mailId:meta.replyTo,text:'迟到答复'})
      try{await answer.promise;return '迟到答复'}finally{tools.dispose()}
    }
  }})
  const {db,row,worker,done,calls}=f
  await until(()=>primary&&answer&&row('C').state==='done')
  worker('A','stop')
  assert.ok(calls.find(c=>c.meta.replyTo).signal.aborted)
  await assert.rejects(send())
  await assert.rejects(reply())
  primary.resolve()
  await delay(10)
  assert.equal(row('A').state,'stopping')
  assert.throws(()=>worker('A','retry'))
  assert.equal(db.get('SELECT count(*) n FROM links').n,2)
  answer.resolve()
  await until(()=>row('A').canRetry)
  assert.equal(db.get('SELECT count(*) n FROM links').n,0)
  assert.equal(db.get("SELECT state FROM stages WHERE slot LIKE 'answer-%'").state,'cancelled')
  assert.equal(db.get('SELECT state FROM project_mail').state,'cancelled')
  worker('A','retry')
  const d=await done()
  assert.equal(d.status,'done')
  assert.ok(!d.messages.some(m=>m.text==='迟到答复'))
  assert.equal(d.messages.find(m=>m.kind==='peer').delivery,'已取消')
  assert.equal(calls.filter(c=>c.a.name==='B'&&!c.meta.replyTo).length,1)
  assert.equal(calls.filter(c=>c.a.name==='C').length,1)
  assert.ok(!calls.some(c=>c.meta.slot.startsWith('apply-')))
})

test('recovery reconciles a committed stop before retry and does not replay finished independent work',async t=>{
  let wait
  const f=fixture(t,{work:async({a,meta,lock})=>{if(a.name==='A'&&meta.actorVersion===1){wait=lock();await wait.promise}}})
  const {runtime,flow,db,id,row,worker,done,calls}=f
  await until(()=>wait&&row('B').state==='done')
  runtime.drainStopped=async()=>{throw new Notice('原会话尚未退出')}
  worker('A','stop')
  wait.resolve()
  assert.equal((await done()).status,'blocked')
  assert.equal(row('A').state,'stopping')
  await flow.close()
  db.sql("UPDATE threads SET status='recovering' WHERE id=?",id)
  const lock=f.lock()
  runtime.drainStopped=async()=>lock.promise
  const next=f.open()
  await next.recover()
  assert.throws(()=>worker('A','retry'))
  lock.resolve()
  await until(()=>row('A').canRetry)
  await next.close()
  const last=f.open()
  await last.recover()
  await until(()=>row('A').canRetry)
  assert.deepEqual(calls.map(c=>c.a.name),['A','B'])
  worker('A','retry')
  assert.equal((await done()).status,'done')
  assert.deepEqual(calls.map(c=>c.a.name),['A','B','A','C'])
})

const append=tasks=>({decision:'append',answer:'需要独立检查',tasks})
const check={member:'C',task:'交叉检查',after:['B'],writeScopes:['shared/report']}

test('review may append a bounded, approved plan using old evidence and an already used worker without redoing old tasks',async t=>{
  const f=fixture(t,{plan:[['A'],['B']],approval:true,
    review:({meta})=>meta.round===1?append([check,{member:'A',task:'补证据',after:['C']}]):undefined})
  const {flow,id,done,row,detail,approve,calls,reviews}=f
  const {run}=await done()
  approve()
  const plan=await done()
  assert.equal(plan.waiting.slot,'plan-2')
  assert.match(plan.waiting.details,/已完成 · A · 工作A/)
  assert.match(plan.waiting.details,/C · 交叉检查/)
  assert.match(plan.waiting.details,/shared\/report/)
  assert.equal(plan.collab.round,2)
  assert.match(reviews[0].text,/decision":"append/)
  assert.deepEqual(calls.map(c=>c.a.name),['A','B'])
  const old=detail().stages.filter(s=>s.archived)
  assert.deepEqual(old.map(s=>s.state),['done','done'])
  for(const s of old)assert.ok(!s.canAssign&&!s.canRetry&&!s.canStop)
  assert.deepEqual(row('C').depends,[old[1].slot])
  assert.deepEqual(row('A').depends,[row('C').slot])
  assert.equal(row('A').round,2)
  assert.notEqual(row('A').slot,old[0].slot)
  assert.equal(row('A').slot,row('A').assignmentSlot)
  assert.notEqual(row('A').outputPath,old[0].outputPath)
  assert.throws(()=>flow.approve(id,run,'plan',true),/过期/)
  approve()
  assert.equal((await done()).waiting.slot,'final-2')
  assert.deepEqual(calls.map(c=>c.a.name),['A','B','C','A'])
  assert.match(calls[2].text,/B：B交付/)
  assert.match(calls[3].text,/C：C交付/)
  assert.ok(!calls[2].text.includes('@B'))
  for(const text of ['工作A','工作B','交叉检查','补证据'])assert.ok(reviews[1].text.includes(text))
  approve()
  assert.equal((await done()).status,'done')
  assert.throws(()=>flow.collab.rework({...f.command('A'),slot:old[0].slot,text:'旧结果'}),/刷新/)
  flow.collab.rework({...f.command('C'),text:'再核对'})
  assert.equal((await done()).waiting.slot,'plan-3')
  approve()
  assert.equal((await done()).waiting.slot,'final-3')
  approve()
  assert.equal((await done()).status,'done')
  assert.deepEqual(calls.map(c=>c.a.name),['A','B','C','A','C','A'])
})

for(const [name,tasks,update] of [
  ['no launch permission',[check],null],
  ['withdrawn delegation',[check],({db,ids})=>db.sql("UPDATE profiles SET data=json_set(data,'$.allowDelegate',0) WHERE id=?",ids.L)],
  ['member removed',[check],({db,ids,owner})=>db.sql('DELETE FROM roster WHERE team=? AND agent=?',owner,ids.C)],
  ['disabled member',[check],({db,ids})=>db.sql("UPDATE profiles SET data=json_set(data,'$.enabled',0) WHERE id=?",ids.C)],
  ['budget expired',[check],({db,ids})=>db.sql("UPDATE profiles SET data=json_set(data,'$.costLimit',1) WHERE id=?",ids.C)],
  ['leader as worker',[{...check,member:'L'}]],
  ['unknown worker',[{...check,member:'Z'}]],
  ['no tasks',[]],
  ['duplicate worker',[check,check]],
  ['self dependency',[{...check,after:['C']}]],
  ['future dependency',[{...check,after:['A']},{...check,member:'A'}]],
  ['missing dependency',[{...check,after:['Z']}]],
  ['cyclic dependency',[{...check,after:['D']},{...check,member:'D',after:['C']}]],
  ['invalid path',[{...check,writeScopes:['../outside']}]],
  ['repeated original task',[{...check,member:'A',task:'工作A'}]],
  ['too many new steps',['A','C','D','E'].map(member=>({...check,member}))]
]){
  test('a rejected append is atomic and preserves evidence - '+name,async t=>{
    const f=fixture(t,{plan:[['A'],['B']],delegate:update!==null,review:args=>{update?.(args);return append(tasks)}})
    const d=await f.done()
    assert.equal(d.status,'blocked')
    assert.equal(d.collab.round,1)
    assert.deepEqual(f.calls.map(c=>c.a.name),['A','B'])
    assert.equal(d.stages.filter(s=>s.phase==='执行任务'&&s.state==='done'&&!s.archived).length,2)
    assert.equal(d.stages.find(s=>s.phase==='验收').state,'invalid')
    assert.equal(f.db.get('SELECT count(*) n FROM projects WHERE round=1').n,1)
  })
}

test('delegate permission is checked again after the appended plan is approved',async t=>{
  const f=fixture(t,{plan:[['A'],['B']],approval:true,review:()=>append([check])})
  await f.done()
  f.approve()
  assert.equal((await f.done()).waiting.slot,'plan-2')
  f.db.sql("UPDATE profiles SET data=json_set(data,'$.allowDelegate',0) WHERE id=?",f.ids.L)
  f.approve()
  assert.equal((await f.done()).status,'blocked')
  assert.deepEqual(f.calls.map(c=>c.a.name),['A','B'])
})

test('the leader cannot exceed two additional plans or reset the count on a new review',async t=>{
  const f=fixture(t,{plan:[['A'],['B']],review:({meta})=>append([{...check,task:'交叉检查 '+meta.round}])})
  const d=await f.done()
  assert.equal(d.status,'blocked')
  assert.equal(d.collab.round,3)
  assert.deepEqual(f.calls.map(c=>c.a.name),['A','B','C','C'])
  assert.equal(d.stages.filter(s=>s.phase==='执行任务'&&s.state==='done').length,4)
  assert.ok(!f.reviews.at(-1).text.includes('decision":"append"'))
  assert.match(d.messages.at(-1).text,/追加轮数上限/)
})

test('host prompt cancellation waits for idle and charges usage even if a reply was discarded',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'dsh-stop-host-')),db=new Store(dir)
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})})
  const a={id:'A',name:'worker',provider:'test',model:'M'}
  const snap={kind:'team',id:'team',agents:[a]}
  const task={...db.begin(snap,null,{text:'task'}),snap}
  db.sql("INSERT INTO links VALUES(?,'A','session')",task.id)
  db.sql("INSERT INTO stages VALUES(?,'slot','A',1,'running','request',1,0,'{}',NULL)",task.run)
  const events=[],idle=Promise.withResolvers(),started=Promise.withResolvers()
  let cancelled=0,done=false
  const agent={session:{id:'session',seq:0,snapshotEvents:()=>events},inbox:{nextStep:[],nextTurn:[]},status:'idle',
    model:{select(){},current:()=>a},whenIdle:()=>idle.promise,cancel(){cancelled++}}
  const ctx={
    llm:{resolveCallConfig:async()=>{}},agents:new Map([['session',agent]]),sessions:{flush:async()=>{}},
    sessionController:{resolveAgent:async()=>({agent}),prompt:async(input,signal)=>{
      agent.status='running'
      events.push({seq:1,type:'user/message',data:{source:{rpcId:input.requestId}}})
      started.resolve()
      await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
    }}
  }
  const runtime=new DshRuntime(ctx,db),controller=new AbortController()
  const request=runtime.request(task,a,'prompt',null,controller.signal,'request',{slot:'slot'}).finally(()=>{done=true})
  await started.promise
  db.sql("UPDATE stages SET state='stopping'")
  controller.abort()
  await delay(5)
  assert.equal(cancelled,1)
  assert.equal(done,false)
  events.push({seq:2,type:'assistant/message',data:{usage:{totalTokens:33},message:{source:a}}},
    {seq:3,type:'turn/end',data:{reason:{kind:'cancelled'}}})
  agent.status='idle'
  idle.resolve()
  await assert.rejects(request,{name:'AbortError'})
  await runtime.drainStopped(task,'slot')
  await runtime.drainStopped(task,'slot')
  assert.equal(db.get('SELECT sum(tokens) n FROM meter').n,33)
  events.push({seq:4,type:'user/message',data:{source:{rpcId:'other'}}})
  agent.status='running'
  await assert.rejects(runtime.drainStopped(task,'slot'),/其他任务/)
  assert.equal(cancelled,1)
})
