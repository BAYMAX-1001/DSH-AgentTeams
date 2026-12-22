import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,linkSync,mkdirSync,copyFileSync,readFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {homedir,tmpdir} from 'node:os'
import {Store,Notice} from '../plugin/store.js'
import {Flow} from '../plugin/flow.js'
import {QQ} from '../plugin/qq.js'
import {bindSession,installPolicy,access,canDelegate,memo,gate,pricing,charge,stats,veto,settings,fileVeto} from '../plugin/policy.js'
import {prepare,upload,download,files} from '../plugin/files.js'
import {adapt,hook} from '../qq-bridge.mjs'

const models=[{provider:'lab',model:'model1',image:true,efforts:[]}]
const accepted=async(task,a,text)=>({text:text.includes('核对交付依据')?'{"decision":"accept","answer":"final"}':'OK'})
function temp(t){
  const dir=mkdtempSync(join(tmpdir(),'team-fixture-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}
function setup(t,request=accepted){
  const dir=mkdtempSync(join(tmpdir(),'team-advanced-'))
  const db=new Store(dir)
  const agent=name=>db.save({kind:'agent',name,provider:'lab',model:'model1',memory:'PRIVATE-'+name},models)
  const lead=agent('主编'),worker=agent('开发')
  const team=db.save({kind:'team',name:'研发组',leader:lead,memory:'TEAM',members:[{id:lead},{id:worker}]},models)
  const runtime={request,catalog:async()=>models}
  const flow=new Flow(db,runtime)
  t.after(async()=>{await flow.close();db.close();rmSync(dir,{recursive:true,force:true})})
  return {db,lead,worker,team,flow,runtime}
}
async function done(flow,id){
  await flow.active.get(id)?.job
  return flow.db.detail(id)
}
test('approval checkpoints, user instructions, stale approvals, and rejection',async t=>{
  const prompts=[]
  const {flow,team,db}=setup(t,async (...a)=>{prompts.push(a[2]);return accepted(...a)})
  const id=flow.start({owner:team,text:'需求',approval:true},models)
  const d=await done(flow,id)
  assert.equal(d.waiting.slot,'plan')
  assert.equal(prompts.length,0)
  flow.intervene(id,'只执行第一项')
  flow.approve(id,d.run,'plan',true,'请复查')
  assert.throws(()=>flow.approve(id,d.run,'plan',true),/过期/)
  const f=await done(flow,id)
  assert.ok(prompts.every(p=>p.includes('请复查')&&p.includes('只执行第一项')))
  assert.equal(f.waiting.slot,'final')
  assert.equal(f.waiting.details,'final')
  assert.equal(f.stages[0].state,'done')
  assert.ok(f.stages[0].todo)
  flow.approve(id,d.run,'final',true)
  assert.equal((await done(flow,id)).status,'done')
  assert.equal(prompts.length,2)
  const b=await done(flow,flow.start({thread:id,text:'next',approval:true},models))
  assert.throws(()=>flow.approve(id,d.run,'plan',true),/过期/)
  flow.approve(id,b.run,'plan',false)
  assert.equal(db.detail(id).status,'rejected')
  assert.throws(()=>flow.resume(id))
  assert.equal(prompts.length,2)
})
test('team room bounds repeated mentions and isolates personal + project memory',async t=>{
  const calls=[]
  const {db,flow,worker,team}=setup(t,async(task,a,text)=>{calls.push(text);return {text:a.name==='开发'?'@主编':'@开发'}})
  const solo=await done(flow,flow.start({owner:worker,text:'秘密'},models))
  memo(db,solo.id,'project1')
  await done(flow,flow.start({thread:solo.id,text:'继续'},models))
  assert.ok(calls[1].includes('project1')&&calls[1].includes('PRIVATE-开发'))
  calls.length=0
  const d=await done(flow,flow.start({owner:team,text:'讨论',mode:'room'},models))
  assert.equal(calls.length,4)
  assert.ok(calls.every(p=>!p.includes('PRIVATE')&&!p.includes('秘密')&&!p.includes('project1')&&p.includes('TEAM')))
  assert.ok(!JSON.stringify(d.snapshot).includes('PRIVATE'))
  const directed=await done(flow,flow.start({thread:d.id,target:worker,text:'具体建议'},models))
  assert.equal(directed.stages.length,1)
  assert.match(calls.at(-1),/最近讨论记录/)
})
test('recover a crashed turn, keep request id, skip completed workers and never revive deliberate stops',async t=>{
  const calls=[]
  let fail=true
  const {db,team,flow,runtime}=setup(t,async(task,a,text,image,signal,rpc)=>{
    calls.push({name:a.name,rpc})
    if(a.name==='主编'&&fail)return new Promise((ok,no)=>signal.addEventListener('abort',()=>no(signal.reason)))
    return accepted(task,a,text)
  })
  const id=flow.start({owner:team,text:'work'},models)
  await new Promise(r=>setImmediate(r))
  await flow.close()
  assert.equal(db.detail(id).status,'recovering')
  const next=new Flow(db,runtime)
  fail=false
  await next.recover()
  assert.equal((await done(next,id)).status,'done')
  assert.deepEqual(calls.map(c=>c.name),['开发','主编','主编'])
  assert.equal(calls[1].rpc,calls[2].rpc)
  fail=true
  const again=next.start({owner:team,text:'work'},models)
  await new Promise(r=>setImmediate(r))
  next.stop(again)
  assert.equal((await done(next,again)).status,'interrupted')
  await next.recover()
  assert.equal(next.active.size,0)
  await next.close()
})
test('retry only flagged temporary errors, manual recovery skips successful worker',async t=>{
  let n=0
  const calls=[]
  const {flow,team}=setup(t,async(...a)=>{
    calls.push(a[1].name)
    if(n++===0)throw Object.assign(new Error('temporary'),{transient:true})
    if(n===3)throw new Notice('人工核查')
    return accepted(...a)
  })
  const id=flow.start({owner:team,text:'work'},models)
  assert.equal((await done(flow,id)).status,'blocked')
  flow.resume(id)
  assert.equal((await done(flow,id)).status,'done')
  assert.deepEqual(calls,['开发','开发','主编','主编'])
})
test('tool, skill, MCP and local file restrictions and separate task folders',async t=>{
  const {flow,worker,db}=setup(t)
  const d=await done(flow,flow.start({owner:worker,text:'work'},models))
  const task={id:d.id,snap:d.snapshot}
  const root=prepare(db,task)
  const p={...settings({skills:['pdf'],mcp:['srv'],tools:['write']}),enabled:true}
  assert.ok(veto(p,'write',{}))
  assert.equal(veto(p,'read_image'),undefined)
  assert.equal(veto(p,'skill',{name:'pdf'}),undefined)
  assert.ok(veto(p,'skill',{name:'other'}))
  assert.equal(veto(p,'mcp__srv__fetch'),undefined)
  assert.ok(veto(p,'mcp__srv2__fetch'))
  assert.equal(veto({...p,policy:'custom'},'write'),undefined)
  assert.ok(veto({...p,policy:'none'},'skill',{name:'pdf'}))
  assert.ok(veto({...p,policy:'inherit',enabled:false},'read'))
  const file={name:'doc.txt',data:'YWJj'}
  assert.equal(upload(db,task,file),'shared/doc.txt')
  assert.deepEqual(download(db,d.id,'shared/doc.txt'),file)
  assert.throws(()=>upload(db,task,file))
  for(const name of ['../a','NUL.txt','.env','a:b'])assert.throws(()=>upload(db,task,{name,data:'YQ=='}))
  assert.throws(()=>download(db,d.id,'../teams.sqlite'))
  assert.ok(fileVeto(root,root,{file_path:'../a.txt'}))
  assert.ok(fileVeto(root,root,{path:db.base}))
  assert.equal(fileVeto(root,root,{path:'./deliverables/a.txt'}),undefined)
  writeFileSync(join(db.base,'outside'),'test')
  linkSync(join(db.base,'outside'),join(root,'link.txt'))
  assert.ok(fileVeto(root,root,{file_path:'link.txt'}))
  assert.equal(files(db,d).length,1)
  const next=await done(flow,flow.start({owner:worker,text:'new'},models))
  assert.notEqual(d.cwd,next.cwd)
  assert.deepEqual(files(db,next),[])
})
test('price, deduplicated usage and agent / team / model gates',t=>{
  const {db,worker,team}=setup(t)
  const snap=db.snapshot(team),a=snap.agents[1]
  const save=(id,change)=>db.save({...db.profiles().find(p=>p.id===id),...change},models)
  const event={seq:10,data:{usage:{inputTokens:10,cacheReadTokens:3,outputTokens:2,totalTokens:15},message:{source:a}}}
  save(team,{costLimit:1})
  assert.match(gate(db,snap,a),/单价/)
  pricing(db,{...a,inRate:100,outRate:200})
  for(let i=0;i<2;i++)charge(db,'session',event,{owner:team,agent:worker,thread:'project'})
  assert.equal(stats(db).models[0].fee,0.0017)
  assert.equal(stats(db).agents[0].tokens,15)
  assert.equal(stats(db).owners[0].calls,1)
  save(team,{costLimit:0.001})
  assert.match(gate(db,snap,a),/研发组.*费用/)
  save(team,{costLimit:0})
  save(worker,{budget:15})
  assert.match(gate(db,snap,a),/开发.*Token/)
  save(worker,{budget:0})
  pricing(db,{...a,budget:12})
  assert.match(gate(db,snap,a),/model1.*Token/)
})
test('QQ opt-in per account, sender and group, image input, duplicate delivery and revoked access',async t=>{
  const {flow,db,worker,team,runtime}=setup(t)
  const qq=new QQ(db,flow,runtime),out=[]
  let index=0
  const emit=async(content,opts={},downloaded)=>qq.receive({account:'one',message:{kind:'group',groupOpenid:'room',senderId:'me',messageId:String(index++),content,...opts},downloaded,send:async s=>out.push(s)})
  assert.equal(await emit('日常消息'),false)
  await emit('!团队 配对')
  const pin=out.at(-1).match(/[A-F0-9]{10}/)[0]
  qq.bind(pin,worker)
  assert.throws(()=>qq.bind(pin,team))
  for(const opts of [{senderId:'other'},{groupOpenid:'other'},{kind:'c2c',groupOpenid:''}]){
    await emit('!团队 列表',opts)
    assert.match(out.at(-1),/先发送/)
  }
  await emit('!团队 使用 研发组')
  assert.match(out.at(-1),/未授权/)
  const old=process.env.QQBOT_DATA_DIR
  try{
    process.env.QQBOT_DATA_DIR=db.base
    mkdirSync(join(db.base,'media'))
    const localPath=join(db.base,'media','upload.png')
    writeFileSync(localPath,Buffer.from('89504e470d0a1a0a','hex'))
    const opts={messageId:'same',attachments:[{}]}
    for(let i=0;i<2;i++)await emit('!团队 新建 看图',opts,[{localPath,contentType:'image'}])
  }finally{if(old===undefined)delete process.env.QQBOT_DATA_DIR;else process.env.QQBOT_DATA_DIR=old}
  assert.equal(db.list().length,1)
  const d=await done(flow,db.list()[0].id)
  assert.equal(d.origin,'QQ')
  assert.equal(d.messages[0].attachment,'upload.png')
  await qq.push(d.id,d.run)
  assert.equal(out.filter(s=>s.includes('已完成')).length,1)
  await emit('!团队 解绑')
  await emit('!团队 进度')
  assert.match(out.at(-1),/先发送/)
})
test('QQ agent chats without a command prefix and can send messages back to QQ',async t=>{
  const sent=[]
  const {db,flow,runtime}=setup(t,async(task,a,text)=>({text:'REPLY '+text.slice(0,8)}))
  const agent=db.save({kind:'agent',name:'QQ助手',provider:'lab',model:'model1',channel:'qq'},models)
  assert.equal(db.profiles().find(p=>p.id===agent).channel,'qq')
  const qq=new QQ(db,flow,runtime,()=>({account:'one',send:async(target,text)=>{sent.push({target,text})}}))
  const out=[]
  let index=0
  const emit=async(content,opts={})=>qq.receive({account:'one',message:{kind:'c2c',groupOpenid:'',senderId:'me',messageId:String(index++),content,...opts},downloaded:undefined,send:async s=>out.push(s)})
  assert.equal(await emit('hello'),false)
  await emit('!团队 配对')
  const pin=out.at(-1).match(/[A-F0-9]{10}/)[0]
  qq.bind(pin,agent)
  out.length=0
  assert.equal(await emit('你好'),true)
  let id
  for(let i=0;i<100;i++){id=db.list()[0]?.id;if(id)break;await new Promise(r=>setTimeout(r,10))}
  assert.ok(id)
  await flow.active.get(id)?.job
  await new Promise(r=>setTimeout(r,30))
  assert.equal(db.detail(id).status,'done')
  assert.ok(out.some(text=>text.includes('REPLY')))
  out.length=0
  assert.equal(await emit('继续'),true)
  for(let i=0;i<100;i++){if(db.detail(id).status!=='running')break;await new Promise(r=>setTimeout(r,10))}
  assert.equal(db.detail(id).status,'done')
  assert.equal(db.list().length,1)
  await flow.active.get(id)?.job
  await new Promise(r=>setTimeout(r,30))
  const {ticket}=qq.preview(agent,qq.list()[0].peer,'播报',id)
  assert.equal(sent.length,0)
  await qq.confirm(ticket)
  await assert.rejects(qq.confirm(ticket),/过期/)
  assert.deepEqual(sent.at(-1),{target:{scope:'c2c',targetId:'me'},text:'播报'})
  const normal=db.save({kind:'agent',name:'普通',provider:'lab',model:'model1'},models)
  out.length=0
  await emit('!团队 配对')
  const pin2=out.at(-1).match(/[A-F0-9]{10}/)[0]
  qq.bind(pin2,normal)
  assert.equal(await emit('普通消息'),false)
})
test('bridge dispatch preserves ordinary messages and Tencent command restrictions',async()=>{
  const bridge=Object.getPrototypeOf(async()=>{}).constructor('msg','manager','bot','mCtx','ctx','config',hook+'return "ordinary"')
  let policy,received,reply
  const call=content=>bridge({content,senderId:'id'},{accountAccess:{commandAccessError:()=>policy}},
    {sendText:async(t,v)=>reply=v},{state:{downloadedFiles:['file']},replyTarget:{}},
    {bail:async(_,event,p)=>{received=event;assert.deepEqual(p.downloaded,['file']);await p.send('ok')}},{appId:'app'})
  assert.equal(await call('hello'),'ordinary')
  assert.equal(received,'agent-teams/qq')
  received=undefined
  policy='denied'
  await call('!团队 配对')
  assert.equal(reply,'denied')
  assert.equal(received,undefined)
  policy=null
  await call('！team 配对')
  assert.equal(reply,'ok')
  assert.equal(received,'agent-teams/qq')
  const handled=Object.getPrototypeOf(async()=>{}).constructor('msg','manager','bot','mCtx','ctx','config',hook+'return "ordinary"')
  assert.equal(await handled({content:'接管',senderId:'id'},{accountAccess:{commandAccessError:()=>null}},
    {sendText:async()=>{}},{state:{downloadedFiles:[]},replyTarget:{}},{bail:async()=>true},{appId:'app'}),undefined)
})
test('install twice and reverse the bridge byte for byte in a temporary SDK copy',t=>{
  const sdk=join(homedir(),'.dsh','profiles','web','node_modules','@tencent-connect','dsh-qqbot')
  if(!existsSync(sdk))return t.skip('local QQ gateway unavailable')
  const root=temp(t)
  mkdirSync(join(root,'lib/gateway'),{recursive:true})
  for(const path of ['package.json','lib/gateway/bootstrap.js'])copyFileSync(join(sdk,path),join(root,path))
  const file=join(root,'lib/gateway/bootstrap.js')
  adapt(root,'--remove')
  const original=readFileSync(file)
  for(let i=0;i<2;i++)adapt(root,'--install')
  assert.equal(adapt(root),'已安装')
  adapt(root,'--remove')
  assert.deepEqual(readFileSync(file),original)
  writeFileSync(file,'changed')
  assert.throws(()=>adapt(root,'--install'),/不一致/)
})
test('QQ preview binds exactly one target, text and sender, and mixed Web turns cannot continue',async t=>{
  const {db,flow,runtime}=setup(t)
  const agent=db.save({kind:'agent',name:'QQ',channel:'qq',provider:'lab',model:'model1'},models)
  const sent=[]
  const qq=new QQ(db,flow,runtime,()=>({account:'bot',file:async(d,b,name)=>{sent.push([d.targetId,b.toString(),name]);return {message:{id:'receipt'}}},send:async(d,v)=>sent.push([d.targetId,v])}))
  const threads=[]
  for(const name of ['first','second']){
    const out=[]
    const emit=(content,messageId)=>qq.receive({account:'bot',message:{senderId:name,kind:'c2c',messageId,content},send:async v=>out.push(v)})
    await emit('!团队 配对','pin')
    qq.bind(out[0].match(/[A-F0-9]{10}/)[0],agent)
    await emit('你好','one')
    const row=qq.list().find(p=>p.thread&&!threads.find(x=>x.peer===p.peer))
    await done(flow,row.thread)
    threads.push(row)
  }
  const [a,b]=threads
  assert.throws(()=>flow.start({thread:a.thread,text:'私密'},models),/分开/)
  assert.throws(()=>qq.preview(agent,b.peer,'消息',a.thread),/不匹配/)
  const p=qq.preview(agent,a.peer,'消息',a.thread)
  await qq.confirm(p.ticket)
  await assert.rejects(qq.confirm(p.ticket))
  assert.deepEqual(sent,[['first','消息']])
  const stale=qq.preview(agent,a.peer,'消息',a.thread)
  qq.unlink(a.peer)
  await assert.rejects(qq.confirm(stale.ticket))
  assert.equal(sent.length,1)
  assert.equal(qq.list().length,1)
  const file={name:'abc.txt',data:'YWJj'}
  const id=flow.start({owner:agent,text:'任务',file},models)
  const d=await done(flow,id)
  const preview=()=>qq.preview(agent,b.peer,'',id,'shared/abc.txt')
  const changed=preview()
  writeFileSync(join(d.cwd,'shared','abc.txt'),'updated')
  await assert.rejects(qq.confirm(changed.ticket),/内容已变化/)
  assert.equal(sent.length,1)
  await qq.confirm(preview().ticket)
  assert.deepEqual(sent.at(-1),['second','updated','abc.txt'])
})
test('native presets enforce model, role, budget and disabled states before each step',async t=>{
  const {db,lead,team,worker}=setup(t)
  const edit=(id,patch)=>db.save({...db.profiles().find(p=>p.id===id),...patch},models)
  edit(lead,{allowDelegate:true})
  const session={id:'session',header:{}}
  const agent={session,id:session.id}
  const snap=db.snapshot(team)
  const a=snap.agents.find(x=>x.id===lead)
  bindSession(db,session.id,'native-team',snap,a,'',db.base)
  const events={}
  let guard
  const ctx={tools:{guard(fn){guard=fn}},on(name,fn){events[name]=fn}}
  installPolicy(ctx,db)
  const step=(model=a.model)=>events['agent/pre-step']({agent,modelSelection:{provider:a.provider,model}},()=>({kind:'enter'}))
  assert.equal((await step()).kind,'enter')
  assert.equal((await step('other')).kind,'reject')
  assert.ok(canDelegate(access(ctx,db,session),team))
  edit(lead,{policy:'none'})
  assert.ok(guard({agent,name:'team_dispatch'}))
  edit(lead,{policy:'inherit'})
  for(const name of ['qq_send__workspace','qqbot_send_file','gain_qq_tools'])assert.ok(guard({agent,name}))
  edit(team,{budget:5})
  const event={type:'assistant/message',seq:12,data:{usage:{totalTokens:7},message:{source:a}}}
  events['session/event'](session,event)
  events['session/event'](session,event)
  assert.equal(stats(db).owners[0].tokens,7)
  assert.equal((await step()).kind,'reject')
  edit(team,{budget:0})
  assert.throws(()=>edit(lead,{enabled:false}),/接任者/)
  // A legacy disabled leader on disk must still fail closed on use.
  db.sql("UPDATE profiles SET data=json_set(data,'$.enabled',json('false')) WHERE id=?",lead)
  assert.equal((await step()).kind,'reject')
  edit(lead,{enabled:true})
  edit(team,{leader:worker})
  assert.equal((await step()).kind,'reject')
  assert.ok(!canDelegate(access(ctx,db,session),team))
})
test('explicit blocked verdict is not malformed JSON and cannot be replayed',async t=>{
  const {flow,team}=setup(t,async(_t,a)=>({text:a.name==='主编'?'{"decision":"blocked","answer":"缺少原件"}':'材料'}))
  const d=await done(flow,flow.start({owner:team,text:'验收'},models))
  assert.equal(d.stages.at(-1).state,'blocked')
  assert.equal(d.resumable,false)
  assert.throws(()=>flow.resume(d.id),/明确阻塞/)
})

import {TeamRoom} from '../plugin/teamroom.js'
test('portraits are local, transactional, persist across reopen, and never enter a prompt snapshot',async t=>{
  const dir=temp(t)
  let db=new Store(dir)
  const a={name:'小鱼',kind:'agent',provider:'lab',model:'model1',avatar:'face-1'}
  const id=db.save(a,models)
  db.close()
  db=new Store(dir)
  try {
    assert.equal(db.portrait(id),'face-1')
    assert.ok(!JSON.stringify(db.snapshot(id)).includes('face-1'))
    const edit={...db.profiles()[0]}
    for(const avatar of ['https://example.org/avatar.png','data:image/svg+xml;base64,AAAA','data:image/jpeg;base64,Zm9v','a'.repeat(65537)]){
      assert.throws(()=>db.save({...edit,avatar},models),/头像/)
    }
    db.save({...edit,avatar:''},models)
    assert.equal(db.portrait(id),'')
  } finally {db.close()}
})
test('native sender and room routing use IDs, refuse stale, duplicate, unknown and disabled targets',async t=>{
  const calls=[]
  const {db,runtime,team,flow,lead,worker}=setup(t,async(task,a,text)=>{
    calls.push(a.id)
    return {text:'我冒充主编',name:'主编',agentId:lead}
  })
  const room=new TeamRoom(db,runtime,null,{})
  room.flow=flow
  const snap=db.snapshot(team)
  bindSession(db,'s','native-team',snap,snap.agents[0],'',db.base)
  assert.deepEqual(room.identity('other'),{})
  assert.equal(room.identity('s').speaker.id,lead)
  assert.deepEqual(room.identity('s').members.map(a=>a.id),[lead,worker])
  for(const text of ['@开发，核对','＠开发测试','@开发 检查']){
    const {thread}=await room.post(team,{text})
    const d=await done(flow,thread)
    assert.equal(d.messages.at(-1).agentId,worker)
    assert.equal(d.messages.at(-1).name,'开发')
    assert.equal(d.messages.findLast(m=>m.kind==='user').toId,worker)
  }
  for(const p of [{text:'@错别字 处理'},{text:'@开发'},{text:'@开发 @主编 处理'},{text:'@开发 处理',target:lead},{text:'处理',target:worker,targetName:'旧名称'},{text:'处理',target:'other'}]){
    await assert.rejects(room.post(team,p),Notice)
  }
  db.save({...db.profiles().find(a=>a.id===worker),enabled:false},models)
  await assert.rejects(room.post(team,{text:'检查',target:worker}),/停用/)
  assert.deepEqual(calls,[worker,worker,worker])
})

test('project @ routing keeps the work in the project and honours the original target',async t=>{
  const calls=[]
  const {db,team,flow,lead,worker}=setup(t,async(task,a)=>{calls.push(a.id);return {text:'ok'}})
  const id=flow.start({owner:team,text:'@开发：审查代码'},models)
  const d=await done(flow,id)
  assert.equal(d.messages[0].text,'审查代码')
  assert.equal(d.messages.at(-1).agentId,worker)
  assert.equal(db.get('SELECT count(*) AS n FROM team_rooms').n,0)
  assert.throws(()=>flow.start({owner:team,thread:id,text:'@开发 测试',target:lead},models),/不一致/)
  assert.deepEqual(calls,[worker])
})
