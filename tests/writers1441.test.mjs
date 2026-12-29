import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import {setImmediate as tick,setTimeout as delay} from 'node:timers/promises'
import {fixture,item} from './dispatch-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {agentPresetId} from '../plugin/presets.js'
import {installPolicy} from '../plugin/policy.js'

const file='src/orders.js'
function setup(t){
  const f=fixture(t,{extras:['丙','丁']})
  f.ctx.workingDirectory={get:s=>s.header.cwd}
  installPolicy(f.ctx,f.db,f.flow.health)
  f.repo=join(f.path,'repo')
  mkdirSync(join(f.repo,'src'),{recursive:true})
  const r=f.room.group.current('main')
  f.db.tx(()=>saveBinding(f.room,r,{path:f.repo,confirmed:true,scope:'session',locationVersion:locations(f.room,r).locationVersion}))
  f.user('q','核对订单导出')
  f.receipt=r=>f.room.group.control.summary('main',r.run)
  return f
}
function agent(f,r){
  const {branch,member,request,task}=f.calls.find(c=>c.task.run===r.run)
  const cwd=f.db.detail(task.id).cwd
  mkdirSync(cwd,{recursive:true})
  return {session:{id:branch,header:{id:branch,origin:'side',parentSession:'main',cwd,agentPreset:agentPresetId(member.id)},
    snapshotEvents:()=>[{type:'user/message',data:{source:{kind:'user',rpcId:request}}}]}}
}
let id=0
function tool(f,actor,name='write',file_path=join(f.repo,file),signal=new AbortController().signal){
  const exec={agent:actor,name,callId:String(++id),arguments:{file_path},signal}
  const run=async(decision={kind:'allow'})=>{
    const gate=await f.hooks['tools/pre-execute'](exec,async()=>decision)
    if(gate.kind!=='allow')return gate.reason||gate.kind
    return f.hooks.guard(exec)
  }
  function end(result){
    if(!result&&name==='read'&&actor===f.main){
      const lines=readFileSync(file_path,'utf8').replace(/\r?\n$/,'').split(/\r?\n/).map((text,i)=>({text,number:i+1}))
      result={isError:false,meta:{lines,totalLines:lines.length,offset:1}}
    }
    f.hooks['tools/result'](exec,result||{isError:false})
  }
  return {exec,run,end}
}

for(const interrupted of [true,false])test('a read-only second dispatch does not reserve the repository for review criteria, interrupted='+interrupted,async t=>{
  const f=setup(t)
  const [first]=await f.send([item('修改 '+file,'丙')])
  await f.pending(1)
  await f.end('已派发')
  if(interrupted){
    await f.restart()
    if(f.main.status==='running')await f.end('已收到中断回执')
  }
  f.user('two','核对交付清单')
  const [original]=await f.send([item('统计清单')])
  await f.pending(2)
  await f.end('已派发')
  await f.deliver(original,'清单已交付')
  const {receipts:[review]}=await f.call('group_review',{decisions:[{
    run:original.run,member:'乙',action:'review',reason:'逐条比对清单，确认 35 条新增无遗漏、7 处改值标注正确'
  }]})
  await f.pending(3)
  assert.equal(f.db.get('SELECT paths FROM group_writer_claims WHERE run=?',review.run).paths,'[]')
  assert.equal(f.db.get('SELECT status FROM threads WHERE run=?',first.run).status,interrupted?'interrupted':'running')
  assert.ok(await tool(f,agent(f,review),'write').run())
})

test('ordinary batch queues only the conflicting branch and wakes it once',async t=>{
  const f=setup(t)
  const jobs=[item('修改 '+file),item('编辑 '+file,'乙'),item('只读查看 '+file,'丙')]
  const [a,b,c]=await f.send(jobs,'batch')
  await f.pending(2)
  assert.equal(f.receipt(b).code,'writer_wait')
  assert.equal(f.receipt(b).accepted,false)
  assert.equal(f.receipt(c).accepted,true)
  assert.equal((await f.send(jobs,'batch'))[1].run,b.run)
  await f.deliver(a,'完成')
  await f.pending(3)
  assert.equal(f.receipt(b).accepted,true)
  assert.equal(f.calls.at(-1).task.run,b.run)
})

