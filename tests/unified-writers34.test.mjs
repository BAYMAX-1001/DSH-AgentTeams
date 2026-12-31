import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createUserMessage} from '@deepseek-ai/dsh-llm'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {host} from './compaction-host.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {writerWaiting} from '../plugin/group-writers.js'
import {installPolicy} from '../plugin/policy.js'

const file='src/shared.txt',base='first=old\n保留原文 🐟\nlast=old\n'
const first=base.replace('first=old','first=new')
const last=s=>s.replace('last=old','last=new')
const patch=(old_string,new_string)=>({old_string,new_string})
const a=patch('first=old','first=new'),b=patch('last=old','last=new')
function bind(f,sid){
  const ws=f.ctx.workspaceRegistry.get()
  if(!ws.sessionIds.includes(sid)){
    const session={id:sid,header:{...f.main.session.header,id:sid},snapshotEvents:()=>[]}
    ws.sessionIds.push(sid)
    f.ctx.agents.set(sid,{...f.main,id:sid,session})
    f.room.workspace.usePreset(session,f.team)
  }
  const route=f.room.group.current(sid)
  f.db.tx(()=>saveBinding(f.room,route,{path:f.repo,confirmed:true,scope:'session',
    locationVersion:locations(f.room,route).locationVersion}))
}
function counter(f){
  let attempts=0,active=0,peak=0
  for(const tool of ['editText','writeText']){
    const native=f.fs[tool].bind(f.fs)
    f.fs[tool]=async(...args)=>{
      attempts++
      peak=Math.max(peak,++active)
      try{return await native(...args)}finally{active--}
    }
  }
  return ()=>({attempts,peak})
}
function drained(f){
  for(const table of ['group_writer_queue','group_main_writes','group_writer_checks','group_merge_conflicts'])
    assert.equal(f.db.get('SELECT count(*) n FROM '+table).n,0,table)
  assert.equal(writerWaiting(f.db,'main:main'),undefined)
}
async function until(fn){
  for(let i=0;i<250;i++){
    if(fn())return
    await sleep(10)
  }
  assert.fail('missing wait')
}
async function pair(t,sid='other',scope=file){
  const f=await mergeHost(t,{file,base})
  if(sid!=='main')bind(f,sid)
  const job=await f.room.sessionPost(sid,{text:'@甲 必须修改 '+file+' 首行',writeScopes:[scope]})
  await f.pending(1)
  const member=f.agent(job)
  member.session.header.parentSession=sid
  await Promise.all([f.ok(f.main,'read'),f.ok(member,'read')])
  return {f,job,member,count:counter(f)}
}

for(const sid of ['main','other'])for(const leaderFirst of [true,false])for(const method of ['edit','write'])
test('34 independent edits retain both receipts '+[sid,leaderFirst,method],hostOptions,async t=>{
  const {f,member,job,count}=await pair(t,sid)
  const left=()=>f.ok(member,method,method==='edit'?a:{content:first})
  const right=()=>f.ok(f.main,method,method==='edit'?b:{content:last(base)})
  const [one,two]=leaderFirst?[right,left]:[left,right]
  await one()
  assert.match(JSON.stringify((await two()).content),/已自动合并/)
  assert.equal(f.text(),last(first))
  assert.deepEqual(count(),{attempts:2,peak:1})
  assert.equal((await f.deliver(job,'已修改首行')).status,'done')
  drained(f)
})

for(const method of ['edit','write'])for(const leaderFirst of [true,false])
test('34 identical concurrent intent causes one native mutation '+[method,leaderFirst],hostOptions,async t=>{
  const {f,member,count,job}=await pair(t)
  const send=x=>f.ok(x,method,method==='write'?{content:first}:a)
  const actors=leaderFirst?[f.main,member]:[member,f.main]
  await send(actors[0])
  const version=f.db.get('SELECT stamp FROM group_writer_journal').stamp
  const same=await send(actors[1])
  assert.match(JSON.stringify(same.content),/未重复写入/)
  assert.equal(same.value.before,same.value.after)
  assert.equal(f.text(),first)
  assert.deepEqual(count(),{attempts:1,peak:1})
  const row=f.db.get('SELECT stamp,pending FROM group_writer_journal')
  assert.equal(row.stamp,version)
  assert.equal(row.pending,null)
  const receipt=await f.deliver(job,'已核对')
  // A mandatory author still needs their own contribution.
  assert.equal(receipt.status,leaderFirst?'blocked':'done')
  drained(f)
})

