import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture,item} from './dispatch-fixture.mjs'
import {agentPresetId} from '../plugin/presets.js'
import {prepare} from '../plugin/files.js'
import {dispatch} from '../plugin/index.js'
import {Notice} from '../plugin/store.js'
import {teamRounds37} from '../frontend/chat/round-index.mjs'
import {leaderInbox80} from '../frontend/panel/inbox-model.mjs'
import {deliveryArchive82,filterDeliveries46} from '../frontend/delivery/file-index.mjs'

const sessions=['main','other']
const current=status=>['running','approval','recovering'].includes(status)
const route=(f,session)=>({session,team:f.team,bindingId:f.room.workspace.route(session).bindingId})
const api=(f,action,p)=>dispatch(f.db,f.flow,null,{...p,action},{team:f.room})
async function view(f,session='main'){
  const data=await f.room.sessionInfo(session)
  const index=teamRounds37(data)
  return {index,inbox:leaderInbox80(data,index,current),archive:deliveryArchive82(data,index)}
}

// Exercise the worker tool with a retried call ID, shared by every branch.
async function report(f,{branch,task,request,member,signal},text){
  const session={id:branch,header:{id:branch,origin:'side',parentSession:task.parentSession,cwd:f.db.detail(task.id).cwd,
    agentPreset:agentPresetId(member.id)},snapshotEvents:()=>[]}
  const tools=new Map(),agent={session,ctx:{tools:{register(d){tools.set(d.name,d);return ()=>tools.delete(d.name)}}}}
  const dispose=f.room.group.install(agent,{task,request,signal})
  try{
    const post=()=>tools.get('group_progress').execute({text},{agent,signal,callId:'same-progress'})
    await Promise.all([post(),post()])
  }finally{dispose()}
}

test('two sessions retry 24 concurrent requests without duplicating approvals, progress or active work',async t=>{
  const f=fixture(t)
  const commands=Array.from({length:24},(_,i)=>{
    const session=sessions[i%2]
    return {...route(f,session),requestId:'batch-'+Math.floor(i/2),approval:i%4<2,target:f.a,text:'核对库存'}
  })
  const submit=cmd=>f.room.sessionPost(cmd.session,cmd)
  const jobs=await Promise.all(commands.flatMap(cmd=>[submit(cmd),submit(cmd)]))
  const unique=commands.map((cmd,i)=>{
    assert.deepEqual(jobs[2*i],jobs[2*i+1])
    return {...cmd,...jobs[2*i],progress:cmd.session+' 已核对 '+cmd.requestId}
  })
  assert.equal(new Set(unique.map(j=>j.run)).size,24)
  await Promise.all(unique.filter(j=>j.approval).map(f.wait))
  await f.pending(12)
  const running=unique.filter(j=>!j.approval)
  await Promise.all(running.map(j=>report(f,f.calls.find(c=>c.task.run===j.run),j.progress)))
  const snapshots=await Promise.all(sessions.map(s=>view(f,s)))
  for(const [i,{index,inbox}] of snapshots.entries()){
    assert.equal(index.rounds.size,12)
    assert.equal(inbox.pending.length,6)
    assert.equal(inbox.tracking.length,6)
    for(const job of unique.filter(j=>j.session===sessions[i])){
      const anchor='r:'+job.run
      const card=(job.approval?inbox.pending:inbox.tracking).find(c=>c.anchor===anchor)
      assert.ok(card,job.progress)
      assert.equal(card.round.prompt.thread,job.thread)
      assert.deepEqual(card.rows.map(r=>r.p.run),[job.run])
      const messages=index.feeds.get(anchor).items.filter(m=>m.kind==='progress')
      assert.deepEqual(messages.map(m=>m.text),job.approval?[]:[job.progress])
      if(!job.approval){
        assert.equal(index.owners.get(messages[0].key),card.round)
        assert.equal(card.rows[0].p.execution.progress,job.progress)
      }
    }
  }
  await Promise.all(running.toReversed().map(j=>f.deliver(j,j.progress+' 完成')))
  for(const [i,session] of sessions.entries()){
    const {index,inbox}=await view(f,session)
    assert.equal(inbox.tracking.length,0)
    assert.equal(inbox.pending.length,6)
    assert.equal(snapshots[i].inbox.tracking.length,6)
    for(const j of running.filter(j=>j.session===session)){
      const round=index.rounds.get('r:'+j.run)
      assert.equal(round.complete,true)
      assert.equal(round.people.get(f.a).text,j.progress+' 完成')
    }
  }

  // Both roots used the same request ID. Only one should advance to final approval.
  const [chosen,twin]=unique
  f.flow.approve(chosen.thread,chosen.run,'plan',true)
  await f.pending(13)
  await f.deliver(chosen,'等待最终审批')
  for(const [job,slot] of [[chosen,'final'],[twin,'plan']]){
    const {inbox}=await view(f,job.session)
    const card=inbox.pending.find(c=>c.anchor==='r:'+job.run)
    assert.equal(card.rows[0].p.waiting.slot,slot)
  }
  f.flow.approve(chosen.thread,chosen.run,'final',true)
  await f.wait(chosen)
  assert.equal((await view(f,'main')).inbox.pending.length,5)
  assert.equal((await view(f,'other')).inbox.pending.length,6)
})

