import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {Notice} from '../plugin/store.js'
import {prepare} from '../plugin/files.js'
import {dispatch} from '../plugin/index.js'
import {fixture} from './dispatch-fixture.mjs'

const source=readFileSync(new URL('../plugin/client.js',import.meta.url),'utf8')
const slice=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)))
const functions=slice('function scope43(','function display43(')+
  slice('function DeliveryFiles(','function GroupFeed(')
const helpers=runInNewContext(functions+';({edition46,deliveryGroups46,filterDeliveries46,matchDelivery})')
const name='本月简报.md'
const body=data=>Buffer.from(data,'base64').toString()
const route=(f,session='main')=>({team:f.team,session,bindingId:f.room.workspace.route(session).bindingId})
const request=(f,item,index=0)=>({...route(f),key:item.key,version:item.version,run:item.run,index,ordinal:item.fileVersions[index]})
const api=(f,action,p)=>dispatch(f.db,f.flow,null,{...p,action},{team:f.room})
const mark=(f,item,op)=>api(f,'groupMark',{...route(f),key:item.key,version:item.version,op,confirmed:true})
const post=(f,target,extra)=>f.room.sessionPost('main',{...route(f),target,text:'处理资料',...extra})
const feed=f=>f.room.group.feed('main')

// Only the attachment store and model driver are simulated. The real message
// timeline, session checks, task files, permissions and persistence are used.
function setup(t){
  const f=fixture(t),data=new Map()
  const save=async({name,data:bytes,mediaType})=>{
    const attachmentId='private-'+data.size
    data.set(attachmentId,bytes)
    return {attachmentId,name,bytes:bytes.length,mediaType}
  }
  f.store={saveFile:save,saveImage:save,
    async *readFileStream(ref){yield data.get(ref.attachmentId)},
    async readImage(ref){return {data:data.get(ref.attachmentId)}}}
  f.ctx.get=key=>key==='attachments'?f.store:null
  f.attach=async(name,text,type='file')=>({type,attachment:await save({name,data:Buffer.from(text),
    mediaType:type==='image'?'image/png':undefined})})
  return f
}

async function publish(f,actor,contents){
  const count=f.calls.length
  const job=await post(f,actor,{text:'撰写简报'})
  await f.pending(count+1)
  const {task}=f.calls.find(c=>c.task.run===job.run)
  const dir=join(prepare(f.db,task),'deliverables')
  for(const [name,value] of Object.entries(contents))writeFileSync(join(dir,name),value)
  await f.deliver(job,Object.keys(contents).map(n=>'deliverables/'+n).join(' '))
  return (await feed(f)).find(m=>m.kind==='reply'&&m.run===job.run)
}

test('project context points to the latest available originals in this conversation and refreshes after withdrawal',async t=>{
  const f=setup(t),g=f.room.group
  const prompt=()=>g.leaderContext(f.ctx.agents.get('main').session)
  f.user('upload','发票核对',[await f.attach('发票说明.txt','公司材料')])
  f.log('user/message',{id:'private',source:{kind:'runtime-context'},content:[await f.attach('发票隐藏.txt','内部消息')]})
  await f.end()
  const first=await publish(f,f.a,{[name]:'研究初稿'})
  const second=await publish(f,f.b,{[name]:'报告终稿'})
  f.user('ask','核对本月简报和发票')
  assert.ok(prompt().includes(JSON.stringify({name,source:second.key,index:0})),prompt())
  assert.match(prompt(),/发票说明\.txt.*u:upload/)
  assert.doesNotMatch(prompt(),/研究初稿|报告终稿|发票隐藏|公司材料/)
  const read=await f.call('group_read_attachment',{source:second.key,index:0})
  assert.match(read.text,/报告终稿/)
  const elsewhere={id:'other',snapshotEvents:()=>[{type:'user/message',data:{source:{kind:'user'},id:'q',content:[{type:'text',text:'核对本月简报和发票'}]}}]}
  assert.doesNotMatch(g.leaderContext(elsewhere),/本月简报\.md|发票说明/)
  await mark(f,second,'delete')
  await mark(f,(await feed(f)).find(m=>m.key==='u:upload'),'delete')
  assert.ok(prompt().includes(JSON.stringify({name,source:first.key,index:0})),prompt())
  assert.doesNotMatch(prompt(),/发票说明/)
  await f.end()
  f.user('chatter','你好')
  assert.doesNotMatch(prompt(),/本月简报|项目资料/)
})

