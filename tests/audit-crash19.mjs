import {mkdirSync} from 'node:fs'
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {join,resolve,dirname,basename} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {setTimeout as pause} from 'node:timers/promises'
import test from 'node:test'
const home=resolve('.sandbox'), self=fileURLToPath(import.meta.url)
if(process.argv[2]==='child'){
 const dir=process.argv[3],point=process.argv[4]
 assert.equal(dirname(dir),home)
 assert.match(basename(dir),/^fault-[a-z0-9]{6}$/i)
 globalThis.testCrashPath=dir
 if(point.startsWith('queue-')){
   const {fixture,item}=await import('../.sandbox/crash19-fixture.mjs')
   const f=fixture({after(){}})
   f.user('human','请分别修改订单文件')
   const jobs=[]
   for(let i=0;i<9;i++){
     const task='修改 src/orders'+i+'.js'
     jobs.push(i%2?(await f.send([item(task)],'direct'+i))[0]:
       await f.room.sessionPost('main',{text:'@甲 '+task,requestId:'user'+i}))
   }
   await f.pending(1)
   writeFileSync(join(dir,'meta.json'),JSON.stringify({jobs,leader:f.leader,a:f.a,b:f.b,team:f.team,events:f.events}))
   if(point==='queue-waiting')process.exit(84)
   if(point==='queue-ready')f.room.group.workerPrompt=()=>process.exit(85)
   if(point==='queue-stage')f.flow.runtime.request=()=>process.exit(86)
   await f.deliver(jobs[0],'完成')
   await f.pending(2)
   process.exit(87)
 }
 const {mergeHost}=await import('../.sandbox/crash19-merge.mjs')
 const f=await mergeHost({after(){}},{base:'old\n',file:'src/order.txt'})
 const p=await f.call('group_plan',{op:'draft',goal:'修改后输出报告',tasks:[
  {id:'A',member:'甲',task:'修改 src/order.txt',writeScopes:['src/order.txt']},
  {id:'B',member:'乙',task:'汇总生成报告',after:['A']}]})
 await f.pending(1)
 const j=f.room.group.workflow.runs(p.id)[0], a=f.agent(j)
 const {workerHost}=await import('./compaction-host.mjs')
 const h=await workerHost({after(){}},f,f.calls[0])
 a.session.snapshotEvents=()=>h.session.snapshotEvents()
 writeFileSync(join(dir,'meta.json'),JSON.stringify({p,j,leader:f.leader,a:f.a,b:f.b,team:f.team,events:f.events}))
 const orig=f.fs.editText.bind(f.fs)
 f.fs.editText=async(...args)=>{
  if(point==='before')process.exit(81)
  const done=await orig(...args)
  if(point==='after')process.exit(82)
  return done
 }
 await f.ok(a,'read')
 for(let i=0;i<Number(process.env.FAULT_COMPACTIONS||6);i++){if(i)h.chunks();assert.ok(await h.compact())}
 await f.ok(a,'edit',{old_string:'old',new_string:'new'})
 process.exit(83)
}else{
 mkdirSync(home,{recursive:true})
 const src=readFileSync('tests/dispatch-fixture.mjs','utf8').replaceAll('\r\n','\n')
 const create=src.slice(src.indexOf('  const [leader,a,b'),src.indexOf('  const originals'))
 const aux=src.replace("mkdtempSync(join(tmpdir(),'team-dispatch41-'))","globalThis.testCrashPath")
  .replace('rmSync(path,{recursive:true,force:true})','')
  .replace(create,"  const {leader,a,b,team}=globalThis.savedIds||(()=>{\n"+create+"  return {leader,a,b,team}})()\n")
  .replace('    f.room.workspace.usePreset(session,team)','    if(!globalThis.savedIds)f.room.workspace.usePreset(session,team)')
 writeFileSync('.sandbox/crash19-fixture.mjs',aux)
 writeFileSync('.sandbox/crash19-merge.mjs',readFileSync('tests/merge-host-fixture.mjs','utf8').replace('./dispatch-fixture.mjs','./crash19-fixture.mjs'))
 const {fixture}=await import('../.sandbox/crash19-fixture.mjs')
 const faults=process.env.QUEUE_FAULTS?[['queue-waiting',84],['queue-ready',85],['queue-stage',86],['queue-received',87]]:
   [['before',81],['after',82],['receipt',83]]
 for(let round=1;round<=Number(process.env.FAULT_ROUNDS||1);round++)for(const [point,exit] of faults)test('abrupt writer exit '+point+' '+round,async t=>{
 const dir=mkdtempSync(join(home,'fault-'))
 assert.equal(dirname(dir),home)
 assert.match(basename(dir),/^fault-[a-z0-9]{6}$/i)
 const clean=[]
 t.after(async()=>{try{for(const release of clean)await release()}finally{rmSync(dir,{recursive:true,force:true})}})
 const child=spawnSync(process.execPath,[self,'child',dir,point],{windowsHide:true,timeout:20000,encoding:'utf8'})
 assert.equal(child.status,exit,child.stderr)
 globalThis.testCrashPath=dir
 const meta=globalThis.savedIds=JSON.parse(readFileSync(join(dir,'meta.json'),'utf8'))
 const f=fixture({after(fn){clean.push(fn)}},{extras:['丙','丁']})
 f.events.push(...meta.events)
 if(meta.jobs){
   const dispatched=exit>=86?2:1
   const expected=meta.jobs.slice(dispatched)
   for(const [i,j] of expected.entries()){
     await Promise.all(Array.from({length:32},()=>f.flow.recover()))
     await f.pending(i+1)
     assert.equal(f.calls[i].task.run,j.run)
     assert.equal((await f.deliver(j,'完成')).status,'done')
   }
   assert.deepEqual(f.calls.map(c=>c.task.run),expected.map(j=>j.run))
   const status=i=>f.db.get('SELECT status FROM threads WHERE run=?',meta.jobs[i].run).status
   assert.equal(status(0),exit===84?'interrupted':'done')
   if(dispatched===2)assert.equal(status(1),'interrupted')
   assert.equal(f.db.get('SELECT count(*) n FROM group_writer_queue').n,0)
   assert.equal(f.db.get('SELECT count(*) n FROM group_dispatch_pending').n,0)
   assert.equal(f.db.get('SELECT count(*) n FROM stages').n,meta.jobs.length)
   assert.equal(f.db.get('SELECT count(*) n FROM group_deliveries').n,meta.jobs.length-Number(exit===86))
   assert.equal(f.db.get('PRAGMA integrity_check').integrity_check,'ok')
   return
 }
 const file=()=>readFileSync(join(dir,'repo','src/order.txt'),'utf8')
 const expected=point==='before'?'old\n':'new\n'
 assert.equal(file(),expected)
 assert.equal(f.db.get('PRAGMA integrity_check').integrity_check,'ok')
 assert.equal(f.room.group.current('main').team===undefined,false)
 const wf=f.room.group.workflow
 await f.flow.recover()
 await f.dispatch.recover()
 await Promise.all(Array.from({length:32},()=>wf.recover()))
 await pause(80)
 const ops=f.db.all('SELECT confirmed FROM compact_actions')
 assert.equal(ops.length,1)
 assert.equal(ops[0].confirmed,point==='receipt'?1:0)
 const statuses=wf.runs(meta.p.id).map(j=>[j.node,j.status])
 const tools=f.db.all('SELECT name,state FROM workspace_tool_events WHERE run=?',meta.j.run)
 t.diagnostic('CRASH '+JSON.stringify({point,round,tools,statuses,file:file(),calls:f.calls.length}))
 assert.equal(file(),expected)
 assert.equal(f.calls.length,0,'unexpected launch after writer exit')
 assert.equal(statuses.length,1)
 assert.ok(!['done','running'].includes(statuses[0][1]))
 })
}
