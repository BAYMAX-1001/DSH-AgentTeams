import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs,{link,mkdir,mkdtemp,rename,rm,symlink,utimes,writeFile} from 'node:fs/promises'
import {realpathSync} from 'node:fs'
import {syncBuiltinESMExports} from 'node:module'
import {tmpdir} from 'node:os'
import {basename,dirname,join,resolve} from 'node:path'
import {Store} from '../plugin/store.js'
import {
  cachedProject,indexProject,projectFileKind,projectTextChunks,readProjectBytes,readProjectText
} from '../plugin/project-index.js'

async function fixture(t){
  const parent=realpathSync.native(tmpdir())
  const dir=await mkdtemp(join(parent,'dsh-index-'))
  const root=join(dir,'聚合目录'),state=join(dir,'state')
  await mkdir(root)
  const options={db:new Store(state),scope:'工作区 A'}
  t.after(async()=>{
    options.db.close()
    assert.equal(dirname(resolve(dir)),parent)
    await rm(dir,{recursive:true,force:true,maxRetries:4})
  })
  async function put(name,value=''){
    const file=join(root,name)
    await mkdir(dirname(file),{recursive:true})
    await writeFile(file,value)
    return file
  }
  return {dir,root,put,options,reopen(){options.db.close();options.db=new Store(state)}}
}
const find=(index,name)=>index.files.find(f=>f.name===name)
const types=index=>Object.fromEntries(index.modules.map(m=>[m.path,m.type]))

test('a metadata-only walk groups multilingual checkouts, documentation, tests and database paths',async t=>{
  const {root,put,options}=await fixture(t)
  for(const name of [
    '管理前端/.git/config','管理前端/package.json','管理前端/src/Order.vue','管理前端/src/api/orders.ts',
    '服务后端/.git','服务后端/pom.xml','服务后端/src/main/java/org/impl/service/Latest.java',
    '服务后端/src/test/java/Foo.java','服务后端/src/FooTest.java','服务后端/src/FooTests.kt',
    '服务后端/test_目录/Contest.java','服务后端/test_目录/orders.cs','服务后端/src/test_order.py',
    '文档/需求.txt','文档/设计.docx','文档/清单.xlsx','文档/系统.pdf','数据库/schema.sql',
    '小程序/pages/order.wxml','移动端/lib/main.dart','packages/logic/Cargo.toml','packages/logic/src/lib.rs',
    'ui-tests/e2e/cart.spec.ts','ui-tests/cart.feature','test_项目/Latest.java'
  ])await put(name,'not read while indexing')
  const mock=t.mock.method(fs,'open',()=>{throw Error('unexpected content read')})
  syncBuiltinESMExports()
  let index
  try{
    index=await indexProject(root,options)
    assert.equal(mock.mock.callCount(),0)
  }finally{mock.mock.restore();syncBuiltinESMExports()}
  assert.equal(index.complete,true)
  assert.equal(index.files.length,23)
  assert.deepEqual(index.modules.filter(m=>m.git).map(m=>m.path),['服务后端','管理前端'])
  assert.equal(types(index)['管理前端'],'frontend')
  assert.equal(types(index)['服务后端'],'backend')
  assert.equal(types(index)['文档'],'docs')
  assert.equal(types(index)['小程序'],'miniapp')
  assert.equal(types(index)['移动端'],'mobile')
  assert.equal(types(index)['数据库'],'database')
  assert.equal(find(index,'test_项目/Latest.java').kind,'code')
  assert.equal(find(index,'服务后端/test_目录/Contest.java').kind,'code')
  assert.equal(find(index,'服务后端/test_目录/orders.cs').kind,'code')
  assert.equal(find(index,'管理前端/src/api/orders.ts').module,'管理前端')
  assert.equal(find(index,'服务后端/src/main/java/org/impl/service/Latest.java').module,'服务后端')
  assert.equal(find(index,'packages/logic/src/lib.rs').module,'packages/logic')
  assert.equal(find(index,'文档/清单.xlsx').binary,true)
  assert.equal(find(index,'文档/设计.docx').kind,'doc')
  assert.equal(find(index,'文档/需求.txt').binary,false)
  assert.equal(index.stats.kinds.test,6)
  assert.equal(index.stats.kinds.database,1)
  const diverse=cachedProject(root,{...options,terms:['.java','.vue','需求'],limit:4})
  assert.deepEqual(new Set(diverse.files.map(f=>f.module)),new Set(['.','文档','管理前端','服务后端']))
  assert.ok(index.directories.includes('.'))
  assert.ok(index.directories.includes('管理前端/src/api'))
  assert.ok(!index.directories.includes('管理前端/.git'))
  assert.ok(index.files.every(f=>!f.name.includes('\\')&&!Object.hasOwn(f,'text')))
  assert.equal(projectFileKind('文档/订单测试用例.xlsx'),'test')
  for(const extension of ['tsx','vue','svelte','cxx','kt','py','cs','go','rs','php','rb','swift','dart','lua','m','wxml'])
    assert.equal(projectFileKind('src/Latest.'+extension),'code')
})

