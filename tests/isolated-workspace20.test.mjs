import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,linkSync,lstatSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,
  renameSync,rmSync,symlinkSync,unlinkSync,writeFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {Worker} from 'node:worker_threads'
import {openWorkspace} from '../plugin/isolated-workspace.js'
import {Notice} from '../plugin/notice.js'

function fixture(t){
  const base=mkdtempSync(join(import.meta.dirname,'isolated20-'))
  t.after(()=>rmSync(base,{recursive:true,force:true}))
  const root=join(base,'project')
  mkdirSync(root)
  const open=(session='team',run='job',project=root)=>openWorkspace(base,project,session,run)
  return {base,root,open}
}
const text=path=>readFileSync(path,'utf8')
function record(workspace){
  const folder=join(dirname(workspace.dir),'records')
  const entries=readdirSync(folder).filter(name=>name.endsWith('.json'))
  assert.equal(entries.length,1)
  return join(folder,entries[0])
}

for(const git of [false,true])test('20 sparse snapshots preserve current files and new drafts '+(git?'with Git metadata':'without Git'),t=>{
  const {open,root}=fixture(t)
  if(git){
    mkdirSync(join(root,'.git'))
    writeFileSync(join(root,'.git','HEAD'),'ref: refs/heads/main\n')
  }
  const path='src/订单.txt',file=join(root,path)
  mkdirSync(dirname(file))
  writeFileSync(file,'\ufeffdirty [1]\r\n')
  writeFileSync(join(root,'untracked.txt'),'local')
  const w=open()
  assert.equal(w.read(path),undefined)
  assert.deepEqual(readdirSync(w.dir),[])
  const before=text(file)
  assert.deepEqual(w.stage(path,before,'draft'),{base:before,text:'draft'})
  assert.deepEqual(readdirSync(w.dir),['src'])
  assert.equal(text(join(w.dir,path)),'draft')
  assert.equal(lstatSync(join(w.dir,path)).nlink,1)
  assert.equal(text(file),before)
  writeFileSync(file,'later user edit')
  const resumed=open()
  assert.deepEqual(resumed.stage(path,text(file),'v2'),{base:before,text:'v2'})
  assert.deepEqual(w.read('src\\订单.txt'),{base:before,text:'v2'})
  assert.deepEqual(w.stage('untracked.txt',text(join(root,'untracked.txt')),''),{base:'local',text:''})
  assert.deepEqual(w.stage('new/empty.txt',null,''),{base:null,text:''})
  assert.deepEqual(resumed.stage('new/empty.txt','','created'),{base:null,text:'created'})
  assert.equal(existsSync(join(root,'new')),false)
  resumed.discard(path)
  resumed.discard(path)
  assert.equal(w.read(path),undefined)
  assert.equal(existsSync(join(w.dir,path)),false)
  assert.equal(w.stage(path,text(file),'v3').base,'later user edit')
  if(git)assert.equal(text(join(root,'.git','HEAD')),'ref: refs/heads/main\n')
  w.dispose()
  w.dispose()
  assert.equal(existsSync(w.dir),false)
  assert.equal(text(file),'later user edit')
  assert.equal(text(join(root,'untracked.txt')),'local')
})

test('20 different roots, sessions and runs keep separate files even with path-like ids',t=>{
  const {base,root,open}=fixture(t)
  const other=join(base,'other')
  mkdirSync(other)
  const all=[open(),open('team','job',other),open('team','another'),open('other'),open('../team','job'),open('team','../job')]
  assert.equal(new Set(all.map(w=>w.dir)).size,all.length)
  all.forEach((w,i)=>w.stage('shared.txt',null,String(i)))
  const stale=open('team','job',root)
  all[0].dispose()
  const fresh=open()
  assert.equal(fresh.read('shared.txt'),undefined)
  fresh.stage('shared.txt',null,'next')
  assert.throws(()=>stale.dispose(),Notice)
  assert.equal(fresh.read('shared.txt').text,'next')
  for(let i=1;i<all.length;i++)assert.equal(all[i].read('shared.txt').text,String(i))
})

test('20 independent verification workers can reopen the same staged tree',async t=>{
  const {base,root,open}=fixture(t)
  const w=open(),path='src/order.js'
  w.stage(path,'original','draft')
  const shared={base,root,path,url:new URL('../plugin/isolated-workspace.js',import.meta.url).href}
  await Promise.all(Array.from({length:3},()=>new Promise((resolve,reject)=>{
    const worker=new Worker([
      "const {workerData:d}=require('node:worker_threads')",
      "const assert=require('node:assert/strict')",
      "import(d.url).then(({openWorkspace})=>{",
      "  const w=openWorkspace(d.base,d.root,'team','job')",
      "  for(let i=0;i<12;i++)assert.deepEqual(w.read(d.path),{base:'original',text:'draft'})",
      "})"
    ].join('\n'),{eval:true,workerData:shared})
    worker.on('error',reject)
    worker.on('exit',code=>code?reject(Error('worker '+code)):resolve())
  })))
  assert.equal(readdirSync(dirname(record(w))).length,1)
})

