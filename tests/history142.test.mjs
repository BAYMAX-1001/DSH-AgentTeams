import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {teamRounds37,roundExcerpt37} from '../frontend/chat/round-index.mjs'
import {sampleUi115,timings115} from '../frontend/manager/timings.mjs'

const source=['chat/reading','workflow/message-links','chat/receipts','chat/jump','chat/message-visibility','chat/rows']
  .map(name=>readFileSync(new URL('../frontend/'+name+'.js',import.meta.url),'utf8')).join('\n')
const sid='room',noop=()=>{}
const h=(type,props,...children)=>({type,props,children})
const flat=el=>el?.type?[el,...el.children.flat(Infinity).flatMap(flat)]:[]

// Advance the DSH cursor, the DOM commit and the next frame separately.
function history(count=3){
  const data={sessionId:sid,team:'team',bindingId:'binding',kind:'team',canPost:true,members:[],projects:[],
    group:Array.from({length:count},(_,i)=>({key:'u:'+i,mine:true,hostSeq:i*10,text:'历史消息 '+i}))}
  const stream={view:{data}},reads=[],scrolled=[],frames=[],timers=new Map(),rows=[],samples=[]
  let start=10000,mutate,now=0,serial=0,scans=0,measured=0
  const binding={sessionId:sid,eventSource:{getSnapshot:()=>({entries:[{event:{seq:start}}]})},session:{
    getSnapshot:()=>({openState:'open',hasMore:true,loadingOlder:reads.some(r=>!r.done)}),
    loadThrough:seq=>{
      const read={...Promise.withResolvers(),seq}
      reads.push(read)
      return read.promise
    }
  }}
  const host={isConnected:true,dataset:{conversationSession:sid},scrollTop:150,scrollHeight:650,clientHeight:400,
    querySelector:()=>null,querySelectorAll:sel=>{scans++;return sel==='[data-group-message]'?rows.map(r=>r.slot):rows},
    getBoundingClientRect:()=>({top:0,left:0,width:400,height:400,bottom:400}),
    ownerDocument:{defaultView:{getComputedStyle:()=>({overflowY:'auto'})},elementsFromPoint:()=>rows.slice(-1)}}
  function row(id,hidden=false){
    const attrs=new Set()
    const r={dataset:{chatFlowKind:'user',chatTurn:String(id)},closest:sel=>sel==='[data-chat-flow-kind]'?r:host,
      setAttribute:k=>attrs.add(k),removeAttribute:k=>attrs.delete(k),hasAttribute:k=>attrs.has(k),attrs,
      querySelector:sel=>sel.includes('.at18-native')?r.slot:null,querySelectorAll:()=>[r.slot]}
    r.slot={dataset:{groupMessage:'u:'+id},classList:{contains:()=>false},closest:r.closest,
      getBoundingClientRect:()=>{measured++;return {top:20,bottom:40,height:!hidden&&!attrs.has('data-at43c-skip')?20:0}},
      scrollIntoView:()=>{now+=2;scrolled.push(r.slot.dataset.groupMessage)},setAttribute:noop,removeAttribute:noop}
    rows.push(r)
    return r
  }
  const ui=runInNewContext(source+';({display43,filter43,jump43,GroupRows,watchFilter43,findMessage75,historyReads142})',{
    teamRounds37,roundExcerpt37,ctx:{sessions:{binding:()=>binding}},streams:new Map([[sid,stream]]),
    latest:()=>stream.view.data,right:null,fire:noop,performance:{now:()=>now},
    timer115:()=>sample=>samples.push(sample),requestAnimationFrame:fn=>frames.push(fn),cancelAnimationFrame:noop,
    setTimeout:(fn,ms)=>{timers.set(++serial,{ms,fn});return serial},clearTimeout:id=>timers.delete(id),
    MutationObserver:class{constructor(fn){mutate=()=>fn([{type:'attributes'}])}observe(){}disconnect(){mutate=null}},
    parts:{},useEffect:noop,onLayout:noop,useSeats:()=>({}),useState:x=>[x,noop],h,React:{Fragment:'fragment'},
    btn:(text,onClick,className)=>h('button',{onClick,className},text),span:(className,text)=>h('span',{className},text),
    FlowRecord75:'record',stepReminder:noop,standaloneStages101:noop,LateResults58:'late',LeaderRows55:'leader',runIssue86:noop
  })
  const view=()=>ui.display43(sid,stream.view.data)
  const frame=()=>{now+=16;for(const fn of frames.splice(0))fn()}
  const choose=id=>{
    const d=stream.view.data
    view().flowHost=host
    ui.filter43(sid,d,'u:'+id)
    const stop=ui.jump43(host,sid,d,view().jump)
    frame()
    return stop
  }
  const complete=async (i,steps=4)=>{
    const read=reads[i]
    now+=650;start=read.seq;read.done=true;read.resolve()
    await new Promise(resolve=>setImmediate(resolve))
    for(let n=0;n<steps;n++)frame()
  }
  return {frame,ui,data,host,binding,stream,view,row,choose,complete,timers,scrolled,samples,
    loads:()=>reads.map(r=>r.seq),counts:()=>({scans,measured}),commit:()=>mutate(),render:()=>flat(ui.GroupRows({sid,data,root:{}}))}
}

