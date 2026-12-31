import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFileSync,writeFileSync} from 'node:fs'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {installPolicy} from '../plugin/policy.js'
import {claimCommand,initWriters,reserveWriter} from '../plugin/group-writers.js'
import {listActivity} from '../plugin/session-activity.js'

const file='src/orders.txt',other='src/report.txt',base='first=old\nlast=old\n'
async function shared(t){
  const f=await mergeHost(t,{file,base})
  const route=f.room.group.current('other')
  f.db.tx(()=>saveBinding(f.room,route,{path:f.repo,confirmed:true,scope:'session',
    locationVersion:locations(f.room,route).locationVersion}))
  f.report=join(f.repo,other)
  writeFileSync(f.report,'note=old\n')
  f.claim=job=>f.db.get('SELECT * FROM group_writer_claims WHERE run=?',job.run)
  f.paths=job=>JSON.parse(f.claim(job).paths)
  f.releases=()=>f.db.get('SELECT count(*) n FROM group_writer_releases').n
  f.reopen=async options=>{
    await f.restart(options)
    installPolicy(f.ctx,f.db,f.flow.health)
  }
  f.peer=job=>{
    const a=f.agent(job)
    a.session.header.parentSession='other'
    return a
  }
  return f
}
async function cold(t,interrupt){
  const f=await shared(t)
  const old=await f.room.sessionPost('main',{text:'@甲 修改 '+file,writeScopes:[file]})
  await f.pending(1)
  const a=f.agent(old)
  await f.ok(a,'read')
  await f.ok(a,'edit',{old_string:'first=old',new_string:'first=A'})
  if(!interrupt)await f.deliver(old,'已完成')
  await f.end('结束')
  await f.reopen()
  assert.equal(f.db.detail(old.thread).status,interrupt?'interrupted':'done')
  f.user('second','检查记录')
  const [later]=await f.send([{member:'乙',task:'只读检查记录'}])
  await f.pending(2)
  await f.end('已派发')
  await f.deliver(later,'已检查')
  await f.end('已收到')
  for(let i=0;i<4500;i++)f.log('step/start')
  const events=f.events.slice()
  await f.reopen({dormant:true})
  f.ctx.agents.delete('main')
  let opened=0,closed=0
  f.ctx.sessionQuery.observeSession=async id=>{
    assert.equal(id,'main')
    opened++
    return {header:f.main.session.header,cursor:events.length-1,revision:'stable',
      data:{seq:events.length,header:f.main.session.header,readEvents:(a,b)=>events.slice(a,b)},[Symbol.dispose](){closed++}}
  }
  f.badge=async()=>{
    const status=(await listActivity(f.room,['main'],true)).entries[0].state
    assert.equal(opened,closed)
    return status
  }
  f.old=old
  return f
}

for(const interrupted of [true,false])test('a cold sidebar cannot acquire or release file ownership, interrupted='+interrupted,hostOptions,async t=>{
  const f=await cold(t,interrupted),prior=f.claim(f.old)
  assert.equal(await f.badge(),'checking')
  assert.deepEqual(f.claim(f.old),prior)
  const job=await f.room.sessionPost('other',{text:'@乙 修改订单导出逻辑'})
  await f.pending(3)
  assert.deepEqual(f.paths(job),[])
  assert.equal(f.claim(job).onDemand,1)
  const b=f.peer(job)
  await f.ok(b,'read',{file_path:f.report})
  await f.ok(b,'edit',{file_path:f.report,old_string:'note=old',new_string:'note=B'})
  assert.equal(readFileSync(f.report,'utf8'),'note=B\n')
  assert.deepEqual(f.paths(job),[other])
  assert.equal(await f.badge(),'checking')
  await f.ok(b,'read')
  const result=await f.run(b,'edit',{old_string:'last=old',new_string:'last=B'})
  assert.equal(result.isError,interrupted)
  if(interrupted){
    assert.match(result.error.message,/原分工已中断.*具体文件/)
    assert.deepEqual(f.paths(job),[other])
    assert.throws(()=>claimCommand(f.room,'other',job.run,{arguments:{command:'update'}},false),/原分工已中断/)
    assert.equal(f.claim(job).onDemand,1)
    assert.equal(f.db.get('SELECT count(*) n FROM group_main_writes').n,0)
  }
  assert.equal(f.text(),interrupted?'first=A\nlast=old\n':'first=A\nlast=B\n')
  assert.equal(await f.badge(),interrupted?'attention':'review')
  assert.deepEqual(f.claim(f.old),prior)
  assert.equal(f.releases(),0)
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_checks').n,0)
  assert.equal((await f.deliver(job,'已完成')).status,interrupted?'blocked':'done')
})

