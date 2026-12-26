import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {existsSync,mkdirSync,writeFileSync} from 'node:fs'
import {acceptanceSettings} from '../plugin/acceptance-settings.js'
import {installAcceptance} from '../plugin/acceptance-agent.js'
import {BrowserChecks} from '../plugin/browser-check.js'
import {diagnose,scopedSuite} from '../plugin/browser-trace.js'
import {fixture} from './dispatch-fixture.mjs'

const image=Buffer.from('a screenshot').toString('base64')
const getRoutes="app.get('/api/orders',list);app.get('/api/bills',list)"
const writeRoutes="app.get('/api/orders',list);app.post('/api/orders',create);app.delete('/api/orders/:id',remove)"
const clean={failure:'',remaining:[],uncertain:false}

async function setup(t,execute,{writable=false,auto=false,mode='isolated',repair=false,maxRetests}={}){
  const f=fixture(t)
  const server=join(f.path,'server.js')
  writeFileSync(server,writable?writeRoutes:getRoutes)
  writeFileSync(join(f.path,'index.html'),writable?'<input data-testid="query">':"<script>fetch('/api/orders');fetch('/api/bills')</script>")
  const start=()=>{
    // The dispatch fixture shares its database and repo folder; keep generated
    // evidence separate from the source index, as on a real installation.
    f.db.base=join(f.path,'artifacts')
    mkdirSync(f.db.base,{recursive:true})
    const service=new BrowserChecks(f.room,execute)
    installAcceptance(f.room,service)
    service.ready=async()=>true
    t.after(()=>service.close())
    return service
  }
  let service=start()
  const act=(op,p={},session='main')=>{
    const r=f.room.group.current(session)
    return service.handle({op,session,team:r.team,bindingId:r.bindingId,...p})
  }
  let invoked=0
  if(repair){
    const control=f.room.group.control
    control.row=()=>({team:f.team,member:f.a,status:'done'})
    control.receipt=()=>({actions:['rework']})
    control.act=()=>{invoked++;throw Error('unexpected rework')}
  }
  const requirement=writable?'支持查询':''
  if(mode==='paired')await acceptanceSettings(f.room,{...f.room.group.current('main'),op:'save',version:'',patch:{mode}})
  const {plan}=await act('scan',{requirement})
  const config={...(await act('status')).config,url:'http://localhost:4181/',auto,mode,requirement,maxRetests,repairRun:repair?'original':''}
  const {version}=await act('save',{version:'',config,confirmed:true,hash:plan.hash})
  return {f,server,act,version,config,plan,invoked:()=>invoked,
    done:async()=>{await Promise.all([...service.jobs.values()].map(j=>j.done));return (await act('status')).history[0]},
    tick:async()=>{await service.tick();await service.tick()},
    restart:async()=>{await service.close();await f.restart();service=start()}}
}
function receipt(root,key='api-list'){
  return {root,key,layer:key==='open'?'UI':'API',label:key==='open'?'首页':'列表',ok:true,requests:[{method:'GET',path:root,status:200,output:{items:[]}}]}
}

test('restrictive settings reject old approvals and remove disk, image, body and write access from a fresh suite',async t=>{
  const attempts=[]
  const {f,act,done,config,version,plan}=await setup(t,async(cfg,emit)=>{
    attempts.push(cfg)
    const items=cfg.suite.map(r=>({...receipt(r.root),image,requests:[{output:{text:'unexpected-data'}}]}))
    items.forEach(emit)
    return {...clean,items,requests:items[0].requests}
  },{writable:true})
  const r=f.room.group.current('main')
  await acceptanceSettings(f.room,{...r,op:'save',version:'',patch:{allowReports:false,allowEvidence:false,allowDelete:false}})
  await assert.rejects(act('run',{version}),/授权失效/)
  const next=await act('save',{version,config:{...config,permissions:{allowDelete:true}},confirmed:true,hash:plan.hash})
  const {progress:{id}}=await act('run',{version:next.version})
  await done()
  assert.equal(attempts.length,1)
  assert.equal(attempts[0].screenshots,false)
  assert.equal(attempts[0].suite[0].write,false)
  assert.equal(next.config.profile.access,'read')
  assert.equal(existsSync(join(f.db.base,'browser-reports',id)),false)
  assert.equal(f.db.all('SELECT path FROM browser_reviews').length,0)
  const trace=await act('trace',{id})
  assert.deepEqual(trace.steps[0].requests,[])
  assert.equal(trace.steps[0].screenshot,false)
  for(const name of ['report.html','evidence.json','report.md','cases.md','design.md']){
    const result=await act('report',{id,name})
    assert.ok(result.text)
    assert.ok(!result.text.includes(image)&&!result.text.includes('unexpected-data'))
  }
  await assert.rejects(act('report',{id,name:'report.md'},'other'))
})

