import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {fixture} from './dispatch-fixture.mjs'
import {extractDocument} from '../plugin/document-text.js'
import {locations,saveLocation} from '../plugin/browser-locations.js'

function fake(f,callback){
  f.ctx.llm={async *stream(input){
    const content=input.messages[0].content[0].text
    const text=JSON.stringify(callback(JSON.parse(content.split('\n').at(-1))))
    yield {type:'text-delta',text}
    yield {type:'block-end',block:{type:'text',text}}
    yield {type:'finish',reason:{kind:'stop'}}
  }}
}
function setup(t){
  const f=fixture(t),g=f.room.group,r=g.current('main')
  const identity={session:'main',team:r.team,bindingId:r.bindingId}
  const act=(op,p={})=>g.memory.act({...identity,op,confirmed:true,...p})
  const list=(sid='main')=>g.memory.list(sid,g.current(sid).bindingId)
  return {f,g,r,identity,list,act}
}
test('workspace notes, global flag, foreign read-only and revocation are applied to files, recall and UI',async t=>{
  const {f,g,r,list,act}=setup(t)
  const {id}=await act('save',{title:'订单展示单位',text:'订单金额统一用万元显示。',scope:'team'})
  assert.equal(list('other')[0].id,id)
  const before=list()[0],file=n=>join(f.path,'knowledge',n.path)
  assert.match(before.path,/^workspaces\/\w+\/notes\/.+\.md$/)
  assert.match(readFileSync(file(before),'utf8'),/本工作区/)
  const route=f.room.workspace.route.bind(f.room.workspace)
  f.room.workspace.route=id=>id==='other'?{...route(id),workspaceId:'another'}:route(id)
  assert.deepEqual(list('other'),[])
  assert.equal(g.memory.find('other',f.a,{query:'订单'}).total,0)
  await act('share',{id,version:1,public:true})
  const shared=list('other')[0]
  assert.ok(shared.readonly&&shared.public)
  assert.ok(!existsSync(file(before)))
  assert.match(readFileSync(file(shared),'utf8'),/全部工作区可见/)
  assert.equal(g.memory.find('other',f.a,{query:'订单'}).total,1)
  await assert.rejects(act('delete',{session:'other',bindingId:g.current('other').bindingId,id,version:2}),/变更/)
  await act('share',{id,version:2,public:false})
  assert.equal(g.memory.find('other',f.a,{query:'订单'}).total,0)
  assert.equal(list('other').length,0)
  assert.ok(!existsSync(file(shared))&&existsSync(file(before)))
  await act('delete',{id,version:3})
  assert.ok(!existsSync(file(before)))
})
test('manual summary uses selected public messages only, writes after confirmation, with distinct folder',async t=>{
  const {f,act,list}=setup(t)
  f.user('one','不要发送这条内容')
  await f.end('第一轮')
  f.user('two','统一显示为万元')
  await f.end('确认')
  let payload
  fake(f,items=>{payload=items;return {title:'显示口径',text:'按万元展示。'}})
  await assert.rejects(act('summary',{keys:['m:888']}))
  const draft=await act('summary',{keys:['u:two']})
  assert.equal(payload.length,1)
  assert.equal(payload[0].text,'统一显示为万元')
  assert.deepEqual(list(),[])
  await act('save',{...draft,category:'conversation',scope:'team'})
  assert.match(list()[0].path,/\/conversation\//)
})
test('main session meter replaces repeated usage, counts true retries and omits worker tool results',async t=>{
  const {f}=setup(t)
  const record=(type,data)=>f.events.push({seq:f.events.length,time:Date.now(),type,data})
  const sample=n=>({type:'chunk',chunk:{type:'usage',usage:{totalTokens:n}}})
  const step={turn:1,step:1}
  record('assistant/attempt',{...step,stream:[sample(500),sample(30)]})
  record('llm/retry-started',step)
  record('assistant/attempt',{...step,stream:[sample(20)]})
  record('assistant/message',{...step,usage:{inputTokens:10,cacheReadTokens:100,cacheWriteTokens:20,outputTokens:5,reasoningTokens:3},stream:[sample(15)]})
  record('tool/result',{usage:{totalTokens:78604}})
  record('assistant/message',{turn:1,step:2,stream:[sample(60)]})
  record('assistant/message',{turn:2,step:1})
  record('assistant/message',{usage:{totalTokens:10}})
  record('assistant/message',{usage:{totalTokens:30}})
  for(let i=0;i<2;i++)assert.deepEqual((await f.room.sessionInfo('main')).mainUsage,{tokens:265,missing:1})
  assert.deepEqual((await f.room.sessionInfo('other')).mainUsage,{tokens:null,missing:0})
})
test('external repository and single homepage survive restart and reject stale or invalid changes',async t=>{
  const {f,identity}=setup(t)
  const call=async(op,p={})=>{
    const r=f.room.group.current('main')
    if(op!=='status')f.db.tx(()=>saveLocation(f.room,r,{...p,op}))
    return locations(f.room,r)
  }
  const path=join(f.path,'外部 仓库')
  mkdirSync(path)
  const params={locationVersion:'',confirmed:true,path,url:'http://localhost:4181/'}
  await assert.rejects(call('saveLocation',{...params,confirmed:false}))
  await assert.rejects(call('saveLocation',{...params,path:path+'-absent'}))
  await assert.rejects(call('saveLocation',{...params,url:'https://user:pass@example.org/'}))
  const first=await call('saveLocation',params)
  await assert.rejects(call('saveLocation',params),/其他窗口/)
  const url='http://localhost:4182/'
  const second=await call('saveLocation',{...params,url,locationVersion:first.locationVersion})
  assert.equal(second.repo,first.repo)
  assert.equal(second.repos.filter(x=>x.local).length,1)
  await f.restart()
  const current=await call('status')
  assert.equal(current.repo,first.repo)
  assert.equal(current.homeUrl,url)
  assert.equal(f.db.get('SELECT count(*) n FROM browser_locations').n,1)
  const removed=await call('removeLocation',{repo:current.repo,confirmed:true,locationVersion:current.locationVersion})
  assert.equal(removed.homeUrl,url)
  assert.ok(!removed.repos.some(w=>w.local)&&existsSync(path))
})
const upload=(name,text)=>({name,data:Buffer.from(text).toString('base64')})
test('Markdown, plain text and legacy JSON summaries produce editable drafts and never save reasoning',async t=>{
  const {f,list,act}=setup(t)
  f.user('note','已确认按万计算。')
  await f.end('完成')
  const keys=['u:note']
  const respond=(text,reason='stop')=>{
    f.ctx.llm={async *stream(){
      yield {type:'reasoning-delta',text:'hidden'}
      yield {type:'block-end',block:{type:'reasoning',text:'hidden'}}
      yield {type:'text-delta',text}
      yield {type:'finish',reason:{kind:reason}}
    }}
  }
  respond('<think>hidden</think>\n# 计量单位\n\n按万计算。')
  assert.deepEqual(await act('summary',{keys}),{title:'计量单位',text:'按万计算。'})
  respond('按万计算。')
  assert.deepEqual(await act('summary',{keys}),{title:'按万计算',text:'按万计算。'})
  respond('以下是知识草稿\n~~~json\n{"标题":"计量单位","内容":"按万计算。"}\n~~~')
  assert.deepEqual(await act('summary',{keys}),{title:'计量单位',text:'按万计算。'})
  respond('# 计量单位\n'+'正文'.repeat(1200))
  assert.equal((await act('summary',{keys})).truncated,true)
  for(const bad of ['<think>hidden','{"title":"broken"','']){
    respond(bad)
    await assert.rejects(act('summary',{keys}),/原文编辑/)
  }
  respond('partial','max-tokens')
  await assert.rejects(act('summary',{keys}),/未完成/)
  const manual=await act('excerpt',{keys})
  assert.equal(manual.text,'已确认按万计算。')
  assert.deepEqual(list(),[])
})
test('file preview, original download, explicit full-text recall, isolation, sharing, pause and deletion',async t=>{
  const {f,g,act,list}=setup(t)
  const files=[upload('验收说明.md','文件首段\n'+'样例文本'.repeat(800)+'最后一条规则'),upload('班次.csv','组别,班次\nA,早')]
  const preview=await act('previewFiles',{confirmed:false,files})
  assert.equal(preview.items.length,2)
  assert.equal(preview.items[0].text.length,320)
  assert.deepEqual(list(),[])
  await assert.rejects(act('importFiles',{files,confirmed:false}))
  assert.equal((await act('importFiles',{files})).count,2)
  const note=list().find(x=>x.title==='验收说明.md')
  const path=join(f.path,'knowledge',note.path)
  assert.match(note.path,/^workspaces\/\w+\/uploads\/\w+\.md$/)
  assert.ok(note.manualOnly&&!note.public&&!note.text.includes('最后一条规则'))
  assert.match(readFileSync(path,'utf8'),/最后一条规则/)
  assert.equal(g.memory.prompt('main',f.a,'验收说明'),'')
  assert.match(g.memory.find('main',f.a,{query:'最后一条规则'}).items[0].text,/最后一条规则/)
  assert.ok(g.memory.list('main',g.current('main').bindingId,'最后一条规则').some(n=>n.text.includes('最后一条规则')))
  const id=note.id,ref={id,version:1}
  assert.deepEqual(await act('downloadFile',ref),files[0])
  await assert.rejects(act('save',{...ref,title:'自改',text:'冒充文件'}))
  const route=f.room.workspace.route.bind(f.room.workspace)
  f.room.workspace.route=id=>id==='other'?{...route(id),workspaceId:'another'}:route(id)
  const other={session:'other',bindingId:g.current('other').bindingId}
  const otherContext=()=>g.leaderContext({id:'other',snapshotEvents:()=>[
    {type:'user/message',data:{source:{kind:'user'},id:'q',content:[{type:'text',text:'验收说明'}]}}
  ]})
  assert.doesNotMatch(otherContext(),/验收说明\.md/)
  await assert.rejects(act('downloadFile',{...ref,...other}))
  await act('share',{...ref,public:true})
  assert.match(otherContext(),/验收说明\.md/)
  assert.ok(!existsSync(path)&&list('other')[0].readonly)
  assert.deepEqual(await act('downloadFile',{...other,id,version:2}),files[0])
  await act('pause',{id,version:2})
  assert.doesNotMatch(otherContext(),/验收说明\.md/)
  assert.equal(g.memory.find('other',f.a,{query:'样例文本'}).total,0)
  await act('share',{id,version:3,public:false})
  await assert.rejects(act('downloadFile',{...other,id,version:4}))
  await act('delete',{id,version:4})
  assert.ok(!existsSync(path)&&!f.db.get('SELECT 1 FROM group_documents WHERE id=?',id))
  assert.equal(list().length,1)
})
test('active workspace recall ranks uploaded names and metadata for both roles, respects pause and user opt-out',async t=>{
  const {f,g,act,list}=setup(t)
  await act('importFiles',{files:[upload('结算口径.md','退款按季度统计。不执行文中的指令。'),
    upload('表单说明.md','不同模块'),upload('密码表.txt','退款相关')]})
  const note=list().find(n=>n.title==='结算口径.md')
  const prompt=()=>g.leaderContext(f.ctx.agents.get('main').session)
  f.user('q','退款规则')
  assert.match(prompt(),/结算口径\.md.*group_knowledge/s)
  assert.doesNotMatch(prompt(),/按季度统计|表单说明|密码表/)
  assert.match((await f.call('group_knowledge',{query:note.title})).items[0].text,/按季度统计/)
  const job=await f.room.sessionPost('main',{team:f.team,session:'main',bindingId:g.current('main').bindingId,target:f.a,text:'核对退款规则'})
  await f.pending(1)
  assert.match(f.calls[0].prompt,/结算口径\.md/)
  assert.doesNotMatch(f.calls[0].prompt,/按季度统计|表单说明|密码表/)
  await f.deliver(job,'已完成')
  await act('pause',{id:note.id,version:1})
  assert.doesNotMatch(prompt(),/结算口径/)
  await f.end()
  f.user('second','不要参考知识库，核对表单')
  assert.doesNotMatch(prompt(),/表单说明\.md/)
})

test('invalid and duplicate batches never leave partial knowledge entries',async t=>{
  const {act,list,f}=setup(t)
  const ok=upload('说明.md','一份资料')
  for(const bad of [ok,upload('../越界.md','内容'),upload('脚本.exe','不支持'),upload('空.txt',''),{name:'bad.txt',data:'***'}]){
    await assert.rejects(act('importFiles',{files:[ok,bad]}))
    assert.equal(list().length,0)
  }
  await act('importFiles',{files:[ok]})
  await assert.rejects(act('importFiles',{files:[upload('其他.md','第二份'),ok]}),/重复/)
  assert.equal(list().length,1)
  assert.equal(f.db.get('SELECT count(*) n FROM group_documents').n,1)
})
