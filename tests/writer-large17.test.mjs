import assert from 'node:assert/strict'
import test from 'node:test'
import {createHash} from 'node:crypto'
import {appendFileSync,lstatSync,readFileSync,utimesSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {fixture} from './dispatch-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {installPolicy} from '../plugin/policy.js'
import {writeCheckpoint} from '../plugin/write-proof.js'
import {fileStamp,streamVersion} from '../plugin/stream-version.js'
import {planContinuations144,continueAction144} from '../frontend/composer/continue-plan.mjs'

const file='主表.md',other='副表.md',names=[file,other],task='必须修改 '+file+' 和 '+other
const edit={old_string:'old',new_string:'new'}
const digest=(key,body)=>createHash('sha256').update(key).update(body).digest('hex')
const target=(f,job)=>f.db.get('SELECT * FROM group_writer_targets WHERE run=? AND path=?',job.run,file)
async function change(f,actor,name){
  const file_path=join(f.repo,name)
  await f.ok(actor,'read',{file_path,limit:1})
  await f.ok(actor,'edit',{file_path,...edit})
}
async function restart(f){
  await f.restart()
  installPolicy(f.ctx,f.db,f.flow.health)
}

for(const same of [true,false])test('large required edit completes after interrupted claim review, same='+same,hostOptions,async t=>{
  const base='old\n'+('x'.repeat(2047)+'\n').repeat(13*512)
  const f=await mergeHost(t,{base,file})
  writeFileSync(join(f.repo,other),'old\n')
  const route=f.room.group.current('other')
  f.db.tx(()=>saveBinding(f.room,route,{path:f.repo,confirmed:true,scope:'session',
    locationVersion:locations(f.room,route).locationVersion}))
  const old=await f.room.sessionPost(same?'main':'other',{text:'@甲 '+task,writeScopes:names})
  await f.pending(1)
  const {request}=f.db.get('SELECT request FROM group_deliveries WHERE run=?',old.run)
  f.db.sql("INSERT INTO workspace_tool_events(run,agent,slot,request,path,name,state,started,ended) VALUES(?,?,'old',?,'','pwsh','running',?,NULL)",
    old.run,f.a,request,Date.now())
  await restart(f)
  const wf=f.room.group.workflow
  const act=body=>wf.act({session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true,...body})
  const draft=await act({op:'draft',goal:'更新报表',tasks:[{id:'Both',task,member:f.b,writeScopes:names}]})
  await act({...draft,op:'confirm',stepwise:false})
  const choice=planContinuations144(await f.room.sessionInfo('main')).find(x=>x.w.id===draft.id)
  const check={...continueAction144(choice).body,fileRecovery:true}
  const {fileBlock:block}=await act(check)
  assert.equal(block.code,'operation')
  assert.equal(block.canInspect,true)
  const inspect={...check,fileInspect:block.inspectToken}
  const {fileReview:review}=await act(inspect)
  assert.deepEqual(review.sources[0].checked,names)
  assert.equal(wf.runs(draft.id).length,0)
  await act({...inspect,fileApproval:review.token})
  await f.pending(2)
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_releases').n,2)
  assert.equal(f.db.detail(old.thread).status,'interrupted')
  const [job]=wf.runs(draft.id)
  for(const name of names)await change(f,f.agent(job),name)
  const row=target(f,job)
  assert.ok(row.event)
  assert.equal(row.large,1)
  assert.equal(row.reviewed,1)
  assert.equal(row.initial,digest(row.initialKey,base))
  assert.equal(row.result,digest(row.initialKey,base.replace('old','new')))
  assert.equal(row.stamp,fileStamp(lstatSync(f.pathname,{bigint:true})))
  assert.equal(writeCheckpoint(f.db,job.run).unconfirmed,1)
  assert.equal(readFileSync(join(f.repo,other),'utf8'),'new\n')
  assert.equal((await f.deliver(job,'已更新两项内容')).status,'done')
  await wf.wake('main')
  assert.equal(wf.read(draft.id).state,'done')
  assert.equal(f.calls.filter(c=>c.task.run===old.run).length,1)
})

for(const mode of ['retime','gap','drift','missing','undo'])test('large handoff verifies exact bytes and complete readback, '+mode,hostOptions,async t=>{
  const line=i=>i+' '+'订'.repeat(1000)
  const base='old\r\n'+Array.from({length:4399},(_,i)=>line(i)).join('\r\n')
  assert.ok(Buffer.byteLength(base)>12*1024*1024)
  const f=await mergeHost(t,{base,file})
  writeFileSync(join(f.repo,other),'old\n')
  const plan=await f.call('group_plan',{op:'draft',goal:'更新报表',tasks:[
    {id:'A',member:'甲',task,writeScopes:names},{id:'B',member:'乙',task:'汇总',after:['A']}]})
  await f.pending(1)
  const [job]=f.room.group.workflow.runs(plan.id)
  await change(f,f.agent(job),file)
  assert.equal((await f.deliver(job,'完成主表')).status,'blocked')
  const original=target(f,job)
  assert.ok(original.event)
  await restart(f)
  await f.room.group.plan.recover()
  const next=await f.act(job,'reassign',{target:f.b})
  await f.pending(2)
  const b=f.agent(next)
  if(mode==='drift')writeFileSync(f.pathname,base.replace('old','new').replace('\r\n','\n'))
  if(mode==='missing')f.db.sql('UPDATE workspace_tool_events SET ended=NULL WHERE id=?',original.event)
  if(mode==='retime'){
    const time=new Date(Date.now()-60000)
    utimesSync(f.pathname,time,time)
  }
  if(mode==='undo'){
    await f.ok(b,'read',{limit:1})
    await f.ok(b,'edit',{old_string:'new',new_string:'old'})
    assert.equal(f.text().slice(0,10),base.slice(0,10))
    assert.equal(target(f,next).initialKey,original.initialKey)
    assert.equal(target(f,next).finalDigest,digest(original.initialKey,f.text()))
    assert.equal(target(f,next).finalDigest,original.initial)
  }else{
    for(let offset=1;offset<=4400;offset+=200){
      if(mode==='gap'&&offset===201)continue
      assert.equal(target(f,next).reviewed,0)
      const page=await f.ok(b,'read',{offset,limit:200})
      assert.equal(page.meta.lines.length,200)
      for(const row of page.meta.lines)assert.equal(row.text,row.number===1?'new':line(row.number-2))
    }
    if(mode==='retime')assert.equal(target(f,next).reviewed,1)
    if(mode!=='retime')assert.equal(target(f,next).reviewed,0)
    assert.equal(target(f,next).event,original.event)
  }
  await change(f,b,other)
  const done=mode==='retime'
  assert.equal((await f.deliver(next,'核对并完成剩余内容')).status,done?'done':'blocked')
  await f.room.group.workflow.wake('main')
  if(done)await f.pending(3)
  assert.equal(f.calls.length,done?3:2)
  assert.equal(f.audit.filter(e=>e.phase==='guard'&&e.name==='edit').length,mode==='undo'?3:2)
})

for(const shrink of [false,true])test('whole-file writes keep both digests across the streaming threshold, shrink='+shrink,hostOptions,async t=>{
  const large=('z'.repeat(2047)+'\n').repeat(1200)
  const base=shrink?large:'old\n',content=shrink?'new\n':large
  const f=await mergeHost(t,{file,base})
  const [job]=await f.send([{member:'甲',task:'必须修改 '+file,writeScopes:[file]}])
  await f.pending(1)
  const actor=f.agent(job)
  for(const offset of shrink?[1,401,801]:[1])await f.ok(actor,'read',{offset,limit:400})
  await f.ok(actor,'write',{content})
  const row=target(f,job)
  assert.equal(row.initial,digest(row.initialKey,base))
  assert.equal(row.result,digest(row.initialKey,content))
  assert.equal(row.large,1)
  assert.equal(writeCheckpoint(f.db,job.run).unconfirmed,1)
  assert.equal((await f.deliver(job,'已更新主表')).status,'done')
})

for(const mode of ['unobserved','replaced','unconfirmed'])test('large staged digest needs a guarded read and a successful final event, '+mode,hostOptions,async t=>{
  const base='old\n'+'x'.repeat(13*1024*1024)
  const f=await mergeHost(t,{file,base,nativePolicy:false})
  const [job]=await f.send([{member:'甲',task:'必须修改 '+file,writeScopes:[file]}])
  await f.pending(1)
  const a=f.agent(job)
  if(mode==='unobserved')f.hooks['fs/observed']=()=>{}
  await f.ok(a,'read',{limit:1})
  const finish=f.hooks['tools/result']
  f.hooks['tools/result']=(exec,result)=>{
    if(exec.name==='edit'&&!result.isError){
      if(mode==='replaced')writeFileSync(f.pathname,'external')
      if(mode==='unconfirmed')return finish(exec,{})
    }
    return finish(exec,result)
  }
  const response=await f.run(a,'edit',edit)
  assert.equal(response.isError,mode==='unobserved')
  if(mode==='unobserved')assert.match(response.error.message,/本次未写入/)
  assert.equal(f.text().slice(0,8),mode==='unobserved'?'old\nxxxx':mode==='unconfirmed'?'new\nxxxx':'external')
  assert.equal(target(f,job).event,null)
  assert.equal((await f.deliver(job,'完成修改')).status,'blocked')
})

test('streamed proofs reject cancellation, version drift and revoked access mid-read',async t=>{
  const path=join(fixture(t).path,file)
  writeFileSync(path,'x'.repeat(1024*1024))
  for(const mode of ['cancel','drift','revoke']){
    const controller=new AbortController(),s=lstatSync(path,{bigint:true})
    let seen=0,allowed=true
    await assert.rejects(()=>streamVersion({path,size:Number(s.size),stamp:fileStamp(s)},()=>{
      if(!allowed)throw Error()
    },bytes=>{
      assert.ok(bytes.length<=65536)
      if(++seen!==1)return
      if(mode==='cancel')controller.abort()
      if(mode==='drift')appendFileSync(path,'!')
      if(mode==='revoke')allowed=false
    },{signal:controller.signal}))
    assert.ok(seen>0)
    if(mode==='cancel')assert.equal(seen,1)
  }
})
