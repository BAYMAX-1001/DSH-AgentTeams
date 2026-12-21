import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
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
    return {text:'交付 '+member.name,model:member.model,provider:member.provider,sessionId:branch,tokens:7}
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

test('revising a single draft spends no calls, validates identities, dependency graph, approvals and versions',async t=>{
  const f=fixture(t)
  for(const bad of [[node('A','other')],[node('A'),node('A')],[node('A','',['B'])],[node('A','',['B']),node('B','',['A'])],
    [node('A',f.a,[],{kind:'develop'})],[node('A','',[],{model:'offline'})],Array.from({length:17},(_,i)=>node('T'+i))])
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
  f.execute=({task})=>{original??=task.run}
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
    node('R',f.b,['A'],{kind:'review',acceptance:['输出有效']}),node('C',f.c,['R'])],{autoRepair:true})
  await f.command('confirm',draft)
  await f.drain()
  const w=f.list()[0]
  assert.equal(w.tasks.length,5,JSON.stringify(w))
  assert.equal(w.tasks[1].quality.status,'failed')
  assert.equal(w.tasks[3].kind,'fix')
  assert.equal(w.tasks[4].kind,'review')
  assert.deepEqual(w.tasks[2].after,[w.tasks[4].id])
  assert.equal(w.state,'done')
  assert.equal(f.calls.length,5)
  assert.equal(f.w.repair(w.tasks[1].run),false)
})
