import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {Store,Notice} from '../plugin/store.js'
import {TeamRoom} from '../plugin/teamroom.js'
import {teamPresetId} from '../plugin/presets.js'
import {Flow} from '../plugin/flow.js'
import {GroupControl} from '../plugin/group-control.js'

const models=['负责人','甲','乙','丙'].map(model=>({provider:'test',model,efforts:[]}))
function fixture(t){
  const root=mkdtempSync(join(process.cwd(),'.test-workflow-'))
  let db=new Store(root)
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
    return {text:f.reply?.(call)??'交付 '+member.name,model:member.model,provider:member.provider,sessionId:branch,tokens:7}
  }}
  let flow=new Flow(db,runtime),room=new TeamRoom(db,runtime,{},ctx)
  flow.team=room
  room.flow=flow
  let control=room.group.control??=new GroupControl(room)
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
  let w=f.w=room.group.workflow
  f.restart=async()=>{
    await flow.close()
    await room.close()
    db.close()
    db=f.db=new Store(root)
    flow=f.flow=new Flow(db,runtime)
    room=f.room=new TeamRoom(db,runtime,{},ctx)
    flow.team=room
    room.flow=flow
    w=f.w=room.group.workflow
    control=f.control=room.group.control
    await flow.recover()
    await room.group.plan.recover()
  }
  f.command=(op,args={})=>w.act({...keys,op,confirmed:true,...args})
  f.draft=(tasks,args)=>f.command('draft',{goal:'发布报告',tasks,...args})
  f.list=()=>w.list('main',team)
  f.drain=async()=>{
    for(let i=0;i<24;i++){
      await Promise.all([...flow.active.values()].map(v=>v.job))
      await new Promise(resolve=>setImmediate(resolve))
      if(!flow.active.size)return
    }
    assert.fail('unexpected repeated launches')
  }
  return f
}


const node=(id,member='',after=[],rest={})=>({id,member,task:'完成 '+id,after,...rest})

// A completed model response alone is not proof that the side session
// received this request. Exercise both sides of the delivery protocol.
function acknowledge(f,{task,member,request,branch}){
  const session={id:branch,header:{origin:'side',parentSession:task.parentSession},
    snapshotEvents:()=>[{type:'user/message',data:{source:{rpcId:request}}}]}
  f.control.sending(task,member,request,{session})
  f.control.received(task.run,request,session)
}

function revisionModel(f,tasks){
  const prompts=[]
  f.room.ctx.llm={stream:async function*({messages}){
    prompts.push(messages[0].content[0].text)
    yield {type:'text-delta',text:JSON.stringify({summary:'并行检查后合并',tasks})}
    yield {type:'finish',reason:{kind:'stop'}}
  }}
  return prompts
}
const scoped=(id,member,phase,after=[])=>node(id,member,after,{phase,phaseTitle:'阶段 '+phase})

test('phase boundaries join all terminal actions and reject cycles in the contracted graph',async t=>{
  const f=fixture(t)
  await assert.rejects(f.draft([scoped('A1',f.a,'A'),scoped('B',f.b,'B',['A1']),scoped('A2',f.c,'A',['B'])]),/成环/)
  const plan=await f.draft([scoped('A1',f.a,'A'),scoped('A2',f.b,'A'),scoped('A3',f.c,'A',['A1']),
    scoped('B1',f.a,'B',['A1']),scoped('B2',f.b,'B')])
  for(const node of f.list()[0].draft.slice(-2))assert.deepEqual(node.after,['A2','A3'])
  await f.command('confirm',plan)
  await f.drain()
  assert.equal(f.calls.length,5)
  assert.equal(f.list()[0].state,'done')
})

