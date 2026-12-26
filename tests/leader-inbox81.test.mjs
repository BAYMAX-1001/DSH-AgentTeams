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
function render(data,daily=true){
  const calls=[]
  const h=(type,props,...children)=>typeof type==='function'?type(props):{type,props:props||{},children}
  const box=(className,...children)=>h('div',{className},...children)
  const btn=(text,onClick,className)=>h('button',{onClick,className},text)
  const component=runInNewContext(source+';LeaderInbox80',{
    h,box,btn,span:box,teamRounds37,roundExcerpt37,leaderInbox80,currentRun,
    useState:initial=>[initial,()=>{}],elapsed:ms=>ms?ms+' ms':'',statusName:String,
    scope43:()=>true,topics79:()=>[],toolHeading:(icon,title,open,toggle,cls,count)=>box('head',title,count),
    RunAlert80:'alert',Followup62:'follow',DeliveryClose80:'close',
    locate43:(sid,data,key)=>calls.push([sid,key]),openRun:(sid,p)=>calls.push([sid,p.thread,p.run]),
    openPanel:(sid,target)=>calls.push([sid,target.workflow])
  })
  const root=component({data,sid:'s',daily})
  const all=e=>Array.isArray(e)?e.flatMap(all):e?.type?[e,...all(e.children)]:[]
  const nodes=all(root)
  return {nodes,calls,text:nodes.flatMap(n=>n.children.filter(v=>typeof v==='string')).join(' '),
    click:label=>nodes.find(n=>n.type==='button'&&n.children[0]===label).props.onClick()}
}

test('daily view exposes exact approvals, a direct mention and a standalone plan without confirming anything',()=>{
  const data=room()
  data.projects=[{...job('direct','queued',null),execution:{label:'排队中',reason:'等待乙交付',progress:'已核对输入',elapsedMs:500}},
    job('B','approval','u:b')]
  data.group.push({key:'m:42',text:'直接点名',run:'direct',thread:'thread-direct',mine:true,kind:'user',anchor:'r:direct'})
  data.workflows=[{id:'w',anchor:'w:only',goal:'独立计划',draft:[{}]}]
  const wrong={...data,projects:[{...data.projects[0],thread:'another'}]}
  assert.equal(inspect(wrong).tracking.length,0)
  assert.equal(render(data,false).nodes.some(n=>n.type==='section'),false)
  const {nodes,text,calls,click}=render(data)
  assert.equal(nodes.filter(n=>n.type==='section').length,3)
  assert.match(text,/等待乙交付/)
  assert.match(text,/最近进展 · 已核对输入/)
  assert.match(text,/500 ms/)
  click('处理审批')
  click('查看进度')
  click('查看并确认计划')
  nodes.filter(n=>n.children[0]==='定位原问题').at(-1).props.onClick()
  assert.deepEqual(calls,[['s','thread-B','B'],['s','thread-direct','direct'],['s','w'],['s','m:42']])
})

test('acceptance, verification and follow-up controls are delegated once to the original components',()=>{
  const data=room()
  data.group=data.group.map(m=>({...m,delivery80:{closed:false}}))
  data.group.push({key:'u:fix',followup:{kind:'repair',state:'started',anchor:'u:a',nextRun:'fix'}})
  data.projects=[job('fix','approval'),{...job('problem','blocked'),execution:{monitor:{level:'danger'}}}]
  const {nodes,calls}=render(data)
  assert.deepEqual(nodes.filter(n=>n.type==='close').map(n=>n.props.round.anchor),['u:a','u:b'])
  assert.equal(nodes.filter(n=>n.type==='alert').length,1)
  assert.equal(nodes.filter(n=>n.type==='follow').length,1)
  assert.equal(nodes.filter(n=>n.children[0]==='处理审批').length,0)
  assert.deepEqual(calls,[])
})
