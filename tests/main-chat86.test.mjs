import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const read=part=>readFileSync(new URL('../frontend/'+part,import.meta.url),'utf8').replace(/export \{.*\}/,'')
const h=(type,props,...children)=>({type,props:props||{},children})
const all=n=>Array.isArray(n)?n.flatMap(all):n?.type?[n,...all(n.children)]:[]
const by=(view,name)=>all(view).filter(n=>n.props.className?.split(' ').includes(name))
const label=n=>Array.isArray(n)?n.map(label).join(''):n?.type?label(n.children):typeof n==='string'?n:''
const noop=()=>{}
function room(){
  const projects=['one','two','other'].map((run,i)=>({run,anchor:i===2?'u:b':'u:a',thread:'t'+run,
    kind:'group',sender:'L',member:'M',name:'同一人',status:'running',dispatchState:'pending',
    receipt:{accepted:true,state:'accepted',label:'已接单'},execution:{task:'任务 '+run}}))
  const group=['u:a','u:b'].map(key=>({key,text:'相同问题',mine:true}))
  for(const {run,anchor,thread} of projects)group.push({key:'d:'+run,run,anchor,thread,kind:'user',text:'委派 '+run})
  group.push({key:'a:ack',agent:'L',originKey:'u:a',text:'已安排检查'})
  return {sessionId:'s',team:'t',bindingId:'b',leader:'L',projects,group,members:[{id:'L',name:'主编'},{id:'M',name:'同一人'}]}
}
function deliver(d,i,time){
  const p=d.projects[i]
  p.status='done'
  Object.assign(p.receipt,{state:'done',replySeq:i})
  const m={key:'m:'+i,kind:'reply',run:p.run,thread:p.thread,anchor:p.anchor,agent:p.member,name:p.name,text:'交付 '+i,time}
  d.group.push(m)
  return m
}
function fixture(storage=new Map()){
  const calls=[],display={folds:new Map()}
  const ref={current:null}
  let alerts=[]
  const code=['chat/round-index.mjs','chat/group-feed.js','chat/delegation.js','chat/task-card.js','chat/rows.js','chat/unread.js','chat/receipts.js']
    .map(read).join('\n')
  const f=runInNewContext(code+';({teamRounds37,GroupFeed,Delegation58,TaskBody78,parallel86,GroupReceipt,LateResults58})',{
    h,React:{Fragment:'fragment'},useState:v=>Array.isArray(v)?[alerts,next=>alerts=next]:[v,noop],useRef:()=>ref,
    useEffect:fn=>fn(),scope43:()=>true,localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
    box:(className,...parts)=>h('div',{className},...parts),span:(className,...parts)=>h('span',{className},...parts),
    btn:(text,onClick,className)=>h('button',{className,onClick},text),flowIndex75:()=>({byRun:new Map()}),
    useDisplay43:()=>display,change43:(sid,data,patch)=>Object.assign(display,patch),noteStatus:{},
    dutyOf:noop,runBars:noop,face:noop,tick:noop,glyph:noop,format:noop,statusName:String,deliveryEntries:m=>m.deliveries||[],
    GroupMenu:'menu',DeliveryFiles:'files',WorkControls:'controls',DeliveryClose80:'close',MarkdownText:null,
    locate43:(sid,data,key)=>calls.push(key),openRun:(sid,p)=>calls.push(p.run),Append62:'append'
  })
  const render=(data,only)=>{
    const sid='s',index=f.teamRounds37(data),round=index.rounds.get('u:a')
    const feed=f.GroupFeed({sid,data,anchor:round.anchor})
    const card=feed.type(feed.props)
    const body=f.TaskBody78(all(card).find(n=>n.type===f.TaskBody78).props)
    const receipts=['u:a','u:b'].map(anchor=>f.GroupReceipt({sid,data,anchor}))
    return {card,body,receipts,parallel:f.parallel86(sid,data,index,only)}
  }
  const unread=data=>{
    const props={sid:'s',data,index:f.teamRounds37(data)}
    f.LateResults58(props)
    return f.LateResults58(props)
  }
  return {render,display,calls,unread}
}

