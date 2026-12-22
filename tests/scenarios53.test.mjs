import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture} from './dispatch-fixture.mjs'
import {BrowserChecks} from '../plugin/browser-check.js'
import {scanProject} from '../plugin/browser-project.js'
import {modules} from '../plugin/browser-scenarios.js'
import {applyCases} from '../plugin/browser-generation.js'
import {casesMarkdown,designMarkdown} from '../plugin/browser-design.js'

function setup(t){
  const f=fixture(t),g=f.room.group,r=g.current('main')
  const checks=new BrowserChecks(f.room)
  t.after(()=>checks.close())
  const call=(op,p={})=>checks.handle({session:r.session,bindingId:r.bindingId,team:r.team,op,...p})
  const requests=[]
  const model=reply=>{
    f.ctx.llm={async *stream(input){
      const data=JSON.parse(input.messages[0].content[0].text.split('\n').at(-1))
      requests.push(data)
      const out=reply(data,requests.length)
      if(!out?.reason)yield {type:'text-delta',text:typeof out==='string'?out:JSON.stringify(out)}
      yield {type:'finish',reason:out?.reason||{kind:'stop'}}
    }}
  }
  const run=async(params={})=>{
    const {id}=await call('generate',{repo:'work',design:[{name:'需求.md',data:Buffer.from('功能需求').toString('base64')}],...params})
    await Promise.all([...checks.generations.jobs.values()].map(j=>j.done))
    return call('generation',{id})
  }
  const put=(name,text)=>{
    const file=join(f.path,name)
    mkdirSync(join(file,'..'),{recursive:true})
    writeFileSync(file,text)
  }
  return {f,g,checks,call,requests,model,run,put}
}
test('new cases, unknown IDs, duplicate scenarios and unsafe assertions cannot add execution privileges',async()=>{
  const {plan}=await scanProject('examples/browser-portal')
  const one={id:'API-1',title:'列表',steps:['查询']}
  applyCases(plan,{cases:[one,one,{...one,title:'另一条边界条件'},{id:'API-888',title:'自定义检索',steps:['输入关键字'],expected:'只显示命中项'},
    {id:'API-1',title:'非法断言',field:'a.secret'},{title:'业务流程',target:'POST /api/new',expected:'待验证'}]})
  assert.equal(plan.design.duplicates,1)
  assert.equal(plan.design.manual.length,4)
  assert.ok(plan.design.resources.every(r=>!r.write&&!r.keys.includes('a.secret')))
  assert.ok(plan.design.cases.every(c=>!c.root||c.root!=='/api/new'))
  assert.match(casesMarkdown(plan),/API-888/)
  assert.match(casesMarkdown(plan),/输入关键字.*命中项/)
})
test('a free scenario can bind only a proven exact GET, not arbitrary URLs',async()=>{
  const {plan}=await scanProject('examples/browser-portal')
  const target=plan.design.cases[0].label
  applyCases(plan,{cases:[{target,title:'业务列表'},{target:'https://example.org/unknown',title:'其他请求'}]})
  assert.equal(plan.design.resources.length,1)
  assert.equal(plan.design.cases[0].label,'业务列表')
  assert.equal(plan.design.manual.length,1)
})
test('deep Spring mappings, mini program calls, custom routes and page templates produce evidence for separate layers',async t=>{
  const {put,run,model,requests}=setup(t)
  put('backend/src/main/java/a/b/c/d/Products.java','@RestController @RequestMapping("/api/catalog") class Products { @GetMapping("/products") public void list() {} @PostMapping("/lookup") public void query() {} }')
  put('miniprogram/api.js','http.get("/api/cards"); wx.request({url:"/api/prices",method:"GET"});http.post("/api/action");const raw="/api/unknown"')
  put('miniprogram/pages/cart/index.wxml','<view>购物车</view>')
  model(input=>({cases:input.candidates.map(c=>({id:c.id,title:c.label})),manual:[{title:'小程序查看购物车',expected:'显示已选商品'}]}))
  const result=await run()
  assert.equal(result.percent,100,result.error)
  const d=result.plan.design
  assert.ok(d.mini&&d.miniPages.length===1)
  assert.deepEqual(d.resources.map(r=>r.list).sort(),['/api/cards','/api/catalog/products','/api/prices'])
  assert.ok(d.resources.every(r=>r.apiOnly&&!r.write))
  assert.ok(requests[0].custom.some(r=>r.methods.includes('POST /api/catalog/lookup')))
  assert.ok(!d.cases.some(x=>x.key==='open'))
  assert.match(designMarkdown(result.plan),/接口独立检查 → GET \/api\/cards/)
  assert.match(result.cases,/小程序查看购物车/)
  assert.ok(d.uncovered.length)
})
test('resource batches keep stable IDs and exact read scope beyond twelve resources',async t=>{
  const {put,run,model,requests}=setup(t)
  put('backend.js',Array.from({length:25},(_,i)=>'app.get("/api/store'+i+'/list",read)').join('\n'))
  model(input=>({cases:input.candidates.map(c=>({id:c.id,title:c.label}))}))
  const result=await run()
  assert.equal(result.percent,100,result.error)
  assert.equal(result.plan.design.resources.length,25)
  assert.equal(requests.length,4)
  assert.equal(modules(result.plan.design).length,4)
  const ids=requests.flatMap(b=>b.candidates.map(c=>c.id))
  assert.equal(new Set(ids).size,26)
  assert.equal(result.plan.design.cases.length,26)
  const packed=modules({resources:[{root:'/api/catalog'}],cases:[
    ...Array.from({length:32},()=>({root:'/api/catalog'})),{id:'UI-home'}
  ]})
  assert.deepEqual(packed.map(x=>x.cases.length),[32,1])
})
test('a format retry corrects only the faulty batch, diagnostics never echo model content',async t=>{
  const {put,run,model,requests}=setup(t)
  put('backend.js','app.get("/api/cards",read)')
  model((_,i)=>i===1?'{"secret":"bad reply"':{cases:[{id:'API-1',title:'读取卡片'}]})
  const result=await run()
  assert.equal(result.percent,100,result.error)
  assert.equal(requests.length,2)
  assert.match(result.cases,/已自动纠正/)
  assert.doesNotMatch(result.cases,/bad reply/)
  model(()=>({cases:[{id:'API-1',steps:[{private:'hidden'}]}]}))
  const error=await run()
  assert.match(error.error,/校验用例字段.*第 1 .*cases\[0\]\.steps/)
  assert.equal(error.diagnostic.attempt,2)
  assert.ok(error.diagnostic.hint&&!error.plan)
  assert.doesNotMatch(JSON.stringify(error),/hidden/)
})
test('unsupported-only designs stay downloadable, never implicitly authorize a homepage or API run',async t=>{
  const {put,run,model,call}=setup(t)
  put('app.js','app.get("/api/cards",read)')
  model(()=>({cases:[{id:'CUSTOM',title:'校验批量导入',steps:['上传样例'],expected:'三行数据'}]}))
  const {id,plan,cases}=await run()
  assert.deepEqual(plan.design.cases,[])
  assert.deepEqual(plan.design.resources,[])
  assert.match(cases,/校验批量导入.*三行数据/)
  const config={...(await call('status')).config,url:'http://localhost:4181/'}
  await assert.rejects(call('save',{version:'',confirmed:true,id,hash:plan.hash,config}),/只有待适配/)
  assert.equal((await call('status')).hasPlan,false)
})
test('the failing file, model HTTP error and retryability are identifiable without secret leakage',async t=>{
  const {put,run,model,requests}=setup(t)
  put('app.js','app.get("/api/cards",read)')
  model(()=>({reason:{kind:'error',failure:{status:429,message:'token=private'}}}))
  const error=await run()
  assert.equal(requests.length,1)
  assert.match(error.error,/HTTP 429/)
  assert.doesNotMatch(JSON.stringify(error),/private/)
  const broken=await run({design:[{name:'设计文档.docx',data:Buffer.from('broken').toString('base64')}]})
  assert.match(broken.diagnostic.stage,/设计文档第 1 份.*设计文档.docx/)
  assert.equal(requests.length,1)
})
test('a delivery mention of design alone does not select an unrelated article',async t=>{
  const {put,g,call}=setup(t)
  put('api.js','app.get("/api/catalog",read)')
  g.feed=async()=>['历史介绍.md','接口说明.txt'].map((name,i)=>({key:'m:'+i,kind:'reply',run:'run'+i,text:'设计',media:[{index:0,name,bytes:24}],fileVersions:[1]}))
  g.media.download=async ({index,run})=>({name:run==='run1'?'接口说明.txt':'历史介绍.md',data:Buffer.from(run==='run1'?'GET /api/catalog':'无关的传记内容').toString('base64')})
  const {choices}=await call('sources',{repo:'work'})
  assert.deepEqual(choices.filter(v=>v.suggested).map(v=>v.name),['接口说明.txt'])
})
