import {test} from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'
import {deliveryAction,deliveryHistory,deliveryView} from '../plugin/main-delivery.js'

function fake(t){
  const f=fixture(t),bindingId=f.room.workspace.route('main').bindingId
  const push=(id,source='user',target='next-turn')=>{
    f.log('agent/inbox/spliced',{target,start:0,inserted:[{source:{kind:source},role:'user',id,
      content:[{type:'text',text:'draft-'+id},{type:'image',attachment:{name:'hidden.png'}}]}]})
  }
  const take=(target='next-turn',outcome)=>f.log('agent/inbox/spliced',{target,start:0,removedCount:1,inserted:[],outcome})
  const begin=turn=>f.log('turn/start',{turn})
  const end=(turn,kind='blocked')=>f.log('turn/end',{turn,reason:{kind}})
  const blocked=(id,turn)=>{push(id);begin(turn);take();end(turn)}
  const ok=(id,turn,kind='completed')=>{
    push(id);begin(turn);take();f.log('step/start',{turn,step:1})
    f.log('user/message',{id,content:[{type:'text',text:'draft-'+id}],source:{kind:'user'}});end(turn,kind)
  }
  const status=()=>deliveryView(f.db,'main',bindingId,f.events)
  const act=(op,key,patch)=>deliveryAction(f.room.group,{session:'main',bindingId,team:f.team,op,key,...patch})
  return {...f,push,take,begin,end,blocked,ok,status,act}
}
test('two blocked inputs survive a later successful message, restart and dismissal without storing the text',async t=>{
  const f=fake(t)
  f.blocked('one',1);f.blocked('two',2);f.ok('sent',3)
  assert.equal(f.status().count,2)
  assert.doesNotMatch(JSON.stringify(f.status()),/draft-|hidden.png/)
  assert.deepEqual(f.status().items.map(x=>[x.id,x.older,x.admitted]),[['two',true,false],['one',true,false]])
  const k=f.status().items[0].key
  await f.restart()
  await assert.rejects(f.act('restore',k,{bindingId:'foreign'}))
  await assert.rejects(f.act('restore',k,{team:'different'}))
  const {text,files}=await f.act('restore',k)
  assert.equal(text,'draft-two')
  assert.equal(files,1)
  assert.equal(f.notices.length,0)
  await f.act('dismiss',k)
  await f.restart()
  await assert.rejects(f.act('restore',k))
  assert.equal(f.status().count,1)
  assert.equal(f.status().items[0].id,'one')
})
test('ordinary DSH restart seed markers retain this session’s blocked drafts only',async t=>{
  const f=fake(t)
  f.blocked('parent',1)
  f.log('session/end-seed',{inherited:true})
  f.log('session/end-seed',{})
  f.blocked('original',2)
  f.ok('sent',3)
  f.log('session/end-seed',{})
  f.log('session/end-seed',{})
  const {items}=f.status()
  assert.equal(items.length,1)
  assert.equal(items[0].id,'original')
  assert.equal((await f.act('restore',items[0].key)).text,'draft-original')
  assert.equal(f.notices.length,0)
})
test('never offer a committed, pending, cancelled, inherited or internal input for resubmission',async t=>{
  const f=fake(t)
  f.blocked('inherited',1)
  f.log('session/end-seed',{inherited:true})
  f.push('receipt','agentteams-group-result');f.begin(1);f.take();f.end(1)
  f.push('cancel');f.begin(2);f.take('next-turn','canceled');f.end(2)
  f.push('requeue');f.begin(3);f.take();f.push('requeue');f.end(3,'interrupted')
  f.begin(4);f.take();f.end(4)
  f.push('requeue')
  assert.deepEqual(deliveryHistory(f.events),[])
  f.take('next-turn','canceled')
  f.ok('ran',5,'error')
  const item=f.status().items[0]
  assert.equal(item.admitted,true)
  await assert.rejects(f.act('restore',item.key))
  assert.equal(f.status().count,1)
})
test('steering denied during a running task only recovers the new unadmitted input',t=>{
  const f=fake(t)
  f.begin(1);f.log('step/start',{turn:1,step:1})
  f.log('user/message',{source:{kind:'user'},id:'first',content:[{type:'text',text:'do it'}]})
  f.push('next','user','next-step');f.take('next-step');f.end(1)
  assert.deepEqual(f.status().items.map(r=>[r.id,r.admitted]),[['next',false],['first',true]])
})
test('a partial claim, ordinary cancellation or unknown outcome never replays work',t=>{
  const f=fake(t)
  f.push('a');f.begin(1);f.take();f.log('step/start',{step:1,turn:1});f.end(1)
  f.ok('b',2,'aborted')
  f.push('c');f.begin(3);f.take();f.end(3,'error')
  assert.equal(f.status(),undefined)
})
