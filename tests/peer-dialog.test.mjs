import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as delay} from 'node:timers/promises'
import {Store} from '../plugin/store.js'
import {Flow} from '../plugin/flow.js'
import {restoreNodes} from '../plugin/control.js'
import {message,peerStart,peerAnswer,peerApply,projectTools,recordPeerAnswer} from '../plugin/peer-dialog.js'

const models=[{provider:'test',model:'local',efforts:[]}]
function setup(t,names=['A','B','C']){
  const dir=mkdtempSync(join(tmpdir(),'dsh-peer-dialog-'))
  const db=new Store(dir)
  const agent=name=>db.save({kind:'agent',provider:'test',model:'local',name},models)
  const lead=agent('负责人')
  const ids=Object.fromEntries(names.map(name=>[name,agent(name)]))
  const team=db.save({kind:'team',name:'团队',leader:lead,members:[lead,...Object.values(ids)].map(id=>({id}))},models)
  const snap=db.snapshot(team)
  const who=name=>snap.agents.find(a=>a.name===name)
  const flows=[]
  const flow=runtime=>{
    const f=new Flow(db,runtime)
    flows.push(f)
    return f
  }
  t.after(async()=>{
    for(const f of flows)await f.close()
    db.close()
    rmSync(dir,{recursive:true,force:true})
  })
  function scope(task,a,request,meta,signal){
    const session={id:'session-'+task.id+'-'+a.id}
    db.sql('INSERT OR IGNORE INTO links VALUES(?,?,?)',task.id,a.id,session.id)
    const tools=new Map()
    const agent={session,ctx:{tools:{register(tool){tools.set(tool.name,tool);return ()=>tools.delete(tool.name)}}}}
    const dispose=projectTools(db,agent,task,a,request,meta,signal)
    const call=(name,args={},callId=randomUUID(),actor=agent)=>tools.get(name).execute(args,{agent:actor,callId})
    const send=(member,text,intent,key)=>call('team_send',{member,text,...(intent?{intent}:{})},key)
    const inbox=async()=>JSON.parse(await call('team_inbox'))
    return {agent,tools,call,send,inbox,dispose}
  }
  function project(){
    const task={...db.begin(snap,null,{text:'本项目需求'}),snap}
    const p={run:task.run,round:1,context:'本项目需求',nodes:restoreNodes(names.map(name=>({
      id:ids[name],name,version:1,todo:'任务'+name,after:[]
    })))}
    db.sql("INSERT INTO projects(run,context,nodes,phase) VALUES(?,?,?,'work')",task.run,p.context,JSON.stringify(p.nodes))
    const save=()=>db.sql('UPDATE projects SET nodes=?,round=? WHERE run=?',JSON.stringify(p.nodes),p.round,task.run)
    const row=mailId=>db.get('SELECT * FROM project_mail WHERE id=?',mailId)
    const turn=(name,meta=peerStart(db,task,p,p.nodes.find(n=>n.name===name)).meta,key=randomUUID())=>{
      const controller=new AbortController()
      db.sql("INSERT OR REPLACE INTO stages VALUES(?,?,?,1,'running',?,1,?,'{}',NULL)",task.run,meta.slot,ids[name],key,Date.now())
      return {meta,key,controller,...scope(task,who(name),key,meta,controller.signal)}
    }
    return {task,p,turn,save,row}
  }
  return {db,ids,who,scope,project,team,flow}
}
const receipt=s=>s.match(/编号 ([0-9a-f-]{36})/)[1]
const aborted=signal=>signal.aborted?Promise.resolve():new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))
async function until(predicate){
  for(let i=0;i<250;i++){if(predicate())return;await delay(5)}
  assert.fail('expected task transition did not occur')
}