test('guard waits for the actual owner to finish, then revalidates file and identity',async t=>{
  const f=setup(t)
  const [a,b]=await f.send([item('查看分页'),item('查看订单','乙')])
  await f.pending(2)
  const x=agent(f,a),y=agent(f,b),first=tool(f,x),next=tool(f,y)
  assert.equal(await first.run(),undefined)
  const wait=next.run()
  await tick()
  assert.equal(f.receipt(b).code,'writer_wait')
  const read=tool(f,y,'read')
  assert.equal(await read.run(),undefined)
  read.end()
  first.end()
  await f.deliver(a,'完成')
  assert.equal(await wait,undefined)
  next.end()
  assert.equal(f.calls.length,2)
})

test('twelve consecutive same-file declarations survive repeated settlement without duplicate requests',async t=>{
  const f=setup(t)
  const rows=await Promise.all(Array.from({length:12},(_,i)=>
    f.room.sessionPost('main',{text:'@'+(i%2?'乙':'甲')+' 修改 '+file+' 的第 '+i+' 项'})))
  await f.pending(1)
  const independent=await f.call('group_plan',{op:'draft',goal:'核对文档',tasks:[
    {id:'a',member:'丙',task:'只读检查 '+file},{id:'b',member:'丁',task:'修改 src/other.js'}]})
  await f.pending(3)
  assert.equal(f.room.group.workflow.runs(independent.id).length,2)
  for(let i=0;i<rows.length;i++){
    const row=rows[i]
    assert.equal(f.receipt(row).accepted,true)
    if(rows[i+1])assert.equal(f.receipt(rows[i+1]).code,'writer_wait')
    await Promise.all([f.deliver(row,'已完成'),...Array.from({length:4},()=>f.room.group.plan.settle(row.run))])
    await f.pending(Math.min(4+i,rows.length+2))
  }
  assert.equal(new Set(f.calls.map(c=>c.task.run)).size,14)
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_queue').n,0)
})

test('shared write scope in a collaborative step permits a named reader in parallel and serializes only writers',async t=>{
  const f=setup(t)
  const plan=await f.call('group_plan',{op:'draft',goal:'核对订单数据',tasks:[
    {id:'a',task:'调整订单',members:['甲','乙','丙'],kind:'develop',acceptance:['验证分页'],
      duties:['修改 '+file,'只读查看 '+file,'补齐 '+file+' 字段'],writeScopes:['src']}]})
  await f.pending(2)
  const {workflow}=f.room.group
  const [a,b]=workflow.runs(plan.id)
  assert.equal(a.member,f.a)
  assert.equal(b.member,f.b)
  assert.equal(f.db.get('SELECT paths FROM group_writer_claims WHERE run=?',b.run).paths,'[]')
  await f.deliver(a,'完成')
  await f.pending(3)
  assert.equal(workflow.runs(plan.id).length,3)
})

test('simultaneous DSH preparations cannot grant two writers, and a changed target requires a fresh read',async t=>{
  const f=setup(t)
  writeFileSync(join(f.repo,file),'old')
  const [a,b]=await f.send([item('查看分页'),item('查看订单','乙')])
  await f.pending(2)
  const x=agent(f,a),y=agent(f,b),first=tool(f,x),next=tool(f,y)
  const w1=first.run(),w2=next.run()
  assert.equal(await w1,undefined)
  assert.equal(f.receipt(b).code,'writer_wait')
  writeFileSync(join(f.repo,file),'owner update')
  first.end()
  await f.deliver(a,'完成')
  assert.match(await w2,/文件版本.*重新读取/)
  assert.match(await tool(f,y).run(),/文件版本/)
  const read=tool(f,y,'read')
  assert.equal(await read.run(),undefined)
  read.end()
  const merged=tool(f,y,'edit')
  assert.equal(await merged.run(),undefined)
  merged.end()
  assert.equal(f.db.get("SELECT count(*) n FROM workspace_tool_events WHERE run=? AND name IN ('write','edit')",b.run).n,1)
})

test('even an uncontended write cannot reuse an out-of-date read after a different branch finished',async t=>{
  const f=setup(t)
  writeFileSync(join(f.repo,file),'old')
  const [a,b]=await f.send([item('修改 '+file),item('查看订单','乙')])
  await f.pending(2)
  const y=agent(f,b),read=tool(f,y,'read')
  assert.equal(await read.run(),undefined)
  read.end()
  writeFileSync(join(f.repo,file),'new contents')
  await f.deliver(a,'完成')
  assert.match(await tool(f,y,'edit').run(),/文件版本/)
})

