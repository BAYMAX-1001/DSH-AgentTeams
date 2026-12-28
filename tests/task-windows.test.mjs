import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {Store,Notice} from '../plugin/store.js'
import {Attention} from '../plugin/attention.js'
import {Flow} from '../plugin/flow.js'
import {codeToolVeto} from '../plugin/source-policy.js'
import {files} from '../plugin/files.js'
import {TaskWindows} from '../plugin/task-windows.js'
import {TeamWorkspaces} from '../plugin/workspace.js'
import {saveBinding,locations} from '../plugin/browser-locations.js'
import {teamPresetId} from '../plugin/presets.js'

const models=['lead','member'].map(model=>({provider:'local',model,efforts:[]}))
const attachment=body=>({name:'same.txt',data:Buffer.from(body).toString('base64')})
async function fixture(t,request){
  const root=mkdtempSync(join(tmpdir(),'dsh-task-windows-'))
  const db=new Store(root)
  const member=name=>db.save({kind:'agent',name,provider:'local',model:name},models)
  const lead=member('lead'),worker=member('member')
  const team=name=>db.save({kind:'team',name,leader:lead,members:[{id:lead},{id:worker}]},models)
  const owner=team('shared team')
  const registry=new Map()
  for(const id of ['one','two','third']){
    const path=join(root,id)
    mkdirSync(path)
    registry.set(id,{id,path,sessionIds:[],async attachSession(session){this.sessionIds.push(session)}})
  }
  const calls=[],agents=new Map(),created=[]
  const workspaceRegistry={get:id=>registry.get(id),archivedSessionIds:[]}
  const ctx={workspaceRegistry,agents,sessions:{get:id=>agents.get(id)?.session,flush:async()=>true},sessionController:{
    async create({sessionId,workspaceId,agentPreset}){
      const header={id:sessionId,agentPreset,cwd:registry.get(workspaceId).path}
      assert.ok(!agents.has(sessionId))
      agents.set(sessionId,{id:sessionId,session:{id:sessionId,header}})
      created.push(sessionId)
      return {sessionId,agentPreset}
    },
    async resolveAgent(id){return {agent:agents.get(id)}},
    async rename(){}
  }}
  const runtime={ctx,async request(task,a,prompt,picture,signal,key,meta){
    const call={id:task.id,run:task.run,binding:task.workspaceBinding,parent:task.parentSession,a,prompt,meta,signal,key}
    calls.push(call)
    const text=await request?.(call)??(a.id===lead&&prompt.includes('"decision"')?
      JSON.stringify({decision:'accept',answer:'accepted-'+task.id}):'answer-'+a.name+'-'+task.id)
    return {text,provider:a.provider,model:a.model}
  }}
  const workspace=new TeamWorkspaces({db,ctx,presets:{ensureTeamById:async id=>teamPresetId(id)},sessions:{inspect:async id=>agents.get(id)?.session}})
  const flow=new Flow(db,runtime)
  const windows=flow.windows=new TaskWindows(flow,workspace)
  t.after(async()=>{await flow.close();db.close();rmSync(root,{recursive:true,force:true})})
  const [one,two]=await Promise.all(['one','two'].map(workspaceId=>workspace.bind({workspaceId,team:owner})))
  const third=await workspace.bind({workspaceId:'third',team:owner})
  const create=(session,text,extra={})=>windows.createTask({session,text,requestId:text,confirmed:true,...extra},models)
  const finish=async id=>{await flow.active.get(id)?.job;return windows.decorate(flow.live.decorate(flow.collab.decorate(db.detail(id))))}
  return {db,flow,workspace,windows,ctx,team,owner,lead,worker,created,calls,create,finish,
    one:one.session,two:two.session,third:third.session}
}
test('one team in three workspaces gets isolated task sessions, messages, attachments and source receipts',async t=>{
  const f=await fixture(t)
  const [a,b,c]=await Promise.all([
    f.create(f.one,'alpha',{title:'库存 A',file:attachment('alpha')}),
    f.create(f.two,'beta',{requestId:'alpha',file:attachment('beta')}),
    f.create(f.third,'private',{requestId:'alpha'})
  ])
  assert.equal(new Set([a.session,b.session,c.session]).size,3)
  for(const [task,source,text] of [[a,f.one,'alpha'],[b,f.two,'beta'],[c,f.third,'private']]){
    const d=await f.finish(task.id)
    assert.equal(d.status,'done',JSON.stringify(d.messages))
    assert.equal(d.window.sourceSession,source)
    assert.ok(f.calls.filter(c=>c.id===task.id).every(c=>c.parent===task.session&&c.binding===task.task.bindingId))
    const tasks=f.windows.listTasks({session:source})
    assert.deepEqual(tasks.tasks.map(x=>x.id),[task.id])
    assert.equal(tasks.receipts.length,1)
    assert.equal(tasks.receipts[0].text,'accepted-'+task.id)
    assert.equal(f.windows.listTasks({session:task.session}).currentTask.thread,task.id)
    if(text!=='private')assert.equal(readFileSync(join(d.cwd,'shared','same.txt'),'utf8'),text)
    assert.ok(d.messages.every(m=>m.run===task.run))
  }
  assert.equal(f.db.detail(a.id).title,'库存 A')
  assert.throws(()=>f.windows.guard({session:f.two,id:a.id,run:a.run}),/不属于/)
  assert.throws(()=>f.windows.guard({session:b.session,id:a.id,run:a.run}),/不属于/)
  assert.throws(()=>f.windows.guard({session:f.one,id:c.id,run:c.run},{read:true}),/不属于/)
  assert.throws(()=>f.flow.start({thread:a.id,text:'wrong context'},models),/原任务窗口/)
})
test('duplicate confirmations and open retries keep one request, task, DSH session and model run',async t=>{
  const f=await fixture(t)
  const [a,b]=await Promise.all([f.create(f.one,'work'),f.create(f.one,'work')])
  assert.equal(a.id,b.id)
  assert.equal(a.session,b.session)
  assert.equal(a.run,b.run)
  const d=await f.finish(a.id)
  assert.equal(d.status,'done')
  assert.equal(f.calls.length,2)
  const recreated=new TaskWindows(f.flow,f.workspace)
  const reopened=await recreated.openTask({session:f.one,thread:a.id})
  assert.equal(reopened.session,a.session)
  assert.equal(f.calls.length,2)
  assert.equal(f.created.length,4)
  await assert.rejects(f.create(f.one,'different',{requestId:'work'}),/相同/)
  f.windows.onSettled(a.id,a.run)
  assert.equal(recreated.listTasks({session:f.one}).receipts.length,1)
})
test('idle @ follow-ups continue the same task and deduplicate even after a new run was committed',async t=>{
  const f=await fixture(t)
  const a=await f.create(f.one,'work')
  await f.finish(a.id)
  const p={session:a.session,thread:a.thread,run:a.run,text:'@member repair',requestId:'next',windowRevision:1}
  const follow=await f.windows.followTask(p,models)
  const again=await f.windows.followTask(p,models)
  assert.equal(follow.thread,a.thread)
  assert.equal(again.run,follow.run)
  assert.notEqual(follow.run,a.run)
  assert.equal(follow.session,a.session)
  const d=await f.finish(a.id)
  assert.equal(d.status,'done')
  assert.equal(f.calls.length,3)
  assert.equal(f.calls.at(-1).a.id,f.worker)
  assert.match(f.calls.at(-1).prompt,/repair/)
  assert.equal(f.windows.listTasks({session:f.one}).receipts.length,2)
  assert.equal(f.windows.listTasks({session:f.one}).tasks.length,1)
  await assert.rejects(f.windows.followTask({...p,requestId:'different'},models),/轮次/)
  await assert.rejects(f.windows.followTask({...p,text:'do not replace'},models),/相同/)
  assert.equal(f.db.get('SELECT count(*) n FROM workspace_tasks').n,1)
})
test('a queued task accepts durable @ corrections without waking workers or affecting another task',async t=>{
  const release=Promise.withResolvers()
  const f=await fixture(t,async c=>{if(c.a.name==='member'&&!c.prompt.includes('third'))await release.promise})
  const a=await f.create(f.one,'one')
  const b=await f.create(f.one,'two')
  const c=await f.create(f.two,'third')
  try{
    assert.equal(c.task.queued,true)
    assert.equal(c.task.position,1)
    const p={session:c.session,thread:c.id,run:c.run,text:'@member queued-feedback',requestId:'q'}
    const sent=await f.windows.followTask(p,models)
    assert.equal(sent.delivery,'已排队')
    await f.windows.followTask(p,models)
    assert.equal(f.calls.filter(x=>x.id===c.id).length,0)
    assert.equal(f.db.get("SELECT count(*) n FROM workspace_task_requests WHERE kind='member'").n,1)
  }finally{release.resolve()}
  await Promise.all([a,b,c].map(x=>f.finish(x.id)))
  const d=await f.finish(c.id)
  assert.equal(d.status,'done',JSON.stringify(d.messages))
  const mail=d.messages.find(m=>m.mailId)
  assert.equal(mail.delivery,'已整合')
  assert.equal(f.calls.filter(x=>x.prompt.includes('queued-feedback')).length,1)
  assert.ok(f.calls.find(x=>x.prompt.includes('queued-feedback')).id===c.id)
  assert.equal(f.db.get('SELECT count(*) n FROM workspace_tasks').n,3)
})
test('an executing member receives one task-local correction, while a leader note stays off the worker prompt',async t=>{
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  const f=await fixture(t,async c=>{if(c.a.name==='member'&&!c.meta.slot.startsWith('apply-')){started.resolve();await release.promise}})
  const a=await f.create(f.one,'work')
  await started.promise
  try{
    const p={session:a.session,thread:a.id,run:a.run,text:'worker feedback',target:f.worker,requestId:'now'}
    const r=await f.windows.followTask(p,models)
    assert.ok(r.mailId)
    assert.equal((await f.windows.followTask(p,models)).mailId,r.mailId)
    const lead=await f.windows.followTask({...p,text:'private review note',target:f.lead,requestId:'review'},models)
    assert.ok(lead.mailId)
    assert.equal(f.db.detail(a.id).messages.find(m=>m.text==='private review note').mailId,lead.mailId)
    assert.equal(f.db.get('SELECT count(*) n FROM project_mail WHERE run=?',a.run).n,1)
  }finally{release.resolve()}
  const d=await f.finish(a.id)
  assert.equal(d.status,'done')
  assert.ok(f.calls.filter(c=>c.a.id===f.worker).every(c=>!c.prompt.includes('private review note')))
  assert.match(f.calls.find(c=>c.a.id===f.lead).prompt,/private review note/)
  assert.equal(d.messages.find(m=>m.text==='worker feedback').delivery,'已整合')
})
test('approval, task archive and restore reject stale writes and never rerun completed work',async t=>{
  const f=await fixture(t)
  const a=await f.create(f.one,'approve',{approval:true})
  const d=await f.finish(a.id)
  assert.equal(d.status,'approval')
  const p={session:f.one,thread:a.id,run:a.run,windowRevision:1,archived:true}
  assert.throws(()=>f.windows.archiveTask(p),/停止/)
  await f.windows.followTask({...p,text:'@member after-approval',requestId:'wait'},models)
  assert.equal(f.calls.length,0)
  f.flow.approve(a.id,a.run,d.waiting.slot,true)
  const final=await f.finish(a.id)
  assert.equal(final.waiting.slot,'final')
  assert.ok(f.calls.some(c=>c.prompt.includes('after-approval')))
  f.flow.approve(a.id,a.run,'final',true)
  await f.finish(a.id)
  const count=f.calls.length
  assert.equal(f.windows.archiveTask(p).task.archived,true)
  assert.throws(()=>f.windows.guard({...p,windowRevision:2}),/归档/)
  assert.throws(()=>f.windows.archiveTask({...p,archived:false}),/轮次/)
  assert.equal((await f.windows.openTask({session:f.one,thread:a.id})).task.archived,true)
  assert.equal(f.windows.archiveTask({...p,archived:false,windowRevision:2}).task.archived,false)
  assert.equal(f.calls.length,count)
})
test('only explicitly safe host failures use the task tab fallback, and retry reopens its reserved identity',async t=>{
  const f=await fixture(t)
  const real=f.workspace.taskSession.bind(f.workspace)
  f.workspace.taskSession=async()=>{throw Object.assign(new Notice('temporary'),{allowWorkspaceFallback:true})}
  const a=await f.create(f.one,'fallback')
  assert.equal(a.fallback,true)
  assert.equal(a.session,null)
  const d=await f.finish(a.id)
  assert.equal(d.status,'done')
  assert.ok(f.calls.every(c=>c.parent===f.one))
  f.workspace.taskSession=real
  const opened=await f.windows.openTask({session:f.one,thread:a.id})
  assert.equal(opened.fallback,false)
  assert.equal(opened.session,f.db.get('SELECT session FROM workspace_tasks WHERE thread=?',a.id).session)
  assert.equal(f.calls.length,2)
  f.workspace.taskSession=async()=>{throw new Notice('identity denied')}
  await assert.rejects(f.create(f.one,'must block'),/identity denied/)
  const failed=f.windows.listTasks({session:f.one}).tasks.find(x=>x.title==='must block')
  assert.equal((await f.finish(failed.id)).status,'blocked')
  assert.equal(f.calls.length,2)
})
test('recovery rebuilds a missing receipt from committed results and never routes it to a replacement workspace',async t=>{
  const f=await fixture(t)
  const a=await f.create(f.one,'original')
  await f.finish(a.id)
  f.db.sql('DELETE FROM workspace_task_outbox WHERE thread=?',a.id)
  const windows=new TaskWindows(f.flow,f.workspace)
  assert.equal(windows.listTasks({session:f.one}).receipts.length,1)
  const next=await f.workspace.bind({workspaceId:'one',team:f.team('replacement'),revision:1})
  assert.equal(windows.listTasks({session:next.session}).tasks.length,0)
  assert.equal(windows.listTasks({session:next.session}).receipts.length,0)
  await assert.rejects(windows.openTask({session:next.session,thread:a.id}))
  assert.equal((await windows.openTask({session:a.session,thread:a.id})).session,a.session)
})
test('same-run rework keeps task identity and returns a new receipt without replaying a prior-round mention',async t=>{
  const f=await fixture(t)
  const a=await f.create(f.one,'rework',{approval:true})
  const d=await f.finish(a.id)
  const p={session:a.session,thread:a.id,run:a.run,text:'@lead round-one-only',round:1,requestId:'first-round'}
  await f.windows.followTask(p,models)
  f.flow.approve(a.id,a.run,d.waiting.slot,true)
  await f.finish(a.id)
  f.flow.approve(a.id,a.run,'final',true)
  const first=await f.finish(a.id)
  assert.equal(first.status,'done')
  f.flow.collab.rework({id:a.id,run:a.run,round:1,revision:first.collab.revision,agent:f.worker,text:'revise delivery'})
  const second=await f.finish(a.id)
  assert.equal(second.window.round,2)
  assert.equal(second.window.windowRevision,first.window.windowRevision+1)
  await assert.rejects(f.windows.followTask({...p,requestId:'late-button'},models),/轮次/)
  f.flow.approve(a.id,a.run,second.waiting.slot,true)
  const final=await f.finish(a.id)
  f.flow.approve(a.id,a.run,final.waiting.slot,true)
  const done=await f.finish(a.id)
  assert.equal(done.status,'done')
  assert.equal(done.window.session,a.session)
  assert.throws(()=>f.windows.archiveTask({session:f.one,thread:a.id,run:a.run,windowRevision:first.window.windowRevision,archived:true}),/轮次/)
  assert.ok(f.calls.every(c=>c.id===a.id&&c.run===a.run&&c.parent===a.session))
  assert.equal(f.calls.filter(c=>c.prompt.includes('round-one-only')).length,1)
  assert.deepEqual(f.windows.listTasks({session:f.one}).receipts.map(r=>r.round),[2,1])
})
test('rejecting approval closes queued corrections without sending them to an unrelated next run',async t=>{
  const f=await fixture(t)
  const a=await f.create(f.one,'no work',{approval:true})
  const d=await f.finish(a.id)
  const p={session:a.session,thread:a.id,run:a.run,text:'@member cancelled instruction',requestId:'pending'}
  assert.equal((await f.windows.followTask(p,models)).delivery,'已排队')
  f.flow.approve(a.id,a.run,d.waiting.slot,false)
  assert.equal((await f.windows.followTask(p,models)).delivery,'未送达')
  assert.deepEqual(f.calls,[])
  assert.equal(f.windows.listTasks({session:f.one}).receipts[0].status,'rejected')
  await f.windows.followTask({...p,requestId:'after',text:'@lead new round'},models)
  await f.finish(a.id)
  assert.ok(f.calls.length)
  assert.ok(f.calls.every(c=>!c.prompt.includes('cancelled instruction')))
})
test('stale workspace identity, host archival and changed membership block fresh writes',async t=>{
  const f=await fixture(t)
  await assert.rejects(f.create(f.one,'mismatch',{workspaceId:'two'}),/轮次/)
  await assert.rejects(f.create(f.one,'stale',{bindingRevision:2}),/轮次/)
  assert.equal(f.db.get('SELECT count(*) n FROM workspace_tasks').n,0)
  const a=await f.create(f.one,'approval',{approval:true})
  const d=await f.finish(a.id)
  const p={session:f.one,thread:a.id,run:a.run,text:'@member check',requestId:'after-change'}
  f.ctx.workspaceRegistry.archivedSessionIds.push(a.session)
  await assert.rejects(f.windows.followTask(p,models),/归档/)
  f.ctx.workspaceRegistry.archivedSessionIds.pop()
  const team=f.db.profiles().find(r=>r.id===f.owner)
  f.db.save({...team,members:[{id:f.lead}]},models)
  await assert.rejects(f.windows.followTask(p,models),/已移出/)
  f.flow.approve(a.id,a.run,d.waiting.slot,true)
  assert.equal((await f.finish(a.id)).status,'blocked')
  assert.equal(f.calls.length,0)
})
test('stopping and resuming a queued project preserves one correction and the original window',async t=>{
  const release=Promise.withResolvers()
  const f=await fixture(t,async c=>{if(c.a.name==='member'&&c.prompt.includes('hold slot'))await release.promise})
  const a=await f.create(f.one,'hold slot one')
  const b=await f.create(f.one,'hold slot two')
  const c=await f.create(f.one,'queued third')
  const p={session:c.session,thread:c.id,run:c.run,text:'@member restored note',requestId:'recoverable'}
  try{
    assert.equal(c.task.queued,true)
    await f.windows.followTask(p,models)
    f.flow.stop(c.id)
    const stopped=await f.finish(c.id)
    assert.equal(stopped.status,'interrupted')
    assert.equal(f.calls.filter(x=>x.id===c.id).length,0)
    f.flow.windows=new TaskWindows(f.flow,f.workspace)
    f.flow.resume(c.id)
  }finally{release.resolve()}
  await Promise.all([a,b,c].map(x=>f.finish(x.id)))
  assert.equal(f.db.detail(c.id).status,'done')
  const receipt=await f.flow.windows.followTask(p,models)
  assert.equal(receipt.delivery,'已整合')
  assert.equal(receipt.sessionId,c.session)
  assert.ok(receipt.mailId)
  assert.deepEqual(f.calls.filter(x=>x.prompt.includes('restored note')).map(x=>x.id),[c.id])
  assert.equal(f.db.get("SELECT count(*) n FROM project_mail WHERE run=?",c.run).n,1)
})

