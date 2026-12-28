// WORKFLOW_PRESSURE=1 runs the full audit sizes. Assert calls and results,
// not wall-clock limits, so slow hosts can run the same checks.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {setImmediate as tick} from 'node:timers/promises'
import {sessionPacket} from '../plugin/group-snapshot.js'
import {Notice} from '../plugin/store.js'
import {fixture} from './dispatch-fixture.mjs'

const stress=process.env.WORKFLOW_PRESSURE==='1'
const rounds=stress?21:3
const node=(id,member,after=[])=>({id,member,after,task:'核对订单 '+id})
const key=({id,version,focus:{phase,revision,stamp}})=>({id,version,phase,revision,stamp})
function setup(t){
  const f=fixture(t),flow=f.room.group.workflow
  const scope={session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true}
  const act=(op,args)=>f.room.group.workflow.act({...scope,op,...args})
  const start=async(goal,tasks,stepwise=true)=>{
    const draft=await act('draft',{goal,tasks})
    await act('confirm',{...draft,stepwise})
    return draft.id
  }
  const env={team:f.room}
  const poll=revision=>sessionPacket(env,f.flow,'main',undefined,
    {protocol:1,indexSections:true,messageRows:true,sparseRows:true,revision})
  return {f,flow,act,start,poll}
}
async function measure(t,name,run){
  const samples=[]
  for(let i=0;i<rounds;i++){
    await tick()
    const start=performance.now()
    await run()
    samples.push(performance.now()-start)
  }
  samples.sort((a,b)=>a-b)
  const at=p=>+samples[Math.ceil(p*rounds)-1].toFixed(2)
  t.diagnostic(name+' '+JSON.stringify({rounds,p50:at(.5),p95:at(.95)}))
}

test('linked replies preserve order, exact occurrences and visibility across overlapping links',t=>{
  const {flow}=setup(t)
  const group=[
    {key:'m:1',run:'nested',kind:'reply'},
    {key:'u:input',mine:true},
    {key:'m:2',anchor:'u:input',run:'nested',deleted:true},
    {key:'m:3',run:'direct',kind:'reply',replyTo:'u:input',originKey:'u:input'},
    {key:'a:4',originKey:'u:input',edited:true},
    {key:'a:5',replyTo:'u:input',deleted:true},
    {key:'a:6',replyTo:'u:input'},
    {key:'m:1',run:'nested',kind:'reply'},
    {key:'m:7',run:'unrelated',kind:'reply'}
  ]
  const index=flow.focus.messageIndex(group)
  const selected=index.messages(new Set(['direct']),new Set(['u:input']))
  assert.deepEqual(selected,[0,1,3,4,6,7].map(i=>group[i]))
  assert.deepEqual(index.messages(new Set(['direct']),new Set()),[group[3]])
})

test('one index per fresh room view, no per-plan rescan on unchanged draft or running polls',async t=>{
  const {f,flow,act,start,poll}=setup(t)
  const turns=stress?10000:50,count=stress?100:32
  const tasks=[node('A',f.a),node('B',f.b,['A'])]
  for(let i=0;i<turns;i++){
    f.log('turn/start',{turn:i})
    f.log('user/message',{role:'user',id:'q'+i,source:{kind:'user'},content:[{type:'text',text:'第'+i+'组订单导出记录如何去重？'}]})
    f.log('assistant/message',{message:{id:'a'+i,content:[{type:'text',text:'按订单号去重。'}]}})
    f.log('turn/end',{turn:i,reason:{kind:'completed'}})
  }
  for(let i=1;i<=count;i++){
    const id=await start('订单导出'+i,[tasks[0]])
    await f.pending(i)
    await f.deliver(flow.runs(id)[0],'已完成'+i)
  }
  let indexes=0,snapshots=0
  const focus=flow.focus,index=focus.messageIndex.bind(focus),view=focus.snapshot.bind(focus)
  focus.messageIndex=group=>{indexes++;return index(group)}
  focus.snapshot=(...args)=>{snapshots++;return view(...args)}
  const check=async name=>{
    indexes=snapshots=0
    const first=await poll()
    assert.equal(first.format,'full')
    assert.equal(first.data.workflows.filter(w=>w.focus?.ready&&!w.focus.accepted).length,count)
    assert.equal(indexes,1)
    assert.equal(snapshots,count)
    await measure(t,name,async()=>assert.equal((await poll(first.revision)).format,'same'))
    assert.equal(indexes,1)
    assert.equal(snapshots,count)
    return first
  }
  const before=await check('reviews')
  const draft=await act('draft',{goal:'新草案',tasks})
  assert.equal((await poll(before.revision)).format,'delta')
  const withDraft=await check('reviews + draft')
  await act('discard',draft)
  assert.equal((await poll(withDraft.revision)).format,'delta')
  await check('reviews after discard')
  const running=await start('执行中',[tasks[0]],false)
  await f.pending(count+1)
  const busy=await check('reviews + running')
  const [row]=flow.runs(running)
  await f.deliver(row,'已检查')
  const delivered=await poll(busy.revision)
  assert.equal(delivered.format,'delta')
  assert.equal(delivered.delta.projects.edits.find(([,p])=>p.run===row.run)[1].status,'done')
  const reviewed=before.data.workflows[0],source=reviewed.focus.keys[0]
  f.db.sql('INSERT OR REPLACE INTO group_marks VALUES(?,?,?,?)','main',source,1,'{"deleted":true}')
  const withdrawn=await poll(delivered.revision)
  const updated=withdrawn.delta.workflows.edits.find(([,w])=>w.id===reviewed.id)[1]
  assert.equal(updated.focus.ready,false)
  assert.ok(!updated.focus.keys.includes(source))
  await assert.rejects(act('acceptStep',key(reviewed)))
  f.db.save({...f.db.profiles().find(p=>p.id===f.team),approval:true},f.models)
  const approval=await start('须审批',[tasks[0]])
  const [wait]=flow.runs(approval)
  assert.equal((await f.wait(wait)).waiting.slot,'plan')
  const waiting=await poll(withdrawn.revision)
  assert.equal(waiting.delta.projects.edits.find(([,p])=>p.run===wait.run)[1].status,'approval')
  const prior=indexes
  await poll(waiting.revision)
  assert.equal(indexes,prior+1)
  assert.equal(f.calls.length,count+1)
  const {info}=f.room.sessions
  f.room.sessions.info=async function(...args){return {...await info.apply(this,args),canPost:false,denied:true}}
  const denied=await poll(waiting.revision)
  assert.equal(denied.denied,true)
  assert.equal(denied.workflows,undefined)
})

