import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {sampleUi115,timings115} from '../frontend/manager/timings.mjs'

test('134 held write, field change and late delivery keep separate grants through restart',async t=>{
  const f=fixture(t)
  const scope={session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true}
  const info=()=>f.room.sessionInfo('main')
  const read=async()=>(await info()).workflows[0]
  const act=(op,args)=>f.room.group.workflow.act({...scope,op,...args})
  const post=async(id,text)=>{
    f.user(id,text)
    const msg=f.events.at(-1).data
    observeTeamInput(f.room.group,f.main.session,msg)
    await f.end('收到')
  }
  const plan=await act('draft',{goal:'订单导出',tasks:[
    {id:'q',phase:'A',phaseTitle:'排查',task:'核对订单导出字段',member:f.a,after:[]},
    {id:'dev',phase:'B',phaseTitle:'开发',task:'修正导出表头',member:f.b,after:['q']}
  ]})
  await act('confirm',{...plan,stepwise:true})
  await f.pending(1)
  const previous=await read()
  const version=w=>({id:w.id,version:w.version,phase:w.focus.phase,revision:w.focus.revision,stamp:w.focus.stamp})
  await post('approval','修改代码要先征得我的同意。')
  assert.ok((await info()).workControls.some(w=>w.confirmation))
  await post('change','本步骤把订单号的表头改成交易号。')
  const changed=await read()
  assert.equal(changed.focus.changes.length,1)
  assert.match(changed.focus.changes[0].note,/交易号/)
  await f.deliver(previous.tasks[0],'已核对订单号、收件人。')
  await post('generic','继续')
  await f.restart()
  const w=await read()
  assert.equal(w.focus.accepted,false)
  assert.equal(w.focus.changeImpact.find(x=>x.id==='q').state,'recheck')
  await assert.rejects(act('acceptStep',version(previous)))
  await assert.rejects(act('advanceStep',{...version(w),target:'B'}))
  assert.equal(f.calls.length,1)
  await post('release','我批准修复。')
  const unlocked=await read()
  assert.equal((await info()).workControls[0].mode,'release')
  assert.equal(unlocked.focus.accepted,false)
  assert.equal(f.calls.length,1)
  await act('acceptStep',version(unlocked))
  await post('develop','开始开发')
  await f.pending(2)
  assert.match(f.calls[1].prompt,/订单号的表头改成交易号/)
  const now=await read()
  const rows=await act('materialImpact',{...version(now),changeSeq:1})
  assert.deepEqual(rows.items.map(x=>x.node),['dev'])
  await assert.rejects(act('advanceStep',{...version(unlocked),target:'B'}))
  assert.equal(f.calls.length,2)
})

test('134 loading and remaining latency split covers successful paged jumps only',()=>{
  const scope={team:'private-team',bindingId:'private-binding',session:'private-session'}
  for(const [ms,loadMs,fallback] of [[100,76],[40,28],[30,31],[320,200,true],[41,-1]]){
    sampleUi115(scope,'jump',ms,{paged:true,loadMs,fallback,key:'private'})
  }
  sampleUi115(scope,'jump',15,{loadMs:3})
  const {jump}=timings115(scope)
  assert.equal(jump.attempts,6)
  assert.equal(jump.history.attempts,5)
  assert.equal(jump.history.n,4)
  assert.deepEqual(jump.history.loading,{n:2,median:52,p95:76})
  assert.deepEqual(jump.history.other,{n:2,median:18,p95:24})
  assert.doesNotMatch(JSON.stringify(jump),/private/)
})
