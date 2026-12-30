import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync,symlinkSync,linkSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {fixture,item} from './dispatch-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {validateWriter,writePaths,writerRoot} from '../plugin/group-writers.js'
import {observeTeamInput} from '../plugin/group-input.js'

function bind(f,sid='main',dir='one'){
  const r=f.room.group.current(sid),path=join(f.path,dir)
  mkdirSync(join(path,'src'),{recursive:true})
  f.db.tx(()=>saveBinding(f.room,r,{path,confirmed:true,scope:'session',locationVersion:locations(f.room,r).locationVersion}))
  assert.equal(writerRoot(f.room,sid),realpathSync.native(path))
  return path
}
const mention=(f,text,sid='main',more={})=>f.room.sessionPost(sid,{text,...more})
const records=f=>f.db.all('SELECT * FROM group_writer_claims ORDER BY generation')
const waiting=(f,r,sid='main')=>assert.equal(f.room.group.control.summary(sid,r.run).code,'writer_wait')
const write='修改 src/orders.js'
const other='把 src/api/../Orders.js 的分页逻辑改成游标模式'

test('same batch recognizes aliases and write verbs, ignores private output and plain reads',async t=>{
  const f=fixture(t)
  f.user('q','核对导出功能')
  for(const text of [other,'修复 src\\orders.js 中的金额显示','请在 src/orders.js 中增加排序','编辑 ./src/orders.js','fix src/orders.js']){
    f.user('q'+f.calls.length,'核对导出功能')
    const n=f.calls.length,[a,b]=await f.send([item(write),item(text,'乙')])
    await f.pending(n+1)
    waiting(f,b)
    await f.deliver(a,'已完成')
    await f.pending(n+2)
    await f.deliver(b,'已完成')
  }
  assert.deepEqual(writePaths('只读核对 src/orders.js，禁止修改 src/orders.js'),[])
  assert.deepEqual(writePaths('修改 deliverables/same.md，编辑 artifacts/same.md'),[])
  assert.deepEqual(writePaths('修改 src/a.ts 和 src/b.ts'),['src/a.ts','src/b.ts'])
  f.user('q2b','复核导出功能')
  const n=f.calls.length,jobs=await f.send([item(write),item('只读核对 src/orders.js','乙'),item('修改 src/export.js','乙')])
  await f.pending(n+3)
  await Promise.all(jobs.map(r=>f.deliver(r,'完成')))
})

test('manual dispatch and nested manual batches share a claim with leader work across anchors and sessions',async t=>{
  const f=fixture(t)
  bind(f)
  bind(f,'other')
  const {steps:[r,parallel]}=await mention(f,'@甲 '+write+'，@乙 '+other)
  await f.pending(1)
  waiting(f,parallel)
  f.user('q','检查导出功能')
  const [queued]=await f.send([item(other,'乙')])
  waiting(f,queued)
  const cross=await mention(f,'@乙 '+other,'other')
  waiting(f,cross,'other')
  await f.act(r,'pause')
  waiting(f,await mention(f,'@乙 '+other))
  await f.act(r,'continue')
  bind(f,'other','two')
  const second=await mention(f,'@乙 '+other,'other')
  await f.pending(2)
  assert.notEqual(records(f)[0].root,records(f).at(-1).root)
  await f.deliver(r,'完成')
  await f.pending(3)
  assert.equal(f.calls.at(-1).task.run,parallel.run)
  await f.deliver(parallel,'完成')
  await f.pending(4)
  assert.equal(f.calls.at(-1).task.run,queued.run)
  await f.deliver(second,'完成')
})

test('manual serial stages may reuse a file, parallel peers cannot claim it',async t=>{
  const f=fixture(t)
  const plan=await mention(f,'@甲 '+write+'，然后 @乙 '+other)
  await f.pending(1)
  await f.deliver(plan.steps[0],'已提交')
  await f.pending(2)
  await f.deliver(plan.steps[1],'已修复')
})

