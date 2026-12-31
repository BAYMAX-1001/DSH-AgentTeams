import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import {writerWaiting} from '../plugin/group-writers.js'
import {commandWrites,inspection} from '../plugin/command-writes.js'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'

const file='src/orders.txt'
async function workers(t,count=2){
  const f=await mergeHost(t,{file,base:'hello\n'})
  const jobs=await f.send(['甲','乙'].slice(0,count).map(member=>({member,task:'修改 '+file,writeScopes:[file]})))
  await f.pending(count)
  const [a,b]=jobs.map(f.agent)
  return {f,jobs,a,b}
}
// Only the command implementation is a test double. Never execute an opaque
// test string. The real DSH tool pipeline arbitrates the attempted mutation.
async function command(f,execute){
  const req=createRequire(process.env.DSH_BIN)
  const {defineTool}=await import(pathToFileURL(req.resolve('@deepseek-ai/dsh-tools')))
  f.ctx.tools.register(defineTool({name:'pwsh',description:'test repository command',
    parameters:{command:{type:'string',required:true},file_path:{type:'string'}},
    output:{schema:{type:'string'},render:(_,text)=>[{type:'text',text}]},
    async execute(args){
      await execute(args.command)
      return 'ok'
    }}))
}
const issued=(f,actor,cmd)=>f.run(actor,'pwsh',{command:cmd})
const active=f=>f.db.get('SELECT count(*) n FROM group_main_writes').n

test('only standalone, simple inspection arguments avoid the repository command scope',()=>{
  for(const cmd of ['git status -sb','git status --branch --short','Get-Content -Raw -LiteralPath src/订单.txt',
    'Get-Content -Raw src/orders.txt','Get-Content src/orders.txt -Raw','Get-Content -Raw "src/orders.txt"',
    'Get-Content -Path src/orders.txt -TotalCount 25','Get-Content -LiteralPath src/a.txt -Raw',
    'Get-ChildItem -Name src','Get-Content -Raw -Encoding UTF8 src/a.txt',
    'Get-Content src/a.txt | Select-Object -First 3','Get-Content -LiteralPath "src/a.txt" | Select-Object -Last 12',
    'git status --porcelain','git branch --show-current','git diff -- src/a.txt'])assert.ok(inspection(cmd,'pwsh'),cmd)
  for(const cmd of ['git status -sb >log','git status --short --branch && build','git status -sb; git add .',
    'Get-Content -Raw src/orders.txt | Set-Content out','Get-Content -Raw src/orders.txt\nwrite',
    'Get-Content -Raw $(command)','Get-Content -Raw -Wait','Get-Content -Raw file*',
    'Get-Content -Raw "$(command)"','Get-Content -Path file -TotalCount 1 >out','git diff -- src/a.txt; cmd',
    'Get-Content -Raw "file','Get-ChildItem -Name src | del','git branch --show-current > x',
    'Get-Content file | Select-Object -First 1 > out','Get-Content file | Select-Object -First 1 | Set-Content copy',
    'Get-Content x | Select-Object -First $n','Get-Content x | Select-Object -First 1; script'])
    assert.equal(inspection(cmd,'pwsh'),false,cmd)
  assert.equal(inspection('Get-Content -Raw file.txt','bash'),false)
  assert.equal(inspection('Get-Content file | Select-Object -First 3','bash'),false)
})

