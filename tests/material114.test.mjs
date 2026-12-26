import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync,unlinkSync} from 'node:fs'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {fixture} from './dispatch-fixture.mjs'
import {materialVersions,WorkflowStage} from '../plugin/workflow-stage.js'
import {sourceFile,sourceEntry,traceSources,sourceRepos} from '../plugin/project-references.js'
import {repositoryBinding} from '../plugin/repository-binding.js'

const task=(id,member,after=[],kind='general')=>({id,task:'核对 '+id,member,after,kind})
const tasks=[task('dev','甲',[],'develop'),task('test','乙',['dev'],'verify'),task('release','甲',['test']),task('other','乙')]
const read=(node,status='current',material='doc')=>({node,read:true,status,name:'需求.md',material,version:status==='changed'?'v1':'v2',current:'v2'})

test('version evidence distinguishes unrelated files, independent verification and provided snippets',()=>{
  const list=(items,partial=false)=>materialVersions(tasks,{items,partial}).sources
  assert.deepEqual(list([read('dev'),read('test')])[0].aligned,['test'])
  assert.deepEqual(list([read('dev'),read('test','current','other')]).map(x=>x.aligned),[[],[]])
  assert.deepEqual(list([{...read('test'),producer:'dev'}])[0].aligned,['test'])
  assert.deepEqual(list([{...read('test'),producer:'dev',provided:true,read:false}])[0].aligned,[])
  assert.deepEqual(list([read('dev'),read('test')],true)[0].aligned,undefined)
  const same=tasks.map(t=>({...t,member:'甲'}))
  assert.deepEqual(materialVersions(same,{items:[read('dev'),read('test')]}).sources[0].aligned,[])
  const change=list([read('dev','changed'),read('test'),{...read('other','changed'),provided:true,read:false}])[0]
  assert.deepEqual(change.direct,['dev'])
  assert.deepEqual(change.downstream,['test','release'])
  assert.equal(change.aligned,undefined)
})

test('a pinned older parent and a superseded branch never inherit a new attempt’s drift',()=>{
  const rows=[{node:'dev',run:'first',current:0},{node:'dev',run:'second',current:1},{node:'test',run:'verify',current:1}]
  const flow={runs:()=>rows,replay:{inputs:run=>({parents:run==='verify'?['first']:[]})}}
  const {tasks:actual,assignments}=WorkflowStage.prototype.dependencies.call({flow},
    {tasks:[...tasks,{id:'old',after:['dev'],supersededBy:'second'}]})
  assert.equal(assignments.has('first'),false)
  assert.deepEqual(materialVersions(actual,{items:[read('dev','changed')]}).affected,['dev'])
})

async function scenario(t,stepwise=false){
  const f=fixture(t),g=f.room.group,root=g.current('main')
  const scope={session:'main',team:f.team,bindingId:root.bindingId}
  const plan=()=>g.workflow.list('main',f.team)[0]
  const act=(op,args)=>g.workflow.act({...scope,op,confirmed:true,...args})
  const path=join(f.path,'src'),name='RefundDesign.md',file=join(path,name)
  mkdirSync(path)
  const {revision}=await repositoryBinding(f.room,{...scope,op:'status'})
  await repositoryBinding(f.room,{...scope,op:'save',confirmed:true,scope:'session',revision,path})
  writeFileSync(file,'草案正文甲')
  const draft=await act('draft',{goal:'订单核对',tasks:tasks.map(t=>({...t,member:t.member==='甲'?f.a:f.b,kind:'general'}))})
  await act('confirm',{...draft,stepwise})
  await f.pending(stepwise?1:2)
  f.ctx.permissionPresets={current:()=>'danger-full-access'}
  const inspect=()=>act('materialImpact',{id:plan().id,version:plan().version})
  const record=(node,{provided=false,read=true}={})=>{
    const row=plan().tasks.find(t=>t.id===node)
    const actor=f.db.snapshot(f.team).agents.find(a=>a.id===row.member)
    const trace=traceSources(g,root,actor,{anchor:plan().anchor,run:row.run,automatic:provided})
    const repo=sourceRepos(f.room,root,trace.selection).find(repo=>repo.role==='current')
    assert.ok(repo)
    const entry=sourceEntry(repo,name,sourceFile(repo.path,name).stamp)
    return trace.record(entry,read?'草案正文甲':undefined)
  }
  return {f,plan,act,file,inspect,record,scope}
}

