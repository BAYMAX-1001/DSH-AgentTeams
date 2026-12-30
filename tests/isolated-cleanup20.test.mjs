import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn,spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {existsSync,linkSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,renameSync,
  rmSync,symlinkSync,unlinkSync,writeFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {cleanupWorkspaces} from '../plugin/isolated-cleanup.js'
import {openWorkspace} from '../plugin/isolated-workspace.js'
import {Store} from '../plugin/store.js'

const read=file=>readFileSync(file,'utf8')
const script=`
  import {workspaceTools,propose} from '${new URL('../plugin/isolated-tools.js',import.meta.url).href}'
  import {join} from 'node:path'
  import {writeFileSync} from 'node:fs'
  import {once} from 'node:events'
  const [base,root,point]=process.argv.slice(1)
  const target=join(root,'src','a.txt')
  const p={root,observed:'src/a.txt',target,shared:true,session:{id:'writer'},owner:'run',stamp:'valid'}
  propose(p,'base','draft')
  const tools=workspaceTools({base},()=>true)
  await tools.publish(p,{signal:new AbortController().signal},()=>p,async()=>{
    if(point==='live'){
      process.send('ready')
      await once(process,'message')
    }
    if(point==='before')process.exit(81)
    writeFileSync(target,'draft')
    if(point==='after')process.exit(82)
    return {isError:false}
  })
  process.exit(83)
`
function fixture(t){
  const base=mkdtempSync(join(import.meta.dirname,'cleanup20-'))
  const root=join(base,'repo'),file=join(root,'src/a.txt'),storage=join(base,'isolated-workspaces')
  t.after(()=>rmSync(base,{recursive:true,force:true,maxRetries:3}))
  mkdirSync(dirname(file),{recursive:true})
  writeFileSync(file,'base')
  const args=point=>['--input-type=module','-e',script,base,root,point]
  const open=()=>openWorkspace(base,root,'writer','run')
  const only=()=>{
    const all=readdirSync(storage)
    assert.equal(all.length,1)
    return join(storage,all[0])
  }
  const crash=(point='before')=>{
    const child=spawnSync(process.execPath,args(point),{windowsHide:true,timeout:10000,encoding:'utf8'})
    assert.equal(child.status,{before:81,after:82,receipt:83}[point],child.stderr)
    if(point!=='receipt')return only()
  }
  return {base,root,file,storage,open,only,crash,args}
}

for(const point of ['before','after','receipt'])test('20 writer exit at native '+point+' never replays or undoes a write',t=>{
  const {base,file,storage,open,crash}=fixture(t)
  assert.equal(cleanupWorkspaces(base),0)
  assert.equal(existsSync(storage),false)
  const old=crash(point)
  if(old)assert.equal(read(join(old,'files/src/a.txt')),'draft')
  else assert.deepEqual(readdirSync(storage),[])
  const current=open()
  assert.notEqual(dirname(current.dir),old)
  assert.equal(current.read('src/a.txt'),undefined)
  const expected=point==='before'?'base':'draft'
  current.stage('src/a.txt',expected,'fresh')
  assert.equal(cleanupWorkspaces(base),old?1:0)
  assert.equal(cleanupWorkspaces(base),0)
  assert.deepEqual(current.read('src/a.txt'),{base:expected,text:'fresh'})
  assert.equal(read(file),expected)
  current.dispose()
  assert.deepEqual(readdirSync(storage),[])
})

test('20 store startup discards interrupted staging without reading or publishing the pending text',t=>{
  const {base,file,storage,crash}=fixture(t)
  const home=crash(),records=join(home,'records')
  const record=join(records,readdirSync(records)[0])
  renameSync(record,record+'.next')
  writeFileSync(join(records,'interrupted.tmp'),'{')
  writeFileSync(file,'later local edit')
  const database=join(base,'database')
  mkdirSync(database)
  for(let i=0;i<2;i++){
    const store=new Store(base,database)
    store.close()
    assert.deepEqual(readdirSync(storage),[])
    assert.equal(read(file),'later local edit')
  }
})

test('20 same run in a live second process survives cleanup until a hard kill',{timeout:15000},async t=>{
  const {base,file,open,only,args}=fixture(t)
  const child=spawn(process.execPath,args('live'),{windowsHide:true,stdio:['ignore','ignore','pipe','ipc']})
  let error=''
  child.stderr.on('data',s=>error+=s)
  const closed=once(child,'close')
  t.after(async()=>{if(child.exitCode===null&&!child.signalCode)child.kill();await closed})
  await Promise.race([once(child,'message'),closed.then(()=>assert.fail(error||'writer stopped early'))])
  const live=only(),current=open()
  assert.equal(current.read('src/a.txt'),undefined)
  current.stage('src/a.txt','base','other')
  assert.equal(cleanupWorkspaces(base),0)
  assert.equal(read(join(live,'files/src/a.txt')),'draft')
  child.kill('SIGKILL')
  await closed
  assert.equal(cleanupWorkspaces(base),1)
  assert.equal(existsSync(live),false)
  assert.equal(current.read('src/a.txt').text,'other')
  assert.equal(read(file),'base')
  current.dispose()
})

test('20 live, unverifiable and mismatched owners are skipped, partial cleanup can retry',t=>{
  const {base,storage,crash,file}=fixture(t)
  const home=crash(),marker=join(home,'owner.json'),draft=join(home,'files/src/a.txt')
  const original=read(marker),owner=JSON.parse(original)
  const foreign=join(storage,'a'.repeat(64))
  mkdirSync(foreign)
  writeFileSync(join(foreign,'owner.json'),original)
  for(const invalid of ['{',' '.repeat(513),JSON.stringify({...owner,pid:-1}),
    JSON.stringify({...owner,homeId:'copied'}),JSON.stringify({...owner,key:'0'.repeat(64)})]){
    writeFileSync(marker,invalid)
    assert.equal(cleanupWorkspaces(base),0)
    assert.equal(read(draft),'draft')
  }
  unlinkSync(marker)
  assert.equal(cleanupWorkspaces(base),0)
  writeFileSync(marker,original)
  const denied=t.mock.method(process,'kill',()=>{throw Object.assign(Error(),{code:'EPERM'})})
  assert.equal(cleanupWorkspaces(base),0)
  assert.deepEqual(denied.mock.calls.map(call=>call.arguments),[[owner.pid,0]])
  denied.mock.restore()
  rmSync(join(home,'records'),{recursive:true})
  assert.equal(cleanupWorkspaces(base),1)
  assert.equal(read(join(foreign,'owner.json')),original)
  assert.equal(read(file),'base')
})

test('20 unknown and oversized trees are skipped before any partial deletion',t=>{
  const {base,crash,file}=fixture(t)
  const home=crash(),draft=join(home,'files/src/a.txt'),extra=join(home,'unexpected')
  writeFileSync(extra,'keep')
  assert.equal(cleanupWorkspaces(base),0)
  assert.equal(read(extra),'keep')
  unlinkSync(extra)
  for(let i=0;i<512;i++)writeFileSync(join(home,'files',i+'.txt'),'')
  assert.equal(cleanupWorkspaces(base),0)
  assert.equal(readdirSync(join(home,'files')).length,513)
  assert.equal(read(draft),'draft')
  assert.equal(read(file),'base')
})

test('20 linked storage, workspaces and nested directories are left alone',t=>{
  const {base,storage,root,crash,file}=fixture(t)
  const home=crash(),draft=join(home,'files/src/a.txt'),nested=join(home,'files/redirect')
  try{symlinkSync(root,nested,'junction')}catch(error){
    if(error.code==='EPERM')return t.skip('当前沙箱不允许创建目录联接')
    throw error
  }
  assert.equal(cleanupWorkspaces(base),0)
  assert.equal(read(draft),'draft')
  unlinkSync(nested)
  for(const path of [home,storage]){
    const backup=join(base,'moved')
    renameSync(path,backup)
    symlinkSync(backup,path,'junction')
    assert.equal(cleanupWorkspaces(base),0)
    assert.equal(read(draft),'draft')
    unlinkSync(path)
    renameSync(backup,path)
  }
  assert.equal(cleanupWorkspaces(base),1)
  assert.equal(read(file),'base')
})

test('20 hard-linked markers and drafts are never reclaimed',t=>{
  const {base,crash,file}=fixture(t)
  const home=crash(),other=join(base,'other')
  for(const path of [join(home,'owner.json'),join(home,'files/src/a.txt')]){
    try{linkSync(path,other)}catch(error){
      if(error.code==='EPERM')return t.skip('当前沙箱不允许创建硬链接')
      throw error
    }
    assert.equal(cleanupWorkspaces(base),0)
    assert.equal(read(path),read(other))
    unlinkSync(other)
  }
  assert.equal(cleanupWorkspaces(base),1)
  assert.equal(read(file),'base')
})