test('actual worker turns handle support and two follow-ups, then release the final result to dependants',async t=>{
  const {db,team,scope,flow}=setup(t)
  const questions=['请协助核对单位','如何舍入？','边界值是什么？']
  const responses=['以分为单位','小数向下取整','最大 999 分']
  const tasks=[{member:'A',task:'整理口径',after:[]},{member:'B',task:'复核',after:['A']},{member:'C',task:'检查',after:['B']}]
  const asked=[],replied=[],applied=[],visited=[],errors=[]
  let finalPrompt
  const f=flow({request:async(task,a,text,_pic,signal,key,meta)=>{
    if(text.includes('仅规划，不执行'))return {text:JSON.stringify({tasks})}
    if(text.includes('核对交付依据')){
      finalPrompt=text
      return {text:JSON.stringify({decision:'accept',answer:'已核对'})}
    }
    const {tools,send,inbox,call,dispose}=scope(task,a,key,meta,signal)
    try{
      visited.push(a.name)
      if(a.name==='A'&&meta.send){
        assert.match(text,/项目内协商/)
        assert.match(text,/@B/)
        assert.doesNotMatch(text,/复核/)
        assert.match(text,/求助、追问/)
        assert.deepEqual(tools.get('team_send').parameters.required,['member','text'])
        await assert.rejects(send('@负责人','禁止发给负责人'))
        await assert.rejects(send('@A','禁止自问'))
        await assert.rejects(send('@B','无前文的追问','followup'))
        const id=receipt(await send('@B',questions[0],'support','first'))
        asked.push(id)
        assert.equal(receipt(await send('B',questions[0],'support','first')),id)
        await assert.rejects(send('B',questions[0],'question','first'),/不一致/)
        assert.equal(receipt(await send('@B',questions[0],'support','replayed')),id)
        return {text:'当前草稿'}
      }
      if(meta.replyTo){
        const index=replied.length
        assert.equal(a.name,'B')
        assert.equal(meta.replyTo,asked[index])
        assert.ok(!tools.has('team_send'))
        assert.ok(text.includes(questions[index]))
        if(index===0)assert.match(text,/支援请求/)
        else for(const answer of responses.slice(0,index))assert.ok(text.includes(answer))
        const [current]=await inbox()
        assert.equal(current.mailId,meta.replyTo)
        assert.equal(current.turn,index+1)
        await assert.rejects(call('team_reply',{mailId:'wrong',text:'无效'}),/当前/)
        replied.push(meta.replyTo)
        if(index===1)return {text:responses[index]}
        const args={mailId:meta.replyTo,text:responses[index]}
        await call('team_reply',args)
        await call('team_reply',args)
        await assert.rejects(call('team_reply',{...args,text:'第二个不同答案'}))
        assert.equal((await inbox())[0].answer,null)
        return {text:'答复已提交'}
      }
      if(a.name==='A'){
        const index=applied.length
        assert.equal(meta.slot,'apply-'+asked[index])
        assert.ok(text.includes(responses[index]))
        applied.push(meta.slot)
        if(index<questions.length-1){
          assert.match(text,/可向原成员追问/)
          assert.equal(meta.followUp,asked[index])
          await assert.rejects(send('C','转给无关成员','followup'))
          const next=questions[index+1]
          const id=receipt(await send('@B',next,'followup'))
          asked.push(id)
          assert.equal(receipt(await send('B',next)),id)
          await assert.rejects(send('B','同时再问第二件事','followup'),/已追问/)
        }else{
          assert.equal(tools.has('team_send'),false)
          assert.match(text,/不再发问/)
        }
        return {text:'第'+(index+1)+'版完整交付'}
      }
      if(a.name==='B')assert.ok(text.includes('第3版完整交付'))
      if(a.name==='C'){
        assert.deepEqual(await inbox(),[])
        assert.ok(!text.includes(questions[0]))
      }
      return {text:a.name+'成果'}
    }catch(e){errors.push(e);throw e}
    finally{dispose();assert.equal(tools.size,0)}
  }})
  const id=f.start({owner:team,text:'核实计费'},models)
  await f.active.get(id)?.job
  if(errors.length)throw errors[0]
  const d=f.collab.decorate(db.detail(id))
  assert.equal(d.status,'done')
  assert.deepEqual(visited,['A','B','A','B','A','B','A','B','C'])
  assert.deepEqual(replied,asked)
  assert.equal(new Set(asked).size,3)
  assert.ok(finalPrompt.includes('第3版完整交付'))
  assert.equal(db.get("SELECT count(*) n FROM project_mail WHERE state='done'").n,3)
  const peers=d.messages.filter(m=>m.kind==='peer')
  assert.deepEqual(peers.map(m=>m.intent),['support','answer','followup','answer','followup','answer'])
  assert.deepEqual(peers.map(m=>m.turn),[1,1,2,2,3,3])
  assert.ok(peers.every(m=>m.dialogId===asked[0]&&m.round===1&&m.run===d.run&&m.model==='local'))
  for(let i=0;i<3;i++){
    const q=peers[2*i],a=peers[2*i+1]
    assert.equal(q.text,questions[i])
    assert.equal(a.text,responses[i])
    assert.equal(q.parentMailId,asked[i-1])
    assert.equal(a.replyTo,q.mailId)
    assert.equal(q.toSlot,a.fromSlot)
    assert.equal(q.fromSlot,a.toSlot)
    assert.deepEqual([q.name,q.to,a.name,a.to],['A','B','B','A'])
    assert.deepEqual([q.delivery,a.delivery],['已答复','已送达'])
  }
})

