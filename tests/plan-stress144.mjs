// node --expose-gc --test tests/plan-stress144.mjs
// All data lives in automatically cleaned temporary SQLite directories.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Worker} from 'node:worker_threads'
import {setImmediate as tick} from 'node:timers/promises'
import {fixture} from './dispatch-fixture.mjs'
import {fixture as native,models} from './native-fixture.mjs'
import {planCapacity} from '../plugin/group-workflow.js'
import {Notice} from '../plugin/store.js'
import {listActivity} from '../plugin/session-activity.js'
import {sessionPacket} from '../plugin/group-snapshot.js'
import {exerciseHistory} from './plan-ui144.mjs'

const ms=n=>Number(n.toFixed(2))
function stats(samples){
  const sorted=samples.toSorted((a,b)=>a-b)
  const at=p=>ms(sorted[Math.ceil(sorted.length*p)-1])
  return {samples:sorted.length,p50:at(.5),p95:at(.95),max:at(1)}
}
const result=(t,name,record)=>t.diagnostic(name+' '+JSON.stringify(record))
const scope=f=>({team:f.team,session:'main',bindingId:f.room.workspace.route('main').bindingId})
const node=(id,member,after=[])=>({id,member,after,task:'核查订单 '+id})

test('native SQLite batch saturates eight lanes, rejects oversubscription and retries only failed items',async t=>{
  const failures=new Set([2,17,36,89])
  const f=native(t,{capacity:8,answer:call=>{
    const n=Number(/ORDER-(\d+)/.exec(call.promptText)?.[1])
    call.index=n
    return failures.delete(n)?{stopReason:'max-tokens',timeout:3}:{timeout:3}
  }})
  const batch={...f.batch,limit:8,batch:Array.from({length:100},(_,i)=>'ORDER-'+i)}
  for(const limit of [9,0,8.1])assert.throws(()=>f.flow.start({...batch,limit},models),/1 至 8/)
  assert.throws(()=>f.flow.start({...batch,batch:[...batch.batch,'overflow']},models),/100/)
  assert.equal(f.db.get('SELECT count(*) n FROM jobs').n,0)
  const start=performance.now()
  const id=f.flow.start(batch,models)
  const first=await f.finish(id)
  assert.equal(first.status,'blocked')
  assert.equal(f.peak,8)
  assert.equal(first.native.done,96)
  assert.equal(new Set(f.calls.map(c=>c.index)).size,100)
  const retry=()=>f.flow.native.retry({id,run:first.run})
  retry()
  assert.throws(retry)
  const finished=await f.finish(id)
  assert.equal(finished.status,'done')
  assert.equal(finished.native.done,100)
  assert.equal(f.active,0)
  assert.equal(f.peak,8)
  assert.deepEqual(f.calls.slice(100).map(c=>c.index).sort((a,b)=>a-b),[2,17,36,89])
  assert.equal(f.db.get('SELECT count(*) n FROM meter').n,104)
  assert.equal(f.summaries.length,1)
  assert.throws(retry)
  result(t,'native',{tasks:100,peak:f.peak,retried:4,elapsedMs:ms(performance.now()-start)})
})

async function windows(f,command){
  const barrier=new SharedArrayBuffer(4)
  const rows=Array.from({length:2},()=>{
    const ready=Promise.withResolvers()
    const worker=new Worker(new URL('./plan-window144.mjs',import.meta.url),{
      workerData:{path:f.path,models:f.models,command,header:f.main.session.header,barrier}})
    const exited=new Promise((resolve,reject)=>{
      let reply
      worker.on('message',message=>{if(message.ready)ready.resolve();else reply=message})
      worker.once('error',error=>{ready.reject(error);reject(error)})
      worker.once('exit',code=>{
        if(!code&&reply)return resolve(reply)
        const error=Error('Window failed: '+code)
        ready.reject(error)
        reject(error)
      })
    })
    return {ready:ready.promise,exited}
  })
  const done=Promise.all(rows.map(w=>w.exited))
  await Promise.race([Promise.all(rows.map(w=>w.ready)),done])
  const sync=new Int32Array(barrier)
  Atomics.store(sync,0,1)
  Atomics.notify(sync,0)
  return done
}

