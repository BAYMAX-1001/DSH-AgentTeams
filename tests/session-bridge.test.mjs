import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {Store,Notice} from '../plugin/store.js'
import {Flow} from '../plugin/flow.js'
import {bindSession} from '../plugin/policy.js'
import {teamPresetId} from '../plugin/presets.js'
import {TeamRoom} from '../plugin/teamroom.js'

function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'dsh-session-bridge-'))
  const db=new Store(dir)
  const models=['负责人','设计','研究'].map(model=>({model,provider:'mock',efforts:[],image:true}))
  const [leader,designer,researcher]=models.map(({model})=>db.save({
    kind:'agent',name:model,model,provider:'mock',vision:true,policy:'inherit'
  },models))
  const members=[leader,designer,researcher].map(id=>({id}))
  const team=db.save({kind:'team',name:'团队',leader,members},models)
  const other=db.save({kind:'team',name:'其他团队',leader,members},models)
  const sessions=new Map(),agents=new Map(),calls=[],created=[],released=[],flushed=[]
  const ctx={
    agents:{get:id=>agents.get(id)},
    sessions:{get:id=>agents.get(id)?.session,async flush(session){flushed.push(session.id)}},
    sessionQuery:{async observeSession(id){
      if(!sessions.has(id))throw Error('gone')
      return {header:sessions.get(id).header,[Symbol.dispose](){released.push(id)}}
    }},
    workspaceRegistry:{archivedSessionIds:[]},
    get(name){return name==='attachments'?{
      async readImage(){return {data:Buffer.from('abc')}},
      async *readFileStream(){yield Buffer.from('a');yield Buffer.from('bc')}
    }:undefined},
    sessionController:{
      async create({cwd,agentPreset}){
        const id='leader-'+randomUUID()
        created.push(id)
        create(id,team,{cwd,agentPreset})
        return {sessionId:id}
      },
      async rename(){},
      async resolveAgent(id){return {agent:agents.get(id)}}
    }
  }
  const create=(id,owner=team,header={})=>{
    const session={id,header:{id,agentPreset:teamPresetId(owner),cwd:dir,...header},
      snapshotEvents:()=>[{type:'turn/start',seq:4}],
      append(){assert.fail('plugin must not append to native log')}}
    const registered=[]
    const agent={session,registered,status:'idle',ctx:{
      inject(names,register){
        assert.deepEqual(names,['commands'])
        return register({on(name,fn){if(name==='session/event')agent.event=fn},commands:{register(def){registered.push(def);return ()=>registered.pop()}}})
      }
    }}
    sessions.set(id,session)
    agents.set(id,agent)
    const snap=db.snapshot(owner)
    bindSession(db,id,'native-team',snap,snap.agents.find(a=>a.id===snap.leader),'',session.header.cwd)
    return agent
  }
  const native=create('preset-main')
  const separate=create('preset-second')
  const foreign=create('different-team',other)
  const runtime={ctx,catalog:async()=>models,request:async(task,a,text,pic,signal,key,meta)=>{
    calls.push({task,a,text,pic,meta})
    const sessionId='branch-'+task.id+'-'+a.name
    db.sql('INSERT OR IGNORE INTO links VALUES(?,?,?)',task.id,a.id,sessionId)
    if(text.includes('仅规划，不执行'))return {text:JSON.stringify({tasks:[{member:'设计',task:'出图',after:[]},{member:'研究',task:'复查',after:['设计']}]})}
    if(text.includes('核对交付依据'))return {text:JSON.stringify({decision:'accept',answer:'团队完成'})}
    return {sessionId,text:a.name+'亲自答复',model:a.model,provider:a.provider}
  }}
  const flow=new Flow(db,runtime)
  const presets={ensureTeamById:async id=>teamPresetId(id)}
  const makeRoom=()=>{
    const room=new TeamRoom(db,runtime,presets,ctx)
    room.flow=flow
    flow.team=room
    return room
  }
  const room=makeRoom()
  const wait=async thread=>{await flow.active.get(thread)?.job;return db.detail(thread)}
  const invoke=(agent,rawInput,options={})=>agent.registered[0].handler({agent,rawInput,commandId:randomUUID(),attachments:[],...options})
  t.after(async()=>{await flow.close();await flow.team.close();db.close();rmSync(dir,{recursive:true,force:true})})
  return {db,ctx,flow,room,team,other,native,separate,foreign,create,created,calls,makeRoom,agents,released,flushed,wait,invoke,leader,designer,researcher,models}
}

