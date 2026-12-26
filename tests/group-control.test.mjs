import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Store,Notice} from '../plugin/store.js'
import {TeamRoom} from '../plugin/teamroom.js'
import {teamPresetId} from '../plugin/presets.js'
import {Flow} from '../plugin/flow.js'
import {GroupControl} from '../plugin/group-control.js'
import {currentDeadline,markDeadlineProgress} from '../plugin/deadline.js'

const models=['负责人','甲','乙','丙'].map(model=>({provider:'test',model,efforts:[]}))
function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'team-control-'))
  const db=new Store(root)
  const [leader,a,b,c]=models.map(({model,provider})=>db.save({name:model,kind:'agent',model,provider,policy:'inherit'},models))
  const team=db.save({kind:'team',name:'测试',leader,members:[leader,a,b,c].map(id=>({id}))},models)
  const ws={id:'work',path:root,sessionIds:['main','other']}
  const agents=new Map(),calls=[]
  const ctx={agents,workspaceRegistry:{get:id=>id===ws.id?ws:null,list:()=>[ws]},sessions:{get:id=>agents.get(id)?.session}}
  const runtime={ctx,catalog:async()=>models,request:async(task,member,prompt,_,signal,request,meta)=>{
    const branch='side-'+task.id
    db.sql('INSERT OR IGNORE INTO links VALUES(?,?,?)',task.id,member.id,branch)
    const call={task,member,prompt,request,signal,meta,branch}
    calls.push(call)
    await f.execute?.(call)
    return {text:'交付 '+member.name,model:member.model,provider:member.provider,sessionId:branch,tokens:7}
  }}
  const flow=new Flow(db,runtime),room=new TeamRoom(db,runtime,{},ctx)
  flow.team=room
  room.flow=flow
  const control=room.group.control??=new GroupControl(room)
  for(const id of ws.sessionIds){
    const session={id,header:{id,cwd:root,agentPreset:teamPresetId(team)},snapshotEvents:()=>[]}
    agents.set(id,{session})
    room.workspace.usePreset(session,team)
  }
  const keys={session:'main',team,bindingId:room.workspace.route('main').bindingId}
  const f={flow,room,db,team,keys,control,agents,calls,leader,a,b,c,
    async post(member=a,options={}){return room.sessionPost('main',{text:'检查结果',target:member,...options})},
    async wait(r){await flow.active.get(r.thread)?.job;return db.detail(r.thread)},
    receive(r){return control.receipt(control.row('main',r.run),db.snapshot(team))},
    action(r,op,options={}){return {...keys,thread:r.thread,run:r.run,version:f.receive(r).version,op,confirmed:true,...options}},
    act(r,op,options){return control.act(f.action(r,op,options))}
  }
  t.after(async()=>{await flow.close();await room.close();db.close();rmSync(root,{recursive:true,force:true})})
  return f
}

test('group receipts distinguish a step deadline, an idle stream, host cancellation and upstream cancellation',async t=>{
  const f=fixture(t)
  for(const [msg,code,label] of [
    ['团队单步超时（900 秒）','timeout','团队单步超时（900 秒）'],
    ['模型响应流空闲超时','timeout','模型响应流空闲超时'],
    ['DSH 模型请求超时','timeout','DSH 模型请求超时'],
    ['成员 未完成回复（aborted）。请检查 DSH 原会话、模型授权和连接。','aborted','DSH 已取消本轮执行']
  ]){
    f.execute=()=>{throw new Notice(msg)}
    const job=await f.post()
    await f.wait(job)
    const r=f.receive(job)
    assert.equal(r.code,code)
    assert.equal(r.label,label)
  }
  const started=Promise.withResolvers()
  f.execute=({signal})=>new Promise((resolve,reject)=>{
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true})
    started.resolve()
  })
  const job=await f.post()
  await started.promise
  f.flow.active.get(job.thread).controller.abort('parent')
  await f.wait(job)
  assert.equal(f.receive(job).label,'上游调用已取消')
})

function acknowledge(f,{task,member,request,branch}){
  const session={id:branch,header:{origin:'side',parentSession:'main'},
    snapshotEvents:()=>[{type:'user/message',data:{source:{rpcId:request}}}]}
  f.control.sending(task,member,request,{session})
  f.control.received(task.run,request,session)
  return Object.assign(new Notice('模型响应流空闲超时'),{resume:{requestId:request,sessionId:branch,
    endSeq:12,reason:'TIMEOUT',steps:0,tools:0}})
}

