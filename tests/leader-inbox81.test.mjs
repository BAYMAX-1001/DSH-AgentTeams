import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {teamRounds37,roundExcerpt37} from '../frontend/chat/round-index.mjs'
import {leaderInbox80} from '../frontend/panel/inbox-model.mjs'

const currentRun=status=>['running','approval','recovering'].includes(status)
const inspect=data=>leaderInbox80(data,teamRounds37(data),currentRun)
const room=()=>({members:[{id:'dev',name:'甲'}],group:[{key:'u:a',text:'排查'},{key:'u:b',text:'排查'}],projects:[]})
const job=(run,status='running',anchor='u:a')=>({run,status,anchor,thread:'thread-'+run,name:'甲',member:'dev'})

test('a question has one card across approval, alert, follow-up, and parallel delivery',()=>{
  const data=room()
  data.projects=[
    {...job('fix','approval'),waiting:{title:'需要写入目录'},execution:{monitor:{level:'warning'}}},
    {...job('log','blocked'),execution:{monitor:{level:'danger'}}},
    job('done','done'),job('other','running','u:b')]
  data.group.push({key:'u:more',followup:{anchor:'u:a',kind:'repair',state:'started',nextRun:'fix'}})
  const original=structuredClone(data),inbox=inspect(data)
  assert.deepEqual(data,original)
  assert.equal(inspect(data),inbox)
  assert.equal(inbox.pending.length,1)
  const [card]=inbox.pending
  assert.equal(card.round.prompt.key,'u:a')
  assert.equal(card.done,1)
  assert.equal(card.count,3)
  assert.deepEqual(card.rows.map(row=>[row.p.run,row.alert]),[['fix',false],['log',true]])
  assert.equal(card.rows[0].reason,'需要写入目录')
  assert.equal(card.follow[0],data.group.at(-1))
  assert.deepEqual(inbox.tracking.map(c=>c.anchor),['u:b'])
  data.group=[{...data.group[0],delivery80:{closed:true}},...data.group.slice(1)]
  assert.equal(inspect(data).pending.length,0)
  assert.equal(inbox.pending.length,1)
})

test('stopped, superseded, ambiguous, withdrawn and unrelated records cannot revive pending work',()=>{
  const data=room()
  data.group[0].deleted=true
  data.group.push({key:'u:wrong',followup:{anchor:'u:b',kind:'repair',nextRun:'gone',blockedReason:'stale'}})
  const issue=run=>job(run,'approval','u:b')
  data.projects=[job('gone','approval'),issue('duplicate'),issue('duplicate'),
    {...issue('end'),receipt:{state:'stopped'}},{...issue('retry'),receipt:{nextRun:'new'}},
    {...issue('old'),execution:{leaderReview:{action:'ask',nextRun:'new'}}},
    {...issue('mismatch'),execution:{run:'other',task:'错误分工'}},
    {...job('hidden','blocked','u:b'),execution:{task:null,monitor:{level:'danger'}}}]
  assert.deepEqual(inspect(data).pending,[])
  assert.deepEqual(inspect(data).tracking,[])
  data.projects.push(issue('new'))
  assert.deepEqual(inspect(data).pending[0].rows.map(row=>row.p.run),['new'])
  const halted={...data,workControls:[{anchor:'u:b',mode:'halt'}]}
  assert.equal(inspect(halted).pending.length,0)
})

test('unassigned follow-ups stay independent and prior approvals are never inferred from a completed job',()=>{
  const data=room()
  data.group.push({key:'u:choose',text:'继续',followup:{kind:'repair',state:'choose',choices:['u:a','u:b']}})
  data.projects=[{...job('a','done'),execution:{leaderReview:{action:'ask',reason:'导出哪个月份？'}}},
    {...job('b','done','u:b'),dispatchState:'sent'}]
  const inbox=inspect(data)
  assert.deepEqual(inbox.pending.map(c=>c.anchor),['u:a','u:choose'])
  assert.equal(inbox.pending[0].rows[0].reason,'导出哪个月份？')
  assert.equal(inbox.pending[1].follow.length,1)
  assert.equal(inbox.tracking[0].rows[0].label,'等待负责人汇总')
  assert.equal(inbox.ready.length,0)
})

test('only current plan branches count, with ordinary scheduling waits separate from manual gates',()=>{
  const data=room()
  data.workflows=[
    {id:'flow',anchor:'u:a',state:'active',tasks:[
      {run:'old',supersededBy:'current'},{run:'current',status:'running'},{reason:'等待前置步骤 A'}]},
    {id:'draft',anchor:'w:draft',draft:[{id:'work'}]},
    {id:'check',anchor:'u:b',state:'active',focus:{following:true,ready:true,accepted:false}},
    {id:'past',anchor:'w:past',state:'active',focus:{notice:'已归档'}}]
  data.projects=[{...job('old','failed'),workflow:'flow'},{...job('current'),workflow:'flow'}]
  const {pending,tracking}=inspect(data)
  assert.deepEqual(pending.map(c=>c.plans[0].reason),['等待你确认计划','等待你验收当前步骤'])
  assert.equal(tracking.length,1)
  assert.equal(tracking[0].plans[0].waiting,'等待前置步骤 A')
  assert.equal(tracking[0].plans[0].count,2)
  assert.deepEqual(tracking[0].rows.map(r=>r.p.run),['current'])
})

