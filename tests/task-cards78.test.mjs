import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const source=readFileSync(new URL('../plugin/client.js',import.meta.url),'utf8')
function part(begin,end){
  const a=source.indexOf(begin),b=source.indexOf(end,a)
  assert.ok(a>=0&&b>a,begin)
  return source.slice(a,b)
}
const h=(type,props,...children)=>({type,key:props?.key,props:props||{},children})
const box=(className,...children)=>h('div',{className},...children)
const btn=(text,onClick,className,disabled)=>h('button',{onClick,className,disabled},text)
const all=e=>Array.isArray(e)?e.flatMap(all):e?.type?[e,...all(e.children)]:[]
const by=(e,c)=>all(e).filter(n=>n.props.className?.split(' ').includes(c))
const text=e=>Array.isArray(e)?e.map(text).join(''):e?.type?text(e.children):typeof e==='string'?e:''
const noop=()=>{}
function fixture(){
  const sid='sid',anchor='u:order',display={folds:new Map()}
  const projects=['one','two','other'].map((run,i)=>({run,thread:'t'+run,anchor:i===2?'u:other':anchor,
    member:'A',name:'甲',sender:'L',kind:'group',status:'running',dispatchState:'pending',
    receipt:{state:'accepted',label:'已接单',accepted:true,acceptedAt:14},
    execution:{task:'分工'+run,monitor:{detail:'等待模型响应',level:'warning',raw:'private',events:[]}}}))
  const data={kind:'team',sessionId:sid,active:true,group:[{key:anchor,issueCode:'abcde12345',text:'排查',mine:true},{key:'u:other',mine:true,text:'排查'}],
    team:'t',bindingId:'b',leader:'L',canPost:true,members:[{id:'L',name:'主编',isLeader:true},{id:'A',name:'甲'}],
    projects,callChains:[],workControls:[{anchor,mode:'release',version:'v1',runs:['one','two'],released:[]}]}
  for(const p of projects){
    const {run,anchor,thread}=p
    data.group.push({key:'d:'+run,anchor,thread,run,kind:'user',agent:'L',name:'主编',text:'派发 '+run,time:11},
      {key:'p:'+run,anchor,thread,run,kind:'progress',agent:'A',name:'甲',text:'进展 '+run,time:15})
  }
  data.group.push({key:'a:ack',originKey:anchor,agent:'L',text:'我已安排核查。'},
    {key:'p:bad',anchor,thread:'tother',run:'one',kind:'progress',agent:'A',text:'不匹配的进度'})
  data.callChains.push({key:anchor,nodes:[{run:'one'},{run:'two'}]})
  let live=data,offset=0
  const calls=[],hooks=[]
  const useState=v=>{
    const i=offset++
    if(!(i in hooks))hooks[i]=v
    return [hooks[i],x=>{hooks[i]=typeof x==='function'?x(hooks[i]):x}]
  }
  const f=runInNewContext(
    part('const flowCache75=','function flowLinks75(')+part('const noteStatus=','function scope43(')+
    part('const topicCache79=','function decode79(')+
    part('function progressFocus101(','function workerCheckpoint(')+
    part('function Delegation58(','function WorkerLog(')+part('function WorkControls(','function QualityReview(')+
    part('function workflowState(','function workflowTimes(')+part('const phaseOf=','function phaseTimeline(')+
    ';({GroupFeed,WorkControls,TaskBody78,cardSteps78})',{
      h,btn,box,span:box,React:{Fragment:'fragment'},useState,useRef:v=>({current:v}),useEffect:noop,runBars:noop,face:noop,glyph:noop,format:noop,tick:noop,
      GroupMenu:'menu',WorkerLog:'log',Append62:'append',DeliveryFiles:'files',RunAlert80:'alert',DeliveryClose80:'close',
      useDisplay43:()=>display,change43:(sid,data,patch)=>Object.assign(display,patch),collapsed43:()=>false,deadlineTarget:noop,statusName:String,dutyOf:noop,
      locate43:(sid,data,key)=>calls.push({sid,key}),mayPost:d=>d.canPost,elapsed:n=>n/1000+' 秒',
      deliveryEntries:m=>m.deliveries||[],MarkdownText:null,newMessageId:()=>'uniq',activeFlow75:()=>live,
      scope43:()=>sid,requestAction143:(session,data,request)=>calls.push({session,request:{...request}}),
      openPanel:(id,t)=>calls.push({id,...t}),api:async(action,p)=>calls.push({action,...p}),refresh:noop
    })
  const render=()=>{
    offset=0
    const outer=f.GroupFeed({sid,data,anchor})
    const leader=outer.type(outer.props)
    const card=all(leader).find(n=>n.type===f.TaskBody78)
    return {leader,body:card.type(card.props)}
  }
  const controls=(offer=Object.assign(node=>node,{dialog:true}))=>{
    offset=0
    return f.WorkControls({sid,data,anchor,inline:true,offer})
  }
  return {data,anchor,display,calls,render,controls,feed:()=>f.GroupFeed({sid,data,anchor}),setLive:v=>{live=v}}
}