test('automatic continuation preserves the accepted branch, usage, elapsed time and single delivery',async t=>{
  const f=fixture(t)
  let original
  f.execute=call=>{
    if(!call.meta.resume){
      const trouble=acknowledge(f,call)
      f.db.sql("UPDATE work_times SET started=started-300000,tokens=111 WHERE run=?",call.task.run)
      original=f.receive({run:call.task.run})
      throw trouble
    }
    call.meta.checkResume()
    acknowledge(f,call)
    f.db.sql("UPDATE work_times SET tokens=tokens+7 WHERE run=?",call.task.run)
  }
  const r=await f.post(),d=await f.wait(r),receipt=f.receive(r)
  assert.equal(d.status,'done')
  assert.equal(f.calls.length,2)
  assert.equal(f.calls[0].branch,f.calls[1].branch)
  assert.notEqual(f.calls[0].request,f.calls[1].request)
  assert.equal(receipt.resumes,1)
  assert.equal(receipt.acceptedAt,original.acceptedAt)
  assert.ok(receipt.elapsedMs>=300000)
  assert.equal(receipt.tokens,118)
  assert.equal(d.messages.filter(m=>m.kind==='reply').length,1)
  assert.equal(d.messages.filter(m=>m.kind==='step').length,1)
})

test('a recovery inspection never creates a second job or duplicate reply',async t=>{
  const f=fixture(t)
  f.flow.runtime.inspectRequest=(task,a,signal,request,meta)=>
    f.flow.runtime.request(task,a,undefined,undefined,signal,request,{...meta,recover:true})
  f.execute=call=>{acknowledge(f,call);throw new Notice('暂未确认')}
  const r=await f.post()
  await f.wait(r)
  f.db.sql("UPDATE threads SET status='recovering' WHERE id=?",r.thread)
  f.db.sql("UPDATE stages SET state='running' WHERE run=?",r.run)
  f.db.sql("UPDATE work_times SET ended=NULL,error=NULL WHERE run=?",r.run)
  f.execute=call=>{
    if(call.meta.recover){
      assert.equal(call.request,f.calls[0].request)
      assert.equal(call.prompt,undefined)
      throw Object.assign(new Notice('中断'),{resume:{sessionId:call.branch,requestId:call.request,endSeq:99,tools:0,steps:0,reason:'INTERRUPTED'}})
    }
    assert.equal(call.meta.resume.reason,'INTERRUPTED')
    call.meta.checkResume()
    acknowledge(f,call)
  }
  await f.flow.recover()
  const d=await f.wait(r)
  assert.equal(d.status,'done')
  assert.equal(f.calls.length,3)
  assert.equal(f.receive(r).state,'done')
  assert.equal(d.messages.filter(m=>m.kind==='reply').length,1)
  await f.flow.recover()
  assert.equal(f.calls.length,3)
})

test('configuration changes, disabled retries and a prior write prevent automatic continuation',async t=>{
  for(const why of ['config','team','disabled','write','uncertain','unaccepted']){
    const f=fixture(t)
    const edit=patch=>f.db.save({...f.db.profiles().find(p=>p.id===f.a),...patch},models)
    if(why==='disabled')edit({retries:0})
    f.execute=call=>{
      const err=acknowledge(f,call)
      if(why==='config')edit({role:'新职责'})
      if(why==='team')f.db.save({...f.db.profiles().find(p=>p.id===f.team),role:'修改团队约定'},models)
      if(why==='unaccepted')f.db.sql('UPDATE group_deliveries SET accepted=NULL WHERE run=?',call.task.run)
      if(['write','uncertain'].includes(why)){
        const write=why==='write'
        f.db.sql("INSERT INTO workspace_tool_events(run,agent,slot,request,path,name,state,started) VALUES(?,?,?,?,?,?,?,?)",
          call.task.run,call.member.id,call.meta.slot,call.request,'',write?'write':'read',write?'done':'running',Date.now())
        err.resume.tools=1
      }
      throw err
    }
    const r=await f.post()
    await f.wait(r)
    assert.equal(f.calls.length,1,why)
    assert.equal(f.receive(r).resumes,0,why)
  }
})

test('native request timed out and provider timeouts produce a safe timeout receipt',async t=>{
  const f=fixture(t)
  for(const error of ['request timed out','connect ETIMEDOUT','HTTP_504']){
    f.execute=()=>{throw new Notice(error+' private-detail')}
    const run=await f.post()
    await f.wait(run)
    const receipt=f.receive(run)
    assert.equal(receipt.code,'timeout')
    assert.ok(!JSON.stringify(receipt).includes('private-detail'))
  }
})

