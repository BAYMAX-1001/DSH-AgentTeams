import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync,renameSync,linkSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {fixture,item} from './dispatch-fixture.mjs'
import {indexProject} from '../plugin/project-index.js'
import {projectImpact} from '../plugin/project-impact.js'
import {projectReferences} from '../plugin/project-references.js'
import {repositoryBinding} from '../plugin/repository-binding.js'
import {workspaceResources} from '../plugin/workspace-resources.js'
import {prepare} from '../plugin/files.js'
import {projectAction as browserProject} from '../plugin/browser-modules.js'

const page='frontend/pages/OrderExport.vue',client='frontend/api/orders.ts'
const route='backend/OrderController.java',service='backend/OrderService.java'
const schema='db/orders.sql',unit='tests/OrderExport.spec.ts',doc='docs/订单导出.md'
const sample={
  [page]:"<script>import {download} from '../api/orders'</script>",
  [client]:"export const download=()=>fetch('/api/orders/export?x=unpublished',{method:'POST'})",
  [route]:'@RequestMapping("/api/orders") class OrderController { @PostMapping("/export") OrderService service; }',
  [service]:'class OrderService { String query = "SELECT amount FROM orders"; }',
  [schema]:'CREATE TABLE orders (amount INT);',
  [unit]:"client.post('/api/orders/export')",
  [doc]:'不得随检索返回文档正文',
  'backend/Other.java':'@GetMapping("/api/orders/export")',
  'node_modules/Excluded.java':'@PostMapping("/api/orders/export")',
  'shared/Excluded2.java':'@PostMapping("/api/orders/export")',
  'secrets/Hidden.java':'@PostMapping("/api/orders/export")'
}
function setup(t,files=sample){
  const f=fixture(t),root=join(f.path,'shop')
  function put(name,body){
    const path=join(root,name)
    mkdirSync(dirname(path),{recursive:true})
    writeFileSync(path,body)
  }
  for(const [name,body] of Object.entries(files))put(name,body)
  const identity={session:'main',team:f.team,bindingId:f.room.group.current('main').bindingId}
  const bind=async()=>{
    const {revision}=await repositoryBinding(f.room,{...identity,op:'status'})
    await repositoryBinding(f.room,{...identity,op:'save',scope:'session',confirmed:true,path:root,revision})
  }
  const scan=async(file=page,scope='workspace')=>projectImpact(await indexProject(root,{db:f.db,scope}),{file})
  const refs=(args={})=>projectReferences(f.room,{...identity,anchor:'u:q',...args})
  const resources=(op,data)=>workspaceResources(f.room,{...identity,confirmed:true,op,...data})
  return {f,root,put,bind,scan,identity,refs,resources}
}

test('order export traverses the request method, Spring service, table and related tests with evidence',async t=>{
  const {f,root,put,scan}=setup(t)
  put('Other.java','@PostMapping("/api/orders/export")')
  linkSync(join(root,'Other.java'),join(root,'hardlink.java'))
  const {graph,coverage}=await scan()
  assert.equal(coverage.reused,0)
  assert.equal(graph.partial,false)
  for(const [from,to,kind] of [[page,client,'import'],[client,route,'http'],[route,service,'type'],
    [service,schema,'sql'],[unit,route,'http']]){
    assert.ok(graph.edges.some(e=>e.from===from&&e.to===to&&e.kind===kind&&e.evidence&&e.confidence!=='low'))
  }
  assert.ok(graph.edges.some(e=>e.from===doc&&e.confidence==='low'&&e.kind==='topic'))
  assert.ok(graph.edges.some(e=>e.evidence==='POST /api/orders/export'))
  assert.ok(graph.nodes.every(n=>n.version.length===10))
  assert.doesNotMatch(JSON.stringify(graph),/unpublished|Other\.java|hardlink|文档正文|Excluded|Hidden/)
  assert.doesNotMatch(JSON.stringify(f.db.all('SELECT data FROM project_index_analysis')),/unpublished|正文/)
  assert.equal((await scan()).coverage.reused,coverage.analyzed)
  assert.equal((await scan(page,'another workspace')).coverage.reused,0)
  put(route,'@PostMapping("/api/orders/download")')
  const changed=await scan()
  assert.equal(changed.coverage.reused,coverage.analyzed-1)
  assert.ok(!changed.graph.edges.some(e=>e.kind==='http'))
  assert.ok(changed.graph.gaps.some(g=>g.includes('路由')))
  put('backend/New.java','@PostMapping("/api/orders/export")')
  assert.ok((await scan()).graph.edges.some(e=>e.from===client&&e.to==='backend/New.java'))
  renameSync(join(root,'backend/New.java'),join(root,'not-indexed.dat'))
  assert.ok(!(await scan()).graph.edges.some(e=>e.kind==='http'))
})

test('generic file names resolve from FastAPI references and ambiguous definitions remain unlinked',async t=>{
  const {f,root,put}=setup(t,{
    'frontend/screen.ts':"axios.post('/api/orders/export')",
    'backend/main.py':"from .service import collect\nrouter = APIRouter(prefix='/api/orders')\n@router.post('/export')\ndef download(): return collect()",
    'backend/service.py':"def collect(): return db.query('SELECT * FROM orders')",
    'schema.sql':'CREATE TABLE orders (id int)'
  })
  const scan=async()=>projectImpact(await indexProject(root,{db:f.db}),{query:'订单导出'})
  const {graph}=await scan()
  assert.ok(graph.edges.some(e=>e.kind==='http'&&e.to==='backend/main.py'))
  assert.ok(graph.edges.some(e=>e.kind==='package'&&e.to==='backend/service.py'))
  assert.ok(graph.edges.some(e=>e.kind==='sql'&&e.to==='schema.sql'))
  put('backend/duplicate.py',"@app.post('/api/orders/export')")
  assert.ok(!(await scan()).graph.edges.some(e=>e.kind==='http'))
})

