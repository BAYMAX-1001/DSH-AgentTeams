import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {roundExcerpt37,teamRounds37} from '../frontend/chat/round-index.mjs'
import {attachTaskSnapshots} from '../plugin/task-snapshot.js'

const source=['workflow/layout','workflow/rounds','workflow/dispatch','workflow/call-tree',
  'workflow/message-links','chat/jump','workflow/graph','panel/leader-inbox']
  .map(name=>readFileSync(new URL('../frontend/'+name+'.js',import.meta.url),'utf8')
    .split('function flowMessageTargets(')[0]).join('\n')
const h=(type,props,...children)=>({type,props:props||{},children})
const box=(className,...c)=>h('div',{className},...c)
const flat=n=>Array.isArray(n)?n.flatMap(flat):n?.type?[n,...flat(n.children)]:[]
const noop=()=>{}
function ui(data){
  const calls=[],state=[]
  let hook
  const app=runInNewContext(source+';({CallTree,progressIndex,planGraphs,locatePlanNode144})',{
    React:{useMemo:fn=>fn()},TeamButton146:'button',teamRounds37,roundExcerpt37,h,box,span:box,btn:(label,onClick,className)=>h('button',{className,onClick},label),
    glyph:noop,SelfAvatar:noop,WorkflowPanel:noop,sectionHeading:noop,stamp:String,format:String,tick:String,statusName:String,
    useState(initial){
      const i=hook++
      if(!(i in state))state[i]=typeof initial==='function'?initial():initial
      return [state[i],v=>{state[i]=typeof v==='function'?v(state[i]):v}]
    },
    useEffect:noop,useRef:current=>({current}),currentRun:s=>['running','approval','recovering'].includes(s),
    requestAction143:(sid,data,target)=>calls.push(structuredClone(target)),
    dispatchRequests:room=>room.workflows.map(plan=>({id:'turn-'+plan.id,plan})),
    latest:()=>data,scope43:(sid,d)=>d.bindingId,ctx:{sessions:{binding:()=>true}},right:null,
    locate43:(sid,room,key,keep)=>calls.push([key,keep])
  })
  const render=overviewOnly=>{
    hook=0
    const nodes=flat(app.CallTree({data,open:true,sid:'s',overviewOnly}))
    return {nodes,by:name=>nodes.filter(n=>n.props.className?.split(' ').includes(name))}
  }
  return {...app,render,calls}
}
function room(){
  const data={sessionId:'s',bindingId:'room',members:[{id:'dev',name:'甲'}],canPost:true,groupDelegate:true,
    group:[],projects:[],workflows:[]}
  for(const [id,status] of [['review','done'],['current','running']]){
    const anchor='u:'+id,run='job-'+id
    data.group.push({key:anchor,kind:'user',text:id,time:data.group.length+1})
    const task={id:'node',phase:'A',member:'dev',run,status,thread:'thread',after:[],task:'清点'}
    data.projects.push({...task,node:task.id,anchor,workflow:id})
    data.workflows.push({id,anchor,goal:id,draft:[],tasks:[task],state:status==='done'?'done':'active',
      focus:{following:true,ready:status==='done',phase:'A'}})
  }
  data.workflows[1].tasks.push({id:'next',phase:'B',member:'dev',task:'整理',after:['node'],status:'pending'})
  attachTaskSnapshots(data)
  return data
}