const filename='同名简报.md'
async function publish(f,job,text){
  const {task}=f.calls.find(c=>c.task.run===job.run)
  writeFileSync(join(prepare(f.db,task),'deliverables',filename),text)
  await f.deliver(job,'已完成 deliverables/'+filename)
}

const read=async(f,session,edition)=>{
  const {key,version,run,index}=edition.f
  const file=await api(f,'groupFile',{...route(f,session),key,version,run,index})
  return Buffer.from(file.data,'base64').toString()
}
const folder=(archive,key)=>archive.find(([name,versions])=>name===filename&&versions[0].folder.key===key)[1]

test('same-name revisions keep their request, session and bytes across withdrawal and loss of access',async t=>{
  const f=fixture(t)
  const [first,other,second]=await Promise.all(['main','other','main'].map((session,i)=>
    f.room.sessionPost(session,{...route(f,session),text:'生成简报',target:f.a,requestId:i<2?'same':'next'})))
  await f.pending(3)
  await publish(f,second,'第二份')
  await publish(f,other,'其他会话')
  await publish(f,first,'第一份')
  const next=await f.act(first,'rework',{text:'修改第一份'})
  await f.pending(4)
  const {inbox:{tracking}}=await view(f)
  assert.deepEqual(tracking.map(c=>[c.anchor,c.rows.map(r=>r.p.run)]),[['r:'+first.run,[next.run]]])
  await publish(f,next,'第一份修订')
  const {archive}=await view(f)
  const [latest,base]=folder(archive,'r:'+first.run)
  const [peer]=folder(archive,'r:'+second.run)
  const [remote]=folder((await view(f,'other')).archive,'r:'+other.run)
  assert.deepEqual(filterDeliveries46(archive,filename,'many').groups.map(([,vs])=>vs.map(v=>v.f.ordinal)),[[3,2]])
  assert.deepEqual([peer.f.ordinal,remote.f.ordinal],[1,1])
  assert.deepEqual(await Promise.all([latest,base,peer].map(v=>read(f,'main',v))),['第一份修订','第一份','第二份'])
  await assert.rejects(read(f,'main',remote),Notice)
  await assert.rejects(read(f,'other',latest),Notice)
  const request={...route(f,'main'),key:base.f.key,version:base.f.version,op:'delete',confirmed:true}
  await api(f,'groupMark',request)
  await assert.rejects(read(f,'main',base),Notice)
  const fresh=await view(f)
  assert.equal(filterDeliveries46(fresh.archive,filename,'many').groups.length,0)
  assert.deepEqual(folder(fresh.archive,'r:'+first.run).map(v=>v.f.ordinal),[3])
  f.ctx.workspaceRegistry.archivedSessionIds.push('main')
  await assert.rejects(read(f,'main',latest),Notice)
  assert.equal(await read(f,'other',remote),'其他会话')
  f.ctx.workspaceRegistry.archivedSessionIds.length=0
  await f.restart()
  assert.equal(await read(f,'main',latest),'第一份修订')
  await assert.rejects(read(f,'main',base),Notice)
})

