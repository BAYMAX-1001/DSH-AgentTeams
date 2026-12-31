// DSH_BIN=/path/to/@deepseek-ai/dsh/lib/bin.js node --test tests/workflow-recover36.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import {setImmediate as tick,setTimeout as delay} from 'node:timers/promises'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {begin,checkpoint,childRows,entry,invoke,lifecycle,start,until} from './workflow-recover36-host.mjs'

const options={...hostOptions,timeout:90000}
const file='src/orders.txt',base='标题=旧\n库存=22\n保留原文🐟\n'
const title={old_string:'标题=旧',new_string:'标题=新'}
const jobs=[{id:'X',member:'乙',task:'核对库存数量'},{id:'Y',member:'甲',task:'核对订单数量'}]
const reply=name=>name==='乙'?'库存数量为 22。':'订单数量为 33。'
const assertRows=(f,p,n)=>{
  const rows=childRows(f,p)
  assert.equal(rows.length,n)
  assert.equal(new Set(rows.map(r=>r.request)).size,n)
  assert.equal(new Set(rows.map(r=>r.run)).size,n)
  for(const row of rows){
    const request=JSON.parse(row.request)
    assert.equal(request[2],p.task.run)
    assert.equal(request[4],'workflow-child')
    assert.equal(f.db.get('SELECT count(*) n FROM group_deliveries WHERE run=?',row.run).n,1)
  }
  return rows
}

async function scenario(t,exercise,{write=false}={}){
  const f=await mergeHost(t,{file,base})
  const env=await lifecycle(f)
  const hosts=[]
  const host=async c=>{
    const h=await checkpoint(t,f,c)
    hosts.push(h)
    return h
  }
  try{
    const parent=await start(f,env,{write})
    const head=await host(parent)
    await exercise({f,env,parent,head,host})
    await until(()=>!f.flow.active.size&&env.runner.stats().active===0)
    assert.equal(env.runner.stats().fallback,0)
    assert.equal(env.runner.stats().started,1)
    assert.equal(env.children.length,1)
    assert.equal(f.db.get('SELECT count(*) n FROM group_writer_queue').n,0)
    assert.equal(f.db.get('SELECT count(*) n FROM group_merge_conflicts').n,0)
    assert.equal(f.db.get('PRAGMA integrity_check').integrity_check,'ok')
  }finally{
    for(const h of hosts)await h.close()
    await env.close()
  }
}

test('36 workflow child receipts survive compaction and duplicate invocations without launching twice',options,t=>
  scenario(t,async({f,parent,head,host})=>{
    const native=f.fs.editText.bind(f.fs)
    let commits=0
    f.fs.editText=async(...args)=>{const r=await native(...args);commits++;return r}
    await f.ok(head.actor,'read')
    await head.compact()
    const first=begin(f,parent,jobs)
    const children=await first.received(2)
    const hosts=await Promise.all(children.map(host))
    await Promise.all([head.compact(),...hosts.map(h=>h.compact())])
    const race=Promise.allSettled(Array.from({length:8},(_,i)=>invoke(f,parent,jobs.map(j=>({...j,id:j.id+i})))))
    await tick()
    assertRows(f,parent,2)
    await Promise.all(children.map(async c=>assert.equal((await f.deliver(entry(c),reply(c.member.name))).status,'done')))
    const result=await first.result
    assert.deepEqual(result.map(r=>r.result),jobs.map(r=>reply(r.member)))
    await race
    await head.compact()
    for(let i=0;i<6;i++){
      const retry=await invoke(f,parent,jobs.map(r=>({...r,id:r.id+'again'+i})))
      assert.deepEqual(retry.map(r=>r.result),jobs.map(r=>reply(r.member)))
      assert.deepEqual(retry.map(r=>r.id),jobs.map(r=>r.id+'again'+i))
    }
    assert.equal(f.calls.length,3)
    assert.ok(assertRows(f,parent,2).every(r=>r.status==='done'))
    await f.ok(head.actor,'edit',title)
    await head.compact()
    assert.match((await f.run(head.actor,'edit',title)).error?.message??'',/重复执行/)
    await f.ok(head.actor,'read')
    assert.equal(commits,1)
    assert.equal(f.text(),base.replace(title.old_string,title.new_string))
    assert.equal((await f.deliver(entry(parent),'已更新并核对订单标题。')).status,'done')
    assert.equal(f.room.group.workflow.read(parent.task.planId).state,'done')
    t.diagnostic(JSON.stringify({compactions:18,children:2,race:8,retries:6,writes:commits}))
  },{write:true}))

