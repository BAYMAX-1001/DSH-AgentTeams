import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'

async function setup(t){
  const f=fixture(t)
  f.user('q','请让甲和乙分别测试第一项和第二项')
  const jobs=await f.send([item('第一项','甲'),item('第二项','乙')])
  await f.pending(2)
  const group=f.room.group,m=group.monitor,g=m.toolGrants
  const route=()=>group.current('main')
  const status=()=>g.list(route())
  const base={session:'main',team:f.team,bindingId:route().bindingId}
  const revoke=(entry,statusBefore=status())=>g.change({...base,op:'revoke',id:entry.id,version:statusBefore.version,confirmed:true})
  let serial=0
  function agentFor(member){
    const job=jobs.find(j=>f.calls.some(c=>c.task.run===j.run&&c.member.id===member))
    const {request,branch}=f.calls.find(c=>c.task.run===job.run)
    const events=[]
    const session={id:branch,header:{id:branch,origin:'side',parentSession:'main'},snapshotEvents:()=>events}
    const agent={session}
    f.ctx.agents.set(branch,agent)
    const push=(type,data)=>{
      const event={seq:events.length+1,time:Date.now(),type,data}
      events.push(event)
      m.observe(session,event)
    }
    push('user/message',{source:{rpcId:request}})
    function ask({name='pwsh',mode='danger-full-access',foreign=false,spoof=false,oversize=false}={}){
      const id='a-'+ ++serial,callId='c-'+serial
      const command=oversize?'t'.repeat(9000):'Write-Output test'+serial
      const args={command,sandbox_permissions:mode,justification:'验证'}
      const reason='escalate sandbox to '+mode+(foreign?' on test in dir':'')+': 验证'
      push('tool/call',{callId,name,arguments:JSON.stringify(args)})
      push('approval/asked',{id,callId,toolName:name,reason})
      const ctrl=new AbortController()
      const req={agent,toolName:name,callId,reason:spoof?'another request':reason,signal:ctrl.signal}
      const original=Promise.withResolvers()
      let asked=false
      const outcome=g.answer(req,()=>{asked=true;return original.promise})
      const p={...base,branch,run:job.run,member,tool:name,callId}
      const preview=()=>m.toolApproval(p)
      const choose=(scope,over={},ack=true)=>{
        const params={...p,...preview(),scope,op:'remember',confirmed:true,...over}
        const {id}=g.change(params)
        const confirm=()=>g.change({...params,op:'ack',id})
        if(ack)confirm()
        return {id,confirm}
      }
      async function finish(result='rejected',committed=result){
        original.resolve(result)
        const answer=await outcome
        push('approval/decided',{id,outcome:asked?committed:answer})
        return answer
      }
      return {id,p,choose,ctrl,preview,finish,asked,push,agent,session}
    }
    return {ask,push,job,session}
  }
  const a=agentFor(f.a),b=agentFor(f.b)
  return {a,b,g,f,status,revoke,group,base}
}

test('session defaults require explicit permission and the DSH committed receipt',async t=>{
  const {a,g,status}=await setup(t)
  for(const decision of ['rejected','unavailable','cancelled','once','mismatch','withdrawn','abort']){
    const q=a.ask()
    assert.equal(q.asked,true)
    assert.ok(q.preview().grantKey)
    assert.throws(()=>q.choose('invalid'))
    assert.throws(()=>q.choose('all',{confirmed:false}))
    assert.throws(()=>q.choose('member',{grantKey:'old'}))
    if(decision!=='once'){
      const staged=q.choose('member')
      assert.throws(()=>q.choose('all'))
      if(decision==='withdrawn')g.change({...q.p,...q.preview(),op:'cancel',id:staged.id})
      if(decision==='abort')q.ctrl.abort()
    }
    assert.equal(status().entries.length,0)
    const result=['once','withdrawn','abort','mismatch'].includes(decision)?'allowed-once':decision
    await q.finish(result,decision==='mismatch'?'cancelled':result)
    assert.equal(status().entries.length,0)
    assert.equal(g.pending.size,0)
    assert.throws(()=>q.choose('all'))
  }
})