test('a missing write receipt stops the waiting tool and survives restart until a stable main read',async t=>{
  const f=setup(t)
  writeFileSync(join(f.repo,file),'owner')
  const [a,b]=await f.send([item('查看分页'),item('查看订单','乙')])
  await f.pending(2)
  const x=agent(f,a),y=agent(f,b),first=tool(f,x),next=tool(f,y)
  assert.equal(await first.run(),undefined)
  const wait=next.run()
  await tick()
  await f.deliver(a,'仅文字回复')
  assert.match(await wait,/写入回执待核对/)
  assert.equal(f.db.get('SELECT count(*) n FROM workspace_tool_events WHERE run=?',b.run).n,0)
  await f.restart()
  installPolicy(f.ctx,f.db,f.flow.health)
  assert.match(await tool(f,f.main).run(),/写入回执待核对/)
  const bad=tool(f,f.main,'read')
  assert.equal(await bad.run(),undefined)
  bad.end({isError:true})
  assert.match(await tool(f,f.main).run(),/写入回执待核对/)
  const check=tool(f,f.main,'read')
  assert.equal(await check.run(),undefined)
  check.end()
  const fresh=tool(f,f.main)
  assert.equal(await fresh.run(),undefined)
  fresh.end()
  assert.equal(f.calls.length,2)
})

test('main turn end without a write receipt never starts an overlapping plan before review',async t=>{
  const f=setup(t)
  writeFileSync(join(f.repo,file),'owner')
  const main=tool(f,f.main)
  assert.equal(await main.run(),undefined)
  const plan=await f.call('group_plan',{op:'draft',goal:'整理分页',tasks:[
    {id:'a',task:'修改 '+file,member:'甲'},{id:'b',task:'查看 '+file,member:'乙'}]})
  await f.pending(1)
  const reason=()=>f.db.get('SELECT reason FROM group_workflow_wait WHERE workflow=?',plan.id)?.reason
  assert.match(reason(),/等待负责人/)
  f.hooks['session/event'](f.main.session,{type:'turn/end'})
  await tick()
  assert.match(reason(),/写入回执待核对/)
  await f.pending(1)
  const check=tool(f,f.main,'read')
  assert.equal(await check.run(),undefined)
  check.end()
  await f.pending(2)
  assert.equal(reason(),undefined)
})

test('a cyclic live write wait is refused on one side and the first waiter resumes normally',async t=>{
  const f=setup(t)
  const [a,b]=await f.send([item('修改 '+file),item('修改 src/other.js','乙')])
  await f.pending(2)
  const x=tool(f,agent(f,a),'edit',join(f.repo,'src/other.js')),y=tool(f,agent(f,b))
  const waiting=x.run()
  await tick()
  assert.match(await y.run(),/相互等待/)
  await f.deliver(b,'已完成本人修改')
  assert.equal(await waiting,undefined)
  x.end()
  assert.equal(f.calls.length,2)
})

test('cancellation, stop, changing permission and DSH approval all retain their veto',async t=>{
  const f=setup(t)
  const [a,b]=await f.send([item('修改 '+file),item('查看订单','乙')])
  await f.pending(2)
  const actor=agent(f,b),abort=new AbortController()
  const first=tool(f,actor,'write',join(f.repo,file),abort.signal).run()
  await tick()
  abort.abort()
  assert.equal(await first,'cancel')
  const denied=await tool(f,actor).run({kind:'deny',reason:'DSH 拒绝'})
  assert.equal(denied,'DSH 拒绝')
  const ask=tool(f,actor,'write',join(f.repo,'src/other.js'))
  assert.equal(await ask.run({kind:'ask'}),'ask')
  ask.end({isError:true})
  const wait=tool(f,actor).run()
  await tick()
  await f.act(b,'pause')
  assert.match(await wait,/写入请求或原分工/)
  await f.act(b,'continue')
  const stopped=tool(f,actor).run()
  await tick()
  await f.act(b,'stop')
  assert.match(await stopped,/写入请求或原分工/)
  await f.deliver(a,'已完成')
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_checks').n,0)
})

test('expired tool wait fails closed and stopping a queued declaration never dispatches it',async t=>{
  const f=setup(t)
  const [a,b,c]=await f.send([item('修改 '+file),item('查看订单','乙'),item('编辑 '+file,'丙')])
  await f.pending(2)
  const wait=tool(f,agent(f,b)).run()
  await tick()
  await f.act(c,'stop')
  await f.wait(c)
  const now=Date.now
  try{
    Date.now=()=>now()+1000000
    await f.room.group.plan.settle(a.run)
    assert.match(await wait,/等待文件超时/)
  }finally{Date.now=now}
  await f.deliver(a,'完成')
  await f.pending(2)
  assert.equal(f.receipt(c).accepted,false)
})