test('huge histories open exact records without unbounded native loads and never claim a native landing',()=>{
  const f=history(10000)
  f.choose(1)
  assert.equal(f.view().flowPreview.key,'u:1')
  assert.equal(f.view().flowPreview.filter,'u:1')
  assert.equal(f.view().flowPreview.windowed,true)
  assert.equal(f.view().only,null)
  f.choose(5)
  assert.equal(f.view().flowPreview.key,'u:5')
  assert.equal(f.view().flowBack.only,undefined)
  assert.equal(f.view().jump.pending,false)
  assert.deepEqual(f.loads(),[])
  assert.deepEqual(f.scrolled,[])
  assert.ok(f.samples.every(s=>s.fallback&&!s.paged))
  f.row(6)
  f.choose(6)
  assert.deepEqual(f.scrolled,['u:6'])
  assert.equal(f.view().flowPreview,null)
  f.choose(950)
  assert.deepEqual(f.loads(),[9500])
})

test('large native jumps restore full layout before landing, on cancellation and on missing rows',async()=>{
  for(const mode of ['land','cancel','missing']){
    const f=history(1000),attrs=new Set()
    f.host.setAttribute=key=>attrs.add(key)
    f.host.removeAttribute=key=>attrs.delete(key)
    const stop=f.choose(941)
    assert.ok(attrs.has('data-at142-loading'))
    if(mode==='cancel')stop()
    if(mode==='land')f.row(941)
    await f.complete(0)
    if(mode==='missing')for(let i=0;i<12;i++){
      for(const [k,timer] of f.timers)if(timer.ms===55){f.timers.delete(k);timer.fn();break}
    }
    assert.equal(attrs.size,0,mode)
    assert.deepEqual(f.scrolled,mode==='land'?['u:941']:[])
    if(mode==='land')assert.equal(f.samples[0].fallback,false)
    if(mode==='missing')assert.equal(f.samples[0].fallback,true)
  }
})

test('142 identical and covered requests share one host read and only the latest selection scrolls',async()=>{
  const f=history()
  f.view().folds.set('u:0',true)
  f.choose(0)()
  f.choose(0)()
  f.choose(1)
  assert.deepEqual(f.loads(),[0])
  assert.equal(f.view().folds.get('u:0'),true)
  assert.equal(f.view().only,null)
  f.row(0);f.row(1)
  await f.complete(0)
  assert.deepEqual(f.scrolled,['u:1'])
  assert.equal(f.view().only,'u:1')
  assert.equal(f.samples.length,1)
  assert.ok(f.samples[0].paged&&f.samples[0].loadMs===650&&f.samples[0].restoreMs===50)
})

test('142 a deeper superseding request waits for the shared page and asks only for the final cursor',async()=>{
  const f=history()
  f.choose(2);f.choose(0);f.choose(1)
  assert.deepEqual(f.loads(),[20])
  f.row(2)
  await f.complete(0)
  assert.deepEqual(f.loads(),[20,10])
  assert.deepEqual(f.scrolled,[])
  f.row(1)
  await f.complete(1)
  assert.deepEqual(f.scrolled,['u:1'])
  assert.equal(f.samples.length,1)
})

test('cancelled jumps immediately leave the shared read even while DSH is still loading the same page',async()=>{
  const f=history()
  for(let i=0;i<1024;i++){
    const stop=f.choose(i%3)
    const read=f.ui.historyReads142.get(f.view())
    assert.equal(read.listeners.size,1)
    stop();stop()
    assert.equal(read.listeners.size,0)
    assert.equal(f.timers.size,0)
  }
  assert.deepEqual(f.loads(),[0])
  f.choose(2)
  f.row(2)
  await f.complete(0)
  assert.deepEqual(f.scrolled,['u:2'])
  assert.equal(f.samples.length,1)
})

