import assert from 'node:assert/strict'
import {existsSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import test from 'node:test'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {writerWaiting} from '../plugin/group-writers.js'
import {withPublishLock} from '../plugin/isolated-publish.js'

const base='first=old\nlast=old\n',file='src/entry.txt'
async function setup(t,opts={file,base},n=1){
  const f=await mergeHost(t,opts)
  const jobs=await f.send(['甲','乙'].slice(0,n).map((member,i)=>({
    member,task:'修改 '+opts.file+' 第 '+(i+1)+' 行',writeScopes:[opts.file]})))
  await f.pending(n)
  const actors=jobs.map(f.agent)
  await Promise.all(actors.map(a=>f.ok(a,'read')))
  const storage=join(f.db.base,'isolated-workspaces')
  const drafts=()=>existsSync(storage)?readdirSync(storage).map(d=>join(storage,d,'files',opts.file)):[]
  return {f,jobs,actors,drafts}
}

test('a stalled owner cannot lock the main conversation through an approval timeout',hostOptions,async t=>{
  const {f,actors:[member],jobs:[job]}=await setup(t)
  await f.ok(f.main,'read')
  const started=performance.now()
  const updated=base.replace('last=old','last=changed')
  await f.ok(f.main,'write',{content:updated})
  assert.ok(performance.now()-started<3000)
  assert.equal(writerWaiting(f.db,'main:main'),undefined)
  assert.equal(f.text(),updated)
  await f.ok(member,'edit',{old_string:'first=old',new_string:'first=changed'})
  assert.equal(f.text(),updated.replace('first=old','first=changed'))
  assert.equal((await f.deliver(job,'已修改')).status,'done')
})

test('parallel workspaces exist before the native write, cancelling one never destroys another',hostOptions,async t=>{
  const {f,actors:[a,b],drafts}=await setup(t,{file,base},2)
  const stop=new AbortController(),one=base.replace('first=old','first=a'),two=base.replace('last=old','last=b')
  let first,second
  const gate=Promise.withResolvers(),entered=Promise.withResolvers()
  const hold=withPublishLock([f.pathname],null,async()=>{entered.resolve();await gate.promise})
  await entered.promise
  try{
    first=f.run(a,'write',{content:one})
    second=f.run(b,'write',{content:two},stop.signal)
    for(let i=0;i<100&&drafts().length<2;i++)await sleep(10)
    assert.deepEqual(drafts().map(path=>readFileSync(path,'utf8')).sort(),[one,two].sort())
    assert.equal(f.text(),base)
    stop.abort()
    await second.catch(e=>assert.equal(e.name,'AbortError'))
    assert.deepEqual(drafts().map(path=>readFileSync(path,'utf8')),[one])
  }finally{gate.resolve();await hold}
  assert.equal((await first).isError,false)
  assert.equal(f.text(),one)
  assert.deepEqual(drafts(),[])
})

test('an invalid staged JS draft cannot reach the project and cannot be reported as delivered',hostOptions,async t=>{
  const js='const orders = 1\n'
  const {f,actors:[a],jobs:[j],drafts}=await setup(t,{file:'src/entry.js',base:js})
  const result=await f.run(a,'write',{content:'const orders = \n'})
  assert.equal(result.isError,true)
  assert.match(result.error.message,/语法无效/)
  assert.equal(f.text(),js)
  assert.deepEqual(drafts(),[])
  assert.match(f.db.get('SELECT reason FROM group_merge_conflicts WHERE run=?',j.run).reason,/语法无效/)
  assert.notEqual((await f.deliver(j,'已完成')).status,'done')
})

test('external save during lock wait never publishes stale bytes even when the byte count matches',hostOptions,async t=>{
  const {f,actors:[a],drafts}=await setup(t)
  const gate=Promise.withResolvers(),entered=Promise.withResolvers()
  const hold=withPublishLock([f.pathname],null,async()=>{entered.resolve();await gate.promise})
  await entered.promise
  const edit=f.run(a,'edit',{old_string:'first=old',new_string:'first=one'})
  const external=base.replace('last=old','last=two')
  try{
    for(let i=0;i<100&&!drafts().length;i++)await sleep(10)
    assert.equal(drafts().length,1)
    writeFileSync(f.pathname,external)
  }finally{gate.resolve();await hold}
  assert.equal((await edit).isError,true)
  assert.equal(f.text(),external)
  assert.deepEqual(drafts(),[])
})