test('group retries are explicit, isolated, versioned and never re-run a delivered sibling',async t=>{
  const f=fixture(t)
  f.execute=({member})=>{
    if(member.id===f.a)throw Object.assign(new Notice('TIMEOUT private-provider-secret'),{transient:true})
  }
  const [one,two]=await Promise.all([f.post(f.a),f.post(f.b)])
  await Promise.all([f.wait(one),f.wait(two)])
  const failed=f.receive(one),done=f.receive(two)
  assert.equal(failed.accepted,false)
  assert.equal(failed.code,'timeout')
  assert.ok(!JSON.stringify(failed).includes('private-provider-secret'))
  assert.equal(done.state,'done')
  assert.equal(done.tokens,7)
  assert.ok(done.replySeq)
  assert.throws(()=>f.flow.resume(one.thread),Notice)
  await assert.rejects(f.act(two,'retry'),Notice)
  await assert.rejects(f.act(one,'retry',{confirmed:false}),Notice)
  await assert.rejects(f.act(one,'retry',{version:'stale'}),Notice)
  await assert.rejects(f.act(one,'retry',{session:'other',bindingId:f.room.workspace.route('other').bindingId}),Notice)
  const p=f.action(one,'retry')
  f.execute=null
  const results=await Promise.allSettled([f.control.act(p),f.control.act(p)])
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1,JSON.stringify(results))
  const replacement=results.find(x=>x.status==='fulfilled').value
  await f.wait(replacement)
  assert.equal(f.receive(one).nextRun,replacement.run)
  assert.equal(f.receive(replacement).previousRun,one.run)
  assert.equal(f.receive(replacement).state,'done')
  assert.equal(f.calls.filter(c=>c.member.id===f.b).length,1)
  assert.equal(f.calls.length,3)
})

test('native group delivery requires the exact request in the bound member branch',async t=>{
  const f=fixture(t)
  const ready=Promise.withResolvers(),release=Promise.withResolvers()
  f.execute=async({task,member,request,branch})=>{
    const session={id:branch,header:{origin:'side',parentSession:'main'},snapshotEvents:()=>events}
    const events=[{type:'user/message',data:{source:{rpcId:'unrelated'}}}]
    f.control.sending(task,member,request,{session})
    f.control.received(task.run,request,session)
    ready.resolve({session,events,request})
    await release.promise
  }
  const r=await f.post()
  const {session,events,request}=await ready.promise
  try{
    assert.equal(f.receive(r).state,'sending')
    assert.equal(f.receive(r).acceptedAt,null)
    const event={type:'user/message',seq:2,data:{source:{rpcId:request}}}
    events.push(event)
    const wrong={...session,header:{...session.header,parentSession:'other'}}
    f.room.group.monitor.observe(wrong,event)
    f.room.group.monitor.observe(session,{...event,data:{source:{rpcId:'other'}}})
    f.control.received(r.run,request,wrong)
    f.control.received(r.run,request,{...session,id:'elsewhere'})
    assert.equal(f.receive(r).accepted,false)
    // No prompt resolution, whenIdle or snapshot callback has happened yet.
    f.room.group.monitor.observe(session,event)
    const first=f.receive(r)
    assert.equal(first.state,'accepted')
    assert.ok(Number.isFinite(first.acceptedAt))
    assert.equal(first.replySeq,undefined)
    f.room.group.monitor.observe(session,event)
    f.control.received(r.run,request,session)
    assert.equal(f.receive(r).acceptedAt,first.acceptedAt)
    assert.equal(f.receive(r).version,first.version)
  }finally{release.resolve()}
  await f.wait(r)
  assert.equal(f.receive(r).state,'done')
})

test('an unacknowledged request cannot report a delivery even if a late reply was logged',async t=>{
  const f=fixture(t)
  const agent=f.agents.get('main')
  agent.session.snapshotEvents=()=>[{type:'user/message',data:{id:'in',source:{kind:'user'},content:[{type:'text',text:'核对资料'}]}}]
  const notices=[]
  agent.status='idle'
  agent.followup=m=>notices.push(m)
  let late
  f.execute=({task,member,request,branch})=>{
    const session={id:branch,header:{origin:'side',parentSession:'main'},
      snapshotEvents:()=>[{type:'user/message',data:{source:{rpcId:request}}}]}
    f.control.sending(task,member,request,{session})
    late=()=>f.control.received(task.run,request,session)
  }
  const [job]=JSON.parse(await f.room.group.delegate(agent,null,{tasks:[{member:'甲',task:'核对资料'}]},
    {callId:'late'},new AbortController().signal))
  assert.equal(job.status,'submitted')
  await f.wait(job)
  await f.room.group.dispatch.wake('main')
  assert.equal(notices.length,1)
  const [delivery]=JSON.parse(notices[0].content[0].text.split('\n')[1]).results
  assert.equal(delivery.run,job.run)
  assert.equal(delivery.status,'unconfirmed')
  assert.equal(delivery.receipt.state,'unconfirmed')
  assert.equal(delivery.receipt.accepted,false)
  assert.doesNotMatch(delivery.result,/交付 甲/)
  late()
  assert.equal(f.receive(job).acceptedAt,null)
})

