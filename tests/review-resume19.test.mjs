import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,record,timeout,completed,worker} from './checkpoint-fixture19.mjs'
import {host} from './checkpoint-host19.mjs'
import {latestDelivery,resumeReceipt,completedReceipt} from '../plugin/resume-runtime.js'
const interrupted={kind:'interrupted'}
for(const n of [0,1,3])for(const reason of [completed,timeout,interrupted])for(const tools of [[],['read']]){
 test('read-only receipt '+JSON.stringify({n,reason:reason.kind,tools}),async t=>{
  const f=fixture()
  const source=record([],{reason,tools})
  const tail=source.splice(-3)
  const h=await host(t,{sessionId:'side',seedEvents:source,settings:{modelPolicies:[{
    provider:worker.provider,model:worker.model,thresholdRatio:0.8,headroomTokens:8192,maxTokens:4096,retainTokens:4096
  }]}})
  for(let i=0;i<n;i++){
   if(i)h.chunks()
   assert.ok(await h.compact())
  }
  for(const e of tail)h.session.append(e.type,e.data,{surfaceOp:e.surfaceOp})
  f.events.push(...h.session.snapshotEvents())
  const expected=f.events.filter(e=>e.type==='user/message'&&e.data.source?.kind==='compact-checkpoint')
  assert.equal(expected.length,n)
  const match=!!latestDelivery(f.session,f.events,'first')
  const proof=!!(reason===completed?completedReceipt:resumeReceipt)(f.session,f.events,'first',worker,{recover:true})
  let runtime=null
  if(!tools.length){
    try{runtime=(await f.request('first',{recover:true})).text}
    catch(e){runtime=e.resume?.reason||e.message}
  }
  assert.equal(f.prompts.length+f.followups.length,0)
  assert.ok(match)
  assert.ok(proof)
  if(!tools.length)assert.equal(runtime,reason===completed?'final answer':reason===timeout?'TIMEOUT':'INTERRUPTED')
 })
}

test('a replacement must be tied to the intact host transaction and original read-only events',async t=>{
 const source=record([],{reason:completed,tools:['read']})
 const tail=source.splice(-3)
 const h=await host(t,{sessionId:'side',seedEvents:source,settings:{modelPolicies:[{
   provider:worker.provider,model:worker.model,thresholdRatio:0.8,headroomTokens:8192,maxTokens:4096,retainTokens:4096
 }]}})
 for(let i=0;i<3;i++){if(i)h.chunks();assert.ok(await h.compact())}
 for(const e of tail)h.session.append(e.type,e.data,{surfaceOp:e.surfaceOp})
 const all=h.session.snapshotEvents()
 const at=all.findLastIndex(e=>e.type==='compaction/start')
 const check=events=>completedReceipt(h.session,events,'first',worker,{recover:true})
 assert.ok(check(all))
 for(const mutate of [
  a=>a[at].data.turn++,
  a=>a[at+1].data.shadowedSeqs.pop(),
  a=>a[at+1].data.model='other',
  a=>a[at+2].sourceEventSeqs.pop(),
  a=>a[at+2].surfaceOp.startSeq++,
  a=>a[at+2].data.source.rpcId='unexpected',
  a=>a[at+3].data.error=true,
  a=>a[at+3].data.compactionId='wrong',
  a=>a.find(e=>e.type==='tool/call').data.name='write',
  a=>a.splice(at+1,1)
 ]){
  const events=structuredClone(all)
  mutate(events)
  assert.equal(check(events),undefined)
 }
})