test('paired sessions require an opt-in and restoring permissions never reactivates a revoked scheduled run',async t=>{
  let executions=0
  const {f,act,version,config,plan,restart,tick,done}=await setup(t,async(cfg,emit)=>{
    executions++
    for(const r of cfg.suite)emit(receipt(r.root))
    return clean
  },{auto:true})
  const change=(version,patch)=>acceptanceSettings(f.room,{...f.room.group.current('main'),op:'save',version,patch})
  const save={confirmed:true,hash:plan.hash,config:{...config,mode:'paired'},version}
  await assert.rejects(act('save',save),/配对登录态/)
  const first=await change('',{mode:'paired'})
  await assert.rejects(act('save',{...save,settingsVersion:''}),/权限已变化/)
  const paired=await act('save',save)
  const off=await change(first.version,{mode:'isolated'})
  await change(off.version,{mode:'paired'})
  await restart()
  assert.equal((await act('status')).needsReview,true)
  await assert.rejects(act('run',{version:paired.version}),/授权失效/)
  await tick()
  assert.equal(executions,0)
  const approved=await act('save',{...save,version:paired.version})
  await act('run',{version:approved.version})
  await done()
  assert.ok(executions)
})

test('records live progress, scopes evidence to the initiating session and replays only an unfinished module',async t=>{
  const hold=Promise.withResolvers(),started=Promise.withResolvers(),attempts=[]
  const {f,act,version,done,restart}=await setup(t,async(config,emit)=>{
    attempts.push(config)
    for(const {root} of config.suite){
      emit(receipt(root))
      const page=receipt(root,'open')
      if(root==='/api/orders'&&attempts.length===1){
        emit({...page,ok:false,error:'控件未找到',image})
        started.resolve()
        await hold.promise
        return {...clean,failure:'open'}
      }
      emit(page)
    }
    return clean
  })
  const reports=[]
  f.room.publishAcceptance=async(r,run)=>{reports.push([r.session,run.id]);throw Error('delivery unavailable')}
  const {progress:{id}}=await act('run',{version})
  try{
    await started.promise
    const {progress}=await act('status')
    assert.equal(progress.id,id)
    assert.equal(progress.completed,4)
    assert.equal(progress.failed,1)
    assert.equal(progress.lastStep,'/api/orders · 首页')
    const live=await act('trace',{id})
    assert.equal(live.open,true)
    assert.equal(live.steps[3].screenshot,true)
    assert.equal(live.steps[3].image,undefined)
    assert.equal(live.steps[3].requests[0].path,'/api/orders')
    assert.equal(live.stage,'页面测试')
    assert.equal(live.resumable,false)
    assert.deepEqual(await act('evidence',{id,round:1,index:3}),{image})
    await assert.rejects(act('evidence',{id,round:1,index:0}),/没有截图/)
    const foreign=await act('status',{},'other')
    assert.equal(foreign.foreign,true)
    assert.equal(foreign.progress,undefined)
    for(const op of ['trace','report','evidence','resume','stop','run','disable'])
      await assert.rejects(act(op,{version,id,round:1,index:3,name:'report.md'},'other'),/会话/)
  }finally{hold.resolve()}
  const failed=await done()
  assert.deepEqual(reports,[['main',id]])
  assert.equal(failed.open,false)
  assert.equal(failed.diagnosis.kind,'tool')
  assert.equal(failed.resumable,true)
  assert.deepEqual(failed.retryRoots,['/api/orders'])
  await restart()
  assert.deepEqual((await act('status',{},'other')).history,[])
  assert.deepEqual(await act('evidence',{id,round:1,index:3}),{image})
  await assert.rejects(act('resume',{id,version,confirmed:true,root:'/api/bills'}),/未完成/)
  await assert.rejects(act('resume',{id,version}),/请确认/)
  const retry=await act('resume',{id,version,confirmed:true,root:'/api/orders'})
  const last=await done()
  assert.equal(last.id,retry.progress.id)
  assert.equal(last.status,'通过',last.note)
  assert.equal(last.sourceId,id)
  assert.equal(last.resumable,false)
  assert.deepEqual(attempts[1].suite.map(x=>x.root),['/api/orders'])
  assert.notEqual(attempts[0].tag,attempts[1].tag)
  assert.equal((await act('trace',{id})).steps.length,4)
  assert.equal((await act('trace',{id:last.id})).steps.length,2)
  assert.match((await act('report',{id:last.id,name:'report.md'})).text,/仅本次重测范围/)
})

