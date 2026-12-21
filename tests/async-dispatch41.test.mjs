import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setImmediate as tick} from 'node:timers/promises'
import {Store,Notice} from '../plugin/store.js'
import {Flow} from '../plugin/flow.js'
import {TeamRoom} from '../plugin/teamroom.js'
import {teamPresetId} from '../plugin/presets.js'
import {installPolicy} from '../plugin/policy.js'
import {resultTurn} from '../plugin/group-dispatch.js'

const models=['负责人','甲','乙'].map(model=>({model,provider:'test',efforts:[],image:true}))
const item=(task,member='甲')=>({task,member})
const parse=m=>JSON.parse(m.content[0].text.split('\n')[1])
const reason={kind:'completed'}

// Real Flow, SQLite and team bindings. Only the DSH driver and provider are
// simulated, so jobs, approvals, public messages and receipt checks stay real.
function fixture(t,{approval=false}={}){
  const path=mkdtempSync(join(tmpdir(),'team-dispatch41-'))
  const agents=new Map(),calls=[],events=[],notices=[],hooks={},tools=new Map(),restores=[]
  const ws={id:'work',path,sessionIds:['main','other']}
  const ctx={agents,sessions:{get:id=>agents.get(id)?.session},on(name,fn){hooks[name]=fn},
    tools:{guard(fn){hooks.guard=fn}},workspaceRegistry:{get:()=>ws,list:()=>[ws],archivedSessionIds:[]},
    sessionQuery:{async observeSession(id){return {header:originals.get(id).session.header,[Symbol.dispose](){}}}},
    sessionController:{async resolveAgent(id){
      restores.push(id)
      const agent=originals.get(id)
      agents.set(id,agent)
      return {agent}
    }}}
  const f={path,calls,events,notices,ctx,restores}
  const runtime={ctx,catalog:async()=>models,request:async(task,member,prompt,image,signal,request)=>{
    const branch='side-'+task.id
    f.db.sql('INSERT OR IGNORE INTO links VALUES(?,?,?)',task.id,member.id,branch)
    const session={id:branch,header:{id:branch,origin:'side',parentSession:task.parentSession}}
    task.groupControl.sending(task,member,request,{session})
    task.groupControl.received(task.run,request,session,{type:'user/message',data:{source:{rpcId:request}}})
    const output=Promise.withResolvers()
    calls.push({task,member,request,prompt,image,signal,output,branch})
    const text=await Promise.race([output.promise,new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))])
    signal.throwIfAborted()
    if(text instanceof Error)throw text
    return {text,model:member.model,provider:member.provider,sessionId:branch,tokens:11}
  }}
  const start=()=>{
    const db=f.db=new Store(path)
    const flow=f.flow=new Flow(db,runtime)
    const room=f.room=new TeamRoom(db,runtime,{},ctx)
    room.flow=flow
    flow.team=room
    f.dispatch=room.group.dispatch
    installPolicy(ctx,db)
  }
  start()
  const [leader,a,b]=models.map(m=>f.db.save({...m,kind:'agent',name:m.model,policy:'inherit'},models))
  const team=f.db.save({name:'测试',kind:'team',leader,members:[leader,a,b].map(id=>({id})),approval},models)
  const originals=new Map()
  for(const id of ws.sessionIds){
    const session={id,header:{id,cwd:path,agentPreset:teamPresetId(team)},snapshotEvents:()=>id==='main'?events:[]}
    const agent={session,id,status:'idle',inbox:{nextTurn:[],nextStep:[]},model:{current:()=>models[0]},
      ctx:{tools:{register(d){tools.set(d.name,d);return ()=>tools.delete(d.name)}}},
      followup(m){
        assert.equal(this.id,'main')
        assert.equal(this.status,'idle')
        notices.push(m)
        log('agent/inbox/spliced',{target:'next-turn',inserted:[m]})
        this.status='running'
        log('turn/start')
        f.dispatch.claim({agent:this,message:m})
        log('user/message',m)
      }}
    originals.set(id,agent)
    agents.set(id,agent)
    f.room.workspace.usePreset(session,team)
  }
  const main=agents.get('main')
  const log=(type,data={})=>events.push({type,data,time:Date.now(),seq:events.length})
  const close=async()=>{
    f.dispatch.close()
    f.dispose()
    await f.flow.close()
    await f.room.close()
    f.db.close()
  }
  f.dispose=f.room.group.install(main)
  f.restart=async({dormant=false}={})=>{
    await close()
    start()
    f.dispose=f.room.group.install(main)
    if(dormant)agents.delete(main.id)
    await f.flow.recover()
    await f.dispatch.recover()
    await tick()
  }
  f.user=(id,text,parts=[])=>{
    if(main.status!=='running')log('turn/start')
    main.status='running'
    const message={id,role:'user',source:{kind:'user'},content:[{type:'text',text},...parts]}
    f.dispatch.claim({agent:main,message})
    log('user/message',message)
  }
  f.end=async(text,why=reason,{announce=true}={})=>{
    if(text)log('assistant/message',{message:{id:randomUUID(),content:[{type:'text',text}]}})
    log('turn/end',{reason:why})
    main.status='idle'
    if(announce)f.dispatch.idle(main)
    await tick()
  }
  f.call=async(name,args,callId=randomUUID(),signal)=>JSON.parse(await tools.get(name).execute(args,{agent:main,callId,signal}))
  f.send=(tasks,...params)=>f.call('group_mention',{tasks},...params)
  f.guard=name=>hooks.guard({agent:main,name,arguments:{}})
  f.pending=async n=>{
    for(let i=0;i<30&&calls.length<n;i++)await tick()
    assert.equal(calls.length,n)
  }
  f.wait=async r=>{
    await f.flow.active.get(r.thread)?.job
    await tick()
    return f.db.detail(r.thread)
  }
  f.deliver=(r,text)=>{
    calls.find(c=>c.task.run===r.run).output.resolve(text)
    return f.wait(r)
  }
  f.act=async(r,op,extra={})=>{
    const control=f.room.group.control
    const row=control.row('main',r.run)
    return control.act({session:'main',team,bindingId:f.room.workspace.route('main').bindingId,run:r.run,thread:r.thread,
      version:control.receipt(row,f.db.snapshot(team)).version,op,confirmed:true,...extra})
  }
  f.state=r=>f.db.get('SELECT * FROM group_dispatches WHERE run=?',r.run)
  t.after(async()=>{await close();rmSync(path,{recursive:true,force:true})})
  return Object.assign(f,{main,team,a,b,leader,log})
}

