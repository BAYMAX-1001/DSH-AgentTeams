import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {agentPresetId} from '../plugin/presets.js'
import {fixture,item} from './dispatch-fixture.mjs'
import {confirmDelivery} from '../plugin/delivery-close.js'

function side(f,r){
  const {branch,task,member,request,signal}=f.calls.find(c=>c.task.run===r.run)
  const cwd=f.db.detail(r.thread).cwd
  mkdirSync(cwd,{recursive:true})
  f.ctx.workingDirectory={get:()=>cwd}
  const tools=new Map()
  const session={id:branch,header:{id:branch,origin:'side',parentSession:'main',cwd,agentPreset:agentPresetId(member.id)},
    snapshotEvents:()=>[{type:'user/message',data:{source:{kind:'user',rpcId:request},content:[]}}]}
  const agent={session,ctx:{tools:{register(d){tools.set(d.name,d);return ()=>tools.delete(d.name)}}}}
  const dispose=f.room.group.install(agent,{task,request,signal})
  return {tools,dispose,guard:(name,args={})=>f.hooks.guard({name,arguments:args,agent}),
    call:async(name,args)=>JSON.parse(await tools.get(name).execute(args,{agent,signal}))}
}

async function start(t){
  const f=fixture(t)
  f.user('root','核对订单导出')
  const [r]=await f.send([item('核对订单')])
  await f.pending(1)
  await f.end('已委派')
  const snapshot=async()=>{
    const d=await f.room.sessionInfo('main')
    return d.group.find(m=>m.key==='u:root')?.delivery80
  }
  const confirm=(ack,opts)=>confirmDelivery(f.room.group,{session:'main',bindingId:f.room.workspace.route('main').bindingId,
    anchor:'u:root',team:f.team,version:ack.version,revision:ack.revision,confirmed:true,op:'close',...opts})
  return {f,r,snapshot,confirm}
}

test('user acceptance requires the current delivery, survives restart and can be reopened only once',async t=>{
  const {f,r,snapshot,confirm}=await start(t)
  assert.equal(await snapshot(),undefined)
  await f.deliver(r,'交付核对记录')
  await f.end('定位完成')
  const ack=await snapshot()
  assert.ok(ack)
  assert.equal(ack.closed,false)
  for(const bad of [{anchor:'u:another'},{version:'stale'},{bindingId:'other'},{confirmed:false},{op:'reopen'}])
    await assert.rejects(confirm(ack,bad))
  const results=await Promise.allSettled([confirm(ack),confirm(ack)])
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1)
  await f.restart()
  const closed=await snapshot()
  assert.equal(closed.closed,true)
  assert.equal(closed.revision,1)
  await confirm(closed,{op:'reopen'})
  await assert.rejects(confirm(ack))
  assert.equal((await snapshot()).closed,false)
  assert.equal((await snapshot()).revision,2)
})

test('requested changes invalidate a previous review and require a fresh final answer',async t=>{
  const {f,r,snapshot,confirm}=await start(t)
  await f.deliver(r,'原交付')
  assert.equal(await snapshot(),undefined)
  await f.end('定位完成')
  const old=await snapshot()
  const next=await f.act(r,'rework',{text:'补充历史订单'})
  await f.pending(2)
  assert.match(f.calls[1].prompt,/补充历史订单/)
  await assert.rejects(confirm(old))
  await f.deliver(next,'第二版交付')
  assert.equal(await snapshot(),undefined)
  await f.end('修订完成')
  const current=await snapshot()
  assert.notEqual(current.version,old.version)
  await assert.rejects(confirm(old))
  assert.equal((await confirm(current)).closed,true)
  assert.equal(f.calls.length,2)
})
test('an interrupted actor can verify existing output only, cannot repeat a write or auto-complete the delivery',async t=>{
  const {f,r,snapshot}=await start(t)
  const first=side(f,r)
  const original=f.db.detail(r.thread).cwd
  mkdirSync(join(original,'deliverables'),{recursive:true})
  writeFileSync(join(original,'deliverables/data.csv'),'before')
  writeFileSync(join(original,'outside.csv'),'excluded')
  assert.equal(first.guard('write',{file_path:'deliverables/data.csv'}),undefined)
  first.dispose()
  await f.deliver(r,new Error('超时'))
  await f.end('请核对')
  assert.equal(await snapshot(),undefined)
  await assert.rejects(f.act(r,'verify',{confirmed:false}))
  const next=await f.act(r,'verify')
  await f.pending(2)
  await assert.rejects(f.act(r,'verify'))
  const check=side(f,next)
  const dest=f.db.detail(next.thread).cwd
  writeFileSync(join(original,'deliverables/data.csv'),'after')
  assert.equal(readFileSync(join(dest,'shared/previous/deliverables/data.csv'),'utf8'),'before')
  assert.ok(!existsSync(join(dest,'shared/previous/outside.csv')))
  assert.ok(check.guard('read',{file_path:join(original,'outside.csv')}))
  assert.equal(check.guard('read',{file_path:'shared/previous/deliverables/data.csv'}),undefined)
  assert.equal(check.guard('read',{file_path:'deliverables/data.csv'}),undefined)
  for(const name of ['write','edit','pwsh','bash','group_mention','browser','group_send'])
    assert.ok(check.guard(name,{file_path:'deliverables/data.csv'}),name)
  check.dispose()
  await f.deliver(next,'核对完成')
  await f.end('核对结果')
  assert.equal(await snapshot(),undefined)
  assert.equal(f.calls.length,2)
})

test('interruption before any tool does not offer a write verification branch',async t=>{
  const {f,r}=await start(t)
  await f.deliver(r,new Error('连接失败'))
  await f.end('连接失败')
  await assert.rejects(f.act(r,'verify'))
  assert.equal(f.calls.length,1)
})
