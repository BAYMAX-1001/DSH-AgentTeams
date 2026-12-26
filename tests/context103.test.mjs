import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {memo} from '../plugin/policy.js'
import {projectContext} from '../plugin/project-context.js'
import {projectReferences} from '../plugin/project-references.js'
import {taskPrompt} from '../plugin/task-context.js'
import {memberBudget,mergeExcerpts} from '../plugin/project-optimization.js'
import {recallRanker} from '../plugin/project-recall.js'
import {setContextMode} from '../plugin/workspace-efficiency.js'
import {workspaceResources} from '../plugin/workspace-resources.js'

function setup(t){
  const f=fixture(t),g=f.room.group,r=g.current('main')
  const identity={session:r.session,team:r.team,bindingId:r.bindingId}
  const actor=f.db.snapshot(f.team).agents.find(a=>a.id===f.a)
  const save=(title,text)=>g.memory.act({...identity,op:'save',scope:'team',confirmed:true,title,text})
  const context=(text,options={})=>projectContext(g,r,actor,text,{member:true,anchor:'u:q',run:'test',...options})
  const refs=(run='test')=>projectReferences(f.room,{...identity,run,anchor:'u:q'})
  return {f,g,r,identity,save,context,refs}
}

test('parallel members narrow a shared question without granting new topics or hiding explicitly requested notes',async t=>{
  const {f,save,refs,context}=setup(t)
  await save('退款规范','仅按净额退款')
  await save('登录规范','登录后进入主页')
  await save('库存规范','库存独立核算')
  const authority='查知识库，整理退款和登录'
  f.user('q',authority)
  const jobs=await f.send([item('整理退款'),item('整理登录','乙')])
  await f.pending(2)
  for(const [i,{run}] of jobs.entries()){
    const {prompt}=f.calls.find(c=>c.task.run===run)
    assert.match(prompt,i?/进入主页/:/仅按净额/)
    assert.doesNotMatch(prompt,i?/仅按净额|独立核算/:/进入主页|独立核算/)
    const {items,optimization}=await refs(run)
    assert.equal(optimization.filtered,1)
    assert.equal(items.length,1)
  }
  const named=context('整理退款和库存',{authority:authority+'，请同时查登录规范'})
  assert.match(named,/进入主页/)
  assert.doesNotMatch(named,/独立核算/)
  for(const text of [context('复核退款',{authority}),context('整理退款',{authority,review:true}),
    context('核对结论',{authority})])assert.match(text,/进入主页/)
})

test('ordinary excerpt budgets leave deferred entries unread and preserve manually pinned evidence',async t=>{
  const {f,r,identity,save,context,refs}=setup(t)
  const bodies=['甲','乙','丙'].map(word=>('退款'+word+'。').repeat(126))
  const ids=[]
  for(const [i,text] of bodies.entries())ids.push((await save('退款条款'+i,text)).id)
  memo(f.db,r.team,'退款约定。'.repeat(88))
  const topic='核对退款知识库'
  const full=context(topic,{review:true,run:'review'})
  const text=context(topic)
  const {optimization,items}=await refs()
  assert.equal(optimization.excerptBudget,1440)
  assert.equal(optimization.deferred,1)
  assert.equal(optimization.afterChars,Array.from(text).length)
  assert.equal(optimization.beforeChars,Array.from(full).length)
  assert.ok(optimization.savedChars>400)
  assert.match(text,/"deferred":true/)
  assert.equal(items.filter(x=>!x.read&&!x.preview).length,1)
  assert.equal(items.length,3)
  const resources=(op,extra={})=>workspaceResources(f.room,{...identity,op,confirmed:true,...extra})
  const {knowledge,version,locationVersion}=await resources('catalog')
  const pinned=knowledge.find(x=>x.id===ids[0])
  assert.ok(pinned)
  await resources('save',{version,locationVersion,repos:[],environments:[],include:[pinned],exclude:[]})
  await setContextMode(f.room,{...identity,workspaceId:r.workspaceId,lean:true})
  const lean=context(topic,{run:'lean'})
  assert.ok(lean.includes(bodies[0].slice(0,480)))
  assert.equal((await refs('lean')).optimization.excerptBudget,480)
})

