import {fixture} from './dispatch-fixture.mjs'
import {listActivity} from '../plugin/session-activity.js'
import {archiveInbox} from '../plugin/inbox-archive.js'
import assert from 'node:assert/strict'
import test from 'node:test'

test('archive + 10000 old turns: cold burst and warm polls share just the last page',async t=>{
  const f=fixture(t)
  const job=await f.room.sessionPost('main',{text:'旧分工',target:f.a})
  await f.pending(1); await f.deliver(job,new Error('failed'))
  const info=await f.room.sessionInfo('main'),anchor='r:'+job.run
  await archiveInbox(f.room.group,{session:'main',bindingId:info.bindingId,team:info.team,op:'archive',anchor,...info.inboxArchive[anchor]})
  const before=Date.now()-500000
  for(let i=0;i<10000;i++){
    f.log('turn/start')
    f.log('user/message',{id:'qa-'+i,source:{kind:'user'},role:'user',content:[{type:'text',text:'测试问题'}]})
    f.log('assistant/message',{message:{id:'ans-'+i,content:[{type:'text',text:'已回答'}]}})
    f.log('turn/end',{reason:{kind:'completed'}})
  }
  for(const e of f.events)e.time=before+e.seq
  f.user('new','新问题')
  await f.end('已完成')
  const events=f.events.slice()
  await f.restart({dormant:true})
  let reads=0,open=0,dispose=0
  f.ctx.sessionQuery.observeSession=async id=>{
     open++
     return {header:f.main.session.header,cursor:events.length-1,data:{readEvents:(a,b)=>{
       assert.equal(b,events.length);assert.equal(b-a,512)
       reads++;return events.slice(a,b)
     }},[Symbol.dispose](){dispose++}}
  }
  const full=t.mock.method(f.room,'sessionInfo')
  const check=async()=>{
    const d=await listActivity(f.room,['main'],true)
    assert.equal(d.entries[0].state,'done')
    assert.equal(d.entries[0].items[0].name,'负责人')
  }
  const t0=performance.now()
  await Promise.all(Array.from({length:128},check))
  const cold=performance.now()-t0
  const warm=[]
  for(let i=0;i<500;i++){const s=performance.now();await check();warm.push(performance.now()-s)}
  assert.equal(full.mock.callCount(),0); assert.equal(reads,1);assert.equal(open,1)
  assert.equal(open,dispose)
  assert.equal(f.restores.length,0);assert.equal(f.calls.length,1)
  console.log({cold128:Math.round(cold),warm500P95:warm.sort((a,b)=>a-b)[474].toFixed(2),reads,events:events.length,projections:full.mock.callCount(),open,dispose})
})
