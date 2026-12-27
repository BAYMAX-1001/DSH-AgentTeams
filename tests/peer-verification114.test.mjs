import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {fixture,item} from './dispatch-fixture.mjs'
import {agentPresetId} from '../plugin/presets.js'
import {prepare} from '../plugin/files.js'
import {beginVerification} from '../plugin/peer-verification.js'

const source='deliverables/orders.cjs',suite='deliverables/orders.test.cjs'
const code='module.exports = n => n + 1\n'
const cases="require('node:test')('next page',()=>require('node:assert/strict').equal(require('./orders.cjs')(1),2))\n"
async function outcome(f){
  return (await f.room.sessionInfo('main')).group.find(m=>m.key==='u:root').delivery80
}

async function scenario(t,mode){
  const multi=['mixed','subset','missing-part'].includes(mode)
  const py='deliverables/orders.py',pySuite='deliverables/test_orders.py'
  const f=fixture(t)
  f.user('root','修复分页代码并由另一位成员独立测试。')
  const [a,b]=await f.send([item('修复分页代码'),item('核对甲的交付并测试','乙')])
  await f.pending(2)
  await f.end('已安排甲开发、乙测试。')
  f.ctx.workingDirectory={get:s=>s.header.cwd}
  const branch=job=>{
    const {task,member,branch,request,signal}=f.calls.find(v=>v.task.run===job.run)
    const cwd=prepare(f.db,task),tools=new Map()
    const session={id:branch,header:{id:branch,cwd,origin:'side',parentSession:'main',agentPreset:agentPresetId(member.id)},
      snapshotEvents:()=>[{type:'user/message',data:{source:{kind:'user',rpcId:request},content:[]}}]}
    const agent={session,ctx:{tools:{register(tool){tools.set(tool.name,tool);return ()=>tools.delete(tool.name)}}}}
    const dispose=f.room.group.install(agent,{task,request,signal})
    const tool=async(name,args,failed=false)=>{
      const exec={name,arguments:args,agent,signal}
      assert.equal(f.hooks.guard(exec),undefined)
      let result
      if(name==='write')writeFileSync(join(cwd,args.file_path),args.content)
      if(name==='group_read_attachment')result=JSON.parse(JSON.parse(await tools.get(name).execute(args,exec)).text).text
      if(name==='pwsh'&&multi&&args.command.startsWith('python')&&process.env.AGENT_TEAMS_PYTHON){
        const result=execFileSync(process.env.AGENT_TEAMS_PYTHON,args.command.split(' ').slice(1),{cwd,encoding:'utf8',env:{...process.env,PYTHONNOUSERSITE:'1',PYTHONDONTWRITEBYTECODE:'1'}})
        assert.equal(result,'')
      }
      if(name==='pwsh'&&(mode==='real'||multi&&args.command.startsWith('node'))){
        const env={...process.env}
        delete env.NODE_TEST_CONTEXT
        const stdout=execFileSync(process.execPath,['--test',source,suite],{cwd,encoding:'utf8',env})
        assert.match(stdout,/next page/)
      }
      if(name==='pwsh'&&mode==='during')writeFileSync(join(cwd,source),code+'// changed')
      f.hooks['tools/result'](exec,{isError:failed})
      return result
    }
    return {cwd,dispose,tool,write:(file_path,content)=>tool('write',{file_path,content})}
  }
  const writer=branch(a),peer=branch(b)
  await writer.write(source,code)
  if(mode==='extra')await writer.write('elsewhere.cjs',code)
  if(multi)await writer.write(py,'def page(n): return n + 1\n')
  writer.dispose()
  await f.deliver(a,'已修复分页，交付 '+source+(multi?' 和 '+py:'')+'。')
  const original=(await f.room.sessionInfo('main')).group.find(m=>m.run===a.run&&m.kind==='reply')
  const read=(name='orders.cjs')=>peer.tool('group_read_attachment',{source:original.key,index:original.media.findIndex(f=>f.name===name)})
  const backend=multi&&await read('orders.py')
  const text=['no-read','late-read'].includes(mode)?code:await read()
  assert.equal(text,code)
  await peer.write(source,mode==='namesake'?code+'// changed':text)
  await peer.write(suite,cases)
  if(multi){
    await peer.write(py,backend)
    await peer.write(pySuite,'import unittest\nfrom deliverables.orders import page\nclass Orders(unittest.TestCase):\n    def test_page(self): self.assertEqual(page(2),3)\n')
  }
  if(mode==='late-read')await read()
  if(mode==='wrong-cwd')f.ctx.workingDirectory.get=()=>writer.cwd
  const command=mode==='generic'?'npm test':'node --test '+(mode==='suite-only'?'':source+' ')+suite
  if(mode!=='no-test')await peer.tool('pwsh',{command},mode==='failed')
  if(multi&&mode!=='missing-part')await peer.tool('pwsh',{command:'python -m unittest '+(mode==='subset'?'':py+' ')+pySuite})
  peer.dispose()
  const report=mode==='no-result'?'已运行分页用例':mode==='negative'?'分页测试没有通过':'分页测试 1 项通过'
  await f.deliver(b,report+'，测试文件 '+suite+(multi?' 和 '+pySuite:'')+'。')
  const confirm=()=>f.call('group_review',{decisions:[a,b].map(({run})=>({run,action:'accept',reason:'分页和测试结果一致。'}))})
  if(mode==='negative')await assert.rejects(confirm(),/核验仍有失败/)
  else if(mode!=='no-review')await confirm()
  await f.end('分页已修复，甲乙分别完成开发与验证，测试通过。')
  if(mode==='negative'&&f.notices.at(-1).source.summaryOnly)await f.end('分页测试没有通过。')
  return {f,a,b,writer,peer}
}