for(const background of [false,true])for(const interrupted of [false,true])
test('read-only inbox snapshots cannot change a competing writer decision, interrupted='+interrupted+' background='+background,hostOptions,async t=>{
  const f=await cold(t,interrupted),prior=f.claim(f.old)
  const gate=Promise.withResolvers(),started=Promise.withResolvers(),open=f.ctx.sessionQuery.observeSession
  const get=f.ctx.get.bind(f.ctx)
  f.ctx.get=name=>['sessionPersistence','sessionProjections','sessionData'].includes(name)?f.ctx[name]:get(name)
  let snapshots=0
  f.ctx.sessionPersistence={identity:Symbol(),stat(){throw Error('unexpected stat')}}
  f.ctx.sessionProjections={getProjections:view=>({asOfSeq:view.seq-1,values:{agentPreset:view.header.agentPreset}})}
  f.ctx.sessionData={async open(id,{mode,signal}){
    assert.equal(mode,'read')
    const ob=await open(id)
    const {header,cursor,data}=ob
    ob[Symbol.dispose]()
    snapshots++
    return {header,seq:cursor+1,async readEvents(a,b){
      if(b===cursor+1){started.resolve();await gate.promise}
      signal.throwIfAborted()
      return data.readEvents(a,b)
    }}
  }}
  const read=async()=>background?(await listActivity(f.room,['main'],true,true)).entries[0].state:f.badge()
  const status=read()
  try{
    if(background){
      assert.equal(await status,'checking')
      const row=(await listActivity(f.room,['main'],true,true)).entries[0]
      assert.equal(row.state,'checking')
      assert.deepEqual(row.items,[])
      await started.promise
    }else await Promise.race([started.promise,status])
    assert.equal(snapshots,1)
    const job=await f.room.sessionPost('other',{text:'@乙 修改订单导出逻辑'})
    await f.pending(3)
    const b=f.peer(job)
    await f.ok(b,'read',{file_path:f.report})
    await f.ok(b,'edit',{file_path:f.report,old_string:'note=old',new_string:'note=B'})
    await f.ok(b,'read')
    const result=await f.run(b,'edit',{old_string:'last=old',new_string:'last=B'})
    assert.equal(result.isError,interrupted)
    if(interrupted)assert.match(result.error.message,/原分工已中断.*具体文件/)
    assert.equal(readFileSync(f.report,'utf8'),'note=B\n')
    assert.equal(f.text(),interrupted?'first=A\nlast=old\n':'first=A\nlast=B\n')
    gate.resolve()
    // A competing write can exhaust the snapshot slice. Only the normal
    // revisioned path may continue beyond it.
    let final=await status
    for(let n=0;n<15&&final==='checking';n++){
      await new Promise(resolve=>setImmediate(resolve))
      final=await read()
    }
    assert.equal(final,interrupted?'attention':'review')
    assert.equal(snapshots,1)
    assert.deepEqual(f.claim(f.old),prior)
    assert.equal(f.releases(),0)
    assert.equal((await f.deliver(job,'已完成')).status,interrupted?'blocked':'done')
  }finally{gate.resolve();await status}
})

