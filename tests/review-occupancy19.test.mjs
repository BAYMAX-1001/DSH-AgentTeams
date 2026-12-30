import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {installPolicy} from '../plugin/policy.js'
const file='src/orders.txt',base='first=old\nmiddle=old\nlast=old\n'
const first=base.replace('first=old','first=new')
const last=t=>t.replace('last=old','last=new')
async function setup(t,cross){
 const f=await mergeHost(t,{base,file})
 const sid=cross?'other':'main'
 if(cross){
  const r=f.room.group.current(sid)
  f.db.tx(()=>saveBinding(f.room,r,{path:f.repo,confirmed:true,scope:'session',locationVersion:locations(f.room,r).locationVersion}))
 }
 const job=await f.room.sessionPost(sid,{text:'@甲 修改 '+file+' 首行',writeScopes:[file]})
 await f.pending(1)
 const actor=f.agent(job)
 actor.session.header.parentSession=sid
 await f.ok(actor,'read')
 return {f,job,actor}
}
async function restart(f){
 await f.restart()
 installPolicy(f.ctx,f.db,f.flow.health)
}
for(const cross of [false,true])for(const mode of ['full','split','empty','blank','multi','long']){
 test('re-read '+mode+' cross='+cross,hostOptions,async t=>{
  const {f,job,actor}=await setup(t,cross)
  const after=mode==='empty'?'':mode==='blank'?'\n':mode==='multi'?first+'x\n'.repeat(2350):mode==='long'?first+'a'.repeat(72000)+'\n':first
  const result=f.hooks['tools/result']
  f.hooks['tools/result']=(exec,value)=>result(exec,exec.name==='write'&&!value.isError?{}:value)
  await f.ok(actor,'write',{content:after})
  assert.equal(f.text(),after)
  await restart(f)
  assert.equal(f.db.detail(job.thread).status,'interrupted')
  const locks=()=>f.db.get('SELECT count(*) n FROM group_writer_checks').n
  const before=locks()
  const reads=[]
  const read=async args=>{
    const r=await f.run(f.main,'read',args)
    reads.push([r.isError,r.meta?.lines?.length,r.meta?.totalLines])
  }
  if(mode==='split'||mode==='multi'){
   await read({offset:1,limit:2})
   await read({offset:3,limit:1500})
   if(mode==='multi')await read({offset:1503,limit:1500})
  }else await read({})
  const remaining=locks()
  const edit=await f.run(f.main,'edit',mode==='blank'?{old_string:'\n',new_string:'b\n'}:{old_string:'last=old',new_string:'last=new'})
  assert.ok(reads.every(r=>!r[0]))
  assert.equal(before,1)
  assert.equal(remaining,cross?1:0)
  if(mode!=='empty')assert.equal(!edit.isError,!cross)
  assert.equal(f.calls.length,1)
 })
}
for(const cross of [false,true])for(const mode of ['peer','changed-after-peer','retime-after-peer','outside-stale','outside-fresh']){
 test('old draft '+mode+' cross='+cross,hostOptions,async t=>{
  const {f,job,actor}=await setup(t,cross)
  await f.ok(f.main,'read')
  if(!mode.startsWith('outside'))await f.ok(actor,'edit',{old_string:'first=old',new_string:'first=new'})
  await f.deliver(job,'首行处理结束')
  await f.end('已结束')
  await restart(f)
  if(mode!=='peer')writeFileSync(f.pathname,mode==='changed-after-peer'?first.replace('middle=old','middle=new'):first)
  const current=f.text()
  const tries=[]
  for(let i=0;i<2;i++){
   if(i)await restart(f)
   await f.ok(f.main,'read')
   const res=await f.run(f.main,'write',{content:last(mode==='outside-stale'?base:current)})
   tries.push({ok:!res.isError,error:res.error?.message?.slice(0,52),lost:f.text().startsWith('first=old'),saved:f.text()===last(current)})
   if(!res.isError)break
  }
  assert.equal(tries[0].ok,mode!=='outside-stale')
  assert.ok(tries.every(r=>!r.lost))
  if(mode==='outside-stale')assert.ok(tries.every(r=>!r.ok))
  if(mode!=='outside-stale')assert.equal(tries[0].saved,true)
 })
}
