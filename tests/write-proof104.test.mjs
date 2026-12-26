import assert from 'node:assert/strict'
import test from 'node:test'
import {linkSync,mkdirSync,readFileSync,symlinkSync,unlinkSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture} from './dispatch-fixture.mjs'
import {agentPresetId} from '../plugin/presets.js'
import {fileVeto} from '../plugin/policy.js'
import {writeCheckpoint} from '../plugin/write-proof.js'

const zero={changed:0,unchanged:0,unconfirmed:0,verified:false,checked:0,drifted:0}
async function team(t){
  const f=fixture(t)
  const job=await f.room.sessionPost('main',{target:f.a,text:'补充说明'})
  await f.pending(1)
  const {task,member,request,branch,signal}=f.calls[0]
  const root=join(f.db.base,'workspaces','teams',task.snap.id,task.id)
  mkdirSync(root,{recursive:true})
  const events=[{type:'user/message',data:{source:{kind:'user',rpcId:request}}}]
  const session={id:branch,header:{id:branch,cwd:root,origin:'side',parentSession:'main',agentPreset:agentPresetId(member.id)},snapshotEvents:()=>events}
  f.ctx.workingDirectory={get:()=>root}
  function start(name,file_path,extra={}){
    const args={file_path,content:'private-input'}
    const exec={name,arguments:args,agent:{session},signal,...extra}
    const denial=f.hooks.guard(exec)
    if(denial)return {denial}
    events.push({type:'tool/call',data:{name,arguments:JSON.stringify(args)}})
    return {finish:(failed=false)=>f.hooks['tools/result'](exec,{isError:failed,text:'private-output'}),
      incomplete:()=>f.hooks['tools/result'](exec,{})}
  }
  return {f,job,root,events,start,status:(review=false)=>writeCheckpoint(f.db,job.run,review?{root,events,guard:fileVeto,...review}:undefined)}
}

test('write and edit only retain successful fingerprints, and recheck verifies each final target once',async t=>{
  const {f,job,root,events,start,status}=await team(t)
  const file='PRIVATE-FILENAME.md',path=join(root,file)
  assert.deepEqual(status(),zero)
  const first=start('write',file)
  assert.equal(first.denial,undefined)
  assert.equal(status().unconfirmed,1)
  writeFileSync(path,'private-content')
  first.finish()
  assert.deepEqual(status(),{...zero,changed:1})
  const second=start('edit',file)
  writeFileSync(path,'private-content-modified')
  second.finish()
  const third=start('write',file)
  writeFileSync(path,'private-content-modified')
  third.finish()
  const totals={...zero,changed:2,unchanged:1}
  assert.deepEqual(status(),totals)
  assert.deepEqual(status(true),{...totals,verified:true,checked:1})
  for(const review of [{events:events.slice(1)},{events:events.slice(0,-1)},{root:f.path},{guard:()=>true},
    {events:events.map(e=>e.type==='tool/call'?{...e,data:{...e.data,arguments:'{'}}:e)}]){
    assert.deepEqual(status(review),totals)
  }
  assert.deepEqual(writeCheckpoint(f.db,'other',{root,events,guard:fileVeto}),zero)
  const ledger=f.db.all('SELECT * FROM workspace_write_proofs JOIN workspace_tool_events ON event=id')
  assert.equal(ledger.length,3)
  assert.doesNotMatch(JSON.stringify([ledger,status(true)]),/private-|workspaces/i)
  for(const item of ledger){
    assert.equal(item.path,'')
    assert.match(item.target,/^[0-9a-f]{64}$/)
    assert.match(item.result,/^[0-9a-f]{64}$/)
  }
  writeFileSync(path,'changed after completion')
  assert.deepEqual(status(true),{...totals,checked:1,drifted:1})
  assert.equal(readFileSync(path,'utf8'),'changed after completion')
  unlinkSync(path)
  assert.deepEqual(status(true),{...totals,checked:1,drifted:1})
  await f.deliver(job,'已交付')
})

