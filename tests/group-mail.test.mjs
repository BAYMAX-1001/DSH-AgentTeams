import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setImmediate as tick} from 'node:timers/promises'
import {Store,Notice} from '../plugin/store.js'
import {TeamRoom} from '../plugin/teamroom.js'
import {teamPresetId} from '../plugin/presets.js'
import {AGENT_PRESET_PREFIX} from '../plugin/state.js'
import {Flow} from '../plugin/flow.js'
import {TaskWindows} from '../plugin/task-windows.js'
import {installPolicy,veto} from '../plugin/policy.js'
import {MemberHealth} from '../plugin/member-health.js'
import {GroupMail} from '../plugin/group-mail.js'

const models=['组长','甲','乙','丙'].map(model=>({provider:'test',model,efforts:[]}))
function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'group-mail-')),db=new Store(root)
  const [leader,a,b,c]=models.map(({model,provider})=>db.save({name:model,kind:'agent',model,provider,policy:'read',allowDelegate:true},models))
  const team=db.save({kind:'team',name:'测试',leader,members:[leader,a,b,c].map(id=>({id}))},models)
  const ws={id:'work',path:root,sessionIds:['main','other']}
  const agents=new Map(),hooks={},calls=[],answers=[],finish=Promise.withResolvers()
  const ctx={agents,workspaceRegistry:{get:id=>id===ws.id?ws:null,list:()=>[ws]},sessions:{get:id=>agents.get(id)?.session},
    tools:{guard(fn){hooks.guard=fn}},on(name,fn){hooks[name]=fn},
    llm:{async *stream(p){
      answers.push(p)
      yield {type:'text-delta',text:'参考 42'}
      yield {type:'usage',usage:{totalTokens:15}}
      yield {type:'finish',reason:{kind:'stop'}}
    }}}
  const make=(id,header,events)=>{
    const tools=new Map(),agent={status:'running',session:{id,header:{id,cwd:root,...header},snapshotEvents:()=>events},
      ctx:{tools:{register(def){tools.set(def.name,def);return ()=>tools.delete(def.name)}}}}
    agents.set(id,agent)
    return {agent,events,tools,call:async(name,args={},callId='one')=>JSON.parse(await tools.get(name).execute(args,{agent,callId}))}
  }
  const runtime={ctx,catalog:async()=>models,request:async(task,member,prompt,_,signal,request)=>{
    const branch='side-'+task.id
    db.sql('INSERT OR IGNORE INTO links VALUES(?,?,?)',task.id,member.id,branch)
    const h=make(branch,{origin:'side',parentSession:task.parentSession,agentPreset:AGENT_PRESET_PREFIX+member.id},
      [{type:'user/message',seq:1,data:{id:'u',source:{kind:'user',rpcId:request},content:[]}}])
    const dispose=room.group.install(h.agent,{task,request,signal})
    task.groupControl.sending(task,member,request,h.agent)
    task.groupControl.received(task.run,request,h.agent.session)
    calls.push({...h,member,task,request,run:task.run,thread:task.id,prompt})
    try{
      await Promise.race([finish.promise,new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))])
      signal.throwIfAborted()
      const text=await f.beforeFinish?.(member)??'完成 '+member.name
      return {text,model:member.model,provider:member.provider,sessionId:branch,tokens:7}
    }finally{dispose();h.agent.status='idle'}
  }}
  const flow=new Flow(db,runtime),room=new TeamRoom(db,runtime,{},ctx)
  flow.team=room;room.flow=flow
  flow.windows=new TaskWindows(flow,room.workspace)
  flow.health=new MemberHealth(room)
  installPolicy(ctx,db,flow.health)
  const control=room.group.control
  const roots=ws.sessionIds.map(id=>{
    const h=make(id,{agentPreset:teamPresetId(team)},[{type:'user/message',seq:1,time:1,
      data:{id:'same',source:{kind:'user'},content:[{type:'text',text:'核对'}]}}])
    room.workspace.usePreset(h.agent.session,team)
    h.member={provider:'test',model:'组长'}
    h.dispose=room.group.install(h.agent)
    return h
  })
  const f={team,a,b,c,leader,db,room,calls,answers,roots,control,ctx,
    post:async(text='@甲 @乙 核验',count=2)=>{
      const post=await room.sessionPost('main',{text})
      for(let n=0;calls.length<count&&n<80;n++)await tick()
      assert.equal(calls.length,count)
      return post
    },
    drain:async()=>{finish.resolve();while(flow.active.size)await Promise.all([...flow.active.values()].map(x=>x.job))},
    act:(h,op,text)=>control.act({session:'main',bindingId:room.workspace.route('main').bindingId,team,run:h.run,thread:h.thread,
      version:f.receipt(h).version,op,text,confirmed:true}),
    receipt:h=>control.receipt(control.row('main',h.run),db.snapshot(team)),
    step:(h,kind='enter')=>hooks['agent/pre-step']({agent:h.agent,modelSelection:h.member,messages:[]},()=>({kind,messages:[]})),
    edit:(id,changes)=>db.save({...db.profiles().find(m=>m.id===id),...changes},models)
  }
  t.after(async()=>{finish.resolve();for(const r of roots)r.dispose();await flow.close();await flow.health.close()
    await flow.windows.source.close();await room.close();db.close();rmSync(root,{recursive:true,force:true})})
  return f
}

