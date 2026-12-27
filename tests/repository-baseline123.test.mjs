import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,writeFileSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {fixture,item} from './dispatch-fixture.mjs'
import {repositoryBinding} from '../plugin/repository-binding.js'

async function setup(t,approval=false){
  const f=fixture(t,{approval})
  const root=join(f.path,'repo')
  mkdirSync(join(root,'src'),{recursive:true})
  const git=(...args)=>execFileSync('git',['-c','user.name=test','-c','user.email=test@example.invalid',
    '-c','commit.gpgSign=false','-c','core.autocrlf=false',...args],{cwd:root,windowsHide:true,encoding:'utf8'}).trim()
  const commit=(name='orders',text='a')=>{
    writeFileSync(join(root,'src',name+'.js'),text)
    git('add','.')
    git('commit','-qm','update')
    return git('rev-parse','HEAD')
  }
  git('init','-q')
  const first=commit()
  const bindingId=f.room.group.current('main').bindingId
  const scope={session:'main',team:f.team,bindingId}
  const value=await repositoryBinding(f.room,{op:'status',...scope})
  await repositoryBinding(f.room,{op:'save',scope:'session',...scope,revision:value.revision,confirmed:true,path:realpathSync.native(root)})
  f.user('A','只读检查 src/orders.js')
  return {f,commit,first,scope,git}
}
const send=f=>f.send([item('只读检查 src/orders.js')]).then(([r])=>r)
test('unrelated Git changes permit delivery and keep the original pinned revision',async t=>{
  const {f,first,commit,git}=await setup(t)
  const job=await send(f)
  await f.pending(1)
  await f.end('已安排')
  const next=commit('other')
  const d=await f.deliver(job,'读取完成')
  assert.equal(d.status,'done')
  const p=(await f.room.sessionInfo('main')).projects.find(p=>p.run===job.run)
  assert.deepEqual(p.baseline,[{commit:first.slice(0,10),files:1}])
  assert.equal(git('rev-parse','HEAD'),next)
})
for(const point of ['plan','result','final'])test('reject relevant commit drift at '+point,async t=>{
  const {f,commit,git}=await setup(t,point!=='result')
  const job=await send(f)
  if(point!=='result')await f.wait(job)
  if(point==='final')f.flow.approve(job.thread,job.run,'plan',true)
  if(point!=='plan')await f.pending(1)
  if(point==='final')await f.deliver(job,'只读检查已完成')
  await f.end('已安排')
  const next=commit('orders','b')
  assert.throws(()=>f.room.group.baseline.verify(job.run,job.run),/基线/)
  if(point!=='result')f.flow.approve(job.thread,job.run,point,true)
  const d=point==='result'?await f.deliver(job,'旧版通过'):await f.wait(job)
  assert.notEqual(d.status,'done')
  assert.equal(f.calls.length,point==='plan'?0:1)
  assert.equal(git('rev-parse','HEAD'),next)
})
test('a draft records its base before confirmation and blocks only the changed independent node',async t=>{
  const {f,commit,scope}=await setup(t)
  const plan=await f.call('group_plan',{op:'draft',draftOnly:true,goal:'检查代码',tasks:[
    {id:'one',member:'甲',task:'只读检查 src/orders.js'},
    {id:'two',member:'乙',task:'只读检查 src/util.js'}
  ]})
  await f.end('草案已准备')
  commit('orders','new')
  await f.room.group.workflow.act({...scope,...plan,op:'confirm',confirmed:true})
  await f.pending(1)
  const w=(await f.room.sessionInfo('main')).workflows[0]
  assert.match(w.tasks[0].reason,/基线/)
  assert.ok(!w.tasks[0].run)
  assert.ok(w.tasks[1].run)
  await f.deliver(w.tasks[1],'检查完成')
})

test('a changed dependency also invalidates a downstream result that was already running',async t=>{
  const {f,commit,scope}=await setup(t)
  const plan=await f.call('group_plan',{op:'draft',goal:'复核订单',tasks:[
    {id:'start',member:'甲',task:'只读检查 src/orders.js'},
    {id:'end',member:'乙',task:'汇总检查结论',after:['start']}
  ]})
  await f.end('分两步核对')
  if(plan.state==='draft')await f.room.group.workflow.act({...scope,...plan,op:'confirm',confirmed:true})
  await f.pending(1)
  const info=async()=> (await f.room.sessionInfo('main')).workflows[0].tasks
  await f.deliver((await info())[0],'第一步核对完毕。')
  await f.pending(2)
  const second=(await info())[1]
  commit('orders','new')
  const record=await f.deliver(second,'原结论仍有效')
  assert.notEqual(record.status,'done')
  assert.equal(f.calls.length,2)
})

test('a first explicit code read pins a previously unscoped run and follows that path only',async t=>{
  const {f,commit,first}=await setup(t)
  const [job]=await f.send([item('请核实数据')])
  await f.pending(1)
  const group=f.room.group,base=group.baseline
  const r=group.current('main')
  const {traceSources,sourceEntry}=await import('../plugin/project-references.js')
  const repo=base.repos('main',r.bindingId)[0]
  const trace=traceSources(group,r,{id:f.a},{run:job.run,anchor:'u:A'})
  assert.equal(base.summary(job.run),undefined)
  trace.record(sourceEntry(repo,'src/orders.js','original'),'a','阅读',{row:{},total:1})
  assert.equal(base.summary(job.run)?.[0].commit,first.slice(0,10))
  commit('other','changed')
  base.validate(job.run)
  commit('orders','changed')
  assert.throws(()=>base.validate(job.run),/基线/)
  await f.deliver(job,'已核对数据。')
})
