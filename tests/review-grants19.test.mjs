import test from 'node:test'
import assert from 'node:assert/strict'
import {setup} from './grant-setup19.mjs'
import {host} from './compaction-host.mjs'
import {checkpoint} from '../plugin/compaction-context.js'

for(const scope of ['member','all'])test('grant, checkpoints, new branches, restart, revoke '+scope,async t=>{
 const {a,b,f,status,jobs}=await setup(t)
 const first=a.ask()
 assert.equal(first.manual,true)
 first.stage(scope)()
 await first.finish()
 const h=await host(t)
 const check=async (p,q,revoked=false)=>{
  const list=[p.ask(),q.ask(),p.ask('bash'),q.ask('pwsh','workspace-write')]
  const observed=list.map(e=>e.manual)
  await Promise.all(list.map(e=>e.finish()))
  assert.deepEqual(observed,[revoked,revoked||scope==='member',true,true])
  return observed
 }
 for(let i=0;i<4;i++){
  if(i)h.chunks()
  assert.ok(await h.compact())
  const cp=h.session.snapshotEvents().findLast(checkpoint)
  a.push(cp.type,cp.data,true,cp.surfaceOp)
  b.push(cp.type,cp.data,true,cp.surfaceOp)
  await check(a,b)
 }
 assert.equal(status().entries.length,1)
 for(const job of jobs)await f.deliver(job,'处理完毕')
 await f.end('已处理')
 await f.restart()
 const s=await setup(t,f)
 console.log('GRANTS',scope,s.status().entries.length,await check(s.a,s.b))
 s.revoke(s.status().entries[0])
 console.log('REVOKED',scope,await check(s.a,s.b,true))
 assert.equal(s.status().entries.length,0)
})