const source=readFileSync(new URL('../frontend/panel/leader-inbox.js',import.meta.url),'utf8')
function render(data,choices=[]){
  const calls=[]
  const h=(type,props,...children)=>typeof type==='function'?type(props):{type,props:props||{},children}
  const box=(className,...children)=>h('div',{className},...children)
  const btn=(text,onClick,className)=>h('button',{onClick,className},text)
  const component=runInNewContext(source+';LeaderInbox80',{
    h,box,btn,span:box,teamRounds37,roundExcerpt37,leaderInbox80,currentRun,
    useState:initial=>[initial,()=>{}],elapsed:ms=>ms?ms+' ms':'',statusName:String,
    scope43:()=>true,toolHeading:(icon,title,open,toggle,cls,count)=>box('head',title,count),
    dispatchRequests:snapshot=>{assert.equal(snapshot,data);return choices},
    api:async(method,target)=>calls.push([method,target.op,target.anchor,target.version,target.revision]),
    refresh:async sid=>calls.push(['refresh',sid]),
    locate43:(sid,data,key)=>calls.push([sid,key]),openRun:(sid,p)=>calls.push([sid,p.thread,p.run]),
    openPanel:(sid,target)=>calls.push([sid,target.workflow]),
    requestAction143:(sid,snapshot,target)=>{
      assert.equal(snapshot,data)
      calls.push([sid,'main',structuredClone(target)])
    }
  })
  const root=component({data,sid:'s'})
  const all=e=>Array.isArray(e)?e.flatMap(all):e?.type?[e,...all(e.children)]:[]
  const nodes=all(root)
  return {nodes,calls,text:nodes.flatMap(n=>n.children.filter(v=>typeof v==='string')).join(' '),
    click:(label,i=0)=>nodes.filter(n=>n.type==='button'&&n.children[0]===label)[i].props.onClick()}
}

test('overview keeps status and navigation but routes approvals and standalone plans to the main conversation',()=>{
  const data=room()
  data.projects=[{...job('direct','queued',null),execution:{label:'排队中',reason:'等待乙交付',progress:'已核对输入',elapsedMs:500}},
    job('B','approval','u:b')]
  data.group.push({key:'m:42',text:'直接点名',run:'direct',thread:'thread-direct',mine:true,kind:'user',anchor:'r:direct'})
  data.workflows=[{id:'w',anchor:'w:only',goal:'独立计划',draft:[{}]}]
  const wrong={...data,projects:[{...data.projects[0],thread:'another'}]}
  assert.equal(inspect(wrong).tracking.length,0)
  const {nodes,text,calls,click}=render(data,[{id:'B-slot',project:data.projects[1]}])
  assert.equal(nodes.filter(n=>n.type==='section').length,3)
  assert.match(text,/排队中/)
  assert.doesNotMatch(text,/等待乙交付|最近进展|已核对输入/)
  assert.match(text,/500 ms/)
  const pending=nodes.find(n=>n.props['data-at81-run']==='B')
  pending.children.find(n=>n?.type==='button').props.onClick()
  click('查看进度')
  click('在主会话处理')
  nodes.filter(n=>n.children[0]==='定位原问题').at(-1).props.onClick()
  assert.deepEqual(calls,[['s','main',{id:'B-slot'}],['s','thread-direct','direct'],['s','main',{workflow:'w'}],['s','m:42']])
})

test('active repair, monitoring and delivery rows open the exact main-chat decision without inline forms',()=>{
  const data=room()
  data.group=data.group.map(m=>({...m,delivery80:{closed:false}}))
  data.group.push({key:'u:fix',followup:{kind:'repair',state:'started',anchor:'u:a',nextRun:'fix'}})
  data.projects=[job('fix','approval'),{...job('problem','blocked'),execution:{monitor:{level:'danger'},reason:'完整告警详情'}}]
  const {nodes,calls,click,text}=render(data,[
    {id:'second',delivery:{anchor:'u:b'}},{id:'first',delivery:{anchor:'u:a'}},
    {id:'fix-slot',project:data.projects[0]}])
  assert.ok(!nodes.some(n=>['form','input','select','textarea'].includes(n.type)))
  assert.doesNotMatch(text,/完整告警详情|确认并归档|提出修改|重试|改派|已登记追加要求/)
  assert.equal(nodes.filter(n=>n.children[0]==='在主会话处理').length,2)
  assert.equal(nodes.filter(n=>n.children[0]==='在主会话验收').length,2)
  assert.deepEqual(calls,[])
  for(const i of [0,1])click('在主会话处理',i)
  for(const i of [0,1])click('在主会话验收',i)
  assert.deepEqual(calls,[['s','main',{id:'fix-slot'}],['s','main',{run:'problem'}],
    ['s','main',{id:'first'}],['s','main',{id:'second'}]])
})