test('tool scope, session, run, round, recipient and task version are checked on every use',async t=>{
  const {db,project}=setup(t)
  const {task,p,turn,row,save}=project()
  const second=project()
  const a=turn('A')
  await assert.rejects(a.call('team_send',{member:'B',text:'冒名'},'test',{session:{id:'other'}}))
  await assert.rejects(a.send('B','x'.repeat(2001)))
  await assert.rejects(a.send('B',''))
  const mailId=receipt(await a.send('@B','只发给乙'))
  const m=row(mailId)
  assert.deepEqual(await second.turn('B').inbox(),[])
  assert.deepEqual(await turn('C').inbox(),[])
  const {meta}=peerAnswer(db,task,p,m)
  const forged=turn('C',{...meta,actorSlot:p.nodes[2].slot})
  await assert.rejects(forged.call('team_reply',{mailId,text:'抢答'}))
  const b=turn('B',meta)
  assert.equal((await b.inbox())[0].text,'只发给乙')
  db.sql("UPDATE project_mail SET state='cancelled' WHERE id=?",mailId)
  p.nodes[1].workerState='stopped'
  save()
  await assert.rejects(a.send('B','停止后发送'))
  await assert.rejects(b.call('team_reply',{mailId,text:'迟到'}))
  assert.equal(recordPeerAnswer(db,task,p,m,'迟到'),false)
  delete p.nodes[1].workerState
  p.nodes[1].version++
  save()
  await assert.rejects(a.send('B','旧版本发送'),/分工已变更/)
  assert.deepEqual(await a.inbox(),[])
  const retry=turn('A')
  const next=receipt(await retry.send('B','只发给乙'))
  assert.notEqual(next,mailId)
  assert.equal(db.detail(task.id).messages.at(-1).toVersion,2)
  await assert.rejects(a.send('C','旧请求'))
  const fresh=row(next)
  const secondReply=turn('B',peerAnswer(db,task,p,fresh).meta)
  const oldRound={...p}
  p.round++
  save()
  await assert.rejects(retry.inbox())
  await assert.rejects(secondReply.call('team_reply',{mailId:next,text:'上轮迟到'}))
  assert.equal(recordPeerAnswer(db,task,oldRound,fresh,'上轮迟到'),false)
  assert.deepEqual(await turn('B').inbox(),[])
  const active=turn('A')
  p.nodes[1].archived=true
  save()
  await assert.rejects(active.send('@B','历史成员'))
  active.controller.abort()
  await assert.rejects(active.send('C','已停止'))
  const current=turn('A')
  const stale=current.tools.get('team_send')
  current.dispose()
  await assert.rejects(stale.execute({member:'C',text:'已释放'},{agent:current.agent}))
  assert.equal(db.get("SELECT count(*) n FROM project_mail").n,2)
})