test('ordinary delegation keeps progress and concurrent runs visible and toggles only its own trail',()=>{
  const d=room(),f=fixture(),before=structuredClone(d)
  const {card,body,parallel,receipts}=f.render(d)
  assert.match(label(card),/已安排检查/)
  assert.doesNotMatch(label(card),/委派 one/)
  assert.equal(by(body,'at78-meter').length,1)
  assert.match(label(by(body,'at78-stage')),/执行与交付/)
  assert.deepEqual(by(body,'at86-run').map(n=>n.props['data-at86-run']),['one','two'])
  assert.match(label(parallel),/第 1 次 · 相同问题.*第 2 次 · 相同问题/)
  by(receipts[1],'at86-topic')[0].props.onClick()
  by(receipts[0],'at86-topic')[0].props.onClick()
  assert.deepEqual(f.calls,['u:b','u:a'])
  assert.equal(by(card,'at61-toggle').length,0)
  by(body,'at78-person')[0].props.onClick()
  const open=f.render(d)
  assert.equal(by(open.body,'at78-stage').length,4)
  assert.match(label(open.body),/委派 one/)
  assert.doesNotMatch(label(open.body),/委派 two/)
  assert.equal(f.display.folds.has('u:b'),false)
  by(open.body,'at78-person')[0].props.onClick()
  assert.equal(by(f.render(d).body,'at58-events').length,0)
  assert.deepEqual(d,before)
})

test('older summaries cannot complete a pending sibling or hide an unsummarized delivery',()=>{
  const d=room(),f=fixture()
  const m=deliver(d,1,5)
  d.projects[1].dispatchState='done'
  d.group.push({key:'a:final',agent:'L',replyTo:'u:a',replySources:[m.key],time:7,text:'原位置汇总'})
  deliver(d,0,10)
  const {card}=f.render(d)
  assert.match(label(card),/等待负责人汇总/)
  assert.doesNotMatch(label(card),/原位置汇总|交付 1/)
  const {body}=f.render(d)
  assert.equal(by(body,'at86-delivery')[0].props['data-at86-result'],'m:0')
  by(body,'at78-person')[0].props.onClick()
  assert.match(label(f.render(d).body),/交付 0/)
  by(f.render(d).body,'at78-person')[0].props.onClick()
  for(const patch of [{deleted:true},{thread:'ttwo'},{agent:'L'},{anchor:'u:b'}]){
    const next=structuredClone(d)
    Object.assign(next.group.at(-1),patch)
    assert.equal(by(f.render(next).body,'at86-delivery').length,0)
  }
})

test('parallel approval and late delivery persist independently, including after reload',()=>{
  const d=room(),storage=new Map(),f=fixture(storage)
  assert.equal(f.unread(d),null)
  const next=structuredClone(d)
  next.projects[1].status='approval'
  deliver(next,0,7)
  const {card}=f.render(next)
  by(card,'at86-issue')[0].props.onClick()
  assert.deepEqual(f.calls,['two'])
  assert.equal(by(f.unread(next),'at62-notice').length,2)
  assert.doesNotMatch([...storage.values()].join(''),/相同问题|同一人|交付 0/)
  const restored=fixture(storage)
  const notices=by(restored.unread(next),'at62-notice')
  assert.match(label(notices[0]),/待审批/)
  by(notices[0],'at9-link')[0].props.onClick()
  const remaining=by(restored.unread(next),'at62-notice')
  assert.equal(remaining.length,1)
  by(remaining[0],'at9-link')[0].props.onClick()
  assert.deepEqual(restored.calls,['two','m:0'])
  assert.equal(fixture(storage).unread(next),null)
})

test('folding preserves supplements, member files, and an actionable failed summary',()=>{
  const d=room(),f=fixture()
  const m=deliver(d,0,9)
  m.media=[{name:'报告.md'}]
  d.projects[0].dispatchState='failed'
  d.group.push({...m,key:'n:one',kind:'intervention',mine:true,text:'保留原件'})
  const {card}=f.render(d)
  assert.match(label(card),/保留原件/)
  assert.match(label(by(card,'at86-issue')),/汇总失败/)
  by(f.render(d).body,'at78-person')[0].props.onClick()
  assert.deepEqual(all(f.render(d).body).filter(n=>n.type==='files'&&n.props.item.media).map(n=>n.props.item.key),['m:0'])
})
