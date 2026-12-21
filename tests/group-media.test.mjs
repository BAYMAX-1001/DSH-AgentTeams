import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {mkdtempSync,mkdirSync,writeFileSync,symlinkSync,linkSync,rmSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {Store,Notice} from '../plugin/store.js'
import {GroupChat} from '../plugin/group-chat.js'
import {SessionBridge} from '../plugin/session-bridge.js'
import {GroupMedia} from '../plugin/group-media.js'
import {prepare} from '../plugin/files.js'

const file={name:'data.txt',data:'YWJj'},image={name:'pic.png',mediaType:'image/png',data:'cGlj'}
const refFile={type:'file',attachment:{name:file.name,id:'private-file-id',bytes:3}}
const refImage={type:'image',attachment:{name:image.name,id:'private-image-id',mediaType:image.mediaType,bytes:3}}
const event=(id,...blocks)=>({time:1,type:'user/message',data:{id,source:{kind:'user'},content:[{type:'text',text:'请处理'},...blocks]}})

function fixture(t){
  const base=mkdtempSync(join(process.cwd(),'.group-media-'))
  const db=new Store(base)
  t.after(()=>{db.close();rmSync(base,{recursive:true,force:true})})
  const catalog=['负责人','美术','文案'].map((model,i)=>({provider:'mock',model,image:i!==2,efforts:[]}))
  const ids=catalog.map(({model,provider})=>db.save({kind:'agent',name:model,model,provider,policy:'inherit'},catalog))
  const team=db.save({kind:'team',name:'项目群',leader:ids[0],members:ids.map(id=>({id}))},catalog)
  const snap=db.snapshot(team)
  const [leader,artist,writer]=snap.agents
  const native={root:[event('first',refFile,refImage)],other:[event('different',refImage)]}
  const calls=[]
  const store={
    async readImage(ref){calls.push(ref.id);return {data:Buffer.from('pic')}},
    async *readFileStream(ref){calls.push(ref.id);yield Buffer.from('a');yield Buffer.from('bc')}
  }
  const ctx={get:name=>name==='attachments'?store:undefined,
    sessions:{get:id=>({id,snapshotEvents:()=>native[id]||[]})}}
  const room={db,ctx,runtime:{catalog:async()=>catalog},workspace:{
    route:id=>native[id]?{kind:'team',session:id,team,bindingId:'binding-'+id,active:true}:null
  }}
  room.sessions=new SessionBridge(room)
  const group=room.group=new GroupChat(room)
  group.media??=new GroupMedia(group)
  // Run against the public timeline, including its deletion/version marks.
  const timeline=group.timeline.bind(group)
  group.timeline=(sid,snap,events)=>group.media.decorate(sid,snap,timeline(sid,snap,events),events)
  function start(parts,member=artist,sid='root',refs){
    const task=db.begin(snap,null,{text:'任务',toId:member.id,file:parts.file?.name,attachment:parts.image?.name},{},null,task=>{
      room.sessions.record(task,sid,'mention',member.id,randomUUID())
      group.media.record(task,sid,parts,refs)
    })
    return {...task,snap,parentSession:sid,key:'m:'+db.get('SELECT seq FROM messages WHERE thread=?',task.id).seq}
  }
  const remove=key=>db.sql('INSERT OR REPLACE INTO group_marks VALUES(?,?,?,?)','root',key,1,'{"deleted":true}')
  return {base,db,team,group,media:group.media,native,calls,catalog,leader,artist,writer,store,remove,start}
}

test('only the current unrestricted leader in the main group can locate a native ZIP',async t=>{
  const {media,store,native,leader,artist,remove}=fixture(t)
  native.root=[event('zip',{type:'file',attachment:{...refFile.attachment,name:'报告.zip'}})]
  store.fileHostPath=ref=>ref.id==='private-file-id'?'/host/report.zip':null
  const read=(actor,leaderMain=true)=>media.read('root','u:zip',actor,{leaderMain})
  assert.equal(JSON.parse((await read(leader)).text).path,'/host/report.zip')
  await assert.rejects(read(leader,false),Notice)
  await assert.rejects(read(artist),Notice)
  await assert.rejects(media.read('other','u:zip',leader,{leaderMain:true}),Notice)
  remove('u:zip')
  await assert.rejects(read(leader),Notice)
})

test('native attachments use only committed records from this root and expose no references in the feed',async t=>{
  const {group,media,native,calls,artist}=fixture(t)
  const internal=event('internal',refImage)
  internal.data.source.kind='runtime-context'
  native.root.push(internal,{type:'assistant/message',time:2,data:{message:{id:'public',content:[refImage]}}})
  const feed=await group.feed('root')
  assert.deepEqual(feed[0].media,[{index:0,type:'file',name:file.name,bytes:3},
    {index:1,type:'image',name:image.name,bytes:3,mediaType:'image/png'}])
  assert.doesNotMatch(JSON.stringify(feed),/private-|YWJj|cGlj/)
  for(const key of ['u:internal','u:different','file:///data','../../data.txt','private-file-id'])
    await assert.rejects(media.read('root',key,artist),Notice)
  await assert.rejects(media.read('other','u:first',artist),Notice)
  await assert.rejects(media.read('private','u:first',artist),Notice)
  assert.deepEqual(calls,[])
  assert.deepEqual(await media.parts('root','u:first',artist),{image,file})
  assert.deepEqual(await media.read('root','a:public',artist),{type:'image',...image})
  assert.equal(JSON.parse((await media.read('root','u:first',artist,{offset:1})).text).text,'bc')
  assert.deepEqual(calls,['private-image-id','private-file-id','private-image-id','private-file-id'])
})

test('admitted @ references survive restart and preserve deletion checks through repeated handoffs',async t=>{
  const {group,db,start,leader,artist,remove,store}=fixture(t)
  const first=start({image,file},artist,'root',[refFile,refImage])
  db.finish(first.id,first.run,'done')
  const media=group.media=new GroupMedia(group)
  assert.equal(db.get('SELECT count(*) n FROM group_media_data').n,0)
  const relay=await media.retryParts('root',first.run,leader,{sender:artist})
  assert.deepEqual(relay,{image,file})
  const second=start(relay,leader)
  assert.deepEqual(await media.parts('root',second.key,artist,{indices:[1]}),{file})
  await assert.rejects(media.retryParts('other',first.run,leader),Notice)
  await assert.rejects(media.parts('other',first.key,artist),Notice)
  store.readImage=async()=>({data:Buffer.from('bad')})
  await assert.rejects(media.read('root',second.key,artist),Notice)
  remove(first.key)
  assert.equal((await group.feed('root')).find(m=>m.key===second.key).media,undefined)
  await assert.rejects(media.retryParts('root',second.run,artist),Notice)
  assert.throws(()=>start(relay,leader),Notice)
})

test('inline data is scoped and deduplicated, and stale, altered or cross-root transfers fail at launch',async t=>{
  const {db,start,media,leader,artist,remove}=fixture(t)
  const first=start({image,file})
  start({image,file})
  assert.equal(db.get('SELECT count(*) n FROM group_media_data').n,2)
  start({image,file},leader,'other')
  assert.equal(db.get('SELECT count(*) n FROM group_media_data').n,4)
  const relay=await media.parts('root',first.key,leader)
  assert.throws(()=>start(relay,leader,'other'),Notice)
  assert.throws(()=>start(relay,artist),Notice)
  relay.file.data='YmFk'
  assert.throws(()=>start(relay,leader),Notice)
  const native=await media.parts('root','u:first',artist)
  remove('u:first')
  assert.throws(()=>start(native,artist),Notice)
  await assert.rejects(media.parts('root','u:first',artist),Notice)
})

test('permission, model capability, byte limits, cancellation and source changes are checked before dispatch',async t=>{
  const {media,db,catalog,artist,leader,writer,calls,store,native,remove}=fixture(t)
  const get=options=>media.parts('root','u:first',artist,options)
  await assert.rejects(media.parts('root','u:first',writer),/模型不支持图片/)
  await assert.rejects(media.parts('root','u:first',{...artist,id:'stranger'}),Notice)
  await assert.rejects(get({signal:AbortSignal.abort()}),{name:'AbortError'})
  await assert.rejects(get({version:5}),Notice)
  for(const indices of [[],[0,0],[-1],['1'],[0,2]])await assert.rejects(get({indices}),Notice)
  native.root.push(event('too-many',...Array(9).fill(refImage)),event('too-large',{type:'file',attachment:{name:'x',bytes:6291457}}))
  for(const id of ['too-many','too-large'])await assert.rejects(media.parts('root','u:'+id,artist),Notice)
  db.save({...leader,policy:'custom',tools:['read']},catalog)
  await assert.rejects(get({sender:leader}),/读图权限/)
  assert.deepEqual(calls,[])
  assert.deepEqual(await media.parts('root','u:first',writer,{images:false}),{file})
  store.readImage=async()=>({data:Buffer.from('oversized')})
  await assert.rejects(get({files:false}),Notice)
  store.readFileStream=async function*(){yield Buffer.from('xyz!')}
  await assert.rejects(get({images:false}),Notice)
  store.readImage=async()=>{remove('u:first');return {data:Buffer.from('pic')}}
  await assert.rejects(get({files:false}),Notice)
})

test('only explicit delivered files from the replying branch are frozen, including after a replaced output',async t=>{
  const {base,db,group,media,start,artist,writer}=fixture(t)
  const task=start({}),folder=prepare(db,task),out=join(folder,'deliverables')
  writeFileSync(join(out,'report.txt'),'public')
  writeFileSync(join(out,'report'),'unlisted')
  writeFileSync(join(out,'draft.txt'),'unlisted')
  writeFileSync(join(folder,'shared','notes.txt'),'private')
  const external=join(base,'elsewhere')
  mkdirSync(external)
  writeFileSync(join(external,'hidden.txt'),'sensitive')
  linkSync(join(external,'hidden.txt'),join(out,'hard.txt'))
  symlinkSync(external,join(out,'alias'),'junction')
  const text='成果见 [报告](deliverables/report.txt) deliverables/hard.txt deliverables/alias/hidden.txt shared/notes.txt ../deliverables/draft.txt'
  db.log(task.id,{kind:'reply',text,agentId:artist.id,run:task.run})
  media.deliver(task,writer,text)
  media.deliver({...task,parentSession:'other'},artist,text)
  assert.equal(db.get('SELECT count(*) n FROM group_media').n,0)
  media.deliver(task,artist,text)
  db.finish(task.id,task.run,'done')
  const reply=(await group.feed('root')).at(-1)
  assert.deepEqual(reply.media,[{index:0,name:'report.txt',bytes:6,type:'file'}])
  writeFileSync(join(out,'report.txt'),'changed')
  assert.equal(JSON.parse((await media.read('root',reply.key,writer)).text).text,'public')
  await assert.rejects(media.parts('other',reply.key,artist),Notice)
})

test('a signed-in native command receipt must match the original request and target before sharing legacy pictures',async t=>{
  const {media,artist,leader,native,db,start,team,calls}=fixture(t)
  const old=start({})
  db.sql('UPDATE team_session_runs SET request=? WHERE run=?',JSON.stringify(['user','request-1']),old.run)
  db.sql("UPDATE messages SET data=json_set(data,'$.attachment',?) WHERE thread=?",image.name,old.id)
  const receipt={team,thread:old.id,run:old.run,target:artist.id,name:artist.name,pictures:[refImage.attachment]}
  const command={type:'command/run',data:{commandId:'cmd',name:'agentteams-mention',args:JSON.stringify({requestId:'request-1',target:artist.id})}}
  const done=(change={},id='cmd')=>({type:'command/done',data:{commandId:id,kind:'success',text:JSON.stringify({...receipt,...change})}})
  for(const events of [[done()],[command,done({},'other')],[command,done({target:leader.id})],[command,done({team:'other'})],
    [command,done({thread:'wrong'})],[{...command,data:{...command.data,args:'{}'}},done()]]){
    native.root=events
    await assert.rejects(media.read('root',old.key,leader),Notice)
  }
  assert.deepEqual(calls,[])
  native.root=[command,done()]
  assert.deepEqual(await media.read('root',old.key,leader),{type:'image',...image})
})

test('retrying a hidden plan branch resolves its public root with only the original attachment types',async t=>{
  const {media,artist,writer,db,start,team,group,remove}=fixture(t)
  const first=start({image,file},artist)
  const second=start({file},writer)
  db.db.exec(`
    CREATE TABLE IF NOT EXISTS group_plans(root TEXT PRIMARY KEY,session TEXT,team TEXT,binding TEXT,original TEXT);
    CREATE TABLE IF NOT EXISTS group_steps(run TEXT PRIMARY KEY,root TEXT,slot INTEGER,stage INTEGER,todo TEXT,
      previous TEXT,current INTEGER DEFAULT 1,skipped INTEGER DEFAULT 0);`)
  db.sql('INSERT INTO group_plans VALUES(?,?,?,?,?)',first.run,'root',team,'binding-root','所有分工')
  for(const [i,m] of [first,second].entries())db.sql('INSERT INTO group_steps(run,root,slot,stage,todo) VALUES(?,?,?,?,?)',m.run,first.run,i,1,'分工')
  const feed=group.feed.bind(group)
  group.feed=async(...args)=>(await feed(...args)).filter(m=>m.key!==second.key)
  assert.deepEqual(await media.retryParts('root',second.run,writer),{file})
  assert.deepEqual(await media.retryParts('root',second.run,artist),{file})
  assert.deepEqual(await media.retryParts('root',second.run,artist,{files:false}),{})
  db.sql("UPDATE messages SET data=json_remove(data,'$.attachment') WHERE thread=?",first.id)
  db.sql("UPDATE messages SET data=json_set(data,'$.attachment',?) WHERE thread=?",image.name,second.id)
  assert.deepEqual(await media.retryParts('root',first.run,writer),{file})
  assert.deepEqual(await media.retryParts('root',second.run,artist),{file,image})
  remove(first.key)
  await assert.rejects(media.retryParts('root',second.run,writer),Notice)
})

function deliverFile(f,name,body,{member=f.artist,text='[交付](.\\deliverables\\'+encodeURIComponent(name)+')',anchor,sid='root'}={}){
  const task=f.start({},member,sid)
  if(anchor){
    f.db.sql("UPDATE team_session_runs SET kind='group' WHERE run=?",task.run)
    f.db.sql('INSERT INTO group_jobs VALUES(?,?,?,?,?,?)',task.run,sid,anchor,null,f.leader.id,'[]')
  }
  const path=join(prepare(f.db,task),'deliverables',name)
  writeFileSync(path,body)
  f.db.log(task.id,{kind:'reply',text,agentId:member.id,run:task.run})
  const seq=f.db.get('SELECT max(seq) seq FROM messages WHERE thread=?',task.id).seq
  f.media.deliver(task,member,text)
  f.db.finish(task.id,task.run,'done')
  const request={team:f.team,session:sid,bindingId:'binding-'+sid,key:'m:'+seq,version:0,index:0,run:task.run}
  return {task,path,seq,request}
}
const leaderEvent=(id,text)=>({type:'assistant/message',time:Date.now()+1000,data:{message:{id,content:[{type:'text',text}]}}})

test('group downloads use frozen, confirmed Chinese filenames and the original binding, reply and revision',async t=>{
  const f=fixture(t),{group,media,db,remove}=f
  const name='结论 表 [v1].md',body='数据：📝\n<script>内容</script>'
  const {request,path,seq}=deliverFile(f,name,body)
  const attachment={name,type:'file',bytes:Buffer.byteLength(body),index:0}
  assert.deepEqual(media.delivery('root',request.run,seq),{source:request.key,attachments:[attachment]})
  assert.equal(media.delivery('other',request.run,seq),undefined)
  assert.equal(media.delivery('root',request.run,seq-1),undefined)
  assert.deepEqual(await media.location({...request,path:'D:/other.exe'}),{path,relativePath:'deliverables/'+name})
  writeFileSync(path,'新版')
  assert.deepEqual(await media.location(request),{})
  assert.deepEqual(await media.download(request),{...attachment,data:Buffer.from(body).toString('base64')})
  for(const patch of [{session:'other',bindingId:'binding-other'},{team:'other'},{bindingId:''},{bindingId:'binding-other'},
    {key:'u:first'},{key:path},{key:'../deliverables/'+name},{run:'elsewhere'},{version:1},{index:1},{index:'0'},{index:-1}]){
    await assert.rejects(media.download({...request,...patch}),Notice)
    await assert.rejects(media.location({...request,...patch}),Notice)
  }
  db.sql('INSERT INTO group_marks VALUES(?,?,?,?)','root',request.key,1,'{"pin":true}')
  await assert.rejects(media.download(request),Notice)
  const latest={...request,version:1}
  assert.equal((await media.download(latest)).name,name)
  const read=media.bytes.bind(media)
  media.bytes=async(...args)=>{const bytes=await read(...args);remove(request.key);return bytes}
  await assert.rejects(media.download(latest),Notice)
  assert.equal(media.delivery('root',request.run,seq),undefined)
  await assert.rejects(media.location(request),Notice)
  assert.equal((await group.feed('root')).find(m=>m.key===request.key).media,undefined)
  await assert.rejects(media.download(latest),Notice)
})

test('leader attachments keep original provenance, exclude guesses and never redirect withdrawn namesakes',async t=>{
  const f=fixture(t),{native,group,media,remove}=f
  const name='报告.md',other='检查(2).csv'
  const first=deliverFile(f,name,'A',{member:f.writer})
  const second=deliverFile(f,name,'B',{anchor:'u:first'})
  const third=deliverFile(f,other,'C')
  deliverFile(f,'外部.txt','不可见',{sid:'other'})
  native.root.push(leaderEvent('draft','草稿'),leaderEvent('confirmed','报告.md 及 [表格](deliverables/'+encodeURIComponent(other)+') 外部.txt'),
    event('next'),leaderEvent('latest','报告.md 和 其他检查(2).csv'))
  const replies=async()=>Object.fromEntries((await group.feed('root')).map(m=>[m.key,m.deliveries]))
  const list=await replies()
  assert.equal(list['a:draft'],undefined)
  assert.equal(list['a:latest'],undefined)
  assert.deepEqual(list['a:confirmed'].map(f=>[f.name,f.key,f.author]),[[name,second.request.key,f.artist.name],[other,third.request.key,f.artist.name]])
  assert.equal(Buffer.from((await media.download(first.request)).data,'base64').toString(),'A')
  assert.equal(Buffer.from((await media.download(second.request)).data,'base64').toString(),'B')
  await assert.rejects(media.download({...first.request,key:second.request.key}),Notice)
  remove(second.request.key)
  assert.deepEqual((await replies())['a:confirmed'].map(f=>f.key),[third.request.key])
  await assert.rejects(media.download(second.request),Notice)
})

test('only a real committed reply freezes a named output, never arbitrary paths or user uploads',async t=>{
  const f=fixture(t),{db,media,artist}=f
  const task=f.start({file})
  const out=join(prepare(db,task),'deliverables')
  writeFileSync(join(out,'报告.md'),'仅内部')
  const text='[绝对](C:\\临时\\deliverables\\报告.md) [上级](..%2Fdeliverables%2F报告.md) shared/报告.md'
  db.log(task.id,{kind:'reply',text,agentId:artist.id,run:task.run})
  media.deliver(task,artist,'deliverables/报告.md')
  media.deliver(task,artist,text)
  assert.equal(db.get('SELECT count(*) n FROM group_media WHERE seq>0').n,0)
  await assert.rejects(media.download({session:'root',team:f.team,bindingId:'binding-root',run:task.run,key:task.key,index:0,version:0}),Notice)
})
