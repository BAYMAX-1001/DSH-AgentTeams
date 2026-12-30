import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'

const file='src/orders.txt',base='first=old\nmiddle=old\nlast=old\n'
const first=base.replace('first=old','first=new')
const current=first.replace('middle=old','middle=new')
const last=text=>text.replace('last=old','last=new')
async function edit(f,member,field,count){
  const job=await f.room.sessionPost('main',{text:'@'+member+' 必须修改 '+file+' 的'+field,writeScopes:[file]})
  await f.pending(count)
  const actor=f.agent(job)
  await f.ok(actor,'read')
  await f.ok(actor,'edit',{old_string:field+'=old',new_string:field+'=new'})
  return job
}
async function finish(f,job){
  assert.equal((await f.deliver(job,'已修改')).status,'done')
  await f.end('已修改')
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_readers').n,1)
}

for(const lost of [false,true])for(const nested of [false,true])
test('17 changing the repository root preserves earlier edits, lost='+lost+', nested='+nested,hostOptions,async t=>{
  const f=await mergeHost(t,{base,file})
  await f.ok(f.main,'read')
  await finish(f,await edit(f,'甲','first',1))
  await f.restart()
  assert.equal(f.text(),first)
  await f.ok(f.main,'read')
  if(lost){
    const result=f.hooks['tools/result']
    f.hooks['tools/result']=(exec,value)=>result(exec,exec.name==='edit'&&!value.isError?{}:value)
  }
  const second=await edit(f,'乙','middle',2)
  if(!lost)await finish(f,second)
  await f.restart()
  assert.equal(f.db.detail(second.thread).status,lost?'interrupted':'done')
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_checks').n,lost?1:0)
  assert.equal(f.text(),current)

  // The same absolute target is reachable under a different read slot.
  const route=f.room.group.current('main')
  f.db.tx(()=>saveBinding(f.room,route,{path:nested?join(f.repo,'src'):f.path,confirmed:true,
    scope:'session',locationVersion:locations(f.room,route).locationVersion}))
  await f.ok(f.main,'read')
  const stale=await f.run(f.main,'write',{content:last(base)})
  assert.equal(stale.isError,true)
  assert.equal(f.text(),current)
  await f.ok(f.main,'read')
  const fresh=await f.run(f.main,'write',{content:last(current)})
  assert.equal(fresh.isError,lost)
  assert.equal(f.text(),lost?current:last(current))
  assert.equal(f.calls.length,2)
})

test('17 a partial read under a nested binding cannot retire an interrupted edit',hostOptions,async t=>{
  const f=await mergeHost(t,{base,file})
  await f.ok(f.main,'read')
  const result=f.hooks['tools/result']
  f.hooks['tools/result']=(exec,value)=>result(exec,exec.name==='edit'&&!value.isError?{}:value)
  const job=await edit(f,'甲','first',1)
  await f.restart()
  assert.equal(f.db.detail(job.thread).status,'interrupted')
  const route=f.room.group.current('main')
  f.db.tx(()=>saveBinding(f.room,route,{path:join(f.repo,'src'),confirmed:true,scope:'session',
    locationVersion:locations(f.room,route).locationVersion}))
  await f.ok(f.main,'read',{limit:1})
  const rollback=await f.run(f.main,'edit',{old_string:'first=new',new_string:'first=old'})
  assert.equal(rollback.isError,true)
  assert.equal(f.text(),first)
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_checks').n,1)
  assert.equal(f.db.detail(job.thread).status,'interrupted')
  assert.equal(f.calls.length,1)
})
