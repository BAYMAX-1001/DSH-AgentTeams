import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawn} from 'node:child_process'
import {once} from 'node:events'
import {existsSync,linkSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,
  renameSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {fileURLToPath} from 'node:url'
import {publishBatch,withPublishLock} from '../plugin/isolated-publish.js'
import {Notice} from '../plugin/notice.js'

const moduleUrl=new URL('../plugin/isolated-publish.js',import.meta.url)
const entry=(path,base,text)=>({path,base,text})
function fixture(t){
  const temp=mkdtempSync(fileURLToPath(new URL('../.isolated-publish-',import.meta.url)))
  t.after(()=>rmSync(temp,{recursive:true,force:true,maxRetries:3}))
  const root=join(temp,'repo')
  mkdirSync(root)
  const file=path=>join(root,path)
  return {root,temp,file,write:(path,text)=>writeFileSync(file(path),text),read:path=>readFileSync(file(path),'utf8')}
}
function child(t,root,code){
  const script="import {publishBatch,withPublishLock} from '"+moduleUrl.href+"';\n"+
    "import {once} from 'node:events';\nconst root=process.argv[1];\n"+code
  const worker=spawn(process.execPath,['--input-type=module','-e',script,root],
    {windowsHide:true,stdio:['ignore','ignore','pipe','ipc']})
  let error=''
  worker.stderr.on('data',chunk=>error+=chunk)
  const closed=once(worker,'close').then(([code])=>({code,error}))
  t.after(async()=>{if(worker.exitCode===null)worker.kill();await closed})
  const ready=Promise.race([once(worker,'message'),closed.then(r=>assert.fail(r.error||'worker stopped early'))])
  return {ready,closed,resume:()=>worker.send('continue')}
}
const hold="process.send('ready');await once(process,'message');"

for(const git of [false,true])test('opposite-order cross-process batches merge in '+(git?'Git':'plain folders'),
  {timeout:15000},async t=>{
    const {root,file,write,read}=fixture(t)
    const run=(...args)=>execFileSync('git',args,{cwd:root,windowsHide:true,encoding:'utf8'})
    const base='a=0\nb=0\nlocal=1\n',a=base.replace('a=0','a=1'),b=base.replace('b=0','b=1')
    if(git){
      run('init','-q')
      write('a.txt','index\n')
      run('-c','core.autocrlf=false','add','a.txt')
    }
    write('a.txt',base);write('b.txt',base)
    const first=[entry('a.txt',base,a),entry('b.txt',base,a)]
    const worker=child(t,root,'await publishBatch(root,'+JSON.stringify(first)+',{async validate(){'+hold+'}})')
    await worker.ready
    let observed
    const second=publishBatch(root,[entry('b.txt',base,b),entry('a.txt',base,b)],{
      validate(changes){observed=changes}
    })
    await withPublishLock([file('independent.txt')],AbortSignal.timeout(2000),()=>{})
    await delay(50)
    assert.equal(observed,undefined)
    worker.resume()
    const [result,exit]=await Promise.all([second,worker.closed])
    assert.equal(exit.code,0,exit.error)
    assert.equal(result,observed)
    assert.deepEqual(result.map(c=>c.path),['b.txt','a.txt'])
    for(const item of result){
      assert.equal(item.current,a)
      assert.equal(item.merged,true)
      assert.equal(read(item.path),'a=1\nb=1\nlocal=1\n')
    }
    if(git)assert.equal(run('show',':a.txt'),'index\n')
    assert.deepEqual(readdirSync(root).sort(),[...git?['.git']:[],'a.txt','b.txt'])
  })

test('aborted waiters and a crashed process release the same canonical lock',{timeout:10000},async t=>{
  const {root,file,read}=fixture(t)
  const path=file('New.txt')
  const worker=child(t,root,'await withPublishLock(['+JSON.stringify(path)+'],null,async()=>{'+hold+'process.exit(7)})')
  await worker.ready
  const next=process.platform==='win32'?'new.txt':'New.txt'
  const entries=[entry(next,null,'saved')]
  await assert.rejects(publishBatch(root,entries,{signal:AbortSignal.timeout(50)}),/已取消/)
  assert.equal(existsSync(path),false)
  worker.resume()
  assert.equal((await worker.closed).code,7)
  await publishBatch(root,entries,{signal:AbortSignal.timeout(3000)})
  assert.equal(read(next),'saved')
  await withPublishLock([path],undefined,async()=>{
    await assert.rejects(withPublishLock([path],undefined,()=>assert.fail()),/重复/)
  })
})

test('a shared text file retains changes from concurrent isolated drafts',async t=>{
  const {root,read,write}=fixture(t)
  const rows=Array.from({length:12},(_,i)=>'key'+i+'=0')
  const base='\ufeff'+rows.join('\r\n')
  write('state.txt',base)
  await Promise.all(rows.map(row=>publishBatch(root,[entry('state.txt',base,base.replace(row,row+'1'))])))
  assert.equal(read('state.txt'),'\ufeff'+rows.map(r=>r+'1').join('\r\n'))
})

test('all files pass conflict, encoding, syntax and business checks before any write',async t=>{
  const {root,file,read,write}=fixture(t)
  const base='function read(){return {items:[1],size:1}}\nfunction count(){return read().size}\n'
  write('flow.js',base.replace('items','rows'))
  write('same.txt','new')
  write('binary',Buffer.from([255]))
  for(const bad of [
    entry('same.txt','old','different'),entry('same.txt',null,'other'),entry('gone.txt','old','next'),
    entry('binary','x','y'),entry('note.txt',null,'<<<<<<< ours\n'),entry('broken.js',null,'const x='),
    entry('duplicate.json',null,'{"k":1,"k":2}'),entry('flow.js',base,base.replace('.size','.items.length'))
  ]){
    await assert.rejects(publishBatch(root,[entry('new/ok.txt',null,'ok'),bad]),Notice)
    assert.equal(existsSync(file('new')),false)
  }
  assert.equal(read('same.txt'),'new')
  assert.equal(read('flow.js'),base.replace('items','rows'))
})

test('validation receives frozen final bytes, then native writes must match them',async t=>{
  const {root,read,write}=fixture(t)
  write('a.txt','a=1\nb=0')
  const entries=[entry('a.txt','a=0\nb=0','a=0\nb=1')]
  await assert.rejects(publishBatch(root,entries,{
    validate(changes){
      assert.ok(Object.isFrozen(changes)&&Object.isFrozen(changes[0]))
      assert.equal(changes[0].text,'a=1\nb=1')
      throw Error('业务校验未通过')
    },commit(){assert.fail()}
  }),/业务校验未通过/)
  assert.equal(read('a.txt'),'a=1\nb=0')
  await assert.rejects(publishBatch(root,entries,{commit(){}}),/落盘内容/)
  let validated
  const result=await publishBatch(root,entries,{
    validate(changes){validated=changes},
    commit(changes){assert.equal(changes,validated);write(changes[0].path,changes[0].text)}
  })
  assert.equal(validated,result)
  assert.equal(read('a.txt'),'a=1\nb=1')
})

test('same-byte replacement, parent replacement and external creation stop commit',async t=>{
  const {root,file,write,read}=fixture(t)
  mkdirSync(file('src'));write('src/a.txt','old')
  const first=entry('src/a.txt','old','updated')
  for(const validate of [
    ()=>{write('tmp','old');renameSync(file('tmp'),file('src/a.txt'))},
    ()=>{renameSync(file('src'),file('prior'));mkdirSync(file('src'));write('src/a.txt','old')},
    ()=>write('new.txt','external')
  ]){
    let called=false
    await assert.rejects(publishBatch(root,[first,entry('new.txt',null,'new')],{validate,commit(){called=true}}),Notice)
    assert.equal(called,false)
    assert.equal(read('src/a.txt'),'old')
  }
  assert.equal(read('new.txt'),'external')
})

for(const external of [false,true])test('cancel mid-batch, conditional rollback with external save '+external,async t=>{
  const {root,file,write,read}=fixture(t)
  const ctl=new AbortController(),signal=ctl.signal
  write('original.txt','before')
  // Abort exactly between two real replacements, independent of watcher latency.
  const check=signal.throwIfAborted.bind(signal)
  signal.throwIfAborted=()=>{
    if(read('original.txt')==='after'){
      if(external)write('original.txt','outside')
      ctl.abort()
    }
    check()
  }
  const batch=[entry('dir\\created.txt',null,'created'),entry('original.txt','before','after'),entry('last.txt',null,'last')]
  await assert.rejects(publishBatch(root,batch,{signal}),external?/original\.txt/:/已取消/)
  assert.equal(existsSync(file('dir')),false)
  assert.equal(read('original.txt'),external?'outside':'before')
  assert.deepEqual(readdirSync(root),['original.txt'])
})

test('reject unsafe paths, alias duplicates, links and file/directory collisions',async t=>{
  const {temp,root,file,write}=fixture(t)
  for(const path of ['','..','../elsewhere','x/../y','x\\..\\y','C:\\temp','/tmp','file:ads',
    '.git/config','foo/.git/config','foo./test','a//b','CON','NUL.txt','LPT1','f~1.txt']){
    await assert.rejects(publishBatch(root,[entry(path,null,'new')]),Notice,path)
  }
  for(const paths of [['src/file','src\\file'],['a','a/b']]){
    await assert.rejects(publishBatch(root,paths.map(p=>entry(p,null,'new'))),Notice)
  }
  const outside=join(temp,'outside')
  mkdirSync(outside)
  write('original','old')
  for(const make of [()=>symlinkSync(outside,file('link'),'junction'),()=>linkSync(file('original'),file('link'))]){
    try{make()}catch(error){
      if(!['EPERM','ENOTSUP','EACCES'].includes(error.code))throw error
      t.diagnostic('File system denied creating link fixture ('+error.code+')')
      continue
    }
    const path=lstatSync(file('link')).isSymbolicLink()?'link/target':'link'
    await assert.rejects(publishBatch(root,[entry(path,path==='link'?'old':null,'new')]),Notice)
    assert.deepEqual(readdirSync(outside),[])
    rmSync(file('link'),{force:true})
  }
})
