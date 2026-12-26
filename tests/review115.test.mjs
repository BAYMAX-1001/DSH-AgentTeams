import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'
import {sampleRequest,sampleAction,reviewSamples,segments} from '../plugin/review-stats.js'
import {anonymousReview} from '../plugin/project-review.js'
import {sampleUi115,timings115,timer115} from '../frontend/manager/timings.mjs'
import manifest from '../plugin/package.json' with {type:'json'}

test('owner samples survive duplicate events and restarts, keep scopes separate and never persist request bodies',async t=>{
  const f=fixture(t)
  f.user('A','为什么私密订单缺失？')
  const m=f.events.at(-1).data,r=f.room.workspace.route('main')
  const control={session:'main',team:f.team,bindingId:r.bindingId,action:'confirmDelivery',anchor:'u:A'}
  sampleRequest(f.room,f.main.session,m)
  sampleAction(f.db,control)
  sampleRequest(f.room,f.main.session,m)
  sampleRequest(f.room,f.main.session,{id:'receipt',source:{kind:'agentteams-group-result'}})
  sampleRequest(f.room,{id:'main',header:{origin:'side'}},{...m,id:'worker'})
  for(const patch of [{bindingId:'old'},{session:'other'},{anchor:'u:B'},{team:'other'},{action:'open'}])
    sampleAction(f.db,{...control,...patch})
  await f.end('完成')
  await f.restart()
  const saved=f.db.all('SELECT * FROM group_review_baseline')
  assert.equal(saved.length,1)
  assert.doesNotMatch(JSON.stringify(saved),/私密订单/)
  const rows=[{key:'u:A'},{key:'u:B'}]
  reviewSamples(f.db,{...control,sessionId:'main',group:[
    {key:'u:A',mine:true,text:'为什么私密订单缺失？'},{key:'u:B',mine:true,text:'排查订单；跟进库存'}]},rows)
  assert.deepEqual(rows[0],{key:'u:A',category:'question',size:'single',actions:1,release:manifest.version})
  assert.deepEqual(rows[1],{key:'u:B',category:'investigate',size:'multiple'})
  const actual=await f.room.sessionInfo('main',undefined,'work')
  assert.equal(actual.review59.rows.find(r=>r.key==='u:A').actions,1)
})

test('same category, version, size and route form a comparison segment with explicit unknown usage and action coverage',()=>{
  const base={state:'done',kind:'leader',release:'0.115.0',size:'single',category:'document',actions:1,partial:false,tokens:20,fee:3}
  const rows=Array.from({length:20},(_,i)=>({...base,elapsedMs:i+1,firstMs:i,reworked:i===7}))
  const other=[{...base,release:'0.116.0'},{...base,kind:'dispatch'},{...base,category:'change'},
    {...base,size:'multiple'},{...base,actions:null,release:null,fee:null}]
  const [one,...others]=segments(rows.concat(other),false)
  assert.equal(others.length,5)
  assert.deepEqual(one.elapsed,{n:20,median:10.5,p95:19})
  assert.deepEqual(one.first,{n:20,median:9.5,p95:18})
  assert.equal(one.actions,20)
  assert.equal(one.reworked,1)
  assert.equal(one.meanFee,3)
  assert.equal(others.at(-1).actions,null)
  assert.equal(others.at(-1).meanFee,null)
  assert.equal(segments(rows,true)[0].meanTokens,null)
  const anon=anonymousReview({orphanCalls:0,orphanRuns:0,rows:[{...base,release:'private',size:'private',category:'private',key:'secret'}]},true)
  assert.doesNotMatch(JSON.stringify(anon),/private|secret/)
  assert.equal(anon.segments[0].actions,null)
})

test('successful navigation timers are one-shot and bounded per session, team, binding and operation',()=>{
  const s={session:'s',bindingId:'b',team:'t'}
  for(let i=0;i<=128;i++)sampleUi115(s,'qa',i)
  sampleUi115(s,'qa',-1)
  sampleUi115(s,'bad',40)
  assert.deepEqual(timings115({...s,sessionId:'s'}),{qa:{n:128,median:64.5,p95:122}})
  for(const p of [{session:'z'},{team:'z'},{bindingId:'z'}])assert.deepEqual(timings115({...s,...p}),{})
  const finish=timer115(s,'jump')
  finish()
  finish()
  assert.equal(timings115(s).jump.n,1)
  for(let k=0;k<32;k++)sampleUi115({...s,session:'z'+k},'plan',5)
  assert.deepEqual(timings115(s),{})
})