test('one leader releases immediately, parallel jobs keep distinct runs and later requests receive separate native turns',async t=>{
  const f=fixture(t)
  const cancel=new AbortController()
  f.user('one','两个地区的独立销售额')
  const tasks=[item('华北'),item('华南')]
  const [a,b]=await f.send(tasks,'same-call',cancel.signal)
  assert.ok([a,b].every(r=>r.status==='submitted'&&r.anchor==='u:one'&&r.member==='甲'))
  assert.notEqual(a.run,b.run)
  assert.notEqual(a.thread,b.thread)
  assert.deepEqual(await f.send(tasks,'same-call'),[a,b])
  await assert.rejects(f.send([tasks[0]],'same-call'),Notice)
  await assert.rejects(f.send([item('华南'),item('华南')]),Notice)
  await assert.rejects(f.send([item('新工作'),item('华南')]),Notice)
  await assert.rejects(f.send([item('华北','乙'),item('华南')],'same-call'),Notice)
  assert.equal(f.db.all('SELECT * FROM group_dispatches').length,2)
  cancel.abort()
  await f.pending(2)
  assert.ok(f.calls.every(c=>!c.signal.aborted))
  assert.notEqual(f.calls[0].branch,f.calls[1].branch)
  f.user('two','完全独立的审校')
  const [c]=await f.send([item('第三份')],'same-call')
  await f.pending(3)
  assert.ok(f.calls.every(c=>c.member.id===f.a))
  await Promise.all([f.deliver(c,'审校已完成'),f.deliver(a,'甲乙区 50'),f.deliver(b,'丙丁区 40')])
  assert.equal(f.notices.length,0)
  f.main.inbox.nextTurn.push({id:'human',source:{kind:'user'}})
  await f.end('各项已提交')
  assert.equal(f.notices.length,0)
  f.main.inbox.nextTurn.length=0
  f.dispatch.idle(f.main)
  await tick()
  assert.equal(f.notices.length,1)
  const first=f.notices[0],payload=parse(first)
  assert.equal(first.source.kind,'agentteams-group-result')
  assert.equal(first.source.form,'notice')
  assert.equal(payload.request,'两个地区的独立销售额')
  assert.deepEqual(payload.results.map(r=>[r.run,r.task,r.result]),[[a.run,'华北','甲乙区 50'],[b.run,'华南','丙丁区 40']])
  assert.doesNotMatch(first.content[0].text,/审校/)
  assert.equal(resultTurn(f.main.session),first)
  assert.doesNotMatch(f.room.group.leaderContext(f.main.session),/审校/)
  const history=await f.call('group_history',{})
  assert.doesNotMatch(JSON.stringify(history),/审校/)
  for(const tool of ['group_mention','group_self_check','group_send','pwsh','write','group_plan'])assert.match(f.guard(tool),/回执/)
  assert.equal(f.guard('group_history'),undefined)
  await assert.rejects(f.send([item('循环转派')]),/回执/)
  await f.end('合计 90')
  assert.equal(f.state(a).state,'done')
  assert.equal(f.notices.length,2)
  const second=parse(f.notices[1])
  assert.equal(second.request,'完全独立的审校')
  assert.deepEqual(second.results.map(r=>[r.run,r.result]),[[c.run,'审校已完成']])
  await f.end('完成审校')
  await Promise.all([f.dispatch.recover(),f.dispatch.wake('main')])
  assert.equal(f.notices.length,2)
  const timeline=await f.room.group.feed('main')
  assert.deepEqual(timeline.filter(m=>m.replyTo).map(m=>[m.text,m.replyTo]),[['合计 90','u:one'],['完成审校','u:two']])
  assert.deepEqual(timeline.filter(m=>m.mine).map(m=>m.key),['u:one','u:two'])
  assert.ok(!JSON.stringify(timeline).includes('团队任务回执'))
  assert.deepEqual(await f.room.group.feed('other'),[])
})

