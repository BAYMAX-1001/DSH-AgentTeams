import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture} from './dispatch-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {planContinuations144,continueAction144} from '../frontend/composer/continue-plan.mjs'

const alpha='src/alpha.js',beta='src/beta.js'
function setup(t){
  const f=fixture(t,{extras:['丙','丁']})
  const repo=join(f.path,'repo')
  mkdirSync(join(repo,'src'),{recursive:true})
  for(const file of [alpha,beta])writeFileSync(join(repo,file),file)
  for(const sid of ['main','other']){
    const r=f.room.group.current(sid)
    f.db.tx(()=>saveBinding(f.room,r,{path:repo,confirmed:true,scope:'session',locationVersion:locations(f.room,r).locationVersion}))
  }
  const owner=(name,file,sid='other')=>f.room.sessionPost(sid,{text:'@'+name+' 修改 '+file})
  const wf=f.room.group.workflow
  const act=(op,body,sid='main')=>wf.act({...body,op,session:sid,team:f.team,
    bindingId:f.room.workspace.route(sid).bindingId,confirmed:true})
  const start=async(tasks,sid='main')=>{
    const draft=await act('draft',{goal:'并行处理文件',tasks},sid)
    const plan=await act('confirm',{...draft,stepwise:false},sid)
    const runs=()=>wf.runs(plan.id)
    return {plan,runs,nodes:()=>runs().map(r=>r.node),run:node=>runs().find(r=>r.node===node)}
  }
  const member=name=>f.db.snapshot(f.team).agents.find(a=>a.name===name).id
  return {f,wf,owner,act,start,member}
}

for(const reverse of [false,true])test('mixed declared, inferred and read-only nodes wake independently, reverse='+reverse,async t=>{
  const {f,wf,owner,start,member}=setup(t)
  const a=await owner('甲',alpha),b=await owner('乙',beta)
  await f.pending(2)
  const {plan,run,nodes}=await start([
    {id:'A',task:'修改 '+alpha,member:f.a},
    {id:'B',task:'补充分支数据',writeScopes:[beta],member:f.b},
    {id:'C',task:'调整另一部分',writeScopes:[alpha],member:member('丙')},
    {id:'D',task:'只读检查 '+alpha,member:member('丁')},
    {id:'E',task:'合并结果',after:['A','B','C','D'],member:f.a}])
  await f.pending(3)
  assert.deepEqual(nodes(),['D'])
  assert.equal(wf.writerWaiters.get(plan.id).size,3)
  await f.deliver(run('D'),'只读检查完成')
  await f.deliver(reverse?b:a,'首次写入完成')
  await f.pending(4)
  assert.deepEqual(nodes(),['D',reverse?'B':'A'])
  await f.deliver(reverse?a:b,'另一个文件已完成')
  await f.pending(5)
  assert.deepEqual(nodes().slice(1).sort(),['A','B'])
  await f.deliver(run('B'),'补充分支已完成')
  assert.equal(run('C'),undefined)
  await f.deliver(run('A'),'修改完成')
  await f.pending(6)
  assert.ok(run('C'))
  await f.deliver(run('C'),'补充完成')
  await f.pending(7)
  assert.equal(nodes().at(-1),'E')
  assert.equal(new Set(nodes()).size,5)
  assert.equal(wf.writerWaiters.size,0)
})

test('revised file scope replaces the old wait and invalidates its continuation before either writer exits',async t=>{
  const {f,owner,act,start}=setup(t)
  const a=await owner('甲',alpha),b=await owner('乙',beta)
  await f.pending(2)
  const {plan,nodes}=await start([{id:'A',task:'更新任务文件',member:f.a,writeScopes:[alpha]}])
  const stale=continueAction144(planContinuations144(await f.room.sessionInfo('main')).find(x=>x.w.id===plan.id)).body
  f.room.ctx.llm={stream:async function*(){
    yield {type:'text-delta',text:JSON.stringify({summary:'改用新文件',tasks:[
      {id:'A',task:'更新任务文件',member:'甲',writeScopes:[beta]}]})}
    yield {type:'finish',reason:{kind:'stop'}}
  }}
  const revision=await act('suggest',{...plan,feedback:'原文件不用改，改用另一文件'})
  assert.deepEqual(revision.draft[0].writeScopes,[beta])
  assert.deepEqual(revision.tasks[0].writeScopes,[beta])
  await assert.rejects(act('applyRevision',{...revision,draftOnly:false,tasks:[{...revision.tasks[0],writeScopes:[alpha]}]}))
  const {goal,token,tasks,id,version}=revision
  await act('applyRevision',JSON.parse(JSON.stringify({id,version,token,goal,tasks,draftOnly:false})))
  await assert.rejects(act(stale.op,stale))
  await f.deliver(a,'原文件已释放')
  assert.deepEqual(nodes(),[])
  await f.deliver(b,'新文件已释放')
  await f.pending(3)
  assert.deepEqual(nodes(),['A'])
})

test('omitted scopes survive a revision round trip while an explicit empty array removes the declaration',async t=>{
  const {f,wf,owner,act,start}=setup(t)
  const a=await owner('甲',alpha)
  await f.pending(1)
  const {plan,nodes}=await start([{id:'A',task:'整理内容',member:f.b,writeScopes:[alpha]}])
  let latest=plan
  for(const writeScopes of [undefined,[]]){
    f.room.ctx.llm={stream:async function*(){
      yield {type:'text-delta',text:JSON.stringify({summary:'修改分工',tasks:[
        {id:'A',task:'整理内容',member:'乙',writeScopes}]})}
      yield {type:'finish',reason:{kind:'stop'}}
    }}
    const preview=await act('suggest',{...latest,feedback:'调整待办'})
    assert.deepEqual(preview.draft[0].writeScopes,writeScopes??[alpha])
    assert.deepEqual(preview.tasks[0].writeScopes,writeScopes??[alpha])
    latest=await act('applyRevision',{...preview,draftOnly:false})
    assert.deepEqual(wf.read(plan.id).tasks[0].writeScopes,writeScopes??[alpha])
    if(!writeScopes)assert.deepEqual(nodes(),[])
  }
  await f.pending(2)
  await f.deliver(a,'文件已释放')
  assert.deepEqual(nodes(),['A'])
})

test('two sessions waiting for each other on unrelated files both resume without cross-session ticket reuse',async t=>{
  const {f,owner,start}=setup(t)
  const a=await owner('甲',alpha,'main'),b=await owner('乙',beta)
  await f.pending(2)
  const first=await start([{id:'A',task:'修改 '+beta,member:f.b}])
  const second=await start([{id:'A',task:'修改 '+alpha,member:f.a}],'other')
  assert.deepEqual(first.nodes(),[])
  assert.deepEqual(second.nodes(),[])
  await Promise.all([f.deliver(a,'文件一完成'),f.deliver(b,'文件二完成')])
  await f.pending(4)
  assert.deepEqual(first.nodes(),['A'])
  assert.deepEqual(second.nodes(),['A'])
  assert.equal(first.run('A').session,'main')
  assert.equal(second.run('A').session,'other')
  assert.equal(new Set(f.calls.map(c=>c.task.run)).size,4)
})