test('index survives reopening, scopes and canonical roots are isolated, and only changed files lose analysis',async t=>{
  const {dir,root,put,options,reopen}=await fixture(t)
  const name='src/订单.ts',content='source-body-not-for-storage'
  const edited=await put(name,content)
  await put('src/removed.js')
  await put('README.md')
  assert.equal(cachedProject(root,options),undefined)
  const first=await indexProject(root,options)
  assert.deepEqual(first.changes.added,['README.md','src/removed.js',name])
  if(process.platform==='win32'){
    const alias=join(tmpdir(),basename(dir),basename(root))
    const same=await indexProject(alias,options)
    assert.equal(same.root,root)
    assert.equal(same.stats.reused,3)
    assert.equal(cachedProject(alias,options).root,root)
  }
  for(const file of first.files){
    await first.setAnalysis(file,'browser-v1',{operations:1})
    await first.setAnalysis(file,'context-v1',{references:2})
  }
  await first.flushAnalysis()
  assert.ok(!JSON.stringify(options.db.all('SELECT * FROM project_index_files')).includes(content))
  reopen()
  const second=await indexProject(join(root,'src','..'),options)
  assert.equal(second.stats.reused,3)
  assert.deepEqual(second.changes,{added:[],modified:[],deleted:[]})
  assert.deepEqual(second.getAnalysis(find(second,name),'browser-v1'),{operations:1})
  assert.deepEqual(second.getAnalysis(find(second,name),'context-v1'),{references:2})
  assert.equal(cachedProject(root,{...options,terms:['订单']}).files[0].name,name)
  assert.equal(cachedProject(root,{...options,terms:['readme']}).files[0].kind,'doc')
  assert.equal(cachedProject(root,{...options,terms:[],limit:1}).files.length,1)
  assert.equal(cachedProject(root,{...options,scope:'B'}),undefined)
  assert.equal((await indexProject(root,{...options,scope:'B'})).stats.reused,0)
  const other=join(dir,'other')
  await mkdir(other)
  assert.equal(cachedProject(other,options),undefined)
  assert.equal((await indexProject(other,options)).changes.deleted.length,0)
  await second.setAnalysis(find(second,name),'late',{stale:true})
  await writeFile(edited,content.toUpperCase())
  const time=new Date(find(second,name).mtimeMs)
  await utimes(edited,time,time)
  await rm(join(root,'src/removed.js'))
  await put('src/new.ts')
  const third=await indexProject(root,options)
  assert.deepEqual(third.changes,{added:['src/new.ts'],modified:[name],deleted:['src/removed.js']})
  assert.equal(third.stats.reused,1)
  assert.equal(third.getAnalysis(find(third,name),'browser-v1'),undefined)
  assert.deepEqual(third.getAnalysis(find(third,'README.md'),'browser-v1'),{operations:1})
  await second.flushAnalysis()
  assert.equal(third.getAnalysis(find(third,name),'late'),undefined)
  assert.equal(options.db.get('SELECT count(*) n FROM project_index_analysis').n,2)
  const full=await indexProject(root,{...options,refresh:true})
  assert.equal(full.stats.reused,0)
  assert.equal(full.changes.modified.length,0)
  assert.equal(full.getAnalysis(find(full,'README.md'),'browser-v1'),undefined)
})

