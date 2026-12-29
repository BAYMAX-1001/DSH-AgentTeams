import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {fixture,item} from './dispatch-fixture.mjs'
import {toolEvents} from '../plugin/task-evidence.js'
import {reportProgress} from '../plugin/group-progress.js'
import {resumeBlocker} from '../plugin/group-resume.js'
import {resumeReadOnly} from '../plugin/resume-runtime.js'
import {audit} from '../plugin/policy.js'
import {Notice} from '../plugin/store.js'

const info=async(f,r)=>(await f.room.sessionInfo('main')).projects.find(p=>p.run===r.run)
const summary=async(f,r)=>(await info(f,r)).workStatus
async function start(t,pair=false){
  const f=fixture(t)
  f.db.save({...f.db.profiles().find(a=>a.id===f.a),retries:1},f.models)
  f.user('order','核实两批订单的分页情况')
  const [a,b]=await f.send([item('核对上月订单'),...pair?[item('核对本月订单','乙')]:[]])
  await f.pending(pair?2:1)
  await f.end('已派发')
  const call=f.calls.find(c=>c.task.run===a.run)
  const trace=toolEvents(f.db)
  const begin=(name,args={})=>{
    const e={name,arguments:args},link={project:{kind:'team'},thread:a.thread,agent:f.a,run:a.run}
    trace.begin(e,link)
    return (failed=false)=>trace.end(e,failed,link)
  }
  return {f,a,b,call,begin}
}
const fail=(f,job)=>f.deliver(job,Object.assign(new Notice('PRIVATE'),{interruption:'NETWORK'}))

test('119 a public duty, a successful operation and a member report stay distinct on parallel branches',async t=>{
  const {f,a,b,begin}=await start(t,true)
  assert.equal((await summary(f,a)).evidence.kind,'receipt')
  const finish=begin('pwsh',{command:'node --test PRIVATE.test.mjs'})
  assert.equal((await summary(f,a)).evidence.kind,'receipt')
  finish()
  begin('edit',{file_path:'PRIVATE'})(true)
  reportProgress(f.db,a.run,'one',{text:'已全部完成',steps:[{title:'全部验收',state:'done'}],blocker:'缺少订单清单'})
  const left=await summary(f,a),right=await summary(f,b)
  assert.equal(left.goal,'核对上月订单')
  assert.equal(left.evidence.kind,'operation')
  assert.match(left.evidence.label,/验证命令.*待核对/)
  assert.equal(left.next.owner,'负责人')
  assert.match(left.blocker,/成员汇报.*缺少订单清单/)
  assert.doesNotMatch(JSON.stringify(left),/PRIVATE|已全部完成|已通过|%/)
  assert.equal(right.goal,'核对本月订单')
  assert.equal(right.evidence.kind,'receipt')
  assert.equal(right.next.owner,'乙')
  assert.equal(right.blocker,undefined)
  reportProgress(f.db,a.run,'two',{text:'已收到清单'})
  assert.equal((await summary(f,a)).blocker,undefined)
  assert.equal((await summary(f,a)).next.owner,'甲')
})

test('119 delivery, leader acceptance and a withdrawn receipt do not claim each other’s results',async t=>{
  const {f,a}=await start(t)
  await f.deliver(a,'发现只有第一页。')
  const delivered=await summary(f,a)
  assert.equal(delivered.evidence.kind,'delivery')
  assert.equal(delivered.next.owner,'负责人')
  await f.call('group_review',{decisions:[{run:a.run,action:'accept',reason:'已按明细核对。'}]})
  assert.equal((await summary(f,a)).evidence.kind,'accepted')
  await f.end('已核实列表。')
  assert.equal((await summary(f,a)).next,undefined)
  await f.restart()
  assert.equal((await summary(f,a)).evidence.kind,'accepted')
  f.db.sql('INSERT INTO group_marks VALUES(?,?,?,?)','main',delivered.evidence.source,1,JSON.stringify({deleted:true}))
  const after=await summary(f,a)
  assert.match(after.blocker,/未确认/)
  assert.equal(after.evidence.kind,'receipt')
  f.db.sql('INSERT INTO group_marks VALUES(?,?,?,?)','main','u:order',2,JSON.stringify({deleted:true}))
  assert.equal(await summary(f,a),undefined)
})

test('119 an open decision points to the user, with no claim of completed work before a receipt',async t=>{
  const f=fixture(t,{approval:true})
  f.user('order','查明订单差异')
  const [r]=await f.send([item('核对两个渠道')])
  await f.wait(r)
  const pending=await summary(f,r)
  assert.equal(pending.evidence,undefined)
  assert.match(pending.blocker,/审批/)
  assert.equal(pending.next.owner,'你')
  assert.equal(f.calls.length,0)
})

