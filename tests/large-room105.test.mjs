// node --test tests/large-room105.test.mjs
// Synthetic snapshots only. Timings are local projection and wire costs, not
// browser rendering, DSH network latency or inference. Correctness and scan
// counts, rather than a machine-specific wall time, determine success.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {roomSnapshot} from '../plugin/group-snapshot.js'
import {teamRounds37} from '../frontend/chat/round-index.mjs'

const source=file=>readFileSync(new URL('../frontend/'+file+'.js',import.meta.url),'utf8')
const code=['shared/controls','workflow/layout','workflow/dispatch','workflow/rounds','workflow/call-tree'].map(source).join('\n')
const {progressIndex,phaseTimeline,planGraphs}=runInNewContext(code+'\n;({progressIndex,phaseTimeline,planGraphs})',{teamRounds37})
const store=source('sessions/room-store')
const unpack=runInNewContext(store.slice(store.indexOf('function unpack49('),store.indexOf('const refresh=async(sid'))+';unpack49')
const bytes=data=>Buffer.byteLength(JSON.stringify(data))
const median=(name,action)=>{
  let result
  const times=[]
  for(let i=0;i<6;i++){
    const start=performance.now()
    result=action()
    if(i)times.push(performance.now()-start)
  }
  console.log(name,'median',times.sort((a,b)=>a-b)[2].toFixed(2),'ms')
  return result
}
const count=1200
function largeRoom(){
  const members=Array.from({length:9},(_,i)=>({id:'a'+i,name:'成员'+i,enabled:true}))
  const data={sessionId:'main',team:'team',bindingId:'binding',active:true,canPost:true,kind:'team',
    leader:'a0',members,group:[],projects:[],callChains:[],workflows:[],workControls:[]}
  for(let i=1;i<=count;i++){
    const anchor='u:'+i,nodes=[],replySources=[]
    data.group.push({key:anchor,mine:true,text:'核验订单 '+i,time:i*100})
    for(let j=0;j<4;j++){
      const {id:member,name}=members[1+(i+j)%8],run='r'+i+'-'+j,thread='t'+run
      const replySeq=i*10+j
      nodes.push({run,via:'dispatch'})
      data.group.push({key:'m:t'+run,kind:'user',anchor,run,thread,text:'核验 '+run})
      data.group.push({key:'m:'+replySeq,kind:'reply',anchor,run,thread,agent:member,text:'完成 '+run})
      replySources.push('m:'+replySeq)
      data.projects.push({run,thread,anchor,member,name,sender:'a0',status:'done',kind:'group',
        dispatchState:'done',receipt:{accepted:true,state:'done',replySeq}})
    }
    data.callChains.push({key:anchor,source:anchor,nodes,created:i})
    data.group.push({key:'a:'+i,agent:'a0',originKey:anchor,replyTo:anchor,time:i*100+90,text:'完成 '+i,replySources})
  }
  for(let i=0;i<150;i++){
    const tasks=Array.from({length:24},(_,k)=>({id:'t'+k,phase:'p'+Math.floor(k/4),task:'步骤 '+k,
      after:k<4?[]:['t'+(k-4)],member:'a'+(1+k%8),run:'plan'+i+'-'+k,status:'done'}))
    data.workflows.push({id:'plan'+i,anchor:'w:'+i,tasks,draft:[],state:'done',updated:i,goal:'订单 '+i})
  }
  const w=data.workflows[0]
  w.turns=data.callChains.map(c=>({source:c.key,phase:'p0'}))
  data.workControls.push({anchor:'u:35',mode:'halt'})
  return data
}

test('1,200 Q&A rounds with 4,800 assignments, eight workers and 150 historical plans keep replies on the right turn',()=>{
  const data=largeRoom()
  const qa=median('QA cold index',()=>progressIndex({...data,group:data.group.slice()},'qa'))
  assert.equal(qa.past.length,count+150)
  assert.equal(qa.past[0].answer.text,'完成 '+count)
  assert.equal(qa.past[count-1].answer.text,'完成 1')
  const plans=median('plan cold index',()=>progressIndex({...data,group:data.group.slice()},'plan'))
  assert.equal(plans.past.length,count+150)
  assert.ok(plans.past[0].workflow)
  const one=progressIndex(data,'qa'),two=progressIndex(data,'plan')
  assert.equal(median('QA policy changes',()=>progressIndex({...data,dispatchPolicy:{progress:'qa'}},'qa')),one)
  assert.equal(median('plan policy changes',()=>progressIndex({...data,dispatchPolicy:{progress:'plan'}},'plan')),two)
  for(let n=0;n<50;n++){
    assert.equal(progressIndex(data,'qa'),one)
    assert.equal(progressIndex(data,'plan'),two)
  }
  assert.equal(progressIndex(data,'overview').active.length,0)
  const w=data.workflows[0]
  const graph=planGraphs(w.tasks,w,id=>id,()=>undefined)
  assert.equal(graph.totals.length,6)
  assert.equal(graph.totals[0].totalRounds,count+1)
  assert.equal(graph.diagram('p0').filter(n=>!n.boundary).length,4)
  let visits=0
  Object.defineProperty(data.group[0],'kind',{get(){visits++;return undefined}})
  const timeline=()=>phaseTimeline(data,w,'p0',{round:1,tasks:w.tasks.slice(0,4)},[])
  const frames=median('1,200 linked rounds',timeline)
  assert.ok(visits<=12,'a render must not rescan the room per linked round')
  assert.equal(frames.length,count+1)
  for(let i=1;i<=count;i++){
    const frame=frames[count-i]
    assert.equal(frame.number,i+1)
    assert.equal(frame.stopped,i===35)
    assert.equal(frame.tasks.length,4)
    assert.equal(frame.tasks[1].task,'核验 r'+i+'-1')
    assert.equal(frame.replies.length,1)
    assert.equal(frame.replies[0].text,'完成 '+i)
  }
})

