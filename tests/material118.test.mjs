import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {fixture} from './dispatch-fixture.mjs'
import {sourceFile,sourceEntry,traceSources,sourceRepos} from '../plugin/project-references.js'
import {repositoryBinding} from '../plugin/repository-binding.js'

async function scenario(t,{parallel=false,approval=false}={}){
  const f=fixture(t,{approval}),root=f.room.group.current('main')
  const scope={session:'main',team:f.team,bindingId:root.bindingId}
  const flow=()=>f.room.group.workflow
  const plan=()=>flow().list('main',f.team)[0]
  const task=id=>plan().tasks.find(t=>t.id===id)
  const act=(op,args)=>flow().act({...scope,confirmed:true,op,...args})
  const path=join(f.path,'docs'),name='RefundDesign.md',file=join(path,name)
  mkdirSync(path)
  const {revision}=await repositoryBinding(f.room,{...scope,op:'status'})
  await repositoryBinding(f.room,{...scope,op:'save',confirmed:true,scope:'session',revision,path})
  const write=text=>writeFileSync(file,text)
  write('旧依据')
  const node=(id,member,after=[])=>({id,task:'核对 '+id,member,after})
  const draft=await act('draft',{goal:'订单核对',tasks:[
    node('dev',f.a),node('test',f.b,['dev']),node('release',f.a,['test']),
    ...parallel?[node('other',f.b),node('extra',f.a,['other'])]:[]
  ]})
  await act('confirm',draft)
  if(!approval)await f.pending(parallel?2:1)
  f.ctx.permissionPresets={current:()=>'danger-full-access'}
  const record=(id='dev',automatic=false)=>{
    const row=task(id),actor=f.db.snapshot(f.team).agents.find(a=>a.id===row.member)
    const trace=traceSources(f.room.group,root,actor,{anchor:plan().anchor,run:row.run,automatic})
    const repo=sourceRepos(f.room,root,trace.selection).find(repo=>repo.role==='current')
    trace.record(sourceEntry(repo,name,sourceFile(repo.path,name).stamp),readFileSync(file,'utf8'))
  }
  const move=(op,args)=>act(op,{id:plan().id,version:plan().version,...args})
  const inspect=()=>move('materialImpact')
  const decide=(op,row,extra)=>move(op,{run:row.run,materialStamp:row.stamp,includeSource:true,...extra})
  const deliver=id=>f.deliver(task(id),'已完成 '+id)
  return {f,scope,task,plan,flow,record,write,move,inspect,decide,deliver}
}

test('only the changed branch waits, keep binds the exact delivery and revision through restarts and late downstream results',async t=>{
  const {f,flow,record,write,task,move,inspect,decide,deliver}=await scenario(t,{parallel:true})
  record()
  record('other',true)
  write('新依据二')
  await deliver('dev')
  assert.equal(task('test').run,undefined)
  assert.match(task('test').reason,/dev.*资料版本/)
  await deliver('other')
  await f.pending(3)
  assert.ok(task('extra').run)
  await deliver('extra')
  const before=(await inspect()).reviews
  assert.deepEqual(before.map(r=>r.node),['dev'])
  assert.deepEqual(before[0].targets,['test','release'])
  assert.ok(before[0].stamp)
  assert.doesNotMatch(JSON.stringify(before),/旧依据|新依据二/)
  await f.restart()
  await flow().recover()
  assert.equal(task('test').run,undefined)
  const current=(await inspect()).reviews[0]
  assert.deepEqual(current,before[0])
  for(const extra of [{confirmed:false},{bindingId:'other'},{session:'other'},{version:0},{run:task('other').run},{materialStamp:'old'}])
    await assert.rejects(decide('keepMaterial',current,extra))
  write('另一版依据三')
  await assert.rejects(decide('keepMaterial',current),/资料版本/)
  await move('resumePending')
  assert.equal(f.calls.length,3)
  const review=(await inspect()).reviews[0]
  await decide('keepMaterial',review)
  await f.pending(4)
  assert.match(f.calls.at(-1).prompt,/沿用本次交付版本/)
  assert.doesNotMatch(f.calls.at(-1).prompt,/另一版依据三/)
  await assert.rejects(decide('keepMaterial',review))
  write('第四次修订')
  await deliver('test')
  assert.equal(task('release').run,undefined)
  assert.match(task('release').reason,/dev.*资料版本/)
  await assert.rejects(decide('keepMaterial',review))
  await decide('keepMaterial',(await inspect()).reviews[0])
  await f.pending(5)
  assert.ok(task('release').run)
})

test('a real newer tool read supersedes the same source on the same run, snippets do not',async t=>{
  const {f,record,write,deliver,task}=await scenario(t)
  record()
  write('二次修订')
  record()
  await deliver('dev')
  await f.pending(2)
  assert.ok(task('test').run)
  record('test')
  write('第三次修订')
  record('test',true)
  await deliver('test')
  assert.equal(task('release').run,undefined)
  assert.match(task('release').reason,/资料版本/)
})

