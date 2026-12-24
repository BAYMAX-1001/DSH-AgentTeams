import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {mkdtemp,mkdir,rm,writeFile,link,utimes,stat} from 'node:fs/promises'
import {join,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {scanProject} from '../plugin/browser-project.js'
import {indexProject} from '../plugin/project-index.js'
import {contracts} from '../plugin/browser-design.js'
import {modules} from '../plugin/browser-scenarios.js'

async function fixture(t){
  const root=await mkdtemp(join(tmpdir(),'project-analysis-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const put=async(name,text)=>{
    const path=join(root,name)
    await mkdir(dirname(path),{recursive:true})
    await writeFile(path,text)
    return path
  }
  return {root,put}
}
const digest=text=>createHash('sha256').update(text).digest('hex').slice(0,20)

test('module scope includes selected local references only and excludes config and database files',async t=>{
  const {root,put}=await fixture(t)
  await put('前端/src/Orders.vue','<button data-testid="buy">订单</button><script>fetch("/api/orders")</script>')
  await put('后端/Orders.java','@RequestMapping("/api/orders") class Orders { @GetMapping @PostMapping @DeleteMapping("/{id}") }')
  await put('前端/config.json','{"url":"/api/config"}')
  await put('后端/schema.sql','CREATE TABLE orders (id INT)')
  await put('设计文档/需求.md','# 订单列表\nGET /api/orders 响应包含字段 items')
  await put('测试/test.js','test("删除订单",()=>app.delete("/api/other/:id"))')
  const index=await indexProject(root)
  const a=await scanProject(root,'订单',{}, {index,modules:['前端'],includeNames:['设计文档/需求.md']})
  assert.equal(a.index,index)
  assert.equal(a.plan.count,2)
  assert.deepEqual(a.plan.front,['前端/src/Orders.vue'])
  assert.deepEqual(a.plan.back,[])
  assert.deepEqual(a.plan.design.resources[0].keys,['items'])
  assert.equal(a.plan.design.resources[0].write,false)
  assert.equal(a.plan.design.tests.length,0)
  assert.equal((await scanProject(root,'',{}, {index,modules:[]})).sources.length,0)
  const b=await scanProject(root,'订单',{}, {index,modules:['前端','后端'],includeNames:['测试/test.js']})
  assert.equal(b.sources.length,3)
  assert.equal(b.plan.design.resources[0].write,true)
  assert.deepEqual(b.plan.design.tests[0].titles,['删除订单'])
  assert.ok(!JSON.stringify(contracts(b.plan.design)).includes('/api/other'))
  assert.ok(b.sources.some(s=>s.test&&s.name==='测试/test.js'))
  assert.deepEqual(b.plan.back,['后端/Orders.java'])
})

test('late evidence in a single line larger than the old repository budget is hashed and sampled',async t=>{
  const {root,put}=await fixture(t)
  const name='nested/'.repeat(20)+'controller.js'
  const text='x'.repeat(8*1024*1024+70000)+'; app.get("/api/orders", () => query.keyword); // 订单搜索'
  await put(name,text)
  const a=await scanProject(root,'订单')
  assert.equal(a.plan.limited,false)
  assert.deepEqual(a.plan.back,[name])
  assert.equal(a.files[name].hash,digest(text))
  assert.equal(a.files[name].parts.search,digest(text))
  assert.equal(a.plan.design.resources[0].query,'keyword')
  assert.equal(a.plan.api,'/api/orders')
  const [source]=a.sources
  assert.equal(source.partial,true)
  assert.ok(source.text.length<5000)
  assert.match(source.text,/订单搜索/)
  const b=await scanProject(root,'订单',a.files)
  assert.equal(b.analysis.reused,1)
  assert.equal(b.analysis.analyzed,0)
  assert.equal(b.plan.hash,a.plan.hash)
  assert.deepEqual(b.plan.changed,[])
  assert.deepEqual(contracts(b.plan.design),contracts(a.plan.design))
  assert.match(await b.excerpt(b.sources[0]),/订单搜索/)
})

test('Spring prefixes, method dispatch, links, buttons and assertions survive independent read windows',async t=>{
  const {root,put}=await fixture(t)
  const pad=' '.repeat(65280-6)
  await put('Ship.java','@RequestMapping("/api/ship") class Ship {'+' '.repeat(200000)+'@GetMapping("/list") void list(){} }')
  await put('app.js',pad+'app.get("/api/orders",read);\n'+' '.repeat(100000)+'\nif(req.method==="DELETE") erase(); if(req.method==="POST") add();')
  await put('index.html',pad+'<a href="/orders">订单</a>'+' '.repeat(200000)+'<button data-testid="submit">提交</button>')
  await put('tests/regression.feature','Scenario: 物流\n'+' '.repeat(200000)+'GET /api/ship/list 响应包含字段 records')
  const {plan}=await scanProject(root)
  const ship=plan.design.resources.find(r=>r.root==='/api/ship')
  const orders=plan.design.resources.find(r=>r.root==='/api/orders')
  assert.equal(ship.list,'/api/ship/list')
  assert.deepEqual(ship.keys,['records'])
  assert.equal(orders.write,true)
  assert.deepEqual(orders.navigation,['订单'])
  assert.deepEqual(plan.markers,['submit'])
})

test('cache persists only derived evidence and updates callers across changes and deletion',async t=>{
  let db
  t.after(()=>{if(db?.db.isOpen)db.db.close()})
  const {root,put}=await fixture(t)
  const path=join(root,'analysis.sqlite')
  db={db:new DatabaseSync(path)}
  await put('ui.js','import {orders} from "./adapter"; orders()')
  await put('adapter.js','export {orders} from "./orders"')
  const file=await put('orders.js','const term="unstored-body"; app.get("/api/orders", orders)')
  const before=await stat(file)
  const first=await scanProject(root,'订单',{}, {db,scope:'demo'})
  assert.ok(first.sources.find(s=>s.name==='orders.js').score>first.sources.find(s=>s.name==='ui.js').score)
  assert.doesNotMatch(JSON.stringify(db.db.prepare('SELECT data FROM project_index_analysis').all()),/unstored-body/)
  db.db.close()
  db={db:new DatabaseSync(path)}
  const second=await scanProject(root,'订单',first.files,{db,scope:'demo'})
  assert.equal(second.analysis.reused,3)
  assert.deepEqual(second.analysis.affected,[])
  await put('orders.js','const term="unstored-body"; app.get("/api/prices", orders)')
  await utimes(file,before.atime,before.mtime)
  const third=await scanProject(root,'订单',second.files,{db,scope:'demo'})
  assert.equal(third.analysis.reused,2)
  assert.deepEqual(third.plan.changed,['orders.js'])
  assert.deepEqual(third.analysis.affected,['adapter.js','ui.js'])
  assert.equal(third.plan.api,'/api/prices')
  await rm(file)
  const fourth=await scanProject(root,'订单',third.files,{db,scope:'demo'})
  assert.deepEqual(fourth.plan.changed,['orders.js'])
  assert.deepEqual(fourth.analysis.affected,['adapter.js','ui.js'])
  assert.deepEqual(fourth.plan.design.resources,[])
  assert.equal((await scanProject(root,'',{}, {db,scope:'demo',refresh:true})).analysis.reused,0)
})

test('losing a page or changing an API invalidates its UI contract and traces previous callers',async t=>{
  const {root,put}=await fixture(t)
  const server='app.get("/api/orders",read);app.post("/api/orders",add);app.delete("/api/orders/:id",drop)'
  await put('backend/app.js',server)
  await put('frontend/page.vue','<script>fetch("/api/orders")</script>')
  const a=await scanProject(root,'订单')
  assert.ok(a.plan.design.cases.some(c=>c.layer==='UI'&&c.key==='create'))
  const b=await scanProject(root,'订单',a.files,{modules:['backend']})
  assert.ok(b.plan.design.resources[0].apiOnly)
  assert.ok(b.plan.design.cases.some(c=>c.layer==='API'&&c.key==='create'))
  assert.ok(!b.plan.design.cases.some(c=>c.layer==='UI'&&c.key!=='home'))
  assert.notDeepEqual(contracts(a.plan.design),contracts(b.plan.design))
  await put('backend/app.js',server.replaceAll('orders','invoices'))
  const c=await scanProject(root,'订单',a.files)
  assert.deepEqual(c.analysis.affected,['frontend/page.vue'])
  assert.deepEqual(c.sources.find(s=>s.name==='frontend/page.vue').dependencies,[])
  assert.ok(c.plan.design.resources.find(r=>r.root==='/api/invoices').apiOnly)
})

test('generation batches include all discovered resources and all changes, including the last contract',async t=>{
  const {root,put}=await fixture(t)
  const routes=Array.from({length:128},(_,i)=>'app.get("/api/resource'+i+'", read);').join('\n')
  await put('server.js',routes)
  await Promise.all(Array.from({length:24},(_,i)=>put('src/f'+i+'.js','export const a='+i)))
  const a=await scanProject(root)
  assert.equal(a.plan.changed.length,25)
  assert.equal(a.plan.design.omitted,0)
  assert.equal(a.plan.design.resources.length,128)
  const pages=modules(a.plan.design)
  assert.ok(pages.every(b=>b.resources.length<=8))
  assert.equal(pages.flatMap(b=>b.resources).length,128)
  await put('server.js',routes+'\napp.post("/api/resource127", add)')
  const b=await scanProject(root,'',a.files)
  assert.notDeepEqual(contracts(a.plan.design),contracts(b.plan.design))
  assert.deepEqual(b.plan.changed,['server.js'])
})

test('evicted snippets remain available and a new requirement reprioritizes cached routes',async t=>{
  const {root,put}=await fixture(t)
  for(let i=0;i<144;i+=12){
    await Promise.all(Array.from({length:12},(_,n)=>put('src/r'+(i+n)+'.js',
      'app.get("/api/account'+(i+n)+'", read);'+' '.repeat(4000))))
  }
  await put('src/z.js','app.get("/api/orders", listOrders)')
  const a=await scanProject(root)
  assert.equal(a.plan.design.resources.length,145)
  const evicted=a.sources.find(s=>!s.text)
  assert.ok(evicted)
  assert.match(await a.excerpt(evicted),/app\.get/)
  const b=await scanProject(root,'订单',a.files)
  assert.equal(b.analysis.reused,145)
  assert.equal(b.analysis.excerpted,0)
  assert.equal(b.plan.api,'/api/orders')
  assert.ok(b.sources.find(s=>s.name==='src/z.js').score>b.sources.find(s=>s.name==='src/r1.js').score)
  assert.equal(b.plan.changed.length,0)
})

test('an assignment hidden on one read cannot spill into the following excerpt',async t=>{
  const {root,put}=await fixture(t)
  await put('view.js','const secret = "'+'x'.repeat(70000)+'";\napp.get("/api/orders", read)')
  const a=await scanProject(root,'订单')
  const b=await scanProject(root,'订单',a.files)
  for(const scan of [a,b]){
    const text=await scan.excerpt(scan.sources[0])
    assert.doesNotMatch(text,/x{100}/)
    assert.match(text,/\/api\/orders/)
  }
})

test('credentials, links and stale lazy reads cannot supply evidence, and cancellation propagates',async t=>{
  const {root,put}=await fixture(t)
  const linked=await put('linked.js','app.get("/api/wrong",read)')
  await link(linked,join(root,'copy.js'))
  await put('secret.js','app.get("/api/hidden",read)')
  await put('untrusted.js','app.get("/api/private",read)\nconst token="ghp_abcdefghijklmnopqrstuvw"')
  await put('app.js','app.get("/api/orders",read)')
  const first=await scanProject(root)
  assert.deepEqual(first.sources.map(s=>s.name),['app.js'])
  assert.equal(first.plan.limited,true)
  assert.equal(first.analysis.diagnostics[0].code,'ESECRET')
  assert.doesNotMatch(JSON.stringify(first),/ghp_|\/api\/private|\/api\/hidden|\/api\/wrong/)
  const cached=await scanProject(root)
  await put('app.js','app.get("/api/changed",read)')
  await assert.rejects(cached.excerpt(cached.sources[0]),{code:'ESTALE'})
  await assert.rejects(scanProject(root,'',{}, {signal:AbortSignal.abort()}),{name:'AbortError'})
})
