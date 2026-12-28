import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync,symlinkSync,linkSync} from 'node:fs'
import {join} from 'node:path'
import {fixture,item} from './dispatch-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {writePaths,writerPrompt} from '../plugin/group-writers.js'
import {agentPresetId} from '../plugin/presets.js'
import {installPolicy} from '../plugin/policy.js'

const file='src/orders.js'
const claim=(f,r)=>f.db.get('SELECT * FROM group_writer_claims WHERE run=?',r.run)
const paths=(f,r)=>JSON.parse(claim(f,r).paths)
function bind(f,sid='main',dir='repo'){
  const route=f.room.group.current(sid),path=join(f.path,dir)
  mkdirSync(join(path,'src'),{recursive:true})
  f.db.tx(()=>saveBinding(f.room,route,{path,confirmed:true,scope:'session',locationVersion:locations(f.room,route).locationVersion}))
  return path
}
function setup(t){
  const f=fixture(t)
  f.ctx.workingDirectory={get:s=>s.header.cwd}
  installPolicy(f.ctx,f.db,f.flow.health)
  f.repo=bind(f)
  f.user('q','核对订单导出')
  return f
}
function worker(f,r){
  const {branch,member,request,task}=f.calls.find(c=>c.task.run===r.run)
  const cwd=f.db.detail(task.id).cwd
  mkdirSync(cwd,{recursive:true})
  const event={type:'user/message',data:{source:{kind:'user',rpcId:request}}}
  const session={id:branch,header:{id:branch,origin:'side',parentSession:task.parentSession,cwd,agentPreset:agentPresetId(member.id)},
    snapshotEvents:()=>[event]}
  const guard=(name,file_path,receipt=false)=>{
    const exec={agent:{session},name,arguments:{file_path}}
    const result=f.hooks.guard(exec)
    if(receipt)f.hooks['tools/result'](exec,{isError:!!result})
    return result
  }
  return {guard,event,cwd}
}

test('same-file probes 24–27 serialize compound edits and leave review or private work parallel',async t=>{
  const f=setup(t)
  for(const text of ['修改 src/orders.js 的分页','检查并修复 src/orders.js','给 src/orders.js 补上漏掉的字段',
    '先排查然后修正 src/orders.js','review and edit src/orders.js']){
    assert.deepEqual(writePaths(text),[file])
    f.user('q'+f.calls.length,'核对订单修改')
    const n=f.calls.length,[a,b]=await f.send([item('修改 '+file),item(text,'乙')])
    await f.pending(n+1)
    assert.match(f.room.group.control.summary('main',b.run).detail,/并行修改.*等待甲释放文件/)
    await f.deliver(a,'完成')
    await f.pending(n+2)
    await f.deliver(b,'完成')
  }
  for(const text of ['只读核对','检查修复方案','请检查但不要修复','仅检查并提出修改建议','> 检查并修复'])
    assert.deepEqual(writePaths(text+' '+file),[])
  f.user('new','核对订单修改')
  const n=f.calls.length
  await f.send([item('修改 '+file),item('只读核对 '+file,'乙')])
  await f.pending(n+2)
})

test('a newly observed write expands one durable claim atomically and a rejected change leaves no residue',async t=>{
  const f=setup(t)
  const [a,b]=await f.send([item('核对导出'),item('核对分页','乙')])
  await f.pending(2)
  const x=worker(f,a),y=worker(f,b),generation=claim(f,a).generation
  assert.equal(x.guard('edit','./src/tmp/../orders.js',true),undefined)
  assert.deepEqual(paths(f,a),[file])
  assert.equal(claim(f,a).generation,generation)
  assert.match(y.guard('write','SRC\\Orders.js'),/等待甲释放文件/)
  assert.match(y.guard('edit',join(f.repo,file)),/等待甲释放文件/)
  assert.equal(y.guard('read',file),undefined)
  for(const w of [x,y])assert.equal(w.guard('write','deliverables/result.md'),undefined)
  assert.deepEqual(paths(f,b),[])
  assert.equal(y.guard('write','src/other.js'),undefined)
  assert.deepEqual(paths(f,b),['src/other.js'])
  await f.act(a,'pause')
  assert.ok(x.guard('edit','src/new.js'))
  assert.match(y.guard('edit',file),/等待甲释放文件/)
  await f.act(a,'continue')
  assert.equal(x.guard('edit',file,true),undefined)
  await f.deliver(a,'已交付')
  assert.equal(y.guard('edit',file),undefined)
  assert.ok(x.guard('edit',file))
})

