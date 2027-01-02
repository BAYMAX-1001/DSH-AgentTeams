import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {roundExcerpt37,teamRounds37} from '../frontend/chat/round-index.mjs'

const code=readFileSync(new URL('../plugin/client.js',import.meta.url),'utf8')
function part(start,end){
  const a=code.indexOf(start),b=code.indexOf(end,a)
  assert.ok(a>0&&b>a,start)
  return code.slice(a,b)
}
const h=(type,props,...children)=>({type,props:props||{},children})
const box=(className,...items)=>h('div',{className},...items)
const btn=(label,onClick,className,disabled)=>h('button',{onClick,className,disabled},label)
const all=node=>Array.isArray(node)?node.flatMap(all):node?.type?[node,...all(node.children)]:[]
const by=(tree,cls)=>all(tree).find(n=>n.props.className?.split(' ').includes(cls))
const text=node=>Array.isArray(node)?node.map(text).join(''):node?.type?text(node.children):typeof node==='string'?node:''
const logs=tree=>all(tree).filter(n=>n.type?.name==='WorkerLog')
const noop=()=>{}
const helpers={h,box,roundExcerpt37,span:box,btn,elapsed:n=>Math.floor(n/1000)+' 秒',React:{Fragment:'fragment',useMemo:fn=>fn()},TeamButton146:'button',format:String,glyph:noop,face:noop,tick:noop,stamp:noop}

function fixture(){
  let open=false
  const route=[],sid='room',anchor='u:first',started=1798000000000
  const f=runInNewContext(part('function GroupFeed(','function NativeGroupActions(')+
    part('function taskLayers(','function taskLayout(')+
    part('function workflowRelations(','function WorkflowPanel(')+
    part('function ProjectReferences(','function QaDeliveries(')+
    part('function sectionHeading(','function WorkspacePane(')+';({WorkerLog,GroupFeed,CallTree})',{
      ...helpers,teamRounds37,useState:initial=>[typeof initial==='function'?initial():initial,noop],
      useRef:()=>({}),useEffect:noop,onLayout:noop,currentRun:s=>s==='running',statusName:String,elapsed:String,memberTokens:String,
      portraits:{},SelfAvatar:noop,GroupMenu:noop,DeliveryFiles:noop,TeamRound37:noop,dutyOf:noop,useDisplay43:noop,collapsed43:noop,
      runBars:noop,MarkdownText:null,scope43:()=>true,locate43:(sid,data,key)=>route.push([sid,key]),
      viewRun:(sid,p)=>route.push([sid,p.sessionId]),openRun:(sid,p)=>route.push([sid,p.run]),
      ctx:{uiWorkspace:{openSession:s=>route.push([sid,s])}}
    })
  const log=runInNewContext(part('function WorkerLog(','function NativeGroupActions(')+';WorkerLog',{
    ...helpers,useState:()=>[open,value=>{open=typeof value==='function'?value(open):value}]
  })
  const projects=['A','B'].map((run,i)=>({run,anchor,member:'member',thread:'t'+run,sessionId:'s'+run,
    name:'小鱼',status:'running',kind:'group',receipt:{accepted:true,acceptedAt:started+5+i,state:'accepted',actions:[]},
    execution:{task:'任务'+run,label:'已接单',monitor:{level:'warning',title:'执行较久 '+run,detail:'等待模型响应 '+run,
      startedAt:started,deadlineAt:started+900000,lastProgressAt:started+3,attempt:1,lastSuccess:'已读取资料 '+run,
      events:[{at:started+3,label:'已接单'},{at:started+675000,label:'慢任务预警',detail:'已有部分进展 '+run,args:'private-argument'}],
      raw:'private-raw'}}}))
  const group=[{key:anchor,mine:true,text:'并行验收',time:started},
    ...projects.map((p,i)=>({key:'m:'+i,kind:'user',agent:'leader',name:'负责人',text:p.execution.task,run:p.run,
      thread:p.thread,anchor,time:started+i}))]
  const data={sessionId:sid,members:[{id:'leader',name:'负责人',isLeader:true},{id:'member',name:'小鱼'}],
    canPost:true,leader:'leader',group,projects,callChains:[{source:anchor,key:anchor,created:started,nodes:projects.map(p=>({run:p.run}))}]}
  return {projects,group,route,log,feed:()=>f.GroupFeed({sid,data,anchor}),tree:()=>f.CallTree({sid,data,open:true,toggleSection:noop})}
}

