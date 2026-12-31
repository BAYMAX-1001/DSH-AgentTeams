// Opt-in integration test. Real DSH file tools, one temporary SQLite store,
// one repository, independent main rooms and one branch per assignment.
import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {join} from 'node:path'
import {readFileSync} from 'node:fs'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'

const sessions=Number(process.env.ROOM_COUNT||10),width=3
const paddingKiB=Number(process.env.ROOM_PADDING_KIB||0)
const rounds=Number(process.env.ROOM_ROUNDS||6)
const refresh=process.env.ROOM_REFRESH==='1'
const scratch=process.env.ROOM_PRIVATE==='1'
const file='src/orders.txt'
test(sessions+' live plans share one repository and '+sessions*width+' member branches without dropped edits',{...hostOptions,timeout:480000},async t=>{
  assert.ok(Number.isInteger(rounds)&&rounds>=1&&rounds<=30)
  assert.ok(Number.isInteger(sessions)&&sessions>=2&&sessions<=60)
  assert.ok(Number.isInteger(paddingKiB)&&paddingKiB>=0&&paddingKiB<=1000)
  const lines=Array.from({length:sessions*width},(_,n)=>'order['+n+']=init-'+n)
  const padding=Array.from({length:paddingKiB},(_,i)=>String(i).padStart(4,'0')+'x'.repeat(1019))
  const format=()=>['开始 🌐',...padding,...lines,'结束 🐟',''].join('\n')
  const f=await mergeHost(t,{file,base:format()})
  const ws=f.ctx.workspaceRegistry.get()
  const members=[f.a,f.b,f.db.snapshot(f.team).agents.find(a=>a.name==='丙').id]
  const rooms=[],actors=[],wf=f.room.group.workflow
  const start=performance.now()
  for(let i=0;i<sessions;i++){
    const sid=ws.sessionIds[i]||'live-'+i
    if(!ws.sessionIds.includes(sid)){
      const session={id:sid,header:{...f.main.session.header,id:sid},snapshotEvents:()=>[]}
      ws.sessionIds.push(sid)
      f.ctx.agents.set(sid,{...f.main,id:sid,session})
      f.room.workspace.usePreset(session,f.team)
    }
    if(i){
      const route=f.room.group.current(sid)
      f.db.tx(()=>saveBinding(f.room,route,{path:f.repo,confirmed:true,scope:'session',
        locationVersion:locations(f.room,route).locationVersion}))
    }
    const invoke=arg=>wf.act({session:sid,team:f.team,bindingId:f.room.workspace.route(sid).bindingId,confirmed:true,...arg})
    const tasks=members.map((member,j)=>({member,id:'W'+j,task:(refresh?'必须修改 ':'修改 ')+file+' 第'+(i*width+j)+'项',writeScopes:[file]}))
    tasks.push({id:'V',member:f.a,task:'只读核对 '+file,after:tasks.map(a=>a.id)})
    const draft=await invoke({op:'draft',goal:'核对订单',tasks})
    await invoke({...draft,op:'confirm',stepwise:false})
    rooms.push({sid,id:draft.id})
  }
  for(let i=0;i<80&&f.calls.length<width*sessions;i++)await delay(10)
  assert.equal(f.calls.length,width*sessions,'all assignments run before any member delivers')
  for(const r of rooms){
    const jobs=r.jobs=wf.runs(r.id)
    assert.equal(jobs.length,width)
    for(const job of jobs){
      assert.equal(job.status,'running')
      const agent=f.agent(job)
      agent.session.header.parentSession=r.sid
      actors.push(agent)
    }
  }
  assert.equal(new Set(actors.map(a=>a.session.id)).size,actors.length)
  t.diagnostic('All '+actors.length+' branches started in '+Math.round(performance.now()-start)+' ms')
  // Opt in to exercise DSH's compaction engine with a deliberately wrong
  // synthetic summary between reading a shared base and submitting each draft.
  const checkpoints=[]
  if(process.env.ROOM_COMPACT==='1'){
    const {host}=await import('./compaction-host.mjs')
    const {createUserMessage}=await import('@deepseek-ai/dsh-llm')
    for(const a of actors){
      const call=f.calls.find(c=>c.branch===a.session.id)
      const initial=createUserMessage({source:{kind:'user',rpcId:call.request},content:[{type:'text',text:call.prompt}]})
      const h=await host(t,{sessionId:call.branch,initial})
      a.session.snapshotEvents=()=>h.session.snapshotEvents()
      checkpoints.push(h)
    }
  }
  const completed=[]
  for(let n=0;n<rounds;n++){
    const then=performance.now()
    await Promise.all(actors.map(a=>f.ok(a,'read',{},AbortSignal.timeout(90000))))
    // Reuse the same relative names in every task, including the name of
    // the shared file just read. Adjacent branches take opposite orders.
    if(scratch)for(const pass of [0,1]){
      await Promise.all(actors.map(async (a,i)=>{
        const file_path=join(a.session.header.cwd,(i+pass)%2?'notes.txt':file)
        const content=a.id+' step '+n
        const signal=AbortSignal.timeout(30000)
        if(!n)await f.ok(a,'write',{file_path,content},signal)
        else{
          await f.ok(a,'read',{file_path},signal)
          await f.ok(a,'edit',{file_path,old_string:'step '+(n-1),new_string:'step '+n},signal)
        }
        assert.equal(readFileSync(file_path,'utf8'),content)
      }))
      for(const room of rooms)for(const job of room.jobs)
        assert.deepEqual(JSON.parse(f.db.get('SELECT paths FROM group_writer_claims WHERE run=?',job.run).paths),[file])
      assert.equal(f.text(),format())
    }
    for(let i=0;i<checkpoints.length;i+=6){
      await Promise.all(checkpoints.slice(i,i+6).map(async h=>{
        if(n)h.chunks()
        assert.ok(await h.compact())
      }))
    }
    const original=lines.slice()
    const previous=format()
    const next=lines.map((_,i)=>'order['+i+']='+n+'-'+i+'-完成')
    // Keep the pre-refresh text deliberately. Every other writer has seen
    // the new version but submits a stale draft based on the original read.
    if(refresh){
      await f.ok(actors[0],'edit',{old_string:lines[0],new_string:next[0]})
      await Promise.all(actors.slice(1).map(a=>f.ok(a,'read',{},AbortSignal.timeout(90000))))
    }
    const edited=await Promise.all(actors.slice(refresh?1:0).map((a,index)=>{
      const i=index+Number(refresh)
      const full=refresh||(i+n)%3===0
      return f.run(a,full?'write':'edit',full?{content:previous.replace(lines[i],next[i])}:
        {old_string:lines[i],new_string:next[i]},AbortSignal.timeout(90000))
    }))
    assert.deepEqual(edited.filter(e=>e.isError).map(e=>e.error.message),[])
    lines.splice(0,lines.length,...next)
    assert.ok(f.text()===format(),'all changes after round '+n)
    for(const name of ['group_writer_queue','group_writer_checks','group_main_writes','group_merge_conflicts'])
      assert.equal(f.db.get('SELECT count(*) n FROM '+name).n,0,name)
    if(checkpoints.length){
      const repeated=await Promise.all(actors.map((a,i)=>{
        if(refresh?i===0:(i+n)%3!==0)
          return f.run(a,'edit',{old_string:original[i],new_string:next[i]})
        return f.run(a,'write',{content:previous.replace(original[i],next[i])})
      }))
      for(const result of repeated){
        assert.equal(result.isError,true)
        assert.match(JSON.stringify(result),/重复执行/)
      }
      assert.equal(f.text(),format())
    }
    completed.push(Math.round(performance.now()-then))
  }
  t.diagnostic(JSON.stringify({sessions,paddingKiB,branches:actors.length,writes:rounds*actors.length,
    privateWrites:scratch?rounds*actors.length*2:0,ms:completed}))
  for(const {jobs} of rooms)for(const job of jobs)await f.deliver(job,'修改完成')
  await Promise.all(rooms.flatMap(({sid})=>Array.from({length:4},()=>wf.wake(sid))))
  for(let i=0;i<100&&f.calls.length<sessions*(width+1);i++)await delay(10)
  assert.equal(f.calls.length,sessions*(width+1))
  for(const {id} of rooms){
    const tail=wf.runs(id).filter(r=>r.node==='V')
    assert.equal(tail.length,1)
    await f.deliver(tail[0],'核对完成')
    assert.equal(wf.read(id).state,'done')
  }
  assert.equal(f.text(),format())
})
