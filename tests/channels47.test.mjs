import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {channelSessions,installedChannels} from '../plugin/channels.js'

function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'channels-web-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const providers=[],running=[],agents=new Map(),calls=[]
  const ids=['team','plain','bound','side','hidden','archived']
  const db={all:()=>running.map(session=>({session})),get:(sql,id)=>sql.includes('links')?id==='hidden':id==='team'?{scope:'ws-team'}:null}
  const ctx={agents,emit:(_,event,collect)=>{
    if(event==='agent-teams/channel-routes')providers.forEach(collect)
    if(event==='agent-teams/qq-routes')collect({manager:{modelResolver:{prefs:{sessionIds:new Map([['qq-internal','bound']])}},
      parseSessionKey:()=>({scope:'c2c',peerId:'qq-hidden-user-874521'}),config:{appId:'appId-hidden-2745'},
      sessions:new Map(),inflight:new Set(),disposing:new Set()},turnTracker:{},pending:new Set()})
  },workspaceRegistry:{list:()=>[{title:'日报',sessionIds:ids}],archivedSessionIds:['archived']},
  sessionQuery:{listSessions:async()=>ids.map(id=>({header:{id,origin:id==='side'?'side':undefined}})),
    readTitleSnapshots:async list=>list.map(sessionId=>({status:'fulfilled',sessionId,value:{title:{title:'标题'}}}))}}
  const env={ctx,team:{workspace:{route:()=>({kind:'team',active:true})}},profileDir:dir}
  function add(type,id='hidden-peer-2025',scope='private'){
    const row={id,scope,busy:false,session:''}
    const adapter={version:1,type,connected:true,account:'private-account-3120',sources:()=>[row],switchSession(args){
      calls.push(args)
      if(args.previous!==row.session)return false
      row.session=args.session
      return true
    }}
    providers.push(adapter)
    return {adapter,row}
  }
  const list=p=>channelSessions(env,db,p)
  const request=async type=>{
    const s=(await list()).sources.find(x=>x.type===type)
    return {type,peer:s.peer,previous:s.session,session:'team'}
  }
  return {dir,add,calls,list,request,agents,running,providers}
}
test('profile scan reads installed direct plugin manifests without loading modules or private configuration',async t=>{
  const {dir,list}=fixture(t)
  const names=['dsh-agent-teams-local','@lab/dsh-weixin','dsh-lark-bot','@tencent-connect/dsh-qqbot','dsh-dingtalk','not-a-bot','dsh-linker','missing-dsh-slack']
  writeFileSync(join(dir,'package.json'),JSON.stringify({dependencies:Object.fromEntries(names.map(n=>[n,'latest']))}))
  for(const name of names.slice(0,-1)){
    const home=join(dir,'node_modules',name)
    mkdirSync(home,{recursive:true})
    writeFileSync(join(home,'package.json'),JSON.stringify({name,dsh:name==='dsh-linker'?{channel:{type:'custom-chat'}}:null}))
    writeFileSync(join(home,'index.js'),'throw Error("do not execute")')
  }
  assert.deepEqual(await installedChannels(dir),new Set(['qq','dingtalk','wechat','feishu','custom-chat']))
  const snap=await list()
  assert.equal(snap.channels.find(c=>c.type==='wechat').gateways,0)
  assert.equal(snap.sources.length,1)
  assert.equal(snap.sources[0].type,'qq')
})
test('QQ and non-QQ devices share a target index, mask private identities and prevent double use across channels',async t=>{
  const f=fixture(t),wx=f.add('weixin'),fs=f.add('lark','hidden-peer-2025','group')
  const snap=await f.list()
  assert.deepEqual(snap.sessions.map(s=>s.id),['team','plain','bound'])
  assert.equal(snap.sessions[2].occupied,true)
  assert.doesNotMatch(JSON.stringify(snap),/hidden|private-account|qq-internal/)
  const w=await f.request('wechat'),g=await f.request('feishu')
  assert.notEqual(w.peer,g.peer)
  await assert.rejects(f.list({...w,session:'bound'}),/其他消息来源/)
  await assert.rejects(f.list({...w,type:'feishu'}),/重新扫描/)
  await assert.rejects(f.list({...w,session:'side'}),/主会话/)
  await assert.rejects(f.list(g),/群成员/)
  await f.list({...g,confirmGroup:true})
  assert.equal(fs.row.session,'team')
  await assert.rejects(f.list(w),/其他消息来源/)
  await assert.rejects(f.list({...g,session:'plain',confirmGroup:true}),/重新扫描/)
  await f.list({...w,session:'plain'})
  assert.equal(wx.row.session,'plain')
  assert.equal(f.calls.length,2)
  const qq=await f.request('qq')
  await assert.rejects(f.list(qq),/其他消息来源/)
})
test('running workers, active inbox, offline adapter, invalid snapshot and failed persistence never claim success',async t=>{
  const f=fixture(t),{adapter,row}=f.add('wechat')
  row.session='plain'
  const p=await f.request('wechat')
  f.agents.set('plain',{status:'idle',inbox:{nextTurn:[{}]}})
  await assert.rejects(f.list(p),/处理消息/)
  f.agents.clear()
  f.running.push('team')
  await assert.rejects(f.list(p),/处理消息/)
  f.running.pop()
  row.busy=true
  await assert.rejects(f.list(p),/处理消息/)
  row.busy=false
  adapter.connected=false
  await assert.rejects(f.list(p),/暂不支持/)
  adapter.connected=true
  f.providers.push({...adapter})
  assert.equal((await f.list()).incomplete,true)
  await assert.rejects(f.list(p),/扫描不完整/)
  f.providers.pop()
  adapter.switchSession=()=>true
  await assert.rejects(f.list(p),/未确认/)
  adapter.switchSession=()=>{throw Error('hidden credential')}
  await assert.rejects(f.list(p),/渠道未确认/)
  adapter.sources=()=>{throw Error('hidden credential')}
  const snap=await f.list()
  assert.ok(snap.incomplete)
  assert.doesNotMatch(JSON.stringify(snap),/credential/)
  assert.equal(row.session,'plain')
  assert.equal(f.calls.length,0)
})
