import {readFileSync,writeFileSync,realpathSync} from 'node:fs'
import {join,relative} from 'node:path'
import {waitingProjects,letProjectsFinish,cancelledDispatched,projectsOverlap,projectsMixed,dispatch41,finishFirst41,leaderTurns,skillChecks} from './mock.mjs'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'

export async function checkWorkspace({home,team,a,b,lead,api,save,finish,boot,stop}){
  const loaded=JSON.parse(readFileSync(join(home,'agent-teams-local','last-loaded.json'),'utf8'))
  assert.equal(loaded.version,JSON.parse(readFileSync('plugin/package.json','utf8')).version)
  const author=await save({kind:'agent',name:'报告作者',provider:'lab',model:'vision',policy:'custom',tools:['read','write']})
  const otherTeam=await save({kind:'team',name:'另一组',leader:lead,members:[lead,a,b,author].map(id=>({id}))})
  const {workspaces}=await api('workspaceInfo')
  assert.ok(workspaces.length>=2)
  const [x,y]=workspaces
  await assert.rejects(api('bindWorkspace',{team,workspaceId:'not-registered'}))
  const bind={workspaceId:x.id,team}
  const [group,again]=await Promise.all([api('bindWorkspace',bind),api('bindWorkspace',bind)])
  const session=group.sessionId
  assert.ok(session&&group.bindingId)
  assert.equal(session,again.sessionId)
  const other=(await api('bindWorkspace',{team,workspaceId:y.id})).sessionId
  await assert.rejects(api('openWorkspace',{workspaceId:x.id,kind:'assistant'}))
  assert.notEqual(session,other)
  for(const [id,kind] of [[session,'team'],[other,'team']]){
    const who=await api('sessionInfo',{session:id})
    assert.equal(who.kind,kind)
    assert.equal(who.team,team)
    assert.equal(who.workspaceId,id===other?y.id:x.id)
  }
  console.log('Team roots, concurrent bind and retired private entry rejection OK')
  const create=(label,origin=session)=>({session:origin,title:label,confirmed:true,requestId:label,text:'为 '+label+' 设计字段'})
  await assert.rejects(api('createTask',{...create('no-confirmation',session),confirmed:false}))
  const [o,s,dup]=await Promise.all(['ORDER-A-9','STOCK-B-9','ORDER-A-9'].map(label=>api('createTask',create(label))))
  assert.equal(o.thread,dup.thread)
  assert.ok(o.sessionId&&s.sessionId&&!o.fallback&&!s.fallback)
  assert.notEqual(o.sessionId,s.sessionId)
  assert.notEqual(o.thread,s.thread)
  const [left,right]=await Promise.all([o,s].map(t=>finish(t.thread,t.sessionId)))
  for(const d of [left,right])assert.equal(d.status,'done')
  assert.ok(!left.links.some(l=>right.links.some(r=>l.session===r.session)))
  assert.equal(left.window.sessionId,o.sessionId)
  assert.equal(projectsOverlap,true)
  assert.equal(projectsMixed,false)
  assert.equal((await api('listTasks',{session})).tasks.length,2)
  assert.equal((await api('listTasks',{session:other})).tasks.length,0)
  assert.ok(!(await api('list')).threads.find(t=>t.id===o.thread))
  await assert.rejects(api('detail',{id:o.thread,session:s.sessionId}))
  await assert.rejects(api('detail',{id:o.thread,session:other}))
  await assert.rejects(api('start',{thread:o.thread,text:'do not bypass'}))
  await assert.rejects(api('followTask',{session:o.sessionId,thread:s.thread,run:s.run,text:'@开发 错误收件人',requestId:'wrong'}))
  const first=await api('sessionInfo',{session:o.sessionId})
  assert.equal(first.kind,'task')
  assert.ok(!JSON.stringify(first).includes('STOCK-B-9'))
  console.log('Native task windows, isolation and routing OK')
  const follow={session:o.sessionId,thread:o.thread,run:o.run,text:'@开发 只检查格式',requestId:'follow'}
  const more=await api('followTask',follow)
  assert.equal(more.thread,o.thread)
  assert.notEqual(more.run,o.run)
  assert.equal((await api('followTask',follow)).run,more.run)
  assert.equal((await finish(o.thread,o.sessionId)).status,'done')
  const archive={session,thread:s.thread,run:s.run,windowRevision:s.task.windowRevision,archived:true}
  const archived=await api('archiveTask',archive)
  assert.equal(archived.task.archived,true)
  await assert.rejects(api('followTask',{...follow,session:s.sessionId,thread:s.thread,run:s.run,requestId:'closed'}))
  await api('archiveTask',{...archive,archived:false,windowRevision:archived.task.windowRevision})
  assert.equal((await api('openTask',{session,thread:s.thread})).sessionId,s.sessionId)
  console.log('Same-thread follow-up, archive and isolation OK')
  const quick=await api('sessionPost',{session,text:'@开发 单独核对',requestId:'quick'})
  assert.equal((await finish(quick.thread,session)).status,'done')
  assert.ok(!(await api('list')).threads.some(t=>t.id===quick.thread))
  assert.ok(!(await api('sessionInfo',{session:other})).messages.length)
  const root={session,bindingId:group.bindingId,team}
  const groupInfo=()=>api('sessionInfo',{session})
  const notes=await api('groupMemory',{...root,op:'save',confirmed:true,scope:'group',title:'格式',text:'仅在此群核对字段'})
  assert.equal((await api('groupNotes',root)).items[0].id,notes.id)
  await assert.rejects(api('groupNotes',{...root,session:other}))
  const img={mediaType:'image/png',name:'test.png',data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='}
  const batch={...root,target:a,targetName:'看图',text:'查看图片，@开发 核对字段，然后 @编辑 汇总两份结果',image:img,requestId:'batch-26'}
  const [plan,replay]=await Promise.all([api('sessionPost',batch),api('sessionPost',batch)])
  assert.deepEqual(plan,replay)
  assert.deepEqual(plan.steps.map(s=>s.stage),[1,1,2])
  let batchInfo
  for(let i=0;i<120;i++){
    batchInfo=await groupInfo()
    if(batchInfo.projects.filter(p=>p.plan===plan.plan).every(p=>!['queued','running'].includes(p.status)))break
    await delay(200)
  }
  const sent=batchInfo.projects.filter(p=>p.plan===plan.plan)
  assert.equal(sent.length,3)
  assert.deepEqual(sent.map(p=>[p.status,p.receipt.accepted]),Array(3).fill(['done',true]))
  assert.equal(batchInfo.callChains.find(c=>c.key===plan.plan).nodes.length,3)
  const original=batchInfo.group.find(m=>m.run===plan.run&&m.kind==='user')
  assert.equal(original.media[0].name,img.name)
  const followImage=await api('sessionPost',{...root,requestId:'image-26',target:a,text:'复查原图',quote:{
    key:original.key,version:original.version,kind:'relay',indices:[0]}})
  const delivered=await finish(followImage.thread,session)
  assert.ok(delivered.messages.some(m=>m.kind==='reply'&&m.text.includes('image received')))
  const revise={...root,thread:followImage.thread,run:followImage.run,op:'rework',confirmed:true,text:'请补充摘要',
    version:(await groupInfo()).projects.find(p=>p.run===followImage.run).receipt.version}
  const revision=await api('groupControl',revise)
  await assert.rejects(api('groupControl',revise))
  assert.equal((await finish(revision.thread,session)).status,'done')
  assert.equal((await api('sessionInfo',{session:other})).projects.length,0)
  console.log('Team memory, concurrent mentions, serial handoff, image relay and branch rework OK')
  await assert.rejects(api('groupWorkflow',{...root,op:'draft',goal:'unapproved',tasks:[{id:'a',task:'read',member:a}]}),/400/)
  // Make two real in-flight local calls and stop a third project before it can dispatch.
  const held=await Promise.all(['A','B'].map(k=>api('createTask',{...create('QUEUE-HOLD-11-'+k),target:b})))
  try{
    for(let n=0;n<80&&waitingProjects<2;n++)await delay(80)
    assert.equal(waitingProjects,2)
    const cancelled=await api('createTask',{...create('QUEUE-CANCEL-11',other),target:b})
    assert.equal(cancelled.task.position,1)
    const next=await api('createTask',{...create('QUEUE-NEXT-11'),approval:true})
    assert.equal(next.task.position,2)
    await assert.rejects(api('stop',{id:cancelled.thread,session,run:cancelled.run}))
    await api('stop',{id:cancelled.thread,session:other,run:cancelled.run})
    assert.equal((await finish(cancelled.thread,other)).status,'interrupted')
    assert.equal((await api('detail',{id:next.thread,session})).window.position,1)
    letProjectsFinish()
    const plan=await finish(next.thread,session)
    assert.equal(plan.status,'approval')
    await assert.rejects(api('approve',{id:next.thread,session:other,run:next.run,slot:plan.waiting.slot,yes:true}))
    await api('approve',{id:next.thread,session:next.sessionId,run:next.run,slot:plan.waiting.slot,yes:true})
    const delivery=await finish(next.thread,next.sessionId)
    assert.equal(delivery.waiting.slot,'final')
    await api('approve',{id:next.thread,session,run:next.run,slot:delivery.waiting.slot,yes:true})
    assert.equal((await finish(next.thread,next.sessionId)).status,'done')
    assert.equal(cancelledDispatched,false)
    for(const project of held)assert.equal((await finish(project.thread,session)).status,'done')
  }finally{letProjectsFinish()}
  console.log('FIFO limit, safe cancellation, per-task planning and final approval OK')
  await assert.rejects(api('assistantOverview',{session}))
  await assert.rejects(api('assistantPlan',{session}))
  const watch=await api('attention',{session})
  assert.equal(watch.daily.length,7)
  assert.ok(watch.daily[0].deliveries.some(t=>t.thread===o.thread))
  assert.ok(!JSON.stringify(watch).includes('QUEUE-CANCEL-11'))
  await assert.rejects(api('attention',{session:o.sessionId}))
  const actionOf=a=>({session,thread:a.thread,run:a.run,token:a.token})
  const alert=watch.alerts.find(t=>t.thread===o.thread)
  await assert.rejects(api('attentionRead',{...actionOf(alert),session:other}))
  const marked=await api('attentionRead',actionOf(alert))
  assert.equal(marked.unread,watch.unread-1)
  assert.equal((await api('attentionOpen',actionOf(alert))).sessionId,o.sessionId)
  const dialog=await api('createTask',create('DIALOG-16'))
  const chat=await finish(dialog.thread,dialog.sessionId)
  assert.equal(chat.status,'done')
  const peers=chat.messages.filter(m=>m.kind==='peer')
  assert.deepEqual(peers.map(m=>m.intent),['support','answer','followup','answer'])
  assert.equal(new Set(peers.map(m=>m.dialogId)).size,1)
  assert.ok(chat.tools.some(t=>t.name==='team_send'&&t.state==='done'),JSON.stringify(chat.tools))
  assert.ok(chat.stageHistory.some(s=>s.phase==='整合答复'&&s.result))
  console.log('Receipt isolation, attention and two real DSH peer exchanges OK')
  const job=await api('createTask',create('STOP-WORKER-16'))
  const target={id:job.thread,session:job.sessionId,run:job.run}
  const until=async condition=>{
    let d
    for(let i=0;i<120;i++){
      d=await api('detail',target)
      if(condition(d))return d
      await delay(100)
    }
    throw Error(JSON.stringify([d.status,d.stages.map(s=>[s.name,s.state,s.canStop,s.canRetry]),d.messages.at(-1)?.text]))
  }
  const running=await until(d=>d.stages.some(s=>s.agent===a&&s.canStop)&&d.stages.some(s=>s.agent===b&&s.state==='done'))
  const command=(d,op)=>({...target,round:d.collab.round,revision:d.collab.revision,windowRevision:d.window.revision,
    slot:d.stages.find(s=>s.agent===a&&s.phase==='执行任务').slot,agent:a,op})
  const single=command(running,'stop')
  await assert.rejects(api('worker',{...single,session}))
  await api('worker',single)
  await assert.rejects(api('worker',single))
  const stopped=await until(d=>d.stages.some(s=>s.agent===a&&s.canRetry))
  assert.ok((await api('attention',{session})).alerts.some(m=>m.kind==='stopped'&&m.thread===job.thread))
  await api('worker',command(stopped,'retry'))
  const retried=await finish(job.thread,job.sessionId)
  assert.equal(retried.status,'done')
  assert.ok(retried.stageHistory.some(s=>s.state==='stopped'))
  assert.equal(retried.stageHistory.filter(s=>s.agent===b&&s.phase==='执行任务').length,1)
  console.log('Single DSH worker stop, drain, retry, unaffected sibling and step history OK')
  await save({...(await api('list')).profiles.find(p=>p.id===lead),allowDelegate:true})
  const draft=await api('groupWorkflow',{...root,op:'draft',goal:'分步核对标题',tasks:[
    {id:'a',task:'核对标题',member:a,kind:'verify',acceptance:['可读']},
    {id:'b',task:'给出核对说明',member:b,after:['a']}]})
  const readPlan=async()=> (await groupInfo()).workflows.find(w=>w.id===draft.id)
  assert.equal((await readPlan()).tasks.length,0)
  const startPlan={...draft,...root,op:'confirm',confirmed:true}
  await assert.rejects(api('groupWorkflow',{...startPlan,session:other}))
  await api('groupWorkflow',startPlan)
  await assert.rejects(api('groupWorkflow',startPlan))
  const firstCheck=(await readPlan()).tasks[0]
  assert.equal((await finish(firstCheck.thread,session)).status,'done')
  const [passed,queued]=(await readPlan()).tasks
  assert.equal(passed.quality.status,'pending')
  assert.equal(queued.run,undefined)
  const report=(await groupInfo()).projects.find(r=>r.run===passed.run)
  assert.equal(report.execution.run,passed.run)
  assert.ok((await api('groupOverview',{...root,history:true})).items.some(r=>r.run===passed.run))
  await api('groupQuality',{...root,run:passed.run,version:passed.quality.version,confirmed:true,evidence:['测试用例核对通过']})
  let ready
  for(let i=0;i<60;i++){
    ready=await readPlan()
    if(ready.state==='done')break
    await delay(150)
  }
  assert.equal(ready.state,'done')
  assert.equal(ready.tasks[1].member,b)
  assert.equal((await api('sessionInfo',{session:other})).workflows.length,0)
  console.log('Plan approval, branch telemetry, evidence, owner history and isolated dependency release OK')
  const add=await api('createTask',create('APPEND-16'))
  const extended=await finish(add.thread,add.sessionId)
  assert.equal(extended.status,'done',JSON.stringify(extended.messages.slice(-1)))
  assert.ok(extended.stages.some(s=>s.todo==='复核金额'&&s.state==='done'))
  assert.ok(extended.stages.some(s=>s.archived&&s.name==='开发'))
  console.log('Leader extension and preserved previous work OK')
  const project=workspaces.find(w=>relative(join(home,'agent-teams-local/workspaces/rooms',team),realpathSync(w.path))==='')
  assert.ok(project,'only use the temporary team workspace')
  const origin=project.id===x.id?session:other
  const input=join(project.path,'project.json')
  writeFileSync(input,'{"version":1}',{flag:'wx'})
  await save({...(await api('list')).profiles.find(p=>p.id===b),policy:'custom',tools:['read','write']})
  const codeJob={...create('COPY-13',origin),target:b,code:true}
  const code=await api('createTask',codeJob)
  await assert.rejects(api('createTask',{...codeJob,code:false}))
  const task=await finish(code.thread,code.sessionId)
  assert.equal(task.status,'done',JSON.stringify(task.messages.slice(-1)))
  assert.equal(task.window.code,true)
  const cwd=join(home,'agent-teams-local/workspaces/teams',team,code.thread)
  const copy=join(cwd,'source','project.json')
  assert.ok(task.tools.some(e=>e.name==='read'&&e.path==='source/project.json'&&e.state==='done'))
  assert.ok(task.tools.some(e=>e.name==='read'&&!e.path&&e.state==='denied'))
  assert.ok(!JSON.stringify(task.tools).includes('outside.txt'))
  assert.ok(task.audit.some(e=>e.action==='工具完成'&&e.detail==='read'),JSON.stringify(task.audit))
  assert.ok(task.audit.some(e=>e.action==='拒绝工具'&&e.detail.includes('副本')),JSON.stringify(task.audit))
  assert.equal(readFileSync(join(cwd,'source','worker.js'),'utf8'),'export const valid = true\n')
  assert.equal(readFileSync(copy,'utf8'),'{"version":1}')
  const action={session:code.sessionId,thread:code.thread,run:code.run}
  const preview=()=>api('sourcePreview',action)
  await assert.rejects(api('sourcePreview',{...action,session:origin}))
  await assert.rejects(api('sourcePreview',{...action,run:'old'}))
  await assert.rejects(api('download',{session:code.sessionId,id:code.thread,path:'source/project.json'}))
  writeFileSync(copy,'broken')
  const bad=await preview()
  assert.equal(bad.checks[0].ok,false)
  await assert.rejects(api('sourceApply',{...action,revision:bad.revision,confirmed:true}))
  writeFileSync(copy,'{"version":2}')
  const review=await preview()
  assert.equal(review.checks[0].ok,true)
  assert.ok(review.files[0].diff.includes('version'))
  assert.equal(readFileSync(input,'utf8'),'{"version":1}')
  await assert.rejects(api('sourceApply',{...action,revision:review.revision}))
  const applied=await api('sourceApply',{...action,revision:review.revision,confirmed:true})
  assert.equal(applied.state,'applied')
  assert.equal(readFileSync(input,'utf8'),'{"version":2}')
  await assert.rejects(api('followTask',{...action,requestId:'no-overwrite',text:'再修改'}))
  console.log('Isolated source, invalid syntax, confirmation and apply OK')
  await stop();await boot()
  await assert.rejects(api('sourceRollback',{...action,revision:applied.revision,confirmed:true}))
  const undo=await preview()
  assert.equal(undo.state,'applied')
  const reverted=await api('sourceRollback',{...action,revision:undo.revision,confirmed:true})
  assert.equal(reverted.state,'rolledback')
  assert.equal(readFileSync(input,'utf8'),'{"version":1}')
  assert.equal(readFileSync(copy,'utf8'),'{"version":2}')
  console.log('Preview expires on restart, durable rollback and retained copy OK')
  const health=await api('checkMembers',{session,bindingId:group.bindingId,confirmed:true})
  assert.ok(health.members.length===4&&health.members.every(m=>m.result==='有响应'),JSON.stringify(health))
  await assert.rejects(api('checkMembers',{session:other,bindingId:group.bindingId,confirmed:true}))
  console.log('DSH model checks scoped to active team OK')
  writeFileSync(join(project.path,'package.json'),JSON.stringify({scripts:{build:'node build.cjs',test:'node --test'}}),{flag:'wx'})
  writeFileSync(join(project.path,'build.cjs'),"const fs=require('node:fs');fs.writeFileSync('dist/answer.json',JSON.stringify(require(fs.existsSync('corrected.cjs')?'./corrected.cjs':'./first.cjs')))",{flag:'wx'})
  writeFileSync(join(project.path,'answer.test.cjs'),"require('node:test')('answer',()=>require('node:assert/strict').equal(require('./dist/answer.json'),42))",{flag:'wx'})
  const suite=await api('createTask',{...create('VERIFY-17',origin),code:true,verify:'repair'})
  let inspected
  for(let i=0;i<180;i++){
    await delay(160)
    inspected=await api('detail',{session:suite.sessionId,id:suite.thread})
    if(inspected.window.validation?.state==='passed'||inspected.status==='blocked')break
  }
  assert.deepEqual(inspected.verifications.map(v=>v.state),['passed','failed'],JSON.stringify([inspected.status,inspected.verifications,inspected.messages.slice(-2)]))
  assert.equal(inspected.verifications[0].steps[1].passed,1)
  assert.equal(inspected.window.round,2)
  assert.equal(inspected.stageHistory.filter(s=>s.agent===a&&s.phase==='执行任务').length,1)
  assert.throws(()=>readFileSync(join(project.path,'corrected.cjs')),{code:'ENOENT'})
  console.log('DSH build, real assertion failure, local code repair, passing retest and no automatic merge OK')
  await assert.rejects(api('openWorkspace',{workspaceId:x.id,kind:'assistant'}))
  assert.equal((await api('openWorkspace',{workspaceId:x.id})).sessionId,session)
  assert.equal((await api('openTask',{session,thread:o.thread})).sessionId,o.sessionId)
  await assert.rejects(api('bindWorkspace',{workspaceId:x.id,team:otherTeam,revision:0}))
  const changed=await api('bindWorkspace',{workspaceId:x.id,team:otherTeam,revision:group.revision})
  assert.notEqual(changed.sessionId,session)
  await assert.rejects(api('createTask',create('old-root')))
  assert.equal((await api('listTasks',{session:changed.sessionId})).tasks.length,0)
  await assert.rejects(api('openWorkspace',{workspaceId:x.id,kind:'assistant'}))
  assert.equal('assistantId' in await api('sessionInfo',{session:changed.sessionId}),false)
  console.log('Workspace restore, rebinding and obsolete owner rejection OK')
  const reportRoot={session:changed.sessionId,team:otherTeam,bindingId:changed.bindingId}
  const filed=await api('sessionPost',{...reportRoot,text:'@报告作者 FILE-38',requestId:'md-38'})
  assert.equal((await finish(filed.thread,reportRoot.session)).status,'done')
  const meta=(await api('sessionInfo',{session:reportRoot.session})).group.find(m=>m.kind==='reply'&&m.run===filed.run)
  assert.equal(meta.media?.[0]?.name,'报告 38.md')
  const request={...reportRoot,key:meta.key,run:meta.run,version:meta.version,index:0}
  const file=await api('groupFile',request)
  assert.equal((await api('groupFileLocation',request)).relativePath,'deliverables/报告 38.md')
  assert.ok((await api('qqSessions')).sessions.some(s=>s.id===reportRoot.session))
  assert.ok((await api('channelSessions')).sessions.some(s=>s.id===reportRoot.session))
  const first49=await api('sessionInfo',{session:reportRoot.session,protocol:1})
  assert.equal(first49.format,'full')
  const poll49=()=>api('sessionInfo',{session:reportRoot.session,protocol:1,revision:first49.revision})
  const stable49=await poll49()
  assert.ok(['delta','same'].includes(stable49.format))
  assert.equal(Buffer.from(file.data,'base64').toString(),'# 交付报告\n\n**完成**')
  await assert.rejects(api('groupFile',{...request,session:other}))
  await api('groupMark',{...request,op:'delete',confirmed:true})
  const changed49=await poll49()
  assert.equal(changed49.format,'delta')
  assert.ok(changed49.delta.group.some(m=>m?.key===meta.key&&m.deleted))
  console.log('Channel targets and withdrawal through incremental room snapshots OK')
  await assert.rejects(api('groupFile',request))
  await assert.rejects(api('groupFileLocation',request))
  console.log('DSH Web groupFile authorized Markdown delivery, cross-session isolation and deletion OK')
  const view=()=>api('sessionInfo',{session:reportRoot.session})
  const before=await view()
  const self={...reportRoot,target:lead,text:'请你亲自处理这段话，不要分给别人。',requestId:'owner-40'}
  const posted=await api('sessionPost',self)
  assert.equal(posted.mainSession,reportRoot.session)
  assert.equal(posted.thread,undefined)
  let after
  for(let i=0;i<80;i++){
    after=await view()
    if(after.group.some(m=>m.agent===lead&&m.key.startsWith('a:')&&!before.group.some(old=>old.key===m.key)))break
    await delay(125)
  }
  assert.deepEqual(await api('sessionPost',self),posted)
  assert.equal(after.group.filter(m=>m.mine&&m.text.includes(self.text)).length,1)
  assert.ok(after.group.some(m=>m.agent===lead&&m.key.startsWith('a:')&&!before.group.some(old=>old.key===m.key)))
  assert.equal(after.callChains.length,before.callChains.length)
  console.log('DSH Web leader answered once in original main conversation, without a worker branch OK')
  const post41=tag=>api('sessionPost',{...reportRoot,target:lead,text:'请让报告作者执行 ASK41-'+tag,requestId:'async41-'+tag})
  const wait41=async (label,check)=>{
    let state
    for(let n=0;n<100;n++){
      state=await view()
      if(check(state.group))return state.group
      await delay(125)
    }
    assert.fail(label+' '+JSON.stringify(state.group.map(m=>[m.kind,m.text?.slice(0,35)])))
  }
  const answered=(messages,t)=>messages.some(m=>m.agent===lead&&m.key.startsWith('a:')&&m.text.includes(t))
  try{
    await post41('A')
    await wait41('first main turn did not release',ms=>dispatch41.waiting&&answered(ms,'ACK41-A'))
    await post41('B')
    const early=await wait41('second result not summarized',ms=>answered(ms,'SUMMARY41-B'))
    assert.ok(dispatch41.overlap&&dispatch41.waiting)
    assert.ok(!answered(early,'SUMMARY41-A'))
  }finally{finishFirst41()}
  const complete41=await wait41('late result not summarized',ms=>answered(ms,'SUMMARY41-A'))
  for(const tag of ['A','B']){
    const user=complete41.find(m=>m.mine&&m.text.includes('ASK41-'+tag))
    const summaries=complete41.filter(m=>m.agent===lead&&m.text.includes('SUMMARY41-'+tag))
    assert.ok(user)
    assert.equal(summaries.length,1)
    assert.equal(summaries[0].replyTo,user.key)
    assert.equal(complete41.filter(m=>m.kind==='reply'&&m.text.includes('RESULT41-'+tag)).length,1)
  }
  console.log('DSH Web async same-member overlap, distinct results B before A, original anchors OK')
  const plan42=(op,params)=>api('groupWorkflow',{...reportRoot,...params,op})
  const proposed=await plan42('draft',{goal:'检查分支间的文件引用',tasks:[
    {id:'first',member:author,task:'FILE-38'},
    {id:'parallel',member:b,task:'核对文案'},
    {id:'review',member:b,after:['first'],task:'核对附件'},
    {id:'final',member:lead,after:['parallel','review'],task:'汇总附件与文案'}
  ]})
  const done42=async()=>{
    let w
    for(let i=0;i<140;i++){
      w=(await view()).workflows.find(v=>v.id===proposed.id)
      if(w.state==='done')return w
      await delay(150)
    }
    assert.fail(JSON.stringify(w.tasks.map(t=>[t.id,t.status,t.reason])))
  }
  await plan42('confirm',{...proposed,confirmed:true})
  const original42=await done42()
  const first42=original42.tasks[0].run
  const preview42=await plan42('previewRerun',{id:original42.id,version:original42.version,run:first42,includeSource:false})
  assert.deepEqual(preview42.affected.map(t=>t.id),['review','final'])
  assert.equal(preview42.source.files[0].name,'报告 38.md')
  const confirm42={id:original42.id,version:original42.version,run:first42,includeSource:false,token:preview42.token}
  await assert.rejects(plan42('rerun',confirm42))
  await plan42('rerun',{...confirm42,confirmed:true,note:'请复核交付'})
  await assert.rejects(plan42('rerun',{...confirm42,confirmed:true}))
  const revised42=await done42()
  assert.deepEqual(revised42.tasks.map(t=>t.versions.length),[1,1,2,2])
  assert.deepEqual(revised42.tasks.map((t,i)=>t.run===original42.tasks[i].run),[true,true,false,false])
  const listed42=await view()
  assert.deepEqual(listed42.projects.find(p=>p.run===revised42.tasks[3].run).parents,
    [original42.tasks[1].run,revised42.tasks[2].run])
  assert.deepEqual(listed42.projects.find(p=>p.run===original42.tasks[3].run).parents,
    [original42.tasks[1].run,original42.tasks[2].run])
  console.log('DSH Web preview, pinned file version and selective workflow rerun OK')
  await api('sessionPost',{...reportRoot,target:lead,text:'ASK44-REVIEW 请报告作者给出数值，交看图复核后汇总。',requestId:'cross-check-44'})
  const group44=await wait41('review did not return to its original request',ms=>answered(ms,'SUMMARY44-OK'))
  const root44=group44.find(m=>m.mine&&m.text.includes('ASK44-REVIEW'))
  const summary44=group44.filter(m=>m.text.includes('SUMMARY44-OK')&&m.key.startsWith('a:'))
  assert.equal(summary44.length,1)
  assert.equal(summary44[0].replyTo,root44.key)
  const report44=await view()
  const branches44=report44.projects.filter(p=>p.anchor===root44.key)
  assert.equal(branches44.length,2)
  const initial44=branches44.find(p=>p.member===author)
  const verified44=branches44.find(p=>p.member===a)
  assert.equal(verified44.execution.followupOf,initial44.run)
  assert.equal(initial44.execution.leaderReview.action,'review')
  assert.equal(initial44.execution.leaderReview.nextRun,verified44.run)
  assert.equal(verified44.execution.leaderReview.action,'accept')
  assert.equal(group44.filter(m=>m.kind==='reply'&&m.anchor===root44.key).length,2)
  console.log('DSH Web two different workers, leader review, acceptance, original root and single summary OK')
  await checkLeaderHandover({api,save,boot,stop,x,b})
}

export async function checkLeaderHandover({api,save,boot,stop,x,b}){
  // Use the ordinary save and chat paths. The model server can check the
  // actual provider request independently of what sessionInfo displays.
  const profile=async id=>(await api('list')).profiles.find(row=>row.id===id)
  const first=await save({kind:'agent',name:'交接甲',role:'ROLE492-A',provider:'lab',model:'coder'})
  const second=await save({kind:'agent',name:'交接乙',role:'ROLE492-C',provider:'lab',model:'coder'})
  const fixed=await save({kind:'team',name:'交接组',leader:first,members:[first,second,b].map(id=>({id}))})
  const ws=await api('workspaceInfo',{workspaceId:x.id})
  const binding=await api('bindWorkspace',{workspaceId:x.id,revision:ws.bindings[0]?.revision,team:fixed})
  const sid=binding.sessionId
  async function request(label,target,model,persona){
    const previous=await api('sessionInfo',{session:sid})
    assert.equal(previous.canPost,true)
    assert.equal(previous.leader,target)
    const id='HANDOVER492-'+label
    const posted=await api('sessionPost',{session:sid,target,text:id,requestId:id})
    assert.equal(posted.mainSession,sid)
    for(let i=0;i<80;i++){
      await delay(125)
      const data=await api('sessionInfo',{session:sid})
      if(data.group.some(m=>m.key.startsWith('a:')&&!previous.group.some(old=>old.key===m.key))){
        assert.deepEqual(leaderTurns.at(-1),{model,persona,history:true})
        return data
      }
    }
    assert.fail('missing leader response '+label)
  }
  await request('one',first,'coder','ROLE492-A')
  await save({...await profile(first),name:'交接甲改名',model:'vision',role:'ROLE492-B'})
  await request('two',first,'vision','ROLE492-B')
  const transfer=async()=>[{team:fixed,revision:(await profile(fixed)).revision,successor:second}]
  await api('save',{profile:{...await profile(first),enabled:false},successors:await transfer()})
  assert.equal((await profile(fixed)).leader,second)
  assert.equal((await profile(first)).enabled,false)
  assert.equal((await api('openWorkspace',{workspaceId:x.id})).sessionId,sid)
  const third=await request('three',second,'coder','ROLE492-C')
  assert.deepEqual(third.group.filter(m=>m.key.startsWith('a:')).map(m=>m.name),['交接甲','交接甲改名','交接乙'])
  // stop() kills the disposable server, so allow DSH to finish its turn and flush first.
  await delay(1200)
  await save({...await profile(first),enabled:true})
  await save({...await profile(fixed),leader:first})
  await api('remove',{profile:await profile(first),successors:await transfer()})
  assert.equal(await profile(first),undefined)
  assert.equal((await profile(fixed)).leader,second)
  assert.equal((await api('sessionInfo',{session:sid})).canPost,true)
  await stop()
  await boot()
  assert.equal((await api('openWorkspace',{workspaceId:x.id})).sessionId,sid)
  const restored=await request('four',second,'coder','ROLE492-C')
  assert.deepEqual(restored.group.filter(m=>m.key.startsWith('a:')).map(m=>m.name),['交接甲','交接甲改名','交接乙','交接乙'])
  console.log('Same DSH session across live role/model changes, leader replacement, removal and restart OK')
  for(const [label,mode,skills,want] of [['empty','selected',[],'denied'],['named','selected',['official-plugins'],'host'],['all','inherit',[],'host']]){
    await save({...await profile(b),policy:'inherit',skillMode:mode,skills})
    const n=skillChecks.length
    const req='SKILL493-'+label
    const job=await api('sessionPost',{session:sid,target:b,text:req,requestId:req})
    let status
    for(let i=0;i<80;i++){
      const p=(await api('sessionInfo',{session:sid})).projects.find(p=>p.thread===job.thread)
      status=p?.status
      if(status==='done'||status==='blocked')break
      await delay(125)
    }
    assert.equal(status,'done',label)
    assert.deepEqual(skillChecks.slice(n),[want],label)
  }
  console.log('DSH worker: skill allowlist and inherited skills checked separately from tools')
}