test('approval never reports completion before a final decision and rejection does not erase the original reply',async t=>{
  const f=fixture(t)
  f.execute=({task,member,request,branch})=>{
    const session={id:branch,header:{origin:'side',parentSession:'main'}}
    f.control.sending(task,member,request,{session})
    f.room.group.monitor.observe(session,{type:'user/message',seq:1,data:{source:{rpcId:request}}})
  }
  const r=await f.post(f.a,{approval:true})
  await f.wait(r)
  assert.equal(f.receive(r).state,'approval')
  assert.equal(f.receive(r).acceptedAt,null)
  f.flow.approve(r.thread,r.run,'plan',true)
  await f.wait(r)
  const waiting=f.receive(r)
  assert.equal(waiting.state,'approval')
  assert.equal(waiting.label,'待确认交付')
  assert.ok(waiting.replySeq&&waiting.acceptedAt)
  f.flow.approve(r.thread,r.run,'final',false)
  assert.equal(f.receive(r).state,'rejected')
  assert.equal(f.receive(r).replySeq,waiting.replySeq)
  assert.equal(f.calls.length,1)
})

test('recovery seals a lost turn without replay, then checks the old branch and current grants',async t=>{
  const f=fixture(t)
  f.execute=()=>{throw new Notice('模型未确认')}
  const r=await f.post()
  await f.wait(r)
  f.db.sql("UPDATE threads SET status='recovering' WHERE id=?",r.thread)
  f.db.sql("UPDATE stages SET state='running' WHERE run=?",r.run)
  await f.flow.recover()
  assert.equal(f.calls.length,1)
  assert.equal(f.receive(r).state,'interrupted')
  const old=f.calls[0].branch
  f.agents.set(old,{status:'running'})
  await assert.rejects(f.act(r,'retry'),Notice)
  f.agents.delete(old)
  const p=f.action(r,'reassign',{target:f.b})
  f.db.save({...f.db.profiles().find(a=>a.id===f.b),enabled:false},models)
  await assert.rejects(f.control.act(p),Notice)
  await assert.rejects(f.act(r,'reassign',{target:f.b}),Notice)
  f.execute=null
  const next=await f.act(r,'reassign',{target:f.c})
  await f.wait(next)
  assert.equal(f.calls.at(-1).member.id,f.c)
})

test('progress, quote and native replies carry exact identities across injected context and interruptions',async t=>{
  const f=fixture(t)
  const a=await f.post(f.a,{text:'第一项'})
  await f.wait(a)
  const b=await f.post(f.a,{text:'另一项'})
  await f.wait(b)
  f.db.sql('INSERT INTO group_progress VALUES(?,?,?,?)',a.run,'progress','第一项已核对',Date.now())
  const key='m:'+f.receive(a).replySeq
  f.db.sql('INSERT INTO group_references VALUES(?,?,?,?)',b.run,'main',key,'reply')
  const prompt=(id,kind='user')=>({type:'user/message',data:{id,source:{kind},content:[{type:'text',text:id}]}})
  const answer=id=>({type:'assistant/message',data:{message:{id,content:[{type:'text',text:id}]}}})
  const events=[{type:'turn/start'},prompt('Q1'),prompt('ctx','runtime-context'),prompt('skill','skill-catalog'),
    prompt('clock','time-context'),answer('A1'),prompt('Q2'),answer('A2'),{type:'turn/end'},
    {type:'turn/start'},answer('unknown'),prompt('Q3'),prompt('other','internal'),answer('automated')]
  const feed=f.room.group.timeline('main',f.db.snapshot(f.team),events)
  const byKey=k=>feed.find(m=>m.key===k)
  const p=feed.find(m=>m.kind==='progress')
  assert.deepEqual([p.run,p.thread,p.anchor],[a.run,a.thread,'r:'+a.run])
  assert.equal(feed.find(m=>m.kind==='user'&&m.run===b.run).sourceKey,key)
  assert.equal(byKey('a:A1').originKey,'u:Q1')
  assert.equal(byKey('a:A2').originKey,'u:Q2')
  assert.equal(byKey('a:unknown').originKey,undefined)
  assert.equal(byKey('a:automated').originKey,undefined)
  assert.equal(f.room.group.timeline('other',f.db.snapshot(f.team)).length,0)
})

