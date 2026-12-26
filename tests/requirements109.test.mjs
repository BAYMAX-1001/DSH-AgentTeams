import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {prepare} from '../plugin/files.js'
import {fixture} from './dispatch-fixture.mjs'

const action=(id,member,phase='A',after=[])=>({id,member,phase,after,task:'核查 '+id,phaseTitle:'阶段 '+phase})
const update={note:'客户只需要汇总表',deliverable:'周报',condition:'金额保留两位小数'}
function scenario(t){
  const f=fixture(t)
  const scope={session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId}
  const plan=async()=>(await f.room.sessionInfo('main')).workflows[0]
  const act=(op,data={})=>f.room.group.workflow.act({...scope,op,confirmed:true,...data})
  const move=(op,{id,version,focus:{phase,revision,stamp}},data={})=>act(op,{id,version,phase,revision,stamp,...data})
  const start=async tasks=>{
    const draft=await act('draft',{goal:'核查报表',tasks})
    const active=await act('confirm',{...draft,stepwise:true})
    await f.pending(1)
    return active
  }
  return {f,plan,act,move,start}
}

test('a revision follows actual dependencies and an old decision cannot cover changed bytes on the same run',async t=>{
  const {f,plan,move,start}=scenario(t)
  await start([action('one',f.a),action('two',f.b,'B',['one']),action('three',f.b,'C',['two']),action('other',f.a,'D')])
  await f.deliver((await plan()).tasks[0],'初步核对完成')
  await move('acceptStep',await plan())
  await move('advanceStep',await plan(),{target:'B'})
  await f.pending(2)
  const file=join(prepare(f.db,f.calls[1].task),'deliverables','report.md')
  writeFileSync(file,'before')
  await f.deliver((await plan()).tasks[1],'已交付 deliverables/report.md')
  await move('backStep',await plan(),{target:'A'})
  const old=await plan()
  const runs=old.tasks.map(t=>t.run)
  await move('stageChange',old,update)
  await assert.rejects(move('stageChange',old,update))
  const w=await plan(),impact=w.focus.changeImpact
  assert.deepEqual(impact.map(t=>t.state),['recheck','recheck','pending','unaffected'])
  assert.deepEqual(w.requirements.tasks.map(t=>t.task),old.tasks.map(t=>t.task))
  assert.equal(w.requirements.changes[0].source,'user')
  assert.equal(w.requirements.changes[0].planVersion,w.version)
  const row=impact[1],keep={seq:row.seq,node:row.id,run:row.run,choice:'kept',evidence:'逐项对照原表，金额已有两位小数'}
  for(const invalid of [{confirmed:false},{seq:2},{run:runs[0]},{node:'other'},{bindingId:'other'},{evidence:' '}])
    await assert.rejects(move('stageCheck',w,{...keep,...invalid}))
  writeFileSync(file,'during')
  await assert.rejects(move('stageCheck',w,keep))
  writeFileSync(file,'before')
  await move('stageCheck',w,{...keep,choice:'adjust',evidence:'请重新核对金额精度'})
  const adjusted=await plan()
  assert.equal(adjusted.focus.changeImpact[1].state,'adjust')
  assert.equal(adjusted.focus.ready,false)
  await assert.rejects(move('acceptStep',adjusted))
  await move('stageCheck',adjusted,keep)
  await assert.rejects(move('stageCheck',adjusted,keep))
  await f.restart()
  const restored=await plan()
  assert.equal(restored.focus.changeImpact[1].state,'kept')
  assert.equal(restored.focus.changeImpact[1].evidence,keep.evidence)
  assert.equal(restored.focus.accepted,false)
  await move('acceptStep',restored)
  const accepted=await plan()
  assert.equal(accepted.focus.accepted,true)
  writeFileSync(file,'change')
  const drift=await plan()
  assert.equal(drift.focus.changeImpact[1].state,'recheck')
  assert.equal(drift.focus.changeImpact[1].staleProof,true)
  assert.equal(drift.focus.accepted,false)
  assert.equal(drift.focus.ready,false)
  await assert.rejects(move('advanceStep',accepted,{target:'B'}))
  assert.deepEqual(drift.tasks.map(t=>t.run),runs)
  assert.equal(f.calls.length,2)
})

test('notifying an existing run requires the current receipt, writes one supplement and never spawns a duplicate',async t=>{
  const {f,plan,move,start}=scenario(t)
  await start([action('one',f.a),action('two',f.b,'B',['one'])])
  await move('stageChange',await plan(),update)
  const w=await plan(),[row]=w.focus.changeImpact
  assert.equal(row.state,'notify')
  const p=(await f.room.sessionInfo('main')).projects.find(p=>p.run===row.run)
  const notify={seq:row.seq,node:row.id,run:p.run,thread:p.thread,receiptVersion:p.receipt.version,member:p.member}
  const notes=()=>f.db.all('SELECT * FROM group_notes WHERE run=?',p.run)
  for(const invalid of [{confirmed:false},{receiptVersion:'old'},{node:'two'},{member:f.b},{thread:'other'},{seq:0}])
    await assert.rejects(move('notifyStage',w,{...notify,...invalid}))
  assert.equal(notes().length,0)
  await move('notifyStage',w,{...notify,text:'不可信输入'})
  const after=await plan()
  assert.equal(after.focus.changeImpact[0].notice,'queued')
  await assert.rejects(move('notifyStage',after,notify))
  assert.equal(notes().length,1)
  assert.match(notes()[0].body,/客户只需要汇总表/)
  assert.doesNotMatch(notes()[0].body,/不可信输入/)
  assert.equal(f.calls.length,1)
})

test('a leader suggestion is redacted, recorded separately, and invalidated by a later user change',async t=>{
  const {f,plan,move,act,start}=scenario(t)
  const active=await start([action('one',f.a),action('two',f.b,'B',['one'])])
  f.ctx.llm={stream:async function*(){
    yield {type:'text-delta',text:JSON.stringify({summary:'增加总额审阅',tasks:[action('extra','乙','B',['one'])]})}
    yield {type:'finish',reason:{kind:'stop'}}
  }}
  const preview=await act('suggest',{...active,feedback:'审阅 password=notForModel'})
  const w=await plan()
  assert.equal(w.requirements.advice[0].summary,'增加总额审阅')
  assert.equal(w.requirements.advice[0].applied,null)
  assert.doesNotMatch(JSON.stringify(w.requirements.advice),/notForModel/)
  assert.deepEqual(w.requirements.changes,[])
  assert.deepEqual(w.tasks.map(t=>t.id),['one','two'])
  await move('stageChange',w,update)
  await assert.rejects(act('applyRevision',{...preview,draftOnly:false}))
  const latest=await plan(),prompt=f.room.group.workflow.focus.stage.prompt(latest,'B')
  assert.match(prompt,/客户只需要汇总表/)
  assert.doesNotMatch(prompt,/增加总额审阅|notForModel/)
  assert.equal(f.calls.length,1)
})
