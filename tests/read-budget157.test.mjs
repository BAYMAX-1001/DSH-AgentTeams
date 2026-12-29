import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'

const file='src/orders.txt'
const base=('x'.repeat(1023)+'\n').repeat(800)

async function heldReads(t){
  const f=await mergeHost(t,{file,base})
  const jobs=await f.send(['甲','乙'].map(member=>({member,task:'核对清单'})))
  await f.pending(2)
  const [x,y]=jobs.map(f.agent)
  const waiting=Promise.withResolvers(),full=Promise.withResolvers()
  const started=[]
  const run=f.hooks['tools/execute']
  f.hooks['tools/execute']=(exec,next)=>run(exec,async()=>{
    if(exec.arguments.file_path===f.pathname){
      started.push(exec.arguments.offset)
      if(started.length===5)full.resolve()
      await waiting.promise
      if(exec.arguments.offset===1)throw Error('read failure')
    }
    return next()
  })
  t.after(()=>waiting.resolve())
  const read=(offset,actor=x,signal)=>f.run(actor,'read',{offset,limit:1},signal)
  const first=Array.from({length:5},(_,i)=>read(i+1))
  await full.promise
  return {f,x,y,first,read,started,release:waiting.resolve}
}

test('shared large reads stay parallel, drain FIFO and skip aborted reads without slowing small files',hostOptions,async t=>{
  const {f,x,first,read,started,release}=await heldReads(t)
  const cancel=new AbortController()
  const queued=[read(6),read(7,x,cancel.signal),read(8)]
  await tick()
  assert.equal(started.length,5)
  cancel.abort()
  const small=join(f.repo,'notes.txt')
  writeFileSync(small,'small')
  assert.equal((await f.ok(x,'read',{file_path:small})).value.lines[0].text,'small')
  release()
  const results=await Promise.all([...first,...queued])
  assert.deepEqual(started.slice(5),[6,8])
  assert.deepEqual(results.map(r=>r.isError),[true,false,false,false,false,false,true,false])
  for(const i of [2,3,4,5,6,8])assert.equal(results[i-1].value.lines[0].number,i)
})

test('a member moved to another session while queued cannot consume the old native read',hostOptions,async t=>{
  const {y,first,read,started,release}=await heldReads(t)
  const stale=read(6,y)
  await tick()
  y.session.header.parentSession='other'
  release()
  const result=await stale
  await Promise.all(first)
  assert.equal(result.isError,true)
  assert.equal(started.length,5)
  assert.equal((await read(7)).isError,false)
})

test('concurrent numbered pages share only identical text and keep separate native receipts',hostOptions,async t=>{
  const f=await mergeHost(t,{file,base})
  const jobs=await f.send(['甲','乙'].map(member=>({member,task:'核对清单'})))
  await f.pending(2)
  const agents=jobs.map(f.agent)
  const present=f.hooks['tools/post-execute']
  let reused=0
  f.hooks['tools/post-execute']=async(exec,result,next)=>{
    const answer=await present(exec,result,next)
    if(answer.content){
      assert.deepEqual(answer.content,result.content)
      assert.notEqual(answer.content[0],result.content[0])
      reused++
    }
    return answer
  }
  const results=await Promise.all(Array.from({length:15},(_,i)=>
    f.ok(agents[i%2],'read',{offset:i<10?1:201,limit:500})))
  assert.ok(reused>0)
  assert.equal(new Set(results.map(r=>r.value)).size,15)
  assert.equal(new Set(results.map(r=>r.meta.lines)).size,15)
  for(const [i,r] of results.entries()){
    const offset=i<10?1:201
    assert.equal(r.meta.offset,offset)
    assert.equal(r.value.lines[0].number,offset)
    assert.equal(r.content[0].text,results[i<10?0:10].content[0].text)
  }
  assert.notEqual(results[0].content[0].text,results[10].content[0].text)
  const before=reused
  await f.ok(agents[0],'read',{offset:201,limit:500})
  assert.equal(reused,before)
})