test('36 cancelling a duplicate workflow waiter detaches without stopping the original child',options,t=>
  scenario(t,async({f,parent,head})=>{
    const first=begin(f,parent,jobs)
    const children=await first.received(2)
    await head.compact()
    const extra=new AbortController()
    const joined=invoke(f,parent,jobs,extra.signal)
    await tick()
    extra.abort()
    await Promise.race([assert.rejects(joined),delay(2000,undefined,{ref:false}).then(()=>assert.fail('cancelled waiter still attached'))])
    assert.ok(children.every(c=>!c.signal.aborted))
    assertRows(f,parent,2)
    for(const c of children)assert.equal((await f.deliver(entry(c),reply(c.member.name))).status,'done')
    assert.deepEqual((await first.result).map(r=>r.result),jobs.map(r=>reply(r.member)))
    assert.equal((await f.deliver(entry(parent),'已核对。')).status,'done')
  }))

test('36 stopping a parent with pending script work releases queued children without starting them',options,t=>
  scenario(t,async({f,parent,head})=>{
    const many=Array.from({length:12},(_,i)=>({id:'X'+i,member:i%2?'甲':'乙',task:'核对订单编号 '+i}))
    const first=begin(f,parent,many)
    const active=await first.received(3)
    await head.compact()
    assertRows(f,parent,3)
    f.flow.stop(parent.task.id)
    await assert.rejects(first.result)
    await until(()=>!f.flow.active.size)
    assert.equal(f.calls.length,4)
    assert.ok(active.every(c=>c.signal.aborted))
    assert.ok(assertRows(f,parent,3).every(r=>r.status==='interrupted'))
    const control=f.room.group.control
    for(const c of active){
      const row=control.row('main',c.task.run)
      const receipt=control.receipt(row,f.db.snapshot(f.team))
      assert.ok(!receipt.actions.some(x=>['retry','reassign','rework','takeover','remaining'].includes(x)))
    }
    await assert.rejects(invoke(f,parent,many))
    assert.equal(f.calls.length,4)
  }))

for(const kind of ['parent','tool','graceful-shutdown'])test('36 workflow propagates '+kind+' cancellation without redispatch',options,t=>
  scenario(t,async({f,parent,head,host})=>{
    const controller=new AbortController()
    const first=begin(f,parent,jobs,controller.signal)
    const children=await first.received(2)
    const h=await host(children[1])
    await Promise.all([head.compact(),h.compact()])
    assert.equal((await f.deliver(entry(children[0]),reply(children[0].member.name))).status,'done')
    if(kind==='parent')f.flow.stop(parent.task.id)
    else if(kind==='tool')controller.abort()
    else await f.flow.close()
    await assert.rejects(first.result)
    await until(()=>!f.flow.active.has(children[1].task.id))
    assert.ok(children[1].signal.aborted)
    const rows=assertRows(f,parent,2)
    assert.equal(rows.find(r=>r.run===children[0].task.run).status,'done')
    assert.ok(['interrupted','recovering'].includes(rows.find(r=>r.run===children[1].task.run).status))
    if(kind==='tool'){
      await head.compact()
      await assert.rejects(invoke(f,parent,jobs))
      f.flow.stop(parent.task.id)
    }
    await until(()=>!f.flow.active.size)
    assert.equal(f.calls.length,3)
    assert.equal(f.text(),base)
  }))