test('a slow first request does not block a ready one, steering cannot stand in for a missing summary',async t=>{
  const f=fixture(t)
  f.user('one','慢工作')
  const [slow]=await f.send([item('慢')])
  f.user('two','较快工作')
  const [fast]=await f.send([item('快')])
  await f.pending(2)
  await f.end('分工已提交')
  await f.deliver(fast,'快的结果')
  assert.equal(parse(f.notices[0]).anchor,'u:two')
  f.log('assistant/message',{message:{id:'tools',content:[{type:'tool-call'},{type:'text',text:'读取中'}]}})
  f.user('three','继续新的独立工作')
  assert.equal(resultTurn(f.main.session),undefined)
  assert.equal(f.guard('group_mention'),undefined)
  const [third]=await f.send([item('第三份')])
  await f.pending(3)
  await f.deliver(slow,'慢的结果')
  await f.end('第三份已提交')
  assert.equal(parse(f.notices[1]).anchor,'u:two')
  assert.equal(f.state(fast).attempts,2)
  f.user('four','再插入一条独立消息')
  await f.end('已收到第四条消息')
  assert.equal(parse(f.notices[2]).anchor,'u:two')
  await f.deliver(third,'第三份的结果')
  await f.end('第二项总结')
  assert.equal(parse(f.notices[3]).anchor,'u:one')
  await f.end('第一项总结')
  assert.equal(parse(f.notices[4]).anchor,'u:three')
  await f.end('第三项总结')
  assert.equal(f.calls.length,3)
  assert.equal(f.notices.length,5)
})

test('stopping one of the same member’s parallel branches leaves the other branch and its attachments intact',async t=>{
  const f=fixture(t)
  const ref={name:'原图.png',mediaType:'image/png',bytes:3,attachmentId:'host-private-ref'}
  const image={type:'image',attachment:ref}
  f.ctx.get=key=>key==='attachments'?{readImage:async value=>{
    assert.equal(value,ref)
    return {data:Buffer.from('abc')}
  }}:undefined
  f.user('image','从图中提取数据',[image])
  const [one,two]=await f.send([{...item('不要再做'),images:false},item('读图')])
  await f.pending(2)
  assert.ok(!f.calls[0].image)
  assert.equal(f.calls[1].image.data,'YWJj')
  await f.end('两项已分工')
  await f.act(one,'stop')
  await f.wait(one)
  assert.equal(f.state(one).state,'cancelled')
  assert.ok(f.calls[0].signal.aborted&&!f.calls[1].signal.aborted)
  assert.equal(f.notices.length,0)
  await f.deliver(two,'提取到 31')
  const payload=parse(f.notices[0])
  assert.deepEqual(payload.results.map(r=>r.run),[two.run])
  assert.match(payload.request,/原图\.png/)
  assert.doesNotMatch(JSON.stringify(payload),/YWJj|host-private-ref|不要再做/)
  await f.end('图片中的数据为 31')
})

test('changing the active request while attachment bytes are being read cannot redirect the original dispatch',async t=>{
  const f=fixture(t),started=Promise.withResolvers(),release=Promise.withResolvers()
  const ref={name:'input.png',mediaType:'image/png',bytes:3}
  f.ctx.get=key=>key==='attachments'?{readImage:async()=>{
    started.resolve()
    await release.promise
    return {data:Buffer.from('abc')}
  }}:undefined
  f.user('earlier','原始问题',[{type:'image',attachment:ref}])
  const send=f.send([item('分析图片')])
  await started.promise
  f.user('later','新的问题')
  release.resolve()
  await assert.rejects(send,Notice)
  assert.equal(f.calls.length,0)
  assert.equal(f.db.all('SELECT * FROM group_dispatches').length,0)
  assert.equal(f.db.all('SELECT * FROM group_media').length,0)
})

