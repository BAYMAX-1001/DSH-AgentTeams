import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as pause} from 'node:timers/promises'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {item} from './dispatch-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'

const limit=1024*1024,file='src/orders.txt'
const giant=size=>'first\n'+'a'.repeat(size-12)+'\nTAIL\n'
const rows=Array.from({length:600},(_,i)=>i+' 订单 📦 '+'中'.repeat(600))
const document='\ufeff'+rows.join('\r\n')
const replacement={content:'first modified\n'}
function exact(f,want,path=f.pathname){
  assert.ok(readFileSync(path).equals(Buffer.from(want)),'unexpected bytes on disk')
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_checks').n,0)
  assert.equal(f.db.get('SELECT count(*) n FROM group_main_writes').n,0)
}
async function worker(f){
  const [job]=await f.send([item('修改 '+f.file)])
  await f.pending(1)
  return f.agent(job)
}
async function blocked(f,a,text,args=replacement){
  const result=await f.run(a,'write',args)
  assert.equal(result.isError,true)
  exact(f,text)
  return result.error.message
}

for(const nativePolicy of [true,false]){
  for(const size of [limit,limit+1,1500000])test('handoff preserves tail at '+size+' bytes, policy='+nativePolicy,hostOptions,async t=>{
    const base=giant(size)
    const f=await mergeHost(t,{file,base,nativeReadLimits:true,nativePolicy})
    const wf=f.room.group.workflow
    const flow=body=>wf.act({session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true,...body})
    const plan=await flow({op:'draft',goal:'只改头尾，保留其他内容',tasks:[
      {id:'A',task:'修改 '+file+' 尾部',member:f.a,writeScopes:[file]},
      {id:'B',task:'修改 '+file+' 第一行',member:f.b,writeScopes:[file],after:['A']}]})
    await flow({...plan,op:'confirm',stepwise:false})
    await f.pending(1)
    const [first]=wf.runs(plan.id),a=f.agent(first)
    await f.ok(a,'read',{offset:3,limit:1})
    await f.ok(a,'edit',{old_string:'TAIL',new_string:'DONE'})
    await f.deliver(first,'已完成')
    for(let i=0;i<40&&!wf.runs(plan.id).some(r=>r.node==='B');i++){await wf.wake('main');await pause(10)}
    await f.pending(2)
    const b=f.agent(wf.runs(plan.id).find(r=>r.node==='B')),expected=base.replace('TAIL','DONE')
    await blocked(f,b,expected)
    await f.ok(b,'read',{limit:1})
    assert.match(await blocked(f,b,expected),/完整读取/)
    const full=await f.ok(b,'read')
    assert.equal(full.meta.lines.length,full.meta.totalLines)
    assert.match(full.meta.lines[1].text,/line truncated/)
    assert.match(await blocked(f,b,expected),/完整读取/)
    await f.ok(b,'edit',{old_string:'first',new_string:'first modified'})
    exact(f,expected.replace('first','first modified'))
  })

  test('large overlapping windows require every row of the same version, policy='+nativePolicy,hostOptions,async t=>{
    assert.ok(Buffer.byteLength(document)>limit)
    const f=await mergeHost(t,{base:document,file,nativePolicy})
    const a=await worker(f)
    const stream=t.mock.method(f.fs,'streamText')
    await f.ok(a,'read',{offset:1,limit:300})
    const updated=document.replace('280 订单','280 改动')
    writeFileSync(f.pathname,updated)
    await blocked(f,a,updated)
    await f.ok(a,'read',{offset:301,limit:300})
    await blocked(f,a,updated)
    await f.ok(a,'read',{offset:1,limit:299})
    await f.ok(a,'read',{offset:100,limit:200})
    const before=stream.mock.callCount()
    assert.match(await blocked(f,a,updated),/完整读取/)
    assert.equal(stream.mock.callCount(),before)
    await f.ok(a,'read',{offset:296,limit:10})
    const after=stream.mock.callCount(),content=updated.replace('599 订单','599 核对')
    await f.ok(a,'write',{content})
    assert.equal(stream.mock.callCount(),after+1)
    exact(f,content)
    await blocked(f,a,content)
  })

  test('leader also needs a complete read and retains normal writes, policy='+nativePolicy,hostOptions,async t=>{
    const base='first\nsecond\n'
    const f=await mergeHost(t,{base,file,nativePolicy})
    await f.ok(f.main,'read',{limit:1})
    assert.match(await blocked(f,f.main,base),/完整读取/)
    await f.ok(f.main,'read',{offset:2})
    await f.ok(f.main,'write',{content:'changed\nsecond\n'})
    exact(f,'changed\nsecond\n')
  })

  test('existing empty files require a read, creation remains no-clobber, policy='+nativePolicy,hostOptions,async t=>{
    const f=await mergeHost(t,{base:'',file,nativePolicy})
    const a=await worker(f)
    await blocked(f,a,'')
    await f.ok(a,'read')
    await f.ok(a,'write',replacement)
    exact(f,replacement.content)
    const fresh=join(f.repo,'src/new.txt'),race=join(f.repo,'src/other.txt')
    const write=f.fs.writeText.bind(f.fs),intents=[]
    f.fs.writeText=async(target,body,intent,...rest)=>{
      intents.push(intent?.kind)
      if(intents.length===2)writeFileSync(race,'external\n')
      return write(target,body,intent,...rest)
    }
    await f.ok(a,'write',{file_path:fresh,...replacement})
    exact(f,replacement.content,fresh)
    assert.equal((await f.run(a,'write',{file_path:race,...replacement})).isError,true)
    assert.deepEqual(intents,['createIfAbsent','createIfAbsent'])
    exact(f,'external\n',race)
  })

  for(const op of ['edit','write'])test('large '+op+' rejects changes inside the native commit, policy='+nativePolicy,hostOptions,async t=>{
    const f=await mergeHost(t,{base:document,file,nativePolicy})
    const a=await worker(f)
    await f.ok(a,'read',{limit:300})
    if(op==='write')await f.ok(a,'read',{offset:301})
    const fn=op+'Text',native=f.fs[fn].bind(f.fs),external=document.replace('599 订单','599 外部')
    let guarded=false
    f.fs[fn]=async(target,body,intent,...args)=>{
      guarded=!!intent?.version
      writeFileSync(f.pathname,external)
      return native(target,body,intent,...args)
    }
    const result=await f.run(a,op,op==='write'?replacement:{old_string:'200 订单',new_string:'200 改动'})
    assert.equal(result.isError,true)
    assert.ok(guarded)
    exact(f,external)
  })
}

