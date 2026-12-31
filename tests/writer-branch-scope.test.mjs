import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync,writeFileSync,mkdirSync,symlinkSync,rmdirSync,realpathSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {setTimeout as pause} from 'node:timers/promises'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {writerWaiting,writerRoot,writePaths,reserveWriter} from '../plugin/group-writers.js'

const text=path=>readFileSync(path,'utf8')
const privateFile=(agent,name)=>join(agent.session.header.cwd,name)
const held=(f,job)=>JSON.parse(f.db.get('SELECT paths FROM group_writer_claims WHERE run=?',job.run).paths)
const checks=f=>f.db.get('SELECT count(*) n FROM group_writer_checks').n
async function workers(t,cross,writeScopes=[],task){
  const f=await mergeHost(t,{file:'src/a.txt',base:'before\n'})
  const sid=cross?'other':'main'
  if(cross){
    const route=f.room.group.current(sid)
    f.db.tx(()=>saveBinding(f.room,route,{path:f.repo,confirmed:true,scope:'session',
      locationVersion:locations(f.room,route).locationVersion}))
  }
  const jobs=[await f.room.sessionPost('main',{text:'@甲 '+(task||'修改业务逻辑'),writeScopes}),
    await f.room.sessionPost(sid,{text:'@乙 '+(task||'更新页面')})]
  await f.pending(2)
  const [a,b]=jobs.map(f.agent)
  b.session.header.parentSession=sid
  assert.notEqual(a.session.header.cwd,b.session.header.cwd)
  return {f,jobs,a,b}
}

const named='在自己的分支工作目录新建 report.txt'
test('28 an explicit branch location only defers a plain private name',()=>{
  for(const task of [named,'在各自的工作目录下创建 "report.txt"','请在自己的分支目录中写入 report.txt。'])
    assert.deepEqual(writePaths(task),[],task)
  for(const task of ['在工作目录新建 report.txt','新建 report.txt','在仓库新建 report.txt',
    '在自己的分支工作目录新建 report.txt，并修改 src/orders.txt'])
    assert.ok(writePaths(task).includes('report.txt'),task)
  assert.deepEqual(writePaths(named,['report.txt']),['report.txt'])
  assert.deepEqual(writePaths('在自己的分支工作目录新建 src/a.txt'),['src/a.txt'])
})
for(const cross of [false,true])test('28 two named private files start together, cross='+cross,hostOptions,async t=>{
  const {f,jobs,a,b}=await workers(t,cross,[],named)
  for(const job of jobs)assert.equal(f.db.get('SELECT onDemand FROM group_writer_claims WHERE run=?',job.run).onDemand,1)
  await Promise.all([a,b].map(actor=>f.ok(actor,'write',{file_path:'report.txt',content:actor.id})))
  assert.deepEqual(jobs.map(job=>held(f,job)),[[],[]])
  for(const actor of [a,b])assert.equal(text(privateFile(actor,'report.txt')),actor.id)
  // Actual writes to the checkout must go through normal admission even
  // when the original text referred exclusively to private outputs.
  const file_path=join(f.repo,'report.txt')
  await f.ok(a,'write',{file_path,content:'original'})
  const result=await f.run(b,'write',{file_path,content:'stale'})
  assert.equal(result.isError,true)
  assert.equal(text(file_path),'original')
  assert.deepEqual(held(f,jobs[0]),['report.txt'])
  assert.equal(checks(f),0)
})
test('28 the same text cannot exempt a declared directory, legacy reservation or a required shared target',hostOptions,async t=>{
  const {f,jobs,a}=await workers(t,true,['src'],named)
  assert.deepEqual(held(f,jobs[0]),['src'])
  await f.ok(a,'write',{file_path:'report.txt',content:'private'})
  assert.deepEqual(held(f,jobs[0]),['src'])
  const peer=jobs[1]
  const reconstruct=opts=>f.db.tx(()=>{
    f.db.sql('DELETE FROM group_writer_claims WHERE run=?',peer.run)
    reserveWriter(f.room,'other',peer.run,{text:named,...opts})
    return held(f,peer)
  })
  assert.deepEqual(reconstruct({legacy:true}),['report.txt'])
  assert.deepEqual(reconstruct({acceptance:['必须修改 data.txt']}),['data.txt'])
  assert.deepEqual(f.db.all('SELECT path FROM group_writer_targets WHERE run=? AND required',peer.run).map(r=>r.path),['data.txt'])
})