test('manual boundaries use actual indexed directories, persist by scope and invalidate dependent classifications',async t=>{
  const {root,options,put,reopen}=await fixture(t)
  await put('sub/src/service.ts')
  await put('sub/src/order.ts')
  await put('node_modules/hidden.js')
  const initial=await indexProject(root,options)
  assert.equal(find(initial,'sub/src/service.ts').module,'.')
  const overrides=[{path:'sub',type:'frontend'}]
  const forced=await indexProject(root,{...options,overrides})
  assert.deepEqual(types(forced),{sub:'frontend'})
  assert.ok(forced.modules[0].manual)
  assert.equal(forced.changes.modified.length,2)
  reopen()
  assert.deepEqual((await indexProject(root,options)).overrides,overrides)
  assert.deepEqual((await indexProject(root,{...options,scope:'separate'})).overrides,[])
  for(const item of [
    {path:'../sub',type:'docs'},{path:'node_modules',type:'test'},{path:'not-there',type:'docs'},
    {path:'sub/src/service.ts',type:'docs'},{path:'sub',type:'bogus'}
  ])await assert.rejects(indexProject(root,{...options,overrides:[item]}),{code:'EINVAL'})
  assert.deepEqual(cachedProject(root,options).overrides,overrides)
  const docs=await indexProject(root,{...options,overrides:[{path:'sub',type:'docs'}]})
  assert.equal(find(docs,'sub/src/service.ts').kind,'doc')
  const auto=await indexProject(root,{...options,overrides:[]})
  assert.deepEqual(auto.overrides,[])
  assert.equal(find(auto,'sub/src/order.ts').kind,'code')
  await put('src/main/java/com/example/service/Latest.java')
  await put('src/services/orders/data.ts')
  const internal=await indexProject(root,options)
  assert.ok(internal.files.every(f=>f.module==='.'))
})

test('deep inventories and UTF-8 streaming have no 4k, 8 MiB, 384 KB or 16-level cutoff',async t=>{
  const {root,put,options}=await fixture(t)
  const deep='l/'.repeat(21)+'深层.ts'
  const contents='页面😀\n'.repeat(810000)
  await put(deep,contents)
  for(let i=0;i<4050;i+=50)
    await Promise.all(Array.from({length:50},(_,j)=>writeFile(join(root,'entry'+(i+j)+'.js'),'x')))
  let yielded=false
  setImmediate(()=>{yielded=true})
  const index=await indexProject(root,options)
  assert.ok(yielded)
  assert.equal(index.complete,true)
  assert.equal(index.files.length,4051)
  assert.ok(index.stats.bytes>8*1024*1024)
  assert.equal(cachedProject(root,{...options,terms:['深层']}).files[0].name,deep)
  assert.deepEqual(cachedProject(root,{...options,terms:['entry'],budgetMs:0}).files,[])
  const file=find(index,deep)
  let chars=0
  for await(const chunk of projectTextChunks(root,file,{chunkSize:65003})){
    assert.ok(!chunk.includes('\ufffd')&&chunk.isWellFormed())
    chars+=chunk.length
  }
  assert.equal(chars,contents.length)
  await assert.rejects(readProjectText(root,file,{maxBytes:4096}),{code:'EFBIG'})
  const controller=new AbortController()
  const interrupted=indexProject(root,{...options,signal:controller.signal})
  setImmediate(()=>controller.abort())
  await assert.rejects(interrupted,{name:'AbortError'})
  assert.equal(cachedProject(root,options).updated,index.updated)
  const again=await indexProject(root,options)
  assert.equal(again.stats.reused,index.stats.files)
})