test('fixed rooms reuse one primary and never take over a manually opened team preset or a side session',async t=>{
  const {room,team,other,native,created,create,leader,ctx,db}=fixture(t)
  const [a,b]=await Promise.all([room.openTeam(team),room.openTeam(team)])
  assert.equal(a.sessionId,b.sessionId)
  assert.deepEqual(created,[a.sessionId])
  assert.notEqual(a.sessionId,native.session.id)
  assert.equal((await room.openTeam(team,native.session.id)).sessionId,native.session.id)
  assert.equal((await room.openTeam(team)).sessionId,a.sessionId)
  assert.equal(room.identity(a.sessionId).isTeamRoot,true)
  assert.equal(room.identity(a.sessionId).canPost,true)
  assert.equal(db.get('SELECT agent FROM bindings WHERE session=?',a.sessionId).agent,leader)
  assert.equal(db.get('SELECT scope FROM bindings WHERE session=?',native.session.id).scope,'native-team')
  await assert.rejects(room.openTeam(other,native.session.id),Notice)
  for(const origin of ['side','subagent']){
    const child=create(origin,team,{origin})
    room.installCommands(child,team)
    assert.equal(child.registered.length,0)
    assert.equal(room.identity(origin).canPost,false)
    await assert.rejects(room.openTeam(team,origin),Notice)
  }
  ctx.workspaceRegistry.archivedSessionIds.push(a.sessionId)
  await assert.rejects(room.openTeam(team),/归档/)
  assert.equal(created.length,1)
})

test('a native command sends one real branch turn, correlates its attachments and survives cold history reads',async t=>{
  const {room,native,separate,team,designer,wait,invoke,calls,agents,makeRoom,released,db}=fixture(t)
  room.installCommands(native,team)
  room.installCommands(native,team)
  assert.equal(native.registered.length,1)
  assert.equal(native.registered[0].name,'agentteams-mention')
  const text=JSON.stringify({target:designer,targetName:'设计',text:'提交图例',requestId:'one'})
  const attachments=[{type:'image',attachment:{name:'图.png',bytes:3,mediaType:'image/png'}},{type:'file',attachment:{name:'说明.txt',bytes:3}}]
  const [a,b]=await Promise.all([invoke(native,text,{attachments}),invoke(native,text,{attachments})])
  assert.equal(a.kind,'success')
  assert.equal(a.text,b.text)
  const receipt=JSON.parse(a.text)
  assert.equal(receipt.team,team)
  assert.equal(receipt.target,designer)
  const detail=await wait(receipt.thread)
  assert.equal(detail.status,'done')
  assert.equal(readFileSync(join(detail.cwd,'shared','说明.txt'),'utf8'),'abc')
  assert.equal(calls.length,1)
  assert.equal(calls[0].task.parentSession,native.session.id)
  assert.equal(calls[0].a.id,designer)
  assert.equal(calls[0].pic.data,'YWJj')
  const feed=await room.sessionInfo(native.session.id,receipt.run)
  assert.equal(feed.projects.length,1)
  assert.equal(feed.projects[0].status,'done')
  assert.equal(feed.projects[0].kind,'mention')
  assert.equal(feed.messages.filter(m=>m.kind==='reply').length,1)
  assert.equal(feed.messages.at(-1).text,'设计亲自答复')
  assert.equal(feed.messages.at(-1).agentId,designer)
  assert.equal(feed.messages.at(-1).sessionId,feed.projects[0].sessionId)
  assert.equal(feed.messages.find(m=>m.kind==='user').file,'说明.txt')
  assert.equal((await room.sessionInfo(separate.session.id)).projects.length,0)
  await assert.rejects(room.sessionInfo(separate.session.id,receipt.run),Notice)
  assert.equal((await invoke(native,text)).kind,'error')
  agents.delete(native.session.id)
  const next=makeRoom()
  assert.deepEqual((await next.sessionInfo(native.session.id)).messages,feed.messages)
  assert.deepEqual(released,[native.session.id])
  assert.equal(db.get('SELECT count(*) n FROM team_session_runs').n,1)
  assert.equal(calls.length,1)
})

