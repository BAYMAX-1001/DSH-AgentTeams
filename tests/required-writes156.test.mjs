import assert from 'node:assert/strict'
import test from 'node:test'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {requiredWrites} from '../plugin/required-writes.js'
import {writePaths} from '../plugin/group-writers.js'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'

const first='src/orders.js',second='src/summary.txt'
const two=[
  '必须修改 src/orders.js 和 src/summary.txt',
  '请务必同时修改 src/orders.js 和 src/summary.txt，不要漏掉任何一个。',
  '必须修改 src/orders.js 和 src/summary.txt 以修复导出失败。',
  '请同时修改 src/orders.js 和 src/summary.txt（参考旧版本）',
  '必须修改 src/orders.js 和 src/summary.txt（不要修改其它文件）',
  '必须修改以下文件：\n- src/orders.js（主逻辑）\n- src/summary.txt（同步更新）',
  '必须修改以下文件：\n- src/orders.js\n\n- src/summary.txt',
  '必须修改两个文件：src/orders.js、src/summary.txt',
  '必须同时修改 src/orders.js & src/summary.txt',
  '必须修改 src/orders.js 以及 src/summary.txt 中的说明',
  '必须修改 src/orders.js 并同步更新 src/summary.txt',
  '必须修改 src/orders.js 并修改 src/summary.txt',
  '必须修改 src/orders.js，且同时修改 src/summary.txt',
  '必须修改 src/orders.js（导出）和 src/summary.txt（说明）',
  '必须修改 src/orders.js、src/summary.txt 两个文件，不要改其他文件。'
]
const one=[
  '必须修改 src/orders.js，src/summary.txt 仅供参考。',
  '必须修改 src/orders.js，另一个文件 src/summary.txt 可选。'
]

for(const task of [...two,...one])test('downstream honors each named target · '+task,hostOptions,async t=>{
  const f=await mergeHost(t,{file:first,base:'let quantity = 1;\n'})
  writeFileSync(join(f.repo,second),'before\n')
  const wf=f.room.group.workflow
  const plan=await f.call('group_plan',{op:'draft',goal:'订单同步',tasks:[
    {id:'A',member:'甲',task,writeScopes:[first,second]},
    {id:'B',member:'乙',task:'复核结果',after:['A']} ]})
  await f.pending(1)
  const [job]=wf.runs(plan.id),agent=f.agent(job)
  const required=two.includes(task)
  assert.deepEqual(f.db.all('SELECT path FROM group_writer_targets WHERE run=? AND required=1 ORDER BY path',job.run)
    .map(r=>r.path),required?[first,second]:[first])
  await f.ok(agent,'read')
  await f.ok(agent,'edit',{old_string:'quantity = 1',new_string:'quantity = 2'})
  const result=await f.deliver(job,'已全部修改。')
  assert.equal(result.status,required?'blocked':'done')
  if(required)assert.match(JSON.stringify(result.messages),/必改文件待核对.*summary\.txt/)
  await wf.wake('main')
  assert.equal(wf.runs(plan.id).filter(r=>r.node==='B').length,Number(!required))
})

test('each file keeps its own description or exemption',()=>{
  for(const task of [
    '必须修改 src/orders.js（导出，调整格式）和 src/summary.txt（说明；不要修改其他文件）',
    '必须修改 src/orders.js 的第一行并同步更新 src/summary.txt 的最后一行',
    '必须修改src/orders.js并修改src/summary.txt',
    '必须修改src/orders.js，并同步更新src/summary.txt',
    '必须分别修改 src/orders.js 和 src/summary.txt',
    '必须修改 src/orders.js（请参考 src/input.txt）并更新 src/summary.txt',
    '必须修改 src/orders.js 和 src/sample.txt（可选）及 src/summary.txt',
    '必须修改以下文件：\r\n\r\n1. src/orders.js\r\n  \r\n2. src/summary.txt\r\n\r\n资料：\r\n- src/input.txt',
    'Must edit src/orders.js and update src/summary.txt (do not modify other files)'
  ]){
    assert.deepEqual(requiredWrites(task),[first,second],task)
    assert.deepEqual(requiredWrites('核对两个文件',[task]),[first,second],task)
  }
  for(const task of [
    '必须修改 src/orders.js 和 src/summary.txt（仅供参考，不要修改）',
    '必须修改 src/orders.js 并按需更新 src/summary.txt',
    '必须修改 src/orders.js 并检查 src/summary.txt',
    '必须修改 src/orders.js 并更新 src/summary.txt（可选）',
    '必须修改 src/orders.js（不要改 src/summary.txt）',
    '必须修改以下文件：\n- src/orders.js\n\n- src/summary.txt（只读）',
    '必须修改 src/orders.js 和 src/summary.txt（禁止修改）',
    '必须修改 src/orders.js，不要更新 src/summary.txt',
    '必须修改 src/orders.js 和 src/summary.txt（仅作对照）',
    '必须修改src/orders.js，并可选修改src/summary.txt',
    '必须修改src/orders.js但不要改src/summary.txt',
    'Must edit src/orders.js and src/summary.txt (do not edit)',
    'Must edit src/orders.js and src/summary.txt (optional)'
  ])assert.deepEqual(requiredWrites(task),[first],task)
  for(const task of [
    '必须修改 src/orders.js 和 src/summary.txt（均为可选）',
    '可选修改 src/orders.js 并同步更新 src/summary.txt',
    '只能参考以下文件：\n- src/orders.js\n\n- src/summary.txt',
    '修改以下文件：\n- src/orders.js\n\n- 或 src/summary.txt',
    '不得修改 src/orders.js 并更新 src/summary.txt',
    '是否修改 src/orders.js 和 src/summary.txt？'
  ])assert.deepEqual(requiredWrites(task),[],task)
})

test('a read-only instruction cannot claim files through the obligation parser',()=>{
  for(const prefix of ['只读分析修改','只读检查修改','仅分析修改','只检查修改','不要修改','禁止修改',
    '不允许直接修改','别修改','请勿修改','不修改','只读评审是否需要修改','Do not edit','Read-only review of changes to']){
    const task=prefix+' '+first+' 和 '+second
    assert.deepEqual(requiredWrites(task),[],task)
    assert.deepEqual(writePaths(task),[],task)
  }
  assert.deepEqual(writePaths('必须修改 '+first+' 和 '+second+'（不要修改其它文件）'),[first,second])
  assert.deepEqual(writePaths('必须修改 '+first+' 和 '+second+'（只读）'),[first])
})

test('long whitespace, blank lists and unfinished annotations terminate with concrete paths only',()=>{
  assert.deepEqual(requiredWrites('必改文件：\n- src/orders.js\n'+'\n'.repeat(20000)+'- src/summary.txt'),[first,second])
  assert.deepEqual(requiredWrites('必须修改 src/orders.js（'+' '.repeat(100000)+'备注'),[first])
  assert.deepEqual(requiredWrites('必须修改 '+'同步'.repeat(30000)),[])
})