test('tool, mode, member, workspace binding and host stay distinct; defaults survive a restart',async t=>{
  const {a,b,f,g,status,group}=await setup(t)
  const q=a.ask()
  for(const k of ['session','branch','run','member','team','callId','tool','bindingId','ticket'])
    assert.throws(()=>q.choose('all',{[k]:'other'}),k)
  q.choose('member')
  await q.finish('allowed-once')
  const auto=a.ask()
  assert.equal(auto.asked,false)
  assert.equal(await auto.finish(),'allowed-once')
  for(const other of [b.ask(),a.ask({name:'bash'}),a.ask({mode:'workspace-write'}),a.ask({foreign:true}),
    a.ask({oversize:true}),a.ask({spoof:true}),a.ask({name:'plugin_manager'})]){
    assert.ok(other.asked)
    await other.finish()
  }
  assert.equal(g.list(group.current('other')).entries.length,0)
  assert.equal(status().entries[0].member,f.a)
  assert.doesNotMatch(JSON.stringify(f.db.all('SELECT * FROM group_tool_defaults')),/Write-Output|验证/)
  await f.restart()
  const newGroup=f.room.group
  assert.equal(newGroup.monitor.toolGrants.list(newGroup.current('main')).entries[0].member,f.a)
  assert.equal(newGroup.monitor.toolGrants.list(newGroup.current('other')).entries.length,0)
})

test('a late decision cannot restore a revoked grant, even from a different active branch',async t=>{
  const {a,b,g,status,revoke}=await setup(t)
  const x=a.ask()
  x.choose('member')
  await x.finish('allowed-once')
  const stale=status(),y=b.ask()
  y.choose('all')
  revoke(stale.entries[0])
  await y.finish('allowed-once')
  assert.equal(status().entries.length,0)
  assert.throws(()=>revoke(stale.entries[0],stale))
  const z=b.ask()
  z.choose('all')
  z.push('turn/end',{})
  await z.finish('allowed-once')
  assert.equal(status().entries.length,0)
  assert.equal(g.pending.size,0)
})

test('concurrent member and room grants coalesce, revocation restores prompts for everyone',async t=>{
  const {a,b,status,g,revoke}=await setup(t)
  const n=Number(process.env.GRANT_ROUNDS||4),width=Number(process.env.GRANT_WIDTH||12)
  const start=performance.now()
  for(let i=0;i<n;i++){
    const batch=Array.from({length:width},(_,k)=>(k%2?a:b).ask())
    for(const [j,q]of batch.entries())q.choose(j===i%width?'all':'member')
    await Promise.all((i%2?batch:batch.reverse()).map(q=>q.finish('allowed-once')))
    const s=status()
    assert.equal(s.entries.length,1)
    assert.equal(s.entries[0].member,null)
    const wave=Array.from({length:width},(_,k)=>(k%2?a:b).ask())
    assert.ok(wave.every(x=>!x.asked))
    assert.ok((await Promise.all(wave.map(x=>x.finish()))).every(x=>x==='allowed-once'))
    const changes=await Promise.allSettled(Array.from({length:width},async()=>revoke(s.entries[0],s)))
    assert.equal(changes.filter(c=>c.status==='fulfilled').length,1)
    const after=Array.from({length:width},(_,k)=>(k%2?a:b).ask())
    assert.ok(after.every(x=>x.asked))
    await Promise.all(after.map(q=>q.finish()))
    assert.equal(g.pending.size,0)
    assert.equal(status().entries.length,0)
  }
  t.diagnostic(JSON.stringify({n,width,requests:n*width*3,revocations:n*width,ms:Math.round(performance.now()-start)}))
})

test('a disconnected grant cannot turn an ordinary child approval into a persistent grant',async t=>{
  const {a,status,g}=await setup(t)
  const disconnected=a.ask()
  const stale=disconnected.choose('all',{},false)
  assert.equal(await disconnected.finish('allowed-once'),'allowed-once')
  assert.throws(stale.confirm)
  assert.equal(status().entries.length,0)
  const live=a.ask()
  const valid=live.choose('member',{},false)
  const result=live.finish('allowed-once')
  await new Promise(resolve=>setTimeout(resolve,25))
  valid.confirm()
  assert.equal(await result,'allowed-once')
  assert.equal(status().entries.length,1)
  assert.equal(g.pending.size,0)
})
