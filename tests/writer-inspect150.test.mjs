import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {syncBuiltinESMExports} from 'node:module'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {item} from './dispatch-fixture.mjs'
import {hostOptions,mergeHost} from './merge-host-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {completeRead,inspectReviews} from '../plugin/group-writer-inspect.js'
import {reserveWriter} from '../plugin/group-writers.js'
import {installPolicy} from '../plugin/policy.js'
import {planContinuations144,continueAction144} from '../frontend/composer/continue-plan.mjs'

const file='src/orders.js',other='src/other.txt',large=2*1024*1024+1

async function interrupted(t,orphan=false,legacy=true){
  const f=await mergeHost(t,{base:'before\n'})
  const route=f.room.group.current('other')
  f.db.tx(()=>saveBinding(f.room,route,{path:f.repo,confirmed:true,scope:'session',
    locationVersion:locations(f.room,route).locationVersion}))
  const [owner]=await f.send([item('修改 '+file+' 和 src/optional.txt')])
  await f.pending(1)
  const actor=f.agent(owner),sibling=join(f.repo,other)
  await f.ok(actor,'read')
  await f.ok(actor,'edit',{old_string:'before',new_string:'after'})
  if(orphan){
    const exec={agent:actor,name:'write',callId:'pending',signal:new AbortController().signal,
      arguments:{file_path:sibling,content:'other'}}
    assert.equal((await f.hooks['tools/pre-execute'](exec,async()=>({kind:'allow'}))).kind,'allow')
    assert.equal(f.hooks.guard(exec),undefined)
    fs.writeFileSync(sibling,'other')
  }else await f.ok(actor,'write',{file_path:sibling,content:'other'})
  if(legacy)f.db.sql('DELETE FROM workspace_write_proofs WHERE event IN (SELECT id FROM workspace_tool_events WHERE run=?)',owner.run)
  await f.restart()
  installPolicy(f.ctx,f.db,f.flow.health)
  await f.room.group.plan.recover()
  const flow=body=>f.room.group.workflow.act({session:'other',team:f.team,bindingId:f.room.workspace.route('other').bindingId,
    confirmed:true,...body})
  const draft=await flow({op:'draft',goal:'核对订单',tasks:[
    {id:'A',task:'更新订单',member:f.b,writeScopes:[file]},{id:'B',task:'复核',member:f.a,after:['A']}]})
  await flow({...draft,op:'confirm',stepwise:false})
  const check=async(fileInspect,fileApproval)=>{
    const choice=planContinuations144(await f.room.sessionInfo('other')).find(x=>x.w.id===draft.id)
    assert.equal(choice?.kind,'pending')
    return flow({...continueAction144(choice).body,fileRecovery:true,fileInspect,fileApproval})
  }
  const started=async()=>{
    await f.pending(2)
    const rows=f.room.group.workflow.runs(draft.id)
    assert.deepEqual(rows.map(r=>r.node),['A'])
    assert.equal(f.calls.filter(c=>c.task.run===owner.run).length,1)
    assert.equal(f.db.detail(owner.thread).status,'interrupted')
    assert.equal(f.db.get('SELECT count(*) n FROM group_writer_releases').n,1)
    assert.equal(f.db.get('SELECT count(*) n FROM group_writer_retired').n,0)
    const [{run}]=rows
    assert.throws(()=>f.db.tx(()=>reserveWriter(f.room,'other',run,
      {replace:run,supplement:true,observed:other,preview:true})),/并行修改|待核对/)
  }
  return {f,sibling,check,started}
}

test('a named sibling marker stays separate even for small files with a complete target proof',hostOptions,async t=>{
  const {f,sibling,check,started}=await interrupted(t,true,false)
  const {fileBlock:b}=await check()
  assert.deepEqual(b.paths,[file])
  const {fileReview:r}=await check(b.inspectToken)
  assert.deepEqual(r.sources[0].checked,[file])
  fs.appendFileSync(sibling,'changed')
  await check(r.inspectToken,r.token)
  await started()
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_checks').n,1)
})

for(const orphan of [false,true])test('oversized and missing siblings remain held, orphan = '+orphan,hostOptions,async t=>{
  const {f,sibling,check,started}=await interrupted(t,orphan)
  fs.writeFileSync(sibling,'a'.repeat(large))
  const result=await f.ok(f.main,'read',{file_path:sibling})
  assert.ok(result.meta.lines[0].text.length<large)
  const markers=()=>f.db.get('SELECT count(*) n FROM group_writer_checks').n
  assert.equal(markers(),Number(orphan))
  const {fileBlock:b}=await check()
  assert.equal(b.canInspect,true)
  assert.deepEqual(b.paths,[file])
  assert.deepEqual(b.sources[0].required,[file])
  const {fileReview:r}=await check(b.inspectToken)
  assert.deepEqual(r.paths,[file])
  assert.deepEqual(r.sources[0].checked,[file])
  assert.deepEqual(r.sources[0].missing,[])
  assert.equal(f.calls.length,1)
  fs.appendFileSync(sibling,'changed')
  await check(r.inspectToken,r.token)
  await started()
  assert.equal(markers(),Number(orphan))
})