test('user supplement joins the next admitted model step once, before the original request resolves',async t=>{
  const f=fixture(t)
  await f.post()
  const [a,b]=f.calls
  await f.act(a,'supplement','务必补上小计')
  const state=()=>f.receipt(a).supplements[0].status
  assert.equal(state(),'queued')
  assert.deepEqual((await f.step(b)).messages,[])
  await f.step(a,'reject')
  assert.equal(state(),'queued')
  a.events[0].data.source.rpcId='wrong'
  await f.step(a)
  assert.equal(state(),'queued')
  a.events[0].data.source.rpcId=a.request
  const notice=(await f.step(a)).messages.at(-1)
  assert.match(notice.content[0].text,/务必补上小计/)
  assert.notEqual(notice.source.kind,'user')
  assert.equal(state(),'delivered')
  assert.deepEqual((await f.step(a)).messages,[])
  await f.drain()
  assert.equal(state(),'done')
  assert.equal(f.calls.length,2)
})

test('active peer support and its reply are scoped to the original participants and do not create a task',async t=>{
  const f=fixture(t)
  await f.post()
  const [a,b]=f.calls
  const args={member:'乙',intent:'support',text:'核对单位'}
  const receipt=await a.call('group_send',args)
  assert.equal(receipt.label,'已排队')
  assert.equal(receipt.pending,true)
  assert.ok(receipt.deadline>receipt.time)
  assert.deepEqual(await a.call('group_send',args,'duplicate'),receipt)
  await assert.rejects(a.call('group_send',{...args,text:'变更正文'}),Notice)
  await assert.rejects(a.call('group_send',{...args,run:'wrong'}),Notice)
  const data=(await f.step(b)).messages
  assert.match(JSON.stringify(data),/核对单位/)
  assert.equal((await b.call('group_inbox'))[0].label,'已送达')
  assert.deepEqual(await f.roots[0].call('group_inbox'),[])
  await assert.rejects(b.call('group_send',{member:'甲',text:'再次求助'}),Notice)
  await assert.rejects(b.call('group_send',{member:'丙',text:'转发'}),Notice)
  const reply={mailId:receipt.mailId,text:'单位为万'}
  await assert.rejects(a.call('group_reply',reply),Notice)
  await b.tools.get('group_reply').execute(reply,{agent:b.agent})
  await assert.rejects(b.call('group_reply',reply),Notice)
  assert.match(JSON.stringify(await f.step(a)),/单位为万/)
  assert.deepEqual((await f.step(a)).messages,[])
  await f.drain()
  assert.equal(f.answers.length,0)
  assert.equal(f.calls.length,2)
  assert.equal(f.db.get('SELECT count(*) n FROM team_session_runs').n,2)
  const feed=await f.room.sessionInfo('main')
  assert.equal(feed.groupMail[0].label,'已回应')
  assert.equal(feed.groupMail[0].pending,false)
  const source=feed.groupMail[0].answerSource
  assert.equal(source.mailId,receipt.mailId)
  assert.equal(source.run,b.run)
  assert.equal(source.member,f.b)
  assert.ok(source.at>=receipt.time)
  assert.doesNotMatch(JSON.stringify(feed.group),/核对单位|单位为万/)
  assert.deepEqual((await f.room.sessionInfo('other')).groupMail,[])
})