for(const interrupted of [false,true])test('a slow background history retry cannot change a competing writer decision, interrupted='+interrupted,hostOptions,async t=>{
  const f=await cold(t,interrupted),prior=f.claim(f.old)
  const gate=Promise.withResolvers(),open=f.ctx.sessionQuery.observeSession
  let calls=0
  f.ctx.sessionQuery.observeSession=async(id,{signal})=>{
    if(!calls++)return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
    await gate.promise
    return open(id)
  }
  const row=async()=>(await listActivity(f.room,['main'],true)).entries[0]
  assert.equal((await row()).historySlow,true)
  const now=Date.now()
  const clock=t.mock.method(Date,'now',()=>now+4100)
  try{assert.equal((await row()).historySlow,true)}finally{clock.mock.restore()}
  assert.equal(calls,2)
  try{
    const job=await f.room.sessionPost('other',{text:'@乙 修改订单导出逻辑'})
    await f.pending(3)
    const b=f.peer(job)
    await f.ok(b,'read',{file_path:f.report})
    await f.ok(b,'edit',{file_path:f.report,old_string:'note=old',new_string:'note=B'})
    await f.ok(b,'read')
    const result=await f.run(b,'edit',{old_string:'last=old',new_string:'last=B'})
    assert.equal(result.isError,interrupted)
    if(interrupted)assert.match(result.error.message,/原分工已中断.*具体文件/)
    assert.equal(readFileSync(f.report,'utf8'),'note=B\n')
    assert.equal(f.text(),interrupted?'first=A\nlast=old\n':'first=A\nlast=B\n')
    assert.equal(calls,2)
    gate.resolve()
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(await f.badge(),'checking')
    assert.equal(await f.badge(),interrupted?'attention':'review')
    assert.deepEqual(f.claim(f.old),prior)
    assert.equal(f.releases(),0)
    assert.equal((await f.deliver(job,'已完成')).status,interrupted?'blocked':'done')
  }finally{gate.resolve()}
})

test('a pathless assignment interrupted before any write does not leave a repository reservation',hostOptions,async t=>{
  const f=await shared(t)
  const old=await f.room.sessionPost('other',{text:'@乙 修改报表'})
  await f.pending(1)
  await f.ok(f.peer(old),'read')
  await f.reopen()
  assert.equal(f.db.detail(old.thread).status,'interrupted')
  assert.deepEqual(f.paths(old),[])
  await f.ok(f.main,'read')
  await f.ok(f.main,'edit',{old_string:'last=old',new_string:'last=new'})
  assert.equal(f.text(),'first=old\nlast=new\n')
  assert.equal(f.releases(),0)
})

for(const lost of ['none','private','both'])test('a named confirmation releases only the shared target, lost='+lost,hostOptions,async t=>{
  const f=await shared(t)
  const old=await f.room.sessionPost('other',{text:'@乙 修改报表'})
  await f.pending(1)
  const b=f.peer(old)
  const local=join(b.session.header.cwd,file)
  if(lost!=='none'){
    const result=f.hooks['tools/result']
    f.hooks['tools/result']=(exec,value)=>result(exec,!value.isError&&
      (exec.name==='write'||lost==='both'&&exec.name==='edit')?{}:value)
    await f.ok(b,'write',{file_path:local,content:'scratch'})
  }
  await f.ok(b,'read')
  await f.ok(b,'edit',{old_string:'first=old',new_string:'first=updated'})
  await f.reopen()
  assert.deepEqual(f.paths(old),[file])
  const checks=()=>f.db.all('SELECT * FROM group_writer_checks WHERE run=? ORDER BY id',old.run)
  const prior=checks()
  assert.equal(prior.length,lost==='none'?0:lost==='private'?1:2)
  const get=f.ctx.get
  let command,accept=false,asks=0
  f.main.ctx.commands={register(def){command=def;return ()=>{}}}
  f.room.installCommands(f.main,f.team)
  f.ctx.get=key=>key!=='userQuestions'?get(key):{ask:async({questions:[q]})=>{
    asks++
    assert.ok(q.detail.includes(file)&&q.detail.includes(old.run.slice(0,8)))
    assert.ok(!q.detail.includes(other))
    return {answers:[{id:q.id,selected:[accept?q.intent.approve:q.intent.reject]}]}
  }}
  const post=key=>command.handler({agent:f.main,source:{kind:'user'},commandId:key,
    rawInput:JSON.stringify({text:'@甲 修改 '+file,requestId:key}),signal:new AbortController().signal})
  const rejected=await post('cancel')
  assert.equal(rejected.kind,'error')
  assert.deepEqual(checks(),prior)
  assert.equal(asks,1,rejected.text)
  assert.equal(f.releases(),0)
  accept=true
  const accepted=await post('confirm')
  assert.equal(accepted.kind,'success',accepted.text)
  await f.pending(2)
  assert.equal(f.releases(),1)
  assert.equal(f.db.detail(old.thread).status,'interrupted')
  assert.deepEqual(checks(),prior.filter(c=>c.root!==f.claim(old).root))
  if(lost!=='none')assert.equal(readFileSync(local,'utf8'),'scratch')
  const a=f.agent(JSON.parse(accepted.text))
  await f.ok(a,'read')
  await f.ok(a,'edit',{old_string:'last=old',new_string:'last=new'})
  assert.equal(f.text(),'first=updated\nlast=new\n')
})