test('partial retries deduplicate by task and body, retain one reply, and do not reopen an answered question',async t=>{
  const {db,project}=setup(t)
  const {task,p,turn,row}=project()
  const first=turn('A')
  const mailId=receipt(await first.send('B','接口格式是什么？'))
  first.dispose()
  const retry=turn('A')
  assert.equal(receipt(await retry.send('@B','接口格式是什么？')),mailId)
  const m=row(mailId)
  const b=turn('B',peerAnswer(db,task,p,m).meta)
  await b.call('team_reply',{mailId,text:'JSON'})
  assert.equal((await retry.inbox())[0].answer,null)
  assert.equal(db.tx(()=>recordPeerAnswer(db,task,p,m,'已使用工具')),true)
  assert.equal(db.tx(()=>recordPeerAnswer(db,task,p,m,'重复')),false)
  await assert.rejects(b.call('team_reply',{mailId,text:'JSON'}))
  assert.equal((await retry.inbox())[0].answer,'JSON')
  const integrate=turn('A',peerApply(db,task,p,row(mailId)).meta)
  assert.equal(receipt(await integrate.send('B','接口格式是什么？')),mailId)
  assert.equal(db.get('SELECT count(*) n FROM project_mail').n,1)
  assert.equal(db.detail(task.id).messages.filter(m=>m.kind==='peer').length,2)
})

test('original custom tool permissions, live policy revocation and budget gates still apply',async t=>{
  const {db,ids,project}=setup(t)
  const {p,task,turn}=project()
  const policy=(name,policy,tools=[])=>db.save({...db.profiles().find(a=>a.id===ids[name]),policy,tools},models)
  policy('C','none')
  assert.equal(turn('C').tools.size,0)
  policy('A','custom',['team_inbox'])
  assert.deepEqual([...turn('A').tools.keys()],['team_inbox'])
  policy('A','custom',['team_send'])
  const a=turn('A')
  assert.deepEqual([...a.tools.keys()],['team_send'])
  assert.doesNotMatch(peerStart(db,task,p,p.nodes[0]).prompt,/team_inbox/)
  policy('A','none')
  await assert.rejects(a.send('B','撤销后调用'))
  policy('A','read')
  db.save({...db.profiles().find(x=>x.id===ids.B),budget:1},models)
  db.sql("INSERT INTO meter VALUES('test',1,1,?,?,?,'test','local',1,1,2,NULL)",task.id,task.snap.id,ids.B)
  await assert.rejects(a.send('B','预算不足'),/预算/)
  db.sql('DELETE FROM roster WHERE team=? AND agent=?',task.snap.id,ids.C)
  await assert.rejects(a.send('C','已移出团队'))
  assert.equal(db.get('SELECT count(*) n FROM project_mail').n,0)
})

test('the per-sender and shared round limits include support, user notes and cancelled requests',async t=>{
  const {db,who,project}=setup(t,['A','B','C','D','E','F'])
  const {task,p,turn}=project()
  const sendUser=i=>db.tx(()=>message(db,{id:task.id,snapshot:task.snap},p,'',who('F'),'备注'+i,'user-'+i))
  for(let i=0;i<6;i++)sendUser(i)
  assert.throws(()=>sendUser(6),/上限/)
  const a=turn('A')
  for(let i=0;i<3;i++)await a.send('F','求助'+i,'support')
  db.sql("UPDATE project_mail SET state='cancelled' WHERE src!=''")
  await assert.rejects(a.send('F','仍然超过上限'),/上限/)
  assert.equal(turn('A').tools.has('team_send'),false)
  const e=turn('E')
  for(const name of ['B','C']){
    const member=turn(name)
    for(let i=0;i<3;i++)await member.send('F','问题'+i)
  }
  await turn('D').send('F','最后一条')
  await assert.rejects(e.send('F','全局上限'),/上限/)
  assert.equal(turn('E').tools.has('team_send'),false)
  assert.equal(db.get('SELECT count(*) n FROM project_mail').n,16)
})