test('an inspection does not promote an on-demand member to exclusive repository owner',hostOptions,async t=>{
  const f=await mergeHost(t,{file})
  const job=await f.room.sessionPost('main',{text:'@甲 修改业务逻辑'})
  const peer=await f.room.sessionPost('main',{text:'@乙 更新页面'})
  await f.pending(2)
  const a=f.agent(job),b=f.agent(peer),calls=[]
  await command(f,cmd=>calls.push(cmd))
  const claim=()=>f.db.get('SELECT paths,onDemand FROM group_writer_claims WHERE run=?',job.run)
  const initial=claim()
  assert.equal(initial.onDemand,1)
  for(const cmd of ['git status --short --branch','Get-Content -Raw src/orders.txt','Get-Content src/orders.txt | Select-Object -First 3']){
    await f.ok(a,'pwsh',{command:cmd})
    assert.deepEqual(claim(),initial)
    assert.equal(active(f),0)
  }
  const file_path=join(f.repo,'src/new.txt')
  await f.ok(b,'write',{file_path,content:'new'})
  assert.equal(readFileSync(file_path,'utf8'),'new')
  assert.equal((await issued(f,a,'Get-Content -Raw src/orders.txt >src/new.txt')).isError,true)
  assert.equal(calls.length,3)
})

test('a command cannot overwrite a live peer, inspection and the native edit path remain available',hostOptions,async t=>{
  const {f,a,b}=await workers(t)
  await f.ok(a,'read')
  await f.ok(a,'edit',{old_string:'hello',new_string:'hello-A'})
  const calls=[]
  await command(f,cmd=>{
    calls.push(cmd)
    if(cmd!=='git status')writeFileSync(f.pathname,'B')
  })
  for(const text of ["Set-Content '"+f.pathname+"' B",'python change.py','git status > '+f.pathname,'git status; foo']){
    const result=await issued(f,b,text)
    assert.equal(result.isError,true)
    assert.match(result.error.message,/共享仓库/)
  }
  assert.equal(f.text(),'hello-A\n')
  const read=await issued(f,b,'git status')
  assert.equal(read.isError,false,read.error?.message)
  assert.deepEqual(calls,['git status'])
  await f.ok(b,'read')
  await f.ok(b,'edit',{old_string:'hello-A',new_string:'hello-A-B'})
  assert.equal(f.text(),'hello-A-B\n')
  assert.equal(active(f),0)
})
test('a running command releases the repository on success or failure, and never holds up reads',hostOptions,async t=>{
  const {f,a}=await workers(t,1)
  const entered=Promise.withResolvers(),release=Promise.withResolvers()
  await command(f,async cmd=>{
    if(cmd==='python fail.py')throw Error('test failure')
    entered.resolve()
    await release.promise
  })
  const call=issued(f,a,'python change.py')
  try{
    await Promise.race([entered.promise,call.then(r=>assert.fail(r.error?.message||'call did not enter'))])
    assert.equal(active(f),1)
    await f.ok(a,'read')
    assert.equal((await issued(f,a,'python another.py')).isError,true)
  }finally{release.resolve()}
  const written=await call
  assert.equal(written.isError,false,written.error?.message)
  assert.equal(active(f),0)
  assert.equal((await issued(f,a,'python fail.py')).isError,true)
  assert.equal(active(f),0)
  await f.ok(a,'edit',{old_string:'hello',new_string:'done'})
})

test('switching the team binding between guard and dispatch cancels a command',hostOptions,async t=>{
  const {f,a,jobs}=await workers(t,1)
  const owner={project:{kind:'team'},run:jobs[0].run,agent:'a'}
  const guard=commandWrites(f.room,()=>owner)
  const exec={agent:a,name:'pwsh',arguments:{command:'python change.py'}}
  assert.equal(guard.check(owner,exec),undefined)
  const original=f.room.workspace.route.bind(f.room.workspace)
  t.mock.method(f.room.workspace,'route',id=>({...original(id),bindingId:'other'}))
  await assert.rejects(guard.execute(exec,()=>assert.fail('stale command ran')),/已变化/)
  assert.equal(active(f),0)
})