test('service shutdown cancels both pending DSH waits and unstarted declarations',async t=>{
  const f=setup(t)
  const [,b,c]=await f.send([item('修改 '+file),item('查看订单','乙'),item('编辑 '+file,'丙')])
  await f.pending(2)
  const wait=tool(f,agent(f,b)).run()
  await tick()
  await f.flow.close()
  assert.equal(await wait,'cancel')
  assert.equal(f.calls.length,2)
  assert.equal(f.receipt(c).accepted,false)
})

test('installed DSH pipeline dispatches one body and rejects a stale waiting edit before dispatch',
  {skip:!process.env.DSH_BIN&&'Set DSH_BIN to the local DSH entry point'},async t=>{
  const source=createRequire(process.env.DSH_BIN).resolve('@deepseek-ai/dsh-tools/pipeline')
  const {ToolExecutionPipeline}=await import(pathToFileURL(source))
  const f=setup(t),bodies=[]
  const [a,b]=await f.send([item('查看订单'),item('查看分页','乙')])
  await f.pending(2)
  const host={
    tools:{checkGuards(exec){
      const reason=f.hooks.guard(exec)
      if(reason)return {kind:'deny',reason}
    }},
    waterfall(_,name,...args){return f.hooks[name]?f.hooks[name](...args):args.at(-1)()},
    events:{dispatch:(_,[,name])=>f.hooks[name]?[f.hooks[name]]:[]},
    logger:{warn:m=>assert.fail(m)}
  }
  const body=Promise.withResolvers()
  const tools=new Map(['write','edit'].map(name=>[name,
    {name,output:{schema:{type:'string'},render:(_,text)=>[{type:'text',text}]},
      async execute(args,exec){
        bodies.push(exec.callId)
        await body.promise
        writeFileSync(args.file_path,'owner update')
        return 'saved'
      }}
  ]))
  const pipeline=new ToolExecutionPipeline(host,tools)
  const drive=async exec=>{
    const prepared=await pipeline.prepare(exec)
    const out=prepared.kind==='dispatch'?await pipeline.dispatch(prepared.exec):prepared
    return pipeline.complete(prepared.exec,out)
  }
  const x=tool(f,agent(f,a)),y=tool(f,agent(f,b),'edit')
  const first=drive(x.exec),next=drive(y.exec)
  await tick()
  assert.deepEqual(bodies,[x.exec.callId])
  body.resolve()
  assert.equal((await first).isError,false)
  await f.deliver(a,'已保存')
  const result=await next
  assert.equal(result.isError,true)
  assert.match(result.error.message,/重新读取/)
  assert.deepEqual(bodies,[x.exec.callId])
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_checks').n,0)
})

test('an interrupted plan owner with a missing write receipt requires a stable main read after restart',async t=>{
  const f=setup(t)
  writeFileSync(join(f.repo,file),'before')
  const [original]=await f.send([item('修改 '+file)])
  await f.pending(1)
  const first=tool(f,agent(f,original))
  assert.equal(await first.run(),undefined)
  writeFileSync(join(f.repo,file),'partial result')
  const scope={session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true}
  const flow=p=>f.room.group.workflow.act({...scope,...p})
  const plan=await flow({op:'draft',goal:'继续处理订单',tasks:[
    {id:'A',task:'补充订单',member:f.b,writeScopes:[file]},
    {id:'B',task:'补充说明',member:f.b,after:['A']}]})
  await flow({...plan,op:'confirm',stepwise:false})
  const reason=()=>f.db.get('SELECT reason FROM group_workflow_wait WHERE workflow=? AND node=?',plan.id,'A')?.reason
  assert.match(reason(),/并行修改/)
  await f.restart()
  installPolicy(f.ctx,f.db,f.flow.health)
  await f.room.group.plan.recover()
  const w=(await f.room.sessionInfo('main')).workflows.find(w=>w.id===plan.id)
  const {planContinuations144,continueAction144}=await import('../frontend/composer/continue-plan.mjs')
  const action=continueAction144(planContinuations144(await f.room.sessionInfo('main')).find(x=>x.w.id===w.id))
  await flow(action.body)
  assert.match(reason(),/写入回执待核对/)
  const bad=tool(f,f.main,'read')
  assert.equal(await bad.run(),undefined)
  bad.end({isError:true})
  const unstable=tool(f,f.main,'read')
  assert.equal(await unstable.run(),undefined)
  writeFileSync(join(f.repo,file),'final version')
  unstable.end()
  await tick()
  assert.equal(f.calls.length,1)
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_checks WHERE run=?',original.run).n,1)
  const stable=tool(f,f.main,'read')
  assert.equal(await stable.run(),undefined)
  stable.end()
  await f.pending(2)
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_checks WHERE run=?',original.run).n,0)
  assert.equal(f.db.detail(original.thread).status,'interrupted')
  assert.equal(reason(),undefined)
  assert.deepEqual(f.room.group.workflow.runs(plan.id).map(r=>r.node),['A'])
})