test('failed observer setup leaves neither a row cache nor an active listener on the detached host',()=>{
  let active=0,late
  class MutationObserver{
    constructor(fn){late=fn}
    observe(){active++}
    disconnect(){active--}
  }
  const watch=runInNewContext(source+';({watchFilter43,flowSlots142})',{MutationObserver})
  const host={ownerDocument:{defaultView:{IntersectionObserver:class{
    constructor(){throw Error('host closing')}
  }},hasFocus:noop,elementFromPoint:noop}}
  assert.throws(()=>watch.watchFilter43(host,sid,{},null,null),/host closing/)
  assert.equal(watch.flowSlots142.has(host),false)
  assert.equal(active,0)
  late([{type:'attributes'}])
})

test('142 replacing the binding isolates the new read from late results',async()=>{
  const f=history()
  f.choose(1)
  f.stream.view.data={...f.data,bindingId:'other'}
  // A new binding can report an idle host before the old promise settles.
  f.binding.session.getSnapshot=()=>({openState:'open',hasMore:true})
  f.choose(2)
  assert.deepEqual(f.loads(),[10,20])
  f.row(1);f.row(2)
  await f.complete(0)
  assert.deepEqual(f.scrolled,[])
  await f.complete(1)
  assert.deepEqual(f.scrolled,['u:2'])
  assert.equal(f.samples.length,1)
})

test('142 a late load from a replaced DSH session handle cannot filter or focus',async()=>{
  const f=history()
  f.choose(1)
  f.binding.session={...f.binding.session}
  f.row(1)
  await f.complete(0)
  assert.equal(f.view().only,null)
  assert.deepEqual(f.scrolled,[])
  assert.deepEqual(f.samples,[])
})

test('142 slow mounts show saved excerpts after 300ms, cancellation restores the filter and fold',()=>{
  const f=history()
  f.binding.session.getSnapshot=()=>({openState:'open',hasMore:false})
  f.view().only='u:1';f.view().folds.set('u:0',true)
  f.choose(0)
  assert.equal(f.view().flowPreview,null)
  const status=[...f.timers.values()].find(t=>t.ms===300)
  assert.ok(status)
  status.fn()
  const dom=f.render()
  assert.ok(dom.some(el=>el.type==='span'&&el.children[0]?.includes('历史消息 0')))
  dom.find(el=>el.type==='button'&&el.children[0]==='取消定位').props.onClick()
  assert.equal(f.view().only,'u:1')
  assert.equal(f.view().folds.get('u:0'),true)
  f.row(0)
  for(const {fn} of f.timers.values())fn()
  assert.deepEqual(f.scrolled,[])
  assert.deepEqual(f.samples,[])
})

test('142 key index and filter ownership survive 30 warm selections and refresh for recycled rows',()=>{
  const f=history(1001)
  f.row(0,true)
  const first=f.row(0)
  for(let i=1;i<1000;i++)f.row(i)
  const stop=f.ui.watchFilter43(f.host,sid,f.data,null,null)
  for(let i=0;i<30;i++){
    stop.update(f.data,null,null)
    f.choose(i)()
    stop.update(f.data,'u:'+i,null)
    assert.equal(first.attrs.has('data-at43c-skip'),i!==0)
  }
  assert.equal(f.scrolled.length,30)
  assert.deepEqual(f.loads(),[])
  assert.equal(f.counts().scans,2)
  assert.ok(f.counts().measured<150)
  first.slot.dataset.groupMessage='u:1000'
  f.commit()
  stop.update(f.data,'u:1000',null)
  assert.equal(f.ui.findMessage75(f.host,'u:1000'),first.slot)
  assert.equal(f.ui.findMessage75(f.host,'u:0'),undefined)
  stop()
})

test('144 warm filters measure only their own prompt and restore masks on hidden, recycled or missing rows',()=>{
  const f=history(5),a=f.row(0),b=f.row(1),hidden=f.row(2,true)
  const rows=[a,b,hidden],mask='data-at43c-skip'
  f.view().flowHost=f.host
  const watch=f.ui.watchFilter43(f.host,sid,f.data,'u:0',null)
  const state=()=>rows.map(r=>r.attrs.has(mask))
  assert.deepEqual(state(),[false,true,true])
  const probe=(key,owner)=>f.ui.findMessage75(f.host,key,false,owner)
  assert.equal(probe('u:1','u:2'),undefined)
  assert.equal(probe('u:2','u:2'),undefined)
  assert.equal(probe('u:4','u:4'),undefined)
  assert.equal(probe('u:1','u:1'),b.slot)
  assert.deepEqual(state(),[false,true,true])
  f.ui.filter43(sid,f.data,'u:1')
  assert.equal(f.view().only,'u:1')
  watch.update(f.data,f.view().only,null)
  assert.deepEqual(state(),[true,false,true])
  a.slot.dataset.groupMessage='u:3'
  f.commit()
  assert.equal(probe('u:0','u:0'),undefined)
  assert.equal(probe('u:3','u:3'),a.slot)
  watch.update(f.data,'u:3',null)
  assert.deepEqual(state(),[false,true,true])
  watch.update(f.data,null,null)
  assert.deepEqual(state(),[false,false,false])
  watch.update(f.data,'u:1',null)
  watch()
  assert.deepEqual(state(),[false,false,false])
})