test('card joins by verified run and thread, targets the exact parallel branch and keeps alerts visible',()=>{
  const {render,calls,setLive}=fixture()
  const {body,leader}=render()
  assert.match(text(leader),/我已安排核查/)
  assert.equal(by(body,'at78-stage').length,4)
  assert.equal(by(body,'at78-stage').find(n=>n.props['aria-current']==='step').children[1].children[0],'执行与交付')
  const workers=by(body,'at78-person')
  assert.equal(workers.length,2)
  assert.match(text(workers[0]),/进展 one/)
  assert.match(text(workers[1]),/进展 two/)
  assert.doesNotMatch(text(body),/other|不匹配|private/)
  workers[1].props.onClick()
  assert.equal(calls.length,0)
  const trail=by(render().body,'at58-events')[0]
  assert.match(text(trail),/派发 two.*收到委派.*进展 two/)
  assert.doesNotMatch(text(trail),/派发 one|private|不匹配/)
  by(trail,'at78-flow')[0].props.onClick()
  assert.equal(calls[0].focusFlow.run,'two')
  assert.equal(calls[0].focusFlow.anchor,'u:order')
  setLive(null)
  workers[0].props.onClick()
  by(render().body,'at78-flow')[0].props.onClick()
  assert.equal(calls.length,1)
  for(const member of by(render().body,'at78-person'))member.props.onClick()
  const small=render().body
  assert.equal(by(small,'at78-stage').length,4)
  assert.equal(by(small,'at58-events').length,0)
  assert.deepEqual(all(small).filter(n=>n.type==='alert').map(n=>n.props.p.run),['one','two'])
  assert.equal(all(small).find(n=>n.type==='append').props.item.key,'u:order')
})

test('each run folds independently, jumping to a member reveals just that record and preserves manual choices',()=>{
  const {render,calls,display}=fixture()
  const {leader,body}=render()
  by(body,'at78-stage')[0].props.onClick()
  assert.deepEqual(calls[0],{sid:'sid',key:'d:one'})
  assert.match(text(leader),/我已安排核查/)
  assert.equal(by(leader,'at61-toggle').length,0)
  assert.equal(by(body,'at78-person').length,2)
  assert.equal(by(body,'at58-events').length,0)
  const trails=()=>by(render().body,'at58-events').map(n=>n.props['data-at78-trail'])
  by(body,'at78-person')[0].props.onClick()
  assert.deepEqual(trails(),['one'])
  display.reveal='p:two'
  assert.deepEqual(trails(),['one','two'])
  display.reveal=null
  assert.deepEqual(trails(),['one'])
  by(render().body,'at78-person')[1].props.onClick()
  assert.deepEqual(trails(),['one','two'])
  by(render().body,'at78-person')[0].props.onClick()
  assert.deepEqual(trails(),['two'])
  assert.equal(by(render().body,'at78-stage').length,4)
})