test('worker monitor stays with its own run and expands only the selected public event fields',()=>{
  const {feed,log,projects}=fixture()
  const receipts=logs(feed())
  assert.deepEqual(receipts.map(n=>n.props.p.run),['A','B'])
  const props=receipts[0].props
  const collapsed=log(props)
  assert.match(text(collapsed),/执行较久 A.*执行日志.*等待模型响应 A/)
  assert.doesNotMatch(text(collapsed),/慢任务预警|已有部分进展/)
  assert.equal(by(collapsed,'at55-toggle').props['aria-expanded'],false)
  by(collapsed,'at55-toggle').props.onClick()
  projects[0].execution.monitor.truncated=true
  const expanded=log(props)
  assert.equal(by(expanded,'at55-toggle').props['aria-expanded'],true)
  assert.match(text(expanded),/已读取资料 A.*最近进展.*本次截止.*慢任务预警.*已有部分进展 A.*已接单.*更早/)
  assert.doesNotMatch(text(expanded),/private|进展 B/)
  assert.equal(projects[0].execution.monitor.events.at(-1).label,'慢任务预警')
  by(expanded,'at55-toggle').props.onClick()
  assert.ok(!by(log(props),'at55-history'))
})

test('a timeout in chat retains the original task and session links, without replaying or exposing tool args',()=>{
  const {feed,log,projects,route}=fixture()
  const p=projects[0]
  p.status='blocked'
  p.receipt={state:'failed',label:'团队单步超时',detail:'等待模型响应 A',actions:[]}
  Object.assign(p.execution.monitor,{level:'danger',title:'单步超时',advice:'未续跑，请核对已有操作'})
  const chat=feed(),traces=logs(chat)
  assert.equal(traces.length,2)
  assert.equal(traces[0].props.p,p)
  assert.match(text(log(traces[0].props)),/最后成功.*已读取资料 A.*未续跑，请核对已有操作/)
  assert.doesNotMatch(text(chat),/等待模型响应 A|单独重试/)
  by(chat,'at18-execution').props.onClick()
  by(chat,'at37-original').props.onClick()
  assert.deepEqual(route,[['room','A'],['room','sA']])
})

test('automatic continuation shows on the same accepted row, never hiding later warnings',()=>{
  const {projects,feed,log}=fixture()
  const p=projects[0]
  Object.assign(p.receipt,{resumes:1,label:'自动续跑中'})
  Object.assign(p.execution.monitor,{level:'info',title:'执行日志',attempt:2})
  assert.match(text(log(logs(feed())[0].props)),/自动续跑中.*执行日志/)
  Object.assign(p.execution.monitor,{level:'warning',title:'即将达到时限',advice:'已达到当前时限的 90%'})
  const row=text(log(logs(feed())[0].props))
  assert.match(row,/即将达到时限.*90%/)
  assert.doesNotMatch(row,/自动续跑中/)
})

test('recovered run gets one log on the final receipt, while legacy runs have none',()=>{
  const {projects,group,feed,log}=fixture()
  const [p,b]=projects
  delete b.execution.monitor
  p.status='done'
  Object.assign(p.receipt,{state:'done',replySeq:21})
  Object.assign(p.execution.monitor,{level:'recovered',title:'已恢复',attempt:2})
  group.push({run:p.run,thread:p.thread,key:'m:21',agent:p.member,kind:'reply',text:'已经验收',anchor:p.anchor,time:p.receipt.acceptedAt+10})
  const traces=logs(feed())
  assert.equal(traces.length,1)
  assert.equal(traces[0].props.p.run,p.run)
  assert.equal(text(log(traces[0].props)),'执行日志')
  p.execution.task=null
  assert.equal(log(traces[0].props),null)
})

