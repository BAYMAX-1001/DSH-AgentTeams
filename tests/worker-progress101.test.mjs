import test from 'node:test'
import assert from 'node:assert/strict'
import {agentPresetId} from '../plugin/presets.js'
import {latestProgress} from '../plugin/group-progress.js'
import {fixture,item} from './dispatch-fixture.mjs'

const branch=(f,{run})=>{
  const {task,member,branch,request,signal}=f.calls.find(v=>v.task.run===run)
  const session={id:branch,header:{id:branch,origin:'side',parentSession:task.parentSession,
    cwd:f.db.detail(task.id).cwd,agentPreset:agentPresetId(member.id)},snapshotEvents:()=>[]}
  const tools=new Map(),agent={session,ctx:{tools:{register(t){tools.set(t.name,t);return ()=>tools.delete(t.name)}}}}
  const dispose=f.room.group.install(agent,{task,request,signal})
  const tool=tools.get('group_progress')
  const post=(args,callId)=>tool.execute(args,{agent,signal,callId})
  return {tool,post,dispose,task,member}
}
const info=async(f,run,sid='main')=>(await f.room.sessionInfo(sid)).projects.find(p=>p.run===run)
const blocked={text:'已确认漏单，等待样本。',steps:[
  {title:'核实规则',state:'done',note:'核对了三条样本'},
  {title:'复现缺失记录',state:'blocked'},
  {title:'回归验证',state:'next'}
],blocker:'缺少第二页样本'}
test('member-supplied steps stay in their assigned run, support revision and never complete work',async t=>{
  const f=fixture(t)
  f.user('ask','两人分别核对订单')
  const [x,y]=await f.send([item('核对东区'),item('核对西区','乙')])
  await f.pending(2)
  const left=branch(f,x),right=branch(f,y)
  assert.deepEqual(left.tool.parameters.required,['text'])
  const prompt=await f.room.group.workerPrompt(left.task,left.member)
  assert.match(prompt,/group_progress.*steps.*blocker/)
  assert.match(prompt,/intent=support/)
  await left.post(blocked,'same')
  await left.post(blocked,'same')
  await right.post({text:'西区已核对'},'same')
  assert.equal(latestProgress(f.db,'other',x.run),undefined)
  const a=await info(f,x.run),b=await info(f,y.run)
  assert.equal(a.progress.length,1)
  assert.deepEqual(a.progress[0],{...blocked,time:a.progress[0].time})
  assert.deepEqual(latestProgress(f.db,'main',x.run),a.progress[0])
  assert.deepEqual(Object.keys(b.progress[0]),['text','time'])
  assert.doesNotMatch(JSON.stringify(b),/漏单|第二页样本|核实规则/)
  const steps=Array.from({length:16},(_,i)=>({title:'TASK-12345678-'+i,state:i<4?'done':i===4?'active':'next'}))
  await left.post({text:'收到样本',steps},'revision')
  assert.deepEqual(latestProgress(f.db,'main',x.run).steps,steps)
  assert.equal(latestProgress(f.db,'main',x.run).blocker,undefined)
  assert.equal((await info(f,x.run)).progress[0].blocker,blocked.blocker)
  await left.post({text:'步骤有调整',steps:[{title:'只读验证',state:'done'}]},'revision2')
  assert.equal(latestProgress(f.db,'main',x.run).steps.length,1)
  assert.equal((await info(f,x.run)).status,'running')
  await left.post({text:'已结束核对，等待汇总'},'fallback')
  assert.equal(latestProgress(f.db,'main',x.run).steps,undefined)
  await left.post({text:'最后补充'},'last')
  await left.post({text:'最后补充'},'last')
  await left.post({text:'第六阶段核对完成'},'extra')
  assert.equal((await info(f,x.run)).progress.length,6)
  assert.equal(latestProgress(f.db,'main',x.run).text,'第六阶段核对完成')
  left.dispose();right.dispose()
  await assert.rejects(left.post(blocked,'disposed'),/群聊或成员已变更/)
  await f.deliver(x,'东区结果')
  await f.deliver(y,'西区结果')
})
test('invalid or private milestone details never become public and withdrawn reports leave no visible step data',async t=>{
  const f=fixture(t)
  const job=await f.room.sessionPost('main',{text:'核对订单',target:f.a})
  await f.pending(1)
  const {post,dispose}=branch(f,job)
  for(const data of [
    {steps:[]},{text:'更新',steps:'没有列表'},{text:'进展',steps:Array(17).fill({state:'done',title:'核对'})},
    {text:'更新',steps:[{title:'',state:'done'}]},{text:'更新',steps:[{title:'核对',state:'pass'}]},
    {text:'sk-TESTSECRET'},{text:'secret=PRIVATE'},{text:'更新',blocker:'Bearer PRIVATE'},
    {text:'更新',steps:[{title:'读取',state:'active',note:'<think>PRIVATE</think>'}]}
  ])await assert.rejects(post(data,'invalid'))
  assert.equal((await info(f,job.run)).progress,undefined)
  await post({text:'暂停验证',steps:[{title:'缺少数据文件',state:'blocked'}]},'halt')
  assert.equal(latestProgress(f.db,'main',job.run).blocker,'缺少数据文件')
  const data=await f.room.sessionInfo('main')
  const entry=data.group.find(m=>m.kind==='progress'&&m.run===job.run)
  assert.equal(entry.text,'暂停验证')
  assert.ok(!entry.steps)
  await f.room.group.mark({session:'main',bindingId:data.bindingId,team:data.team,key:entry.key,op:'delete',confirmed:true,version:entry.version})
  assert.equal(latestProgress(f.db,'main',job.run),undefined)
  assert.equal((await info(f,job.run)).progress,undefined)
  assert.doesNotMatch(JSON.stringify(await f.room.sessionInfo('main')),/缺少数据文件|PRIVATE|暂停验证/)
  dispose()
  await f.deliver(job,'订单已核对')
})