for(const correct of [false,true])test('partial two-file edit cannot deliver after a disk error, corrected='+correct,hostOptions,async t=>{
  const f=await mergeHost(t,{file,base:'hello\n'})
  const other=join(f.repo,'src/other.txt')
  writeFileSync(other,'old\n')
  const [job]=await f.send([{member:'甲',task:'修改两个文件',writeScopes:[file,'src/other.txt']}])
  await f.pending(1)
  const a=f.agent(job)
  await f.ok(a,'read')
  await f.ok(a,'edit',{old_string:'hello',new_string:'hello-A'})
  await f.ok(a,'read',{file_path:other})
  const update={file_path:other,old_string:'old',new_string:'new'}
  const save=f.fs.editText
  f.fs.editText=async()=>{throw Object.assign(new Error('no space left on device'),{code:'ENOSPC'})}
  const denied=await f.run(a,'edit',update)
  f.fs.editText=save
  assert.equal(denied.isError,true)
  assert.equal(readFileSync(other,'utf8'),'old\n')
  assert.equal(f.text(),'hello-A\n')
  await f.ok(a,'read')
  await f.ok(a,'edit',{old_string:'hello-A',new_string:'saved'})
  if(correct){
    await f.ok(a,'read',{file_path:other})
    await f.ok(a,'edit',update)
  }
  const rec=await f.deliver(job,'已完成两个文件的修改。')
  assert.equal(rec.status,correct?'done':'blocked')
  assert.equal(f.text(),'saved\n')
  assert.equal(readFileSync(other,'utf8'),correct?'new\n':'old\n')
  assert.equal(f.calls.length,1)
})

for(const op of ['edit','write'])test('a clean merge still requires business validation via '+op,hostOptions,async t=>{
  const f=await mergeHost(t,{file:'src/orders.js',base:'function load(){return {rows:[1], items:[1]}}\n\nfunction count(){return load().rows.length}\n'})
  const jobs=await f.send(['甲','乙'].map(member=>({member,task:'调整 src/orders.js',writeScopes:['src/orders.js']})))
  await f.pending(2)
  const [a,b]=jobs.map(f.agent)
  await Promise.all([f.ok(a,'read'),f.ok(b,'read')])
  await f.ok(a,'edit',{old_string:'rows:[1], items:[1]',new_string:'rows:[1]'})
  const result=await f.ok(b,op,op==='write'?{content:'function load(){return {rows:[1], items:[1]}}\n\nfunction count(){return load().items.length}\n'}:{old_string:'load().rows.length',new_string:'load().items.length'})
  assert.ok(f.text().includes('load().items.length')&&!f.text().includes('items:'))
  assert.match(result.content.map(v=>v.text).join(''),/业务/)
})

for(const outcome of ['ok','changed','cancel'])test('editor waiting on a command revalidates the file, '+outcome,hostOptions,async t=>{
  const {f,a,jobs}=await workers(t,1)
  const start=Promise.withResolvers(),release=Promise.withResolvers()
  const controller=new AbortController()
  await command(f,async()=>{
    start.resolve()
    await release.promise
    if(outcome==='changed')writeFileSync(f.pathname,'hello-B\n')
  })
  await f.ok(a,'read')
  const shell=issued(f,a,'python change.py')
  let edit
  try{
    await Promise.race([start.promise,shell.then(r=>assert.fail(r.error?.message||'not started'))])
    edit=f.run(a,'edit',{old_string:'hello',new_string:'hello-A'},controller.signal)
    for(let i=0;i<100&&!writerWaiting(f.db,jobs[0].run);i++)await new Promise(r=>setImmediate(r))
    assert.ok(writerWaiting(f.db,jobs[0].run))
    assert.equal(f.text(),'hello\n')
    if(outcome==='cancel'){
      controller.abort()
      assert.equal((await edit).isError,true)
    }
  }finally{release.resolve()}
  assert.equal((await shell).isError,false)
  assert.equal((await edit).isError,outcome!=='ok')
  assert.equal(f.text(),{ok:'hello-A\n',changed:'hello-B\n',cancel:'hello\n'}[outcome])
  assert.equal(active(f),0)
  assert.equal(writerWaiting(f.db,jobs[0].run),undefined)
})
