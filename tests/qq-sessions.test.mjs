import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {qqSessions,guardQQRoute,watchQQRoutes,qqRouteStatus} from '../plugin/qq-sessions.js'
import {dispatch} from '../plugin/index.js'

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
  return {run:p=>qqSessions(env,db,p),key,group,route,agents,released,manager,modelResolver,ctx,disk:()=>JSON.parse(readFileSync(prefsPath)).sessionIds}
}
function liveFixture(t){
  const f=fixture(t)
  const {manager:m,modelResolver:resolver,key,route,ctx}=f
  const {prefs}=resolver
  prefs.sessionKeys=new Map([...prefs.sessionIds].map(([k,id])=>[id,k]))
  resolver.findSessionKey=id=>prefs.sessionKeys.get(id)
  const write=resolver.setSessionId
  resolver.setSessionId=(k,id)=>{
    prefs.sessionKeys.delete(resolver.getSessionId(k))
    write(k,id)
    prefs.sessionKeys.set(id,k)
  }
  m.sessionKey=(scope,id)=>'qqbot:12345:'+scope+':'+id
  const make=id=>({sessionId:id,agent:{session:{id},status:'idle'},handle:{}})
  const old=make('old')
  m.sessions.set(key,old)
  m.getOrCreate=async (scope,peer)=>{
    const k=m.sessionKey(scope,peer)
    if(!m.sessions.has(k))m.sessions.set(k,make(resolver.getSessionId(k)))
    await f.pause?.()
    return m.sessions.get(k)
  }
  const open=m.getOrCreate
  const delivered=[]
  async function receive(){
    const token={key}
    route.pending.add(token)
    try{
      const entry=await m.getOrCreate('c2c','user-test-12345')
      delivered.push(entry.agent.session.id)
    }finally{route.pending.delete(token)}
  }
  const events=new Map()
  ctx.on=(name,fn)=>{events.set(name,fn);return ()=>events.delete(name)}
  const stop=watchQQRoutes(ctx)
  t.after(stop)
  return Object.assign(f,{old,make,open,stop,delivered,events,receive})
}
test('same QQ process reopens the selected session even when an old cached handle returns',async t=>{
  const f=liveFixture(t)
  const {peer}= (await f.run()).sources[0]
  await f.receive()
  await f.run({peer,previous:'old',session:'team'})
  const status=()=>qqRouteStatus(f.ctx,{peer,session:'team'})
  assert.equal(status().inbound,null)
  f.manager.sessions.set(f.key,f.old)
  await f.receive()
  assert.deepEqual(f.delivered,['old','team'])
  assert.equal(status().inbound.matched,true)
  assert.throws(()=>qqRouteStatus(f.ctx,{peer,session:'old'}),/刷新/)
  await f.run({peer,previous:'team',session:'old'})
  await f.receive()
  assert.deepEqual(f.delivered,['old','team','old'])
  assert.equal(f.disk()[f.group],'occupied')
})
test('a lagging QQ resolver heals both indexes without writing stale preferences',async t=>{
  const f=liveFixture(t),prefs=f.modelResolver.prefs
  const data=JSON.stringify({sessionIds:{...f.disk(),[f.key]:'new'},presets:{test:'keep'}})
  writeFileSync(prefs.prefsPath,data)
  await f.receive()
  assert.deepEqual(f.delivered,['new'])
  assert.equal(f.modelResolver.findSessionKey('new'),f.key)
  assert.equal(f.modelResolver.findSessionKey('old'),undefined)
  assert.equal(readFileSync(prefs.prefsPath,'utf8'),data)
})
test('inbound never hands a message to a busy stale, mismatched, overwritten or ambiguous session',async t=>{
  const f=liveFixture(t),prefs=f.modelResolver.prefs
  f.old.agent.status='running'
  f.modelResolver.setSessionId(f.key,'new')
  await assert.rejects(f.receive(),/刷新/)
  assert.equal(f.released.length,0)
  f.old.agent.status='idle'
  f.pause=()=>{f.manager.sessions.get(f.key).agent.session.id='wrong'}
  await assert.rejects(f.receive(),/刷新/)
  f.pause=()=>f.modelResolver.setSessionId(f.key,'team')
  await assert.rejects(f.receive(),/刷新/)
  writeFileSync(prefs.prefsPath,JSON.stringify({sessionIds:{[f.key]:'team',[f.group]:'team'}}))
  await assert.rejects(f.receive(),/刷新/)
  writeFileSync(prefs.prefsPath,'{broken')
  await assert.rejects(f.receive(),/刷新/)
  assert.deepEqual(f.delivered,[])
  assert.equal((await f.run()).sources[0].inbound.matched,false)
})
test('repeated gateway attachments do not stack guards and disposal restores the original lookup',async t=>{
  const f=liveFixture(t),guarded=f.manager.getOrCreate
  assert.notEqual(guarded,f.open)
  f.events.get('agent-teams/qq-attached')()
  assert.equal(f.manager.getOrCreate,guarded)
  f.stop()
  assert.equal(f.manager.getOrCreate,f.open)
  assert.equal(f.events.size,0)
  assert.doesNotThrow(()=>guardQQRoute({manager:{}})())
})
test('a new QQ user without a preferences file still opens their first native session',async t=>{
  const f=liveFixture(t),prefs=f.modelResolver.prefs
  f.stop()
  f.manager.sessions.clear()
  prefs.sessionIds.clear()
  prefs.sessionKeys.clear()
  rmSync(prefs.prefsPath) // Only the fixture's temporary preferences file.
  f.manager.getOrCreate=async()=>{
    f.modelResolver.setSessionId(f.key,'first')
    const entry=f.make('first')
    f.manager.sessions.set(f.key,entry)
    return entry
  }
  t.after(guardQQRoute(f.route))
  await f.receive()
  assert.deepEqual(f.delivered,['first'])
  assert.equal(f.disk()[f.key],'first')
})
test('late QQ registration after DSH startup is guarded even if no settings page is open',async t=>{
  const f=liveFixture(t)
  f.stop()
  let attached=false
  f.ctx.emit=(_,name,collect)=>{if(attached)collect(f.route)}
  const release=watchQQRoutes(f.ctx)
  assert.equal(f.manager.getOrCreate,f.open)
  attached=true
  f.events.get('agent-teams/qq-attached')()
  f.modelResolver.setSessionId(f.key,'team')
  await f.receive()
  assert.deepEqual(f.delivered,['team'])
  release()
  assert.equal(f.manager.getOrCreate,f.open)
})
test('guide can be retrieved without reading account state and is included in plugin distributions',async()=>{
  const {text}=await dispatch(null,{},null,{action:'channelGuide'})
  assert.match(text,/agent-teams\/channel-routes/)
  assert.match(text,/switchSession/)
  assert.match(text,/previous/)
  assert.doesNotMatch(text,/session-[a-f0-9]{8}|C:\\Users|appSecret/i)
  assert.ok(JSON.parse(readFileSync(new URL('../plugin/package.json',import.meta.url))).files.includes('CHANNEL_ADAPTER.md'))
})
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