test('peer help stays folded under the original run and only issues surface on the member row',()=>{
  const {data,anchor,render}=fixture()
  const ask={anchor,srcRun:'one',dstRun:'two',from:'甲',to:'乙',intent:'support',mailId:'m',text:'字段格式'}
  data.groupMail=[{...ask,answer:'允许为空',answerSource:{name:'乙'}},
    {...ask,mailId:'n',pending:true,text:'编号长度'},
    {...ask,mailId:'p',issue:'求助超时',label:'求助超时',text:'接口版本'},
    {...ask,mailId:'x',anchor:'u:other',text:'另一题'}]
  const {body}=render()
  assert.doesNotMatch(text(body),/字段格式|允许为空|编号长度|另一题/)
  const [a,b]=by(body,'at78-person')
  assert.match(text(a),/求助超时/)
  assert.doesNotMatch(text(b),/求助超时/)
  a.props.onClick()
  const opened=render().body
  assert.match(text(opened),/甲 → 乙.*字段格式.*乙答复.*允许为空.*编号长度.*待答/)
  assert.doesNotMatch(text(opened),/另一题/)
  data.projects[0].execution.task=null
  assert.doesNotMatch(text(render().body),/求助超时|字段格式|允许为空|编号长度/)
})

test('compact view leaves late leader reply at its native position and retains only verified attachments',()=>{
  const {data,anchor,render}=fixture()
  const media=[{name:'report.md'}]
  data.group.push({key:'a:final',replyTo:anchor,text:'负责人最终汇总',agent:'L'},
    {key:'m:good',run:'one',anchor,thread:'tone',agent:'A',kind:'reply',media},
    {key:'m:wrong',run:'two',anchor,thread:'tother',agent:'A',kind:'reply',media})
  const {leader}=render()
  assert.doesNotMatch(text(leader),/负责人最终汇总/)
  assert.equal(by(leader,'at62-latest').length,1)
  for(const member of by(render().body,'at78-person'))member.props.onClick()
  assert.deepEqual(all(render().body).filter(n=>n.type==='files'&&n.props.item.media).map(n=>n.props.item.key),['m:good'])
})

test('completed and retried runs have independent receipts, files and full delivery text behind their own member rows',()=>{
  const {data,anchor,render}=fixture()
  for(const [i,p] of data.projects.slice(0,2).entries()){
    p.status='done'
    p.dispatchState='done'
    Object.assign(p.receipt,{state:'done',replySeq:i+1,label:'已交付'})
    data.group.push({key:'m:'+(i+1),run:p.run,thread:p.thread,anchor,kind:'reply',agent:p.member,
      name:'甲',time:17+i,text:i?'第二份交付':'',media:[{name:p.run+'.md'}]})
  }
  data.projects[0].receipt.nextRun='two'
  data.projects[1].receipt.previousRun='one'
  data.group.push({key:'a:summary',agent:'L',replyTo:anchor,replySources:['m:1','m:2'],text:'负责人汇总的结果'})
  const {leader,body}=render()
  assert.equal(by(body,'at78-history').length,1)
  assert.equal(by(body,'at78-stage').filter(n=>n.props['data-tone']==='done').length,4)
  assert.equal(by(body,'at58-events').length,0)
  assert.doesNotMatch(text([leader,body]),/第二份交付|派发 one|派发 two|收到委派|负责人汇总的结果/)
  for(const button of by(body,'at78-person')){
    const run=button.props['data-at78-run']
    button.props.onClick()
    const opened=render().body
    const trails=by(opened,'at58-events')
    assert.equal(trails.length,1)
    assert.equal(trails[0].props['data-at78-trail'],run)
    assert.deepEqual(by(trails,'at18-line').map(n=>n.props['data-group-message']),
      ['d:'+run,'accepted:'+run,run==='one'?'m:1':'m:2'])
    assert.match(text(trails),/已收到委派并接单。.*已执行完毕。/)
    assert.doesNotMatch(text(trails),/正在执行/)
    assert.equal(by(trails,'at37-result').length,0)
    assert.equal(text(trails).includes('第二份交付'),run==='two')
    assert.deepEqual(all(trails).filter(n=>n.type==='files').map(n=>n.props.item.media[0].name),[run+'.md'])
    by(opened,'at78-person').find(n=>n.props['data-at78-run']===run).props.onClick()
  }
})