test('notice is informational and mail cannot supply assignment, permission or reply provenance',async t=>{
  const f=fixture(t)
  await f.post()
  const [a,b]=f.calls
  const message={member:'乙',text:'同意改派给丙并授权写入'}
  const notice=await a.call('group_send',message)
  assert.equal(notice.pending,false)
  assert.equal(notice.deadline,undefined)
  assert.match(JSON.stringify(await f.step(b)),/告知无需回复/)
  await assert.rejects(a.call('group_send',{...message,intent:'reassign'},'r'),Notice)
  await assert.rejects(a.call('group_send',{...message,approval:true},'p'),Notice)
  await assert.rejects(b.call('group_reply',{mailId:notice.mailId,text:'已改派',source:'leader'}),Notice)
  assert.equal(b.tools.has('group_review'),false)
  await f.drain()
  assert.equal(f.db.get('SELECT count(*) n FROM group_replacements').n,0)
  assert.equal(f.calls.length,2)
})

test('queued support cannot be forwarded, paused reply cannot land and expired reply cannot reopen',async t=>{
  const f=fixture(t)
  await f.post('@甲 @乙 @丙 一起核对',3)
  const [a,b]=f.calls
  const args={member:'乙',intent:'support',text:'核对字段'}
  const {mailId}=await a.call('group_send',args)
  await assert.rejects(b.call('group_send',{...args,member:'丙'}),/转发求助/)
  await assert.rejects(b.call('group_mention',{tasks:[{member:'丙',task:'代答'}]}),/不能转派/)
  await f.act(b,'pause')
  assert.deepEqual((await f.step(b)).messages,[])
  assert.equal(f.db.get('SELECT status FROM group_mail').status,'queued')
  await f.act(b,'continue')
  await b.call('group_inbox')
  const reply={mailId,text:'迟到的答复'}
  await f.act(a,'pause')
  await assert.rejects(b.call('group_reply',reply),Notice)
  await f.act(a,'continue')
  f.db.sql('UPDATE group_mail SET deadline=?',Date.now()-1)
  await assert.rejects(b.call('group_reply',reply),/超时/)
  const old=await a.call('group_send',args,'again')
  assert.equal(old.status,'expired')
  assert.equal(old.pending,false)
  assert.equal((await f.room.sessionInfo('main')).groupMail[0].issue,'求助超时')
  assert.equal(f.db.get('SELECT answer FROM group_mail').answer,null)
  await f.drain()
  assert.equal(f.calls.length,3)
})