test('windows of a small file also support a verified rebase',hostOptions,async t=>{
  const base='first\nsecond\nthird\n'
  const f=await mergeHost(t,{base,file})
  const jobs=await f.send([item('修改 '+file),item('修改 '+file,'乙')])
  await f.pending(2)
  const [a,b]=jobs.map(f.agent)
  await f.ok(a,'read')
  await f.ok(b,'read',{offset:2})
  await f.ok(b,'read',{offset:1,limit:2})
  await f.ok(a,'edit',{old_string:'third',new_string:'last'})
  await f.ok(b,'write',{content:base.replace('first','start')})
  exact(f,'start\nsecond\nlast\n')
})

test('narrower document reads can repair clipped middle rows and literal markers remain valid',hostOptions,async t=>{
  const literal='x'.repeat(2000)+'... (line truncated to 2000 chars)'
  const base=['first','a'.repeat(150000),'b'.repeat(150000),literal,'TAIL'].join('\n')
  const f=await mergeHost(t,{base,file,nativeReadLimits:true})
  const a=await worker(f)
  const read=await f.ok(a,'read')
  assert.match(read.meta.lines[1].text,/line truncated/)
  await blocked(f,a,base)
  for(const offset of [2,3]){
    const full=await f.ok(a,'read',{offset,limit:1})
    assert.equal(full.meta.lines[0].text.length,150000)
  }
  const content=base.replace('first','changed')
  await f.ok(a,'write',{content})
  exact(f,content)
})

test('the same leader in another session cannot supply missing rows',hostOptions,async t=>{
  const base='one\ntwo\n',f=await mergeHost(t,{base,file,nativePolicy:false})
  const route=f.room.group.current('other'),other=f.ctx.agents.get('other')
  f.db.tx(()=>saveBinding(f.room,route,{path:f.repo,confirmed:true,scope:'session',
    locationVersion:locations(f.room,route).locationVersion}))
  await f.ok(f.main,'read',{limit:1})
  await f.ok(other,'read',{offset:2})
  for(const agent of [f.main,other])assert.match(await blocked(f,agent,base),/完整读取/)
  await f.ok(other,'read',{limit:1})
  await f.ok(other,'write',replacement)
  exact(f,replacement.content)
  await blocked(f,f.main,replacement.content)
})

test('an unrelated leader result during approval preserves the pending guarded write',hostOptions,async t=>{
  const base='one\ntwo\n',f=await mergeHost(t,{base,file,nativePolicy:false})
  await f.ok(f.main,'read')
  const waiting=Promise.withResolvers(),resume=Promise.withResolvers()
  const sibling=join(f.repo,'sibling.txt')
  f.gate=async(exec,next)=>exec.arguments.file_path===f.pathname?{kind:'ask',reason:'Confirm replacement'}:next()
  f.approve=async()=>{waiting.resolve();return resume.promise}
  const first=f.run(f.main,'write',replacement)
  await waiting.promise
  try{
    await f.ok(f.main,'write',{file_path:sibling,content:'sibling'})
    assert.equal(readFileSync(sibling,'utf8'),'sibling')
  }finally{resume.resolve('allowed-once')}
  const result=await first
  assert.equal(result.isError,false,result.error?.message)
  exact(f,replacement.content)
})

test('ending the turn after the guard cannot dispatch a bare write',hostOptions,async t=>{
  const base='original\n',f=await mergeHost(t,{base,file,nativePolicy:false})
  await f.ok(f.main,'read')
  const execute=f.hooks['tools/execute']
  f.hooks['tools/execute']=(exec,next)=>{
    if(exec.name==='write')f.hooks['session/event'](exec.agent.session,{type:'turn/end'})
    return execute(exec,next)
  }
  assert.equal((await f.run(f.main,'write',replacement)).isError,true)
  assert.equal(f.text(),base)
  assert.equal(f.db.get('SELECT count(*) n FROM group_main_writes').n,0)
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_checks').n,1)
  await f.ok(f.main,'read')
  exact(f,base)
})

for(const kind of ['unobserved','revoked','changed'])test('leader proof fails closed when '+kind,hostOptions,async t=>{
  const base='one\ntwo\n',f=await mergeHost(t,{base,file,nativePolicy:false})
  if(kind==='unobserved')f.hooks['fs/observed']=()=>{}
  await f.ok(f.main,'read')
  if(kind==='revoked')f.db.sql("UPDATE profiles SET data=json_set(data,'$.policy','custom','$.tools',json_array('write')) WHERE id=?",f.leader)
  const stream=f.fs.streamText.bind(f.fs)
  let reads=0
  f.fs.streamText=(...args)=>{
    reads++
    if(kind==='changed')writeFileSync(f.pathname,'one\nsix\n')
    return stream(...args)
  }
  await blocked(f,f.main,kind==='changed'?'one\nsix\n':base)
  assert.equal(reads,kind==='changed'?1:0)
})