test('unfinished writes block retries and repair until explicit cleanup acknowledgement, then use fresh data',async t=>{
  const attempts=[]
  const {act,version,done,invoked}=await setup(t,async(config,emit)=>{
    attempts.push(config.tag)
    emit(receipt('/api/orders'))
    if(attempts.length===1)throw Error('OUTCOME_UNKNOWN')
    return clean
  },{writable:true,repair:true,mode:'paired'})
  const {progress:{id}}=await act('run',{version})
  const first=await done()
  assert.equal(first.diagnosis.kind,'cleanup',first.note)
  assert.equal(first.resumable,false)
  assert.equal(invoked(),0)
  const status=await act('status')
  assert.equal(status.barrier.tag,attempts[0])
  await assert.rejects(act('resume',{id,version,confirmed:true}),/清理/)
  await assert.rejects(act('acknowledge',{version,tag:'wrong',confirmed:true}),/核对/)
  const cleared=await act('acknowledge',{version,tag:attempts[0],confirmed:true})
  assert.equal(cleared.history[0].resumable,true)
  await act('resume',{id,version:cleared.version,confirmed:true})
  const second=await done()
  assert.equal(second.status,'覆盖不全')
  assert.equal(attempts.length,2)
  assert.notEqual(attempts[0],attempts[1])
  assert.equal(invoked(),0)
})

test('interrupted jobs keep receipts, cannot auto-run on restart or silently retry changed code',async t=>{
  let count=0
  const {f,act,server,version,done,tick,restart}=await setup(t,async(config,emit)=>{
    count++;emit(receipt('/api/bills'))
    throw Error('连接失败')
  },{auto:true})
  const {progress:{id}}=await act('run',{version})
  await done()
  f.db.sql("UPDATE browser_checks SET summary=json_set(summary,'$.open',json('true')) WHERE id=?",id)
  await restart()
  const detail=await act('trace',{id})
  assert.equal(detail.diagnosis.kind,'interrupted')
  assert.equal(detail.open,false)
  assert.equal((await act('status')).paused,true)
  assert.equal(detail.resumable,true)
  assert.equal(detail.steps.length,1)
  writeFileSync(server,getRoutes+'\nconst changed=true')
  await tick()
  assert.match((await act('status')).waiting,/中断/)
  await act('resume',{id,version,confirmed:true})
  const failed=await done()
  assert.equal(failed.review,true)
  assert.equal(failed.resumable,false)
  assert.equal(count,1)
})

test('read-only entry guard still runs before a partial retry',()=>{
  const resources=['/api/bills','/api/orders'].map(root=>({root,list:root,ops:['create','delete'],write:true,entry:[]}))
  const plan={design:{resources,cases:resources.map(({root})=>({root}))}}
  const profile={entry:'/bills',resource:'/api/bills',access:'owned'}
  const {suite,focus}=scopedSuite(plan,profile,['/api/orders'])
  assert.equal(suite[0].checkPage.entry,'/bills')
  assert.equal(suite[0].write,false)
  assert.equal(suite[1].write,true)
  assert.deepEqual(focus.design.cases,[{root:'/api/orders'}])
  assert.throws(()=>scopedSuite(plan,profile,['/api/unknown']),/已变化/)
})

test('browser unavailable before first receipt leaves a diagnosis and does not dispatch a developer',async t=>{
  const {act,version,done,invoked}=await setup(t,async()=>{throw Error('浏览器未配对')},{repair:true})
  const {progress:{id}}=await act('run',{version})
  const result=await done()
  assert.equal(result.status,'未通过')
  assert.equal(result.diagnosis.kind,'tool')
  assert.equal(result.resumable,true)
  assert.equal(result.lastStep,'')
  const trace=await act('trace',{id})
  assert.deepEqual(trace.steps,[])
  assert.ok(trace.stages.some(s=>s.note==='浏览器未配对'))
  assert.match((await act('report',{id,name:'report.html'})).text,/浏览器未配对/)
  assert.equal(invoked(),0)
})