test('a published file change invalidates review even without a database write',async t=>{
  const {f,flow,start,poll,act}=setup(t)
  // Reach the room proof threshold with one plan and 31 other deliveries.
  for(let i=0;i<31;i++){
    const id=await start('核查'+i,[node('A',f.a)],false)
    await f.pending(i+1)
    await f.deliver(flow.runs(id)[0],'已完成')
  }
  const id=await start('核查文件',[{...node('A',f.a),acceptance:['检查附件']},node('B',f.b,['A'])])
  await f.pending(32)
  const [row]=flow.runs(id)
  const dir=join(f.db.base,'workspaces','teams',f.team,row.thread,'deliverables')
  mkdirSync(dir,{recursive:true})
  const file=join(dir,'result.md')
  writeFileSync(file,'revision 1')
  await f.deliver(row,'原始报告 deliverables/result.md\n验收1：通过 | 文件核对成功')
  const first=await poll(),plan=first.data.workflows.find(w=>w.id===id)
  assert.equal(plan.focus.ready,true)
  assert.equal((await poll(first.revision)).format,'same')
  writeFileSync(file,'revision 2')
  const changed=await poll(first.revision)
  assert.equal(changed.format,'delta')
  const updated=changed.delta.workflows.edits.find(([,w])=>w.id===id)[1]
  assert.equal(updated.tasks[0].quality.status,'stale')
  assert.equal(updated.focus.ready,false)
  await assert.rejects(act('acceptStep',{...key(plan),afterAccept:'advance',target:'B'}))
  assert.equal(f.calls.length,32)
})

for(const stepwise of [true,false])test('blocked chains avoid transactional claims, stepwise='+stepwise,async t=>{
  const {f,flow,start}=setup(t)
  const plans=stress?8:2,size=128
  const tasks=Array.from({length:size},(_,i)=>node('N'+i,i%2?f.a:f.b,i?['N'+(i-1)]:[]))
  for(let i=0;i<plans;i++)await start('查第'+i+'批订单',tasks,stepwise)
  await f.pending(1)
  let claims=0,transactions=0
  const claim=flow.claim.bind(flow),tx=f.db.tx.bind(f.db)
  flow.claim=(...args)=>{claims++;return claim(...args)}
  f.db.tx=(...args)=>{transactions++;return tx(...args)}
  const writes=()=>f.db.get('SELECT total_changes() n').n
  const before=writes()
  await measure(t,plans+' x '+size+' stepwise='+stepwise,()=>flow.wake('main'))
  assert.equal(writes(),before)
  assert.equal(transactions,0)
  assert.equal(claims,0)
  assert.equal(f.calls.length,1)
  assert.equal(f.db.get("SELECT count(*) n FROM group_workflows WHERE state='active'").n,plans)
})

test('same-phase dependencies run once, a failed retry and racing advances cannot release the next phase twice',async t=>{
  const {f,act}=setup(t)
  const wf=()=>f.room.group.workflow
  const burst=()=>Promise.all(Array.from({length:32},(_,i)=>i%2?wf().wake('main'):wf().recover()))
  const draft=await act('draft',{goal:'检查文件',tasks:[
    {...node('A',f.a),phase:'one'},{...node('B',f.b,['A']),phase:'one'},
    {...node('C',f.a,['B']),phase:'two'}]})
  const race=run=>Promise.allSettled([run(),run()]).then(results=>{
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
    return results.find(r=>r.status==='fulfilled').value
  })
  await race(()=>act('confirm',{...draft,stepwise:true}))
  await burst()
  await f.pending(1)
  await f.deliver(wf().runs(draft.id)[0],'已检查 A')
  await f.pending(2)
  const failed=wf().runs(draft.id)[1]
  assert.equal(failed.node,'B')
  await f.deliver(failed,new Notice('TIMEOUT'))
  await f.restart()
  await burst()
  assert.equal(f.calls.length,2)
  const retry=await race(()=>f.act(failed,'retry'))
  await f.pending(3)
  await f.deliver(retry,'已补查 B')
  await burst()
  const [plan]=(await f.room.sessionInfo('main')).workflows
  assert.equal(plan.focus.ready,true)
  assert.match(plan.tasks[2].reason,/等待用户确认当前步骤交付/)
  assert.equal(f.calls.length,3)
  await race(()=>act('acceptStep',{...key(plan),afterAccept:'advance',target:'two'}))
  await burst()
  await f.pending(4)
  assert.equal(wf().runs(draft.id).filter(r=>r.node==='C').length,1)
  assert.deepEqual(wf().step(f.calls[3].task.run).afterRuns,[retry.run])
})