test('20 interrupted publication recovers only the record matching the visible draft',t=>{
  const {open}=fixture(t)
  const w=open(),path='a.txt',draft=join(w.dir,path)
  const first=w.stage(path,'source','first')
  const saved=record(w),pending=saved+'.next',old=text(saved)
  renameSync(saved,pending)
  assert.deepEqual(open().read(path),first)
  const second=open().stage(path,'first','second')
  renameSync(saved,pending)
  writeFileSync(saved,old)
  assert.deepEqual(open().read(path),second)
  writeFileSync(draft,'first')
  assert.deepEqual(open().read(path),first)
  writeFileSync(draft,'second')
  assert.deepEqual(open().stage(path,'changed','third'),{base:'source',text:'third'})
  assert.equal(existsSync(pending),false)
  renameSync(saved,pending)
  unlinkSync(draft)
  assert.equal(open().read(path),undefined)
  assert.equal(open().stage(path,null,'again').base,null)
})

test('20 corrupted or foreign drafts never become a new merge baseline',t=>{
  const {open}=fixture(t)
  const w=open(),other=open('other'),path='order.txt',draft=join(w.dir,path)
  w.stage(path,'first','same')
  other.stage(path,'second','same')
  const saved=record(w),original=text(saved)
  for(const invalid of [text(record(other)),original.replace('first','false'),'{']){
    writeFileSync(saved,invalid)
    assert.throws(()=>open().read(path),Notice)
    assert.throws(()=>w.stage(path,null,'override'),Notice)
  }
  writeFileSync(saved,original)
  writeFileSync(draft,'cut')
  assert.throws(()=>w.read(path),Notice)
  unlinkSync(draft)
  assert.throws(()=>w.read(path),Notice)
  w.discard(path)
  w.stage(path,'','\ufffd')
  writeFileSync(draft,Buffer.from([0xff]))
  assert.throws(()=>w.read(path),Notice)
})

test('20 unsafe paths, reserved aliases, invalid identities and storage in the project are denied',t=>{
  const {base,root,open}=fixture(t)
  const w=open()
  for(const path of ['','/x','./x','..','a/../x','a\\..\\x','C:/x','\\\\server\\x','a//b','x:stream',
    '.git/config','sub/.GIT/x','GIT~1/HEAD','nul.txt','x.','x /a','a\0b','d/']){
    assert.throws(()=>w.stage(path,null,'x'),Notice,path)
    assert.throws(()=>w.read(path),Notice,path)
    assert.throws(()=>w.discard(path),Notice,path)
  }
  for(const id of [null,'',{},NaN])assert.throws(()=>open(id),Notice)
  assert.throws(()=>openWorkspace(root,root,'s','r'),Notice)
  assert.throws(()=>openWorkspace(base,'project','s','r'),Notice)
  assert.throws(()=>w.stage('x',undefined,'y'),Notice)
  assert.throws(()=>w.stage('x',null,null),Notice)
  assert.deepEqual(readdirSync(w.dir),[])
})

test('20 neither source nor private files may be hard links',t=>{
  const {base,root,open}=fixture(t)
  const w=open(),target=join(base,'untouched')
  writeFileSync(target,'safe')
  for(const tree of [root,w.dir]){
    try{linkSync(target,join(tree,'hard'))}catch(error){
      if(error.code==='EPERM')return t.skip('当前沙箱不允许创建硬链接')
      throw error
    }
    assert.throws(()=>w.stage('hard',null,'unsafe'),Notice)
    assert.throws(()=>w.read('hard'),Notice)
    assert.throws(()=>w.discard('hard'),Notice)
    if(tree===root)unlinkSync(join(tree,'hard'))
  }
  w.dispose()
  assert.equal(text(target),'safe')
})

test('20 junctions are refused on both sides, cleanup leaves the target alone',t=>{
  const {base,root,open}=fixture(t)
  const w=open(),outside=join(base,'outside'),target=join(outside,'untouched')
  mkdirSync(outside)
  writeFileSync(target,'safe')
  for(const tree of [root,w.dir]){
    try{symlinkSync(outside,join(tree,'redirect'),'junction')}catch(error){
      if(error.code==='EPERM')return t.skip('当前沙箱不允许创建目录联接')
      throw error
    }
    for(const path of ['redirect/untouched','redirect/new']){
      assert.throws(()=>w.stage(path,null,'unsafe'),Notice)
      assert.throws(()=>w.read(path),Notice)
      assert.throws(()=>w.discard(path),Notice)
    }
    if(tree===root)unlinkSync(join(tree,'redirect'))
  }
  w.dispose()
  assert.equal(text(target),'safe')
  assert.deepEqual(readdirSync(outside),['untouched'])
  const linked=join(base,'linked')
  symlinkSync(root,linked,'junction')
  assert.throws(()=>open('s','r',linked),Notice)
  assert.throws(()=>openWorkspace(linked,root,'s','r'),Notice)
})