test('34 slow owner, compressed leader and another file proceed without premature dispatch',hostOptions,async t=>{
  const {f,member,job}=await pair(t)
  const entered=Promise.withResolvers(),hold=Promise.withResolvers()
  const native=f.fs.editText.bind(f.fs)
  let edits=0
  f.fs.editText=async(...args)=>{
    edits++
    if(edits===1){entered.resolve();await hold.promise}
    return native(...args)
  }
  const h=await host(t,{f})
  const left=f.run(member,'edit',a)
  await Promise.race([entered.promise,left.then(()=>assert.fail('owner never wrote'))])
  const right=f.run(f.main,'edit',b,AbortSignal.timeout(20000))
  try{
    await until(()=>writerWaiting(f.db,'main:main'))
    const file_path=join(f.repo,'src','independent.txt')
    await f.ok(f.main,'write',{file_path,content:'ok'})
    assert.equal(readFileSync(file_path,'utf8'),'ok')
    for(let i=0;i<3;i++){
      if(i)h.chunks()
      assert.ok(await h.compact())
      h.sync()
    }
    await sleep(3150)
    assert.ok(writerWaiting(f.db,'main:main'))
    assert.equal(edits,1)
  }finally{hold.resolve()}
  for(const r of await Promise.all([left,right]))assert.equal(r.isError,false,r.error?.message)
  assert.equal((await f.deliver(job,'已交付')).status,'done')
  assert.equal(f.text(),last(first))
  assert.equal(edits,2)
  drained(f)
})

for(const stop of ['abort','turn/end','release'])
test('34 exclusive directory waits without retaining a write on '+stop,hostOptions,async t=>{
  const {f,member,job,count}=await pair(t,'other','src/')
  const signal=new AbortController()
  const right=f.run(f.main,'edit',b,signal.signal).catch(e=>({isError:true,error:e}))
  await until(()=>writerWaiting(f.db,'main:main'))
  assert.deepEqual(count(),{attempts:0,peak:0})
  if(stop==='abort')signal.abort()
  if(stop==='turn/end')f.hooks['session/event'](f.main.session,{type:'turn/end'})
  if(stop!=='release')assert.ok((await right).isError)
  await f.ok(member,'edit',a)
  assert.equal((await f.deliver(job,'已修改')).status,'done')
  if(stop==='release')assert.equal((await right).isError,false)
  assert.equal(f.text(),stop==='release'?last(first):first)
  assert.deepEqual(count(),{attempts:stop==='release'?2:1,peak:1})
  drained(f)
})

for(const kind of ['overlap','external','partial','denied','missing'])
test('34 leader never borrows evidence or approval '+kind,hostOptions,async t=>{
  const {f,member,job,count}=await pair(t)
  if(kind==='missing'){
    const end=f.hooks['tools/result']
    f.hooks['tools/result']=(e,r)=>end(e,e.name==='edit'?{}:r)
  }
  await f.ok(member,'edit',a)
  if(kind==='external')writeFileSync(f.pathname,first.replace('new','xxx'))
  if(kind==='partial')await f.ok(f.main,'read',{limit:1})
  if(kind==='denied'){
    f.gate=async(e,next)=>e.name==='write'&&e.arguments.content===last(first)?{kind:'ask',reason:'核对合并内容'}:next()
    f.approve=async()=>'rejected'
  }
  const content=kind==='overlap'?base.replace('first=old','first=rival'):last(base)
  const result=await f.run(f.main,'write',{content})
  assert.equal(result.isError,true)
  assert.equal(f.text(),kind==='external'?first.replace('new','xxx'):first)
  assert.deepEqual(count(),{attempts:1,peak:1})
  if(kind==='missing'){
    assert.equal(f.db.get('SELECT count(*) n FROM group_writer_checks').n,1)
    await f.restart()
    installPolicy(f.ctx,f.db,f.flow.health)
    assert.equal((await f.run(f.main,'write',{content})).isError,true)
    assert.equal(f.text(),first)
    assert.equal(f.calls.length,1)
    assert.equal(count().attempts,1)
  }else if(kind==='external')assert.notEqual((await f.deliver(job,'完成')).status,'done')
})

