import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'

test('large native page fanout preserves independent evidence, metadata and content',hostOptions,async t=>{
  const lines=Array.from({length:420},(_,i)=>'订单'+i+'.'+'x'.repeat(1536))
  const f=await mergeHost(t,{file:'orders.txt',base:lines.join('\n')})
  const jobs=await f.send(['甲','乙'].map(member=>({member,task:'只读核对订单'})))
  await f.pending(2)
  const agents=jobs.map(f.agent)
  const execute=f.hooks['tools/execute']
  let packed=0
  f.hooks['tools/execute']=async(exec,next)=>{
    let native
    const r=await execute(exec,async()=>native=await next())
    if(native&&r!==native){
      assert.deepEqual(r.value,native.value)
      packed++
    }
    return r
  }
  const results=await Promise.all(Array.from({length:12},(_,i)=>f.ok(agents[i%2],'read',{})))
  assert.ok(packed>0,'at least one repeated large page should share immutable text')
  for(const part of ['meta','value']){
    assert.equal(new Set(results.map(r=>r[part].lines)).size,results.length)
    assert.equal(new Set(results.map(r=>r[part].lines[20])).size,results.length)
    for(const r of results)assert.deepEqual(r[part].lines.map(row=>row.text),lines)
  }
  const before=packed
  const offset=await f.ok(agents[1],'read',{offset:10})
  assert.equal(offset.meta.lines[0].text,lines[9])
  assert.equal(packed,before)
})
