import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'

test('distinct parent defaults under concurrent plan waves and revocations', {timeout:240000}, async t=>{
  const sessions=Number(process.env.GRANT_ROOMS||30),rounds=Number(process.env.GRANT_WAVES||24)
  const f=fixture(t,{extras:['丙']})
  const ws=f.ctx.workspaceRegistry.get(),group=f.room.group,wf=group.workflow
  const monitor=group.monitor,g=monitor.toolGrants
  const members=[f.a,f.b,f.db.snapshot(f.team).agents.find(x=>x.name==='丙').id]
  const rooms=[],actors=[]
  for(let i=0;i<sessions;i++){
    const sid=ws.sessionIds[i]||'root-'+i
    if(i>=2){
      ws.sessionIds.push(sid)
      const session={id:sid,header:{...f.main.session.header,id:sid},snapshotEvents:()=>[]}
      f.ctx.agents.set(sid,{...f.main,id:sid,session})
      f.room.workspace.usePreset(session,f.team)
    }
    const base={session:sid,bindingId:group.current(sid).bindingId,team:f.team}
    const act=p=>wf.act({...base,confirmed:true,...p})
    const draft=await act({op:'draft',goal:'核对订单',tasks:members.map((member,j)=>({member,id:'T'+j,task:'核对第'+j+'项'}))})
    await act({...draft,op:'confirm',stepwise:false})
    rooms.push({i,base,sid,draft,status:()=>g.list(group.current(sid))})
  }
  await f.pending(members.length*sessions)
  let serial=0,manual=0,automatic=0
  for(const room of rooms){
    const {base,sid}=room
    const jobs=wf.runs(room.draft.id)
    assert.equal(jobs.length,3)
    for(const job of jobs){
      const {request,branch,member}=f.calls.find(c=>c.task.run===job.run)
      const events=[]
      const session={id:branch,header:{id:branch,origin:'side',parentSession:sid},snapshotEvents:()=>events}
      const agent={session}
      f.ctx.agents.set(branch,agent)
      const push=(type,data)=>{
        const event={type,data,time:Date.now(),seq:events.length+1}
        events.push(event)
        monitor.observe(session,event)
      }
      push('user/message',{source:{rpcId:request}})
      const requestTool=async({scope,expected=false,tool='pwsh'})=>{
        const id='ticket-'+ ++serial,callId='call-'+serial
        const reason='escalate sandbox to danger-full-access: 模拟'
        push('tool/call',{name:tool,callId,arguments:{command:'Write-Output '+id,justification:'模拟',sandbox_permissions:'danger-full-access'}})
        push('approval/asked',{id,toolName:tool,callId,reason})
        let shown=false
        const outcome=await g.answer({agent,toolName:tool,callId,reason}, async()=>{
          shown=true;manual++
          if(!scope)return 'rejected'
          const p={...base,member:member.id,branch,tool,callId,run:job.run}
          const preview=monitor.toolApproval(p)
          const intent={...p,...preview,scope,confirmed:true}
          const saved=g.change({...intent,op:'remember'})
          assert.throws(()=>g.change({...intent,id:saved.id,session:rooms[(room.i+1)%sessions].sid,op:'ack'}))
          g.change({...intent,id:saved.id,op:'ack'})
          return 'allowed-once'
        })
        if(!shown)automatic++
        assert.equal(!shown,expected,sid+'/'+member.name+'/'+id)
        assert.equal(outcome,expected||scope?'allowed-once':'rejected')
        push('approval/decided',{id,outcome})
      }
      actors.push({room,job,member:member.id,requestTool,push})
    }
  }
  assert.equal(new Set(actors.map(x=>x.job.run)).size,sessions*3)
  const start=performance.now()
  for(let wave=0;wave<rounds;wave++){
    for(const room of rooms)room.scope=['all','member',null][(room.i+wave)%3]
    await Promise.all(actors.filter(x=>x.member===f.a).map(x=>x.requestTool({scope:x.room.scope})))
    const granted=x=>x.room.scope==='all'||x.room.scope==='member'&&x.member===f.a
    await Promise.all(actors.map(x=>x.requestTool({expected:granted(x)})))
    await Promise.all(actors.map(x=>x.requestTool({tool:'bash'})))
    const revoke=rooms.filter(r=>r.scope).map(r=>{
      const before=r.status()
      assert.equal(before.entries.length,1)
      return {...r.base,op:'revoke',confirmed:true,id:before.entries[0].id,version:before.version}
    })
    const results=await Promise.allSettled([...revoke,...revoke].map(async p=>g.change(p)))
    assert.equal(results.filter(x=>x.status==='fulfilled').length,revoke.length)
    await Promise.all(actors.map(x=>x.requestTool({})))
    assert.equal(g.pending.size,0)
    for(const room of rooms)assert.equal(room.status().entries.length,0)
  }
  for(const x of actors)x.push('turn/end',{})
  t.diagnostic(JSON.stringify({sessions,branches:actors.length,rounds,manual,automatic,requests:serial,ms:Math.round(performance.now()-start)}))
})