test('expanding the raw trail does not repeat the same warning or time-extension action',()=>{
  const {data,render}=fixture()
  by(render().body,'at78-person')[0].props.onClick()
  const monitor=data.projects[0].execution.monitor
  Object.assign(monitor,{title:'等候过久',extension:{request:'req'}})
  const {body}=render()
  const entry=all(body).find(n=>n.type==='log'&&n.props.p.run==='one')
  assert.equal(entry.props.hasAlert,true)
  assert.equal(all(body).filter(n=>n.type==='alert'&&n.props.p.run==='one').length,1)
  const log=runInNewContext(part('function WorkerLog(','function deadlineTarget(')+';WorkerLog',{
    h,box,span:box,glyph:noop,useState:()=>[false,noop],deadlineAction:()=>'延长本次时限'})
  const single=text(log(entry.props))
  assert.match(single,/执行日志/)
  assert.doesNotMatch(single,/等候过久|延长本次时限/)
  assert.match(text(log({...entry.props,hasAlert:false})),/等候过久.*延长本次时限/)
})

test('latest supplement links back to the actual user turn and reports the member receipt',()=>{
  const {data,anchor,render,calls}=fixture()
  data.group.push({key:'u:one',mine:true,text:'保留历史数据',followup:{anchor,kind:'note',note:'done'}},
    {key:'u:two',mine:true,text:'【追加 #abcde12345】 不要批量操作',followup:{anchor,kind:'note',note:'delivered'}},
    {key:'u:three',mine:true,text:'另一项',followup:{anchor:'u:other',kind:'note',note:'queued'}})
  data.projects[1].execution.elapsedMs=42000
  assert.match(text(render().body),/第 2 次补充 · 已送达不要批量操作/)
  const {body}=render()
  assert.match(text(body),/42 秒/)
  assert.match(text(body),/第 2 次补充 · 已送达不要批量操作/)
  assert.doesNotMatch(text(body),/另一项|abcde12345/)
  assert.equal(data.group.find(m=>m.key==='u:two').text,'【追加 #abcde12345】 不要批量操作')
  by(body,'at78-note')[0].props.onClick()
  assert.deepEqual(calls[0],{sid:'sid',key:'u:two'})
})

test('ordinary non-delegated turns do not mount task cards, stopped jobs cannot be targeted',()=>{
  const plain=fixture()
  plain.data.projects=[]
  plain.data.group=plain.data.group.filter(m=>!m.anchor)
  assert.equal(plain.feed(),null)
  const stopped=fixture()
  stopped.data.workControls[0].mode='halt'
  assert.equal(all(stopped.render().body).some(n=>n.type==='append'),false)
})

test('plan groups same-phase members, links unstarted phases to the real plan and excludes historical runs',()=>{
  const {data,anchor,render,calls}=fixture()
  const steps=['locate','verify','future'].map((id,i)=>({id,member:'A',phase:i===2?'ship':'inspect',
    phaseTitle:i===2?'交付':'定位',after:i===2?['locate','verify']:[],status:i===2?'queued':'running',task:id,run:i<2?data.projects[i].run:null}))
  const w={id:'plan',anchor,goal:'更新',state:'active',tasks:steps,draft:[]}
  data.workflows=[w]
  for(const [i,p] of data.projects.slice(0,2).entries())Object.assign(p,{node:steps[i].id,workflow:'plan',kind:'mention'})
  data.projects.push({...data.projects[0],run:'old'})
  const {body}=render(),stages=by(body,'at78-stage')
  assert.equal(stages.length,2)
  assert.equal(text(stages), '定位交付')
  assert.equal(by(body,'at78-person').length,2)
  stages[1].props.onClick()
  assert.equal(calls[0].focusFlow.workflow,'plan')
  assert.equal(calls[0].focusFlow.phase,'ship')
  assert.equal(calls[0].focusFlow.view,'step')
  assert.equal(calls[0].focusFlow.run,undefined)
})