test('only matching business assertions with evidence and verified cleanup allow repair',()=>{
  const root='/api/orders'
  const suite=[{root,list:root,create:root,ops:['search'],write:true}]
  const tag='AT-aabbccddeeff',title=tag+'-0-api'
  const prior={...receipt(root,'api-create'),requests:[{method:'POST',path:root,status:201,input:{title},output:{id:1,title}}]}
  const step={...receipt(root,'api-search'),ok:false,error:'查询未命中本轮数据'}
  const issue=(item={},round={})=>diagnose({status:'未通过',rounds:[{...clean,tag,failure:step.key,items:[prior,{...step,...item}],...round}]},suite)
  assert.equal(issue().repairable,true)
  assert.equal(issue({},{items:[step]}).repairable,false)
  assert.equal(issue({},{tag:'AT-000000000000'}).repairable,false)
  for(const [change,kind] of [[{status:401},'permission'],[{status:500},'service'],[{status:502},'environment'],[{path:'/api/bills'},'unknown'],[{output:null},'unknown']]){
    const result=issue({requests:[{...step.requests[0],...change}]})
    assert.equal(result.repairable,false)
    assert.equal(result.kind,kind)
  }
  for(const state of [{remaining:['1']},{remaining:null},{uncertain:true},{coverage:{missingGuard:true}},{failure:''},{items:[step,{...step,error:'浏览器未连接'}]}])
    assert.equal(issue({},state).repairable,false)
  assert.equal(issue({error:'定位控件失败'}).repairable,false)
  assert.equal(issue({layer:'UI'}).repairable,false)
})

test('cannot initiate repair from HTTP errors, even with a selected developer',async t=>{
  const {act,version,done,invoked}=await setup(t,async(config,emit)=>{
    emit({...receipt('/api/orders'),ok:false,error:'服务异常',requests:[{method:'GET',path:'/api/orders',status:500}]})
    return {...clean,failure:'api-list'}
  },{writable:true,repair:true})
  await act('run',{version})
  const failed=await done()
  assert.equal(failed.diagnosis.kind,'service')
  assert.equal(invoked(),0)
  assert.equal(failed.rounds,1)
})

for(const maxRetests of [1,2])test('only the original developer receives verified failures, stopping after '+maxRetests+' reworks',async t=>{
  const calls=[],tags=[]
  const {f,act,version,done}=await setup(t,async(config,emit)=>{
    const r=config.suite.find(r=>r.root==='/api/orders')
    tags.push(config.tag)
    const value=config.tag+'-0-api'
    const data={[r.field||'title']:value}
    emit({...receipt(r.root,'api-create'),requests:[{method:'POST',path:r.create,status:201,input:data,output:{...data,id:1}}]})
    emit({...receipt(r.root,'api-search'),ok:false,error:'查询未命中本轮数据',requests:[{method:'GET',path:r.list,status:200,output:{items:[]}}]})
    emit(receipt(r.root,'api-cleanup'))
    return {...clean,failure:'api-search'}
  },{writable:true,repair:true,maxRetests})
  const control=f.room.group.control
  control.row=(session,id)=>({team:f.team,member:f.a,thread:'dev',status:'done',run:id})
  control.act=async request=>{
    calls.push(request)
    return {run:'repair-'+calls.length}
  }
  await act('run',{version})
  const result=await done()
  assert.equal(calls.length,maxRetests,JSON.stringify({result,tags}))
  assert.deepEqual(calls.map(c=>c.run),['original','repair-1'].slice(0,maxRetests))
  assert.ok(calls.every(c=>c.member===f.a&&c.op==='rework'&&c.session==='main'))
  assert.equal(result.rounds,maxRetests+1)
  assert.equal(new Set(tags).size,maxRetests+1)
  assert.equal(result.status,'未通过')
  assert.ok((await act('status')).paused)
  const {steps,stages}=await act('trace',{id:result.id})
  assert.deepEqual(steps.filter(s=>!s.ok).map(s=>s.round),[1,2,3].slice(0,maxRetests+1))
  assert.equal(stages.filter(s=>s.stage==='修复中').length,maxRetests)
})
