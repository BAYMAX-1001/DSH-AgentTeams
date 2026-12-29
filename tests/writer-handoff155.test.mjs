import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,utimesSync} from 'node:fs'
import {join} from 'node:path'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {installPolicy} from '../plugin/policy.js'
import {requiredWrites} from '../plugin/required-writes.js'

const file='src/a.txt',other='src/b.txt'
const required='必须同时修改以下两个文件：\n- src/a.txt\n- src/b.txt'
const ordered='必须修改以下文件：\n1. src/a.txt\n2. src/b.txt'
const listInstructions=[required,ordered,'必须修改 src/a.txt 以及文件 src/b.txt',
  '请修改下列所有文件：src/a.txt、src/b.txt','必须同时修改 src/a.txt 和 src/b.txt（不得漏改任何文件）。',
  '必改文件：\r\n* \x60src/a.txt\x60\r\n* \x60src/b.txt\x60','请更新下列文件：\n  1) src/a.txt\n  2) src/b.txt',
  'Must update the following files:\n- src/a.txt\n- src/b.txt']

test('mandatory instructions cover concrete list items and do not erase required paths on a no-omission reminder',()=>{
  for(const s of listInstructions)assert.deepEqual(requiredWrites(s),[file,other],s)
  assert.deepEqual(requiredWrites('请完成更新',[required]),[file,other])
  assert.deepEqual(requiredWrites(required+'\n- src/optional.txt（可选）\n- src/readonly.txt（只读）'),[file,other])
  assert.deepEqual(requiredWrites(required+'\n其他资料\n- src/ref.txt'),[file,other])
  assert.deepEqual(requiredWrites(required+'\n- .env.local\n- ../outside.md\n- artifacts/data.txt'),[file,other])
  for(const s of ['仅检查以下文件','不得修改下列文件','如有必要修改以下文件','修改以下文件之一（二选一）',
    '可选修改下列文件','修改示例','只读核对修改以下文件','检查以下文件的修改']) {
    assert.deepEqual(requiredWrites(s+'：\n- src/a.txt\n- src/b.txt'),[],s)
  }
  for(const s of ['> '+required,'\x60\x60\x60\n'+required+'\n\x60\x60\x60','原请求\n原任务（资料）\n'+required,
    '必须修改以下文件：\n- src/a.txt\n- 或 src/b.txt'])assert.deepEqual(requiredWrites(s),[],s)
})

async function setup(t,task,base='old\n'){
  const f=await mergeHost(t,{file,base})
  writeFileSync(join(f.repo,other),'old\n')
  const plan=await f.call('group_plan',{op:'draft',goal:'同步内容',tasks:[
    {id:'A',member:'甲',task,writeScopes:[file,other]},{id:'B',member:'乙',task:'汇总',after:['A']}]})
  await f.pending(1)
  const [job]=f.room.group.workflow.runs(plan.id)
  const a=f.agent(job)
  await f.ok(a,'read',{limit:1})
  await f.ok(a,'edit',{old_string:'old',new_string:'new'})
  assert.equal((await f.deliver(job,'全部已修改完毕。')).status,'blocked')
  assert.equal(f.room.group.control.summary('main',job.run).code,'writer_required')
  await f.room.group.workflow.wake('main')
  assert.equal(f.calls.length,1)
  return {f,job}
}

async function restart(f){
  await f.restart()
  installPolicy(f.ctx,f.db,f.flow.health)
  await f.room.group.plan.recover()
}

async function change(f,who,path,old_string,new_string){
  const file_path=join(f.repo,path)
  await f.ok(who,'read',{file_path,limit:1})
  await f.ok(who,'edit',{file_path,old_string,new_string})
}

for(const task of listInstructions.slice(0,5))test('incomplete file list cannot dispatch a successor · '+task,hostOptions,
  async t=>{await setup(t,task)})

for(const mode of ['undo','undo-restart','legacy','large','twice','correction','external-noop','lost-proof','same'])test(
  'handoff preserves the first successful preimage, '+mode,hostOptions,async t=>{
    const {f,job}=await setup(t,required,mode==='large'?'old\n'+'z'.repeat(2*1024*1024):'old\n')
    if(mode==='legacy')f.db.sql('UPDATE group_writer_targets SET initialKey=NULL,finalDigest=NULL WHERE run=?',job.run)
    if(['undo-restart','legacy','large'].includes(mode))await restart(f)
    const replacement=await f.act(job,'reassign',{target:f.b})
    await f.pending(2)
    let owner=replacement,worker=f.agent(owner)
    if(mode==='twice'){
      await change(f,worker,file,'new','later')
      assert.equal((await f.deliver(owner,'完成')).status,'blocked')
      await restart(f)
      owner=await f.act(replacement,'reassign',{target:f.a})
      await f.pending(3)
      worker=f.agent(owner)
    }
    if(['same','external-noop','lost-proof'].includes(mode)){
      if(mode==='lost-proof')f.db.sql('DELETE FROM workspace_write_proofs WHERE event IN (SELECT id FROM workspace_tool_events WHERE run=?)',job.run)
      if(mode==='external-noop')writeFileSync(f.pathname,'external\n')
      await f.ok(worker,'read')
      await f.ok(worker,'write',{content:f.text()})
    }else{
      await change(f,worker,file,mode==='twice'?'later':'new','old')
      if(mode==='correction')await change(f,worker,file,'old','new')
    }
    await change(f,worker,other,'old','new')
    const done=mode==='same'||mode==='correction'
    assert.equal((await f.deliver(owner,'已完成')).status,done?'done':'blocked')
    await f.room.group.workflow.wake('main')
    const expected=mode==='twice'||done?3:2
    await f.pending(expected)
    assert.equal(f.calls.length,expected)
    assert.equal(readFileSync(join(f.repo,other),'utf8'),'new\n')
    if(!done)assert.equal(f.room.group.control.summary('main',owner.run).code,'writer_required')
  })