test('two missing receipts require both original-team reads, including across a second restart',async t=>{
  const f=setup(t)
  const paths=[file,'src/reports.js'].map(name=>join(f.repo,name))
  for(const target of paths)writeFileSync(target,'initial')
  const route=f.room.group.current('other')
  f.db.tx(()=>saveBinding(f.room,route,{path:f.repo,confirmed:true,scope:'session',locationVersion:locations(f.room,route).locationVersion}))
  const [owner]=await f.send([item('修改 '+file+' 和 src/reports.js')])
  await f.pending(1)
  const actor=agent(f,owner)
  for(const target of paths){
    assert.equal(await tool(f,actor,'edit',target).run(),undefined)
    writeFileSync(target,'unconfirmed')
  }
  const flow=p=>f.room.group.workflow.act({session:'other',team:f.team,bindingId:route.bindingId,confirmed:true,...p})
  const draft=await flow({op:'draft',goal:'整理两个文件',tasks:[
    {id:'A',task:'修改订单',member:f.b,writeScopes:[file]},
    {id:'B',task:'修改报告',member:f.a,writeScopes:['src/reports.js']}]})
  await flow({...draft,op:'confirm',stepwise:false})
  const restart=async()=>{
    await f.restart()
    installPolicy(f.ctx,f.db,f.flow.health)
    await f.room.group.plan.recover()
  }
  const read=async(who,path)=>{
    const check=tool(f,who,'read',path)
    assert.equal(await check.run(),undefined)
    check.end()
    await tick()
  }
  const checks=()=>f.db.get('SELECT count(*) n FROM group_writer_checks WHERE run=?',owner.run).n
  const {planContinuations144,continueAction144}=await import('../frontend/composer/continue-plan.mjs')
  const recheck=async()=>{
    const [target]=planContinuations144(await f.room.sessionInfo('other'))
    assert.equal(target.kind,'pending')
    await flow(continueAction144(target).body)
    assert.equal(f.db.get('SELECT count(*) n FROM group_writer_retired').n,0)
    assert.equal(f.calls.length,1)
  }
  await restart()
  await read(f.ctx.agents.get('other'),paths[0])
  assert.equal(checks(),2)
  await recheck()
  await read(f.main,paths[0])
  assert.equal(checks(),1)
  await recheck()
  await restart()
  await read(f.main,paths[0])
  assert.equal(checks(),1)
  await recheck()
  await read(f.main,paths[1])
  await f.pending(3)
  assert.equal(checks(),0)
  assert.deepEqual(f.room.group.workflow.runs(draft.id).map(r=>r.node),['A','B'])
  assert.equal(f.calls.filter(c=>c.task.run===owner.run).length,1)
})

test('a missed release of one main write wakes its step while another file stays locked by the same session',async t=>{
  const f=setup(t)
  const first=tool(f,f.main),second=tool(f,f.main,'edit',join(f.repo,'src/reports.js'))
  assert.equal(await first.run(),undefined)
  assert.equal(await second.run(),undefined)
  const draft=await f.call('group_plan',{op:'draft',goal:'整理文件',tasks:[
    {id:'A',task:'核对订单',member:'甲',writeScopes:[file]},
    {id:'B',task:'核对报告',member:'乙',writeScopes:['src/reports.js']}]})
  const wf=f.room.group.workflow,settle=wf.settle
  assert.equal(wf.writerWaiters.get(draft.id).size,2)
  wf.settle=()=>{}
  try{first.end()}finally{wf.settle=settle}
  for(let i=0;i<50&&!f.calls.length;i++)await delay(100)
  assert.deepEqual(wf.runs(draft.id).map(r=>r.node),['A'])
  assert.equal(wf.writerWaiters.get(draft.id).size,1)
  second.end()
  await f.pending(2)
  assert.deepEqual(wf.runs(draft.id).map(r=>r.node),['A','B'])
  assert.equal(wf.writerWaiters.size,0)
})
