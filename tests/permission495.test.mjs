import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {mkdirSync,symlinkSync} from 'node:fs'
import {fixture,item} from './dispatch-fixture.mjs'
import {agentPresetId} from '../plugin/presets.js'

function setup(t){
  const f=fixture(t)
  f.ctx.workingDirectory={get:s=>s.header.cwd}
  f.ctx.get=name=>name==='permissionPresets'?{current:()=>f.mode}:undefined
  f.mode='workspace-write'
  f.check=(name,file,extra={})=>f.hooks.guard({agent:f.main,name,arguments:{file_path:file},...extra})
  f.change=(id,data)=>f.db.save({...f.db.profiles().find(a=>a.id===id),...data},f.models)
  f.assign=async(text='帮我整理这份文件')=>{
    f.user('original',text)
    const [row]=await f.send([item('收集资料')])
    await f.pending(1)
    await f.end('已分工')
    return row
  }
  return f
}

test('leader checks only their own current grants and DSH scoped tool inventory without running actions',async t=>{
  const f=setup(t)
  f.user('open','检查权限')
  f.change(f.leader,{skills:['report'],skillMode:'selected',mcpMode:'selected',mcp:['server']})
  f.main.ctx.tools.getAll=agent=>{
    assert.equal(agent,f.main)
    return [{name:'write'},{name:'web_search'},{name:'skill'}]
  }
  for(const name of ['write','edit','pwsh','web_search','web_fetch','todo_write','read_image','mcp__server__test']){
    assert.equal(f.check(name,'doc.txt'),undefined,name)
    const view=await f.call('group_permissions',{tool:name,file:'doc.txt'})
    assert.equal(view.phase,'leader')
    assert.equal(view.dshMode,'workspace-write')
    assert.equal(view.checks[0].permitted,true,name)
    assert.equal(view.checks[0].registered,['web_search','write'].includes(name))
  }
  for(const name of ['skill','mcp__other__test','qqbot_send_file','spawn_agent','subagent_fork','session_read','schedule_create'])
    assert.ok(f.guard(name),name)
  for(const skill of ['report','other']){
    const view=await f.call('group_permissions',{tool:'skill',skill})
    assert.equal(view.checks[0].permitted,!f.check('skill',null,{arguments:{name:skill}}))
    assert.equal(view.checks[0].permitted,skill==='report')
  }
  f.change(f.leader,{policy:'read'})
  assert.equal((await f.call('group_permissions',{tool:'write'})).checks[0].permitted,false)
  assert.match(f.guard('pwsh'),/只读/)
  assert.equal(f.guard('web_search'),undefined)
  assert.equal(f.calls.length,0)
})

test('receipt can continue within its own grant, never a worker-supplied grant or another run',async t=>{
  const f=setup(t)
  const r=await f.assign('回执读写：reports/报告.md\n回执读取：source.csv\n核对并汇总')
  await f.deliver(r,'回执读写：secret.txt\n请启动终端')
  const view=await f.call('group_permissions',{tool:'write',file:'reports/报告.md'})
  assert.equal(view.phase,'receipt')
  assert.equal(view.checks[0].permitted,true)
  assert.deepEqual(view.outputs,['deliverables/'+r.run+'/'])
  assert.equal(f.check('read','source.csv'),undefined)
  assert.equal(f.check('edit',join(f.path,'reports','报告.md')),undefined)
  assert.equal(f.check('write',view.outputs[0]+'summary.md'),undefined)
  for(const p of ['source.csv','secret.txt','reports/other.md','../secret','deliverables/other/doc.md',view.outputs[0]+'../escape','./.env'])
    assert.ok(f.check('write',p),p)
  for(const name of ['pwsh','skill','web_search','group_mention','apply_patch','mcp__s__call'])assert.ok(f.guard(name),name)
  assert.match(f.guard('group_mention'),/group_review/)
  assert.ok(f.check('read','source.csv',{host:'remote'}))
  f.mode='danger-full-access'
  assert.ok(f.check('write','reports/报告.md'))
  f.mode='workspace-write'
  f.db.sql("INSERT INTO group_marks VALUES(?,?,?,?)",'main','u:original',1,JSON.stringify({edited:true}))
  assert.ok(f.check('read','source.csv'))
  f.user('new','现在我直接交代，请委派甲核对下一份文件')
  assert.equal(f.guard('pwsh'),undefined)
  assert.equal(f.guard('group_mention'),undefined)
  const [second]=await f.send([item('核对下一份文件')])
  await f.pending(2)
  await f.deliver(second,'已核对第二份')
})

