import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {writeFileSync,readFileSync,renameSync,mkdirSync} from 'node:fs'
import {setImmediate as tick} from 'node:timers/promises'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {writerWaiting} from '../plugin/group-writers.js'
import {writeCheckpoint} from '../plugin/write-proof.js'

const names=[...'甲乙丙丁戊己庚辛']
const file='src/orders.txt'
const lines=names.map(name=>name+'=0')
const content=lines=>lines.join('\n')+'\n'

async function lanes(t,width=3){
  const f=await mergeHost(t,{base:content(lines),file,extras:names.slice(2,width)})
  const ids=['main','other'],ws=f.ctx.workspaceRegistry.get()
  for(let i=2;i<width;i++){
    const id='room-'+i
    const session={id,header:{...f.main.session.header,id},snapshotEvents:()=>[]}
    f.ctx.agents.set(id,{...f.main,id,session,status:'idle'})
    ws.sessionIds.push(id)
    f.room.workspace.usePreset(session,f.team)
    ids.push(id)
  }
  for(const id of ids.slice(1)){
    const route=f.room.group.current(id)
    f.db.tx(()=>saveBinding(f.room,route,{path:f.repo,confirmed:true,scope:'session',
      locationVersion:locations(f.room,route).locationVersion}))
  }
  f.start=async(i,scope=file,blocked=false)=>{
    const session=ids[i],member=f.db.profiles().find(p=>p.name===names[i]).id
    const flow=body=>f.room.group.workflow.act({session,team:f.team,
      bindingId:f.room.workspace.route(session).bindingId,confirmed:true,...body})
    const draft=await flow({op:'draft',goal:'修改并检查',tasks:[
      {id:'A',task:'修改 '+scope,member,writeScopes:[scope]},
      {id:'B',task:'检查结果',member,after:['A']} ]})
    await flow({...draft,op:'confirm',stepwise:false})
    const [job]=f.room.group.workflow.runs(draft.id)
    if(blocked){assert.equal(job,undefined);return draft}
    assert.ok(job,'plan '+i+' must start before prior owners have delivered')
    await f.pending(i+1)
    const actor=f.agent(job)
    actor.session.header.parentSession=session
    return {actor,job}
  }
  return f
}

test('a late third plan joins after 33 confirmed shared writes and loses no changes',hostOptions,async t=>{
  const f=await lanes(t)
  const {actor:a,job}=await f.start(0)
  const {actor:b}=await f.start(1)
  const expected=lines.slice()
  for(let i=1;i<=33;i++){
    await f.ok(a,'read')
    await f.ok(a,'edit',{old_string:expected[0],new_string:'甲='+i})
    expected[0]='甲='+i
    assert.equal(f.text(),content(expected))
  }
  const {actor:c}=await f.start(2)
  const actors=[a,b,c]
  await Promise.all(actors.map(actor=>f.ok(actor,'read')))
  await Promise.all(actors.map((actor,i)=>f.ok(actor,'write',{content:content(expected.with(i,names[i]+'=ok'))})))
  actors.forEach((_,i)=>expected[i]=names[i]+'=ok')
  assert.equal(f.text(),content(expected))
  assert.equal(writeCheckpoint(f.db,job.run).unconfirmed,0)
})

test('a late third plan cannot use a successful write with an actually missing receipt',hostOptions,async t=>{
  const f=await lanes(t)
  const {actor:a,job}=await f.start(0)
  await f.start(1)
  await f.ok(a,'read')
  await f.ok(a,'edit',{old_string:lines[0],new_string:'甲=ok'})
  const deleted=f.db.sql('DELETE FROM workspace_write_proofs WHERE event IN (SELECT id FROM workspace_tool_events WHERE run=?)',job.run)
  assert.equal(deleted.changes,1)
  const draft=await f.start(2,file,true)
  assert.equal(f.calls.length,2)
  assert.equal(f.room.group.workflow.runs(draft.id).length,0)
  assert.equal(f.text(),content(lines.with(0,'甲=ok')))
})