test('the center groups original editions across uploads, author changes and restarts, leaving revoked numbers unused',async t=>{
  const f=setup(t)
  f.user('one','起始资料',[await f.attach(name,'上传原稿')])
  await f.end()
  const second=await publish(f,f.a,{[name]:'甲写的稿','表.csv':'甲,1'})
  const third=await publish(f,f.b,{[name]:'乙修订稿'})
  const i=second.media.find(v=>v.name===name).index
  const group=await feed(f)
  const first=group.find(m=>m.key==='u:one')
  assert.deepEqual([first.fileVersions[0],second.fileVersions[i],third.fileVersions[0]],[1,2,3])
  assert.equal(body((await api(f,'groupSharedFile',request(f,first))).data),'上传原稿')
  assert.equal(body((await api(f,'groupFile',request(f,second,i))).data),'甲写的稿')
  assert.equal(body((await api(f,'groupFile',request(f,third))).data),'乙修订稿')
  await assert.rejects(api(f,'groupFile',request(f,first)),Notice)
  await assert.rejects(api(f,'groupSharedFile',request(f,second,i)),Notice)
  const groups=(...args)=>new Map(helpers.filterDeliveries46(helpers.deliveryGroups46(group),...args).groups)
  assert.equal(groups().size,2)
  assert.equal(groups('','mine').get(name).length,1)
  assert.equal(groups('','team').get(name).length,2)
  assert.equal(groups('','many').size,1)
  assert.equal(groups('起始资料').get(name)[0].f.ordinal,1)
  assert.equal(groups('甲').get(name)[0].f.ordinal,2)
  assert.equal(groups('表.CSV').get('表.csv')[0].f.author,'甲')
  const scope={...route(f),sid:'main',owner:second.key,revision:0,...groups().get(name)[1].f}
  const data={...route(f),kind:'team',sessionId:'main',canPost:true,group}
  assert.equal(helpers.matchDelivery(data,scope).ordinal,2)
  for(const patch of [{bindingId:'changed'},{sessionId:'other'},{canPost:false},{pending:true},{archived:true}])
    assert.equal(helpers.matchDelivery({...data,...patch},scope),undefined)
  await mark(f,second,'pin')
  assert.equal(helpers.matchDelivery({...data,group:await feed(f)},scope),undefined)
  await mark(f,first,'delete')
  await f.restart()
  const restored=await feed(f)
  assert.equal(restored.find(m=>m.key===first.key).fileVersions,undefined)
  const saved=restored.find(m=>m.key===second.key)
  assert.equal(saved.version,1)
  assert.equal(saved.fileVersions[i],2)
  assert.equal(body((await api(f,'groupFile',request(f,saved,i))).data),'甲写的稿')
  assert.equal(restored.find(m=>m.key===third.key).fileVersions[0],3)
  await assert.rejects(api(f,'groupSharedFile',request(f,first)),Notice)
})

test('delivery search prefers filenames over references to sibling files and keeps edition filters separate',()=>{
  const first={kind:'reply',key:'a',name:'报告组',text:'交付 汇总报告.md 和 销量.csv',version:1,
    media:[{index:0,name:'汇总报告.md'},{index:1,name:'销量.csv'}],fileVersions:[1,1]}
  const second={...first,key:'b',kind:'user',mine:true,name:'我',text:'上传校订稿',media:[first.media[0]],fileVersions:[2]}
  const all=helpers.deliveryGroups46([first,second,{...first,key:'c',deleted:true,text:'已撤销'}])
  const find=(...args)=>new Map(helpers.filterDeliveries46(all,...args).groups)
  const files=(...args)=>[...find(...args).keys()].sort()
  const both=['汇总报告.md','销量.csv']
  assert.deepEqual(files('报告'),['汇总报告.md'])
  assert.deepEqual(files('销量.CSV'),['销量.csv'])
  assert.deepEqual(files('　ｍＤ   汇总 '),['汇总报告.md'])
  assert.deepEqual(files('报告组'),both)
  assert.deepEqual(files('报告','all','author'),both)
  assert.deepEqual(files('报告','all','message'),both)
  assert.deepEqual(files('报告组','all','file'),[])
  assert.deepEqual(files('交付','mine'),[])
  assert.deepEqual(files('校订稿','team'),[])
  assert.deepEqual(files('销量','many'),[])
  assert.deepEqual(files('已撤销'),[])
  assert.deepEqual(files('  '),both)
  assert.equal(find('报告组','many').get('汇总报告.md')[0].f.ordinal,1)
  assert.equal(find('校订稿','many').get('汇总报告.md')[0].f.ordinal,2)
  assert.equal(find('报告').get('汇总报告.md').length,2)
})

test('only admitted root attachments are readable, with a second binding and revocation check after streaming',async t=>{
  const f=setup(t)
  const file=await f.attach('上传.txt','用户上传')
  const image=await f.attach('预览.png','图片内容','image')
  f.user('one','看这两件附件',[file,image])
  f.log('user/message',{id:'hidden',source:{kind:'runtime-context'},content:[file]})
  f.log('assistant/message',{message:{id:'answer',content:[await f.attach('负责人.txt','负责人上传')]}})
  await f.end()
  const group=await feed(f)
  const user=group.find(m=>m.key==='u:one'),leader=group.find(m=>m.key==='a:answer')
  const read=p=>api(f,'groupSharedFile',p),base=request(f,user)
  assert.equal(body((await read(request(f,leader))).data),'负责人上传')
  assert.equal(body((await read(request(f,user,1))).data),'图片内容')
  assert.equal(body((await read({...base,path:'../x',ref:image.attachment})).data),'用户上传')
  assert.doesNotMatch(JSON.stringify(group),/private-|attachmentId|digest|parents/)
  for(const patch of [route(f,'other'),{bindingId:''},{bindingId:'wrong'},{team:'wrong'},{version:1},
    {ordinal:0},{ordinal:2},{index:2},{index:'0'},{run:'wrong'},{key:'u:hidden'},{key:'../x'},{key:'private-0'}])
    await assert.rejects(read({...base,...patch}),Notice)
  const original=f.store.readFileStream
  f.store.readFileStream=async function*(ref){
    yield* original(ref)
    f.ctx.workspaceRegistry.archivedSessionIds.push('main')
  }
  await assert.rejects(read(base),Notice)
  f.ctx.workspaceRegistry.archivedSessionIds.length=0
  f.store.readFileStream=async function*(ref){yield* original(ref);await mark(f,user,'delete')}
  await assert.rejects(read(base),Notice)
})