test('owner-only check reads scoped run versions without dispatching, merging parallel work or exposing withdrawn data',async t=>{
  const {f,plan,act,file,inspect,record}=await scenario(t)
  record('other',{read:false})
  assert.equal((await inspect()).sources.length,0)
  record('dev')
  record('other',{provided:true})
  const before=await inspect()
  assert.equal(before.sources.length,1)
  assert.equal(before.sources[0].uses.length,2)
  assert.deepEqual(before.affected,[])
  assert.doesNotMatch(JSON.stringify(before),/草案正文甲/)
  const prior=plan()
  writeFileSync(file,'修订后草案正文乙')
  const change=await inspect()
  assert.equal(change.sources[0].status,'changed')
  assert.deepEqual(change.affected,['dev','test','release'])
  assert.deepEqual(change.sources[0].downstream,['test','release'])
  assert.deepEqual(plan(),prior)
  await assert.rejects(act('materialImpact',{id:prior.id,version:prior.version-1}))
  await assert.rejects(act('materialImpact',{id:prior.id,version:prior.version,session:'other'}))
  unlinkSync(file)
  const hidden=await inspect()
  assert.deepEqual(hidden.affected,['dev','test','release'])
  assert.doesNotMatch(JSON.stringify(hidden),/RefundDesign|草案正文甲/)
  assert.ok(hidden.sources.every(x=>x.status==='unavailable'&&x.uses.every(u=>!u.version&&!u.read)))
  assert.equal(f.calls.length,2)
  await f.deliver(plan().tasks.find(t=>t.id==='other'),'独立任务完成')
  await f.deliver(plan().tasks.find(t=>t.id==='dev'),'已核对订单')
  // A withdrawn read is no longer a valid basis for automatic dispatch.
  assert.equal(f.calls.length,2)
  const next=plan().tasks.find(t=>t.id==='test')
  assert.equal(next.run,undefined)
  assert.match(next.reason,/已读资料已不可用/)
  const blocked=await inspect()
  assert.equal(blocked.reviews[0].unavailable,true)
  assert.doesNotMatch(JSON.stringify(blocked),/RefundDesign|草案正文甲/)
})

test('manual review names only downstream tasks and keeps the original sign-off gate',async t=>{
  const {f,plan,record,file,act,inspect}=await scenario(t,true)
  record('dev')
  await f.deliver(plan().tasks[0],'订单已核对')
  const current=async()=>(await f.room.sessionInfo('main')).workflows[0].focus
  const snapshot=await current()
  const stage=(op,args)=>act(op,{id:plan().id,version:plan().version,phase:snapshot.phase,revision:snapshot.revision,stamp:snapshot.stamp,...args})
  const before=await stage('stageReport')
  writeFileSync(file,'修订后草案正文乙')
  const after=await stage('stageReport')
  assert.deepEqual(after.items.find(x=>x.node==='dev'&&x.read).downstream,['test','release'])
  assert.deepEqual((await inspect()).affected,['dev','test','release'])
  await assert.rejects(stage('acceptStep',{materialStamp:before.stamp}),/资料版本/)
  assert.equal((await current()).accepted,false)
  assert.equal(f.calls.length,1)
})

test('a handoff binds the published attachment and detects missing or altered bytes even on the same message',async t=>{
  const {f,plan,inspect}=await scenario(t)
  const dev=plan().tasks.find(t=>t.id==='dev')
  const dir=join(f.db.base,'workspaces','teams',f.team,dev.thread,'deliverables')
  mkdirSync(dir,{recursive:true})
  writeFileSync(join(dir,'scope.md'),'逐行校验订单明细')
  await f.deliver(plan().tasks.find(t=>t.id==='other'),'已完成独立任务')
  await f.deliver(dev,'交付文件 deliverables/scope.md')
  await f.pending(3)
  const before=await inspect()
  const handoff=before.sources.find(s=>s.name==='scope.md')
  assert.equal(handoff?.producer,'dev')
  assert.equal(handoff.ordinal,1)
  assert.equal(handoff.uses[0].node,'test')
  assert.equal(handoff.uses[0].provided,true)
  assert.equal(handoff.uses[0].read,false)
  assert.deepEqual(handoff.aligned,[])
  const file=f.db.get('SELECT digest FROM group_media WHERE run=? AND name=?',dev.run,'scope.md')
  assert.equal(handoff.uses[0].version,file.digest.slice(0,10))
  assert.ok(!JSON.stringify(before).includes(file.digest))
  f.db.sql('UPDATE group_media_data SET data=zeroblob(length(data)) WHERE session=? AND digest=?','main',file.digest)
  const after=await inspect()
  assert.ok(after.sources.some(s=>s.status==='unavailable'))
  assert.doesNotMatch(JSON.stringify(after),/scope\.md|逐行校验/)
})

test('the version panel loads only on expansion, discards late results and shows affected duties on a fresh read',async()=>{
  const src=readFileSync(new URL('../frontend/workflow/plan.js',import.meta.url),'utf8')
  const h=(type,props,...children)=>({type,props,children})
  const calls=[],request={current:0}
  let state
  const panel=runInNewContext(src+'\nPlanMaterialVersions',{
    h,box:(cls,...children)=>h('div',{cls},...children),span:(cls,text)=>text,btn:label=>label,
    useState:()=>[state,value=>{state=value}],useRef:()=>request,
    api:(name,query)=>{
      const {promise,resolve}=Promise.withResolvers()
      calls.push({name,query,resolve})
      return promise
    }
  })
  const render=()=>panel({sid:'main',data:{bindingId:'home',team:'team'},w:{id:'plan',version:2,tasks},who:String})
  const toggle=open=>render().props.onToggle({currentTarget:{open}})
  render()
  assert.equal(calls.length,0)
  toggle(true)
  assert.equal(calls[0].name,'groupWorkflow')
  assert.equal(calls[0].query.op,'materialImpact')
  toggle(false)
  calls[0].resolve({sources:[],affected:[]})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(state,null)
  toggle(true)
  calls[1].resolve(materialVersions(tasks,{items:[read('dev','changed')]}))
  await new Promise(resolve=>setImmediate(resolve))
  assert.match(JSON.stringify(render()),/核对的下游分工 · test、release/)
  assert.doesNotMatch(JSON.stringify(render()),/other/)
})