test('reviewed revision remains a draft, and multiple same-step executions stay accessible after restart',async t=>{
  const f=fixture(t)
  const draft=await f.draft([scoped('A0',f.a,'A')])
  const prompts=revisionModel(f,[scoped('A1','甲','A'),scoped('A2','乙','A',['A1'])])
  const preview=await f.command('suggest',{...draft,feedback:'分开检查 password=notForModel'})
  assert.doesNotMatch(prompts[0],/notForModel/)
  assert.equal(preview.draft[0].member,f.a)
  assert.ok(!('eligible' in preview.draft[0]))
  assert.equal(f.list()[0].draft[0].id,'A0')
  const apply={...preview,draftOnly:true}
  await assert.rejects(f.command('applyRevision',{...apply,confirmed:false}),Notice)
  await assert.rejects(f.command('applyRevision',{...apply,tasks:[scoped('Z','甲','A')]}),Notice)
  const edited=await f.command('applyRevision',apply)
  assert.equal(f.calls.length,0)
  await f.command('confirm',edited)
  await f.drain()
  const prior=f.list()[0],original=prior.tasks.map(t=>t.run)
  revisionModel(f,[scoped('A3','丙','A',['A2'])])
  const more=await f.command('suggest',{id:prior.id,version:prior.version,feedback:'补充验证'})
  assert.deepEqual(more.locked,['A1','A2'])
  const latest=await f.command('applyRevision',{...more,draftOnly:false})
  await f.drain()
  assert.equal(f.calls.length,3)
  await f.restart()
  const graphs=(await f.command('history',{...latest,phase:'A'})).graphs
  assert.deepEqual(graphs[0].tasks.map(t=>t.run),original)
  assert.deepEqual(graphs.at(-1).tasks.map(t=>t.id),['A0'])
  assert.ok(graphs[0].tasks.every(t=>t.status==='done'&&t.thread))
  assert.equal(f.list()[0].state,'done')
  await assert.rejects(f.command('history',{...latest,phase:'A',session:'other',bindingId:f.room.workspace.route('other').bindingId}),Notice)
})

test('an intervening completion invalidates suggested changes even at the same plan version',async t=>{
  const f=fixture(t)
  let release
  const wait=new Promise(r=>{release=r})
  f.execute=()=>wait
  const draft=await f.draft([scoped('A',f.a,'A'),scoped('B',f.b,'B',['A'])])
  const active=await f.command('confirm',draft)
  revisionModel(f,[scoped('C','丙','C',['A'])])
  let proposed
  try{proposed=await f.command('suggest',{...active,feedback:'改为丙验证'})}
  finally{release()}
  await f.drain()
  assert.deepEqual(proposed.locked,['A'])
  await assert.rejects(f.command('applyRevision',{...proposed,draftOnly:false}),Notice)
  assert.deepEqual(f.list()[0].tasks.map(t=>t.id),['A','B'])
})

test('a working phase keeps its current run while a reviewed change replaces only waiting actions',async t=>{
  const f=fixture(t)
  let release
  const wait=new Promise(r=>{release=r})
  f.execute=()=>wait
  const draft=await f.draft([scoped('A1',f.a,'A'),scoped('B1',f.b,'B',['A1'])])
  const active=await f.command('confirm',draft)
  const run=f.list()[0].tasks[0].run
  revisionModel(f,[scoped('A2','乙','A',['A1']),scoped('B2','丙','B',['A1'])])
  let applied
  try{
    const preview=await f.command('suggest',{...active,feedback:'增加核对，再由丙负责下游'})
    assert.deepEqual(preview.draft[1].after,['A2'])
    applied=await f.command('applyRevision',{...preview,draftOnly:false})
    assert.equal(f.list()[0].tasks[0].run,run)
    assert.ok(f.list()[0].tasks.slice(1).every(task=>!task.run))
  }finally{release()}
  await f.drain()
  assert.equal(f.list()[0].state,'done')
  assert.deepEqual(f.list()[0].tasks.map(t=>t.id),['A1','A2','B2'])
  assert.equal(f.calls.length,3)
  const more=await f.command('append',{...applied,tasks:[scoped('C1',f.c,'C',['B2'])]})
  const graphs=(await f.command('history',{...more,phase:'A'})).graphs
  assert.equal(graphs.filter(g=>g.tasks.some(t=>t.run)).length,1)
  assert.equal(graphs[0].tasks[0].run,run)
  await assert.rejects(f.command('confirm',{...more,version:applied.version}),Notice)
})