test('native uploads beyond the most recent 600 events stay scoped, including withdrawals and reused names',async t=>{
  const {f,g,identity,context}=setup(t)
  const file={type:'file',attachment:{name:'退款说明.md',bytes:4}}
  f.user('old','退款说明',[file])
  for(let i=0;i<650;i++)f.log('turn/end')
  f.user('new','退款说明',[file])
  const direct=text=>context(text,{anchor:'r:one',run:'one',events:f.events})
  assert.doesNotMatch(direct('排查退款代码'),/退款说明/)
  assert.match(direct('排查退款说明.md'),/退款说明/)
  assert.match(direct('读取最近的退款交付'),/退款说明/)
  const scoped=()=>context('检查退款附件',{taskSources:new Set(['u:old']),events:f.events})
  assert.match(scoped(),/"source":"u:old"/)
  assert.doesNotMatch(scoped(),/u:new/)
  await g.mark({...identity,op:'delete',key:'u:old',confirmed:true,version:0})
  assert.doesNotMatch(scoped(),/退款说明|u:new/)
})

test('workers skip sibling chatter but keep named messages, parent/child dependencies, instructions and delivery',()=>{
  const task={original:{key:'u:q',text:'调查退货'},sources:[{text:'保留小数'}],checks:new Set(['精度']),
    records:[{kind:'user',run:'a',parent:'p',to:'小红',text:'本次分工'},
      {kind:'progress',run:'p',text:'前置已就绪'},
      {kind:'user',run:'c',parent:'a',text:'协作依赖'},
      {kind:'progress',run:'b',text:'无关进展'},
      {kind:'user',run:'b',to:'小绿',text:'无关分工'},
      {kind:'progress',run:'b',text:'请 @小红 接收'},
      {kind:'intervention',run:'b',text:'更新要求'},
      {kind:'reply',run:'b',text:'最终交付'}]}
  const text=taskPrompt(task,{run:'a'})
  for(const phrase of ['调查退货','保留小数','前置已就绪','协作依赖','@小红','更新要求','最终交付'])assert.ok(text.includes(phrase))
  assert.doesNotMatch(text,/无关进展|无关分工/)
  assert.match(taskPrompt(task),/无关进展/)
  assert.match(taskPrompt(task),/精度/)
  assert.doesNotMatch(taskPrompt(task,{run:'a',step:true}),/最终交付/)
})

test('the wider excerpt of an identical document pays only its extra characters, never a near match',()=>{
  const whole='退款'.repeat(250)
  for(const duplicate of [true,false]){
    const budget=memberBudget(recallRanker('退款'),'退款',false)
    const notes=[{text:whole.slice(0,480)},{text:'金额'.repeat(240)}]
    const delivery={text:whole}
    const links={team:'项目'.repeat(200),excerpts:[delivery]}
    const bodies=new Map([[notes[0],'a'],[delivery,duplicate?'a':'b']])
    const confirmed=[]
    for(const n of notes)budget.offer(n,'knowledge',false,text=>confirmed.push(text))
    budget.offer(delivery,'delivery',false,text=>confirmed.push(text))
    budget.apply(links,bodies)
    assert.equal(budget.stats().deferred,Number(!duplicate))
    assert.equal(confirmed.filter(Boolean).length,duplicate?3:2)
    assert.equal(mergeExcerpts(notes,links,bodies),Number(duplicate))
    if(duplicate)assert.equal(notes[0].同文,'节选1')
    else assert.ok(notes[0].text&&notes[1].deferred)
    assert.equal(delivery.text,whole)
  }
})