test('pending handoff stays live and the read-only sidebar sends each action to its own plan',()=>{
  const data=room(),app=ui(data),[review]=data.workflows
  const tree=app.render(false)
  assert.equal(tree.by('at19-plan-summary').length,2)
  assert.equal(tree.by('at19-adjust').length,1)
  assert.equal(tree.by('at19-main').length,1)
  assert.ok(tree.nodes.filter(n=>n.props.graphOnly).every(n=>!n.props.manage))
  assert.ok(!tree.nodes.some(n=>['textarea','form','input','select'].includes(n.type)))
  tree.by('at19-main')[0].props.onClick()
  tree.by('at19-adjust')[0].props.onClick()
  assert.deepEqual(app.calls,[{id:'turn-review'},{workflow:'current',adjust:true}])
  const home=app.render(true)
  assert.equal(home.by('at19-plan-summary').length,1)
  assert.equal(home.by('at19-adjust').length+home.by('at19-main').length,0)
  const graph=app.planGraphs(review.tasks,review,String,noop)
  assert.equal(graph.live.displayState[1],'待验收')
  assert.equal(graph.diagram('A').at(-1).displayState[1],'待验收')
  const done=app.planGraphs(review.tasks,{...review,snapshot:{state:'done',phase:'A'}},String,noop)
  assert.equal(done.live.current,false)
  assert.equal(app.planGraphs([],undefined,String,noop).totals.length,0)
})

test('overview skips 10k prompts while mixed history reuses one index and mounts only the requested page',()=>{
  const data=room(),app=ui(data)
  let reads=0
  for(let i=0;i<10000;i++){
    const key='u:'+i
    data.group.push({key,kind:'user',time:i+3,get text(){reads++;return '问'+i}},
      {key:'a:'+i,replyTo:key,text:'答'+i,time:i+3})
    if(i<98)data.workflows.push({id:'old'+i,anchor:key,draft:[],tasks:[],state:'done',snapshot:{state:'done'}})
  }
  const home=app.progressIndex(data,'overview')
  assert.equal(home.active.length,1)
  assert.equal(reads,0)
  const full=app.progressIndex(data)
  assert.equal(full.past.length,10000)
  assert.equal(full.byPlan.get('old0').created,3)
  assert.equal(full.positions.get(full.byPlan.get('old0')),9999)
  const scanned=reads
  assert.ok(scanned>=10000)
  for(let i=0;i<1000;i++){
    const d={...data,dispatchPolicy:{progress:i%2?'qa':'plan'}}
    assert.ok(app.progressIndex(d)===full&&app.progressIndex(d,'overview')===home)
  }
  assert.equal(reads,scanned)
  const tree=app.render(false)
  assert.equal(tree.by('at19-chain').length,2)
  tree.by('at19-history')[0].props.onClick()
  const first=app.render(false)
  assert.equal(first.by('at19-chain').length,22)
  assert.equal(first.by('at19-chain')[2].props.key,'u:9999')
  first.by('at19-next')[0].props.onClick()
  const second=app.render(false)
  assert.equal(second.by('at19-chain')[2].props.key,'u:9979')
  second.by('at19-history')[0].props.onClick()
  assert.equal(app.render(false).by('at19-chain').length,2)
})

test('execution-node clicks keep the sidebar and resolve only the live run, thread and binding',()=>{
  const data=room(),p=data.projects[0],app=ui(data)
  const flow={sid:'s',data,brief:true,anchor:p.anchor,workflow:p.workflow}
  const task=data.workflows[0].tasks[0]
  const item={run:p.run,thread:p.thread,anchor:p.anchor}
  data.group.push({...item,key:'m:1',kind:'user'}, {...item,key:'m:2',kind:'reply',agent:p.member},
    {...item,key:'m:3',kind:'reply',agent:'other'}, {...item,key:'m:4',kind:'reply',agent:p.member,deleted:true})
  assert.ok(app.locatePlanNode144(flow,task))
  assert.ok(app.locatePlanNode144(flow,{id:'A'}))
  assert.equal(app.locatePlanNode144(flow,{id:'Z'}),false)
  for(const extra of [{hidden:true},{boundary:true},{thread:'other'},{id:'other'},{run:'gone'}])
    assert.equal(app.locatePlanNode144(flow,{...task,...extra}),false)
  for(const extra of [{anchor:'u:other'},{brief:false},{workflow:'other'},{data:{bindingId:'old'}}])
    assert.equal(app.locatePlanNode144({...flow,...extra},task),false)
  assert.deepEqual(app.calls,[['m:2',true],['u:review',true]])
})
