import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'
import {actionGuard} from '../plugin/compaction-actions.js'
test('db actions growth',async t=>{
 const f=fixture(t)
 const g=actionGuard(f.db)
 const link={scope:'ws-team',agent:f.leader,owner:f.team,workspace:f.room.group.current('main')}
 f.user('q','更新库存')
 const page=()=>f.db.get('PRAGMA page_count').page_count*f.db.get('PRAGMA page_size').page_size
 const size=page()
 for(let i=0;i<20000;i++){
  const e={agent:f.main,callId:'a'+i,name:'edit',arguments:{file_path:'orders.txt',old_string:'line'+i,new_string:'new'+i}}
  assert.equal(g.check(link,e),undefined)
  g.execute(e,()=>{})
  g.finish(e,{isError:false})
 }
 assert.equal(f.db.get('SELECT count(*) n FROM compact_actions').n,20000)
 await f.end('done')
 f.hooks['session/event'](f.main.session,f.events.at(-1))
 const free=()=>f.db.get('PRAGMA freelist_count').freelist_count*f.db.get('PRAGMA page_size').page_size
 assert.ok(free()>0)
 await f.restart()
 assert.equal(f.db.get('SELECT count(*) n FROM compact_actions').n,0)
 console.log('GROW',f.db.get('SELECT count(*) n FROM compact_actions').n,page()-size,free())
})