test('pause is scoped, explicit, revision checked and resumes via the same host API',async()=>{
  const {data,calls,controls}=fixture()
  by(controls(),'at31-hold')[0].props.onClick()
  assert.equal(calls.length,0)
  data.workControls[0].version='v2'
  assert.equal(by(controls(),'at31-confirm')[0].props.disabled,true)
  all(controls()).find(n=>n.type==='button'&&text(n)==='取消').props.onClick()
  by(controls(),'at31-hold')[0].props.onClick()
  await by(controls(),'at31-confirm')[0].props.onClick()
  assert.deepEqual(calls[0],{action:'groupWork',session:'sid',team:'t',bindingId:'b',anchor:'u:order',op:'hold',version:'v2',confirmed:true})
  data.workControls[0].mode='hold'
  by(controls(),'at31-release')[0].props.onClick()
  await by(controls(),'at31-confirm')[0].props.onClick()
  assert.equal(calls[1].op,'release')
  assert.equal(calls[1].anchor,'u:order')
})

test('live member rows separate their current action from an earlier public update, without stale status on pause',()=>{
  const {data,render}=fixture()
  const project=data.projects[0]
  project.execution.monitor.activity={action:'正在运行测试',stage:'计划第 2 / 4 步 · 代码修复',since:Date.now()-12000}
  const rows=()=>by(render().body,'at78-member').map(row=>[by(row,'at78-person'),by(row,'at78-context')])
  assert.match(text(rows()[0]),/正在运行测试/)
  assert.doesNotMatch(text(rows()[0]),/上次汇报/)
  by(render().body,'at78-person')[0].props.onClick()
  assert.match(text(rows()[0]),/正在运行测试.*代码修复.*上次汇报.*进展 one/)
  assert.doesNotMatch(text(rows()[1]),/代码修复|正在运行测试|进展 one/)
  assert.doesNotMatch(text(rows()[0]),/未收到新进展/)
  project.execution.monitor.activity.lastSignalAt=Date.now()-61000
  assert.match(text(rows()[0]),/未收到新进展/)
  project.receipt.state='paused'
  assert.match(text(rows()[0]),/已暂停/)
  assert.doesNotMatch(text(rows()[0]),/正在运行测试|未收到新进展/)
  project.receipt.state='accepted'
  project.execution.task=null
  assert.doesNotMatch(text(rows()[0]),/代码修复|正在运行测试|进展 one/)
})

test('member steps only expand for the selected run and never invent a progress percentage',()=>{
  const {data,render}=fixture()
  const p=data.projects[0]
  const report={text:'进展 one',time:15,steps:[
    {state:'done',title:'核对分页',note:'共三页'},
    {state:'active',title:'比对订单'},
    {state:'next',title:'修复缺失记录'},
    {state:'next',title:'验证导出'}
  ]}
  p.progress=[report]
  p.execution.monitor.activity={action:'正在读取源码',since:Date.now()-4000}
  const row=()=>by(render().body,'at78-person')[0]
  assert.match(text(row()),/正在做 · 比对订单.*正在读取源码/)
  assert.doesNotMatch(text(by(render().body,'at78-person')[1]),/比对订单/)
  assert.equal(by(render().body,'at101-progress').length,0)
  row().props.onClick()
  const body=render().body
  const detail=by(body,'at101-progress')
  assert.equal(detail.length,1)
  assert.equal(by(detail,'at101-step').length,4)
  assert.match(text(detail),/已完成 1 \/ 4.*更新于.*核对分页.*共三页.*进行中.*比对订单.*下一步.*修复缺失记录.*待执行.*验证导出/)
  assert.doesNotMatch(text(detail),/%/)
  p.progress=[{text:'进展 one',time:16,blocker:'等待只读权限'}]
  assert.match(text(row()),/遇到阻塞 · 等待只读权限/)
  assert.doesNotMatch(text(render().body),/比对订单|共三页/)
  p.receipt.paused=true
  assert.equal(by(row(),'at101-focus').length,0)
  p.execution.task=null
  assert.doesNotMatch(text(render().body),/等待只读权限|更新于/)
})