test('a running code task keeps its source root when the main session changes repositories',async t=>{
  const f=await fixture(t)
  const room={db:f.db,workspace:f.workspace},r=f.workspace.route(f.one)
  const root=join(f.ctx.workspaceRegistry.get('two').path,'project')
  mkdirSync(root)
  const bind=p=>f.db.tx(()=>saveBinding(room,r,{confirmed:true,locationVersion:locations(room,r).locationVersion,scope:'session',...p}))
  bind({path:root})
  writeFileSync(join(root,'price.js'),'export const price = 1\n')
  const task=await f.create(f.one,'pinned',{target:f.worker,code:true})
  bind({repo:''})
  const d=await f.finish(task.id)
  assert.equal(d.status,'done')
  const file=join(d.cwd,'source','price.js')
  assert.equal(readFileSync(file,'utf8'),'export const price = 1\n')
  writeFileSync(file,'export const price = 2\n')
  const p={session:task.session,thread:task.thread,run:task.run}
  const pre=await f.windows.source.handle({...p,action:'sourcePreview'})
  await f.windows.source.handle({...p,action:'sourceApply',confirmed:true,revision:pre.revision})
  assert.equal(readFileSync(join(root,'price.js'),'utf8'),'export const price = 2\n')
  assert.throws(()=>readFileSync(join(r.workspace,'price.js')),/ENOENT/)
})