test('parallel assignments retain logical steps through edit, template, restart, append and confirmation',async t=>{
  const f=fixture(t)
  const steps=[{id:'A',task:'联合排查',members:[f.a,f.b],duties:['前端','后端']},node('A__2',f.c,['A'])]
  let draft=await f.draft(steps)
  assert.deepEqual(f.list()[0].draft.map(t=>t.id),['A','A__3','A__2'])
  assert.deepEqual(f.list()[0].editTasks[1].after,['A'])
  draft=await f.command('edit',{...draft,tasks:f.list()[0].editTasks})
  await f.command('saveTemplate',{...draft,name:'并行检查'})
  const template=f.w.templates(f.team)[0]
  assert.deepEqual(template.tasks[0].members,[f.a,f.b])
  const other=await f.command('use',{session:'other',bindingId:f.room.workspace.route('other').bindingId,goal:'复制',template:template.id})
  assert.deepEqual(f.w.read(other.id).draft[2].after,['A','A__3'])
  await f.restart()
  assert.equal(f.calls.length,0)
  await f.command('confirm',draft)
  await f.drain()
  const later=await f.command('append',{id:draft.id,version:f.list()[0].version,tasks:[node('C',f.c,['A'])]})
  assert.deepEqual(f.list()[0].draft[0].after,['A','A__3'])
  await f.command('confirm',later)
  await f.drain()
  assert.equal(f.calls.length,4)
  assert.equal(f.list()[0].state,'done')
})

test('collaborators must be distinct eligible members within the existing execution budget',async t=>{
  const f=fixture(t)
  const a={id:'A',task:'合作',members:[f.a,f.b]}
  for(const bad of [{members:[f.a,f.a]},{member:f.c},{members:[f.a,'missing']},{duties:['不同步']},{after:['A']}]){
    await assert.rejects(f.draft([{...a,...bad}]),Notice)
  }
  await assert.rejects(f.draft([a,node('C',f.c,['A__2'])]),Notice)
  await assert.rejects(f.draft(Array.from({length:65},(_,i)=>({...a,id:'G'+i}))),/128/)
  assert.equal(f.calls.length,0)
  assert.equal(f.list().length,0)
})

test('chain continuation pins the selected delivery across restart and launches only the two new steps',async t=>{
  const f=fixture(t)
  f.execute=call=>acknowledge(f,call)
  f.reply=()=> '排查交付 63 号'
  const first=await f.post()
  await f.drain()
  const ref=f.w.deliveries('main',f.team,f.keys.bindingId)
  assert.equal(ref[0]?.run,first.run)
  const items=[node('Fix',f.a),node('Verify',f.b,['Fix'])]
  const draft=await f.draft(items,{fromRun:first.run})
  await assert.rejects(f.draft(items,{fromRun:first.run}),/已有计划/)
  await assert.rejects(f.draft(items,{fromRun:first.run,session:'other',bindingId:f.room.workspace.route('other').bindingId}),Notice)
  await f.restart()
  assert.equal(f.calls.length,1)
  assert.equal(f.list()[0].basis.run,first.run)
  assert.equal(f.list()[0].anchor,'r:'+first.run)
  f.reply=({member})=>'新交付 '+member.name
  await f.command('confirm',draft)
  await assert.rejects(f.command('confirm',draft),Notice)
  await f.drain()
  assert.equal(f.calls.length,3)
  assert.match(f.calls[1].prompt,/排查交付 63 号/)
  assert.match(f.calls[2].prompt,/新交付 甲/)
  assert.equal(f.list()[0].state,'done')
  const data=await f.room.sessionInfo('main')
  assert.equal(data.callChains.length,1)
  assert.equal(data.callChains[0].nodes.length,3)
})

test('a withdrawn source blocks continuation and the discarded draft cannot be reused',async t=>{
  const f=fixture(t)
  f.execute=call=>acknowledge(f,call)
  const first=await f.post()
  await f.drain()
  const create=()=>f.draft([node('Review',f.b)],{fromRun:first.run})
  const old=await create()
  await f.command('discard',old)
  const next=await create()
  assert.notEqual(next.id,old.id)
  await assert.rejects(f.command('confirm',old),Notice)
  const reply=f.room.group.plan.answer({...first,session:'main',member:f.a})
  f.db.sql('INSERT INTO group_marks(session,item,data) VALUES(?,?,?)','main','m:'+reply.seq,JSON.stringify({deleted:true}))
  assert.ok(f.list()[0].basis.error)
  await assert.rejects(f.command('confirm',next),Notice)
  await f.command('discard',next)
  assert.equal(f.calls.length,1)
})