test('recovering mid-follow-up reuses the pending request and does not duplicate a question, reply or integration',async t=>{
  const {db,team,scope,flow}=setup(t,['A','B'])
  const tasks=[{member:'A',task:'提问',after:[]},{member:'B',task:'汇总',after:['A']}]
  let first,restored=false,review=''
  const pending=[],attempts=[]
  const runtime={request:async(task,a,text,_pic,signal,key,meta)=>{
    if(text.includes('仅规划，不执行'))return {text:JSON.stringify({tasks})}
    if(text.includes('核对交付依据')){
      review=text
      return {text:JSON.stringify({decision:'accept',answer:'通过'})}
    }
    const {send,dispose}=scope(task,a,key,meta,signal)
    try{
      if(a.name==='A'&&meta.send){
        first=receipt(await send('B','问题一'))
        return {text:'草稿'}
      }
      if(meta.replyTo)return {text:meta.replyTo===first?'答复一':'答复二'}
      if(a.name==='A'&&meta.followUp===first){
        attempts.push(key)
        pending.push(receipt(await send('B','问题二','followup')))
        if(!restored)await aborted(signal)
        return {text:'中间稿'}
      }
      return {text:a.name==='A'&&text.includes('答复二')?'恢复后的完整交付':'汇总'}
    }finally{dispose()}
  }}
  const f=flow(runtime)
  const id=f.start({owner:team,text:'检查恢复'},models)
  await until(()=>pending.length===1)
  await f.close()
  assert.equal(db.detail(id).status,'recovering')
  restored=true
  const next=flow(runtime)
  await next.recover()
  await next.active.get(id)?.job
  const d=next.collab.decorate(db.detail(id))
  assert.equal(d.status,'done')
  assert.equal(attempts.length,2)
  assert.equal(attempts[0],attempts[1])
  assert.equal(pending[0],pending[1])
  assert.equal(db.get("SELECT count(*) n FROM project_mail WHERE state='done'").n,2)
  assert.deepEqual(d.messages.filter(m=>m.kind==='peer').map(m=>m.text),['问题一','答复一','问题二','答复二'])
  assert.equal(d.stages.filter(s=>s.phase==='整合答复'&&s.state==='done').length,2)
  assert.match(review,/恢复后的完整交付/)
})

test('stopping a recipient during a follow-up cancels the pending integration and rejects late output after retry',async t=>{
  const {db,team,ids,scope,flow}=setup(t)
  const tasks=[{member:'A',task:'发起问题',after:[]},{member:'C',task:'准备',after:[]},{member:'B',task:'复核',after:['C']}]
  const release=Promise.withResolvers(),working=Promise.withResolvers()
  let sent=false,review='',retryInbox
  const f=flow({request:async(task,a,text,_pic,signal,key,meta)=>{
    if(text.includes('仅规划，不执行'))return {text:JSON.stringify({tasks})}
    if(text.includes('核对交付依据')){
      review=text
      return {text:JSON.stringify({decision:'accept',answer:'通过'})}
    }
    const {send,inbox,dispose}=scope(task,a,key,meta,signal)
    try{
      if(a.name==='C'){
        await Promise.race([release.promise,aborted(signal)])
        return {text:'准备就绪'}
      }
      if(a.name==='A'&&meta.send){
        await send('@B','请核对','support')
        return {text:'原始交付'}
      }
      if(meta.replyTo)return {text:'初步核对'}
      if(a.name==='A'){
        release.resolve()
        await Promise.race([working.promise,aborted(signal)])
        await send('@B','再核对一项','followup')
        sent=true
        await aborted(signal)
        return {text:'过期的整合成果'}
      }
      if(meta.actorVersion===1){
        working.resolve()
        await aborted(signal)
        return {text:'过期的复核成果'}
      }
      retryInbox=await inbox()
      return {text:'复核重试完成'}
    }finally{dispose()}
  }})
  const id=f.start({owner:team,text:'检查取消'},models)
  const detail=()=>f.collab.decorate(db.detail(id))
  const member=()=>detail().stages.find(s=>s.phase==='执行任务'&&s.agent===ids.B)
  const command=op=>{
    const {run,collab:{round,revision}}=detail()
    return f.collab.worker({id,run,round,revision,op,slot:member().slot,agent:ids.B})
  }
  await until(()=>sent&&member()?.canStop)
  command('stop')
  await until(()=>member()?.canRetry)
  assert.equal(db.get("SELECT count(*) n FROM project_mail WHERE state='cancelled'").n,2)
  command('retry')
  await f.active.get(id)?.job
  const d=detail()
  assert.equal(d.status,'done')
  assert.deepEqual(retryInbox,[])
  const messages=d.messages.filter(m=>m.kind==='peer')
  assert.equal(messages.length,3)
  assert.ok(messages.every(m=>m.delivery==='已取消'))
  assert.doesNotMatch(review,/过期的/)
  assert.match(review,/复核重试完成/)
  assert.match(review,/原始交付/)
})