test('code tasks keep parallel copies separate and serialize competing merges to one file',async t=>{
  const f=await fixture(t)
  const root=f.ctx.workspaceRegistry.get('one').path
  const file=join(root,'price.js')
  writeFileSync(file,'export const price = 1\n')
  const [a,b]=await Promise.all(['first','second'].map(text=>f.create(f.one,text,{target:f.worker,code:true})))
  const results=await Promise.all([f.finish(a.id),f.finish(b.id)])
  assert.ok(f.calls.every(c=>c.prompt.includes('source/')))
  for(const [n,d] of results.entries()){
    assert.equal(d.window.code,true)
    assert.equal(d.status,'done',JSON.stringify(d.messages))
    assert.equal(readFileSync(join(d.cwd,'source','price.js'),'utf8'),'export const price = 1\n')
    writeFileSync(join(d.cwd,'source','price.js'),'export const price = '+(n+2)+'\n')
    assert.ok(!files(f.db,d).some(e=>e.path.includes('price')))
  }
  const source=f.windows.source
  const args=[a,b].map(t=>({session:t.session,thread:t.thread,run:t.run,action:'sourcePreview'}))
  const preview=await Promise.all(args.map(p=>source.handle(p)))
  assert.ok(preview.every(result=>result.checks[0].ok))
  await assert.rejects(source.handle({...args[0],session:b.session}))
  await assert.rejects(source.handle({...args[0],session:f.one}))
  const jobs=args.map((p,i)=>({...p,action:'sourceApply',confirmed:true,revision:preview[i].revision}))
  const first=source.handle(jobs[0])
  await assert.rejects(source.handle(jobs[0]),/正在处理/)
  assert.throws(()=>f.windows.archiveTask({...args[0],windowRevision:1,archived:true}),/正在处理/)
  const merged=await Promise.allSettled([first,source.handle(jobs[1])])
  assert.equal(merged[0].status,'fulfilled')
  assert.equal(merged[1].status,'rejected')
  assert.equal(readFileSync(file,'utf8'),'export const price = 2\n')
  const conflict=await source.handle(args[1])
  assert.ok(conflict.conflicts.length>0)
  const after=await source.handle(args[0])
  writeFileSync(file,'export const price = 99\n')
  await assert.rejects(source.handle({...args[0],action:'sourceRollback',confirmed:true,revision:after.revision}))
  assert.equal(readFileSync(file,'utf8'),'export const price = 99\n')
})