test('call tree exposes log and question navigation outside the original-session button',async()=>{
  const {tree,route,log,group}=fixture()
  const card=tree()
  assert.ok(all(card).some(n=>n.type===noop&&n.props.place==='chain'))
  assert.equal(logs(card).length,2)
  const graph=all(card).find(n=>n.type?.name==='WorkflowGraph')
  assert.ok(!by(card,'at37-original'))
  by(log(logs(card)[1].props),'at55-locate').props.onClick()
  const selected=graph.type({...graph.props,relations:new Map([['A',{side:'selected'}]])})
  assert.equal(logs(selected).length,1)
  assert.equal(logs(selected)[0].props.p.run,'A')
  assert.equal(logs(selected)[0].props.brief,true)
  const tools=log(logs(selected)[0].props)
  assert.equal(by(tools,'at55-log').props['data-level'],'warning')
  assert.equal(logs(by(tools,'at37-original')).length,0)
  by(tools,'at55-toggle').props.onClick()
  const brief=log(logs(selected)[0].props)
  assert.match(text(brief),/等待模型响应 A.*慢任务预警/)
  assert.doesNotMatch(text(brief),/已有部分进展|private|本次截止|暂停分工|延长时间/)
  await by(tools,'at37-original').props.onClick()
  assert.deepEqual(route,[['room','u:first'],['room','sA']])
  group[0].deleted=true
  assert.equal(logs(tree()).length,0)
})

test('team and member forms preserve both optional timeout settings and reject out-of-range values',()=>{
  for(const kind of ['agent','team']){
    const draft={kind,name:'甲',enabled:true,members:[],leader:'member',idleTimeout:0,totalTimeout:0}
    const field=(name,el)=>h('label',null,name,el)
    const edit=runInNewContext(part('const number=(label,','const saveRate=')+
      part('function editor(){','function logs(')+';editor',{
        ...helpers,field,draft,modelOf:()=>({efforts:[]}),profiles:[],agents:[],models:[],builder:null,confirm:false,busy:false,
        alert:null,tag:noop,hint:noop,check:noop,row:box,line:box,grants:noop,input:noop,opts:noop,route:noop,
        PortraitEditor:noop,setError:noop,find:()=>({enabled:true}),change:patch=>Object.assign(draft,patch)
      })
    const control=label=>all(edit()).find(n=>n.type==='label'&&n.children[0].startsWith(label)).children[1]
    const save=()=>all(edit()).find(n=>n.type==='button'&&text(n).startsWith('保存'))
    assert.equal(control('单步超时').props.value,900)
    for(const [name,key] of [['无进展超时','idleTimeout'],['分工总时限','totalTimeout']]){
      for(const [value,disabled] of [['0',false],['14',true],['15',false],['42.5',true],['86401',true],['86400',false]]){
        control(name).props.onChange({target:{value}})
        assert.equal(draft[key],value)
        assert.equal(control(name).props.value,value)
        assert.equal(save().props.disabled,disabled)
      }
    }
  }
})

test('worker activity separates observed actions, recent receipts, silence and member reports',()=>{
  const {log,projects}=fixture()
  const p=projects[0],now=Date.now()
  const a={action:'等待模型响应',since:now-68000,steps:4,lastSignalAt:now-55000,
    recent:[{label:'读取源码',count:3,state:'done',at:now-71000},{label:'运行测试',count:1,state:'failed',at:now-70000}]}
  p.execution.monitor={level:'info',activity:a,events:[{label:'工具未成功',detail:'运行测试',elapsedMs:5000}]}
  const render=()=>log({p})
  by(render(),'at55-toggle').props.onClick()
  const initial=text(render())
  assert.match(initial,/等待模型响应.*未收到新进展.*运行测试 · 未成功.*读取源码 × 3 · 完成.*尚未汇报阶段成果.*运行测试 · 5 秒/)
  a.lastSignalAt=Date.now()
  p.progress=[{text:'已核对字段',time:now-70000},{text:'正在检查失败原因',time:now-62000}]
  assert.match(text(render()),/成员汇报.*正在检查失败原因.*已核对字段/)
  assert.doesNotMatch(text(render()),/未收到新进展|尚未汇报阶段成果/)
  p.status='done'
  assert.doesNotMatch(text(render()),/等待模型响应/)
  p.execution.task=null
  assert.equal(render(),null)
})

