import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'

const file='src/orders.txt'
function contents(size){
  const row='x'.repeat(1023)+'\n'
  return size<1024?'x\n'.repeat(size/2):row.repeat(Math.floor(size/1024))+row.slice(0,size%1024)
}
async function setup(t,size,nativeReadLimits=false){
  const f=await mergeHost(t,{file,base:contents(size),nativeReadLimits})
  const jobs=await f.send(['甲','乙'].map(member=>({member,task:'只读核对订单'})))
  await f.pending(2)
  const actors=jobs.map(f.agent)
  const run=f.hooks['tools/execute'],gate=Promise.withResolvers(),started=[]
  const small=join(f.repo,'notes.txt')
  writeFileSync(small,'note\n'.repeat(8))
  let calls=0
  const waits=new Map()
  const submitted=n=>{
    if(calls>=n)return
    const ready=Promise.withResolvers()
    waits.set(n,ready.resolve)
    return ready.promise
  }
  f.hooks['tools/execute']=(exec,next)=>{
    const result=run(exec,async()=>{
      const {offset,file_path}=exec.arguments
      const notes=file_path===small
      started.push((notes?'notes':'orders')+offset)
      if(!notes)await gate.promise
      return next()
    })
    waits.get(++calls)?.()
    return result
  }
  t.after(()=>gate.resolve())
  const read=(offset,notes=false,signal)=>f.run(actors[offset%2],'read',
    {file_path:notes?small:f.pathname,offset,limit:1},signal)
  return {f,actors,read,started,small,submitted,release:gate.resolve}
}

for(const [bytes,parallel] of [[96,16],[255576,16],[265816,15]])
test('160 shared reads bound bytes and parallelism at '+bytes+' bytes',hostOptions,async t=>{
  const {read,started,submitted,release}=await setup(t,bytes)
  const cancel=new AbortController()
  const pending=Array.from({length:24},(_,i)=>read(i+1,false,i===19?cancel.signal:undefined))
  try{
    await submitted(24)
    assert.equal(started.length,parallel)
    assert.ok(parallel*bytes<=4*1024*1024)
    cancel.abort()
  }finally{release()}
  const results=await Promise.all(pending)
  assert.deepEqual(started,Array.from({length:24},(_,i)=>'orders'+(i+1)).filter(k=>k!=='orders20'))
  for(const [i,r] of results.entries()){
    assert.equal(r.isError,i===19)
    if(!r.isError)assert.equal(r.meta.lines[0].number,i+1)
  }
  assert.equal((await read(1)).isError,false)
})

test('160 spare capacity helps short reads without starving an earlier large read',hostOptions,async t=>{
  const {read,started,submitted,release}=await setup(t,800*1024)
  const large=Array.from({length:6},(_,i)=>read(i+1))
  await submitted(6)
  const cancel=new AbortController()
  const short=Array.from({length:6},(_,i)=>read(i+1,true,i===4?cancel.signal:undefined))
  try{
    await submitted(12)
    assert.deepEqual(started.slice(5),['notes1','notes2','notes3','notes4'])
    cancel.abort()
    for(const r of await Promise.all(short.slice(0,4)))assert.equal(r.isError,false)
    assert.equal(started.length,9)
  }finally{release()}
  const results=await Promise.all([...large,...short])
  assert.deepEqual(started.slice(9),['orders6','notes6'])
  assert.deepEqual(results.map(r=>r.isError),results.map((_,i)=>i===10))
})

test('160 queued short reads cannot dispatch after the file grows',hostOptions,async t=>{
  const {read,started,submitted,small,release}=await setup(t,96)
  const first=Array.from({length:16},(_,i)=>read(i+1))
  await submitted(16)
  const queued=read(1,true)
  await submitted(17)
  writeFileSync(small,contents(800*1024))
  release()
  assert.equal((await queued).isError,true)
  await Promise.all(first)
  assert.equal(started.length,16)
  assert.equal((await read(1,true)).isError,false)
})

test('160 native small pages reuse identical text without sharing row evidence',hostOptions,async t=>{
  const {f,actors,submitted,release}=await setup(t,255576,true)
  const present=f.hooks['tools/post-execute']
  let shared=0
  f.hooks['tools/post-execute']=async(exec,result,next)=>{
    const answer=await present(exec,result,next)
    if(answer.content){
      assert.deepEqual(answer.content,result.content)
      assert.notEqual(answer.content[0],result.content[0])
      shared++
    }
    return answer
  }
  const pending=Array.from({length:20},(_,i)=>f.ok(actors[i%2],'read',{offset:1}))
  await submitted(20)
  release()
  const results=await Promise.all(pending)
  assert.ok(shared>0)
  assert.equal(new Set(results.map(r=>r.meta.lines)).size,results.length)
  assert.ok(results.every(r=>r.meta.lines.length>0&&r.meta.lines.length<r.meta.totalLines))
  const before=shared
  await f.ok(actors[0],'read',{offset:1})
  assert.equal(shared,before)
})