test('revising a single draft spends no calls, validates identities, dependency graph, approvals and versions',async t=>{
  const f=fixture(t)
  for(const bad of [[node('A','other')],[node('A'),node('A')],[node('A','',['B'])],[node('A','',['B']),node('B','',['A'])],
    [node('A',f.a,[],{kind:'develop'})],[node('A','',[],{model:'offline'})],Array.from({length:129},(_,i)=>node('T'+i))])
    await assert.rejects(f.draft(bad),Notice)
  const draft=await f.draft([node('A',f.a)])
  const edit=await f.command('edit',{...draft,tasks:[node('A',f.b)]})
  assert.equal(edit.id,draft.id)
  assert.equal(f.list().length,1)
  assert.equal(f.list()[0].draft[0].member,f.b)
  await assert.rejects(f.command('confirm',draft),Notice)
  await assert.rejects(f.command('confirm',{...edit,confirmed:false}),Notice)
  await assert.rejects(f.command('confirm',{...edit,session:'other',bindingId:f.room.workspace.route('other').bindingId}),Notice)
  assert.equal(f.db.get('SELECT count(*) n FROM jobs').n,0)
  assert.equal(f.calls.length,0)
  await f.command('discard',edit)
  assert.deepEqual(f.list(),[])
  await assert.rejects(f.command('confirm',edit),Notice)
})

test('DAG edges unlock immediately without a stage barrier, retries release only affected descendants',async t=>{
  const f=fixture(t)
  const hold=Promise.withResolvers()
  f.execute=async({member})=>{
    if(member.id===f.b){await hold.promise;throw new Notice('TIMEOUT')}
  }
  const draft=await f.draft([node('C',f.c,['A']),node('A',f.a),node('B',f.b),node('D',f.a,['B','C'])])
  const outcomes=await Promise.allSettled([f.command('confirm',draft),f.command('confirm',draft)])
  assert.equal(outcomes.filter(o=>o.status==='fulfilled').length,1)
  try{
    await f.wait(f.list()[0].tasks.find(t=>t.id==='A'))
    await new Promise(resolve=>setImmediate(resolve))
    assert.ok(f.calls.find(c=>c.member.id===f.c),JSON.stringify(f.list()))
    assert.match(f.calls.find(c=>c.member.id===f.c).prompt,/交付 甲/)
  }finally{hold.resolve()}
  await f.drain()
  const w=f.list()[0],failed=w.tasks.find(t=>t.id==='B')
  assert.equal(failed.status,'blocked')
  assert.equal(w.tasks.at(-1).status,'queued')
  assert.equal(f.calls.length,3)
  f.execute=null
  const retry=await f.act(failed,'retry')
  await f.drain()
  assert.equal(f.w.step(failed.run).current,0)
  assert.equal(f.w.step(retry.run).current,1)
  assert.equal(f.list()[0].state,'done')
  assert.equal(f.calls.length,5)
  assert.deepEqual(f.w.step(f.calls.at(-1).task.run).afterRuns,[retry.run,w.tasks[0].run])
  assert.equal((await f.room.sessionInfo('main')).callChains.length,1)
  assert.deepEqual((await f.room.sessionInfo('other')).workflows,[])
  await assert.rejects(f.act(w.tasks[1],'rework',{text:'再试'}),Notice)
})

test('ready successors inherit priority without bypassing a busy member or a prerequisite',async t=>{
  const f=fixture(t),release=Promise.withResolvers(),park=Promise.withResolvers()
  f.execute=async({member,task})=>{
    if(member.id!==f.c)await release.promise
    else if(f.w.step(task.run).node==='hold')await park.promise
  }
  const draft=await f.draft([node('A',f.a),node('B',f.b),node('hold',f.c),
    node('C',f.c,['A']),node('D',f.c,['B'])])
  await f.command('confirm',draft)
  const [a,b]=f.list()[0].tasks
  try{
    await f.act(b,'priority',{member:f.b,priority:'high'})
    release.resolve()
    await Promise.all([f.wait(a),f.wait(b)])
    assert.equal(f.calls.length,3)
    assert.equal(f.list()[0].tasks[4].run,undefined)
  }finally{release.resolve();park.resolve()}
  await f.drain()
  assert.deepEqual(f.calls.slice(-2).map(x=>f.w.step(x.task.run).node),['D','C'])
  assert.equal(f.list()[0].state,'done')
})

