// DSH_BIN=... node --test tests/workflow-intervals41.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {exercise,entry,edit,done,lines,format} from './workflow-write-fixture.mjs'
import {reportProgress} from '../plugin/group-progress.js'
import {laneModel40,laneSpans40} from '../frontend/workflow/timing.mjs'

const host={timeout:90000,skip:!process.env.DSH_BIN&&'Set DSH_BIN to the local DSH entry point'}
async function lanes(f,p){
  const data=await f.room.sessionInfo(p.task.parentSession)
  const workflow=data.workflows.find(w=>w.id===p.task.planId)
  return laneModel40({...data.callChains.find(c=>c.key===workflow.anchor),workflow},data)
}
function intervals(row){
  const bars=laneSpans40(row,row.end||Date.now())
  for(const [i,s] of bars.entries()){
    assert.ok(s.from>=row.start&&s.to>s.from&&(!row.end||s.to<=row.end))
    if(i)assert.ok(s.from>=bars[i-1].to)
  }
  return bars
}
test('41 workflow · distinguish reported blockers and replay file waits inside overlapping child waits',host,t=>
  exercise(t,{sessions:['main','other']},async({f,parents,db,actor,script,child,count,wait})=>{
    const [p,other]=parents
    const row=async()=> (await lanes(f,p)).byRun.get(p.task.run)
    const report=blocker=>reportProgress(db,p.task.run,'report-'+blocker,{text:blocker||'确认完成，继续',blocker})
    report('缺少订单对账日')
    const batch=await script(p,[entry('甲'),entry('乙','price')])
    const jobs=await child(p,2,batch)
    assert.match((await row()).reason,/缺少订单对账日.*等待 2 项子任务回复/)
    report('')
    assert.equal((await row()).reason,'等待 2 项子任务回复')
    const actors=[f.main,p,...jobs,other].map((job,i)=>i?actor(job):job)
    await Promise.all(actors.map(a=>f.ok(a,'read')))
    const start=Promise.withResolvers(),release=Promise.withResolvers()
    f.hold=async()=>{start.resolve();await release.promise}
    const first=f.ok(f.main,'edit',edit(0))
    await Promise.race([start.promise,first])
    const rest=actors.slice(1).map((a,i)=>f.ok(a,'edit',edit(i+1)))
    for(const write of rest)write.catch(()=>{})
    try{
      await wait(()=>f.room.group.control.summary('main',p.task.run).code==='writer_wait')
      await delay(30)
      const live=await row()
      assert.equal(live.label,'等待文件')
      assert.ok(intervals(live).some(s=>s.label==='等待文件'))
    }finally{release.resolve()}
    await Promise.all([first,...rest])
    await Promise.all(actors.map(a=>f.ok(a,'read')))
    const saved=await row()
    assert.equal(saved.label,'等待回复')
    const fileWait=intervals(saved).find(s=>s.label==='等待文件')
    assert.ok(fileWait&&fileWait.to-fileWait.from>=25)
    for(const j of jobs)assert.equal((await done(f,j)).status,'done')
    assert.deepEqual(await batch.finish(),await batch.submit())
    for(const job of parents)assert.equal((await done(f,job)).status,'done')
    const final=await row(),bars=intervals(final)
    assert.equal(final.live,false)
    assert.deepEqual(bars.find(s=>s.label==='等待文件'),fileWait)
    assert.ok(bars.some(s=>s.label==='等待回复'&&s.from>=fileWait.to))
    assert.equal((await lanes(f,other)).rows.length,1)
    assert.equal(f.text(),format(lines.map((v,i)=>i<5?edit(i).new_string:v)))
    assert.deepEqual(count(),{commits:5,peak:1})
    assert.equal(f.calls.length,4)
  }))

test('41 workflow · clipped monitor retains contiguous intervals and respects gaps and attempts',host,t=>
  exercise(t,{readOnly:true,scope:null},async({f,parents:[p]})=>{
    const log=f.room.group.monitor.log,active={run:p.task.run,request:p.request}
    const expected=new Set()
    for(let i=0;i<37;i++){
      const at=Date.now()
      log.event(active,'compaction/start',at)
      await delay(3)
      log.event(active,'compaction/end',Date.now())
      expected.add(at)
      await delay(2)
    }
    assert.equal((await done(f,p)).status,'done')
    const row=(await lanes(f,p)).byRun.get(p.task.run)
    assert.ok(row.partial)
    assert.equal(row.events.length,64)
    const starts=row.events.filter(e=>e.label==='正在整理历史')
    assert.ok(starts.length>=30&&starts.every(e=>expected.has(e.at)))
    assert.deepEqual(intervals(row).filter(s=>s.type==='compact').map(s=>s.from),starts.map(e=>e.at))
    const at=row.events.indexOf(starts[0]),a=row.events[at],b=row.events[at+1]
    for(const end of [{...b,seq:a.seq+2},{...b,attempt:a.attempt+1}]){
      assert.deepEqual(intervals({...row,events:[a,end]}),[])
    }
    assert.equal(f.calls.length,1)
  }))