test('native commands validate sender, target, attachments, role changes and cancellation before launch',async t=>{
  const {room,native,separate,team,leader,designer,invoke,calls,db,models,wait}=fixture(t)
  room.installCommands(native,team)
  const text='@设计 请完成'
  for(const [raw,options] of [
    [text,{agent:separate}],['@未知成员 你好'],['未点名'],['@设计 @负责人 同时提问'],
    [JSON.stringify({target:designer,targetName:'旧名',text})],
    [JSON.stringify({target:leader,text})],['{bad json'],
    [text,{signal:AbortSignal.abort()}],
    [text,{attachments:[{type:'file',attachment:{bytes:7000000}}]}],
    [text,{attachments:[{type:'file',attachment:{bytes:2,name:'x.txt'}}]}]
  ])assert.equal((await invoke(native,raw,options)).kind,'error')
  const profile=db.profiles().find(p=>p.id===team)
  db.save({...profile,leader:designer},models)
  const info=await room.sessionInfo(native.session.id)
  assert.equal(info.canPost,true)
  assert.equal(info.leader,designer)
  assert.equal(room.identity(separate.session.id).speaker.id,designer)
  const command=await invoke(native,'@研究 请复查')
  assert.equal(command.kind,'success')
  assert.equal((await wait(JSON.parse(command.text).thread)).status,'done')
  assert.equal(calls.length,1)
})

test('session work uses project approvals and only returns the original run, even if the project continues',async t=>{
  const {db,flow,room,native,team,leader,designer,models,wait,calls}=fixture(t)
  const id=native.session.id
  const {thread,run}=await room.sessionPost(id,{text:'设计和复查',mode:'work',approval:true,requestId:'work-1'})
  await wait(thread)
  const project=async()=>(await room.sessionInfo(id,run)).projects[0]
  assert.equal((await project()).kind,'work')
  assert.equal((await project()).waiting.slot,'plan')
  flow.approve(thread,run,'plan',true)
  await wait(thread)
  assert.equal((await project()).waiting.slot,'final')
  flow.approve(thread,run,'final',true)
  await wait(thread)
  assert.equal((await project()).status,'done')
  assert.ok(calls.every(c=>c.task.parentSession===id))
  flow.start({owner:team,thread,text:'其他上下文',target:designer},models)
  const later=await wait(thread)
  assert.notEqual(later.run,run)
  await assert.rejects(room.sessionInfo(id,later.run),Notice)
  const original=await room.sessionInfo(id,run)
  assert.ok(original.messages.every(m=>m.run===run&&!m.text.includes('其他上下文')))
  assert.equal(original.messages.at(-1).agentId,leader)
  assert.equal(original.messages.at(-1).text,'团队完成')
  assert.equal(db.get('SELECT count(*) n FROM team_session_runs').n,1)
})

test('delegation and prior-version records stay attached to the initiating root, never another room or preset',async t=>{
  const {room,team,native,separate,db,makeRoom,calls,flow,models,wait,researcher}=fixture(t)
  const primary=await room.openTeam(team)
  const delegate=()=>room.delegate(team,{member:'设计',task:'独立委派'},undefined,native.session,'tool-one')
  assert.equal(await delegate(),'设计亲自答复')
  assert.equal(await delegate(),'设计亲自答复')
  assert.equal(calls.length,1)
  assert.equal(calls[0].task.parentSession,native.session.id)
  const original=await room.sessionInfo(native.session.id)
  assert.equal(original.projects[0].kind,'delegate')
  const {thread}=original.projects[0]
  flow.start({owner:team,thread,text:'不属于委派的后续问题',target:researcher},models)
  await wait(thread)
  assert.equal(await delegate(),'设计亲自答复')
  assert.equal((await room.sessionInfo(native.session.id)).messages.at(-1).text,'设计亲自答复')
  assert.deepEqual((await room.info(team)).messages,[])
  assert.deepEqual((await room.sessionInfo(primary.sessionId)).projects,[])
  db.sql('DELETE FROM team_session_runs')
  const next=makeRoom()
  assert.equal((await next.sessionInfo(native.session.id)).projects[0].run,original.projects[0].run)
  assert.deepEqual((await next.sessionInfo(separate.session.id)).projects,[])
  assert.deepEqual((await next.sessionInfo(primary.sessionId)).projects,[])
})