test('pool never steals named work, honours model filters, waits for an idle member and permits appending with approval',async t=>{
  const f=fixture(t),hold=Promise.withResolvers()
  f.execute=()=>hold.promise
  const draft=await f.draft([node('A'),node('B',f.a),node('C','',[],{model:'甲'}),node('D',f.c)])
  const live=await f.command('confirm',draft)
  try{
    await Promise.all([f.w.wake('main'),f.room.group.plan.recover()])
    const rows=f.list()[0].tasks
    assert.deepEqual(rows.map(x=>x.member),[f.b,f.a,'',f.c])
    assert.equal(rows[2].run,undefined)
    assert.equal(f.flow.active.size,3)
    const added=await f.command('append',{...live,tasks:[node('E',f.b,['A'])]})
    assert.equal(f.list()[0].tasks.length,4)
    assert.equal(f.list()[0].draft.length,1)
    await f.command('confirm',added)
  }finally{hold.resolve()}
  await f.drain()
  assert.equal(f.list()[0].tasks[2].member,f.a)
  assert.equal(f.calls.length,5)
  assert.equal(f.list()[0].state,'done')
  await f.room.group.plan.recover()
  assert.equal(f.calls.length,5)
})

test('leader tool binds to a real user turn, editable by version only, templates share definitions without runs or results',async t=>{
  const f=fixture(t),agent=f.agents.get('main'),tools=new Map()
  await f.command('settings',{mode:'confirm',autoPlan:true,version:(await f.command('list')).policy.version})
  agent.session.snapshotEvents=()=>[{type:'user/message',time:1,data:{source:{kind:'user'},id:'input',content:[{type:'text',text:'安排一下'}]}}]
  agent.ctx={tools:{register:d=>{tools.set(d.name,d);return ()=>tools.delete(d.name)}}}
  const off=f.room.group.install(agent)
  const tool=async args=>JSON.parse(await tools.get('group_plan').execute(args,{agent}))
  const draft=await tool({op:'draft',goal:'完成报告',tasks:[node('A','甲')]})
  await assert.rejects(tool({op:'confirm',...draft}),Notice)
  assert.equal(f.calls.length,0)
  const result=await tool({op:'list'})
  assert.equal(result.workflows[0].draft[0].member,'甲')
  await f.command('saveTemplate',{...draft,name:'检查'})
  await f.command('confirm',draft)
  await f.drain()
  const data=await f.room.sessionInfo('main')
  assert.equal(data.projects[0].anchor,'u:input')
  assert.equal(data.callChains[0].captain,true)
  assert.ok(data.group.some(m=>m.kind==='reply'&&m.anchor==='u:input'))
  const other={session:'other',bindingId:f.room.workspace.route('other').bindingId}
  const copy=await f.command('use',{...other,template:data.workflowTemplates[0].id,goal:'另一个目标'})
  const [plan]=f.w.list('other',f.team)
  assert.equal(copy.id,plan.id)
  assert.equal(plan.goal,'另一个目标')
  assert.equal(plan.draft[0].member,f.a)
  assert.doesNotMatch(JSON.stringify(plan),/完成报告|交付 甲/)
  assert.equal(f.calls.length,1)
  off()
})

test('work pause, recovery, revoked grant and the absence of duplicate launches',async t=>{
  const f=fixture(t)
  let paused=true
  f.control.isWorkPaused=()=>paused
  const draft=await f.draft([node('A',f.a),node('B',f.b,['A'])])
  await f.command('confirm',draft)
  await f.room.group.plan.recover()
  assert.equal(f.calls.length,0)
  paused=false
  f.db.save({...f.db.profiles().find(a=>a.id===f.b),enabled:false},models)
  await Promise.all([f.w.recover(),f.w.recover()])
  await f.drain()
  assert.equal(f.calls.length,1)
  assert.match(f.list()[0].tasks[1].reason,/授权/)
})