test('failed jobs return safe receipts, empty model output is bounded and a user stop is respected',async t=>{
  const f=fixture(t)
  f.user('failed','核验上游报告')
  const [bad]=await f.send([item('核验')])
  await f.pending(1)
  await f.end()
  await f.deliver(bad,new Notice('TIMEOUT private-provider-secret'))
  const [result]=parse(f.notices[0]).results
  assert.equal(result.status,'blocked')
  assert.match(result.result,/超时/)
  assert.doesNotMatch(JSON.stringify(result),/private-provider-secret/)
  await f.end()
  assert.equal(f.notices.length,2)
  await f.end()
  await f.dispatch.recover()
  assert.equal(f.notices.length,2)
  assert.equal(f.state(bad).state,'failed')
  const retried=await f.act(bad,'retry')
  await f.pending(2)
  await f.deliver(retried,'用户明确重试的结果')
  assert.equal(parse(f.notices[2]).anchor,'u:failed')
  await f.end(null,{kind:'aborted',reason:{kind:'user'}})
  assert.equal(f.state(retried).state,'cancelled')
  assert.equal(f.notices.length,3)
})

test('plan and final approvals delay the wake, rejection and branch cancellation do not release a hidden reply',async t=>{
  const f=fixture(t,{approval:true})
  f.user('approval','受审批约束')
  const [one,two,three]=await f.send([item('批准'),item('拒绝'),item('停止')])
  await Promise.all([one,two,three].map(f.wait))
  await f.end('等待审批')
  assert.equal(f.calls.length,0)
  assert.equal(f.notices.length,0)
  await f.act(three,'stop')
  assert.equal(f.state(three).state,'cancelled')
  for(const r of [one,two])f.flow.approve(r.thread,r.run,'plan',true)
  await f.pending(2)
  await f.deliver(one,'可见结果')
  await f.deliver(two,'被拒绝的内容')
  assert.equal(f.notices.length,0)
  f.flow.approve(two.thread,two.run,'final',false)
  await tick()
  assert.equal(f.notices.length,0)
  f.flow.approve(one.thread,one.run,'final',true)
  await f.wait(one)
  assert.equal(f.notices.length,1)
  assert.deepEqual(parse(f.notices[0]).results.map(r=>r.status),['done','rejected'])
  assert.doesNotMatch(f.notices[0].content[0].text,/被拒绝的内容|停止/)
  assert.doesNotMatch(JSON.stringify(await f.call('group_history',{})),/被拒绝的内容|停止/)
  await f.end('审批汇总')
  assert.equal(f.calls.length,2)
})

test('a native pre-step refusal does not swallow later notifications',async t=>{
  const f=fixture(t)
  f.user('blocked','第一项')
  const [one]=await f.send([item('一')])
  f.user('ready','第二项')
  const [two]=await f.send([item('二')])
  await f.pending(2)
  await Promise.all([f.deliver(one,'第一项结果'),f.deliver(two,'第二项结果')])
  const followup=f.main.followup
  f.main.followup=function(message){
    this.status='running'
    f.log('turn/start')
    f.dispatch.claim({agent:this,message})
    this.followup=followup
  }
  await f.end()
  assert.equal(f.state(one).state,'sent')
  await f.end(null,{kind:'blocked'})
  assert.equal(f.state(one).state,'failed')
  assert.equal(f.notices.length,1)
  assert.equal(parse(f.notices[0]).anchor,'u:ready')
  await f.end('第二项结果')
  assert.equal(f.state(two).state,'done')
})

test('recovery restores only the original root, never replays a finished summary or executes a lost worker again',async t=>{
  const f=fixture(t)
  f.user('recover','已经完成但尚未投递')
  const [done]=await f.send([item('成品')])
  f.user('interrupted','意外中断')
  const [lost]=await f.send([item('未完成的工作')])
  await f.pending(2)
  await f.deliver(done,'原始结果')
  await f.end(null,reason,{announce:false})
  await f.restart({dormant:true})
  assert.deepEqual(f.restores,['main'])
  assert.equal(f.notices.length,1)
  assert.equal(parse(f.notices[0]).results[0].result,'原始结果')
  await f.end('已汇总',reason,{announce:false})
  assert.equal(f.state(done).state,'sent')
  await f.restart()
  assert.equal(f.state(done).state,'done')
  assert.equal(f.notices.length,2)
  assert.equal(parse(f.notices[1]).results[0].status,'interrupted')
  await f.end('中断状态汇总')
  assert.equal(f.state(lost).state,'done')
  await f.restart()
  assert.equal(f.notices.length,2)
  assert.equal(f.calls.length,2)
})