test('two SQLite windows confirm once, three dispatch slots drain in waves, recovery preserves successful siblings',async t=>{
  const f=fixture(t,{extras:['丙','丁','戊','己','庚','辛']})
  const workflow=()=>f.room.group.workflow
  const command=(op,params)=>({...scope(f),op,confirmed:true,...params})
  const users=f.db.snapshot(f.team).agents.filter(a=>a.id!==f.leader)
  const roots=Array.from({length:planCapacity-1},(_,i)=>node('q'+i,users[i%users.length].id))
  const tasks=[...roots,node('join',f.a,roots.map(r=>r.id))]
  const create=tasks=>workflow().act(command('draft',{tasks,goal:'核查全部订单并对账'}))
  await assert.rejects(create([...tasks,node('overflow',f.b)]),/128/)
  assert.equal(f.db.get('SELECT count(*) n FROM group_workflows').n,0)
  const draft=await create(tasks)
  const start=performance.now()
  const race=await windows(f,command('confirm',draft))
  assert.equal(race.filter(r=>r.result?.state==='active').length,1,JSON.stringify(race))
  assert.match(race.find(r=>r.error).error,/变更/)
  assert.equal(workflow().runs(draft.id).length,0)
  const burst=()=>Promise.all(Array.from({length:32},(_,i)=>i%2?workflow().wake('main'):workflow().recover()))
  await burst()
  await f.pending(3)
  let failed,peak=0
  const seen=new Set(),waveTimes=[]
  while(seen.size<roots.length){
    const current=workflow().runs(draft.id)
    const batch=current.filter(r=>!seen.has(r.run))
    assert.ok(batch.length>0&&batch.length<=3)
    assert.equal(new Set(batch.map(r=>r.member)).size,batch.length)
    assert.ok(batch.every(r=>r.node!=='join'))
    assert.equal(current.filter(r=>r.status==='running').length,batch.length)
    peak=Math.max(peak,batch.length)
    const before=performance.now()
    await Promise.all(batch.reverse().map(row=>{
      seen.add(row.run)
      if(row.node==='q5')failed=row
      return f.deliver(row,row===failed?new Notice('TIMEOUT'):'receipt-'+row.node+'!')
    }))
    await burst()
    await tick()
    waveTimes.push(performance.now()-before)
  }
  assert.equal(peak,3)
  assert.equal(f.calls.length,roots.length)
  assert.equal(f.db.detail(failed.thread).status,'blocked')
  await f.restart()
  await burst()
  assert.equal(f.calls.length,roots.length)
  const attempts=await Promise.allSettled(Array.from({length:16},()=>f.act(failed,'retry')))
  const retried=attempts.filter(a=>a.status==='fulfilled')
  assert.equal(retried.length,1)
  await f.pending(roots.length+1)
  await f.deliver(retried[0].value,'corrected-q5!')
  await burst()
  await f.pending(roots.length+2)
  const rows=workflow().runs(draft.id)
  const join=rows.find(r=>r.node==='join')
  assert.equal(rows.filter(r=>r.node==='join').length,1)
  assert.equal(rows.filter(r=>r.current).length,tasks.length)
  const dependencies=workflow().step(join.run).afterRuns
  assert.equal(new Set(dependencies).size,roots.length)
  assert.ok(!dependencies.includes(failed.run)&&dependencies.includes(retried[0].value.run))
  await f.deliver(join,'全部已核对')
  await f.restart()
  await burst()
  assert.equal(workflow().read(draft.id).state,'done')
  assert.equal(f.calls.length,tasks.length+1)
  result(t,'workflow',{nodes:tasks.length,windows:2,accepted:1,peak,retried:1,launches:f.calls.length,
    simultaneousWakeups:32,waveMs:stats(waveTimes),elapsedMs:ms(performance.now()-start)})
})