test('large snapshot polls preserve binding isolation and do not resend unaffected conversations',()=>{
  const data=largeRoom(),env={},first=roomSnapshot(env,data,{protocol:1})
  const poll=change=>roomSnapshot(env,change,{protocol:1,revision:first.revision})
  const same=median('unchanged snapshot',()=>poll(data))
  console.log('snapshot wire bytes',bytes(first),'unchanged',bytes(same))
  assert.equal(first.format,'full')
  assert.equal(same.format,'same')
  const changed={...data,group:data.group.slice()}
  changed.group[8000]={...changed.group[8000],deleted:true,text:''}
  const delta=poll(changed)
  assert.equal(delta.format,'delta')
  assert.deepEqual(JSON.parse(JSON.stringify(unpack(first,delta))),changed)
  assert.ok(bytes(delta)<bytes(first)/10)
  assert.equal(poll({...data,bindingId:'different'}).format,'full')
  const denied={...data,canPost:false}
  assert.equal(poll(denied),denied)
})

test('old requests and over-budget rooms remain full, layout transitions and stale revisions force a fresh base',()=>{
  const env={}
  const data={sessionId:'main',team:'team',bindingId:'binding',active:true,canPost:true,kind:'team',
    group:Array.from({length:16000},(_,n)=>({key:'u:'+n,text:'内容'+n}))}
  const full=roomSnapshot(env,data,{protocol:1})
  const large={...data,group:[...data.group,{key:'u:next'}]}
  const poll=(input,revision)=>roomSnapshot(env,input,{protocol:1,revision})
  assert.equal(roomSnapshot(env,large,{}),large)
  assert.equal(roomSnapshot(env,large,{protocol:2}),large)
  assert.equal(poll(large,'unknown').format,'full')
  const prior=poll(large,full.revision)
  assert.equal(prior.format,'full')
  assert.equal(poll(data,prior.revision).format,'full')
  const insert={...large,group:[{key:'u:older'},...large.group]}
  const change=poll(insert,prior.revision)
  assert.equal(change.format,'delta')
  assert.deepEqual(JSON.parse(JSON.stringify(unpack(prior,change))),insert)
  const tail={...large,group:[...large.group,{key:'u:newer'}]}
  const next=poll(tail,prior.revision)
  assert.deepEqual(JSON.parse(JSON.stringify(unpack(prior,next))),tail)
  const over={...data,group:Array(128001).fill({key:'u:test'})}
  assert.equal(poll(over,prior.revision),over)
})

test('linked frame projection preserves deleted, hidden and late evidence without duplicated replies',()=>{
  const data=largeRoom(),w=data.workflows[0]
  const byKey=new Map(data.group.map(m=>[m.key,m]))
  byKey.get('u:78').deleted=true
  byKey.get('a:77').deleted=true
  byKey.get('m:tr76-0').deleted=true
  data.group.push({key:'a:late',originKey:'u:76',replyTo:'u:76',time:500000,text:'迟到的第一条回复'},
    {key:'a:sub',replyTo:'u:76',time:500001,text:'迟到的第二条回复'})
  const frames=phaseTimeline(data,w,'p0',{round:1,tasks:[]},[])
  assert.equal(frames.find(f=>f.source==='u:78'),undefined)
  assert.equal(frames.find(f=>f.source==='u:77').replies.length,0)
  const visible=frames.find(f=>f.source==='u:76')
  assert.equal(visible.tasks[0].hidden,true)
  assert.equal(visible.tasks[0].task,'此消息已移除')
  assert.deepEqual(Array.from(visible.replies,m=>m.text),['完成 76','迟到的第一条回复','迟到的第二条回复'])
})