const rounds=Number(process.env.UNIFIED_ROUNDS||3)
for(const nativePolicy of [true,false])
test('34 mixed leaders and members with repeated compaction, native='+nativePolicy,{...hostOptions,timeout:480000},async t=>{
  assert.ok(Number.isInteger(rounds)&&rounds>0&&rounds<=100)
  const n=Number(process.env.UNIFIED_SESSIONS||3)
  assert.ok(Number.isInteger(n)&&n>=2&&n<=10)
  const lines=Array.from({length:2*n},(_,i)=>'field['+i+']=0')
  const text=()=>lines.join('\n')+'\n保留尾行 🐟\n'
  const f=await mergeHost(t,{file,base:text(),nativePolicy})
  const group=[],jobs=[],count=counter(f)
  for(let i=0;i<n;i++){
    const sid=i?'other'+i:'main'
    if(i)bind(f,sid)
    const job=await f.room.sessionPost(sid,{text:'@甲 必须修改 '+file+' 独立字段 '+i,writeScopes:[file]})
    jobs.push(job)
    await f.pending(i+1)
    const member=f.agent(job),leader=f.ctx.agents.get(sid)
    member.session.header.parentSession=sid
    const request=f.calls.find(c=>c.task.run===job.run).request
    for(const actor of [leader,member]){
      const initial=createUserMessage({source:actor===member?{kind:'user',rpcId:request}:{kind:'user'},content:[{type:'text',text:'更新独立字段'}]})
      const h=await host(t,{sessionId:actor.session.id,initial})
      actor.session.snapshotEvents=()=>h.session.snapshotEvents()
      group.push({actor,h})
    }
  }
  let compressions=0,duplicates=0
  for(let r=1;r<=rounds;r++){
    const prior=text()
    await Promise.all(group.map(({actor})=>f.ok(actor,'read')))
    if(r===1||r%5===0||r===rounds){
      for(const {h} of group){
        if(h.requests.length)h.chunks()
        assert.ok(await h.compact())
        compressions++
      }
    }
    const submit=group.map(({actor},i)=>{
      const old=lines[i],value=lines[i]='field['+i+']='+r
      const args=(i+r)%3?['edit',patch(old,value)]:['write',{content:prior.replace(old,value)}]
      return ()=>f.run(actor,...args,AbortSignal.timeout(60000))
    })
    const order=submit.slice(r%group.length).concat(submit.slice(0,r%group.length))
    for(const result of await Promise.all(order.map(fn=>fn())))assert.equal(result.isError,false,result.error?.message)
    assert.equal(f.text(),text())
    const repeats=await Promise.all([...order,...order].map(fn=>fn()))
    for(const result of repeats){
      assert.equal(result.isError,true)
      assert.match(JSON.stringify(result),/重复执行/)
      duplicates++
    }
    assert.equal(f.text(),text())
    assert.deepEqual(count(),{attempts:group.length*r,peak:1})
    drained(f)
  }
  for(const job of jobs)assert.equal((await f.deliver(job,'已更新指定字段')).status,'done')
  assert.equal(f.calls.length,n)
  assert.equal(f.text(),text())
  t.diagnostic(JSON.stringify({sessions:n,actors:group.length,rounds,compressions,duplicates,...count()}))
})