test('priority is bound to the exact job and receipt, never interrupts or resumes a paused request',async t=>{
  const f=fixture(t),release=Promise.withResolvers(),entered=Promise.withResolvers()
  f.execute=async()=>{if(f.calls.length===2)entered.resolve();await release.promise}
  const a=await f.post(f.a,{text:'第一项'}),b=await f.post(f.a,{text:'第二项'})
  try{
    await entered.promise
    assert.equal(f.receive(a).priority,'normal')
    await f.act(b,'pause')
    const p=f.action(b,'priority',{priority:'high',member:f.a})
    for(const change of [{member:f.b},{member:undefined},{thread:a.thread},{run:a.run},{priority:'__proto__'},
      {priority:'urgent'},{confirmed:false},{session:'other',bindingId:f.room.workspace.route('other').bindingId}]){
      await assert.rejects(f.control.act({...p,...change}),Notice)
    }
    const state=await f.control.act(p)
    assert.equal(state.priority,'high')
    assert.equal(f.receive(b).paused,true)
    assert.equal(f.receive(a).priority,'normal')
    assert.equal(f.receive(b).priority,'high')
    assert.equal(f.control.ordered([a,b])[0].run,b.run)
    await assert.rejects(f.control.act({...p,priority:'low'}),Notice)
    await f.act(a,'priority',{member:f.a,priority:'high'})
    assert.equal(f.control.ordered([a,b])[0].run,a.run)
    assert.equal(f.calls.length,2)
    assert.ok(f.calls.every(c=>!c.signal.aborted))
    await f.act(b,'continue')
  }finally{release.resolve()}
  await Promise.all([f.wait(a),f.wait(b)])
  assert.equal(f.receive(b).state,'done')
  await assert.rejects(f.act(b,'priority',{member:f.a,priority:'low'}),Notice)
})

test('pause holds downstream work and a mid-turn supplement runs exactly once on continue',async t=>{
  const f=fixture(t)
  const started=Promise.withResolvers(),finish=Promise.withResolvers()
  f.execute=async()=>{started.resolve();await finish.promise}
  const r=await f.post()
  await started.promise
  try{
    const pause=f.action(r,'pause')
    await f.control.act(pause)
    await assert.rejects(f.control.act(pause),Notice)
    assert.throws(()=>f.control.assertDispatch('main','r:'+r.run,r.run),Notice)
    await f.act(r,'supplement',{text:'补充表格'})
  }finally{finish.resolve()}
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(f.calls.length,1)
  assert.equal(f.receive(r).state,'paused')
  await f.act(r,'continue')
  await f.wait(r)
  assert.equal(f.receive(r).state,'done')
  assert.equal(f.calls.length,2)
  assert.match(f.calls[1].prompt,/补充表格/)
  assert.equal(f.receive(r).supplements[0].status,'done')
  const next=await f.act(r,'rework',{text:'只改标题'})
  await f.wait(next)
  assert.equal(f.receive(next).op,'rework')
  assert.match(f.calls[2].prompt,/只改标题/)
})

test('the native composer supplements exactly the selected active run even after a newer task for that same member',async t=>{
  const f=fixture(t),release=Promise.withResolvers(),entered=Promise.withResolvers()
  f.agents.get('main').status='running'
  f.execute=async()=>{
    if(f.calls.length===2)entered.resolve()
    await release.promise
  }
  const one=await f.post(f.a,{text:'封面与标题'})
  const two=await f.post(f.a,{text:'附录索引'})
  try{
    await entered.promise
    const note=f.action(one,'supplement',{member:f.a,text:'标题用小二号'})
    for(const patch of [{member:f.b},{member:null},{confirmed:false},{run:two.run},{thread:two.thread},
      {run:two.run,thread:two.thread},{session:'other',bindingId:f.room.workspace.route('other').bindingId}]){
      await assert.rejects(f.control.act({...note,...patch}),Notice)
    }
    const results=await Promise.allSettled([f.control.act(note),f.control.act(note)])
    const success=results.filter(r=>r.status==='fulfilled')
    assert.equal(success.length,1)
    const result=success[0].value
    assert.deepEqual(result,{member:f.a,thread:one.thread,run:one.run,noteId:f.receive(one).supplements[0].id,status:'queued'})
    assert.equal(f.receive(one).supplements.length,1)
    assert.equal(f.receive(two).supplements.length,0)
    const view=await f.room.sessionInfo('main')
    assert.equal(view.projects.length,2)
    assert.equal(view.group.find(m=>m.noteId===result.noteId).run,one.run)
  }finally{release.resolve()}
  await Promise.all([f.wait(one),f.wait(two)])
  assert.equal(f.calls.filter(c=>c.prompt.includes('标题用小二号')&&c.task.run===one.run).length,1)
  assert.equal(f.calls.filter(c=>c.prompt.includes('标题用小二号')&&c.task.run===two.run).length,0)
  assert.equal(f.receive(one).supplements[0].status,'done')
  await assert.rejects(f.act(one,'supplement',{member:f.a,text:'不应改投'}),Notice)
  assert.equal((await f.room.sessionInfo('main')).projects.length,2)
})

