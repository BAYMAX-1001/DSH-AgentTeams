import test from 'node:test'
import assert from 'node:assert/strict'
import {appendFileSync,linkSync,mkdirSync,truncateSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {setImmediate as tick} from 'node:timers/promises'
import {fixture} from './dispatch-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {LargeInspection,withInspection} from '../plugin/group-writer-inspect.js'
import {planContinuations144,continueAction144} from '../frontend/composer/continue-plan.mjs'

const names=['主表.md','副表.md'],MiB=1024*1024
async function interrupted(t,same,sizes){
  const f=fixture(t),repo=join(f.path,'repo')
  mkdirSync(repo)
  const paths=names.map(name=>join(repo,name))
  sizes.forEach((size,i)=>{
    if(size==null)return
    writeFileSync(paths[i],'private body')
    truncateSync(paths[i],size*MiB)
  })
  for(const sid of ['main','other']){
    const route=f.room.group.current(sid)
    f.db.tx(()=>saveBinding(f.room,route,{path:repo,confirmed:true,scope:'session',
      locationVersion:locations(f.room,route).locationVersion}))
  }
  const task='修改 '+names.join(' 和 ')
  const old=await f.room.sessionPost(same?'main':'other',{text:'@甲 '+task,writeScopes:names})
  await f.pending(1)
  const {request,branch}=f.db.get('SELECT request,branch FROM group_deliveries WHERE run=?',old.run)
  for(let i=0;i<5;i++)f.db.sql("INSERT INTO workspace_tool_events(run,agent,slot,request,path,name,state,started,ended) VALUES(?,?,'legacy',?,'','pwsh','running',?,NULL)",
    old.run,f.a,request,Date.now()-10)
  await f.restart()
  const wf=f.room.group.workflow
  const act=(body,signal)=>wf.act({session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,
    confirmed:true,...body},null,signal)
  const draft=await act({op:'draft',goal:'更新报表',tasks:[{id:'Both',task,member:f.b,writeScopes:names}]})
  await act({...draft,op:'confirm',stepwise:false})
  const choice=planContinuations144(await f.room.sessionInfo('main')).find(x=>x.w.id===draft.id)
  const check={...continueAction144(choice).body,fileRecovery:true}
  const {fileBlock:b}=await act(check)
  assert.equal(b.code,'operation')
  assert.equal(b.canInspect,true)
  assert.deepEqual(b.paths,names)
  const inspect={...check,fileInspect:b.inspectToken}
  const state=started=>{
    assert.equal(f.db.get('SELECT count(*) n FROM group_writer_releases').n,started?2:0)
    assert.equal(f.db.get('SELECT count(*) n FROM group_writer_retired').n,0)
    assert.equal(f.db.detail(old.thread).status,'interrupted')
    assert.equal(wf.runs(draft.id).length,started?1:0)
    assert.equal(f.calls.filter(c=>c.task.run===old.run).length,1)
    assert.equal(f.calls.length,started?2:1)
  }
  return {f,old,paths,branch,act,inspect,state}
}

for(const sizes of [[7,6],[13,0],[13,1],[16,16]])for(const same of [true,false])
test('interrupted multi-file step streams outside the transaction '+[sizes,same],async t=>{
  const {f,act,inspect,state}=await interrupted(t,same,sizes)
  const scan=LargeInspection.prototype.scanFile,seen=[]
  let active=0,peak=0
  t.mock.method(LargeInspection.prototype,'scanFile',async function(file,buffer,check){
    seen.push({name:file.name,buffer,transaction:f.db.db.isTransaction})
    peak=Math.max(peak,++active)
    try{return await scan.call(this,file,buffer,check)}
    finally{active--}
  })
  const {fileReview:r}=await act(inspect)
  const [source]=r.sources
  assert.equal(source.uncertainCount,5)
  assert.deepEqual(source.checked,names)
  assert.deepEqual(source.versions.map(v=>v.size),sizes.map(size=>size*MiB))
  assert.ok(!JSON.stringify(r).includes('private body'))
  state(false)
  const approval={...inspect,fileApproval:r.token}
  const results=await Promise.allSettled(Array.from({length:4},()=>act(approval)))
  assert.ok(results.some(r=>r.status==='fulfilled'))
  await f.pending(2)
  state(true)
  assert.equal(peak,1)
  assert.deepEqual(seen.map(s=>s.name),[...names,...names])
  assert.ok(seen.every(s=>!s.transaction&&s.buffer.length<=64*1024))
  assert.equal(seen[0].buffer,seen[1].buffer)
  assert.equal(seen[2].buffer,seen[3].buffer)
})

for(const mode of ['changed','appeared','linked','cancelled','revoked','active','receipt'])
test('no partial release if batch changes during approval '+mode,async t=>{
  const {f,old,paths,branch,act,inspect,state}=await interrupted(t,false,[13,mode==='appeared'?null:1])
  const {fileReview:r}=await act(inspect)
  assert.deepEqual(r.sources[0].missing,mode==='appeared'?[names[1]]:[])
  const controller=new AbortController(),scan=LargeInspection.prototype.scanFile
  const seen=[]
  t.mock.method(LargeInspection.prototype,'scanFile',async function(file,...args){
    seen.push(file.name)
    const hash=await scan.call(this,file,...args)
    if(seen.length===1){
      if(mode==='changed')appendFileSync(paths[0],'!')
      if(mode==='appeared')writeFileSync(paths[1],'new')
      if(mode==='linked')linkSync(paths[1],paths[1]+'.link')
      if(mode==='cancelled')controller.abort()
      if(mode==='revoked')f.db.sql("UPDATE conversation_routes SET state='archived' WHERE session='other'")
      if(mode==='active')f.ctx.agents.set(branch,{status:'running'})
      if(mode==='receipt')f.db.sql("UPDATE workspace_tool_events SET state='done',ended=started+1 WHERE run=?",old.run)
    }
    return hash
  })
  const submit=()=>act({...inspect,fileApproval:r.token},controller.signal)
  if(mode==='cancelled')await assert.rejects(submit,{name:'AbortError'})
  else if(mode==='linked')await assert.rejects(submit,/文件无法安全读取/)
  else{
    const {fileBlock:b,fileReview:next}=await submit()
    if(mode==='receipt'){
      assert.ok(next.token&&next.token!==r.token)
      assert.equal(next.inspectToken,undefined)
    }else if(mode==='active'||mode==='revoked')assert.equal(b.code,mode==='active'?'active':'access')
    else{
      assert.equal(b.canInspect,true)
      assert.notEqual(b.inspectToken,r.inspectToken)
    }
  }
  assert.deepEqual(seen,['cancelled','appeared'].includes(mode)?[names[0]]:names)
  state(false)
})

test('four concurrent inspections admit a duplicate click but no fifth batch',async t=>{
  const started=[]
  t.mock.method(LargeInspection.prototype,'scan',async function(){
    started.push(this.token)
    await tick()
    return new Map()
  })
  const run=token=>withInspection(reading=>{
    if(!reading)throw new LargeInspection(token,'',[])
    return reading.token
  })
  const requests=['a','b','c','d','a'].map(run)
  await assert.rejects(()=>run('e'),/正在核对其他大文件/)
  assert.deepEqual(started,['a','b','c','d'])
  assert.deepEqual(await Promise.all(requests),['a','b','c','d','a'])
  assert.equal(await run('e'),'e')
})