test('reads reject hard links, unsafe names, stale identities, binary text and split credentials',async t=>{
  const {dir,root,put}=await fixture(t)
  for(const name of [
    '.env.local','config/credentials.json','id_rsa.pub','keys/private-key.json','key.pem','auth.json','api_key.txt',
    'node_modules/bad.ts','vendor/no.php','build/app.js','coverage/summary.json','cache/stale.txt',
    'target/test.java','deliverables/doc.md','assets/bundle.min.js','.hidden/foo.go','__pycache__/init.py'
  ])await put(name)
  const outside=join(dir,'outside')
  await mkdir(outside)
  const foreign=join(outside,'foreign.js')
  await writeFile(foreign,'outside')
  await link(foreign,join(root,'hardlink.js'))
  await put('src/item.js','original')
  await put('stale.js','first')
  await put('mislabelled.ts',Buffer.from([0,255,1,2]))
  await put('binary.pdf',Buffer.from([99,0,1]))
  await put('innocent.txt','a'.repeat(503)+'\napi_key = abcdefgh123456\n')
  await put('other.js','x'.repeat(487)+'\nconst apiKey="abcdefgh123456"\n')
  const index=await indexProject(root)
  assert.equal(index.files.length,6)
  assert.equal(index.stats.skipped.links,1)
  const file=find(index,'src/item.js')
  assert.equal(await readProjectText(root,file),'original')
  await assert.rejects(readProjectText(root,find(index,'mislabelled.ts')),{code:'EBINARY'})
  await assert.rejects(readProjectText(root,find(index,'binary.pdf')),{code:'EBINARY'})
  assert.deepEqual(await readProjectBytes(root,find(index,'binary.pdf')),Buffer.from([99,0,1]))
  await assert.rejects(readProjectText(root,find(index,'innocent.txt'),{chunkSize:17}),{code:'ESECRET'})
  await assert.rejects(readProjectText(root,find(index,'other.js'),{chunkSize:17}),{code:'ESECRET'})
  for(const name of ['../outside/foreign.js','src\\item.js','C:/file.js','foo.js:other','.env','x/api-key.json'])
    await assert.rejects(readProjectText(root,{...file,name}),{code:'EUNSAFE'})
  await put('stale.js','other content')
  await assert.rejects(readProjectText(root,find(index,'stale.js')),{code:'ESTALE'})
})

test('directory links cannot redirect traversal or a later read through a cached path',async t=>{
  const {dir,root,put}=await fixture(t)
  const outside=join(dir,'outside')
  await mkdir(outside)
  await writeFile(join(outside,'foreign.js'),'outside')
  await put('src/item.js','original')
  try{await symlink(outside,join(root,'junction'),process.platform==='win32'?'junction':'dir')}
  catch(e){
    if(e.code==='EPERM')return t.skip('Windows denied creation of the temporary junction')
    throw e
  }
  const index=await indexProject(root)
  assert.equal(index.stats.skipped.links,1)
  assert.equal(index.files.length,1)
  const file=find(index,'src/item.js')
  await rename(join(root,'src'),join(root,'old'))
  await symlink(join(root,'old'),join(root,'src'),process.platform==='win32'?'junction':'dir')
  await assert.rejects(readProjectText(root,file),{code:'EUNSAFE'})
  await assert.rejects(indexProject(join(root,'junction')),{code:'EUNSAFE'})
})

test('incomplete walks report relative diagnostics and never delete the previous snapshot',async t=>{
  const {root,put,options}=await fixture(t)
  await put('available.js')
  await put('private/module.ts')
  const initial=await indexProject(root,options)
  const open=fs.opendir
  const mock=t.mock.method(fs,'opendir',async(path,...args)=>{
    if(basename(path)==='private')throw Object.assign(Error('absolute-path-not-for-users'),{code:'EACCES'})
    return open(path,...args)
  })
  syncBuiltinESMExports()
  try{
    const partial=await indexProject(root,options)
    assert.equal(partial.complete,false)
    assert.deepEqual(partial.diagnostics,[{path:'private',code:'EACCES'}])
    assert.deepEqual(partial.changes.deleted,[])
    assert.equal(partial.stats.files,1)
    assert.equal(cachedProject(root,options).updated,initial.updated)
    await assert.rejects(indexProject(root,{...options,overrides:[]}),{code:'EINCOMPLETE'})
  }finally{mock.mock.restore();syncBuiltinESMExports()}
  assert.equal((await indexProject(root,options)).stats.reused,2)
})

test('simultaneous scans serialize publication and keep independent derived values in memory',async t=>{
  const {root,put}=await fixture(t)
  await put('entry.ts')
  const scans=await Promise.all([indexProject(root),indexProject(root),indexProject(root)])
  assert.equal(scans.reduce((n,index)=>n+index.stats.reused,0),2)
  for(const [i,index] of scans.entries()){
    await index.setAnalysis(index.files[0],'kind'+i,{i})
    await index.flushAnalysis()
  }
  const current=await indexProject(root)
  for(let i=0;i<3;i++)assert.deepEqual(current.getAnalysis(current.files[0],'kind'+i),{i})
})