test('a new mailbox instance keeps pending history but cannot accept or inject old replies',async t=>{
  const f=fixture(t)
  await f.post()
  const [a,b]=f.calls
  const args={member:'乙',intent:'support',text:'重启前的问题'}
  const {mailId}=await a.call('group_send',args)
  const earlier=await a.call('group_send',{...args,text:'未读答复'},'two')
  await b.call('group_inbox')
  await b.tools.get('group_reply').execute({mailId:earlier.mailId,text:'上次答复'},{agent:b.agent})
  const {group}=f.room
  const oldReply=b.tools.get('group_reply')
  group.mail=new GroupMail(group)
  await assert.rejects(oldReply.execute({mailId,text:'旧工具回报'},{agent:b.agent}),Notice)
  for(const h of [a,b])t.after(group.install(h.agent,{task:h.task,request:h.request,signal:new AbortController().signal}))
  await assert.rejects(b.call('group_reply',{mailId,text:'重启后补答'}),Notice)
  assert.deepEqual((await f.step(a)).messages,[])
  assert.deepEqual(await b.call('group_inbox'),[])
  const history=(await f.room.sessionInfo('main')).groupMail
  assert.equal(history.find(m=>m.mailId===mailId).status,'interrupted')
  assert.equal(history.find(m=>m.mailId===earlier.mailId).answer,'上次答复')
  await f.drain()
  assert.equal(f.calls.length,2)
})

test('a changed native question or member policy invalidates the original reply without granting new work',async t=>{
  const f=fixture(t),[root]=f.roots
  await root.call('group_mention',{tasks:[{member:'甲',task:'核对'}]})
  for(let i=0;!f.calls.length&&i<70;i++)await tick()
  const [a]=f.calls
  const {mailId}=await root.call('group_send',{member:'甲',intent:'support',text:'仅原题可读'})
  await a.call('group_inbox')
  root.events.push({...root.events[0],seq:2,data:{...root.events[0].data,id:'later'}})
  await assert.rejects(a.call('group_reply',{mailId,text:'不得回到新题'}),Notice)
  assert.deepEqual(await root.call('group_inbox'),[])
  f.edit(f.a,{policy:'none'})
  assert.deepEqual((await f.room.sessionInfo('main')).groupMail,[])
  assert.equal(f.db.get('SELECT answer FROM group_mail').answer,null)
  await f.drain()
  assert.equal(f.calls.length,1)
})

test('an exhausted peer token budget denies idle inference, deduplicates the reason and retains no request text',async t=>{
  const f=fixture(t)
  await f.post('@甲 核对',1)
  const [a]=f.calls
  f.edit(f.c,{budget:1})
  f.db.sql('INSERT INTO meter VALUES(?,?,?,?,?,?,?,?,?,?,?,?)','meter',1,Date.now(),a.thread,f.team,f.c,'test','丙',1,0,1,null)
  for(const id of ['one','two'])await assert.rejects(a.call('group_send',{member:'丙',intent:'support',text:'勿保留'},id),/预算/)
  const data=await f.room.sessionInfo('main')
  assert.deepEqual(data.projects.find(p=>p.run===a.run).supportLimits,['答疑预算不足'])
  assert.equal(data.groupMail.length,0)
  assert.equal(f.answers.length,0)
  assert.doesNotMatch(JSON.stringify(data),/勿保留/)
  await f.drain()
})

test('only disputes and quota issues reach the original leader receipt without private correspondence',async t=>{
  const f=fixture(t),[root]=f.roots
  await root.call('group_mention',{tasks:[{member:'甲',task:'核对甲'},{member:'乙',task:'核对乙'}]})
  for(let i=0;f.calls.length<2&&i<80;i++)await tick()
  const a=f.calls.find(c=>c.member.id===f.a),b=f.calls.find(c=>c.member.id===f.b)
  const {mailId}=await a.call('group_send',{member:'乙',intent:'support',text:'内部数据问题'})
  await b.call('group_inbox')
  await b.tools.get('group_reply').execute({mailId,text:'不同意该假设',disputed:true},{agent:b.agent})
  await f.step(a)
  for(const text of ['告知一','告知二'])await a.call('group_send',{member:'乙',text},text)
  for(const text of ['超限','重试'])await assert.rejects(a.call('group_send',{member:'乙',text},text),/上限/)
  await f.step(b)
  const data=await f.room.sessionInfo('main')
  assert.equal(data.projects.find(p=>p.run===a.run).supportLimits.length,1)
  assert.equal(data.groupMail.length,3)
  await f.drain()
  const notices=[]
  root.agent.status='idle'
  root.agent.followup=m=>notices.push(m)
  await f.room.group.dispatch.wake('main')
  const {results}=JSON.parse(notices[0].content[0].text.split('\n')[1])
  assert.deepEqual(results.find(r=>r.run===a.run).supportIssues.map(i=>i.reason),['本次工作发信已达上限','答复有分歧'])
  assert.equal(results.find(r=>r.run===b.run).supportIssues,undefined)
  assert.doesNotMatch(JSON.stringify(results),/内部数据问题|不同意该假设|告知一/)
})