test('a lost private receipt survives restart and cannot be cleared by a namesake in the checkout',hostOptions,async t=>{
  const f=await shared(t)
  const old=await f.room.sessionPost('other',{text:'@乙 修改报表'})
  await f.pending(1)
  const b=f.peer(old),result=f.hooks['tools/result']
  f.hooks['tools/result']=(exec,value)=>result(exec,exec.name==='write'&&!value.isError?{}:value)
  await f.ok(b,'write',{file_path:file,content:'scratch'})
  const path=join(b.session.header.cwd,file)
  assert.equal(readFileSync(path,'utf8'),'scratch')
  assert.equal(f.text(),base)
  const checks=()=>f.db.all('SELECT * FROM group_writer_checks WHERE run=?',old.run)
  const prior=checks()
  assert.equal(prior.length,1)
  assert.notEqual(prior[0].root,f.claim(old).root)
  await f.reopen()
  assert.deepEqual(f.paths(old),[])
  const next=await f.room.sessionPost('main',{text:'@甲 修改订单'})
  await f.pending(2)
  const a=f.agent(next)
  await f.ok(a,'read')
  await f.ok(a,'edit',{old_string:'first=old',new_string:'first=new'})
  assert.equal(f.text(),base.replace('first=old','first=new'))
  assert.equal(readFileSync(path,'utf8'),'scratch')
  assert.deepEqual(checks(),prior)
  assert.equal(f.releases(),0)
})

test('reassigning an untouched stopped job does not claim unrelated files in a peer session',hostOptions,async t=>{
  const f=await shared(t)
  const old=await f.room.sessionPost('main',{text:'@甲 修改报表'})
  await f.pending(1)
  assert.equal(f.claim(old).onDemand,1)
  await f.act(old,'stop')
  await f.wait(old)
  const peer=await f.room.sessionPost('other',{text:'@乙 修改页面'})
  await f.pending(2)
  const b=f.peer(peer)
  await f.ok(b,'read',{file_path:f.report})
  await f.ok(b,'edit',{file_path:f.report,old_string:'old',new_string:'peer'})
  const next=await f.act(old,'reassign',{target:f.db.profiles().find(x=>x.name==='丙').id})
  await f.pending(3)
  assert.deepEqual(f.paths(next),[])
  assert.equal(f.claim(next).onDemand,1)
  const a=f.agent(next)
  await f.ok(a,'read')
  await f.ok(a,'edit',{old_string:'first=old',new_string:'first=updated'})
  assert.deepEqual(f.paths(next),[file])
  assert.equal(f.text(),base.replace('first=old','first=updated'))
  assert.equal(readFileSync(f.report,'utf8'),'note=peer\n')
})