for(const reread of [false,true])test('revision preview pins the changed source, then requires an actual new read · '+reread,async t=>{
  const {f,record,write,deliver,task,inspect,decide,move}=await scenario(t)
  record()
  write('新资料')
  const first=task('dev').run
  await deliver('dev')
  const initial=(await inspect()).reviews[0]
  const preview=await decide('previewRerun',initial)
  assert.deepEqual(preview.affected.map(t=>t.id),['dev'])
  assert.equal(preview.materialStamp,initial.stamp)
  assert.equal(f.calls.length,1)
  await assert.rejects(move('rerun',{run:first,includeSource:true,token:preview.token}))
  write('再次修改资料')
  await assert.rejects(decide('rerun',initial,{token:preview.token}))
  const current=(await inspect()).reviews[0]
  const {token}=await decide('previewRerun',current)
  await decide('rerun',current,{token})
  await f.pending(2)
  assert.notEqual(task('dev').run,first)
  assert.equal(task('dev').versions.length,2)
  assert.match(f.calls[1].prompt,/按新版调整.*重新读取.*RefundDesign/)
  assert.doesNotMatch(f.calls[1].prompt,/再次修改资料/)
  if(reread)record()
  else record('dev',true)
  await deliver('dev')
  if(reread){
    await f.pending(3)
    assert.ok(task('test').run)
    assert.deepEqual((await inspect()).reviews,[])
  }else{
    assert.equal(task('test').run,undefined)
    const issue=(await inspect()).reviews[0]
    assert.ok(issue.unread)
    await assert.rejects(decide('keepMaterial',issue))
    assert.equal(f.calls.length,2)
  }
})

test('a confirmed use of the older delivery survives restart without overriding team approval',async t=>{
  const {f,task,record,write,deliver,decide,inspect,flow}=await scenario(t,{approval:true})
  const dev=task('dev')
  await f.wait(dev)
  f.flow.approve(dev.thread,dev.run,'plan',true)
  await f.pending(1)
  record()
  write('审批期间版本变化')
  await deliver('dev')
  f.flow.approve(dev.thread,dev.run,'final',true)
  await f.wait(dev)
  await decide('keepMaterial',(await inspect()).reviews[0])
  const next=task('test')
  assert.equal((await f.wait(next)).waiting.slot,'plan')
  await f.restart()
  await flow().recover()
  assert.equal(task('test').run,next.run)
  assert.equal(f.calls.length,1)
  f.flow.approve(next.thread,next.run,'plan',true)
  await f.pending(2)
  assert.match(f.calls[1].prompt,/沿用本次交付版本/)
})

test('a missed read on a replay can be repaired while its previously completed successor is waiting',async t=>{
  const {f,task,record,write,deliver,decide,inspect}=await scenario(t)
  record()
  await deliver('dev')
  await f.pending(2)
  write('验证时版本有变化')
  await deliver('test')
  assert.equal(task('release').run,undefined)
  const revise=async()=>{
    const review=(await inspect()).reviews[0]
    const {blocked,token}=await decide('previewRerun',review)
    assert.equal(blocked,undefined)
    await decide('rerun',review,{token})
  }
  await revise()
  await f.pending(3)
  await deliver('dev')
  assert.match(task('test').reason,/尚未读取/)
  await revise()
  await f.pending(4)
  record()
  await deliver('dev')
  await f.pending(5)
  assert.ok(task('test').run)
  assert.equal(task('test').versions.length,2)
  assert.equal(task('dev').versions.length,3)
})

test('a change while a successor waits for team approval is rechecked before sending',async t=>{
  const {f,task,record,write,deliver}=await scenario(t,{approval:true})
  const approve=async(id,slot)=>{
    const t=task(id)
    assert.equal((await f.wait(t)).waiting.slot,slot)
    f.flow.approve(t.thread,t.run,slot,true)
  }
  await approve('dev','plan')
  await f.pending(1)
  record()
  await deliver('dev')
  await approve('dev','final')
  await f.wait(task('dev'))
  write('审批期间版本变化')
  await approve('test','plan')
  await f.wait(task('test'))
  assert.equal(f.calls.length,1)
  assert.equal(task('release').run,undefined)
  assert.equal(f.db.get('SELECT 1 FROM group_deliveries WHERE run=?',task('test').run),undefined)
})

test('the material panel previews before replay and submits only server-proven version keys',async()=>{
  const src=readFileSync(new URL('../frontend/workflow/plan.js',import.meta.url),'utf8')
  let state
  const calls=[]
  const panel=runInNewContext(src+'\nMaterialReview',{
    useState:()=>[state,next=>{state=next}],box:(_,...rows)=>rows,btn:(text,click)=>({text,click}),h:(_tag,_props,...rows)=>rows,
    refresh:async()=>{},api:async(name,body)=>{
      calls.push([name,body])
      return {...body,token:'preview',affected:[{run:'old',id:'dev'}]}
    }
  })
  const params={sid:'main',data:{team:'team',bindingId:'bind',canPost:true,groupDelegate:true},
    w:{id:'plan',version:4,draft:[]},review:{node:'dev',run:'old',stamp:'proof',items:[],targets:['test']},inspect(){}}
  const click=label=>panel(params).flat(Infinity).find(item=>item?.text===label).click()
  await click('按新版调整')
  assert.equal(calls[0][1].op,'previewRerun')
  await click('确认按新版重跑')
  assert.deepEqual(JSON.parse(JSON.stringify(calls[1][1])),{session:'main',bindingId:'bind',team:'team',id:'plan',version:4,
    run:'old',materialStamp:'proof',op:'rerun',includeSource:true,confirmed:true,token:'preview'})
  await click('沿用本次版本')
  assert.equal(calls.length,2)
  await click('确认沿用')
  assert.equal(calls[2][1].op,'keepMaterial')
})