function retime(path){
  const time=new Date(Date.now()-60000)
  utimesSync(path,time,time)
}

for(const mode of ['retime','rewrite','again','drift','incomplete','last-only','main','mixed','missing-proof',
  'drift-after','truncated','large','large-gap','large-drift','large-newline'])test(
  'handoff readback matches complete current bytes, '+mode,hostOptions,async t=>{
    const large=mode.startsWith('large')
    const base=large?'\ufeffold\r\n'+Array.from({length:1200},(_,i)=>i+' 📦 '+'订'.repeat(620)).join('\r\n'):
      mode==='truncated'?'old\n'+'a'.repeat(320000)+'\n':'old\nsecond\nthird\n'
    const {f,job}=await setup(t,required,base)
    const expected=f.text()
    if(large)assert.ok(Buffer.byteLength(expected)>2*1024*1024)
    if(mode==='missing-proof')f.db.sql('DELETE FROM workspace_write_proofs WHERE event IN (SELECT id FROM workspace_tool_events WHERE run=?)',job.run)
    if(mode!=='last-only')await restart(f)
    const next=await f.act(job,'reassign',{target:f.b})
    await f.pending(2)
    const b=f.agent(next)
    if(mode==='rewrite')writeFileSync(f.pathname,expected)
    else if(mode==='drift'||mode==='large-drift')writeFileSync(f.pathname,expected.replace('new','bad'))
    else if(mode==='large-newline')writeFileSync(f.pathname,expected.replace('\r\n','\n'))
    else if(mode!=='last-only')retime(f.pathname)
    const reviewed=()=>f.db.get('SELECT reviewed FROM group_writer_targets WHERE run=? AND path=?',next.run,file).reviewed
    if(large){
      for(const offset of [901,301,1,601]){
        await f.ok(b,'read',{offset,limit:300})
        assert.equal(reviewed(),0)
      }
      if(mode!=='large-gap')await f.ok(b,'read',{offset:1198,limit:4})
    }else if(mode==='last-only')await f.ok(b,'read',{offset:3,limit:1})
    else if(mode==='incomplete'||mode==='mixed'){
      await f.ok(b,'read',{limit:1})
      if(mode==='mixed'){
        writeFileSync(f.pathname,expected)
        await f.ok(b,'read',{offset:2})
      }
    }else if(mode==='main')await f.ok(f.main,'read')
    else{
      const response=await f.ok(b,'read')
      if(mode==='truncated')assert.match(response.meta.lines[1].text,/line truncated/)
      if(mode==='again')await f.ok(b,'read')
      if(mode==='drift-after')writeFileSync(f.pathname,expected.replace('new','bad'))
    }
    const done=['retime','rewrite','again','large'].includes(mode)
    if(done)assert.equal(reviewed(),1)
    await change(f,b,other,'old','new')
    const status=(await f.deliver(next,'核对后完成剩余修改')).status
    assert.equal(status,done?'done':'blocked')
    await f.room.group.workflow.wake('main')
    await f.pending(done?3:2)
    assert.equal(f.calls.length,done?3:2)
  })

for(const rollback of [false,true])test('only exact merged bytes survive a metadata change during handoff, rollback='+rollback,
  hostOptions,async t=>{
    const f=await mergeHost(t,{file,base:'old\nmiddle\nthird\n'})
    writeFileSync(join(f.repo,other),'old\n')
    const plan=await f.call('group_plan',{op:'draft',goal:'同步调整',tasks:[
      {id:'A',member:'甲',task:required,writeScopes:[file,other]},
      {id:'B',member:'乙',task:'必须修改 '+file+' 第三行',writeScopes:[file]},
      {id:'C',member:'丙',task:'汇总',after:['A','B']}]})
    await f.pending(2)
    const [left,right]=f.room.group.workflow.runs(plan.id)
    const b=f.agent(right)
    await f.ok(b,'read')
    await change(f,f.agent(left),file,'old','new')
    const before=f.text()
    await f.ok(b,'edit',{old_string:'third',new_string:'merged'})
    assert.equal(f.text(),'new\nmiddle\nmerged\n')
    assert.equal((await f.deliver(right,'已完成')).status,'done')
    assert.equal((await f.deliver(left,'已完成')).status,'blocked')
    const next=await f.act(left,'reassign',{target:f.b})
    await f.pending(3)
    if(rollback)writeFileSync(f.pathname,before)
    else retime(f.pathname)
    const worker=f.agent(next)
    await f.ok(worker,'read')
    await change(f,worker,other,'old','new')
    assert.equal((await f.deliver(next,'补齐文件')).status,rollback?'blocked':'done')
    await f.room.group.workflow.wake('main')
    await f.pending(rollback?3:4)
    assert.equal(f.calls.length,rollback?3:4)
  })