test('code task tool limits include inherited permissions and do not affect ordinary tasks',async t=>{
  const f=await fixture(t)
  const task=await f.create(f.one,'dev',{target:f.worker,code:true})
  const d=await f.finish(task.id)
  const ctx={workingDirectory:{get:()=>d.cwd}}
  const link={project:{active:true},thread:d.id,root:d.cwd}
  const check=(name,args,opts)=>codeToolVeto(ctx,f.db,link,{agent:{},name,arguments:args,...opts})
  for(const file_path of ['../project.js','source/../outside.txt','source/.git/HEAD','source/.env','shared/asset','source/a:ads','source/git~1/HEAD','other/foo'])
    assert.ok(check('write',{file_path}),file_path)
  for(const name of ['bash','skill','mcp__write','subagent','session_send'])assert.ok(check(name,{}))
  assert.ok(check('glob',{path:'../',file_path:'source/file'}))
  assert.ok(check('read',{file_path:'source/a.js'},{host:'remote'}))
  assert.equal(check('read',{file_path:'shared/sample'}),undefined)
  assert.equal(check('write',{file_path:'source/a.js'}),undefined)
  assert.equal(check('grep',{path:'source'}),undefined)
  assert.equal(check('team_inbox',{}),undefined)
  link.project.active=false
  assert.ok(check('write',{file_path:'source/a.js'}))
  link.thread='ordinary'
  assert.equal(check('bash',{}),undefined)
})