test('an expanded sibling changes the preview, a large target needs fresh confirmation on replacement',hostOptions,async t=>{
  const {f,sibling,check,started}=await interrupted(t)
  const {fileBlock:b}=await check()
  const {fileReview:r}=await check(b.inspectToken)
  assert.ok(r.sources[0].checked.includes(other))
  fs.writeFileSync(sibling,'a'.repeat(large))
  const {fileBlock:narrow}=await check(r.inspectToken,r.token)
  assert.deepEqual(narrow.paths,[file])
  assert.notEqual(narrow.inspectToken,r.inspectToken)
  fs.writeFileSync(f.pathname,'x'.repeat(large))
  const {fileBlock:next}=await check(narrow.inspectToken)
  const {fileReview:preview}=await check(next.inspectToken)
  assert.deepEqual(preview.sources[0].checked,[file])
  fs.writeFileSync(f.pathname,'x'.repeat(large-1)+'y')
  const {fileBlock:changed}=await check(preview.inspectToken,preview.token)
  assert.notEqual(changed.inspectToken,preview.inspectToken)
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_releases').n,0)
  assert.equal(f.calls.length,1)
  const {fileReview:current}=await check(changed.inspectToken)
  await check(current.inspectToken,current.token)
  await started()
  assert.equal(f.text(),'x'.repeat(large-1)+'y')
})

function directory(t){
  const root=fs.realpathSync.native(fs.mkdtempSync(join(tmpdir(),'writer-inspect-')))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  return root
}
function review(required,targets,extra={}){
  return {row:{session:'old',run:'run',generation:1,updated:2},inspection:{identity:['old','new']},legacyTargets:true,
    files:targets.map(path=>({path})),stamp:'ledger',source:{required,checked:[],missing:[],conflicts:[],...extra}}
}
const inspect=(root,r,inspect)=>inspectReviews('new',root,{ticket:'plan',inspect},[r])

test('count and aggregate limits can narrow to one known file, never to an unknown or denied path',t=>{
  const root=directory(t)
  const many=Array.from({length:65},(_,i)=>i+'.txt')
  for(const name of many.slice(0,7)){
    fs.writeFileSync(join(root,name),'')
    fs.truncateSync(join(root,name),2*1024*1024)
  }
  for(const names of [many,many.slice(0,7)]){
    const b=inspect(root,review(names,[many[0]]))
    assert.deepEqual(b.paths,[many[0]])
    assert.equal(b.canInspect,true)
    const all=inspect(root,review(names,names))
    assert.equal(all.canInspect,names.length>64?undefined:true)
    assert.deepEqual(all.paths,names)
    assert.equal(inspect(root,review(names,['unknown'])).code,'target')
  }
  fs.linkSync(join(root,many[0]),join(root,'alias'))
  for(const path of ['alias','.env.local','.git/config','../outside']){
    assert.equal(inspect(root,review([path,...many],[path])).canInspect,undefined)
  }
})

test('inspection streams the entire target, rejects mid-read changes and publishes only authorized metadata',t=>{
  const root=directory(t),name='one.txt',path=join(root,name)
  fs.writeFileSync(path,'a'.repeat(large))
  const request=(conflicts=[])=>review([name,'missing'],[name,'missing'],{uncertain:[{id:1}],conflicts})
  assert.equal(inspect(root,request([name])).code,'conflict')
  const b=inspect(root,request())
  assert.equal(b.code,'operation')
  const read=fs.readSync
  let total=0,max=0,mutate=false
  const mock=t.mock.method(fs,'readSync',(fd,buffer,...args)=>{
    max=Math.max(max,buffer.length)
    const n=read(fd,buffer,...args)
    total+=n
    if(mutate){mutate=false;fs.appendFileSync(path,'!')}
    return n
  })
  syncBuiltinESMExports()
  try{
    const r=request()
    assert.equal(inspect(root,r,b.inspectToken),undefined)
    assert.equal(total,large)
    assert.ok(max<=64*1024)
    assert.deepEqual(r.source.missing,['missing'])
    assert.deepEqual(r.source.versions,[{name,size:large,mtime:Number(fs.statSync(path,{bigint:true}).mtimeMs)}])
    mutate=true
    const stale=request()
    const blocked=inspect(root,stale,b.inspectToken)
    assert.equal(blocked.blocked,true)
    assert.deepEqual(stale.source.checked,[])
    assert.equal(stale.source.versions,undefined)
  }finally{mock.mock.restore();syncBuiltinESMExports()}
})

test('full readback spans split CRLF and UTF-8 boundaries, still rejects truncated and stale evidence',t=>{
  const root=directory(t),observed='target',target=join(root,observed)
  const a='a'.repeat(65535),b='b'.repeat(65534)+'🧪'+'c'.repeat(large)
  fs.writeFileSync(target,a+'\r\n'+b+'\n\nend')
  const s=fs.statSync(target,{bigint:true})
  const stamp=[target,[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join(':'),''].join('\0')
  const check=parts=>completeRead({main:true,root,target,observed,stamp},{meta:{offset:1,totalLines:parts.length,
    lines:parts.map((text,i)=>({number:i+1,text}))}})
  assert.equal(check([a,b,'','end']),true)
  assert.equal(check([a,b.slice(0,-1),'','end']),false)
  assert.equal(check([a,b,'','end?']),false)
  assert.equal(check([a,b,'']),false)
  fs.appendFileSync(target,'!')
  assert.equal(check([a,b,'','end!']),false)
})