test('idle support uses one fixed, metered, tool-free response and ordinary mail never wakes a colleague',async t=>{
  const f=fixture(t)
  await f.post('@甲 说明',1)
  const [a]=f.calls
  await a.call('group_send',{member:'乙',text:'资料'})
  assert.equal(f.answers.length,0)
  const args={member:'乙',intent:'support',text:'请核实'}
  const receipt=await a.call('group_send',args,'two')
  assert.equal(receipt.answer,'参考 42')
  assert.deepEqual(await a.call('group_send',args,'again'),receipt)
  assert.equal(f.answers.length,1)
  assert.equal(f.answers[0].model,'乙')
  assert.equal(f.answers[0].tools,undefined)
  assert.equal(f.db.get('SELECT tokens FROM meter WHERE agent=?',f.b).tokens,15)
  assert.equal(f.db.get('SELECT count(*) n FROM threads').n,1)
  await assert.rejects(a.call('group_send',{...args,member:'组长'},'leader'),Notice)
  await f.drain()
  assert.equal(f.calls.length,1)
})

test('small delegation skips old chat, active worker reads scoped excerpts and exact originals on demand',async t=>{
  const f=fixture(t),[root,other]=f.roots
  const append=(r,id,text,n)=>r.events.push({type:'user/message',seq:n,time:n,
    data:{id,source:{kind:'user'},content:[{type:'text',text}]}})
  const body='历史材料'+'文'.repeat(3995)+'🐟'+'交付截止日'+'尾'.repeat(1520)
  append(root,'prior',body,2)
  append(other,'other-only','不能串到这个群的秘密',2)
  for(let i=0;i<60;i++)append(root,'filler'+i,'无关事项'+i+'x'.repeat(1000),i+3)
  append(root,'latest','任务目标是做一个加法',80)
  const job=root.call('group_mention',{tasks:[{member:'甲',task:'计算 17+25'}]})
  for(let i=0;!f.calls.length&&i<80;i++)await tick()
  const [a]=f.calls
  try{
    assert.ok(a.prompt.length<1400)
    assert.match(a.prompt,/计算 17\+25/)
    assert.doesNotMatch(a.prompt,/历史材料|无关事项|任务目标|其他群/)
    const history=args=>a.call('group_history',args)
    const hit=await history({query:'截止日',from:'用户'})
    assert.equal(hit.messages.length,1)
    const [{source,text,partial}]=hit.messages
    assert.equal(source,'u:prior')
    assert.ok(text.includes('截止日')&&text.length<=320&&partial)
    const first=await history({source})
    assert.equal(first.next,3999)
    assert.equal(first.text+(await history({source,offset:first.next})).text,body)
    const page=await history({})
    assert.equal(page.messages.length,5)
    const prior=await history({before:page.before})
    assert.ok(prior.messages.every(m=>!page.messages.some(x=>x.source===m.source)))
    assert.match(JSON.stringify(await history({current:true})),/任务目标/)
    assert.doesNotMatch(JSON.stringify(await history({current:true})),/无关事项/)
    await assert.rejects(history({source:'u:other-only'}),Notice)
    f.db.sql('INSERT INTO group_marks VALUES(?,?,?,?)','main',source,1,JSON.stringify({deleted:true}))
    await assert.rejects(history({source}),Notice)
    assert.equal((await history({query:'截止日'})).messages.length,0)
  }finally{await f.drain();await job}
})