test('denied and remote calls, missing receipts, oversized files, unsafe links and stale paths never produce verification',async t=>{
  const {f,job,root,start,status}=await team(t)
  const other=join(f.path,'unrelated'),outside=join(other,'outside.txt')
  mkdirSync(other)
  writeFileSync(outside,'private-existing')
  const via=join(root,'alias')
  try{symlinkSync(other,via,process.platform==='win32'?'junction':'dir')}catch(e){
    if(e.code!=='EPERM')throw e
    t.diagnostic('Filesystem denied directory links. Exercising the hard-link and out-of-root guards.')
  }
  linkSync(outside,join(root,'hardlink.txt'))
  writeFileSync(join(root,'too-big'),Buffer.alloc(2*1024*1024+1))
  const testFiles=['alias/outside.txt','hardlink.txt','too-big',outside,'.env','missing']
  let n=0
  for(const file of testFiles){
    const call=start('write',file)
    if(call.finish){call.finish();n++}
  }
  const remote=start('edit','hardlink.txt',{host:'remote'})
  if(remote.finish){remote.finish();n++}
  const fail=start('write','failed')
  writeFileSync(join(root,'failed'),'private-existing')
  fail.finish(true)
  start('write','interrupted')
  const incomplete=start('write','ambiguous')
  writeFileSync(join(root,'ambiguous'),'private-existing')
  incomplete.incomplete()
  const racing=start('write','racing')
  linkSync(outside,join(root,'racing'))
  racing.finish()
  const denied=start('write','denied',{signal:AbortSignal.abort()})
  assert.ok(denied.denial)
  assert.deepEqual(status(true),{...zero,unconfirmed:n+4})
  assert.equal(f.db.get('SELECT count(*) n FROM workspace_write_proofs').n,0)
  assert.equal(readFileSync(outside,'utf8'),'private-existing')
  await f.deliver(job,'任务结束')
})

test('a profile losing read permission never gains inspection permission from write',async t=>{
  const {f,job,root,start,status}=await team(t)
  const file='output.md'
  const first=start('write',file)
  writeFileSync(join(root,file),'first')
  const profile=f.db.profiles().find(p=>p.id===f.a)
  f.db.save({...profile,policy:'custom',tools:['write']},f.models)
  first.finish()
  const second=start('write',file)
  assert.equal(second.denial,undefined)
  writeFileSync(join(root,file),'second')
  second.finish()
  assert.deepEqual(status(true),{...zero,unconfirmed:2})
  assert.equal(f.db.get('SELECT count(*) n FROM workspace_write_proofs').n,0)
  await f.deliver(job,'任务结束')
})

test('the per-run proof limit preserves totals and only uses current snapshots for complete evidence',async t=>{
  const {f,job,root,start,status}=await team(t)
  const file='memo.md'
  for(let i=0;i<33;i++){
    const call=start('write',file)
    writeFileSync(join(root,file),'revision '+i)
    call.finish()
  }
  assert.equal(f.db.get('SELECT count(*) n FROM workspace_write_proofs').n,32)
  assert.deepEqual(status(true),{...zero,changed:32,unconfirmed:1})
  await f.deliver(job,'已更新')
})

test('an interrupted chain or a link substituted after writing is never counted as verified',async t=>{
  const {f,job,root,start,status}=await team(t)
  const file='memo.md',path=join(root,file)
  const one=start('write',file)
  writeFileSync(path,'first')
  one.finish()
  const second=join(root,'other.md')
  linkSync(path,second)
  assert.deepEqual(status(true),{...zero,changed:1})
  unlinkSync(second)
  writeFileSync(path,'external')
  const edit=start('edit',file)
  writeFileSync(path,'second')
  edit.finish()
  assert.deepEqual(status(true),{...zero,changed:2})
  await f.deliver(job,'任务结束')
})