test('a cold store reopens only unclaimed nodes, preserves pending drafts and never repeats completed work',async t=>{
  const f=fixture(t)
  const pending=await f.draft([node('draft',f.a)])
  const live=await f.draft([node('A',f.a),node('B',f.b,['A'])])
  let pause=false
  f.execute=async()=>{pause=true}
  f.control.isWorkPaused=()=>pause
  await f.command('confirm',live)
  await f.drain()
  assert.equal(f.calls.length,1)
  f.execute=null
  await f.restart()
  await f.drain()
  assert.deepEqual(f.calls.map(c=>c.member.id),[f.a,f.b])
  assert.match(f.calls[1].prompt,/交付 甲/)
  await f.restart()
  assert.equal(f.calls.length,2)
  assert.equal(f.list().find(w=>w.id===pending.id).state,'draft')
  assert.equal(f.list().find(w=>w.id===live.id).state,'done')
})

test('unapproved repairs and missing evidence do not release a dependent, a deliberate rework can release it',async t=>{
  const f=fixture(t)
  let original
  Object.assign(f.room.group.quality??={},{
    settle(){},
    result:run=>run===original?{status:'pending',issues:['缺少证据']}:{status:'passed'},
    passed:run=>run!==original
  })
  f.execute=call=>{original??=call.task.run;acknowledge(f,call)}
  const draft=await f.draft([node('R',f.a,[],{kind:'review',acceptance:['检查']}),node('B',f.b,['R'])])
  await f.command('confirm',draft)
  await f.drain()
  const reviewed=f.list()[0].tasks[0]
  assert.equal(f.calls.length,1)
  assert.equal(f.list()[0].state,'active')
  assert.equal(f.w.repair(reviewed.run),false)
  await f.act(reviewed,'rework',{text:'补交证据'})
  await f.drain()
  assert.equal(f.list()[0].state,'done')
  assert.deepEqual(f.calls.map(c=>c.member.id),[f.a,f.a,f.b])
})

test('quality result gates dependants, explicit opt-in adds just one fix and review, keeps original evidence',async t=>{
  const f=fixture(t)
  Object.assign(f.room.group.quality??={},{
    settle(){},
    result:run=>f.w.step(run)?.node==='R'?{status:'failed',issues:['缺少输出']}:{status:'passed'},
    passed:run=>f.w.step(run)?.node!=='R'
  })
  const draft=await f.draft([node('A',f.a,[],{kind:'develop',acceptance:['生成输出']}),
    node('R',f.b,['A'],{phase:'QA',phaseTitle:'核查输出',kind:'review',acceptance:['输出有效']}),node('C',f.c,['R'])],{autoRepair:true})
  await f.command('confirm',draft)
  await f.drain()
  const w=f.list()[0]
  assert.equal(w.tasks.length,5,JSON.stringify(w))
  assert.equal(w.tasks[1].quality.status,'failed')
  assert.equal(w.tasks[3].kind,'fix')
  assert.equal(w.tasks[4].kind,'review')
  assert.deepEqual(w.tasks.filter(t=>t.phase==='QA').map(t=>t.kind),['review','fix','review'])
  const archive=await f.command('history',{id:w.id,version:w.version,phase:'QA'})
  assert.equal(archive.graphs[0].tasks[0].run,w.tasks[1].run)
  assert.deepEqual(w.tasks[2].after,[w.tasks[4].id])
  assert.equal(w.state,'done')
  assert.equal(f.calls.length,5)
  assert.equal(f.w.repair(w.tasks[1].run),false)
})

async function graph42(f,options={}){
  const draft=await f.draft([node('A',f.a,[],{acceptance:['检查附件']}),node('B',f.b),
    node('C',f.c,['A'],{acceptance:['核对原文']}),node('D',f.a,['C','B'])],options)
  await f.command('confirm',draft)
  await f.drain()
  return f.list()[0]
}
function reports42(f){
  const paths=[]
  f.reply=({task})=>{
    if(f.w.step(task.run).node==='A'){
      const dir=join(f.db.base,'workspaces','teams',f.team,task.id,'deliverables')
      mkdirSync(dir,{recursive:true})
      const file=join(dir,'result.md')
      paths.push(file)
      writeFileSync(file,'revision '+paths.length)
      return '原始报告第'+paths.length+'版 deliverables/result.md\n验收1：通过 | 文件核对成功'
    }
    return '检查已完成\n验收1：通过 | 有原文依据'
  }
  return paths
}
const preview42=(f,run,includeSource=false)=>f.command('previewRerun',{
  id:f.list()[0].id,version:f.list()[0].version,run,includeSource})