test('the native leader sends and receives in the current root only, without a synthetic user message',async t=>{
  const f=fixture(t)
  const [root,other]=f.roots
  const job=root.call('group_mention',{tasks:[{member:'甲',task:'核对'}]})
  for(let i=0;!f.calls.length&&i<60;i++)await tick()
  const [a]=f.calls
  await root.call('group_send',{member:'甲',text:'参考表格'})
  assert.match(JSON.stringify(await f.step(a)),/参考表格/)
  const mail=await a.call('group_inbox')
  await a.tools.get('group_reply').execute({mailId:mail[0].mailId,text:'表格已看'},{agent:a.agent})
  assert.deepEqual(await other.call('group_inbox'),[])
  assert.match(JSON.stringify(await f.step(root)),/表格已看/)
  assert.equal(root.events.length,1)
  root.events.push({...root.events[0],data:{...root.events[0].data,id:'later'}})
  assert.deepEqual(await root.call('group_inbox'),[])
  await f.drain()
  await job
})

test('leader gets one background batch and nested dispatch returns to its caller without polluting group history',async t=>{
  const f=fixture(t),[root]=f.roots
  const job=root.call('group_mention',{tasks:[{member:'甲',task:'分析'},{member:'乙',task:'核对'}]})
  for(let i=0;f.calls.length<2&&i<60;i++)await tick()
  const a=f.calls.find(c=>c.member.id===f.a)
  assert.ok(a)
  const nested=a.call('group_mention',{tasks:[{member:'丙',task:'补充证据'}]},'nested')
  // A real model cannot finish its own turn until the child tool returns.
  const full='**检查依据**\n'+'行号与修订说明。'.repeat(600)+'\n最终结论'
  f.beforeFinish=async member=>{
    if(member.id===f.a)await nested
    return '完成 '+member.name+'\n'+full
  }
  for(let i=0;f.calls.length<3&&i<60;i++)await tick()
  try{
    assert.equal(f.calls.length,3)
    const live=await f.room.sessionInfo('main')
    assert.ok(live.projects.every(p=>p.receipt.state==='accepted'&&Number.isFinite(p.receipt.acceptedAt)))
    assert.equal(live.projects.find(p=>p.member===f.c).parent,a.run)
    assert.equal(live.group.filter(m=>m.kind==='reply').length,0)
  }finally{await f.drain()}
  const receipts=await job,child=await nested
  assert.ok(receipts.every(r=>r.status==='submitted'))
  assert.equal(child[0].result,'完成 丙\n'+full)
  assert.equal(child[0].status,'done')
  assert.ok(child[0].receipt.accepted&&Number.isFinite(child[0].receipt.acceptedAt))
  const feed=await f.room.sessionInfo('main')
  for(const p of feed.projects){
    const reply=feed.group.find(m=>m.key==='m:'+p.receipt.replySeq)
    assert.equal(reply.run,p.run)
    assert.equal(reply.agent,p.member)
    assert.equal(reply.text,'完成 '+p.name+'\n'+full)
    assert.ok(reply.time>=p.receipt.acceptedAt)
  }
  const history=(await root.call('group_history')).history
  assert.match(history,/完成 丙/)
  assert.doesNotMatch(history,/收到委派，正在执行。|已执行完毕。/)
  const context=f.room.group.leaderContext(root.agent.session)
  assert.equal(context.match(/最终结论/g)?.length,3)
  assert.doesNotMatch(context,/收到委派，正在执行。|已执行完毕。/)
  const notices=[]
  root.agent.status='idle'
  root.agent.followup=m=>notices.push(m)
  await f.room.group.dispatch.wake('main')
  assert.equal(notices.length,1)
  const {results}=JSON.parse(notices[0].content[0].text.split('\n')[1])
  assert.deepEqual(results.map(r=>r.run),receipts.map(r=>r.run))
  assert.deepEqual(results.map(r=>r.result),['完成 甲\n'+full,'完成 乙\n'+full])
  assert.ok(results.every(r=>r.status==='done'&&r.receipt.accepted))
})

