import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as settle} from 'node:timers/promises'
import {setup} from './grant-setup19.mjs'

// Keep the deadline and timer independent to simulate a blocked event loop.
function clock(t){
  let now=performance.now()
  t.mock.method(performance,'now',()=>now)
  t.mock.timers.enable({apis:['setTimeout']})
  return (ms,runTimers=true)=>{
    now+=ms
    if(runTimers)t.mock.timers.tick(ms)
  }
}

for(const scope of ['member','all'])test('owner ack 2.8s after host approval remembers only '+scope,async t=>{
  const advance=clock(t)
  const {a,b,status,f,g}=await setup(t)
  const q=a.ask(),ack=q.stage(scope),done=q.finish()
  await settle()
  advance(2800)
  await settle()
  assert.deepEqual(status().entries,[])
  const {id}=ack()
  assert.deepEqual(status().entries,[],'still waiting for approval/decided')
  await done
  assert.deepEqual(status().entries.map(e=>[e.id,e.member]),[[id,scope==='member'?f.a:null]])
  assert.deepEqual(g.list(f.room.group.current('other')).entries,[])
  const next=[a.ask(),b.ask(),a.ask('bash'),b.ask('pwsh','workspace-write')]
  assert.deepEqual(next.map(q=>q.manual),[false,scope==='member',true,true])
  await Promise.all(next.map(q=>q.finish()))
})

for(const busy of [false,true])test('ack expires at 5s with '+(busy?'a blocked':'an idle')+' event loop',async t=>{
  const advance=clock(t)
  const {a,status,g}=await setup(t)
  const q=a.ask(),ack=q.stage('all'),done=q.finish()
  await settle()
  advance(5000,!busy)
  assert.throws(ack)
  if(busy)t.mock.timers.tick(5000)
  await done
  assert.equal(g.pending.size,0)
  assert.throws(ack)
  assert.deepEqual(status().entries,[])
  const next=a.ask()
  assert.ok(next.manual)
  await next.finish('rejected')
})

test('delayed receipt stays bound to its branch, parent, choice and scope',async t=>{
  const advance=clock(t)
  const {a,b,status,f,g}=await setup(t)
  const q=a.ask(),other=b.ask()
  assert.equal(q.id,other.id)
  const params={...q.p,...q.preview(),scope:'all',confirmed:true}
  const {id}=g.change({...params,op:'remember'})
  const ack=over=>g.change({...params,id,op:'ack',...over})
  const confirm=other.stage('member')
  const done=Promise.all([q.finish(),other.finish()])
  await settle()
  advance(2800)
  const route=f.room.group.current('other')
  for(const change of [{session:'other',bindingId:route.bindingId},other.p,{id:'expired'},{scope:'member'},{confirmed:false}])
    assert.throws(()=>ack(change))
  g.change({...params,id,op:'cancel'})
  assert.throws(ack)
  confirm()
  await done
  assert.deepEqual(status().entries.map(e=>e.member),[f.b])
  assert.deepEqual(g.list(route).entries,[])
})

test('revocation interrupts overlapping waits and preserves independent choices',async t=>{
  const advance=clock(t)
  const {a,b,revoke,status,f,g}=await setup(t)
  const local=a.ask(),wide=b.ask(),other=b.ask()
  const late=[local.stage(),wide.stage('all')],confirm=other.stage()
  const first=a.ask()
  first.stage()()
  await first.finish()
  const done=Promise.all([local.finish(),wide.finish(),other.finish()])
  await settle()
  advance(2800)
  revoke(status().entries[0])
  assert.equal(g.pending.size,1)
  for(const ack of late)assert.throws(ack)
  confirm()
  await done
  assert.deepEqual(status().entries.map(e=>e.member),[f.b])
})

test('host rejection, turn end and shutdown discard a delayed owner receipt',async t=>{
  const advance=clock(t)
  const {a,b,status,g}=await setup(t)
  const denied=a.ask(),rejected=denied.stage('all')
  await denied.finish('rejected')
  const local=a.ask(),other=b.ask()
  const late=[rejected,local.stage(),other.stage('all')]
  const done=Promise.all([local.finish(),other.finish()])
  await settle()
  advance(2800)
  a.push('turn/end',{})
  assert.equal(g.pending.size,1)
  g.monitor.stop.abort()
  assert.equal(g.pending.size,0)
  for(const ack of late)assert.throws(ack)
  await done
  assert.deepEqual(status().entries,[])
})