test('a legacy v0.13 question can be answered and followed up without a schema migration',async t=>{
  const {db,project,ids}=setup(t)
  const {task,p,turn,row}=project()
  db.sql("INSERT INTO project_mail VALUES('old',?,1,?,?,?,NULL,'queued','legacy')",task.run,ids.A,ids.B,'旧问题')
  db.log(task.id,{run:task.run,kind:'peer',agentId:ids.A,name:'A',toId:ids.B,to:'B',text:'旧问题',mailId:'old'})
  const old=row('old')
  assert.match(peerAnswer(db,task,p,old).prompt,/第 1 问/)
  db.tx(()=>recordPeerAnswer(db,task,p,old,'真实答复'))
  const a=turn('A',peerApply(db,task,p,row('old')).meta)
  await a.send('B','继续问')
  const follow=db.detail(task.id).messages.at(-1)
  assert.deepEqual([follow.intent,follow.dialogId,follow.parentMailId,follow.turn],['followup','old','old',2])
})

test('two workers can ask each other at once without relaying quoted mentions or blocking downstream work',async t=>{
  const {db,team,flow,scope}=setup(t)
  const tasks=[{member:'A',task:'前端',after:[]},{member:'B',task:'后端',after:[]},{member:'C',task:'联调',after:['A','B']}]
  const busy=new Set(),errors=[]
  const f=flow({request:async(task,a,text,_pic,signal,key,meta)=>{
    if(text.includes('仅规划，不执行'))return {text:JSON.stringify({tasks})}
    if(text.includes('核对交付依据'))return {text:JSON.stringify({decision:'accept',answer:'通过'})}
    const {send,inbox,dispose}=scope(task,a,key,meta,signal)
    const other=a.name==='A'?'B':'A'
    try{
      assert.ok(!busy.has(a.id))
      busy.add(a.id)
      if(a.name==='C'){
        assert.deepEqual(await inbox(),[])
        assert.match(text,/A整合完成/)
        assert.match(text,/B整合完成/)
        return {text:'联调完成'}
      }
      if(meta.send){
        await send('@'+other,a.name+'的提问')
        return {text:'初稿。引用示例 @C 求助：不要真正发送'}
      }
      if(meta.replyTo){
        assert.ok(text.includes(other+'的提问'))
        assert.ok(!text.includes(a.name+'的提问'))
        return {text:a.name+'的答复'}
      }
      assert.ok(text.includes(other+'的答复'))
      return {text:a.name+'整合完成'}
    }catch(e){errors.push(e);throw e}
    finally{busy.delete(a.id);dispose()}
  }})
  const id=f.start({owner:team,text:'双向问答'},models)
  await f.active.get(id)?.job
  if(errors.length)throw errors[0]
  const d=f.collab.decorate(db.detail(id))
  assert.equal(d.status,'done')
  const letters=d.messages.filter(m=>m.kind==='peer')
  assert.equal(letters.length,4)
  assert.equal(new Set(letters.map(m=>m.dialogId)).size,2)
  assert.ok(letters.every(m=>m.to!=='C'))
})

test('an @ prefix cannot silently redirect mail to a different member with a colliding name',async t=>{
  const {project,ids}=setup(t,['A','B','@B'])
  const {turn,row}=project()
  const a=turn('A')
  await assert.rejects(a.send('@B','收件人不明确'),/歧义/)
  assert.equal(row(receipt(await a.send('B','普通姓名'))).dst,ids.B)
  assert.equal(row(receipt(await a.send('@@B','带前缀姓名'))).dst,ids['@B'])
})

test('a follow-up repeating the words of a separate topic keeps the correct thread',async t=>{
  const {db,project}=setup(t)
  const {task,p,turn,row}=project()
  const a=turn('A')
  const old=receipt(await a.send('B','依据是什么？'))
  const stock=receipt(await a.send('B','库存为零的商品显示吗？'))
  db.tx(()=>recordPeerAnswer(db,task,p,row(stock),'一直显示'))
  const integrate=turn('A',peerApply(db,task,p,row(stock)).meta)
  const id=receipt(await integrate.send('B','依据是什么？','followup'))
  assert.notEqual(id,old)
  assert.equal(receipt(await integrate.send('B','依据是什么？','followup')),id)
  assert.equal(db.detail(task.id).messages.find(m=>m.mailId===id).dialogId,stock)
})