test('a changed request, current owner or repository fences late tools, shell calls never imply isolation',async t=>{
  const f=setup(t)
  const [a]=await f.send([item('核对订单')])
  await f.pending(1)
  const x=worker(f,a)
  assert.equal(x.guard('pwsh',file),undefined)
  assert.match(writerPrompt(f.db,a.run),/不保证隔离/)
  assert.deepEqual(paths(f,a),[])
  const src=x.event.data.source
  const request=src.rpcId
  src.rpcId='stale'
  assert.match(x.guard('write',file),/请求或原分工/)
  src.rpcId=request
  bind(f,'main','changed')
  assert.match(x.guard('write',file),/仓库已变化/)
  assert.deepEqual(paths(f,a),[])
})

test('recovery retains a dynamic scope, replacement inherits it and the original worker cannot reacquire it',async t=>{
  const f=setup(t)
  const a=await f.room.sessionPost('main',{text:'@甲 核对订单'})
  await f.pending(1)
  const x=worker(f,a)
  assert.equal(x.guard('write',file),undefined)
  await f.restart()
  await assert.rejects(f.room.sessionPost('main',{text:'@乙 检查并修复 '+file}),/并行修改/)
  const b=await f.act(a,'reassign',{target:f.b})
  await f.pending(2)
  assert.deepEqual(paths(f,b),[file])
  assert.ok(x.guard('write',file))
  assert.equal(worker(f,b).guard('write',file),undefined)
})

test('only a matching main tool receipt releases its file and wakes a waiting plan',async t=>{
  const f=setup(t)
  const exec={agent:f.main,name:'edit',arguments:{file_path:join(f.repo,file)}}
  assert.equal(f.hooks.guard(exec),undefined)
  const draft=await f.call('group_plan',{op:'draft',goal:'整理订单数据',tasks:[
    {id:'a',task:'检查并修复 '+file,member:'甲'},{id:'b',task:'检查订单',member:'乙'}]})
  await f.pending(1)
  const wait=()=>f.db.get('SELECT reason FROM group_workflow_wait WHERE workflow=?',draft.id)
  assert.match(wait().reason,/等待负责人释放文件/)
  f.hooks['tools/result']({...exec},{isError:false})
  assert.ok(wait())
  f.hooks['tools/result'](exec,{isError:false})
  await f.pending(2)
  assert.equal(wait(),undefined)
  assert.match(f.hooks.guard({...exec}),/等待甲释放文件/)
})

test('main calls use a session-scoped call id and cancellation without a tool result releases at turn end',async t=>{
  const f=setup(t)
  const controller=new AbortController()
  const exec={agent:f.main,name:'write',callId:'alpha',arguments:{file_path:join(f.repo,file)}}
  const count=()=>f.db.get('SELECT count(*) n FROM group_main_writes').n
  const event=(session,type,id)=>f.hooks['session/event'](session,{type,data:{message:{toolCallId:id,isError:false}}})
  assert.equal(f.hooks.guard(exec),undefined)
  event(f.ctx.agents.get('other').session,'tool/result','alpha')
  assert.equal(count(),1)
  f.hooks['tools/result']({...exec},{isError:true})
  assert.equal(count(),0)
  assert.equal(f.hooks.guard({...exec,callId:'beta'}),undefined)
  f.hooks['tools/result'](exec,{isError:false})
  assert.equal(count(),1)
  event(f.main.session,'tool/result','beta')
  assert.equal(count(),0)
  assert.equal(f.hooks.guard({...exec,callId:'cancel',signal:controller.signal}),undefined)
  controller.abort()
  assert.equal(count(),1)
  event(f.main.session,'turn/end')
  assert.equal(count(),0)
})

test('directory aliases and late hard links conflict without disclosing another session’s member or path',async t=>{
  const f=setup(t)
  bind(f,'other')
  writeFileSync(join(f.repo,file),'x')
  const [a,b]=await f.send([{...item('核对相关文件'),writeScopes:['src']},item('核对分页','乙')])
  await f.pending(2)
  try{symlinkSync(join(f.repo,'src'),join(f.repo,'alias'),'junction')}
  catch(e){if(e.code==='EPERM')return t.skip('当前沙箱不允许创建目录联接');throw e}
  const x=worker(f,a),y=worker(f,b)
  assert.match(y.guard('write','alias/future.js'),/等待甲释放文件/)
  assert.equal(x.guard('edit',file),undefined)
  linkSync(join(f.repo,file),join(f.repo,'second.js'))
  assert.match(y.guard('write','second.js'),/等待甲释放文件/)
  const queued=await f.room.sessionPost('other',{text:'@乙 修改 alias/future.js'})
  const detail=f.room.group.control.summary('other',queued.run).detail
  assert.match(detail,/等待其他成员释放文件/)
  assert.doesNotMatch(detail,/甲|alias|src/)
})