test('an empty room flushes its header, restores its preset before waking and flushes only its own commands',async t=>{
  const {team,room,agents,ctx,flushed,created}=fixture(t)
  const {sessionId}=await room.openTeam(team)
  assert.deepEqual(flushed,[sessionId])
  const agent=agents.get(sessionId)
  agents.delete(sessionId)
  const order=[]
  room.presets.ensureTeamById=async id=>{order.push('preset');return teamPresetId(id)}
  ctx.sessionController.resolveAgent=async id=>{order.push('resolve');agents.set(id,agent);return {agent}}
  assert.equal((await room.openTeam(team)).sessionId,sessionId)
  assert.deepEqual(order,['preset','resolve'])
  assert.equal(created.length,1)
  room.installCommands(agent,team)
  const emit=(type,name,commandId)=>agent.event(agent.session,{type,data:{name,commandId}})
  emit('command/run','goal','1')
  emit('command/done',null,'1')
  emit('command/run','agentteams-mention','2')
  emit('command/done',null,'2')
  emit('command/done',null,'2')
  await Promise.resolve()
  assert.deepEqual(flushed,[sessionId,sessionId])
})

test('a blank session switched to a different preset cannot keep its old team access, hot or cold',async t=>{
  const {native,room,team,other,ctx,agents,invoke,calls}=fixture(t)
  const {session}=native
  room.installCommands(native,team)
  ctx.agentPresets={presetForSession:()=>teamPresetId(other)}
  assert.equal(room.identity(session.id).canPost,false)
  assert.equal((await invoke(native,'@设计 变更后的旧会话')).kind,'error')
  await assert.rejects(room.delegate(team,{member:'设计',task:'旧会话'},undefined,session,'tool-wrong'),Notice)
  await assert.rejects(room.openTeam(other,session.id),Notice)
  agents.delete(session.id)
  let disposed=0
  ctx.sessionQuery.observeSession=async()=>({header:session.header,projections:{values:{agentPreset:teamPresetId(other)}},[Symbol.dispose](){disposed++}})
  assert.equal((await room.sessionInfo(session.id)).canPost,false)
  await assert.rejects(room.sessionPost(session.id,{text:'@设计 禁止发起'}),Notice)
  assert.equal(disposed,2)
  assert.equal(calls.length,0)
})

test('multiple screenshots keep their DSH references in the receipt and bytes only in the worker request',async t=>{
  const {room,native,team,designer,wait,invoke,calls}=fixture(t)
  room.installCommands(native,team)
  const text=JSON.stringify({target:designer,text:'先核对【附图2】，再看【附图1】。',requestId:'two-screens'})
  const attachments=['first.png','second.png'].map(name=>({type:'image',attachment:{name,bytes:3,mediaType:'image/png'}}))
  const response=await invoke(native,text,{attachments})
  assert.equal(response.kind,'success')
  const receipt=JSON.parse(response.text)
  await wait(receipt.thread)
  assert.deepEqual(receipt.pictures,attachments.map(a=>a.attachment))
  assert.ok(!response.text.includes('YWJj'))
  assert.equal(calls.length,1)
  assert.deepEqual(calls[0].pic.map(i=>[i.name,i.data]),[['first.png','YWJj'],['second.png','YWJj']])
  assert.match(calls[0].text,/先核对【附图2】，再看【附图1】/)
  assert.equal((await invoke(native,text,{attachments:[...attachments].reverse()})).kind,'error')
  assert.equal(calls.length,1)
})

test('a rejected batch never dispatches a partial list of screenshots',async t=>{
  const {room,native,team,designer,invoke,calls}=fixture(t)
  room.installCommands(native,team)
  const text=JSON.stringify({target:designer,text:'请对比图片'})
  const img={type:'image',attachment:{name:'a.png',bytes:3,mediaType:'image/png'}}
  const ninth=await invoke(native,text,{attachments:Array(9).fill(img)})
  assert.equal(ninth.kind,'error')
  assert.match(ninth.text,/8 张/)
  const total=await invoke(native,text,{attachments:[img,{...img,attachment:{...img.attachment,bytes:6291456}}]})
  assert.equal(total.kind,'error')
  assert.match(total.text,/6 MB/)
  assert.equal(calls.length,0)
})