test('a selected approval task accepts an amendment without bypassing plan or final review',async t=>{
  const f=fixture(t)
  const one=await f.post(f.a,{text:'必须先审阅',approval:true})
  await f.wait(one)
  const p=f.action(one,'supplement',{member:f.a,text:'标题用小二号'})
  const saved=await f.control.act(p)
  assert.equal(saved.status,'queued')
  assert.match(f.db.detail(one.thread).waiting.details,/标题用小二号/)
  assert.equal(f.calls.length,0)
  f.flow.approve(one.thread,one.run,'plan',true)
  await f.wait(one)
  assert.equal(f.calls.length,1)
  assert.match(f.calls[0].prompt,/标题用小二号/)
  assert.equal(f.db.detail(one.thread).waiting.slot,'final')
  await assert.rejects(f.control.act(p),Notice)
  await assert.rejects(f.act(one,'supplement',{member:f.a,text:'不应跳过审批'}),Notice)
})

test('stop drains the owned request and approval is never inherited by a fresh run',async t=>{
  const f=fixture(t)
  const started=Promise.withResolvers()
  f.execute=async({signal})=>{
    started.resolve()
    await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))
  }
  const r=await f.post(f.a,{approval:true})
  await f.wait(r)
  await f.act(r,'supplement',{text:'核对数据'})
  assert.match(f.db.detail(r.thread).waiting.details,/核对数据/)
  f.flow.approve(r.thread,r.run,'plan',true)
  await started.promise
  await f.act(r,'stop')
  await f.wait(r)
  assert.equal(f.receive(r).state,'stopped')
  assert.equal(f.receive(r).replySeq,undefined)
  const next=await f.act(r,'retry')
  await f.wait(next)
  assert.equal(f.receive(next).state,'approval')
  assert.equal(f.calls.length,1)
})

test('a genuine delegated branch keeps the caller and root and respects sender revocation',async t=>{
  const f=fixture(t)
  const {db,room}=f
  const snap=db.snapshot(f.team)
  const actor=snap.agents.find(m=>m.id===f.leader)
  const user={type:'user/message',data:{id:'input',source:{kind:'user'},content:[{type:'text',text:'开始'}]}}
  const agent=f.agents.get('main')
  agent.session.snapshotEvents=()=>[user]
  f.execute=()=>{throw new Notice('NETWORK，请检查模型授权和连接')}
  const [result]=JSON.parse(await room.group.delegate(agent,null,{tasks:[{member:'甲',task:'检查结果'}]},
    {callId:'one'},new AbortController().signal))
  assert.equal(result.status,'submitted')
  assert.equal((await f.wait(result)).status,'blocked')
  const original=db.get("SELECT run,thread FROM team_session_runs WHERE kind='group'")
  assert.equal(f.receive(original).code,'network')
  await assert.rejects(f.act(original,'reassign',{target:f.leader}),Notice)
  const lead=()=>db.profiles().find(x=>x.id===actor.id)
  db.save({...lead(),allowDelegate:false},models)
  await assert.rejects(f.act(original,'retry'),Notice)
  db.save({...lead(),allowDelegate:true},models)
  f.execute=null
  const next=await f.act(original,'reassign',{target:f.b})
  await f.wait(next)
  const row=f.control.row('main',next.run)
  assert.equal(row.sender,f.leader)
  assert.equal(row.anchor,'u:input')
  assert.deepEqual(JSON.parse(row.chain),[f.leader,f.b])
  assert.equal(f.receive(next).state,'done')
})