for(const point of ['plan','running','final','done','tool','reopen'])test('36 workflow approval stays bound to its parent at '+point,options,async t=>{
  const f=await mergeHost(t),env=await lifecycle(f)
  let head
  try{
    f.db.save({...f.db.profiles().find(p=>p.id===f.team),approval:true},f.models)
    const parent=await start(f,env,{approve:true})
    head=await checkpoint(t,f,parent)
    await head.compact()
    const req=[jobs[0]]
    const tool=new AbortController()
    const first=invoke(f,parent,req,tool.signal)
    let returned=false
    first.then(()=>{returned=true},()=>{returned=true})
    await until(()=>childRows(f,parent)[0]?.status==='approval')
    const [child]=childRows(f,parent)
    const detail=()=>f.db.detail(child.thread)
    const approve=slot=>f.flow.approve(child.thread,child.run,slot,true)
    assert.equal(detail().waiting.slot,'plan')
    assert.equal(f.calls.length,1)
    await tick()
    assert.equal(returned,false,'the original caller must wait for approval')
    const approved=['running','final','done'].includes(point)
    if(approved){
      approve('plan')
      await until(()=>f.calls.length===2)
      assert.throws(()=>approve('plan'))
      if(point!=='running'){
        await f.deliver(child,'库存 22。')
        assert.equal(detail().waiting.slot,'final')
        await tick()
        assert.equal(returned,false,'the original caller must wait for final acceptance')
      }
    }
    if(point==='done'){
      approve('final')
      await until(()=>detail().status==='done')
      assert.equal((await first)[0].result,'库存 22。')
      await head.compact()
      assert.equal((await invoke(f,parent,req))[0].result,'库存 22。')
    }
    if(point==='reopen'){
      await head.close()
      head=null
      await env.close()
      await assert.rejects(first)
      await f.restart()
      await f.room.group.workflow.recover()
    }else{
      if(point==='tool'){
        tool.abort()
        await assert.rejects(first)
        await until(()=>detail().status!=='approval')
      }
      f.flow.stop(parent.task.id)
      if(point!=='done')await assert.rejects(first)
    }
    await until(()=>!f.flow.active.size)
    if(point==='running')assert.ok(f.calls[1].signal.aborted)
    if(point!=='done')assert.ok(['interrupted','rejected','cancelled','blocked'].includes(detail().status),detail().status)
    assert.throws(()=>approve('plan'))
    assert.throws(()=>approve('final'))
    assert.equal(f.calls.length,approved?2:1)
    assert.equal(env.runner.stats().started,1)
    assert.equal(env.runner.stats().fallback,0)
  }finally{
    await head?.close()
    if(f.flow.runtime.nativeWorkflow===env.runner)await env.close()
  }
})

test('36 workflow retries in two separate sessions are scoped to their own parent',options,async t=>{
  const f=await mergeHost(t,{file,base}),env=await lifecycle(f)
  const hosts=[]
  try{
    const first=await start(f,env)
    const second=await start(f,env,{session:'other'})
    // The fixture normally assumes "main" for side sessions.
    for(const p of [first,second]){
      const h=await checkpoint(t,f,p)
      h.actor.session.header.parentSession=p.task.parentSession
      hosts.push(h)
    }
    const req=[jobs[0]]
    const handles=[first,second].map(p=>begin(f,p,req))
    await Promise.all(handles.map(h=>h.received(1)))
    await Promise.all(hosts.map(h=>h.compact()))
    const results=await Promise.all([first,second].map(async (p,i)=>{
      const [row]=assertRows(f,p,1)
      const child=f.calls.find(c=>c.task.run===row.run)
      assert.equal(child.task.parentSession,p.task.parentSession)
      const response='库存数量为 '+(i+20)+'。'
      assert.equal((await f.deliver(row,response)).status,'done')
      assert.equal((await handles[i].result)[0].result,response)
      for(let j=0;j<10;j++)assert.equal((await invoke(f,p,req))[0].result,response)
      assert.equal((await f.deliver(entry(p),response)).status,'done')
      return row.run
    }))
    assert.notEqual(...results)
    await until(()=>!env.runner.stats().active)
    assert.equal(f.calls.length,4)
    assert.equal(env.runner.stats().started,2)
    assert.equal(env.runner.stats().fallback,0)
  }finally{
    for(const h of hosts)await h.close()
    await env.close()
  }
})
