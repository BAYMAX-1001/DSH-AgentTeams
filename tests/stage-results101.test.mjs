import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture as dispatchFixture} from './dispatch-fixture.mjs'
import {prepare} from '../plugin/files.js'
import {runInNewContext} from 'node:vm'

const part=path=>readFileSync(new URL('../frontend/'+path,import.meta.url),'utf8')
const h=(type,props,...children)=>({type,props:props||{},children})
const box=(className,...children)=>h('div',{className},...children)
const all=n=>Array.isArray(n)?n.flatMap(all):n?.type?[n,...all(n.children)]:[]
const text=n=>Array.isArray(n)?n.map(text).join(''):n?.type?text(n.children):typeof n==='string'?n:''
const by=(n,key)=>all(n).filter(c=>c.props.className===key)
const sid='main'
const noop=()=>{}
function render(data,only){
  const rounds=part('chat/round-index.mjs').replace(/export \{.*\}/,'')
  const code=['chat/stage-results.js','chat/task-card.js','chat/group-feed.js','chat/rows.js','chat/unread.js',
    'chat/delegation.js','delivery/attachments.js'].map(part).join('\n')
  const phases=part('workflow/rounds.js').split('function phaseTimeline(')[0]
  const state=part('workflow/layout.js').split('function workflowTimes(')[0]
  const context={
    h,box,span:box,DeliveryList:'files',GroupMenu:'menu',MarkdownText:null,TeamRound37:'team-round',
    useDisplay43:()=>({only,folds:new Map()}),collapsed43:()=>false,runBars:noop,
    btn:noop,dutyOf:noop,tick:noop,format:noop,face:noop,React:{Fragment:'fragment'},statusName:String,WorkerLog:'log',
    useState:v=>[v,noop],useEffect:noop,onLayout:noop,useSeats:()=>({}),stepReminder:noop,LeaderRows55:'progress'
  }
  const api=runInNewContext([rounds,state,phases,code,
    ';({GroupFeed,GroupRows,StageResult101,DeliveryFiles,PlanCard78,signals62,teamRounds37})'].join('\n'),context)
  const index=api.teamRounds37(data)
  const expand=view=>{
    if(Array.isArray(view))return view.map(expand)
    if(!view?.type)return view
    if([api.PlanCard78,api.StageResult101,api.DeliveryFiles].includes(view.type))return expand(view.type(view.props))
    return {...view,children:view.children.map(expand)}
  }
  return {
    feed:()=>expand(api.GroupFeed({sid,data,anchor:'u:a'})),
    dock:()=>expand(api.GroupRows({sid,root:{current:null},data})),
    signal:()=>api.signals62(index,data).get('plan:plan')
  }
}
function fixture(manual=false){
  const anchor=manual?'w:plan':'u:a'
  const tasks=['api','site','verify'].map((id,i)=>({
    id,member:'member',phase:i===2?'verify':'dev',phaseTitle:i===2?'回归验证':'完成开发',
    task:'分工'+id,after:i===2?['api','site']:[],status:i===2?'queued':'done',run:i===2?undefined:'run-'+id,thread:'t-'+id
  }))
  const w={anchor,id:'plan',version:1,state:'active',goal:'修复导出',draft:[],tasks}
  const data={sessionId:sid,bindingId:'bind',canPost:true,team:'team',leader:'lead',active:true,kind:'team',
    workflows:[w],projects:[],members:[{id:'lead',name:'负责人'},{id:'member',name:'开发'}],
    group:manual?[]:[{key:anchor,text:'修复导出',mine:true},{key:'u:b',text:'修复导出',mine:true}]}
  const finish=(t,n,text)=>{
    const {member,thread,id}=t
    const run=t.run='run-'+n
    t.status='done'
    data.projects.push({workflow:w.id,node:id,anchor,kind:'mention',member,run,thread,status:'done',
      receipt:{state:'done',replySeq:n,accepted:true},execution:{task:t.task}})
    data.group.push({kind:'reply',run,thread,anchor,agent:member,key:'m:'+n,version:4,time:10+n,text,name:'开发',
      media:[{name:'交付'+n+'.md',index:0,bytes:12}]})
  }
  finish(tasks[0],1,'**接口** 已补齐筛选条件。')
  finish(tasks[1],2,'导出页已修正，见 [对照表](https://example.invalid/)。')
  return {data,w,tasks,finish}
}