test('code preview rejects changed files, syntax errors and unbound roots',async t=>{
  const f=await fixture(t)
  const task=await f.create(f.one,'edit',{target:f.worker,code:true})
  const d=await f.finish(task.id)
  const path=join(d.cwd,'source','draft.js')
  const p={action:'sourcePreview',session:task.session,run:task.run,thread:task.id}
  const call=fields=>f.windows.source.handle({...p,...fields})
  writeFileSync(path,'export const x = 1')
  const clean=await call()
  assert.ok(clean.checks[0].ok)
  writeFileSync(path,'export const x = ')
  const apply=revision=>call({action:'sourceApply',revision,confirmed:true})
  await assert.rejects(apply(clean.revision),/变更/)
  const bad=await call()
  assert.ok(!bad.checks[0].ok)
  await assert.rejects(apply(bad.revision),/语法/)
  writeFileSync(path,'export const x = 2')
  const next=await call()
  f.db.sql('UPDATE workspace_bindings SET active=0 WHERE id=?',d.window.bindingId)
  await assert.rejects(apply(next.revision))
})

test('attention separates roots, persists reads, and never passes private text into a report',async t=>{
  const f=await fixture(t)
  const group=await f.create(f.one,'sensitive body',{title:'team delivery',target:f.worker})
  const mine=await f.create(f.third,'private body',{title:'my delivery',target:f.worker})
  const elsewhere=await f.create(f.two,'elsewhere',{target:f.worker})
  for(const item of [group,mine,elsewhere])await f.finish(item.id)
  let monitor=new Attention(f.windows)
  const call=(p={})=>monitor.handle({action:'attention',session:f.one,...p})
  monitor.tick()
  assert.equal(monitor.badge(f.one),1)
  const inbox=await call()
  assert.equal(inbox.alerts.length,1)
  assert.equal(inbox.daily[0].deliveries.length,1)
  assert.doesNotMatch(JSON.stringify(inbox),/my delivery|private body|sensitive body|elsewhere|answer-/)
  const a=inbox.alerts[0],p={thread:a.thread,token:a.token,run:a.run}
  await assert.rejects(call({session:f.third,...p,action:'attentionRead'}))
  await assert.rejects(call({session:f.two,...p,action:'attentionOpen'}))
  await assert.rejects(call({session:group.session}))
  await assert.rejects(call({session:f.one,bindingId:f.workspace.route(f.two).bindingId}))
  assert.equal((await call({...p,action:'attentionRead'})).unread,0)
  monitor=new Attention(f.windows)
  assert.equal((await call()).alerts[0].seen,true)
  assert.equal(monitor.badge(f.third),1)
  const cmd={session:group.session,thread:group.thread,run:group.run,requestId:'follow',text:'again',target:f.worker}
  const next=await f.windows.followTask(cmd,models)
  await f.finish(group.id)
  await assert.rejects(call({...p,action:'attentionOpen'}))
  const newer=await call()
  assert.equal(newer.daily[0].deliveries.length,2)
  assert.equal(newer.unread,1)
  assert.equal(newer.alerts[0].run,next.run)
  f.windows.archiveTask({session:f.one,thread:group.id,run:next.run,windowRevision:next.task.windowRevision,archived:true})
  const archived=await call()
  assert.equal(archived.alerts.length,0)
  assert.ok(archived.daily[0].deliveries.every(r=>r.archived))
  f.ctx.workspaceRegistry.archivedSessionIds.push(group.session)
  assert.equal((await call()).daily[0].deliveries.length,0)
  f.db.sql('UPDATE workspace_bindings SET active=0 WHERE id=?',group.task.bindingId)
  await assert.rejects(call())
})