test('114 independent member runs Node against the same delivered version, drift invalidates both copies',async t=>{
  const {f,writer,peer}=await scenario(t,'real')
  const status=await outcome(f)
  assert.equal(status.state,'automatic',JSON.stringify(status))
  assert.match(status.reason,/同一交付版本/)
  assert.doesNotMatch(JSON.stringify(f.db.all('SELECT * FROM workspace_test_inputs')),/orders|node|next page/)
  await f.restart()
  assert.equal((await outcome(f)).state,'automatic')
  writeFileSync(join(writer.cwd,source),code+'// changed')
  assert.equal((await outcome(f)).state,'review')
  writeFileSync(join(writer.cwd,source),code)
  writeFileSync(join(peer.cwd,source),code+'// changed')
  assert.equal((await outcome(f)).state,'review')
})

test('114 no cross-member approval on statements, names alone, unrelated suites or missing authority',async t=>{
  for(const mode of ['no-read','late-read','no-test','namesake','extra','wrong-cwd','suite-only','generic','failed',
    'during','no-review','no-result','negative']){
    const {f}=await scenario(t,mode)
    if(mode==='negative'){
      const request=(await f.room.sessionInfo('main')).group.find(m=>m.key==='u:root')
      assert.equal(request.leaderTasks.state,'blocked')
      assert.ok(!request.delivery80?.closed)
      assert.ok(request.requirementEvidence.issues.some(i=>i.metric==='失败'))
    }else assert.equal((await outcome(f))?.state,'review',mode)
  }
})

test('114 Python command receipts bind all explicit input paths without accepting command overrides',async t=>{
  const f=fixture(t)
  f.user('root','修复分页代码')
  const [job]=await f.send([item('修复分页代码')])
  await f.pending(1)
  const root=prepare(f.db,f.calls[0].task)
  writeFileSync(join(root,'deliverables/orders.py'),'def next_page(n): return n + 1\n')
  writeFileSync(join(root,'deliverables/test_orders.py'),'from orders import next_page\ndef test_page(): assert next_page(1) == 2\n')
  const who=f.db.profiles().find(p=>p.id===f.a)
  const link={root,run:job.run,agent:f.a,project:{bindingId:'team'},who,a:who}
  const exec={agent:{session:{}},name:'bash',arguments:{command:'python -m pytest deliverables/orders.py deliverables/test_orders.py'}}
  const finish=beginVerification(exec,link,()=>root)
  assert.match(finish(link),/^[0-9a-f]{64}$/)
  assert.equal(finish({...link,agent:f.b}),undefined)
  exec.arguments.cwd='other'
  assert.equal(finish(link),undefined)
  assert.equal(beginVerification(exec,link,()=>root),undefined)
  await f.deliver(job,'已修复分页。')
  await f.end('已处理。')
})

test('114 acceptance is bound to both side branches, dispatch, source receipt and current permissions',async t=>{
  const {f,a,b}=await scenario(t)
  assert.equal((await outcome(f)).state,'automatic')
  const check=async(query,...args)=>{
    f.db.db.exec('SAVEPOINT tamper114')
    try{
      assert.equal(f.db.sql(query,...args).changes,1)
      assert.notEqual((await outcome(f))?.state,'automatic',query)
    }finally{f.db.db.exec('ROLLBACK TO tamper114; RELEASE tamper114')}
    assert.equal((await outcome(f)).state,'automatic')
  }
  await check("UPDATE group_deliveries SET branch=? WHERE run=?",'side-'+a.thread,b.run)
  await check("UPDATE group_dispatches SET anchor='u:another' WHERE run=?",a.run)
  await check("UPDATE project_references SET entry=json_set(entry,'$.key','m:0') WHERE run=? AND read=1",b.run)
  await check("UPDATE project_references SET entry=json_set(entry,'$.bodyId','different') WHERE run=? AND read=1",b.run)
  await check("UPDATE project_references SET entry=json_set(entry,'$.partial',1) WHERE run=? AND read=1",b.run)
  await check("UPDATE group_media_data SET data=X'00' WHERE digest IN (SELECT digest FROM group_media WHERE run=?)",a.run)
  f.db.save({...f.db.profiles().find(p=>p.id===f.b),policy:'read'},f.models)
  assert.notEqual((await outcome(f))?.state,'automatic')
})

test('118 separately tested frontend and backend require the complete same-version operand set, including suites',async t=>{
  const {f,peer}=await scenario(t,'mixed')
  const d=await outcome(f)
  assert.equal(d.state,'automatic',JSON.stringify(d))
  assert.equal(d.tests[0].matched,true)
  assert.deepEqual(d.tests[0].suites,['Node','unittest'])
  assert.doesNotMatch(JSON.stringify(f.db.all('SELECT * FROM workspace_test_scopes')),/deliverables|orders|python|unittest /)
  await f.restart()
  assert.equal((await outcome(f)).tests[0].matched,true)
  writeFileSync(join(peer.cwd,'deliverables/orders.py'),'# changed')
  assert.equal((await outcome(f)).state,'review')
  for(const mode of ['subset','missing-part','generic']){
    const other=await scenario(t,mode)
    const ack=await outcome(other.f)
    assert.equal(ack.state,'review',mode)
    assert.equal(ack.tests[0].matched,false)
  }
})