test('missing receipt on a discovered path survives restart without blocking a different file',hostOptions,async t=>{
  const f=await shared(t)
  const old=await f.room.sessionPost('other',{text:'@乙 修改报表'})
  await f.pending(1)
  const b=f.peer(old),result=f.hooks['tools/result']
  await f.ok(b,'read')
  f.hooks['tools/result']=(exec,value)=>result(exec,exec.name==='write'&&!value.isError?{}:value)
  const after=base.replace('first=old','first=updated')
  await f.ok(b,'write',{content:after})
  assert.equal(f.text(),after)
  await f.reopen()
  assert.deepEqual(f.paths(old),[file])
  const checks=()=>f.db.all('SELECT * FROM group_writer_checks')
  const prior=checks()
  assert.equal(prior.length,1)
  assert.equal(prior[0].run,old.run)
  const next=await f.room.sessionPost('main',{text:'@甲 更新统计信息'})
  await f.pending(2)
  const a=f.agent(next)
  await f.ok(a,'read',{file_path:f.report})
  await f.ok(a,'edit',{file_path:f.report,old_string:'note=old',new_string:'note=updated'})
  assert.equal(readFileSync(f.report,'utf8'),'note=updated\n')
  await f.ok(a,'read')
  const edit=await f.run(a,'edit',{old_string:'last=old',new_string:'last=unexpected'})
  assert.match(edit.error.message,/回执待核对|原分工已中断/)
  assert.equal(f.text(),after)
  assert.deepEqual(checks(),prior)
  assert.equal(f.releases(),0)
  assert.equal((await f.deliver(next,'已完成')).status,'blocked')
})

test('opaque commands acquire full protection only at actual admission, including across restart',hostOptions,async t=>{
  const f=await shared(t)
  const old=await f.room.sessionPost('other',{text:'@乙 修改报表'})
  await f.pending(1)
  const command={arguments:{command:'unclassified'}}
  claimCommand(f.room,'other',old.run,command,true)
  assert.deepEqual(f.paths(old),[])
  const release=claimCommand(f.room,'other',old.run,command,false)
  assert.deepEqual(f.paths(old),['.'])
  assert.equal(f.db.get('SELECT count(*) n FROM group_main_writes').n,1)
  release()
  await f.reopen()
  assert.deepEqual(f.paths(old),['.'])
  await f.ok(f.main,'read')
  assert.match((await f.run(f.main,'edit',{old_string:'last=old',new_string:'last=new'})).error.message,/原分工已中断/)
  assert.equal(f.text(),base)
})

test('explicit roots, old declarations and directory claims remain exclusive across an upgrade',hostOptions,async t=>{
  const f=await shared(t)
  const old=await f.room.sessionPost('other',{text:'@乙 修改报表',writeScopes:['.']})
  await f.pending(1)
  const prior=f.claim(old)
  assert.deepEqual(f.paths(old),['.'])
  assert.equal(prior.onDemand,null)
  f.db.db.exec('ALTER TABLE group_writer_claims DROP COLUMN onDemand')
  initWriters(f.db)
  initWriters(f.db)
  assert.deepEqual(f.claim(old),prior)
  for(const [text,writeScopes] of [['修改整个项目',[]],['修改报表',['src']],['修改报表',['.']]]){
    assert.throws(()=>f.db.tx(()=>reserveWriter(f.room,'main','preview',{text,writeScopes,preview:true})),/同一文件/)
  }
  assert.equal(f.releases(),0)
})

test('two pathless jobs cannot overwrite the same line and disjoint files stay writable',hostOptions,async t=>{
  const f=await shared(t)
  const [left,right]=await Promise.all(['main','other'].map(s=>f.room.sessionPost(s,{text:'@甲 修改报表'})))
  await f.pending(2)
  const a=f.agent(left),b=f.peer(right)
  await Promise.all([a,b].map(x=>f.ok(x,'read')))
  const edits=await Promise.all([a,b].map((x,i)=>f.run(x,'edit',{old_string:'first=old',new_string:'first='+i})))
  const index=edits.findIndex(r=>!r.isError)
  assert.equal(edits.filter(r=>r.isError).length,1)
  assert.equal(f.text(),'first='+index+'\nlast=old\n')
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_checks').n,0)
  assert.equal(f.releases(),0)
})