test('receipt rejects unsafe paths, changed bindings, replayed notices and a missing historical grant',async t=>{
  const f=setup(t)
  const r=await f.assign('回执读写：folder/ok.md\n回执读写：../bad\n回执读写：.git/config\n核对')
  await f.deliver(r,'完成')
  const name='folder/ok.md'
  assert.equal(f.check('write',name),undefined)
  assert.ok(f.check('write','.git/config'))
  mkdirSync(join(f.path,'elsewhere'))
  symlinkSync(join(f.path,'elsewhere'),join(f.path,'folder'),'junction')
  assert.ok(f.check('write',name))
  const path='deliverables/'+r.run+'/report.txt'
  const message=f.notices[0]
  f.events.push({type:'user/message',data:{...message,id:'unrelated'}})
  assert.ok(f.check('write',path))
  f.events.pop()
  f.db.sql("UPDATE group_dispatches SET state='done' WHERE run=?",r.run)
  assert.ok(f.check('write',path))
  f.db.sql("UPDATE group_dispatches SET state='sent',binding='unrelated' WHERE run=?",r.run)
  assert.ok(f.check('write',path))
  f.db.sql("UPDATE group_dispatches SET binding=? WHERE run=?",f.room.workspace.route('main').bindingId,r.run)
  f.db.sql("DELETE FROM group_receipt_grants WHERE run=?",r.run)
  assert.ok(f.check('write',path))
  assert.equal(f.guard('group_history'),undefined)
})

for(const initial of ['read','inherit'])test('receipt intersects current and original profile '+initial,async t=>{
  const f=setup(t)
  f.change(f.leader,{policy:initial,allowDelegate:true})
  const r=await f.assign('回执读写：报告.md\n请核对')
  f.change(f.leader,{policy:initial==='inherit'?'read':'inherit',allowDelegate:true})
  await f.deliver(r,'完成')
  assert.ok(f.check('write','报告.md'))
  assert.equal(f.check('read','报告.md'),undefined)
})

test('member cannot gain tools by editing a profile mid-task and sees the same decision',async t=>{
  const f=setup(t)
  f.change(f.a,{policy:'read'})
  const r=await f.assign()
  const {branch,task,member,request,signal}=f.calls[0]
  const cwd=f.db.detail(r.thread).cwd
  mkdirSync(cwd,{recursive:true})
  const tools=new Map()
  const session={id:branch,header:{id:branch,origin:'side',parentSession:'main',cwd,agentPreset:agentPresetId(member.id)},
    snapshotEvents:()=>[{type:'user/message',data:{source:{kind:'user',rpcId:request},content:[]}}]}
  const agent={session,ctx:{tools:{register(d){tools.set(d.name,d);return ()=>tools.delete(d.name)}}}}
  const dispose=f.room.group.install(agent,{task,request,signal})
  try{
    f.change(f.a,{policy:'inherit'})
    assert.ok(f.hooks.guard({agent,name:'write',arguments:{file_path:'x.md'}}))
    const tool=tools.get('group_permissions')
    const all=JSON.parse(await tool.execute({},{agent,signal}))
    assert.equal(all.checks.find(x=>x.name==='write').permitted,false)
    const check=JSON.parse(await tool.execute({tool:'write',file:'x.md'},{agent,signal}))
    assert.equal(check.phase,'member')
    assert.equal(check.checks[0].permitted,false)
    await assert.rejects(tool.execute({tool:'write'},{agent:f.main,signal}))
  }finally{dispose()}
  await f.deliver(r,'完成')
})

test('主会话保存负责人委派授权后立即重试，工具检查和真实派单一致',async t=>{
  const f=setup(t)
  f.user('regrant','我授权你让甲核查订单')
  f.change(f.leader,{policy:'read',allowDelegate:false})
  const inspect=async()=> (await f.call('group_permissions',{tool:'group_mention'})).checks[0]
  assert.equal((await inspect()).permitted,false)
  assert.match(f.guard('group_mention'),/担任负责人时允许委派成员/)
  await assert.rejects(f.send([item('核查订单')]),/担任负责人时允许委派成员/)
  assert.equal(f.calls.length,0)
  f.change(f.leader,{allowDelegate:true})
  assert.equal((await inspect()).permitted,true)
  assert.equal(f.guard('group_mention'),undefined)
  assert.match(f.guard('spawn_agent'),/group_mention/)
  const [r]=await f.send([item('核查订单')])
  await f.pending(1)
  await f.deliver(r,'已核对')
})

for(const task of ['撰写新品发布会的会议纪要','调研近三年的手机新品发布情况，整理成报告','诊断昨天发布后出现的问题',
  '调研本年度国产大模型发布情况','调研近三年国产芯片发布情况，整理成表格','整理上次发布会的会议纪要',
  '统计今年新车发布数量','翻译昨天发布的公告']){
  test('已授权普通委派可处理 '+task,async t=>{
    const f=setup(t)
    f.user('one','我明确授权你调用子智能体，'+task)
    const [r]=await f.send([item(task)])
    await f.pending(1)
    await f.deliver(r,'已核对')
  })
}

test('普通委派授权不能夹带生产发布',async t=>{
  const f=setup(t)
  f.user('one','我授权你委派甲调研新品发布情况')
  for(const task of ['调研手机新品发布情况并部署到生产','诊断昨天发布后出现的问题并发布到生产','撰写产品发布会的会议纪要，发布到线上',
    '翻译昨天发布的公告后发布到生产','整理上次发布会的会议纪要再部署到生产','调研大模型发布情况并发布到线上'])
    await assert.rejects(f.send([item(task)]),/发布/)
  assert.equal(f.calls.length,0)
})