test('workspace failures take precedence over completed reminders and retired bindings lose their badge',async t=>{
  const f=await fixture(t)
  const failed=await f.create(f.one,'needs review',{target:f.worker})
  const done=await f.create(f.one,'finished',{target:f.worker})
  await Promise.all([f.finish(failed.id),f.finish(done.id)])
  f.db.sql("UPDATE threads SET status='failed' WHERE id=?",failed.id)
  const monitor=new Attention(f.windows)
  const call=p=>monitor.handle({session:f.one,action:'attention',...p})
  const {alerts}=await call()
  assert.equal(alerts[0].kind,'failed')
  const {thread,run,token}=alerts[0]
  const after=await call({action:'attentionRead',thread,run,token})
  assert.equal(after.next,alerts[0].suggestion)
  assert.equal(monitor.badge(f.one),1)
  f.db.sql('UPDATE workspace_bindings SET active=0 WHERE id=?',failed.task.bindingId)
  assert.equal(monitor.badge(f.one),0)
})

test('scheduled scans catch slow requests and stale heartbeats but ignore queues, honour settings and roll over daily',async t=>{
  const f=await fixture(t)
  const done=await f.create(f.one,'work',{target:f.worker})
  await f.finish(done.id)
  let now=Date.now()
  const m=new Attention(f.windows,()=>now)
  const p={session:f.one,action:'watchSettings',slow:1,interval:1,revision:0}
  await m.handle(p)
  await assert.rejects(m.handle(p))
  await assert.rejects(m.handle({...p,revision:1,interval:-1}))
  const current=()=>f.db.get('SELECT * FROM workspace_alerts WHERE thread=?',done.id)
  const run=done.run
  const daily=()=>f.db.all('SELECT day FROM workspace_digest WHERE source=?',f.one)
  const available=()=>m.handle({session:f.one,action:'attention'})
  f.db.sql("UPDATE threads SET status='running' WHERE run=?",run)
  f.db.sql("UPDATE stages SET state='running' WHERE run=?",run)
  f.db.sql("UPDATE work_times SET started=?,ended=NULL WHERE run=?",now,run)
  m.tick()
  assert.equal(current().kind,'done')
  now+=61000
  m.tick()
  assert.equal(current().kind,'slow')
  now+=61000
  m.tick()
  assert.equal(current().kind,'stalled')
  f.flow.queueState=()=>({queued:true,paused:false})
  now+=61000
  m.tick()
  assert.equal(current(),undefined)
  f.flow.queueState=()=>({queued:false,paused:false})
  await m.handle({...p,interval:0,revision:1})
  const disabled=m.settings(f.one).checked
  f.db.sql("UPDATE threads SET status='blocked' WHERE run=?",run)
  now+=660000
  m.tick()
  assert.equal(m.settings(f.one).checked,disabled)
  assert.equal(m.badge(f.one),0)
  assert.equal((await available()).alerts[0].kind,'blocked')
  assert.equal(daily().length,1)
  const original=new Date()
  now=new Date(original.getFullYear(),original.getMonth(),original.getDate()+1,12).getTime()
  assert.equal((await available()).daily[1].deliveries.length,1)
  now+=8*86400000
  assert.ok((await available()).daily.every(d=>!d.deliveries.length))
  assert.equal(daily().length,0)
})
test('new approval stage renews an acknowledged reminder without altering the decision',async t=>{
  const f=await fixture(t)
  const job=await f.create(f.one,'review',{approval:true})
  const plan=await f.finish(job.id)
  const m=new Attention(f.windows)
  const view=()=>m.handle({action:'attention',session:f.one})
  const first=(await view()).alerts[0]
  assert.equal(first.kind,'approval')
  const mark={session:f.one,action:'attentionRead',token:first.token,thread:job.id,run:job.run}
  await m.handle(mark)
  assert.equal(f.db.detail(job.id).status,'approval')
  f.flow.approve(job.id,job.run,plan.waiting.slot,true,'')
  const last=await f.finish(job.id)
  assert.equal(last.waiting.slot,'final')
  await assert.rejects(m.handle(mark))
  const second=(await view()).alerts[0]
  assert.equal(second.seen,false)
  assert.notEqual(first.token,second.token)
  assert.match(second.suggestion,/交付/)
})