test('worker log keeps revisions distinct and labels stale steps as historical',()=>{
  const {log,projects}=fixture(),p=projects[0]
  p.progress=[{text:'进展一',steps:[{title:'原任务',state:'blocked'}],blocker:'缺少输入',time:15},
    {text:'进展二',steps:[{title:'已核对字段',state:'done'},{title:'导出复测',state:'active'}],time:16}]
  p.execution.monitor={level:'info',activity:{action:'等待模型响应'}}
  const render=()=>log({p})
  assert.equal(by(render(),'at101-progress'),undefined)
  by(render(),'at55-toggle').props.onClick()
  assert.match(text(by(render(),'at101-progress')),/已完成 1 \/ 2.*已核对字段.*进行中.*导出复测/)
  assert.doesNotMatch(text(by(render(),'at101-progress')),/缺少输入/)
  assert.match(text(by(render(),'at101-previous')),/汇报时的步骤.*缺少输入/)
  p.status='done'
  assert.match(text(by(render(),'at101-progress')),/汇报时的步骤.*当时进行中/)
  assert.doesNotMatch(text(render()),/等待模型响应/)
  p.progress=[]
  assert.doesNotMatch(text(render()),/导出复测|缺少输入/)
})

test('an expanded worker log keeps all public changes and separates failed receipts from member claims',()=>{
  const {log,projects}=fixture(),p=projects[0],now=Date.now()
  p.progress=Array.from({length:9},(_,i)=>({text:'第 '+(i+1)+' 组',time:now-9000+i}))
  p.execution.monitor={level:'info',activity:{action:'等待模型响应',lastSignalAt:now,lastReceiptAt:now-1000,
    stalledSince:now-120000,notice:'长时间未收到有效操作回执',advice:'请核对执行日志。',
    operations:[{label:'读取',done:2,failed:1},{label:'修改操作',denied:1,raw:'PRIVATE'}]}}
  const render=()=>log({p})
  by(render(),'at55-toggle').props.onClick()
  assert.match(text(render()),/读取成功 2 次，失败 1 次.*修改操作未获授权 1 次.*更新于.*未收到新的成功回执.*成员汇报 · 9 次.*第 9 组.*第 1 组/)
  assert.doesNotMatch(text(render()),/PRIVATE/)
  p.status='done'
  assert.doesNotMatch(text(render()),/未收到新的成功回执|请核对执行日志/)
})

test('recovery shows confirmed steps, advice and file counts once, without raw evidence or a replay',()=>{
  const {feed,log,projects}=fixture()
  const m=projects[0].execution.monitor
  m.checkpoint={reason:'网络中断',completed:'已核对交付',next:'核实改动',at:123,remaining:0,
    writes:{unchanged:1,changed:2,unconfirmed:1,checked:2,drifted:1,path:'secret-path',args:'secret-args'}}
  m.advice='核实改动'
  const props=logs(feed())[0].props
  by(log(props),'at55-toggle').props.onClick()
  let content=text(log(props))
  assert.match(content,/网络中断.*最近确认 · 已核对交付.*内容已变 2 次.*内容未变 1 次.*未确认 1 次.*有 1 个文件.*下一步 · 核实改动/)
  assert.equal(content.split('核实改动').length,2)
  assert.doesNotMatch(content,/secret-|重新执行|已读取资料 A/)
  m.checkpoint.writes={changed:1,checked:1,verified:true}
  assert.match(text(log(props)),/已复核 1 个文件/)
  m.checkpoint.writes={unconfirmed:1,checked:0,verified:false}
  assert.match(text(log(props)),/尚未完整复核/)
  m.checkpoint.writes={changed:0}
  assert.doesNotMatch(text(log(props)),/文件写入记录/)
})
