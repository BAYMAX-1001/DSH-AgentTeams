import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

// Execute the production action picker and room projection with only the
// component host stubbed. A send acknowledgement is separate from "later".
const source=['frontend/chat/round-index.mjs','frontend/chat/reading.js','frontend/chat/contract.js',
  'plugin/inbox-model.js','frontend/composer/continue-plan.mjs','frontend/composer/approvals.js']
  .map(path=>readFileSync(new URL('../'+path,import.meta.url),'utf8').replace(/export \{.*\}/,'')).join('\n')
function mount(data){
  const sid=data.sessionId,view={data},streams=new Map([[sid,{view}]])
  const h=(type,props,...children)=>({type,props,children})
  const component=runInNewContext(source+';({DispatchApprovals,answered143,dispatchRequests,requestAction143,contract93,runIssue86})',{
    h,box:(className,...children)=>h('div',{className},...children),
    btn:(title,onClick,className)=>h('button',{title,onClick,className}),
    decisionButton146:(title,onClick,className)=>h('button',{title,onClick,className}),
    React:{useMemo:fn=>fn()},useState:initial=>[initial,()=>{}],useRef:current=>({current}),onLayout(){},fire(){},streams,
    currentRun:s=>s==='running',recoverableQuality:()=>false,failedExecution:()=>false
  })
  const render=(latest=view.data)=>{
    view.data=latest
    const rendered=component.DispatchApprovals({sid,data:latest})
    return rendered?.children?.find(child=>child?.type?.name==='DispatchDialog')||rendered
  }
  const ack=(item,snapshot=view.data)=>component.answered143(sid,snapshot,item)
  const select=item=>component.requestAction143(sid,view.data,{id:item.id})
  return {render,ack,select,...component}
}
const room=()=>({kind:'team',team:'t',bindingId:'b',sessionId:'s',canPost:true,members:[],projects:[],group:[],workflows:[]})
const prompt=(id,key=id)=>({mine:true,key:'u:'+id,text:'相同问题',replyKey144:key,
  intent:{source:'u:'+id,anchor:'u:'+id,state:'confirm',requiresConfirmation:true,updatedAt:1}})
const ask=(id,key=id)=>({run:id,thread:'t:'+id,status:'done',anchor:'u:q',
  execution:{leaderReview:{action:'ask',reason:'同一提问',replyKey144:key}}})
const reopen=node=>node?.children.find(n=>n?.props?.className?.includes('at143-reopen'))?.props

test('confirmed reply removes only its own reminder, while later can always be reopened',()=>{
  const d=room()
  d.group=[prompt('a'),prompt('b')]
  const f=mount(d),first=f.render().props
  assert.equal(first.count,2)
  first.later()
  const second=f.render().props
  assert.equal(second.item.clarify.key,'u:b')
  second.later()
  assert.equal(reopen(f.render()).title,'待你处理 · 2')
  reopen(f.render()).onClick()
  const opened=f.render().props
  assert.equal(opened.item.id,first.item.id)
  f.ack(opened.item)
  opened.later()
  const retry=reopen(f.render())
  assert.equal(retry.title,'待你处理 · 1')
  retry.onClick()
  const last=f.render().props
  assert.equal(last.item.id,second.item.id)
  f.ack(last.item)
  last.later()
  assert.equal(f.render(),null)
  // The next projection is authoritative, even after a native success.
  assert.equal(f.render(structuredClone(d)).props.count,2)
})

test('stale replies, replacement bindings and unversioned legacy prompts cannot acknowledge another question',()=>{
  const d=room()
  d.group=[prompt('a')]
  const f=mount(d),first=f.render().props.item
  const newer={...d,group:[prompt('a','new-key')]}
  f.render(newer)
  f.ack(first,d)
  assert.equal(f.render().props.item.clarify.replyKey144,'new-key')
  const rebound={...d,bindingId:'b2'}
  f.render(rebound)
  f.ack(first,d)
  assert.equal(f.render().props.item.id,first.id)
  const legacy=prompt('old')
  delete legacy.replyKey144
  const old=f.render({...d,group:[legacy]}).props
  f.ack(old.item)
  old.later()
  assert.equal(reopen(f.render()).title,'待你处理 · 1')
})