for(const manual of [true,false])test('only an accepted final stage folds its summary without losing prior evidence, standalone='+manual,()=>{
  const {data,w,finish,tasks}=fixture(manual)
  finish(tasks[2],3,'回归验证结束')
  w.state='done'
  w.focus={phase:'verify',ready:true,accepted:true,following:true,next:[]}
  const todo={kind:'archive',actions:['finishStep']}
  w.snapshot={state:'pending',todos:[todo]}
  const card=()=>by(manual?render(data).dock():render(data).feed(),manual?'at101-standalone':'at101-stages')[0]
  assert.equal(card().type,'details')
  assert.equal(card().props.open,false)
  assert.match(text(card()),/查看阶段小结.*回归验证结束.*已补齐筛选条件/)
  todo.actions=['followStep']
  assert.notEqual(card().props.open,false)
  todo.actions=['finishStep']
  w.focus.accepted=false
  assert.notEqual(card().props.open,false)
})

test('a delivered stage cannot close a plan with outstanding decisions in its snapshot',()=>{
  const {data,w,finish,tasks}=fixture()
  finish(tasks[2],3,'回归验证结束')
  w.state='done'
  w.snapshot={state:'pending',reason:'等待你确认本步变更',todos:[]}
  const result=text(by(render(data).feed(),'at101-stage')[0])
  assert.match(result,/等待你确认本步变更/)
  assert.doesNotMatch(result,/计划已完成/)
})

test('a completed parallel phase is visible below its plan, with each original delivery and next step',()=>{
  const {data}=fixture(),before=structuredClone(data)
  const view=render(data)
  const feed=view.feed()
  assert.match(text(feed),/阶段小结.*第 1 步 · 完成开发.*已交付.*接口 已补齐筛选条件.*导出页已修正.*后续步骤 · 回归验证/)
  assert.doesNotMatch(text(feed),/example.invalid/)
  assert.equal(by(feed,'at101-stage').length,1)
  assert.equal(by(feed,'at101-result').length,2)
  assert.deepEqual(all(feed).filter(n=>n.type==='files').map(({props:p})=>
    [p.owner,p.files[0].name,p.files[0].run,p.files[0].version,p.bindingId]),[
    ['m:1','交付1.md','run-1',4,'bind'],['m:2','交付2.md','run-2',4,'bind']])
  assert.equal(by(view.dock(),'at101-stage').length,0)
  assert.equal(view.signal()?.label,'第 1 步已交付')
  assert.doesNotMatch(view.signal().id,/接口|对照表|开发|交付1.md/)
  assert.deepEqual(data,before)
})

test('only complete and uniquely attributable phases are summarized, never raw interim or withdrawn results',()=>{
  for(const alter of [
    ({tasks})=>tasks[1].status='running',
    ({tasks})=>tasks[1].reason='待处理',
    ({tasks})=>tasks[1].quality={status:'failed'},
    ({data})=>data.group[0].deleted=true,
    ({data})=>data.group.at(-1).deleted=true,
    ({data})=>data.group.at(-1).anchor='u:b',
    ({data})=>data.group.at(-1).kind='progress',
    ({data})=>data.group.at(-1).thread='t-api',
    ({data})=>data.group.at(-1).agent='lead',
    ({data})=>data.projects[0].receipt.nextRun='new',
    ({data})=>data.projects[0].execution.task=null,
    ({data})=>data.projects[0].workflow='other',
    ({data})=>data.projects.push({...data.projects[0]}),
    ({data})=>data.group.push({...data.group.at(-1)}),
    ({data})=>data.sessionId='switched',
    ({w})=>w.archived=true
  ]){
    const f=fixture()
    alter(f)
    assert.equal(by(render(f.data).feed(),'at101-stage').length,0,String(alter))
  }
})

test('automatic advancement retains earlier summaries; replacement runs remove old text and old attachment identities',()=>{
  const {data,w,tasks,finish}=fixture()
  finish(tasks[2],3,'三项检查均已通过。')
  w.state='done'
  const feed=render(data).feed()
  assert.equal(by(feed,'at101-stage').length,2)
  assert.match(text(feed),/第 2 步 · 回归验证.*三项检查均已通过.*计划已完成/)
  assert.match(text(by(feed,'at101-history')),/接口 已补齐/)
  finish(tasks[0],4,'新版本已替换。')
  const revised=render(data).feed()
  assert.match(text(revised),/新版本已替换/)
  assert.doesNotMatch(text(revised),/接口 已补齐/)
  assert.equal(all(revised).filter(n=>n.type==='files'&&n.props.owner==='m:1').length,0)
  tasks[1].supersededBy='api'
  const superseded=render(data).feed()
  assert.doesNotMatch(text(superseded),/导出页已修正/)
  assert.equal(all(superseded).filter(n=>n.type==='files'&&n.props.owner==='m:2').length,0)
})