test('versioned rework previews transitive impact, keeps unrelated results and binds every edge to its original file version',async t=>{
  const f=fixture(t),files=reports42(f)
  const initial=await graph42(f)
  const [a,b,c,d]=initial.tasks
  assert.equal(initial.state,'done')
  const preview=await preview42(f,a.run,true)
  assert.deepEqual(preview.affected.map(s=>s.id),['A','C','D'])
  assert.deepEqual(preview.preserved,['B'])
  assert.equal(preview.source.files[0].name,'result.md')
  assert.equal(f.calls.length,4)
  await assert.rejects(f.command('rerun',{...preview,confirmed:false}),Notice)
  await assert.rejects(f.command('rerun',{...preview,includeSource:false}),Notice)
  await assert.rejects(f.command('rerun',{...preview,run:b.run}),Notice)
  const one={...preview,note:'只修正标题'}
  const race=await Promise.allSettled([f.command('rerun',one),f.command('rerun',one)])
  assert.equal(race.filter(r=>r.status==='fulfilled').length,1)
  await f.drain()
  const revised=f.list()[0]
  assert.equal(revised.state,'done',JSON.stringify(revised.tasks.map(r=>r.reason)))
  const [a2,b2,c2,d2]=revised.tasks
  assert.equal(f.calls.length,7)
  assert.equal(b2.run,b.run)
  assert.notEqual(a2.run,a.run)
  assert.equal(a2.versions.length,2)
  assert.notEqual(a2.versions[0].files[0].digest,a2.versions[1].files[0].digest)
  assert.match(f.calls[4].prompt,/原始报告第1版/)
  assert.match(f.calls[4].prompt,/只修正标题/)
  assert.match(f.calls[5].prompt,/原始报告第2版/)
  assert.deepEqual(f.w.step(c.run).afterRuns,[a.run])
  assert.deepEqual(f.w.step(d.run).afterRuns,[c.run,b.run])
  assert.deepEqual(f.w.step(d2.run).afterRuns,[c2.run,b.run])
  await f.restart()
  const history=await preview42(f,a.run)
  assert.equal(history.source.ordinal,1)
  assert.deepEqual(history.affected.map(s=>s.id),['C','D'])
  const reads=[]
  f.execute=async({task,prompt,member})=>{
    if(f.w.step(task.run).node!=='C')return
    const source=prompt.match(/"source":"(m:\d+)"/)?.[1]
    const index=Number(prompt.match(/"index":(\d+)/)?.[1])
    const result=await f.room.group.media.read('main',source,member,{index})
    reads.push(JSON.parse(result.text).text)
  }
  await f.command('rerun',history)
  await f.drain()
  assert.deepEqual(reads,['revision 1'])
  const [a3,b3,c3,d3]=f.list()[0].tasks
  assert.equal(f.calls.length,9)
  assert.equal(a3.run,a2.run)
  assert.equal(b3.run,b.run)
  assert.deepEqual(f.w.step(c3.run).afterRuns,[a.run])
  assert.deepEqual(c3.versions.at(-1).reference,{run:a.run,ordinal:1})
  assert.match(f.calls[7].prompt,/原始报告第1版/)
  assert.doesNotMatch(f.calls[7].prompt,/原始报告第2版/)
  assert.equal(c3.quality.status,'passed')
  assert.deepEqual(f.w.step(d3.run).afterRuns,[c3.run,b.run])
  assert.equal(f.list()[0].state,'done')
  await f.restart()
  assert.equal(f.calls.length,9)
  assert.equal(files.length,2)
  assert.deepEqual(f.db.all('PRAGMA foreign_key_check'),[])
})