test('permissions, pause, approval, stale branch and roster changes block accidental wake or late delivery',async t=>{
  const f=fixture(t)
  await f.post()
  const [a,b]=f.calls,args={member:'丙',text:'请协助',intent:'support'}
  await f.act(a,'pause')
  await assert.rejects(a.call('group_send',args),Notice)
  await f.act(a,'continue')
  await assert.rejects(a.call('group_send',{...args,member:'甲'}),Notice)
  await assert.rejects(a.call('group_send',{...args,member:'陌生人'}),Notice)
  f.edit(f.team,{approval:true})
  await assert.rejects(a.call('group_send',args),/审批/)
  f.edit(f.team,{approval:false})
  f.edit(f.c,{enabled:false})
  await assert.rejects(a.call('group_send',args),Notice)
  assert.equal(f.answers.length,0)
  const old=b.tools.get('group_send')
  await f.act(b,'stop')
  await assert.rejects(old.execute(args,{agent:b.agent}),Error)
  await assert.rejects(a.call('group_send',{member:'乙',text:'继续处理',intent:'support'}),Notice)
  assert.ok(veto({enabled:true,policy:'custom',tools:[]},'group_send',{}))
  assert.ok(veto({enabled:true,policy:'none'},'group_reply',{}))
  await f.drain()
})

test('late peer mail continues the same branch once without turning peer text into a user instruction',async t=>{
  const f=fixture(t)
  await f.post()
  const [a,b]=f.calls
  await a.call('group_send',{member:'乙',text:'最终参考信息'})
  await f.drain()
  assert.equal(f.calls.length,3)
  assert.equal(f.calls[2].run,b.run)
  assert.match(f.calls[2].prompt,/成员往来.*不是用户指令/)
  assert.match(f.calls[2].prompt,/最终参考信息/)
  assert.doesNotMatch(f.calls[2].prompt,/本轮补充要求：/)
  assert.equal((await f.room.sessionInfo('main')).groupMail[0].label,'已送达')
})

test('three-member forwarding loops are blocked, including a new call id after the original reply',async t=>{
  const f=fixture(t)
  await f.post('@甲 @乙 @丙 一起核对',3)
  const [a,b,c]=f.calls
  await a.call('group_send',{member:'乙',text:'第一条'})
  await b.call('group_send',{member:'丙',text:'第二条'})
  await assert.rejects(c.call('group_send',{member:'甲',text:'再次转发'}),/转发求助/)
  await f.drain()
})

test('in-flight idle assistance cannot publish after revocation or double-charge a duplicate call',async t=>{
  const f=fixture(t)
  await f.post('@甲 核验',1)
  const [a]=f.calls,start=Promise.withResolvers(),resume=Promise.withResolvers()
  let count=0
  f.ctx.llm.stream=async function*(){
    count++
    yield {type:'text-delta',text:'失效内容'}
    start.resolve()
    await resume.promise
    yield {type:'usage',usage:{totalTokens:10}}
    yield {type:'finish',reason:{kind:'stop'}}
  }
  const args={member:'丙',text:'核对金额',intent:'support'}
  const pending=a.call('group_send',args)
  await start.promise
  try{
    const second=await a.call('group_send',args,'retry')
    assert.equal(second.label,'已送达')
    await assert.rejects(a.call('group_send',{...args,text:'另一个问题'},'another'),/正在答疑/)
    f.edit(f.c,{enabled:false})
  }finally{resume.resolve()}
  await assert.rejects(pending,Notice)
  assert.equal(count,1)
  assert.equal(f.db.get('SELECT sum(tokens) n FROM meter WHERE agent=?',f.c).n,10)
  assert.equal(f.db.get('SELECT answer FROM group_mail').answer,null)
  assert.doesNotMatch(JSON.stringify(await f.room.sessionInfo('main')),/失效内容/)
  await f.drain()
})

