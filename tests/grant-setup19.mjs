import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'

export async function setup(t,previous){ const native=true
  const f=previous||fixture(t)
  f.user(previous?'next':'q','请让甲和乙分别测试第一项和第二项')
  const jobs=await f.send([item(previous?'第三项':'第一项','甲'),item(previous?'第四项':'第二项','乙')])
  await f.pending(previous?4:2)
  const group=f.room.group,m=group.monitor,g=m.toolGrants
  const base={session:'main',team:f.team,bindingId:group.current('main').bindingId}
  const status=()=>g.list(group.current('main'))
  const revoke=entry=>g.change({...base,op:'revoke',id:entry.id,version:status().version,confirmed:true})
  function actor(member){
    const {request,branch,task}=f.calls.findLast(c=>c.member.id===member)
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
    function push(type,data,observe=true,surfaceOp){
      const event={seq:events.length+(native?0:1),time:Date.now(),type,data,surfaceOp}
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
  return {a,b,revoke,status,g,f,jobs}
}
