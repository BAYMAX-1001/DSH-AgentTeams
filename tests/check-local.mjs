import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'

// Opt-in test. Never open a production team or reuse a real conversation.
export async function checkLocal({api,save,model}){
  const members=[]
  for(const name of ['组长','甲方','乙方','校对']){
    const lead=!members.length
    members.push({id:await save({kind:'agent',name,provider:'lab',model,timeout:100,retries:0,
      role:'只执行验收指令，简短回答。',policy:lead?'custom':'none',tools:[],allowDelegate:lead})})
  }
  const team=await save({kind:'team',name:'本地回执测试',leader:members[0].id,members})
  const {workspaces}=await api('workspaceInfo')
  const {sessionId:session}=await api('bindWorkspace',{team,workspaceId:workspaces[0].id})
  const send=(text,requestId)=>api('sessionPost',{session,text,requestId})
  const wait=async runs=>{
    for(let n=0;n<360;n++){
      const data=await api('sessionInfo',{session})
      const rows=data.projects.filter(p=>runs.includes(p.run))
      if(rows.length===runs.length&&rows.every(p=>!['running','recovering','queued'].includes(p.status))){
        console.log(rows.map(p=>[p.name,p.model,p.receipt?.label,p.receipt?.code,p.receipt?.toolCount,p.receipt?.elapsedMs]))
        assert.ok(rows.every(p=>p.status==='done'&&p.receipt?.accepted&&p.receipt?.replySeq&&p.receipt.acceptedAt>0&&p.sessionId))
        return data
      }
      await delay(500)
    }
    assert.fail('Timed out waiting for local model')
  }
  const text='@甲方 只回答数字 17，@乙方 只回答数字 25，然后 @校对 将前两人的数字相加，只回答和。'
  const plan=await send(text,'local-1')
  assert.deepEqual(await send(text,'local-1'),plan)
  const runs=plan.steps.map(s=>s.run)
  const data=await wait(runs)
  assert.equal(data.projects.length,3)
  const replies=runs.map(run=>data.group.findLast(m=>m.kind==='reply'&&m.run===run)?.text.trim())
  console.log('Local parallel + relay',replies.map(t=>t?.slice(0,40)))
  assert.match(replies[2],/42/)
  const leader=await send('@组长 请立即用 group_self_check 工具对全体三位成员发起一次自测，等收到三个真实回执再汇总。','local-2')
  const probe=await wait([leader.run])
  const branches=probe.projects.filter(p=>p.parent===leader.run)
  console.log('Self-check receipts',branches.map(p=>[p.name,p.receipt?.label]))
  assert.equal(branches.length,3)
  assert.ok(branches.every(p=>p.receipt?.acceptedAt>0&&p.receipt.accepted&&p.status==='done'&&p.sessionId))
  const root={session,team,bindingId:probe.bindingId}
  const draft=await api('groupWorkflow',{...root,op:'draft',goal:'独立核对数字后再合计',tasks:[
    {id:'a',task:'请只输出数字 31。',member:members[1].id},
    {id:'b',task:'请只输出数字 29。',member:members[2].id},
    {id:'c',task:'把这次计划前置步骤 a、b 的两个数字相加，只输出总数。',member:members[3].id,after:['a','b']}]})
  assert.equal((await api('sessionInfo',{session})).projects.length,probe.projects.length)
  await api('groupWorkflow',{...root,...draft,op:'confirm',confirmed:true})
  for(let i=0;i<360;i++){
    const current=await api('sessionInfo',{session})
    const w=current.workflows.find(r=>r.id===draft.id)
    if(w.state==='done'){
      const rows=w.tasks.map(t=>current.projects.find(p=>p.run===t.run))
      assert.ok(rows.every(p=>p.status==='done'&&p.receipt?.acceptedAt>0&&p.execution?.actualModel===model&&p.sessionId))
      const evidence=w.tasks.map(t=>current.group.findLast(m=>m.run===t.run&&m.kind==='reply')?.text)
      console.log('Local approved plan + branch telemetry',evidence.map(s=>s?.slice(0,64)))
      assert.match(evidence[2],/60/)
      return
    }
    await delay(500)
  }
  assert.fail('Timed out waiting for approved plan')
}