for(const cross of [false,true])for(const tool of ['write','edit']){
  test('independent task directories, reverse file order, '+tool+', cross='+cross,hostOptions,async t=>{
    const {f,jobs,a,b}=await workers(t,cross)
    async function change(actor,name){
      const path=privateFile(actor,name),content=actor.id+name
      const file_path=actor===a?name:path
      if(tool==='edit'){
        writeFileSync(path,'old')
        await f.ok(actor,'read',{file_path})
        await f.ok(actor,tool,{file_path,old_string:'old',new_string:content})
      }else await f.ok(actor,tool,{file_path,content})
      assert.equal(text(path),content)
      assert.equal(existsSync(join(f.repo,name)),false)
    }
    await Promise.all([change(a,'one.txt'),change(b,'two.txt')])
    await Promise.all([change(a,'two.txt'),change(b,'one.txt')])
    assert.deepEqual(jobs.map(job=>held(f,job)),[[],[]])
    for(const job of jobs)assert.ok(!writerWaiting(f.db,job.run))
    assert.equal(checks(f),0)
    assert.equal(f.text(),'before\n')
  })
}

test('default workspace with no explicit repository also keeps branch files independent',hostOptions,async t=>{
  const f=await mergeHost(t,{separateWorkspace:true})
  const jobs=[]
  for(const [sid,name] of [['main','甲'],['other','乙']]){
    const route=f.room.group.current(sid)
    f.db.tx(()=>saveBinding(f.room,route,{repo:'',scope:'session',confirmed:true,locationVersion:locations(f.room,route).locationVersion}))
    assert.equal(writerRoot(f.room,sid),realpathSync.native(f.repo))
    assert.equal(locations(f.room,route).source,'none')
    jobs.push(await f.room.sessionPost(sid,{text:'@'+name+' 修改业务逻辑'}))
  }
  await f.pending(2)
  const [a,b]=jobs.map(f.agent)
  b.session.header.parentSession='other'
  await Promise.all([a,b].map(actor=>f.ok(actor,'write',{file_path:'doc.txt',content:actor.id})))
  for(const actor of [a,b])assert.equal(text(privateFile(actor,'doc.txt')),actor.id)
  assert.deepEqual(jobs.map(job=>held(f,job)),[[],[]])
})

test('branch reads cannot authorize an actual shared overwrite or poison a valid shared read',hostOptions,async t=>{
  const {f,jobs,a,b}=await workers(t,true)
  const local=privateFile(a,f.file)
  mkdirSync(dirname(local),{recursive:true})
  writeFileSync(local,'private\n')
  await f.ok(a,'read',{file_path:local})
  const result=await f.run(a,'write',{content:'wrong'})
  assert.equal(result.isError,true)
  assert.equal(f.text(),'before\n')
  await f.ok(a,'read')
  await f.ok(a,'read',{file_path:local})
  await f.ok(a,'edit',{old_string:'before',new_string:'shared'})
  await f.ok(a,'edit',{file_path:local,old_string:'private',new_string:'local'})
  assert.equal(text(local),'local\n')
  assert.deepEqual(held(f,jobs[0]),[f.file])
  await f.ok(b,'read')
  await f.ok(b,'edit',{old_string:'shared',new_string:'peer'})
  assert.equal(f.text(),'peer\n')
  assert.equal(checks(f),0)
})

test('a declared exclusive scope still protects the checkout, not a peer scratch file',hostOptions,async t=>{
  const {f,jobs,a,b}=await workers(t,true,['src'])
  const name='src/new.txt',file_path=join(f.repo,name)
  await f.ok(b,'write',{file_path:privateFile(b,name),content:'private'})
  await f.ok(a,'write',{file_path:privateFile(a,name),content:'independent'})
  assert.deepEqual(held(f,jobs[0]),['src'])
  const call=f.run(b,'write',{file_path,content:'shared'})
  try{
    for(let n=0;n<100&&!writerWaiting(f.db,jobs[1].run);n++)await pause(10)
    assert.match(writerWaiting(f.db,jobs[1].run)??'',/并行修改/)
    assert.equal(existsSync(file_path),false)
  }finally{await f.deliver(jobs[0],'完成')}
  const result=await call
  assert.equal(result.isError,false,result.error?.message)
  assert.equal(text(file_path),'shared')
  assert.equal(checks(f),0)
})

test('a change during approval cannot redirect a branch write to the shared repository',hostOptions,async t=>{
  const {f,jobs,a}=await workers(t,true)
  const folder=privateFile(a,'local')
  mkdirSync(folder)
  f.gate=async()=>({kind:'ask',reason:'Confirm'})
  f.approve=async()=>{
    rmdirSync(folder)
    symlinkSync(join(f.repo,'src'),folder,process.platform==='win32'?'junction':'dir')
    return 'allowed-once'
  }
  const result=await f.run(a,'write',{file_path:join(folder,'new.txt'),content:'unexpected'})
  assert.equal(f.audit.filter(e=>e.phase==='approval').length,1)
  assert.equal(result.isError,true)
  assert.equal(existsSync(join(f.repo,'src/new.txt')),false)
  assert.deepEqual(held(f,jobs[0]),[])
  assert.equal(checks(f),0)
})