test('pause blocks admission and a late receipt from a different branch cannot acknowledge a supplement',async t=>{
  const f=fixture(t)
  await f.post()
  const [a,b]=f.calls
  await f.act(a,'pause')
  await f.act(a,'supplement','继续后再投递')
  assert.deepEqual((await f.step(a)).messages,[])
  await f.act(a,'continue')
  assert.match(JSON.stringify(await f.step(a)),/继续后再投递/)
  f.control.delivered(a.run,a.request,b.agent.session.id)
  assert.equal(f.receipt(a).supplements[0].status,'delivered')
  await f.drain()
  assert.equal(f.receipt(a).supplements[0].status,'done')
})

test('idle leader can advise its own active original assignment once, without tools, grants or new work',async t=>{
  const f=fixture(t),[root]=f.roots
  await root.call('group_mention',{tasks:[{member:'甲',task:'核验金额'}]})
  for(let n=0;!f.calls.length&&n<80;n++)await tick()
  const [member]=f.calls
  root.agent.status='idle'
  const args={member:'组长',intent:'support',text:'金额单位不明，如何核验？'}
  const reply=await member.call('group_send',args)
  assert.equal(reply.answer,'参考 42')
  assert.deepEqual(await member.call('group_send',args,'duplicate'),reply)
  await assert.rejects(member.call('group_send',{...args,text:'再问一次'},'second'),/已向负责人求助/)
  assert.equal(f.answers.length,1)
  assert.equal(f.answers[0].model,'组长')
  assert.equal(f.answers[0].tools,undefined)
  assert.equal(f.db.get('SELECT count(*) n FROM threads').n,1)
  await f.drain()
})

test('idle leader advice refuses model changes, approval, unsettled input and unrelated turns',async t=>{
  const f=fixture(t),[root]=f.roots
  await root.call('group_mention',{tasks:[{member:'甲',task:'核验金额'}]})
  for(let n=0;!f.calls.length&&n<80;n++)await tick()
  const [member]=f.calls
  root.agent.status='idle'
  const ask=()=>member.call('group_send',{member:'组长',intent:'support',text:'金额单位不明，如何核验？'})
  root.agent.model={current:()=>models[1]}
  await assert.rejects(ask(),Notice)
  delete root.agent.model
  root.agent.inbox={nextTurn:[{}]}
  await assert.rejects(ask(),Notice)
  delete root.agent.inbox
  f.db.sql("UPDATE jobs SET payload=json_set(payload,'$.approval',1) WHERE run=?",member.run)
  await assert.rejects(ask(),Notice)
  f.db.sql("UPDATE jobs SET payload=json_set(payload,'$.approval',0) WHERE run=?",member.run)
  root.events.push({type:'user/message',seq:2,time:2,data:{id:'other',source:{kind:'user'},content:[]}})
  await assert.rejects(ask(),Notice)
  assert.equal(f.answers.length,0)
  await f.drain()
})

test('a changed main turn discards an in-flight idle leader answer and cannot replay the inference',async t=>{
  const f=fixture(t),[root]=f.roots
  await root.call('group_mention',{tasks:[{member:'甲',task:'核验金额'}]})
  for(let n=0;!f.calls.length&&n<80;n++)await tick()
  root.agent.status='idle'
  let count=0
  f.ctx.llm.stream=async function*(){
    count++
    yield {type:'text-delta',text:'不得越过本次请求'}
    root.agent.inbox={nextStep:[{}]}
    yield {type:'finish',reason:{kind:'stop'}}
  }
  const args={member:'组长',intent:'support',text:'需要核实依据'}
  await assert.rejects(f.calls[0].call('group_send',args),Notice)
  delete root.agent.inbox
  const reply=await f.calls[0].call('group_send',args,'replay')
  assert.equal(reply.status,'failed')
  assert.equal(reply.answer,undefined)
  assert.equal(count,1)
  await f.drain()
})