// Run 96 complete two-step plans through the production scheduler. The last
// four remain unconfirmed. Append ordinary DSH-shaped transcript events
// directly to the isolated host fixture without creating 9,900 extra plans.
async function largeRoom(f){
  const flow=f.room.group.workflow
  for(let i=0;i<100;i++){
    f.user('q'+i,'核对第 '+i+' 批订单，按结论复核。')
    const draftOnly=i>=96
    const plan=await f.call('group_plan',{op:'draft',draftOnly,goal:'第 '+i+' 批订单',
      tasks:[node('inspect','甲'),node('verify','乙',['inspect'])]})
    await f.end(draftOnly?'已拟定，等待确认。':'已安排核对和复核。')
    if(draftOnly)continue
    for(let j=0;j<2;j++){
      await f.pending(i*2+j+1)
      await f.deliver(flow.runs(plan.id)[j],'已核对第 '+i+' 批订单，金额及订单号均一致。')
    }
    assert.equal(flow.read(plan.id).state,'done')
  }
  for(let i=100;i<10000;i++){
    f.log('turn/start',{turn:i})
    f.log('user/message',{role:'user',id:'q'+i,source:{kind:'user'},content:[{type:'text',text:'第 '+i+' 组导出记录如何去重？'}]})
    f.log('assistant/message',{message:{id:'a'+i,content:[{type:'text',text:'第 '+i+' 组按订单号核对并保留最近一条记录。'}]}})
    f.log('turn/end',{turn:i,reason:{kind:'completed'}})
  }
  let turn=0
  for(const e of f.events)if(e.type==='turn/start')e.data.turn=turn++
  assert.equal(turn,10000)
  assert.equal(f.calls.length,192)
}

test('10,000 turns, 100 plans, 1,000 mounted view switches over eight simulated hours',{timeout:240000},async t=>{
  assert.ok(global.gc,'Run with node --expose-gc --test tests/plan-stress144.mjs')
  const f=fixture(t)
  const setup=performance.now()
  await largeRoom(f)
  const env={team:f.room}
  const query={protocol:1,indexSections:true,messageRows:true,sparseRows:true}
  const packet=()=>sessionPacket(env,f.flow,'main',undefined,query)
  const cold=performance.now()
  const {format,revision,data}=await packet()
  const coldMs=ms(performance.now()-cold)
  assert.equal(format,'full')
  assert.equal(data.workflows.length,100)
  assert.equal(data.projects.length,192)
  assert.equal(data.group.filter(m=>m.mine&&m.key.startsWith('u:')).length,10000)
  assert.equal(data.group.filter(m=>m.key.startsWith('a:')).length,10000)
  assert.equal(data.workflows.filter(w=>w.state==='draft').length,4)
  result(t,'dataset',{turns:10000,events:f.events.length,plans:data.workflows.length,messages:data.group.length,
    launches:f.calls.length,setupMs:ms(cold-setup),initialPacketMs:coldMs})
  const before=f.db.all('SELECT id,version,state,updated FROM group_workflows ORDER BY id')
  const list=[],poll=[]
  query.revision=revision
  for(let i=0;i<40;i++){
    const start=performance.now()
    const status=(await listActivity(f.room,['main'],true)).entries[0]
    list.push(performance.now()-start)
    assert.ok(status)
    if(i%8===0){
      const start=performance.now()
      const next=await packet()
      poll.push(performance.now()-start)
      assert.equal(next.format,'same')
    }
  }
  result(t,'sqlite',{listMs:stats(list),unchangedPollMs:stats(poll)})
  await exerciseHistory(t,data,f.events,stats)
  assert.deepEqual(f.db.all('SELECT id,version,state,updated FROM group_workflows ORDER BY id'),before)
  assert.equal(f.calls.length,192)
})