test('a missing binding still seals a crashed native task and a stale serial node cannot be replaced',async t=>{
  const f=fixture(t)
  f.execute=()=>{throw new Notice('调用失败')}
  const r=await f.post()
  await f.wait(r)
  const p=f.action(r,'retry')
  f.room.group.plan={canReplace(){throw new Notice('已有后继工作')}}
  assert.deepEqual(f.receive(r).actions,[])
  await assert.rejects(f.control.act(p),Notice)
  f.db.sql("UPDATE threads SET status='recovering' WHERE id=?",r.thread)
  f.db.sql("DELETE FROM bindings WHERE session='main'")
  await f.flow.recover()
  assert.equal(f.db.detail(r.thread).status,'interrupted')
  assert.equal(f.calls.length,1)
})

function timedGroup(t,member,team){
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  const f=fixture(t)
  const update=(id,params)=>f.db.save({...f.db.profiles().find(p=>p.id===id),...params},models)
  update(f.a,member)
  update(f.team,team)
  const events=[]
  f.room.group.monitor.deadline=e=>events.push(e)
  return Object.assign(f,{events,tick:ms=>t.mock.timers.tick(ms)})
}

test('a group idle deadline renews on progress and rejects a late answer even before the timer callback',async t=>{
  const f=timedGroup(t,{idleTimeout:30},{timeout:90,idleTimeout:20})
  f.execute=({task,request})=>{
    assert.equal(currentDeadline(task.run,request).reason,'idle')
    f.tick(15000)
    assert.equal(markDeadlineProgress(task.run,request),true)
    f.tick(20001)
    assert.equal(markDeadlineProgress(task.run,request),false)
  }
  const r=await f.post()
  assert.equal((await f.wait(r)).status,'blocked')
  assert.equal(f.db.get('SELECT error FROM work_times WHERE run=?',r.run).error,'团队无进展超时（20 秒）')
  assert.deepEqual(f.events.map(e=>e.kind),['start','expired','failed'])
  assert.equal(f.events[1].reason,'idle')
  assert.equal(f.calls.length,1)
  assert.equal(currentDeadline(r.run,f.calls[0].request),undefined)
})

test('a verified continuation gets fresh step time without restarting the team budget',async t=>{
  const f=timedGroup(t,{retries:3,totalTimeout:50},{totalTimeout:20,retries:3})
  f.execute=call=>{
    if(!call.meta.resume){
      const error=acknowledge(f,call)
      f.tick(18000)
      throw error
    }
    call.meta.checkResume()
    const error=acknowledge(f,call)
    f.tick(3000)
    throw error
  }
  const r=await f.post()
  assert.equal((await f.wait(r)).status,'blocked')
  assert.equal(f.calls.length,2)
  const starts=f.events.filter(e=>e.kind==='start')
  assert.equal(starts.length,2)
  assert.equal(starts[1].started,starts[0].started)
  assert.equal(starts[1].deadline,starts[0].deadline)
  assert.equal(starts[1].attemptStarted-starts[0].attemptStarted,18000)
  assert.equal(f.events.find(e=>e.kind==='resuming').previousRequest,starts[0].request)
  assert.equal(f.db.get('SELECT error FROM work_times WHERE run=?',r.run).error,'团队分工总超时（20 秒）')
  assert.equal(f.events.at(-1).kind,'failed')
})

test('a safe continuation retains the absolute owner-extended total limit across a fresh request',async t=>{
  const start=1700000000000
  t.mock.timers.enable({apis:['Date'],now:start})
  const f=fixture(t)
  f.db.save({...f.db.profiles().find(p=>p.id===f.team),totalTimeout:20,retries:1},models)
  let grant,resumed,remaining
  f.execute=async call=>{
    const {task,request,meta}=call
    if(!meta.resume){
      const failure=acknowledge(f,call)
      t.mock.timers.tick(18000)
      grant=await f.room.group.monitor.extend({...f.keys,run:task.run,request,revision:0,minutes:15})
      t.mock.timers.tick(24000)
      throw failure
    }
    meta.checkResume()
    acknowledge(f,call)
    resumed=currentDeadline(task.run,request)
    t.mock.timers.tick(grant.deadlineAt-Date.now()-1)
    remaining=meta.deadline.remaining()
    t.mock.timers.tick(1)
    // Returning at the exact extended limit must not commit a late delivery.
  }
  const job=await f.post(),result=await f.wait(job)
  assert.equal(grant.deadlineAt,start+920000)
  assert.equal(f.calls.length,2)
  assert.notEqual(f.calls[0].request,f.calls[1].request)
  assert.equal(resumed.reason,'total')
  assert.equal(resumed.deadline,grant.deadlineAt)
  assert.equal(remaining,1)
  assert.equal(result.status,'blocked')
  assert.equal(f.db.get('SELECT error FROM work_times WHERE run=?',job.run).error,'团队分工总超时（920 秒）')
  assert.equal(result.messages.filter(m=>m.kind==='reply').length,0)
})