async function checkFixture(t,{code='module.exports=42',replace,build,tests}={}){
  const f=await fixture(t,c=>{
    if(c.prompt.includes('自动验证反馈')&&c.a.id===f.worker&&replace){
      const dir=f.db.detail(c.id).cwd
      writeFileSync(join(dir,'source',replace[0]),replace[1])
    }
  })
  const root=f.ctx.workspaceRegistry.get('one').path
  f.db.save({...f.db.profiles().find(p=>p.id===f.worker),policy:'custom',tools:['read','write','edit']},models)
  const put=(name,body)=>writeFileSync(join(root,name),body)
  put('package.json',JSON.stringify({scripts:{build:'node build.cjs',test:'node --test'}}))
  put('price.cjs',code)
  put('build.cjs',build||"require('node:fs').writeFileSync('dist/price.json', JSON.stringify(require('./price.cjs')))")
  put('price.test.cjs',tests||"require('node:test')('price',()=>require('node:assert/strict').equal(require('./dist/price.json'),42))")
  const v=f.windows.source.verify
  const settle=async id=>{
    for(let i=0;i<50;i++){
      await f.flow.active.get(id)?.job
      await v.jobs.get(id)?.promise
      if(!f.flow.active.has(id)&&!v.jobs.has(id))return v.history(id)
      await delay(10)
    }
    throw Error('verification stuck')
  }
  const scope=o=>({session:o.session,thread:o.id,run:o.run,windowRevision:f.windows.row(o.id).revision,confirmed:true})
  return {...f,root,settle,v,scope}
}

test('build in disposable copy, stop at failure, return one scoped repair and verify it before applying',async t=>{
  const f=await checkFixture(t,{code:'module.exports=0',replace:['price.cjs','module.exports=42']})
  const o=await f.create(f.one,'fix it',{code:true,verify:'repair'})
  const reports=await f.settle(o.id)
  assert.deepEqual(reports.map(r=>r.state),['passed','failed'],JSON.stringify(reports))
  assert.deepEqual(reports.map(r=>r.round),[2,1])
  assert.equal(reports[0].steps[1].passed,1)
  assert.ok(f.calls.some(c=>c.a.id===f.worker&&c.prompt.includes('自动验证反馈')&&c.prompt.includes('expected=42')))
  assert.equal(readFileSync(join(f.root,'price.cjs'),'utf8'),'module.exports=0')
  assert.equal(f.db.get("SELECT count(*) n FROM workspace_verifications").n,2)
  const action=f.scope(o),apply=p=>f.windows.source.handle({...action,...p})
  const review=await apply({action:'sourcePreview'})
  assert.equal(review.validation.state,'passed')
  assert.equal(review.files.length,1)
  assert.equal((await apply({action:'sourceApply',revision:review.revision})).state,'applied')
  assert.equal(readFileSync(join(f.root,'price.cjs'),'utf8'),'module.exports=42')
})

