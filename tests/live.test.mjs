import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Store,Notice} from '../plugin/store.js'
import {LiveWork} from '../plugin/live.js'
import {Branches} from '../plugin/branches.js'
import {charge} from '../plugin/policy.js'

function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'dsh-live-'))
  const db=new Store(dir)
  const key='side-1'
  const agent={id:key,status:'idle',session:{id:key,seq:0,header:{id:key,origin:'side',parentSession:'root',agentPreset:'preset',cwd:dir}},inbox:{nextTurn:[],nextStep:[]}}
  const ctx={agents:new Map([[key,agent]]),sessions:{flush:async()=>{}},workspaceRegistry:{archivedSessionIds:[]}}
  const branches=new Branches(ctx,db)
  const handle={agent,dispose:()=>ctx.agents.delete(key)}
  const a={id:'A'}
  branches.register(handle,a)
  db.sql("INSERT INTO threads VALUES('T','O','test',0,'{}','done','R',NULL)")
  db.sql("INSERT INTO links VALUES('T','A',?)",key)
  db.sql("INSERT INTO jobs(run,thread) VALUES('R','T')")
  db.sql("INSERT INTO projects(run,nodes,phase) VALUES('R','[]','work')")
  db.sql("INSERT INTO project_mail VALUES('M','R',1,'','A','说明',NULL,'queued','unique')")
  db.sql("INSERT INTO live_mail VALUES('M','request',?,'accepted')",key)
  const live=new LiveWork(db)
  t.after(async()=>{await branches.close();db.close();rmSync(dir,{recursive:true,force:true})})
  return {db,ctx,agent,branches,handle,key,live}
}

test('a pending live instruction must match the exact run, session, request and subsequent reply',t=>{
  const {live,db,key}=fixture(t)
  const msg={type:'user/message',data:{source:{kind:'user',rpcId:'M'}},seq:7}
  const reply={type:'assistant/message',seq:8}
  const verify=(...events)=>live.verify('R','request',key,events)
  for(const args of [['other','request',key],['R','other',key],['R','request','other']]){
    assert.throws(()=>live.verify(...args,[msg,reply]),/外部消息/)
  }
  assert.throws(()=>verify({...msg,data:{source:{kind:'user',rpcId:'external'}}},reply),/外部消息/)
  assert.throws(()=>verify(msg,msg,reply),/外部消息/)
  assert.throws(()=>verify(msg),/尚未得到/)
  assert.throws(()=>verify({...reply,seq:6},msg),/尚未得到/)
  const applied=verify(msg,reply)
  assert.deepEqual(applied,['M'])
  const state=()=>db.get("SELECT state FROM project_mail WHERE id='M'").state
  assert.equal(state(),'queued')
  live.finish('R','S','different',{applied})
  assert.equal(state(),'queued')
  live.finish('R','S','request',{applied})
  assert.equal(state(),'done')
})

test('live metrics ignore duplicate model events, hide unexpected errors and retain user-facing notices',t=>{
  const {live,db,key}=fixture(t)
  live.start('R','S','A','request')
  db.sql("INSERT INTO stages VALUES('R','S','A',1,'running','request',1,0,'{}',NULL)")
  const event={seq:9,data:{usage:{totalTokens:21},message:{source:{model:'M',provider:'P'}}}}
  for(let i=0;i<2;i++)charge(db,key,event,{thread:'T',owner:'O',agent:'A'})
  const metrics=()=>live.decorate({run:'R',messages:[],stages:[{slot:'base',stageSlot:'S'}]}).stages[0].stats
  assert.equal(metrics().tokens,21)
  live.failed('R','S',new Error('do not display'))
  assert.doesNotMatch(metrics().error,/do not display/)
  live.failed('R','S',new Notice('操作超时'))
  assert.equal(metrics().error,'操作超时')
  live.start('R','S','A','retry')
  assert.equal(metrics().error,null)
  live.finish('R','S','retry',{tokens:12})
  assert.equal(metrics().tokens,12)
})

test('idle sweep releases only owned side agents after 15 minutes and retains session history',async t=>{
  const {db,ctx,branches,key}=fixture(t)
  const start=branches.find(key).updated
  await branches.sweep(start+899999)
  assert.ok(ctx.agents.has(key))
  await branches.sweep(start+900000)
  assert.equal(ctx.agents.has(key),false)
  assert.equal(branches.state(key).canWake,true)
  assert.equal(db.get("SELECT session FROM links WHERE thread='T'").session,key)
  assert.equal(db.get('SELECT count(*) n FROM events').n,1)
})

test('busy, queued, archived, unowned and running branches cannot be put to sleep',async t=>{
  const {db,ctx,agent,branches,key}=fixture(t)
  const refused=async()=>{
    assert.equal(branches.state(key).canSleep,false)
    await assert.rejects(branches.power(key,'sleep'))
    assert.ok(ctx.agents.has(key))
  }
  agent.status='running';await refused();agent.status='idle'
  for(const q of [agent.inbox.nextStep,agent.inbox.nextTurn]){q.push({});await refused();q.pop()}
  ctx.workspaceRegistry.archivedSessionIds.push('root');await refused();ctx.workspaceRegistry.archivedSessionIds.pop()
  db.sql("UPDATE threads SET status='running'");await refused()
  db.sql("UPDATE threads SET status='done'")
  ctx.agents.set(key,{...agent});await refused()
  assert.equal(branches.state('root').canSleep,false)
})

test('a new session event or project arriving during flush cancels sleep',async t=>{
  const {db,branches,ctx,key,agent}=fixture(t)
  for(const flush of [async()=>agent.session.seq++,async()=>agent.inbox.nextStep.push({}),async()=>db.sql("UPDATE threads SET status='running'")]){
    ctx.sessions.flush=flush
    await assert.rejects(branches.power(key,'sleep'),/新消息/)
    assert.equal(ctx.agents.get(key),agent)
    agent.inbox.nextStep.length=0
  }
})

test('resume refuses a different parent or changed model preset before mounting a session',async t=>{
  const {branches,ctx,agent,key}=fixture(t)
  await branches.power(key,'sleep')
  let disposed=0
  for(const patch of [{parentSession:'wrong'},{agentPreset:'other'},{origin:'subagent'},{isSeeded:true}]){
    ctx.sessionQuery={observeSession:async()=>({header:{...agent.session.header,...patch},[Symbol.dispose](){disposed++}})}
    await assert.rejects(branches.power(key,'wake'),/分支来源/)
    assert.ok(!ctx.agents.has(key))
  }
  assert.equal(disposed,4)
})