test('task graph joins knowledge and deliveries, rechecks grants, exclusions and changes without disclosing stale edges',async t=>{
  const {f,root,bind,put,identity,refs,resources}=setup(t)
  await bind()
  const g=f.room.group
  const job=await f.room.sessionPost('main',{...identity,target:f.a,text:'编写订单导出验收方案'})
  await f.pending(1)
  writeFileSync(join(prepare(f.db,f.calls[0].task),'deliverables','订单导出报告.md'),'检查列名')
  await f.deliver(job,'deliverables/订单导出报告.md')
  const {id}=await g.memory.act({...identity,op:'save',confirmed:true,title:'订单导出约定',text:'金额保留两位小数。'})
  f.ctx.permissionPresets={current:()=>'danger-full-access'}
  f.user('q','检查订单导出代码和测试')
  const prompt=()=>g.leaderContext(f.main.session)
  assert.match(prompt(),/POST \/api\/orders\/export/)
  const check=()=>f.call('group_project',{op:'impact',file:page})
  assert.ok((await check()).graph.edges.some(e=>e.kind==='sql'))
  const {graph}=await refs()
  for(const layer of ['doc','knowledge','delivery','test']){
    const node=graph.nodes.find(n=>n.layer===layer)
    assert.ok(node&&graph.edges.some(e=>e.from===node.id),layer)
  }
  assert.deepEqual((await refs({anchor:'u:other'})).graph.nodes,[])
  const [member]=await f.send([item('核对接口')])
  await f.pending(2)
  assert.match(f.calls[1].prompt,/订单导出约定/)
  assert.doesNotMatch(f.calls[1].prompt,/POST \/api\/orders\/export|unpublished/)
  assert.ok((await refs({run:member.run})).graph.edges.every(e=>e.kind==='topic'))
  await f.deliver(member,'已核对')
  await g.memory.act({...identity,id,version:1,confirmed:true,op:'pause'})
  assert.doesNotMatch(JSON.stringify((await refs()).graph),/订单导出约定/)
  put(route,'@PostMapping("/api/download")')
  assert.doesNotMatch(JSON.stringify((await refs()).graph),/POST \/api\/orders\/export/)
  const {version,locationVersion,repo}=await resources('catalog')
  const file=(await resources('files',{repo})).files.find(f=>f.name===client)
  await resources('save',{version,locationVersion,repos:[],environments:[],include:[],exclude:[file]})
  const browser=await browserProject(f.room,g.current('main'),{op:'impact',query:'订单',file:page,confirmed:true})
  assert.doesNotMatch(JSON.stringify(browser.graph),/api\/orders\.ts/)
  assert.doesNotMatch(JSON.stringify((await refs()).graph),/api\/orders\.ts/)
  assert.doesNotMatch(JSON.stringify((await check()).graph),/api\/orders\.ts/)
  assert.doesNotMatch(prompt(),/unpublished/)
  renameSync(root,join(f.path,'relocated'))
  assert.ok(!(await refs()).graph.nodes.some(n=>n.repo))
})

test('separately bound repositories share HTTP only, with no fallback to an unbound root or cross-grant cache',async t=>{
  const {f,root,refs,resources}=setup(t,{
    'orders.ts':"import './ordersService'; api.post('/api/orders/export')",
  })
  const other=join(f.path,'server')
  mkdirSync(other)
  writeFileSync(join(other,'orders.ts'),"router.post('/api/orders/export', fn)")
  writeFileSync(join(other,'ordersService.ts'),'export const neverCross=42')
  const register=async path=>{
    const {locationVersion}=await resources('catalog')
    return (await resources('register',{path,locationVersion})).repo
  }
  const frontend=await register(root),backend=await register(other)
  await assert.rejects(browserProject(f.room,f.room.group.current('main'),{op:'locate',query:'订单',repo:frontend}),/绑定/)
  f.ctx.permissionPresets={current:()=>'danger-full-access'}
  f.user('q','核对订单导出接口代码')
  const prompt=()=>f.room.group.leaderContext(f.main.session)
  assert.doesNotMatch(prompt(),/orders\.ts/)
  const {version,locationVersion}=await resources('catalog')
  const repos=[{id:frontend,role:'frontend'},{id:backend,role:'backend'}]
  const saved=await resources('save',{version,locationVersion,repos,environments:[],include:[],exclude:[]})
  assert.match(prompt(),/POST \/api\/orders\/export/)
  const {graph}=await refs()
  const [http]=graph.edges
  assert.equal(graph.edges.length,1)
  assert.equal(http.kind,'http')
  assert.equal(graph.nodes.find(n=>n.id===http.from).repo,frontend)
  assert.equal(graph.nodes.find(n=>n.id===http.to).repo,backend)
  await f.call('group_project',{op:'impact',file:'orders.ts',repo:backend})
  assert.match(prompt(),/POST \/api\/orders\/export/)
  f.ctx.permissionPresets={current:()=>'read-only'}
  assert.doesNotMatch(prompt(),/POST \/api\/orders\/export|neverCross/)
  await resources('save',{version:saved.version,locationVersion:saved.locationVersion,repos:[repos[0]],environments:[],include:[],exclude:[]})
  assert.deepEqual((await refs()).graph.edges,[])
})