test('a failed test cannot approve a merge or start an unbounded repair',async t=>{
  const f=await checkFixture(t,{code:'module.exports=0',replace:['price.cjs','module.exports=1']})
  const o=await f.create(f.one,'still bad',{code:true,verify:'repair'})
  const history=await f.settle(o.id)
  assert.deepEqual(history.map(v=>v.state),['failed','failed'],JSON.stringify(history))
  assert.equal(f.calls.filter(c=>c.a.id===f.worker&&c.prompt.includes('自动验证反馈')).length,1)
  const action=f.scope(o),review=await f.windows.source.handle({...action,action:'sourcePreview'})
  await assert.rejects(f.windows.source.handle({...action,action:'sourceApply',revision:review.revision}),/未通过/)
  assert.equal(readFileSync(join(f.root,'price.cjs'),'utf8'),'module.exports=0')
  const alerts=(await new Attention(f.windows).handle({session:f.one,action:'attention'})).alerts
  assert.ok(alerts.some(a=>a.thread===o.id&&a.kind==='verification'))
})

test('verification cannot bypass approval enabled after the initial delivery',async t=>{
  const f=await checkFixture(t,{code:'module.exports=0',replace:['price.cjs','module.exports=42']})
  const o=await f.create(f.one,'check updated approval',{code:true})
  await f.finish(o.id)
  f.db.save({...f.db.profiles().find(p=>p.id===f.owner),approval:true},models)
  const args=f.scope(o),pre=await f.windows.source.handle({...args,action:'sourcePreview'})
  await f.v.handle({...args,action:'sourceVerify',ticket:pre.verify.ticket,revision:pre.revision,mode:'repair'})
  await f.settle(o.id)
  const d=f.db.detail(o.id)
  assert.equal(d.status,'approval')
  assert.equal(d.waiting.slot,'plan-2')
  assert.equal(f.calls.filter(c=>c.a.id===f.worker&&c.prompt.includes('自动验证反馈')).length,0)
})

test('automatic retest does not run changed test sources',async t=>{
  const f=await checkFixture(t,{code:'module.exports=0',replace:['price.test.cjs',"throw Error('must never run')"]})
  const o=await f.create(f.one,'test changes',{code:true,verify:'repair'})
  const history=await f.settle(o.id)
  assert.deepEqual(history.map(v=>v.state),['review','failed'])
  assert.equal(history[0].steps.length,0)
})

test('manual checks require a fresh scoped preview, explicit consent, and an unchanged verified revision',async t=>{
  const f=await checkFixture(t)
  const o=await f.create(f.one,'manual',{code:true})
  const d=await f.finish(o.id)
  assert.equal(f.v.latest(o.id),undefined)
  const file=join(d.cwd,'source','price.cjs')
  writeFileSync(file,'module.exports = 42')
  const args=f.scope(o),preview=()=>f.windows.source.handle({...args,action:'sourcePreview'})
  const pre=await preview()
  const input={...args,action:'sourceVerify',mode:'once',ticket:pre.verify.ticket,revision:pre.revision}
  for(const bad of [{session:f.one},{confirmed:false},{ticket:'old'},{windowRevision:0},{run:'old'},{mode:'shell'}])
    await assert.rejects(f.v.handle({...input,...bad}))
  await f.v.handle(input)
  assert.equal((await f.settle(o.id))[0].state,'passed')
  await assert.rejects(f.v.handle(input))
  writeFileSync(file,'module.exports = 43')
  const changed=await preview()
  await assert.rejects(f.windows.source.handle({...args,action:'sourceApply',revision:changed.revision}),/未通过/)
  await assert.rejects(f.create(f.one,'manual',{code:true,verify:'once'}))
  await assert.rejects(f.create(f.one,'normal',{verify:'repair'}))
})

test('cancel a verification, preserving both the actual source and the other task window',async t=>{
  const f=await checkFixture(t,{build:'setInterval(()=>{},500)'})
  const o=await f.create(f.one,'cancellable',{code:true,verify:'once'})
  await f.finish(o.id)
  const checkId=f.v.latest(o.id).id
  const cmd={...f.scope(o),action:'sourceCancel',checkId}
  await assert.rejects(f.v.handle({...cmd,checkId:checkId+1}))
  await f.v.handle(cmd)
  assert.equal((await f.settle(o.id))[0].state,'cancelled')
  assert.equal(f.windows.source.busy.size,0)
})