test('a transfer to the main agent retains provenance over restart, and a failed send leaves no published edition',async t=>{
  const f=setup(t)
  const first=await publish(f,f.a,{[name]:'第一个版本','附件.txt':'不应带上'})
  const index=first.media.find(v=>v.name===name).index
  const options={requestId:'handoff',quote:{key:first.key,kind:'forward',version:first.version,indices:[index]}}
  const send=f.main.followup
  f.main.followup=()=>{throw Error('故障演练')}
  await assert.rejects(post(f,f.leader,options),/故障演练/)
  assert.equal(f.db.get('SELECT count(*) n FROM group_leader_media').n,0)
  f.main.followup=send
  await post(f,f.leader,options)
  await f.end()
  await f.restart()
  const after=await feed(f)
  const copy=after.find(m=>m.key.startsWith('u:')&&m.media)
  assert.deepEqual(copy.media.map(v=>v.name),[name])
  assert.equal(copy.fileVersions,undefined)
  assert.equal(new Map(helpers.deliveryGroups46(after)).get(name).length,1)
  const actor=f.db.snapshot(f.team).agents.find(a=>a.id===f.b)
  assert.equal(body((await f.room.group.media.parts('main',copy.key,actor)).file.data),'第一个版本')
  await assert.rejects(api(f,'groupSharedFile',{...route(f),key:copy.key,index:0,version:0,ordinal:1}),Notice)
  await mark(f,first,'delete')
  assert.equal((await feed(f)).find(m=>m.key===copy.key).media,undefined)
  await assert.rejects(f.room.group.media.parts('main',copy.key,actor),Notice)
})

test('only the specified edition reaches an authorized member, and withdrawing it also revokes a downstream leader copy',async t=>{
  const f=setup(t)
  const first=await publish(f,f.a,{'A.txt':'AAA','B.txt':'BBB'})
  const file=first.media[1]
  const quote={kind:'forward',key:first.key,version:first.version,ordinal:1,indices:[file.index]}
  const forward=patch=>post(f,f.b,{text:'请复核这一版。',quote:{...quote,...patch}})
  for(const patch of [{ordinal:2},{ordinal:'1'},{indices:[]},{indices:[0,1]},{indices:[2]},{version:1}])
    await assert.rejects(forward(patch),Notice)
  const next=await forward()
  await f.pending(2)
  const folder=join(prepare(f.db,f.calls[1].task),'shared')
  assert.deepEqual(readdirSync(folder),[file.name])
  assert.equal(readFileSync(join(folder,file.name),'utf8'),file.name==='A.txt'?'AAA':'BBB')
  await f.deliver(next,'已复核')
  const copy=(await feed(f)).find(m=>m.kind==='user'&&m.run===next.run)
  assert.ok(copy.text.includes('「'+file.name+'」第 1 版'))
  assert.equal(copy.sourceKey,first.key)
  assert.equal(copy.fileVersions,undefined)
  await post(f,f.leader,{quote:{key:copy.key,kind:'hand',version:copy.version,indices:[0]}})
  await f.end()
  const leader=(await feed(f)).find(m=>m.key.startsWith('u:')&&m.media)
  assert.deepEqual(leader.media.map(v=>v.name),[file.name])
  assert.equal(leader.fileVersions,undefined)
  await mark(f,first,'delete')
  const remaining=await feed(f)
  for(const key of [first.key,copy.key,leader.key])assert.equal(remaining.find(m=>m.key===key).media,undefined)
  assert.equal(helpers.deliveryGroups46(remaining).length,0)
  await assert.rejects(forward(),Notice)
})

test('a selected native file cannot be sent after the recipient loses read access',async t=>{
  const f=setup(t)
  f.user('permission','需要阅读',[await f.attach('授权.txt','只读')])
  await f.end()
  const target=f.db.profiles().find(p=>p.id===f.b)
  f.db.save({...target,policy:'none'},f.models)
  const quote={kind:'forward',key:'u:permission',version:0,ordinal:1,indices:[0]}
  await assert.rejects(post(f,f.b,{quote}),/读取权限/)
  assert.equal(f.calls.length,0)
})
