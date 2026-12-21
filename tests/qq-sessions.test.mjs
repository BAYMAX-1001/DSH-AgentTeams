import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {qqSessions} from '../plugin/qq-sessions.js'

function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'qq-switch-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const key='qqbot:12345:c2c:user-test-12345'
  const group='qqbot:12345:group:group-test-54321'
  const prefsPath=join(dir,'test.json')
  const sessionIds=new Map([[key,'old'],[group,'occupied']])
  function save(){writeFileSync(prefsPath,JSON.stringify({sessionIds:Object.fromEntries(sessionIds)}))}
  save()
  const released=[],agents=new Map()
  const modelResolver={prefs:{prefsPath,sessionIds},getSessionId:k=>sessionIds.get(k),
    findSessionKey:id=>[...sessionIds].find(([,v])=>id===v)?.[0],
    setSessionId(k,id){sessionIds.set(k,id);save()}}
  const manager={modelResolver,config:{appId:'12345'},sessions:new Map(),inflight:new Map(),disposing:new Map(),
    parseSessionKey:k=>({scope:k.split(':')[2],peerId:k.split(':')[3]}),findBySessionId:id=>[...manager.sessions.values()].find(r=>r.sessionId===id),
    releasePrompt:a=>released.push(a),releaseHandle:(k,h)=>released.push(h)}
  const route={manager,pending:new Set(),turnTracker:{turns:new Map()}}
  const headers=['old','new','team','worker','side','archived','stale','linked','occupied'].map(id=>({id}))
  headers[3].origin='subagent';headers[4].origin='side'
  const ctx={agents,emit:(_,name,collect)=>{assert.equal(name,'agent-teams/qq-routes');collect(route)},
    sessionQuery:{listSessions:async()=>headers.map(header=>({header})),
      readTitleSnapshots:async ids=>ids.map(id=>({sessionId:id,status:'fulfilled',value:{title:{title:'会话 '+id}}}))},
    workspaceRegistry:{archivedSessionIds:['archived'],list:()=>[{title:'测试',sessionIds:headers.map(h=>h.id)}]}}
  const db={get:(sql,id)=>sql.includes('links')?id==='linked':(['team','stale'].includes(id)?{scope:'ws-team'}:null)}
  const env={ctx,team:{workspace:{route:id=>({active:id==='team',kind:'team'})}}}
  return {run:p=>qqSessions(env,db,p),key,group,route,agents,released,manager,modelResolver,disk:()=>JSON.parse(readFileSync(prefsPath)).sessionIds}
}
test('QQ selection switches live routing and persisted reverse lookup, preserving history and unrelated chats',async t=>{
  const f=fixture(t)
  const result=await f.run()
  assert.ok(result.installed)
  assert.deepEqual(result.sessions.map(s=>s.id),['old','new','team','occupied'])
  assert.equal(result.sessions[2].title,'会话 team')
  assert.ok(!JSON.stringify(result).includes('user-test'))
  const {peer}=result.sources[0]
  const old={status:'idle'}
  f.manager.sessions.set(f.key,{sessionId:'old',agent:old,handle:'handle'})
  await f.run({peer,previous:'old',session:'team'})
  assert.deepEqual(f.released,[old,'handle'])
  assert.equal(f.manager.sessions.size,0)
  assert.equal(f.modelResolver.findSessionKey('old'),undefined)
  assert.equal(f.modelResolver.findSessionKey('team'),f.key)
  assert.deepEqual(f.disk(),{[f.key]:'team',[f.group]:'occupied'})
  await assert.rejects(f.run({peer,previous:'old',session:'new'}),/刷新/)
  await f.run({peer,previous:'team',session:'old'})
  assert.equal(f.disk()[f.key],'old')
})
test('QQ refuses archived, child, foreign, busy and stale targets, and requires group confirmation',async t=>{
  const f=fixture(t)
  const {sources}=await f.run()
  const req={peer:sources[0].peer,previous:'old',session:'new'}
  for(const session of ['old','unknown','occupied','worker','side','archived','stale','linked'])
    await assert.rejects(f.run({...req,session}))
  await assert.rejects(f.run({...req,peer:'other'}))
  for(const set of [f.manager.inflight,f.manager.disposing,f.route.turnTracker.turns,f.agents]){
    const k=set===f.agents?'new':set===f.route.turnTracker.turns?'old':f.key
    set.set(k,{status:'running'})
    await assert.rejects(f.run(req),/处理消息/)
    set.clear()
  }
  f.route.pending.add({key:f.key})
  await assert.rejects(f.run(req),/处理消息/)
  f.route.pending.clear()
  assert.equal(f.disk()[f.key],'old')
  const g={peer:sources[1].peer,previous:'occupied',session:'team'}
  await assert.rejects(f.run(g),/群成员/)
  await f.run({...g,confirmGroup:true})
  assert.deepEqual(f.disk(),{[f.key]:'old',[f.group]:'team'})
})
test('QQ silently dropped writes fail closed and leave the old handle attached',async t=>{
  const f=fixture(t)
  f.manager.sessions.set(f.key,{sessionId:'old',agent:{status:'idle'}})
  const {sources}=await f.run()
  f.modelResolver.setSessionId=(k,id)=>f.modelResolver.prefs.sessionIds.set(k,id)
  await assert.rejects(f.run({peer:sources[0].peer,previous:'old',session:'team'}),/保存/)
  assert.equal(f.manager.sessions.size,1)
  assert.equal(f.modelResolver.getSessionId(f.key),'old')
  assert.equal(f.disk()[f.key],'old')
})
