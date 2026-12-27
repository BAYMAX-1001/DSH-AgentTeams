import assert from 'node:assert/strict'
import test from 'node:test'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {controlIntent,followIntent} from '../plugin/group-followups.js'
import {command} from '../plugin/work-intent.js'
import {workToolDenial} from '../plugin/policy.js'

const image={type:'image',attachment:{name:'继续修复.png',mediaType:'image/png',bytes:3}}
const file={type:'file',text:'继续修复',attachment:{attachmentId:'attached',name:'先暂停.txt',bytes:4}}
const fix='定位到问题后直接修复，然后跑一遍测试'
const scope=f=>({session:'main',bindingId:f.room.workspace.route('main').bindingId,team:f.team,confirmed:true})
const work=f=>f.room.group.control.work
const observe=f=>observeTeamInput(f.room.group,f.main.session,f.events.at(-1).data)
async function say(f,id,text,parts=[]){
  f.user(id,text,parts)
  const receipt=observe(f)
  await f.end('收到')
  return receipt
}
async function plan(f,id='A',member='甲'){
  const goal='核对并修正订单导出'
  f.user(id,goal)
  const draft=await f.call('group_plan',{op:'draft',goal,tasks:[
    {id:'look',task:'核实订单导出问题',member,phase:'first',phaseTitle:'排查'},
    {id:'fix',task:'修正导出逻辑',member:'乙',phase:'second',phaseTitle:'修正',after:['look']}
  ]})
  await f.end('已安排排查')
  if(draft.state==='draft')await f.room.group.workflow.act({...scope(f),...draft,op:'confirm'})
  return draft.id
}

test('122.1 questions, quotes, diagnostic material and negated commands have no authority',()=>{
  for(const text of [
    '为什么暂停了？','不是让你暂停，是问你进度','我并没有让你先暂停','别停，按原计划继续',
    '不要再暂停修复','不是说先不要改，是问你进度','日志：先暂停，先别修复\n继续修复',
    '日志如下：\n先暂停\n先别动手','同事说：“暂停整个计划”','引用：先暂停。先别修复。',
    '> 先别改，等我确认\n\n查到了吗？','示例：继续修复','只是问问，先不改，可以增加退款金额吗？',
    '只读核查发票数量','文件内容：继续整个计划','解释一下“继续修复”这句话','继续修复吗？'
  ]){
    assert.equal(controlIntent(text),undefined,text)
    assert.ok(!['resume','hold','cancel','repair'].includes(followIntent(text)?.kind),text)
  }
  assert.equal(controlIntent('为什么漏数据？订单导出先不要修复').stopTopic,'订单导出')
  assert.equal(controlIntent('请把完整错误日志给我，先别修复').repairOnly,true)
  assert.equal(controlIntent('> 继续修复\n\n先暂停').kind,'hold')
  assert.equal(controlIntent('日志如下：\n[INFO] 继续\n\n先暂停').kind,'hold')
  assert.equal(controlIntent('先暂停。为什么漏数据？').kind,'hold')
  assert.equal(controlIntent('继续修复，先不要动手').kind,'hold')
})

test('122.1 only native text restricts, and mixed or non-human input never releases a hold',()=>{
  const session={id:'main',header:{id:'main'},snapshotEvents:()=>[]}
  const input=(text,...blocks)=>({source:{kind:'user'},role:'user',id:'A',content:[{type:'text',text},...blocks]})
  assert.equal(command(session,input('暂停整个计划',image,file)).intent.kind,'hold')
  assert.equal(command(session,input('继续整个计划')).intent.kind,'resume')
  for(const message of [
    input('',image,file),input('继续修复',image),input('继续整个计划',file),
    {...input('先暂停'),source:{kind:'assistant'}},{...input('先暂停'),role:'assistant'},
    input('',{type:'text',text:'暂停整个计划',source:{kind:'runtime-context'}}),
    input('',{type:'text',text:'继续修复',attachment:{name:'文件.txt'}}),
    input('继续修复',{type:'text',text:''})
  ])assert.equal(command(session,message),undefined)
})