test('revoking a session during parallel downloads blocks only that copy of a matching upload',async t=>{
  const f=fixture(t)
  for(const session of sessions){
    const file={type:'file',attachment:{name:filename,attachmentId:session,bytes:Buffer.byteLength(session)}}
    f.ctx.agents.get(session).session.snapshotEvents=()=>[
      {type:'user/message',time:1,data:{id:'same',source:{kind:'user'},content:[file]}}
    ]
  }
  const reads=[]
  const store={async *readFileStream(ref){
    reads.push(ref.attachmentId)
    const bytes=Buffer.from(ref.attachmentId)
    yield bytes.subarray(0,1)
    if(ref.attachmentId==='main')f.ctx.workspaceRegistry.archivedSessionIds.push('main')
    yield bytes.subarray(1)
  }}
  f.ctx.get=name=>name==='attachments'?store:undefined
  const [left,right]=await Promise.all(sessions.map(async session=>{
    const [edition]=folder((await view(f,session)).archive,'u:same')
    const {key,index,ordinal,version}=edition.f
    return {...route(f,session),key,index,ordinal,version}
  }))
  const download=p=>api(f,'groupSharedFile',p)
  await assert.rejects(download({...left,bindingId:right.bindingId}),Notice)
  assert.equal(reads.length,0)
  const [,other]=await Promise.all([assert.rejects(download(left),Notice),download(right)])
  assert.deepEqual(reads.sort(),sessions)
  assert.equal(Buffer.from(other.data,'base64').toString(),'other')
})

test('a pre-acceptance database reopens with its original replies and independently confirmable deliveries',async t=>{
  const f=fixture(t),jobs=[]
  for(const id of ['east','west']){
    f.user(id,'分区简报 '+id)
    jobs.push(...await f.send([item('制作简报')]))
  }
  await f.pending(2)
  await f.end('已分工')
  for(const job of jobs.toReversed()){
    await publish(f,job,job.anchor)
    await f.end('交付 '+job.anchor)
  }
  // v0.77 had the same persisted media and dispatch tables but no user acceptance table.
  f.db.db.exec('DROP TABLE group_user_acceptance')
  await f.restart()
  const {index,inbox,archive}=await view(f)
  assert.deepEqual(inbox.ready.map(r=>r.anchor).sort(),['u:east','u:west'])
  for(const job of jobs){
    const [edition]=folder(archive,job.anchor)
    assert.equal(edition.f.run,job.run)
    assert.equal(await read(f,'main',edition),job.anchor)
    const round=index.rounds.get(job.anchor)
    assert.equal(index.messages.get(round.summary).text,'交付 '+job.anchor)
    assert.equal(round.prompt.delivery80.revision,0)
  }
  const {version,revision}=index.rounds.get('u:east').prompt.delivery80
  const confirm={...route(f,'main'),anchor:'u:east',version,revision,op:'close',confirmed:true}
  await assert.rejects(api(f,'confirmDelivery',{...confirm,anchor:'u:west'}),Notice)
  await api(f,'confirmDelivery',confirm)
  await f.restart()
  const restored=await view(f)
  assert.deepEqual(restored.inbox.pending.map(c=>c.anchor),['u:west'])
  assert.equal(folder(restored.archive,'u:east')[0].folder.closed,true)
  assert.equal(folder(restored.archive,'u:west')[0].folder.pending,true)
  assert.equal(f.calls.length,2)
  assert.equal(f.notices.length,2)
  assert.deepEqual(f.db.all('PRAGMA foreign_key_check'),[])
})