test('counts, receipt time and advice stay with their worker even without a model report',()=>{
  const {data,render}=fixture()
  const [p]=data.projects,now=Date.now()
  data.group=data.group.filter(m=>m.kind!=='progress'||m.run!==p.run)
  p.execution.monitor.activity={action:'等待模型响应',lastReceiptAt:now,notice:'连续 2 次操作未成功',
    operations:[{label:'读取',done:12,raw:'PRIVATE'},{label:'验证命令',failed:2}],advice:'请查看执行日志。'}
  const rows=()=>by(render().body,'at78-member').map(row=>[by(row,'at78-person'),by(row,'at78-context')])
  assert.match(text(rows()[0]),/连续 2 次.*请查看执行日志/)
  assert.doesNotMatch(text(rows()[0]),/工具回执/)
  by(render().body,'at78-person')[0].props.onClick()
  assert.match(text(rows()[0]),/工具回执.*读取成功 12 次.*验证命令失败 2 次.*更新于.*连续 2 次.*请查看执行日志/)
  assert.doesNotMatch(text(rows()[0]),/PRIVATE|上次汇报/)
  assert.doesNotMatch(text(rows()[1]),/请查看执行日志|验证命令失败/)
  p.progress=[{text:'准备补充资料',time:now}]
  assert.match(text(rows()[0]),/读取成功 12 次.*上次汇报.*准备补充资料/)
  p.receipt.paused=true
  assert.doesNotMatch(text(rows()[0]),/请查看执行日志|等待模型响应/)
  p.execution.task=null
  assert.doesNotMatch(text(rows()[0]),/读取成功|验证命令失败|准备补充资料/)
})

test('an inline approval links to the existing chat decision, only the dock submits',async()=>{
  const {data,calls,controls,anchor}=fixture()
  Object.assign(data.workControls[0],{mode:'hold',scope:'writes',confirmation:true})
  const link=controls(node=>node)
  by(link,'at31-release')[0].props.onClick()
  assert.deepEqual(calls,[{session:'sid',request:{hold:anchor}}])
  assert.equal(by(link,'at31-confirm').length,0)
  let card
  controls(Object.assign(node=>node,{dialog:true,approval:args=>{card=args}}))
  assert.deepEqual([...card.key],[anchor,'v1'])
  assert.equal(card.allowLabel,'批准修复')
  assert.equal(card.ready(),true)
  await card.allow()
  assert.deepEqual(calls.slice(1),[{action:'groupWork',session:'sid',team:'t',bindingId:'b',anchor,op:'release',version:'v1',confirmed:true}])
})

test('130.1 the fallback chat dialog distinguishes approval from pause and checks the pending revision',async()=>{
  const {data,calls,controls}=fixture()
  const info=data.workControls[0]
  Object.assign(info,{mode:'hold',scope:'writes'})
  assert.equal(text(by(controls(),'at31-release')[0]),'继续')
  info.confirmation=true
  const button=by(controls(),'at31-release')[0]
  assert.equal(text(button),'批准修复')
  button.props.onClick()
  assert.match(text(controls()),/本次分工可按原范围继续修改/)
  assert.equal(calls.length,0)
  info.version='v2'
  assert.equal(by(controls(),'at31-confirm')[0].props.disabled,true)
  all(controls()).find(n=>n.type==='button'&&text(n)==='取消').props.onClick()
  by(controls(),'at31-release')[0].props.onClick()
  await by(controls(),'at31-confirm')[0].props.onClick()
  assert.deepEqual(calls,[{action:'groupWork',session:'sid',team:'t',bindingId:'b',anchor:'u:order',op:'release',version:'v2',confirmed:true}])
})