test('ambiguous and restorable follow-ups keep their source identity, with no details or editor in the inbox',()=>{
  const data=room(),long='核对订单'.repeat(60)+'末尾不应显示'
  data.group[0].text=long
  data.group.push({key:'u:choose',text:'继续',followup:{kind:'repair',state:'choose',choices:['u:a','u:b']}},
    {key:'u:resume',text:long,followup:{anchor:'u:a',kind:'repair',state:'held',restorable:true,blockedReason:long}})
  const {nodes,click,calls,text}=render(data,[{id:'rev-2',follow:data.group[3]},{id:'rev-1',follow:data.group[2]}])
  assert.match(text,/追加要求待关联/)
  assert.match(text,/追加受阻/)
  assert.ok(!text.includes('末尾不应显示'))
  assert.ok(nodes.filter(n=>n.props['data-at81-anchor']).every(n=>Array.from(n.props['aria-label']).length<=33))
  assert.equal(nodes.filter(n=>n.type==='select').length,0)
  click('在主会话处理')
  click('在主会话处理',1)
  assert.deepEqual(calls,[['s','main',{id:'rev-1'}],['s','main',{id:'rev-2'}]])
})

test('a question-level hold takes priority, while archive and restore only update the inbox',async()=>{
  const data=room()
  data.projects=[job('held','approval')]
  data.inboxArchive={'u:a':{version:'v',revision:5,archived:false}}
  const {calls,click}=render(data,[{id:'hold',work:{anchor:'u:a'}},{id:'slot',project:data.projects[0]}])
  click('在主会话处理')
  await click('归档')
  assert.deepEqual(calls,[['s','main',{id:'hold'}],['archiveInbox','archive','u:a','v',5],['refresh','s']])
  const hidden=render({...data,inboxArchive:{'u:a':{version:'v',revision:6,archived:true}}})
  assert.doesNotMatch(hidden.text,/在主会话处理|等待你的审批/)
  await hidden.click('恢复')
  assert.deepEqual(hidden.calls,[['archiveInbox','restore','u:a','v',6],['refresh','s']])
})

test('snapshot and assignment approvals share one action scoped to the current slot',()=>{
  const data=room(),project={...job('check','approval'),workflow:'p',waiting:{slot:'latest'}}
  const todo={kind:'approval',reason:'等待你的审批',run:project.run,slot:'latest'}
  data.projects=[project]
  data.workflows=[{id:'p',anchor:project.anchor,tasks:[project],snapshot:{state:'pending',todos:[todo],done:0,total:1}}]
  const view=render(data,[{id:'prior',project:{...project,waiting:{slot:'prior'}}},{id:'current',project}])
  assert.equal(view.nodes.filter(n=>n.children[0]==='在主会话处理').length,1)
  view.click('在主会话处理')
  assert.deepEqual(view.calls,[['s','main',{id:'current'}]])
  data.workflows=[{...data.workflows[0],snapshot:{state:'paused',todos:[],reason:'已暂停'}}]
  assert.doesNotMatch(render(data).text,/在主会话处理|等待你的审批/)
})

test('one ambiguous change has one source-owned action even when it names two plans',()=>{
  const data=room()
  data.group.push({key:'u:choice',text:'调整范围'})
  const choice={source:'u:choice',targets:[{id:'a'},{id:'b'}]}
  data.requirementChoices=[choice]
  data.workflows=choice.targets.map(({id})=>({id,anchor:'u:'+id,tasks:[],snapshot:{state:'pending',
    reason:'确认变更归属',todos:[{choice:true,source:choice.source,reason:'确认变更归属'}]}}))
  assert.deepEqual(inspect(data).pending.map(c=>c.anchor),['u:choice'])
  const view=render(data,[{id:'other',choice:{source:'u:a'}},{id:'right',choice}])
  assert.equal(view.nodes.filter(n=>n.children[0]==='在主会话处理').length,1)
  view.click('在主会话处理')
  assert.deepEqual(view.calls,[['s','main',{id:'right'}]])
})

test('the inbox mounts only one page of pending questions',()=>{
  const data=room()
  data.group=Array.from({length:25},(_,i)=>({key:'u:'+i,text:'审批 '+i}))
  data.projects=data.group.map(({key},i)=>job(String(i),'approval',key))
  assert.equal(inspect(data).pending.length,25)
  const view=render(data)
  assert.equal(view.nodes.filter(n=>n.type==='section').length,20)
  assert.match(view.text,/1 \/ 2/)
})