test('three simultaneous plans using directory claims detect a cycle before any file is touched',hostOptions,async t=>{
  const f=await lanes(t)
  const peers=[]
  for(let i=0;i<3;i++){
    const folder='orders'+i
    mkdirSync(join(f.repo,folder))
    writeFileSync(join(f.repo,folder,'a.txt'),'original')
    peers.push(await f.start(i,folder))
  }
  const targets=peers.map((_,i)=>join(f.repo,'orders'+((i+1)%3),'a.txt'))
  await Promise.all(peers.map(({actor},i)=>f.ok(actor,'read',{file_path:targets[i]})))
  const w=new AbortController()
  const attempt=i=>f.run(peers[i].actor,'write',{file_path:targets[i],content:'updated'},AbortSignal.any([w.signal,AbortSignal.timeout(5000)]))
  const partial=[]
  try{
    for(let i=0;i<2;i++){
      partial.push(attempt(i))
      for(let j=0;j<100&&!writerWaiting(f.db,peers[i].job.run);j++)await tick()
      assert.ok(writerWaiting(f.db,peers[i].job.run))
    }
    const blocked=await attempt(2)
    assert.match(blocked.error?.message,/相互等待/)
  }finally{
    w.abort()
    await Promise.allSettled(partial)
  }
  for(const {job} of peers)assert.equal(writerWaiting(f.db,job.run),undefined)
  for(const target of targets)assert.equal(readFileSync(target,'utf8'),'original')
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_checks').n,0)
})

test('rename then replace and external delete both reject stale attempts on a shared file',hostOptions,async t=>{
  const f=await lanes(t)
  const {actor:a,job}=await f.start(0)
  const {actor:b}=await f.start(1)
  await Promise.all([f.ok(a,'read'),f.ok(b,'read')])
  const name=join(f.repo,'src','backup.txt')
  renameSync(f.pathname,name)
  const stale=await f.run(a,'write',{content:'obsolete'})
  assert.equal(stale.isError,true)
  assert.throws(()=>f.text(),{code:'ENOENT'})
  writeFileSync(f.pathname,'new data')
  const replaced=await f.run(b,'write',{content:'overwritten'})
  assert.equal(replaced.isError,true)
  assert.equal(readFileSync(name,'utf8'),content(lines))
  assert.equal(f.text(),'new data')
  const thread=await f.deliver(job,'已经修改完成')
  assert.equal(thread.status,'blocked')
})

test('a main session writing over an active member cannot apply its stale copy after handoff',hostOptions,async t=>{
  const f=await lanes(t)
  const {actor,job}=await f.start(0)
  await Promise.all([f.ok(f.main,'read'),f.ok(actor,'read')])
  // A plan declaration alone does not block the leader. Hold the actual
  // native writer so the waiting draft is checked after a real handoff.
  const native=f.fs.writeText.bind(f.fs),held=Promise.withResolvers(),release=Promise.withResolvers()
  f.fs.writeText=async(...args)=>{held.resolve();await release.promise;return native(...args)}
  const member=f.ok(actor,'write',{content:'member'})
  await Promise.race([held.promise,member])
  const main=f.run(f.main,'write',{content:'stale'})
  try{
    for(let i=0;i<100&&!writerWaiting(f.db,'main:main');i++)await tick()
    assert.ok(writerWaiting(f.db,'main:main'))
  }finally{release.resolve()}
  await member
  await f.deliver(job,'已处理')
  const result=await main
  assert.equal(result.isError,true)
  assert.equal(f.text(),'member')
  assert.equal(writerWaiting(f.db,'main:main'),undefined)
})

test('eight plans sharing a repository apply edits and complete replacements with a byte check every round',
  {...hostOptions,timeout:240000},async t=>{
    const f=await lanes(t,8)
    const actors=[]
    for(let i=0;i<8;i++)actors.push((await f.start(i)).actor)
    const expected=lines.slice()
    const rounds=Number(process.env.LANES151_ROUNDS??2)
    assert.ok(Number.isInteger(rounds)&&rounds>0&&rounds<=128)
    for(let round=1;round<=rounds;round++){
      const signal=AbortSignal.timeout(30000)
      await Promise.all(actors.map(a=>f.ok(a,'read',{},signal)))
      const changes=actors.map((_,i)=>names[i]+'='+round)
      await Promise.all(actors.map((actor,i)=>(i+round)%2===0?
        f.ok(actor,'edit',{old_string:expected[i],new_string:changes[i]},signal):
        f.ok(actor,'write',{content:content(expected.with(i,changes[i]))},signal)))
      expected.splice(0,8,...changes)
      assert.equal(f.text(),content(expected))
      assert.equal(f.db.get('SELECT count(*) n FROM group_writer_checks').n,0)
      assert.equal(f.db.get('SELECT count(*) n FROM group_merge_conflicts').n,0)
    }
    t.diagnostic(rounds+' rounds, '+(rounds*8)+' writes across 8 active plans')
  })