test('manual plans need no user turn and the dock follows acceptance and respects question filtering',()=>{
  const {data,w}=fixture(true)
  w.focus={phase:'dev',ready:true,following:true,next:[{id:'verify',name:'回归验证'}]}
  const body=render(data).dock()
  assert.equal(by(body,'at101-standalone')[0].props.open,true)
  assert.match(text(body),/修复导出.*待验收.*接口 已补齐.*验收后可进入 · 回归验证/)
  assert.equal(all(body).filter(n=>n.type==='files').length,2)
  w.focus.accepted=true
  assert.match(text(render(data).dock()),/已验收/)
  data.group.push({key:'u:other',mine:true,text:'另一项'})
  assert.equal(by(render(data,'u:other').dock(),'at101-stage').length,0)
  data.group[0].deleted=true
  assert.equal(by(render(data).dock(),'at101-stage').length,0)
})

test('ordinary delegations do not acquire a second summary or duplicate attachment cards',()=>{
  const {data}=fixture()
  data.workflows=[]
  for(const p of data.projects)Object.assign(p,{kind:'group',workflow:null,sender:'lead',dispatchState:'done'})
  const view=render(data)
  assert.equal(by(view.feed(),'at101-stage').length,0)
  assert.equal(by(view.dock(),'at101-stage').length,0)
  assert.equal(view.signal(),undefined)
})

for(const manual of [false,true])test((manual?'panel':'conversation')+' plans preserve real SQLite reply and file identities across automatic advancement',async t=>{
  const f=dispatchFixture(t)
  const bindingId=f.room.workspace.route(sid).bindingId
  const scope={session:sid,team:f.team,bindingId}
  const act=(op,p)=>f.room.group.workflow.act({...scope,op,confirmed:true,...p})
  const data=()=>f.room.sessionInfo(sid)
  const plan={goal:'订单导出',tasks:[
    {id:'design',member:manual?f.a:'甲',task:'确认导出格式',phase:'first',phaseTitle:'设计'},
    {id:'check',member:manual?f.b:'乙',task:'检查格式',phase:'second',phaseTitle:'验证',after:['design']}
  ]}
  if(manual)await act('confirm',await act('draft',plan))
  else{
    f.user('a','确认订单导出格式并验证')
    const draft=await f.call('group_plan',{op:'draft',...plan})
    await f.end('已安排确认及验证')
    if(draft.state==='draft')await act('confirm',draft)
  }
  await f.pending(1)
  const first=(await data()).workflows[0].tasks[0]
  writeFileSync(join(prepare(f.db,f.calls[0].task),'deliverables','订单设计.md'),'订单编号保留前导零')
  await f.deliver(first,'订单编号使用文本。交付见 deliverables/订单设计.md')
  await f.pending(2)
  const active=await data()
  const show=d=>manual?render(d).dock():render(d).feed()
  const stage=show(active)
  assert.match(text(stage),/阶段小结.*订单编号使用文本.*后续步骤 · 验证/)
  const file=all(stage).find(n=>n.type==='files')
  assert.equal(file.props.files[0].name,'订单设计.md')
  assert.equal(file.props.files[0].run,first.run)
  const item=active.group.find(m=>m.key===file.props.owner)
  assert.equal(item.run,first.run)
  await f.deliver(active.workflows[0].tasks[1],'前导零验证通过')
  const done=show(await data())
  assert.match(text(done),/验证通过.*计划已完成/)
  assert.match(text(by(done,'at101-history')),/订单编号使用文本/)
  await f.room.group.mark({...scope,op:'delete',key:item.key,version:item.version,confirmed:true})
  const after=show(await data())
  assert.doesNotMatch(text(after),/订单编号使用文本/)
  assert.ok(!all(after).some(n=>n.type==='files'&&n.props.owner===item.key))
})
test('140 signed delivery with unresolved conditions never says step complete, and evidence is reply-bound',()=>{
  const {data,w}=fixture()
  w.progress={blocked:true,owner:'leader',message:'等待负责人核对',issues:[{run:'run-1'}],
    reports:[{run:'run-1',id:'4.1',replySeq:1,state:'未验证',text:'校验导出',proof:'缺少样本'},
      {run:'run-1',id:'3.1',replySeq:3,state:'通过',text:'旧交付内容',proof:'以前的依据'}]}
  const feed=render(data).feed()
  assert.match(text(feed),/交付待核对.*校验导出.*等待负责人核对/)
  assert.doesNotMatch(text(feed),/旧交付内容|以前的依据|计划已完成/)
})
