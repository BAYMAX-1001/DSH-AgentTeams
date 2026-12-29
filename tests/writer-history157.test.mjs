import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {writerHistory} from '../plugin/writer-history.js'

const file='src/orders.txt',base='first=old\nmiddle\nlast=old\n'
const first=body=>body.replace('first=old','first=new')
const middle=body=>body.replace('middle','middle=updated')
const last=body=>body.replace('last=old','last=new')
async function pair(t,nativePolicy,original=base){
  const f=await mergeHost(t,{base:original,file,nativePolicy})
  const jobs=await f.send([{member:'甲',task:'修改 '+file+' 首行',writeScopes:[file]},
    original===base?{member:'乙',task:'修改 '+file+' 末行',writeScopes:[file]}:{member:'乙',task:'核对资料'}])
  await f.pending(2)
  const [a,b]=jobs.map(f.agent)
  return {f,jobs,a,b}
}
for(const nativePolicy of [false,true])for(const mode of ['edit','write','merge'])
test('157 successful '+mode+' cannot reset earlier peer changes '+nativePolicy,hostOptions,async t=>{
  const {f,jobs,a,b}=await pair(t,nativePolicy)
  await Promise.all([f.ok(a,'read'),f.ok(b,'read')])
  await f.ok(a,'edit',{old_string:'first=old',new_string:'first=new'})
  assert.equal((await f.deliver(jobs[0],'已更新首行')).status,'done')
  if(mode!=='merge')await f.ok(b,'read')
  if(mode==='edit')await f.ok(b,'edit',{old_string:'middle',new_string:'middle=updated'})
  else await f.ok(b,'write',{content:middle(mode==='merge'?base:first(base))})
  const combined=middle(first(base))
  assert.equal(f.text(),combined)
  await f.ok(b,'read')
  const attempt=await f.run(b,'write',{content:last(middle(base))})
  assert.equal(attempt.isError,true)
  assert.match(attempt.error.message,/edit/)
  assert.equal(f.text(),combined)
  assert.equal(f.db.get('SELECT count(*) n FROM group_merge_conflicts').n,1)
  await f.ok(b,'read')
  await f.ok(b,'write',{content:last(combined)})
  assert.equal(f.text(),last(combined))
  assert.equal(f.db.get('SELECT count(*) n FROM group_merge_conflicts').n,0)
  assert.equal((await f.deliver(jobs[1],'已完成')).status,'done')
})

for(const nativePolicy of [false,true])for(const mode of ['large','grow','shrink'])
test('157 read-to-write guards survive '+mode+' '+nativePolicy,hostOptions,async t=>{
  const pad=big=>('p'.repeat(899)+'\n').repeat(big?1300:1000)
  const original=base+pad(mode!=='grow'),updated=first(base)+pad(mode!=='shrink')
  const {f,jobs,a,b}=await pair(t,nativePolicy,original)
  const read=async actor=>{
    await f.ok(actor,'read',{offset:1,limit:800})
    await f.ok(actor,'read',{offset:801,limit:800})
  }
  await Promise.all([read(a),read(b)])
  await f.ok(a,'write',{content:updated})
  assert.equal((await f.deliver(jobs[0],'已更新')).status,'done')
  await read(b)
  const result=await f.run(b,'write',{content:last(original)})
  assert.equal(result.isError,true)
  assert.equal(f.text()===updated,true)
  await read(b)
  await f.ok(b,'write',{content:last(updated)})
  assert.equal(f.text()===last(updated),true)
  assert.equal(f.db.get('SELECT count(*) n FROM group_merge_conflicts').n,0)
})

function history(){
  const h=writerHistory(),one={},two={}
  let stamp=0
  const info=actor=>({target:'file',stamp,owner:actor===one?'one':'two',session:actor})
  const read=actor=>h.observe(info(actor),'id')
  const change=(actor,from,to,kind='write')=>{
    const p=info(actor),exec={name:kind}
    if(!h.prepare(p,'id',exec,from,to))return false
    stamp++
    h.record(p,exec,info(actor))
    return true
  }
  read(one);read(two)
  return {one,two,read,change,h,info}
}
test('157 positions survive length changes before a peer and separate edits in the same row',()=>{
  const {one,two,read,change}=history()
  assert.ok(change(one,'p\nk=old, b=1\n','p\nk=new, b=1\n'))
  read(two)
  assert.ok(change(two,'p\nk=new, b=1\n','prefix\nk=new, b=2\n'))
  read(two)
  assert.equal(change(two,'prefix\nk=new, b=2\n','prefix\nk=old, b=3\n'),false)
  assert.ok(change(two,'prefix\nk=new, b=2\n','prefix\nk=new, b=3\n'))
})
test('157 peer deletions cannot be replayed, explicit edits remain possible',()=>{
  const {one,two,read,change}=history()
  assert.ok(change(one,'abc\n','ab\n'))
  read(two)
  assert.equal(change(two,'ab\n','abc\n'),false)
  assert.ok(change(two,'ab\n','abc\n','edit'))
})
test('157 journal eviction and unknown writes never turn into stale whole-file permission',()=>{
  const {one,two,read,change,h,info}=history()
  assert.ok(change(one,undefined,undefined,'edit'))
  read(two)
  assert.equal(change(two,'after','before'),false)
  for(let i=0;i<513;i++)h.observe({...info(one),session:{},target:'other'+i},'id')
  read(two)
  assert.equal(change(two,'after','before'),false)
  assert.ok(change(two,'after','corrected','edit'))
})