test('a recovered group cannot start a new attempt beyond its persisted assignment limit',async t=>{
  const f=timedGroup(t,{totalTimeout:50},{totalTimeout:15})
  f.flow.runtime.inspectRequest=()=>{throw Error('must not inspect an expired assignment')}
  f.execute=call=>{acknowledge(f,call);throw new Notice('暂未确认')}
  const r=await f.post()
  await f.wait(r)
  f.db.sql("UPDATE threads SET status='recovering' WHERE id=?",r.thread)
  f.db.sql("UPDATE stages SET state='running' WHERE run=?",r.run)
  f.db.sql('UPDATE work_times SET ended=NULL,error=NULL WHERE run=?',r.run)
  f.tick(20000)
  await f.flow.recover()
  assert.equal((await f.wait(r)).status,'blocked')
  assert.equal(f.calls.length,1)
  assert.equal(f.db.get('SELECT error FROM work_times WHERE run=?',r.run).error,'团队分工总超时（15 秒）')
})

test('a DSH supplement admits validated file and image references once for one exact member branch',async t=>{
  const f=fixture(t),release=Promise.withResolvers(),entered=Promise.withResolvers()
  f.execute=async()=>{if(f.calls.length===2)entered.resolve();await release.promise}
  const one=await f.post(f.a,{text:'封面与标题'})
  const two=await f.post(f.a,{text:'附录索引'})
  try{
    await entered.promise
    const sender=f.agents.get('main')
    let def
    sender.ctx={commands:{register:definition=>{def=definition;return ()=>{}}}}
    f.room.sessions.install(sender,f.team)
    const note=f.action(one,'supplement',{member:f.a,text:'核对封面',requestId:'cover-1'})
    const attachments=[
      {type:'image',attachment:{attachmentId:'img',name:'封面.png',bytes:3,mediaType:'image/png'}},
      {type:'file',attachment:{attachmentId:'doc',name:'设计.md',bytes:3,mediaType:'text/plain'}}
    ]
    const send=(patch={},source='user')=>def.handler({agent:sender,rawInput:JSON.stringify({...note,...patch}),
      attachments,signal:new AbortController().signal,source:{kind:source}})
    f.room.ctx.get=key=>key==='attachments'?{readImage:async()=>({data:Buffer.from('abc')}),
      async *readFileStream(){yield Buffer.from('xyz')}}:undefined
    await assert.rejects(f.control.act({...note,attachments}),/输入框上传/)
    assert.notEqual((await send({},'agent')).kind,'success')
    assert.notEqual((await send({member:f.b})).kind,'success')
    assert.match((await send()).text,/不支持图片/)
    assert.equal(f.control.notes(one.run).length,0)
    f.room.runtime.catalog=async()=>models.map(m=>({...m,image:true}))
    const sent=await send()
    assert.equal(sent.kind,'success',sent.text)
    assert.equal(JSON.parse((await send()).text).noteId,JSON.parse(sent.text).noteId)
    assert.notEqual((await send({text:'替换'})).kind,'success')
    assert.equal(f.control.notes(one.run,false).length,0)
    assert.equal(f.control.notes(one.run).length,1)
    assert.equal(f.control.notes(two.run).length,0)
    const [queued]=f.control.notes(one.run)
    assert.deepEqual(queued.parts,[attachments[0]])
    const path=queued.body.match(/"([\w/-]+设计\.md)"/u)?.[1]
    assert.match(path,/^shared\/note-[a-f\d-]+-设计\.md$/u)
    assert.equal(readFileSync(join(f.db.detail(one.thread).cwd,path),'utf8'),'xyz')
    assert.doesNotMatch(f.receive(one).supplements[0].text,/shared\//)
    assert.match(f.control.notes(one.run)[0].body,/封面.png、设计.md/)
    assert.equal(f.db.all('SELECT note FROM group_note_media').length,1)
  }finally{release.resolve()}
  await Promise.all([f.wait(one),f.wait(two)])
  const calls=f.calls.filter(c=>c.meta?.noteParts?.length)
  assert.equal(calls.length,1)
  assert.equal(calls[0].task.run,one.run)
  assert.equal(f.receive(one).supplements[0].status,'done')
})