const interrupted=[
  ['暂停整个计划','all',[image]],['这一步先放一放','all'],['先不要往下做了','all'],['等等','all'],
  ['为什么漏数据？先暂停','all'],['先暂停。为什么会漏数据？','all'],
  ['先看日志，暂时不要修改代码','writes'],['把日志给我，先不要修复','writes',[file]],
  ['如果有问题先不要改，等我确认','writes'],['先别急着修，等我回去看完再说','writes'],
  ['继续调查，不要提交代码','writes'],['继续调查，不要修改代码','writes'],
  ['先别动代码，查清楚再说','writes'],['不是让你暂停，是问你进度'],['别停，按原计划继续'],
  ['这一步到哪了？',undefined,[file]]
]
for(const [text,expected,parts] of interrupted)test('122.1 plan interruption · '+text,async t=>{
  const f=fixture(t),id=await plan(f)
  await f.pending(1)
  const first=f.calls[0]
  const result=await say(f,'other',text,parts)
  assert.equal(work(f).state('main','u:A')?.scope,expected)
  assert.equal(first.signal.aborted,false)
  if(expected){
    assert.equal(result.mode,'hold')
    assert.equal(result.activeCalls,1)
    assert.equal(result.inFlight,0)
    assert.match(result.message,/在途调用/u)
  }
  first.output.resolve('原因是仅读取了第一页。')
  if(expected!=='all')await f.wait({thread:first.task.id})
  await f.room.group.workflow.recover()
  if(!expected)await f.pending(2)
  const next=f.room.group.workflow.list('main',f.team).find(w=>w.id===id).tasks[1]
  assert.equal(!!next.run,!expected)
  assert.equal(f.calls.length,expected?1:2)
  if(expected)assert.match(next.reason,/暂停/u)
})

test('122.1 file and image restrictions outlive restart, stale panel and quoted or mixed resumes',async t=>{
  const f=fixture(t)
  await plan(f)
  await f.pending(1)
  const stale=(await f.room.sessionInfo('main')).workControls[0]
  await say(f,'stop','把日志给我，先不要修复',[file,image])
  await f.deliver({run:f.calls[0].task.run,thread:f.calls[0].task.id},'已核对分页。')
  await f.restart()
  await assert.rejects(work(f).act({...scope(f),...stale,op:'release'}))
  await say(f,'mixed','继续修复',[image])
  await say(f,'quote','“继续修复”')
  await say(f,'log','日志：继续修复')
  await say(f,'attachment','',[file])
  assert.equal(work(f).state('main','u:A').revision,1)
  assert.equal(f.calls.length,1)
  assert.equal((await say(f,'real','继续修复')).mode,'release')
  await f.pending(2)
})

test('122.1 mixed-media follow-up blocks an ordinary repair but preserves read access and the evidence',async t=>{
  const f=fixture(t)
  f.user('A','排查订单导出缺失')
  const [job]=await f.send([item('只读核对分页')])
  await f.pending(1)
  await f.end('已派排查')
  await say(f,'grant',fix)
  await say(f,'stop','把日志给我，先不要修复',[image,file])
  const access=name=>workToolDenial(f.room.group.control,{run:job.run,project:{kind:'team'}},
    {name,agent:{session:{header:{parentSession:'main'}}}})
  assert.equal(access('read'),undefined)
  assert.ok(access('write'))
  assert.ok(access('group_mention'))
  await say(f,'mixed','继续修复',[file])
  await say(f,'repeat',fix,[image])
  assert.equal(f.db.get("SELECT state FROM group_addenda WHERE source='u:grant'").state,'held')
  await f.deliver(job,'验收1：通过 | 实测导出 120 笔中缺失 70 笔。')
  const notice=parse(f.notices.at(-1))
  assert.equal(notice.held,true)
  assert.equal(notice.repair,undefined)
  assert.deepEqual(notice.results[0].actions,['accept','ask'])
  assert.equal(f.calls.length,1)
})

test('122.1 ambiguous named hold freezes candidate writes only and dismissal preserves both grants',async t=>{
  const f=fixture(t)
  await plan(f)
  await plan(f,'B','乙')
  await f.pending(2)
  const result=await say(f,'pick','为什么漏数据？订单导出先不要修复',[image])
  assert.deepEqual(result.choices.map(c=>c.anchor).sort(),['u:A','u:B'])
  for(const {task} of f.calls){
    const key=work(f).key('main',task.run)
    assert.equal(work(f).effective('main',key).scope,'writes')
    assert.equal(work(f).flags('main',task.run).paused,false)
    assert.equal(work(f).restricted('main',task.run),true)
  }
  assert.equal(work(f).effective('main','u:unrelated'),undefined)
  await work(f).act({...scope(f),op:'dismiss',source:result.source,version:result.version})
  for(const {task} of f.calls)assert.equal(work(f).restricted('main',task.run),false)
})