test('answered intent and scheduler stop asking without completing an unrelated approval or delivery',()=>{
  const d=room(),m=prompt('q')
  m.intent={...m.intent,state:'answered',requiresConfirmation:false}
  m.scheduler={state:'answered'}
  delete m.replyKey144
  d.group=[m]
  const f=mount(d),contract=f.contract93(d,m)
  assert.equal(contract.label,'已答复')
  assert.equal(contract.attention,false)
  assert.equal(contract.clarify,false)
  assert.equal(contract.cancel,false)
  assert.equal(f.render(),null)
  const live={...d,group:[{...m,delivery80:{version:'v',closed:false}}],
    projects:[{...ask('r'),status:'approval',waiting:{slot:'final-r'}}]}
  const current=f.render(live).props
  assert.equal(current.item.approval,true)
  assert.equal(current.items[1].delivery.anchor,'u:q')
  assert.equal(current.count,2)
  f.ack(current.item)
  assert.equal(f.render().props.count,2)
})

test('read-eligible Q&A stays explicitly accessible without inflating the pending count, and restore is actionable',()=>{
  const d=room()
  d.group=[{key:'u:q',mine:true,text:'问题',delivery80:{version:'v',readReply:'a:r',closed:false}}]
  d.inboxArchive={'u:q':{readReply:'a:r'}}
  const f=mount(d)
  assert.equal(f.render(),null)
  f.select(f.dispatchRequests(d)[0])
  const explicit=f.render().props
  assert.equal(explicit.item.delivery.anchor,'u:q')
  assert.equal(explicit.count,0)
  explicit.later()
  const two={...d,group:[...d.group,prompt('b')]}
  const pending=f.render(two).props
  assert.equal(pending.count,1)
  assert.equal(pending.item.clarify.key,'u:b')
  pending.later()
  assert.equal(reopen(f.render()).title,'待你处理 · 1')
  for(const mark of [{readReply:'a:r',restored:true},{readReply:'a:stale'}]){
    const restored={...d,inboxArchive:{'u:q':mark}}
    const shown=f.render(restored).children.find(child=>child?.props?.target)?.props
    assert.equal(f.dispatchRequests(restored).filter(i=>!i.silent).length,1)
    assert.equal(shown.target.kind,'delivery')
    assert.equal(shown.target.anchor,'u:q')
    shown.inspect()
    assert.equal(f.render().props.item.delivery.anchor,'u:q')
    f.requestAction143(d.sessionId,restored,null)
  }
})

test('parallel ask keys include linked workflows and prompts outside the current message window',()=>{
  const d=room()
  d.group=[prompt('q','a')]
  d.projects=[ask('a'),ask('b'),{...ask('c'),anchor:'u:older'},{...ask('stage'),workflow:'wf'}]
  d.workflows=[{id:'wf',anchor:'u:q',tasks:[{run:'stage'}],draft:[],snapshot:{state:'active',todos:[],done:0,total:1}}]
  const f=mount(d),dialog=f.render().props
  assert.deepEqual(Array.from(dialog.items,i=>i.askRun),['a','c'])
  assert.deepEqual(Array.from(dialog.item.questions,i=>i.askRun),['a','b','stage'])
  const hidden=dialog.items.find(i=>i.askRun==='c')
  assert.equal(hidden.clarify,undefined)
  f.select(dialog.item.questions[2])
  assert.equal(f.render().props.item.id,dialog.item.id)
  f.ack(dialog.item.questions[0])
  dialog.later()
  assert.equal(f.render().props.count,2)
  assert.equal(f.render().props.item.askRun,'b')
  const refreshed=structuredClone(d)
  refreshed.projects[0].execution.leaderReview={action:'ask',answered:true}
  refreshed.group[0].intent={...refreshed.group[0].intent,state:'answered',requiresConfirmation:false}
  delete refreshed.group[0].replyKey144
  const next=f.render(refreshed).props
  assert.deepEqual(Array.from(next.item.questions,q=>q.askRun),['b','stage'])
  f.ack(next.item)
  next.later()
  const remaining=f.render().props
  assert.equal(remaining.count,1)
  assert.equal(remaining.item.askRun,'c')
})

