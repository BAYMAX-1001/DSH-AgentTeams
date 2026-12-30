import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'
import {actionGuard} from '../plugin/compaction-actions.js'

test('check cost with previous turns in memory, snapshot reused',async t=>{
 const f=fixture(t),g=actionGuard(f.db)
 const link={scope:'ws-team',agent:f.leader,owner:f.team,workspace:f.room.group.current('main')}
 f.user('q','更新库存')
 const cp={type:'user/message',surfaceOp:{op:'replace'},data:{source:{kind:'compact-checkpoint',compactionId:'old'}}}
 const names=['turn/start','step/start','user/message','request/header','assistant/message','step/end','turn/end']
 const previous=Array.from({length:100000},(_,seq)=>({seq,type:names[seq%7],data:{}}))
 const attempt=()=>g.check(link,{agent:f.main,callId:'x',name:'edit',arguments:{file_path:'a',old_string:'id',new_string:'v'}})
 const n=100
 for(const count of [0,30000,100000])for(const recent of [false,true]){
  const full=[...previous.slice(0,count),...(recent?[cp]:[]),...f.events]
  f.main.session.snapshotEvents=()=>full
  for(let i=0;i<25;i++)assert.equal(attempt(),undefined)
  const times=[]
  for(let j=0;j<5;j++){
   const start=performance.now()
   for(let i=0;i<n;i++)attempt()
   times.push(+(performance.now()-start).toFixed(2))
  }
  times.sort((a,b)=>a-b)
  console.log('COST',JSON.stringify({count,recent,n,times,medianMs:times[2]}))
 }
})
