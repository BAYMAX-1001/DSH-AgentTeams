import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'

for(const operation of ['write','edit'])for(const cross of [false,true])
test('two members refreshing the same cache value, '+operation+', cross-session='+cross,hostOptions,async t=>{
  const file='shared/cache.json',base='{"sample":0}\n'
  const f=await mergeHost(t,{file,base})
  if(cross){
    const r=f.room.group.current('other')
    f.db.tx(()=>saveBinding(f.room,r,{path:f.repo,confirmed:true,scope:'session',locationVersion:locations(f.room,r).locationVersion}))
  }
  const agents=[]
  for(const [n,member] of ['甲','乙'].entries()){
    const session=cross&&n?'other':'main'
    const job=await f.room.sessionPost(session,{text:'@'+member+' 必须修改 '+file+' 的 sample',writeScopes:[file]})
    await f.pending(n+1)
    const actor=f.agent(job)
    actor.session.header.parentSession=session
    agents.push(actor)
  }
  const [a,b]=agents
  await Promise.all(agents.map(actor=>f.ok(actor,'read')))
  const args=n=>operation==='write'?{content:base.replace('0',n)}:{old_string:'"sample":0',new_string:'"sample":'+n}
  await f.ok(a,operation,args('1'))
  const stale=await f.run(b,operation,args('2'))
  t.diagnostic(stale.error?.message||'accepted')
  assert.equal(stale.isError,true)
  assert.equal(f.text(),base.replace('0','1'))
  await f.ok(b,'read')
  assert.equal(f.db.get('SELECT COUNT(*) n FROM group_writer_checks').n,0)
})