test('119 external calls, missing version proof and incomplete receipts cannot enable automatic continuation',async t=>{
  for(const [op,expected] of [['web_fetch','sideEffects'],['web_search','sideEffects'],['pwsh','sideEffects'],
    ['write','sideEffects'],['read','readChanged'],['audit','unconfirmed'],['mismatch','unconfirmed'],['pending','unconfirmed']]){
    const {f,a,call,begin}=await start(t)
    if(op==='audit')audit(f.db,a.thread,'甲','调用工具','PRIVATE')
    else{
      const finish=begin(['mismatch','pending'].includes(op)?'grep':op)
      if(op!=='pending')finish()
      if(op==='mismatch')f.db.sql('UPDATE workspace_tool_events SET agent=? WHERE run=?',f.b,a.run)
    }
    const resume={sessionId:call.branch,requestId:call.request,endSeq:9,reason:'NETWORK',steps:1,tools:op==='audit'?0:1}
    assert.equal(resumeBlocker(f.room.group.control,call.task,call.member,{attempt:1,request:call.request},resume),expected,op)
    await f.deliver(a,Object.assign(new Notice('中断'),{resume}))
    const p=await info(f,a)
    assert.equal(p.workStatus.recovery.allowed,false,op)
    assert.ok(!p.receipt.actions.includes('remaining'),op)
    assert.doesNotMatch(JSON.stringify(p.workStatus),/PRIVATE|已验收/)
    assert.equal(f.calls.length,1)
  }
  assert.equal(resumeReadOnly('web_fetch'),false)
  assert.equal(resumeReadOnly('web_search'),false)
})

test('119 only an unblocked, verified remainder is offered and requires a separate confirmation',async t=>{
  for(const blocked of [true,false]){
    const {f,a,begin}=await start(t)
    begin('grep',{query:'PRIVATE'})()
    const finish=begin('group_progress')
    reportProgress(f.db,a.run,'stage',{text:'已查到分页入口',...blocked&&{blocker:'需要核对字段'}})
    finish()
    await fail(f,a)
    const p=await info(f,a),recovery=p.workStatus.recovery
    assert.equal(recovery.allowed,!blocked)
    assert.match(recovery.completed,/1 次操作回执/)
    assert.match(recovery.check,blocked?/阻塞/:/原文件/)
    assert.match(recovery.remaining,blocked?/暂不续跑/:/确认范围.*仅交接剩余工作/)
    assert.equal(p.workStatus.next.owner,'你')
    assert.equal(p.receipt.actions.includes('remaining'),!blocked)
    await assert.rejects(f.act(a,'remaining',{text:'整理核查结论',reviewed:false}))
    await f.restart()
    assert.equal((await summary(f,a)).recovery.allowed,!blocked)
    assert.equal(f.calls.length,1)
  }
})

test('119 the original card shows the owner and interruption details only on the matching assignment',()=>{
  const code=readFileSync(new URL('../frontend/chat/task-card.js',import.meta.url),'utf8')
  const noop=()=>'',join=(tag,...values)=>values.flat().filter(Boolean).join(' ')
  const render=runInNewContext(code+';TaskBody78',{
    h:(tag,props,...values)=>join(tag,...values),box:join,span:join,React:{Fragment:'fragment'},glyph:noop,face:noop,
    flowIndex75:()=>({byRun:new Map()}),pendingResults86:()=>[],teamRounds37:noop,
    useState:v=>[v,noop],statusName:String,roundExcerpt37:String,RunAlert80:noop,WorkControls:noop,DeliveryClose80:noop
  })
  const p={run:'a',thread:'t',name:'甲',status:'blocked',execution:{task:'核对订单'},receipt:{label:'执行中断'},
    workStatus:{run:'a',goal:'核对订单',evidence:{label:'查询有成功回执'},blocker:'连接异常',
      next:{owner:'你',action:'核对原分工'},recovery:{completed:'仅有一条回执',check:'检查原会话',remaining:'暂不续跑'}}}
  const display={}
  const card=()=>render({sid:'main',data:{members:[]},round:{anchor:'u:order',prompt:{},projects:[p]},projects:[p],display})
  assert.match(card(),/执行中断.*连接异常/)
  assert.doesNotMatch(card(),/最近依据|下一步/)
  display.openRuns=new Set([JSON.stringify(['u:order',p.run,p.thread])])
  assert.match(card(),/目标.*核对订单.*最近依据.*查询有成功回执.*阻塞.*连接异常.*下一步.*你.*已完成.*待核对.*暂缓/)
  p.workStatus.run='b'
  assert.doesNotMatch(card(),/查询有成功回执|连接异常/)
  p.workStatus.run='a'
  p.execution.task=null
  assert.doesNotMatch(card(),/核对订单|查询有成功回执|连接异常/)
})