test('10,000 loaded turns keep a single progress subscription across 300 changes of question',()=>{
  const source=readFileSync(new URL('../frontend/chat/leader-progress.js',import.meta.url),'utf8')
  let snapshots=0,scans=0,subscriptions=0,cleanup,deps,lines
  const entries=[],seats=[]
  const host={dataset:{conversationSession:sid},querySelectorAll:()=>{scans++;return seats}}
  const event=(type,data)=>entries.push({event:{type,time:entries.length+1,data}})
  const turn=(n,anchor,notice=false)=>{
    const id=String(anchor),key='u:'+id
    const row={dataset:{chatTurn:String(n)}}
    const dataset=notice?{at43cAnchor:key}:{groupMessage:key}
    seats.push({dataset,closest:q=>q.includes('content')?host:row})
    event('turn/start',{turn:n})
    event('user/message',{id,source:notice?{kind:'agentteams-group-result',form:'notice',anchor:key}:{kind:'user'}})
    event('turn/end',{turn:n,reason:{kind:'completed'}})
  }
  for(let i=0;i<10000;i++)turn(i,i)
  turn(10000,1,true)
  const eventSource={getSnapshot:()=>{snapshots++;return {revision:1,entries}},
    subscribe:()=>{subscriptions++;return ()=>subscriptions--}}
  const binding={eventSource}
  const render=runInNewContext(source+';LeaderRows55',{
    ctx:{sessions:{binding:()=>binding}},pendingActions55:null,MutationObserver:class{observe(){}disconnect(){}},
    useState:()=>[lines,next=>{lines=next}],h:(_,p)=>p,createPortal:(content,seat)=>({content,seat}),
    onLayout:(setup,next)=>{
      if(deps&&next.every((value,i)=>value===deps[i]))return
      deps=next
      cleanup?.();cleanup=setup()
    }
  })
  const props={sid,root:{current:{closest:()=>host}},data:{group:[]}}
  render(props)
  for(let i=0;i<300;i++){
    const id=i*97%10000,rows=render({...props,only:'u:'+id})
    assert.equal(rows.length,1)
    assert.equal(rows[0].content.item.turn,id)
    assert.equal(rows[0].seat.dataset.chatTurn,String(id))
  }
  assert.deepEqual(Array.from(render({...props,only:'u:1'}),r=>r.content.item.turn),[1,10000])
  assert.equal(render(props).length,0)
  assert.equal(snapshots,1)
  assert.equal(scans,1)
  assert.equal(subscriptions,1)
  cleanup()
  assert.equal(subscriptions,0)
})

test('a late native slot registration after refresh still installs the collaboration observer',()=>{
  const data={sessionId:sid,kind:'team',team:'t',bindingId:'b',canPost:true,members:[],projects:[],group:[]}
  const view={folds:new Map()},host={dataset:{conversationSession:sid}}
  let attached=0
  const stop=()=>{}
  stop.update=noop
  const render=runInNewContext(readFileSync(new URL('../frontend/chat/rows.js',import.meta.url),'utf8')+';GroupRows',{
    ctx:{},parts:{user:false,assistant:false},useState:x=>[x,noop],useSeats:()=>({}),useDisplay43:()=>view,teamRounds37,
    watchFilter43:el=>{assert.equal(el,host);attached++;return stop},onLayout:fn=>fn(),useEffect:noop,React:{Fragment:'f'},h,
    stepReminder:noop,standaloneStages101:noop,LateResults58:'late',LeaderRows55:'leader'
  })
  render({sid,data,root:{current:{closest:()=>host}}})
  assert.equal(attached,1)
  assert.equal(view.filterWatch,stop)
})

test('after a paged jump, a host scroll adjustment must not leave the selected message off screen',async()=>{
  const f=history(1000)
  f.choose(941)
  const row=f.row(941)
  row.slot.getBoundingClientRect=()=>f.scrolled.length===1?{top:-3766,bottom:-3668,height:98}:{top:20,bottom:118,height:98}
  await f.complete(0)
  assert.equal(f.samples.length,0)
  f.frame()
  assert.deepEqual(f.scrolled,['u:941','u:941'])
  assert.equal(f.samples.length,1)
  assert.equal(f.samples[0].fallback,false)
  assert.equal(f.view().flowPreview,null)
})