test('rerun rejects withdrawn, edited, cross-session or changed files before consuming a single slot',async t=>{
  const f=fixture(t),files=reports42(f)
  const [a,b,c,d]=(await graph42(f)).tasks
  const p=await preview42(f,a.run)
  assert.ok((await preview42(f,d.run)).blocked)
  await assert.rejects(f.command('rerun',{...p,token:'invalid'}),Notice)
  await assert.rejects(f.command('rerun',{...p,session:'other',bindingId:f.room.workspace.route('other').bindingId}),Notice)
  writeFileSync(files[0],'tampered')
  await assert.rejects(f.command('rerun',p),Notice)
  writeFileSync(files[0],'revision 1')
  const original=f.db.get("SELECT seq FROM messages WHERE thread=? AND json_extract(data,'$.kind')='user' LIMIT 1",a.thread)
  for(const key of ['m:'+original.seq,f.list()[0].anchor]){
    f.db.sql('INSERT INTO group_marks VALUES(?,?,?,?)','main',key,1,'{"edited":true}')
    await assert.rejects(f.command('rerun',p),Notice)
    f.db.sql('DELETE FROM group_marks WHERE session=? AND item=?','main',key)
  }
  const row=f.w.step(c.run)
  const message=f.room.group.plan.answer(row)
  f.db.sql('INSERT INTO group_marks VALUES(?,?,?,?)','main','m:'+message.seq,1,'{"deleted":true}')
  await assert.rejects(f.command('rerun',p),Notice)
  assert.equal(f.list()[0].tasks[2].versions[0].available,false)
  assert.equal(f.list()[0].tasks[2].versions[0].excerpt,'')
  assert.equal(f.calls.length,4)
  assert.deepEqual(f.list()[0].tasks.map(t=>t.run),[a.run,b.run,c.run,d.run])
})

test('upgrading a finished plan preserves its original inputs and leaves no side effects after an invalid confirmation',async t=>{
  const f=fixture(t)
  reports42(f)
  const w=await graph42(f)
  const [a,b,c,d]=w.tasks
  // Simulate a v0.41 store before the per-execution dependency table existed.
  f.db.db.exec('DROP TABLE group_workflow_inputs')
  await f.restart()
  assert.equal(f.calls.length,4)
  const p=await preview42(f,a.run,true)
  await assert.rejects(f.command('rerun',{...p,note:'新'.repeat(2001)}),Notice)
  assert.equal(f.list()[0].version,w.version)
  assert.equal(f.db.get('SELECT COUNT(*) n FROM group_workflow_inputs').n,0)
  await f.command('rerun',{...p,note:'仅此轮核对标题格式'})
  await f.drain()
  assert.deepEqual(f.w.step(c.run).afterRuns,[a.run])
  assert.deepEqual(f.w.step(d.run).afterRuns,[c.run,b.run])
  assert.equal(f.list()[0].state,'done')
  const historical=await preview42(f,a.run,true)
  await f.command('rerun',historical)
  await f.drain()
  assert.doesNotMatch(f.calls[7].prompt,/仅此轮核对标题格式/)
  assert.doesNotMatch(f.calls[8].prompt,/仅此轮核对标题格式/)
  assert.equal(f.list()[0].tasks[1].run,b.run)
  assert.equal(f.list()[0].state,'done')
})

test('reruns retain the original approval even if the team setting has since been relaxed',async t=>{
  const f=fixture(t)
  const team=f.db.profiles().find(p=>p.id===f.team)
  f.db.save({...team,approval:true},models)
  const draft=await f.draft([node('A',f.a),node('B',f.b,['A'])])
  await f.command('confirm',draft)
  await f.drain()
  const approve=async(index,slot)=>{
    const row=f.list()[0].tasks[index]
    assert.equal(row.status,'approval')
    f.flow.approve(row.thread,row.run,slot,true)
    await f.drain()
  }
  for(const i of [0,1])for(const slot of ['plan','final'])await approve(i,slot)
  assert.equal(f.list()[0].state,'done')
  f.db.save({...f.db.profiles().find(p=>p.id===f.team),approval:false},models)
  const p=await preview42(f,f.list()[0].tasks[0].run)
  assert.equal(p.approval,true)
  await f.command('rerun',p)
  await f.drain()
  assert.equal(f.calls.length,2)
  await approve(1,'plan')
  assert.equal(f.calls.length,3)
  assert.ok((await preview42(f,p.run)).blocked)
  await approve(1,'final')
  assert.equal(f.list()[0].state,'done')
})