for(const size of [0,1,1048577])test('rejected write at '+size+' bytes requires a witnessed correction on the same file',hostOptions,async t=>{
  const f=await lanes(t)
  const {actor,job}=await f.start(0)
  const before='x'.repeat(size)
  writeFileSync(f.pathname,before)
  const pending=()=>f.db.get('SELECT count(*) n FROM group_merge_conflicts WHERE run=?',job.run).n
  if(size>0)await f.ok(actor,'read',{limit:1})
  if(size===1)writeFileSync(f.pathname,'y')
  const rejected=await f.run(actor,'write',{content:'premature'})
  assert.equal(rejected.isError,true)
  assert.equal(pending(),1)
  const args={file_path:join(f.repo,'src','unrelated.txt'),content:'other'}
  await f.ok(actor,'write',args)
  assert.equal(pending(),1)
  await f.ok(actor,'read')
  if(size>1)await f.ok(actor,'edit',{old_string:before,new_string:'corrected'})
  else await f.ok(actor,'write',{content:'corrected'})
  assert.equal(f.text(),'corrected')
  assert.equal(pending(),0)
  assert.equal((await f.deliver(job,'已核实')).status,'done')
})

test('a refused sibling write fences the sibling and delivery, not a separate witnessed file',hostOptions,async t=>{
  const f=await lanes(t,3)
  const {actor:a,job}=await f.start(0)
  const sibling='src/review.txt',file_path=join(f.repo,sibling)
  writeFileSync(file_path,'old')
  await f.ok(a,'read')
  await f.ok(a,'edit',{old_string:lines[0],new_string:'甲=changed'})
  await f.ok(a,'read',{file_path})
  await f.ok(a,'edit',{file_path,old_string:'old',new_string:'mine'})
  await f.ok(a,'read',{file_path})
  writeFileSync(file_path,'external')
  assert.equal((await f.run(a,'write',{file_path,content:'stale'})).isError,true)
  const conflicts=()=>f.db.all('SELECT path FROM group_merge_conflicts WHERE run=?',job.run).map(r=>r.path)
  assert.deepEqual(conflicts(),[sibling])
  const {actor:b}=await f.start(1)
  await f.ok(b,'read')
  await f.ok(b,'edit',{old_string:lines[1],new_string:'乙=changed'})
  assert.equal(f.text(),content(lines.with(0,'甲=changed').with(1,'乙=changed')))
  assert.deepEqual(conflicts(),[sibling])
  await f.start(2,sibling,true)
  assert.equal((await f.deliver(job,'完成')).status,'blocked')
  assert.equal(readFileSync(file_path,'utf8'),'external')
})

for(const mode of ['edit','create'])test('witnessed '+mode+' of a >2 MiB sibling does not block a later peer on the small file',hostOptions,async t=>{
  const f=await lanes(t)
  const {actor:a,job}=await f.start(0)
  const file_path=join(f.repo,'src','oversized.txt')
  const before='header=1\n'+'x'.repeat(2*1024*1024)
  if(mode==='edit'){
    writeFileSync(file_path,before)
    await f.ok(a,'read',{file_path,limit:1})
    await f.ok(a,'edit',{file_path,old_string:'header=1',new_string:'header=2'})
  }else await f.ok(a,'write',{file_path,content:before.replace('header=1','header=2')})
  const {actor:b}=await f.start(1)
  await Promise.all([f.ok(a,'read'),f.ok(b,'read')])
  await Promise.all([f.ok(a,'edit',{old_string:lines[0],new_string:'甲=finished'}),
    f.ok(b,'edit',{old_string:lines[1],new_string:'乙=finished'})])
  assert.equal(f.text(),content(lines.with(0,'甲=finished').with(1,'乙=finished')))
  assert.equal(readFileSync(file_path,'utf8'),before.replace('header=1','header=2'))
  assert.equal(writeCheckpoint(f.db,job.run).unconfirmed,1)
  // Even when the sibling becomes small enough to merge, the original
  // unproved target itself must not be admitted under the new evidence.
  writeFileSync(file_path,'small now')
  await f.start(2,'src/oversized.txt',true)
})
