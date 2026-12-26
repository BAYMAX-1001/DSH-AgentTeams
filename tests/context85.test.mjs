import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {prepare} from '../plugin/files.js'
import {memo} from '../plugin/policy.js'
import {projectContext} from '../plugin/project-context.js'
import {contextOptimization,contextStats,mergeExcerpts} from '../plugin/project-optimization.js'
import {projectReferences} from '../plugin/project-references.js'
import {repositoryBinding} from '../plugin/repository-binding.js'
import {setContextMode} from '../plugin/workspace-efficiency.js'
import {fixture} from './dispatch-fixture.mjs'

const chars=text=>Array.from(text).length
function setup(t){
  const f=fixture(t),g=f.room.group,r=g.current('main')
  const identity={session:r.session,team:r.team,bindingId:r.bindingId}
  const actor=f.db.snapshot(f.team).agents.find(a=>a.id===f.a)
  const memory=(op,data)=>g.memory.act({...identity,confirmed:true,op,...data})
  const refs=(data={})=>projectReferences(f.room,{...identity,anchor:'u:q',...data})
  const publish=async body=>{
    const job=await f.room.sessionPost('main',{...identity,target:f.a,text:'编写退款说明'})
    await f.pending(1)
    writeFileSync(join(prepare(f.db,f.calls[0].task),'deliverables','退款说明.md'),body)
    await f.deliver(job,'deliverables/退款说明.md')
    return (await g.feed('main')).find(m=>m.kind==='reply'&&m.run===job.run)
  }
  return {f,g,r,identity,actor,memory,refs,publish}
}

test('materials-only member prompts measure notes without a repository grant and tool lookups preserve the totals',async t=>{
  const {g,r,actor,memory,refs}=setup(t)
  for(const title of ['退款说明','退款规范'])await memory('save',{title,text:'原路退款，按工作日汇总。'.repeat(8)})
  const opts={member:true,materialsOnly:true,anchor:'u:q',run:'member'}
  const text=projectContext(g,r,actor,'按知识库核对退款',opts)
  const first=await refs({run:'member'})
  assert.equal(first.optimization.duplicates,1)
  assert.equal(first.optimization.afterChars,chars(text))
  assert.ok(first.items.every(v=>v.kind==='knowledge'))
  projectContext(g,r,actor,'核对登录方式',{...opts,recordStats:false})
  assert.deepEqual((await refs({run:'member'})).optimization,first.optimization)
})

test('deduplicate one passage across knowledge, delivery, team and repo while preserving distinct provision records',async t=>{
  const {f,g,r,identity,memory,refs,publish}=setup(t)
  const body='退款按订单净额结算。🧭'.repeat(14)
  const post=await publish(body)
  const path=join(f.path,'src'),name='RefundDesign.md'
  mkdirSync(path)
  writeFileSync(join(path,name),body)
  const {revision}=await repositoryBinding(f.room,{...identity,op:'status'})
  await repositoryBinding(f.room,{...identity,op:'save',confirmed:true,scope:'session',revision,path})
  const {id}=await memory('save',{title:'退款知识',text:body})
  memo(f.db,r.team,body)
  f.ctx.permissionPresets={current:()=>'danger-full-access'}
  const topic='查阅退款设计文档，核对历史交付和知识库'
  f.user('q',topic)
  const leader=f.db.snapshot(f.team).agents.find(a=>a.id===f.leader)
  const prompt=()=>projectContext(g,r,leader,topic,{session:f.main.session,anchor:'u:q'})
  const text=prompt(),{items,optimization:first}=await refs()
  assert.equal(text.split(body).length,2)
  assert.equal(first.duplicates,3)
  assert.equal(first.afterChars,chars(text))
  assert.equal(first.savedChars,first.beforeChars-first.afterChars)
  assert.ok(first.savedChars>400)
  assert.deepEqual(items.map(x=>x.kind).sort(),['delivery','document','knowledge'])
  for(const row of items){
    assert.ok(row.provided&&!row.read&&row.preview&&text.includes(row.name))
    assert.equal((await refs({id:row.id})).detail.text,body)
  }
  assert.equal(prompt(),text)
  const {optimization:second}=await refs()
  assert.ok(second.cacheHits>first.cacheHits&&second.cacheMisses===0)
  t.diagnostic(JSON.stringify(second))
  assert.equal((await refs({anchor:'u:wrong'})).optimization,undefined)
  await g.mark({...identity,key:post.key,op:'delete',version:post.version,confirmed:true})
  assert.equal((await refs()).optimization,undefined)
  assert.doesNotMatch(prompt(),/退款说明\.md/)
  await memory('pause',{id,version:1})
  memo(f.db,r.team,'')
  writeFileSync(join(path,name),'退款规则改为只按尾款计算。')
  assert.match(prompt(),/只按尾款/)
  assert.doesNotMatch(prompt(),/净额|退款知识|同文/)
  f.ctx.permissionPresets={current:()=>'read-only'}
  assert.doesNotMatch(prompt(),/只按尾款/)
})