test('a permanently hidden page target falls back instead of declaring a false landing',async()=>{
  const f=history()
  f.choose(1)
  f.row(1).slot.getBoundingClientRect=()=>({top:650,bottom:700,height:50})
  await f.complete(0)
  for(let i=0;i<10;i++)f.frame()
  assert.equal(f.scrolled.length,4)
  assert.equal(f.samples.length,1)
  assert.equal(f.samples[0].fallback,true)
  assert.equal(f.view().flowPreview.key,'u:1')
  assert.equal(f.view().only,undefined)
})

for(const type of ['wheel','pointerdown','touchstart','keydown']){
  test('a '+type+' action cancels page correction without stealing focus',async()=>{
    const f=history(),listeners=new Map()
    f.host.addEventListener=(k,fn)=>listeners.set(k,fn)
    f.host.removeEventListener=k=>listeners.delete(k)
    f.choose(1)
    f.row(1).slot.getBoundingClientRect=()=>({top:-200,bottom:-150,height:50})
    await f.complete(0,2)
    listeners.get(type)()
    f.frame()
    assert.equal(f.scrolled.length,1)
    assert.equal(f.view().jump,null)
    assert.equal(f.samples.length,1)
    assert.equal(f.samples[0].fallback,true)
    assert.equal(listeners.size,0)
  })
}

test('142 phases keep cold and warm quantiles separate and omit invalid or failed splits',()=>{
  const scope={session:'one',team:'two',bindingId:'three'}
  sampleUi115(scope,'jump',1260,{paged:true,loadMs:900,restoreMs:160,key:'private'})
  sampleUi115(scope,'jump',100,{paged:true,loadMs:90,restoreMs:70})
  sampleUi115(scope,'jump',500,{paged:true,loadMs:40,restoreMs:200,fallback:true})
  sampleUi115(scope,'jump',60,{restoreMs:34})
  const {jump}=timings115(scope)
  assert.equal(jump.history.lookup.n,1)
  assert.equal(jump.history.lookup.median,200)
  assert.equal(jump.history.restore.p95,160)
  assert.equal(jump.history.loading.n,2)
  assert.equal(jump.history.fallbacks,1)
  assert.equal(jump.warm.lookup.p95,26)
  assert.equal(jump.warm.restore.p95,34)
  assert.doesNotMatch(JSON.stringify(jump),/private/)
})

test('1000 and 1450 turn jumps keep full context paged without inflating the host transcript',async()=>{
  for(const count of [1000,1450]){
    const f=history(count)
    f.choose(1)
    assert.deepEqual(f.loads(),[])
    assert.equal(f.view().flowPreview.windowed,true)
    const full=flat(f.render().find(x=>x.type==='record').props.actions).find(x=>x.props?.className?.includes('at142-full'))
    assert.ok(full)
    full.props.onClick()
    assert.equal(f.view().flowPreview.context,true)
    const back=flat(f.render().find(x=>x.type==='record').props.actions).find(x=>x.props?.className?.includes('at142-full'))
    back.props.onClick()
    assert.equal(f.view().flowPreview.context,false)
    assert.deepEqual(f.loads(),[])
  }
})

test('medium jumps and repeated short hops respect the cumulative native event window',()=>{
  for(const count of [500,3000]){
    const f=history(count)
    const newest=count*10
    f.binding.eventSource.getSnapshot=()=>({entries:[{event:{seq:newest-550}},{event:{seq:newest}}]})
    for(const i of [count-100,1,0]){
      f.choose(i)
      assert.equal(f.view().flowPreview.key,'u:'+i)
      assert.equal(f.view().flowPreview.windowed,true)
    }
    assert.deepEqual(f.loads(),[])
  }
})

test('real native page ranges avoid loadThrough even on close misses or a short history',()=>{
  for(const count of [100,150,500,3000]){
    const f=history(count)
    f.binding.eventSource.getSnapshot=()=>({entries:[{event:{seq:count*10-250}},{event:{seq:count*10}}]})
    for(const i of [1,count-35,count-26,2]){
      f.choose(i)
      assert.equal(f.view().flowPreview.key,'u:'+i)
      assert.equal(f.view().flowPreview.windowed,true)
    }
    assert.deepEqual(f.loads(),[])
    f.row(count-1);f.choose(count-1)
    assert.deepEqual(f.scrolled,['u:'+(count-1)])
  }
})
