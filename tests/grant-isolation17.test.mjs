import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'

async function setup(t,native=true){
  const f=fixture(t)
  f.user('q','请让甲和乙分别测试第一项和第二项')
  await f.send([item('第一项','甲'),item('第二项','乙')])
  await f.pending(2)
  const group=f.room.group,m=group.monitor,g=m.toolGrants
  const base={session:'main',team:f.team,bindingId:group.current('main').bindingId}
  const status=()=>g.list(group.current('main'))
  const revoke=entry=>g.change({...base,op:'revoke',id:entry.id,version:status().version,confirmed:true})
  function actor(member){
    const {request,branch,task}=f.calls.find(c=>c.member.id===member)
    const events=[],cost={read:0,max:0}
    const session={id:branch,header:{id:branch,origin:'side',parentSession:'main'}}
    if(native){
      Object.defineProperty(session,'seq',{get:()=>events.length})
      session.snapshotEvents=(from=0,to=events.length)=>{
        const batch=events.slice(from,to)
        cost.read+=batch.length
        cost.max=Math.max(cost.max,batch.length)
        return Object.freeze(batch)
      }
    }else{
      const array=new Proxy(events,{get(a,k){
        if(typeof k==='string'&&/^\d+$/.test(k))cost.read++
        return a[k]
      }})
      session.snapshotEvents=()=>array
    }
    const agent={session}
    f.ctx.agents.set(branch,agent)
    function push(type,data,observe=true){
      const event={seq:events.length+(native?0:1),time:Date.now(),type,data}
      events.push(event)
      if(observe)m.observe(session,event)
    }
    push('user/message',{source:{rpcId:request}})
    let serial=0
    function ask(tool='pwsh',mode='danger-full-access'){
      // Deliberately reuse ticket and call IDs on separate branches.
      const id='approval-'+ ++serial,callId='call-'+serial
      const args={command:'test '+serial,sandbox_permissions:mode,justification:'验证'}
      const reason='escalate sandbox to '+mode+': 验证'
      push('tool/call',{callId,name:tool,arguments:args})
      push('approval/asked',{id,callId,toolName:tool,reason})
      const next=Promise.withResolvers()
      let manual=false
      const result=g.answer({agent,callId,toolName:tool,reason},()=>{manual=true;return next.promise})
      const p={...base,branch,run:task.run,member,tool,callId}
      const preview=()=>m.toolApproval(p)
      function stage(scope='member',proof=preview()){
        const params={...p,...proof,confirmed:true,scope}
        const {id}=g.change({...params,op:'remember'})
        return ()=>g.change({...params,op:'ack',id})
      }
      async function finish(decision='allowed-once'){
        next.resolve(decision)
        const outcome=await result
        assert.equal(outcome,manual?decision:'allowed-once')
        push('approval/decided',{id,outcome})
      }
      return {id,manual,preview,stage,finish,args,p}
    }
    return {ask,push,events,cost,session}
  }
  const a=actor(f.a),b=actor(f.b)
  t.after(()=>assert.equal(g.pending.size,0))
  return {a,b,revoke,status,g,f}
}

test('revoking one member keeps unrelated pending choices valid through preview, ack and commit',async t=>{
  const {a,b,revoke,status,f,g}=await setup(t)
  const initial=a.ask(),other=b.ask('bash')
  initial.stage()()
  await initial.finish()
  const old=other.preview(),sameTool=b.ask(),mode=a.ask('pwsh','workspace-write')
  const ack=mode.stage()
  const staged=b.ask('read')
  staged.stage('all')()
  revoke(status().entries[0])
  assert.ok(other.preview().grantKey)
  assert.throws(()=>g.change({...other.p,...old,team:'elsewhere',op:'remember',confirmed:true,scope:'member'}))
  assert.throws(()=>g.change({...other.p,...old,session:'other',op:'remember',confirmed:true,scope:'member'}))
  other.stage()()
  assert.throws(()=>sameTool.stage('all'))
  sameTool.stage()()
  ack()
  await Promise.all([other.finish(),sameTool.finish(),mode.finish(),staged.finish()])
  assert.equal(status().entries.length,4)
  assert.equal(g.list(f.room.group.current('other')).entries.length,0)
  const auto=[b.ask('bash'),b.ask(),a.ask('pwsh','workspace-write'),a.ask('read')]
  assert.ok(auto.every(q=>!q.manual))
  await Promise.all(auto.map(q=>q.finish()))
  const again=a.ask()
  assert.ok(again.manual)
  await again.finish('rejected')
})

test('revocation prevents old member and overlapping room grants even after another grant cycle',async t=>{
  const {a,b,revoke,status}=await setup(t)
  const old=a.ask(),preview=old.preview(),wide=b.ask(),late=b.ask(),first=a.ask()
  const ack=wide.stage('all')
  late.stage('all')()
  first.stage()()
  await first.finish()
  revoke(status().entries[0])
  assert.throws(ack)
  await wide.finish('rejected')
  assert.equal(old.preview().grantKey,undefined)
  assert.throws(()=>old.stage('member',preview))
  await old.finish()
  const next=a.ask(),pending=b.ask()
  pending.stage()()
  next.stage('all')()
  await next.finish()
  revoke(status().entries[0])
  await Promise.all([pending.finish(),late.finish()])
  assert.deepEqual(status().entries,[])
})

test('a fresh proof requires the current input, matching host escalation and live member permission',async t=>{
  const {a,b,f,status}=await setup(t)
  const q=a.ask(),proof=q.preview(),ack=q.stage()
  const source=a.events[0].data.source,original=source.rpcId
  source.rpcId='different'
  assert.throws(q.preview)
  source.rpcId=original
  q.args.host='remote'
  assert.equal(q.preview().grantKey,undefined)
  assert.throws(ack)
  await q.finish('rejected')
  const changed=b.ask(),prior=changed.preview()
  assert.ok(prior.grantKey&&proof.grantKey)
  f.db.save({...f.db.profiles().find(p=>p.id===f.b),policy:'none'},f.models)
  assert.equal(changed.preview().grantKey,undefined)
  assert.throws(()=>changed.stage('member',prior))
  await changed.finish()
  assert.deepEqual(status().entries,[])
})

for(const native of [true,false])test('30,000 events are checked once across 100 approvals, '+(native?'ranged':'array')+' snapshots',async t=>{
  const {a,status,revoke}=await setup(t,native)
  const initial=a.ask()
  initial.stage()()
  await initial.finish()
  for(let i=0;i<10000;i++){
    a.push('tool/call',{callId:i,name:'pwsh'},false)
    a.push('approval/asked',{id:i,callId:i,toolName:'pwsh'},false)
    a.push('approval/decided',{id:i,outcome:'allowed-once'},false)
  }
  a.cost.read=0
  for(let i=0;i<100;i++){
    const q=a.ask()
    assert.equal(q.manual,false)
    await q.finish()
  }
  t.diagnostic(JSON.stringify(a.cost))
  assert.ok(a.cost.read<40000)
  assert.ok(a.cost.max<=32)
  const pending=a.ask('bash')
  a.push('approval/decided',{id:pending.id,outcome:'rejected'},false)
  assert.throws(pending.preview)
  await pending.finish('rejected')
  // An unpublished boundary cannot be jumped over even after a warm lookup.
  a.push('turn/end',{},false)
  const stale=a.ask()
  assert.ok(stale.manual)
  assert.throws(stale.preview)
  await stale.finish('rejected')
  revoke(status().entries[0])
})
