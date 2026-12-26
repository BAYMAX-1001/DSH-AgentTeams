import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {prepare} from '../plugin/files.js'
import {agentPresetId} from '../plugin/presets.js'
import {listActivity,pendingActivity} from '../plugin/session-activity.js'
import {confirmDelivery} from '../plugin/delivery-close.js'
import {teamRounds37} from '../frontend/chat/round-index.mjs'
import {deliveryArchive82} from '../frontend/delivery/file-index.mjs'
import {leaderInbox80} from '../plugin/inbox-model.js'

const snapshot=f=>f.room.sessionInfo('main')
const root=data=>data.group.find(m=>m.key==='u:root')
const close=data=>root(data).delivery80
async function start(t,text,task=text){
  const f=fixture(t)
  f.user('root',text)
  const [job]=await f.send([item(task)])
  await f.pending(1)
  await f.end('已交给甲')
  const {task:work,member,branch,signal}=f.calls[0]
  const cwd=prepare(f.db,work)
  const session={id:branch,header:{id:branch,cwd,origin:'side',parentSession:'main',agentPreset:agentPresetId(member.id)}}
  f.ctx.workingDirectory={get:()=>cwd}
  const tool=(name,args,failed=false)=>{
    const exec={name,arguments:args,agent:{session},signal}
    assert.equal(f.hooks.guard(exec),undefined)
    if(name==='write')writeFileSync(join(cwd,args.file_path),'private file content')
    f.hooks['tools/result'](exec,{isError:failed,text:'private tool result'})
  }
  const finish=async(body,summary,action,leaderTool)=>{
    await f.deliver(job,body)
    if(leaderTool)f.log('tool/call',{name:leaderTool})
    if(action)await f.call('group_review',{decisions:[{run:job.run,action,reason:'按样例核对了分页结果'}]})
    await f.end(summary)
    return snapshot(f)
  }
  return {f,tool,finish}
}

async function check(f,state,kind){
  const data=await snapshot(f),ack=close(data),pending=['automatic','accepted'].includes(state)?0:1
  assert.equal(ack?.state,state,JSON.stringify(ack))
  if(kind)assert.equal(ack.kind,kind)
  assert.equal(pendingActivity(data).pending,pending)
  assert.equal(leaderInbox80(data,teamRounds37(data),()=>false).pending.length,pending)
  assert.equal((await listActivity(f.room,['main'])).entries[0].pending||0,pending)
  if(state==='automatic'){
    assert.equal(ack.closedAt,null)
    assert.equal(f.db.all('SELECT * FROM group_user_acceptance').length,0)
    assert.equal(data.inboxArchive['u:root'].archived,false)
  }
}

test('106 read-only questions stay out of both inboxes even when the topic describes an operation',async t=>{
  for(const [question,explanation] of [
    ['只分析不修改，为什么订单导出缺失？','导出只读取了第一页，超出分页上限的记录没有返回。'],
    ['解释一下登录原理','服务器通过密码校验识别用户，随后签发会话。'],
    ['介绍一下自动化测试的优缺点','自动化测试可重复执行，但维护用例需要投入时间。'],
    ['@总监 请让报告作者执行 ASK41-A，介绍一下订单系统的优缺点。','支持分页，导出时需要等待。']
  ]){
    const {f,finish}=await start(t,question)
    await finish(explanation,explanation)
    assert.match(parse(f.notices[0]).results[0].decisionHint,/无需询问/)
    await check(f,'automatic','answer')
    await f.restart()
    await check(f,'automatic','answer')
  }
})

test('106 an actual requested document is completed separately from archival and user acceptance',async t=>{
  const {f,tool,finish}=await start(t,'请生成一份说明文档并提供 Markdown 文件','写一份产品说明文档')
  tool('write',{file_path:'deliverables/guide.md'})
  const data=await finish('说明见 deliverables/guide.md。','已附上这份产品说明文档。')
  await check(f,'automatic','document')
  const folder=deliveryArchive82(data,teamRounds37(data))[0][1][0].folder
  assert.equal(folder.automatic,true)
  assert.equal(folder.closed,false)
  assert.equal(folder.pending,false)
  for(const [op,state] of [['reopen','reopened'],['close','accepted']]){
    await confirmDelivery(f.room.group,{...close(await snapshot(f)),session:'main',team:f.team,bindingId:data.bindingId,
      anchor:'u:root',op,confirmed:true})
    await f.restart()
    await check(f,state,'document')
  }
  const missing=await start(t,'请生成一份说明文档并提供 Markdown 文件')
  await missing.finish('已整理说明。','文档已经准备好。')
  await check(missing.f,'review','document')
})

test('106 evidence and a leader decision settle diagnosis or a verified local development task',async t=>{
  const diagnosis=await start(t,'只读定位订单导出问题')
  diagnosis.tool('grep',{pattern:'export'})
  await diagnosis.finish('定位到 export.js:45 仅请求了第一页。','原因是分页没有继续取数。','accept')
  await check(diagnosis.f,'automatic','diagnosis')
  const dev=await start(t,'修复分页代码并测试')
  dev.tool('write',{file_path:'source.js'})
  dev.tool('pwsh',{command:'node --test tests/orders.test.js'})
  await dev.finish('修复了分页取数。分页测试 3 项通过。','已修复分页并核对 3 项用例。','accept')
  await check(dev.f,'automatic','development')
  await dev.f.restart()
  await check(dev.f,'automatic','development')
  const receipts=dev.f.db.all('SELECT * FROM workspace_delivery_operations')
  assert.deepEqual(receipts.map(r=>r.kind),['code','test'])
  assert.doesNotMatch(JSON.stringify(receipts),/source|orders|private|node/)
})

test('106 suggestions, unsupported reports, mixed actions and failed or out-of-order tools cannot certify work',async t=>{
  for(const mode of ['no-tools','test-first','failure','unknown','no-review','user-review','other-action','leader-action']){
    const dev=!['user-review','other-action','leader-action'].includes(mode)
    const {f,tool,finish}=await start(t,dev?'修复分页代码并测试':mode==='user-review'?'解释登录原理，等我验收':
      mode==='other-action'?'解释登录原理，然后登录后台':'解释登录原理')
    if(dev&&mode!=='no-tools'){
      const run=()=>tool('pwsh',{command:mode==='unknown'?'node --test && publish':'node --test'},mode==='failure')
      if(mode==='test-first')run()
      tool('write',{file_path:'source.js'})
      if(mode!=='test-first')run()
    }
    await finish(dev?'已修复。测试 3 项通过。':'登录后建立会话。',dev?'已修复，测试通过。':'通过会话识别用户。',
      mode==='no-review'?undefined:'accept',mode==='leader-action'?'write':undefined)
    await check(f,'review')
  }
})

test('106 a hidden earlier operation or permission failure stays visible despite later successful reads',async t=>{
  const {f,tool,finish}=await start(t,'调研这款产品')
  tool('write',{file_path:'unexpected.js'})
  for(let i=0;i<4;i++)tool('glob',{pattern:'*.js'})
  const data=await finish('产品是面向小型商户的订单工具。','调研结果和适用场景如下。')
  assert.deepEqual(data.projects[0].execution.tools.map(op=>op.name),['glob','glob','glob'])
  await check(f,'review','research')
})