test('lean mode keeps original authority, review and acceptance evidence and shortens ordinary member excerpts',async t=>{
  const {f,g,r,identity,actor,memory,refs,publish}=setup(t)
  const tail='末尾单独核实',body='退款条款。'.repeat(52)+tail
  await publish('退款上限。'.repeat(52)+'交付尾注')
  await memory('save',{title:'退款条款',text:body})
  const authority='检索退款知识库与历史交付'
  const options={member:true,authority,anchor:'u:q',run:'member'}
  const prompt=(opts={},task='整理条款')=>projectContext(g,r,actor,task,{...options,...opts})
  const normal=prompt()
  await setContextMode(f.room,{...identity,workspaceId:r.workspaceId,lean:true})
  const lean=prompt(),{optimization:stats}=await refs({run:options.run,anchor:undefined})
  assert.ok(stats.lean)
  assert.equal(stats.beforeChars,chars(normal))
  assert.equal(stats.afterChars,chars(lean))
  assert.ok(stats.savedChars>180)
  assert.doesNotMatch(lean,/末尾单独核实|交付尾注/)
  assert.match(lean,/"partial":true/)
  for(const original of [prompt({review:true}),prompt({authority:'逐条验收'+authority}),prompt({},'复核退款'),prompt({member:false})]){
    assert.ok(original.includes(tail)&&original.includes('交付尾注'))
  }
  assert.equal(prompt({authority:'不读资料，'+authority}),'')
  assert.equal(prompt({authority:'请勿查知识库'}),'')
  assert.equal(projectContext(g,r,{...actor,policy:'none'},authority,options),'')
})

test('only exact excerpts share a reference, distinct punctuation and values survive intact',()=>{
  const text='退款金额为 300.00 元'
  const notes=[text,text,text+'。',text.replace('300','301'),text.replace(' ','  ')].map((text,i)=>({text,title:'条款'+i}))
  assert.equal(mergeExcerpts(notes,{}),1)
  assert.deepEqual(notes[1],{title:'条款1',同文:'知识1'})
  assert.ok(notes.slice(2).every(row=>row.text))
})

test('different excerpt lengths share the widest matching passage only for the same original',async t=>{
  const {f,g,r,identity,memory,publish,refs}=setup(t)
  const body='退款依据。'.repeat(140)+'第一版尾注'
  await publish(body)
  const {id}=await memory('save',{title:'退款范围',text:body})
  const path=join(f.path,'src')
  mkdirSync(path)
  writeFileSync(join(path,'Refund.md'),body)
  const {revision}=await repositoryBinding(f.room,{...identity,op:'status'})
  await repositoryBinding(f.room,{...identity,op:'save',confirmed:true,scope:'session',revision,path})
  f.ctx.permissionPresets={current:()=>'danger-full-access'}
  f.user('q','查阅退款设计文档及历史交付')
  const prompt=()=>g.leaderContext(f.main.session)
  const result=prompt()
  assert.equal(result.split(body.slice(0,480)).length,2)
  assert.ok(result.includes(body.slice(0,550)))
  assert.equal((await refs()).optimization.duplicates,2)
  await memory('save',{id,version:1,title:'退款范围',text:body+'第二版修订'})
  assert.equal(prompt().split(body.slice(0,480)).length,3)
  assert.equal((await refs()).optimization,undefined)
})

test('lean mode does not inflate a short note just to mark it partial',async t=>{
  const {f,g,r,identity,actor,memory,refs}=setup(t)
  const body='退款'+'文'.repeat(159)
  await memory('save',{title:'退款说明',text:body})
  await setContextMode(f.room,{...identity,workspaceId:r.workspaceId,lean:true})
  const result=projectContext(g,r,actor,'整理退款',{anchor:'u:q',member:true})
  assert.ok(result.includes(body))
  assert.equal((await refs()).optimization.savedChars,0)
})

test('ranking cache is bounded, scoped, short-lived, mutation-safe and invalidated by changed inputs',t=>{
  t.mock.timers.enable({apis:['Date'],now:1000})
  const db={},r={workspaceId:'home',bindingId:'bind',team:'t',session:'s'}
  let calls=0
  const rank=({root=r,actor='a',query='退款',store=db}={})=>
    contextOptimization(store,root,{id:actor},query,{anchor:'u:q'}).memo(()=>({score:++calls}))
  const lookup=rank()
  lookup('abc').score=99
  assert.equal(rank()('abc').score,1)
  assert.equal(rank()('abc','changed').score,2)
  assert.equal(rank()('abc','',true).score,3)
  for(const fields of [{root:{...r,workspaceId:'other'}},{root:{...r,session:'other'}},{actor:'b'},{store:{}},{query:'登录'}])
    rank(fields)('abc')
  assert.equal(calls,8)
  t.mock.timers.tick(120001)
  assert.equal(lookup('abc').score,9)
  for(let i=0;i<512;i++)lookup('n'+i)
  assert.equal(lookup('abc').score,522)
  for(let i=0;i<129;i++)contextOptimization(db,r,{id:'a'},'topic',{anchor:'u:'+i}).report('ab','a',0)
  assert.equal(contextStats(db,r,'u:0'),undefined)
  assert.equal(contextStats(db,{...r,workspaceId:'other'},'u:1'),undefined)
  assert.equal(contextStats(db,r,'u:1').savedChars,1)
})
