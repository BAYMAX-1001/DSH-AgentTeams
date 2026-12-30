import test from 'node:test'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import assert from 'node:assert/strict'
const file='src/orders.txt',base='first=old\nmiddle=old\nlast=old\n'
const first=base.replace('first=old','first=new')
const last=t=>t.replace('last=old','last=new')

for(const restart of [false,true])for(const fresh of [false,true]){
 test('independent '+[restart,fresh],hostOptions,async t=>{
  const f=await mergeHost(t,{base,file}),g=await mergeHost(t,{base,file})
  const r=g.room.group.current('main')
  g.db.tx(()=>saveBinding(g.room,r,{path:f.repo,confirmed:true,scope:'session',locationVersion:locations(g.room,r).locationVersion}))
  const send=async (p,member,field)=>{
    const [j]=await p.send([{member,task:'修改 '+file+' 的 '+field,writeScopes:[file]}])
    await p.pending(1)
    return p.agent(j)
  }
  const a=restart?f.main:await send(f,'甲','last')
  const b=await send(g,'乙','first')
  await f.ok(a,'read')
  await g.ok(b,'read',{file_path:f.pathname})
  await g.ok(b,'edit',{file_path:f.pathname,old_string:'first=old',new_string:'first=new'})
  assert.equal(f.text(),first)
  if(restart)await f.restart()
  const result=await f.ok(a,'read')
  assert.equal(result.meta.lines[0].text,'first=new')
  const rr=await f.run(a,'write',{content:last(fresh?first:base)})
  assert.equal(!rr.isError,fresh)
  assert.equal(f.text(),fresh?last(first):first)
 })
}