test('answered ask preserves unconfirmed receipts, failed runs, pauses and summary gaps',()=>{
  const d=room(),p=ask('r')
  p.execution.leaderReview={action:'ask',answered:true,reason:'旧追问'}
  d.projects=[p]
  const f=mount(d)
  assert.equal(f.render(),null)
  assert.equal(f.runIssue86(p),undefined)
  for(const change of [{receipt:{state:'unconfirmed'}},{receipt:{paused:true}},{status:'blocked'},
    {status:'interrupted'},{status:'failed'},{dispatchState:'failed'},{summaryGap:'缺少交付依据'}]){
    const changed={...p,...change}
    const node=f.render({...d,projects:[changed]}).props
    assert.equal(node.item.project.run,p.run)
    assert.equal(node.item.ask,undefined)
    assert.notEqual(f.runIssue86(changed),'旧追问')
  }
})

test('large active queue counts unique approvals and excludes answered or read-only records',t=>{
  const d=room(),size=2000
  d.inboxArchive={}
  d.group=[{mine:true,key:'u:q',text:'确认条件'}]
  for(let i=0;i<size;i++){
    const run='run-'+i,anchor='u:'+run,slot='final-'+run
    d.projects.push({...ask(run),anchor,status:'approval',workflow:run,waiting:{slot}})
    d.workflows.push({id:run,anchor,tasks:[{run}],draft:[],snapshot:{
      state:'pending',todos:[{kind:'approval',run,slot,reason:'等待审批'}],done:0,total:1}})
    d.projects.push({...ask('ask-'+i),anchor:'u:ask-'+i},{...ask('answered-'+i),execution:{leaderReview:{action:'ask',answered:true}}})
    const key='u:read-'+i,readReply='a:'+i
    d.group.push({key,mine:true,text:'只读问答',delivery80:{version:'v',readReply,closed:false}})
    d.inboxArchive[key]={readReply}
  }
  const f=mount(d),start=performance.now()
  const first=f.render().props
  assert.equal(first.count,2*size)
  assert.equal(first.items.filter(i=>i.approval).length,size)
  assert.equal(first.items.filter(i=>i.ask).length,size)
  for(const item of first.items)if(item.ask)f.ack(item)
  const after=f.render().props
  assert.equal(after.count,size)
  assert.ok(after.items.every(i=>i.approval))
  t.diagnostic(`${d.projects.length} branches + ${d.workflows.length} plans + ${size} read-only replies, two projections in ${(performance.now()-start).toFixed(1)} ms (no browser paint)`)
})

test('same plan groups different source questions but leaves approvals and other plans independent',()=>{
  const d=room()
  d.group=[prompt('x'),prompt('y'),prompt('z')]
  d.projects=[{...ask('a'),anchor:'u:x',workflow:'plan'},{...ask('b'),anchor:'u:y',workflow:'plan'},
    {...ask('c'),anchor:'u:z',workflow:'other'},{...ask('slot'),status:'approval',waiting:{slot:'slot'}}]
  for(const [id,anchor,runs] of [['plan','u:x',['a','b']],['other','u:z',['c']]])
    d.workflows.push({id,anchor,tasks:runs.map(run=>({run})),draft:[],snapshot:{state:'active',todos:[],done:0,total:1}})
  const f=mount(d),items=f.render().props.items
  assert.equal(items[0].approval,true)
  assert.deepEqual(Array.from(items[1].questions,q=>q.askRun||q.clarify.replyKey144),['a','b','x','y'])
  assert.deepEqual(Array.from(items[2].questions,q=>q.askRun||q.clarify.replyKey144),['c','z'])
  assert.equal(items.length,3)
  f.ack(items[1])
  assert.deepEqual(Array.from(f.render().props.items,q=>q.askRun||q.clarify?.key||q.project.run),['slot','c'])
})

test('very large batches respect the 256-tag limit without dropping or double-counting a reply',()=>{
  const d=room()
  d.projects=Array.from({length:513},(_,i)=>ask('q'+i))
  const f=mount(d),first=f.render().props
  assert.deepEqual(Array.from(first.items,item=>item.questions?.length||1),[256,256,1])
  assert.equal(new Set(first.items.flatMap(item=>item.questions||[item]).map(q=>q.askRun)).size,513)
  f.ack(first.item)
  assert.deepEqual(Array.from(f.render().props.items,item=>item.questions?.length||1),[256,1])
})