test('archived or withdrawn roots and direct user mentions never get a background speaker',async t=>{
  const f=fixture(t)
  f.user('withdrawn','撤回后不要通知')
  const [withdrawn]=await f.send([item('撤回')])
  f.user('archived','归档后不要通知')
  const [archived]=await f.send([item('归档')])
  await f.pending(2)
  f.db.sql('INSERT INTO group_marks VALUES(?,?,?,?)','main','u:withdrawn',1,JSON.stringify({deleted:true}))
  await f.deliver(withdrawn,'已撤回的结果')
  await f.deliver(archived,'归档的结果')
  f.ctx.workspaceRegistry.archivedSessionIds.push('main')
  await f.end()
  assert.equal(f.notices.length,0)
  f.ctx.workspaceRegistry.archivedSessionIds.length=0
  await f.dispatch.recover()
  assert.equal(f.notices.length,1)
  assert.doesNotMatch(f.notices[0].content[0].text,/撤回/)
  await f.end('归档恢复后汇总')
  const r=await f.room.sessionPost('main',{text:'@甲 用户直接点名'})
  await f.pending(3)
  await f.deliver(r,'独立答复')
  assert.equal(f.state(r),undefined)
  assert.equal(f.notices.length,1)
})

test('restart reclaims only the exact dormant notification, while explicit inbox cancellation remains final',async t=>{
  const f=fixture(t)
  const {main}=f
  const {followup}=main
  main.followup=m=>main.inbox.nextTurn.push(m)
  main.inbox.remove=id=>{
    assert.equal(id,main.inbox.nextTurn[0].id)
    f.dispatch.discard({agent:main,message:main.inbox.nextTurn.shift()})
    return true
  }
  f.user('cancelled','不再需要汇总')
  const [one]=await f.send([item('一')])
  await f.pending(1)
  await f.end()
  await f.deliver(one,'结果一')
  main.inbox.remove(f.state(one).message)
  assert.equal(f.state(one).state,'cancelled')
  f.user('restored','需要恢复处理')
  const [two]=await f.send([item('二')])
  await f.pending(2)
  await f.end()
  await f.deliver(two,'结果二')
  assert.equal(main.inbox.nextTurn.length,1)
  main.followup=followup
  await f.restart()
  assert.equal(f.notices.length,1)
  assert.equal(parse(f.notices[0]).anchor,'u:restored')
  assert.equal(main.inbox.nextTurn.length,0)
  await f.end('已恢复并汇总')
  await f.restart()
  assert.equal(f.notices.length,1)
  assert.equal(f.calls.length,2)
})

test('same-named attachments stay attached to their originating request across out-of-order replies',async t=>{
  const f=fixture(t)
  const tasks=[]
  for(const id of ['one','two']){
    f.user(id,'生成 '+id)
    tasks.push(...await f.send([item('制作附件 '+id)]))
  }
  await f.pending(2)
  await f.end('任务已提交')
  for(const i of [1,0]){
    const dir=join(f.db.detail(tasks[i].thread).cwd,'deliverables')
    mkdirSync(dir,{recursive:true})
    writeFileSync(join(dir,'table.csv'),'value\n'+i)
    await f.deliver(tasks[i],'已交付 `deliverables/table.csv`')
    const {results:[result]}=parse(f.notices.at(-1))
    assert.equal(result.run,tasks[i].run)
    assert.equal(result.attachments[0].name,'table.csv')
    await f.end('请查看 table.csv')
  }
  const revision=await f.act(tasks[0],'rework',{text:'改为升序'})
  await f.pending(3)
  const dir=join(f.db.detail(revision.thread).cwd,'deliverables')
  mkdirSync(dir,{recursive:true})
  writeFileSync(join(dir,'table.csv'),'value\n3')
  await f.deliver(revision,'修订版 `deliverables/table.csv`')
  await f.end('请查看修订版 table.csv')
  const messages=(await f.room.group.feed('main')).filter(m=>m.replyTo)
  assert.deepEqual(messages.map(m=>[m.replyTo,m.deliveries.map(d=>d.run)]),
    [['u:two',[tasks[1].run]],['u:one',[tasks[0].run]],['u:one',[revision.run]]])
})