test('declared directory and supplement cannot race a writer or lock neighboring names',async t=>{
  const f=fixture(t)
  bind(f)
  f.user('q','调整订单模块')
  const [a]=await f.send([item(write)])
  const [queued]=await f.send([{...item('处理数据','乙'),writeScopes:['SRC']}])
  waiting(f,queued)
  await assert.rejects(f.send([{...item('处理数据','乙'),writeScopes:['../escape']}]),/上级目录/)
  const [b]=await f.send([{...item('完成分工','乙'),writeScopes:['src2']}])
  await f.pending(2)
  await assert.rejects(f.act(b,'supplement',{text:other}),/并行修改/)
  assert.equal(f.db.get('SELECT count(*) n FROM group_notes').n,0)
  await f.deliver(a,'完成')
  assert.equal(f.calls.length,2)
  assert.equal(f.room.group.control.summary('main',queued.run).code,'member_wait')
  await f.deliver(b,'完成')
  await f.pending(3)
  await f.deliver(queued,'完成')
})

test('directory links and hard links refer to the same file',async t=>{
  const f=fixture(t)
  const path=bind(f)
  writeFileSync(join(path,'src','orders.js'),'1')
  try{
    symlinkSync(join(path,'src'),join(path,'alias'),'junction')
    linkSync(join(path,'src','orders.js'),join(path,'second.js'))
  }catch(e){
    if(e.code==='EPERM')return t.skip('当前沙箱不允许创建目录联接或硬链接')
    throw e
  }
  const a=await mention(f,'@甲 '+write)
  waiting(f,await mention(f,'@乙 修改 second.js'))
  waiting(f,await mention(f,'@乙 修改 alias/orders.js'))
  await f.deliver(a,'完成')
})

test('racing plan claims wait for a confirmed delivery and recheck the same scope after wake',async t=>{
  const f=fixture(t)
  bind(f)
  f.user('q','并行整理订单和分页')
  const plan=await f.call('group_plan',{op:'draft',goal:'整理订单模块',tasks:[
    {id:'one',task:'整理订单',member:'甲',writeScopes:['src']},
    {id:'two',task:other,member:'乙'}]})
  const wf=f.room.group.workflow
  await Promise.all([wf.wake('main'),wf.wake('main')])
  await f.pending(1)
  assert.equal(wf.runs(plan.id).length,1)
  assert.match(f.db.get('SELECT reason FROM group_workflow_wait WHERE workflow=?',plan.id).reason,/并行修改/)
  await f.deliver(wf.runs(plan.id)[0],'完成')
  await f.pending(2)
  assert.equal(records(f).length,2)
  await f.deliver(wf.runs(plan.id)[1],'完成')
})

test('restart keeps unconfirmed writer, authorized reassignment fences its late return',async t=>{
  const f=fixture(t)
  bind(f)
  const r=await mention(f,'@甲 '+write)
  await f.pending(1)
  const first=records(f)[0].generation
  await f.restart()
  await assert.rejects(mention(f,'@乙 '+other),/并行修改/)
  const next=await f.act(r,'reassign',{target:f.b})
  await f.pending(2)
  assert.ok(records(f)[1].generation>first)
  assert.throws(()=>validateWriter(f.room,'main',r.run),/接管/)
  waiting(f,await mention(f,'@甲 '+write))
  await f.deliver(next,'当前结果')
})

for(const approval of [true,false])test('a declared scope distinguishes writers from readers during a selective hold, approval='+approval,async t=>{
  const f=fixture(t,{approval})
  f.user('q','核对订单和分页')
  const [writer,reader]=await f.send([{...item('核对订单'),writeScopes:['src/orders.js']},item('核对分页','乙')])
  if(approval)await Promise.all([f.wait(writer),f.wait(reader)])
  else await f.pending(2)
  await f.end('已派发')
  f.user('hold','继续调查，不要修改代码')
  const result=observeTeamInput(f.room.group,f.main.session,f.events.at(-1).data)
  assert.equal(result.scope,'writes')
  assert.equal(f.room.group.control.isPaused('main',writer.run),true)
  assert.equal(f.room.group.control.isPaused('main',reader.run),false)
  if(approval)assert.throws(()=>f.flow.approve(writer.thread,writer.run,'plan',true),/暂停/)
  else{
    assert.equal(f.calls.find(c=>c.task.run===writer.run).signal.aborted,true)
    assert.equal(f.calls.find(c=>c.task.run===reader.run).signal.aborted,false)
  }
})
