import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {setImmediate as tick} from 'node:timers/promises'
import {runInNewContext} from 'node:vm'
import {teamRounds37,roundExcerpt37} from '../frontend/chat/round-index.mjs'

// Host boundary only. Use production history, jump, visibility, subscription,
// progress and pagination code without loading the desktop app or a provider.
// Timings end at the virtual tree + simulated slot commit, excluding paint.
const source=['chat/reading','chat/receipts','chat/leader-progress','chat/message-visibility','chat/jump',
  'workflow/message-links','workflow/layout','workflow/rounds','workflow/dispatch','workflow/call-tree']
  .map(name=>readFileSync(new URL('../frontend/'+name+'.js',import.meta.url),'utf8')).join('\n')
const noop=()=>{}
const h=(type,props,...children)=>({type,props:props||{},children})
const tag=type=>(className,...args)=>h(type,{className},...args)
const btn=(text,onClick,className,disabled)=>h('button',{className,onClick,disabled},text)
const mb=()=>Number((process.memoryUsage().heapUsed/1048576).toFixed(2))
async function collect(){
  await tick()
  global.gc()
  await tick()
  global.gc()
  return mb()
}
// Keep the original sample. WeakRef.deref pins a live object until the next
// task, so every follow-up crosses an event-loop turn before collecting.
function retainedViews(refs){
  const types=['host','lastRow','messages']
  return refs.flatMap((ref,i)=>ref.deref()?[1+Math.floor(i/3)+'/'+types[i%3]]:[])
}
async function checkRelease(t,phase,refs){
  const samples=[]
  for(let i=0;i<3;i++){
    const heapMiB=await collect()
    samples.push({heapMiB,retained:retainedViews(refs)})
  }
  t.diagnostic('release '+JSON.stringify({phase,probes:refs.length,samples}))
  assert.deepEqual(samples.at(-1).retained,[],phase+' still retained after delayed collections')
  return samples
}

// Select the mounted component's hooks by call order. Commit cleanups on
// dependency changes, on close and on subsequent mounts just like the host.
function hooks(){
  let current,cursor
  function useState(value){
    const state=current,slot=cursor++
    if(!(slot in state))state[slot]=typeof value==='function'?value():value
    return [state[slot],next=>state[slot]=typeof next==='function'?next(state[slot]):next]
  }
  const useRef=value=>useState(()=>({current:value}))[0]
  const effect=(callback,deps)=>{
    const slot=cursor++,prior=current[slot]
    if(deps&&prior?.deps?.length===deps.length&&deps.every((v,i)=>Object.is(prior.deps[i],v)))return
    prior?.off?.()
    current[slot]={deps,off:callback()}
  }
  const mount=fn=>{
    const state=[]
    return {
      render(props){
        current=state;cursor=0
        try{return fn(props)}finally{current=null}
      },
      close(){for(const slot of state)slot?.off?.();state.length=0}
    }
  }
  return {useState,useRef,useEffect:effect,onLayout:effect,mount}
}
function resources(){
  const subs=new Map(),observers=new Set(),timers=new Map()
  let serial=0,now=Date.now()
  class Clock extends Date{static now(){return now}}
  class Observer{
    constructor(run){this.run=run}
    observe(){observers.add(this)}
    unobserve(){}
    disconnect(){observers.delete(this)}
  }
  function target(){
    const source=new EventTarget()
    const events=new Map()
    return {
      addEventListener(name,fn){
        const handlers=events.get(name)??new Map()
        events.set(name,handlers)
        const handle=handlers.get(fn)??Symbol()
        handlers.set(fn,handle);subs.set(handle,name)
        source.addEventListener(name,fn)
      },
      removeEventListener(name,fn){
        source.removeEventListener(name,fn)
        const handlers=events.get(name)
        subs.delete(handlers?.get(fn));handlers?.delete(fn)
      },
      dispatchEvent:event=>source.dispatchEvent(event)
    }
  }
  const subscribe=name=>fn=>{
    const handle=Symbol()
    subs.set(handle,{name,fn})
    return ()=>subs.delete(handle)
  }
  const schedule=(fn,ms)=>{timers.set(++serial,{fn,end:now+ms});return serial}
  const clear=id=>timers.delete(id)
  return {target,subscribe,observers,subs,timers,Clock,Observer,schedule,clear,
    counts:()=>[subs.size,observers.size,timers.size],
    advance(ms){
      now+=ms
      for(const [id,job] of [...timers])if(job.end<=now){timers.delete(id);job.fn()}
    }}
}
const rect={top:12,bottom:42,height:30,width:400,left:0}
class Row{
  constructor(host,key,turn,kind){
    this.host=host
    this.attrs=new Set()
    this.dataset={chatTurn:String(turn),chatFlowKind:kind}
    if(key){
      this.slot={dataset:{groupMessage:key},classList:{contains:()=>false},
        closest:sel=>sel==='[data-chat-flow-kind]'?this:host,
        getBoundingClientRect:()=>this.attrs.has('data-at43c-skip')?{height:0}:rect,
        scrollIntoView:()=>{host.landed=key},setAttribute:noop,removeAttribute:noop}
    }
  }
  setAttribute(attr){this.host.writes++;this.attrs.add(attr)}
  removeAttribute(attr){this.host.writes++;this.attrs.delete(attr)}
  hasAttribute(attr){return this.attrs.has(attr)}
  closest(){return this.host}
  querySelector(selector){return selector.startsWith('.at18-native')?this.slot:null}
  querySelectorAll(){return this.slot?[this.slot]:[]}
}
function transcript(data,resources){
  const rows=[],slots=[],prompts=[],keys=new Map()
  const win={...resources.target(),IntersectionObserver:resources.Observer,clearTimeout:resources.clear}
  const doc={...resources.target(),defaultView:win,hasFocus:()=>true,elementFromPoint:noop,
    elementsFromPoint:()=>[keys.get(host.landed)?.slot||slots[0]]}
  const host={dataset:{conversationSession:data.sessionId},ownerDocument:doc,isConnected:true,
    getBoundingClientRect:()=>({top:0,left:0,width:400,height:400,bottom:400}),
    scrollTop:0,scrollHeight:100,clientHeight:400,querySelector:noop,scans:0,writes:0,
    querySelectorAll(selector){
      this.scans++
      return selector==='[data-chat-flow-kind]'?rows:selector==='[data-group-message]'?slots:prompts
    }}
  for(const m of data.group){
    const user=m.key.startsWith('u:')
    if(!user&&!m.key.startsWith('a:'))continue
    const turn=(user?m.key:m.originKey).slice(3)
    const row=new Row(host,m.key,turn,user?'user':'turn-tail')
    if(!user){
      row.previousElementSibling=new Row(host,null,turn,'assistant-step')
      rows.push(row.previousElementSibling)
    }else prompts.push(row.slot)
    rows.push(row);slots.push(row.slot);keys.set(m.key,row)
  }
  assert.equal(rows.length,30000)
  return {rows,host,keys}
}
function page(view){
  const buttons=[],keys=[]
  function visit(node){
    if(!node||typeof node!=='object')return
    if(Array.isArray(node)){node.forEach(visit);return}
    if(node.type==='button')buttons.push(node.props)
    if(node.props.className?.split(' ').includes('at19-chain'))keys.push(node.props.key)
    node.children.forEach(visit)
  }
  visit(view)
  return {keys,history:buttons.find(p=>p['data-progress-group']==='history'),
    next:buttons.find(p=>p.className?.includes('at19-next')),prev:buttons.find(p=>p.className?.includes('at19-prev'))}
}
function harness(initial,events){
  const sid=initial.sessionId,streams=new Map(),R=resources(),changes=R.target()
  const entries=events.map(event=>({event}))
  let snapshots=0
  const binding={sessionId:sid,eventSource:{subscribe:R.subscribe('events'),getSnapshot(){
    snapshots++
    return {revision:1,entries}
  }},session:{subscribe:R.subscribe('session'),getSnapshot:()=>({openState:'open'})}}
  const pendingActions55={subscribe:R.subscribe('approvals'),getSnapshot:()=>new Map()}
  const {mount,...hooksApi}=hooks()
  const ui=runInNewContext(source+';({CallTree,LeaderRows55,watchFilter43,filter43,jump43,useDisplay43,progressIndex})',{
    ...hooksApi,React:{useMemo:fn=>fn()},TeamButton146:'button',teamRounds37,roundExcerpt37,pendingActions55,streams,changes,parts:{timeline:true},
    fire:(name,detail)=>changes.dispatchEvent(new CustomEvent(name,{detail})),
    ctx:{sessions:{binding:()=>binding}},right:null,latest:()=>streams.get(sid)?.view.data,
    setTimeout:R.schedule,clearTimeout:R.clear,Date:R.Clock,MutationObserver:R.Observer,
    requestAnimationFrame:fn=>R.schedule(fn,0),cancelAnimationFrame:R.clear,performance,
    h,box:tag('div'),span:tag('span'),btn,stamp:String,format:String,tick:String,
    createPortal:(content,seat)=>({content,seat}),sectionHeading:noop,glyph:noop,face:noop,
    SelfAvatar:'avatar',WorkflowPanel:'graph',statusName:String,currentRun:s=>['running','approval','recovering'].includes(s)})
  const open=()=>{
    const data={...initial,group:initial.group.slice()}
    const {host,keys,rows}=transcript(data,R),root={current:{closest:()=>host}}
    streams.set(sid,{view:{data}})
    const memory=[new WeakRef(host),new WeakRef(rows.at(-1)),new WeakRef(data.group)]
    const display=mount(()=>ui.useDisplay43(sid,data)),view=display.render()
    view.flowHost=host
    const leader=mount(ui.LeaderRows55),tree=mount(ui.CallTree)
    const start=performance.now()
    const filter=ui.watchFilter43(host,sid,data,null,null)
    const leaderProps={sid,data,root}
    leader.render(leaderProps)
    const render=()=>page(tree.render({sid,data,open:true}))
    let screen=render()
    screen.history.onClick()
    screen=render()
    const index=ui.progressIndex(data)
    assert.equal(index.past.length,9996)
    assert.equal(index.active.length,4)
    assert.equal(screen.keys.length,24)
    assert.equal(teamRounds37(data).rounds.size,10000)
    assert.equal(teamRounds37(data).plans.size,100)
    const initialMs=performance.now()-start
    let offset=0,direction=1,prior,scans,lastStop
    const base=R.counts(),reads=snapshots
    assert.ok(base[0]>0&&base[1]>0)
    return {initialMs,base,memory,
      select(i){
        const key='u:q'+(i*7919%10000)
        const writes=host.writes
        const start=performance.now()
        ui.filter43(sid,data,key)
        filter.update(data,view.only,null)
        const stop=ui.jump43(host,sid,data,view.jump)
        R.advance(0)
        if(view.jump.pending){
          filter.update(data,view.only,null)
          R.advance(0)
        }
        const lines=leader.render({...leaderProps,only:view.only})
        const between=performance.now()
        if(screen.next.disabled)direction=-1
        else if(screen.prev.disabled)direction=1
        ;(direction>0?screen.next:screen.prev).onClick()
        offset+=direction*20
        screen=render()
        const end=performance.now()
        assert.equal(screen.keys[4],index.past[offset].key)
        assert.equal(lines[0].content.props.item.anchor,key)
        assert.equal(host.landed,key)
        assert.equal(view.jump.pending,false)
        assert.equal(keys.get(key).attrs.has('data-at43c-skip'),false)
        if(prior){
          assert.equal(keys.get(prior).attrs.has('data-at43c-skip'),true)
          assert.ok(host.writes-writes<=8,'more than two turns were rewritten')
        }
        prior=key
        R.advance(28800)
        stop();lastStop=stop
        scans??=host.scans
        assert.equal(host.scans,scans)
        assert.equal(snapshots,reads)
        assert.deepEqual(R.counts(),base)
        return [between-start,end-between,end-start]
      },
      close(stale){
        host.isConnected=false
        view.flowHost=null
        filter();leader.close();tree.close();display.close()
        streams.delete(sid)
        if(stale)stale.push(filter,lastStop)
        assert.ok(rows.every(row=>!row.attrs.size))
        assert.deepEqual(R.counts(),[0,0,0])
      }}
  }
  return {open,now:()=>R.Clock.now(),counts:R.counts}
}

export async function exerciseHistory(t,data,events,stats){
  const ui=harness(data,events)
  const hourly=[],weak=[],mounts=[],history=[],paging=[],combined=[]
  const baseline=await collect(),start=ui.now()
  let peak=baseline
  let view=ui.open()
  const stable=view.base
  weak.push(...view.memory)
  mounts.push(view.initialMs)
  const first=await collect()
  const hours=Number(process.env.PLAN_UI_HOURS||8)
  assert.ok(Number.isInteger(hours)&&hours>=8&&hours<=72)
  for(let i=0;i<hours*125;i++){
    const [filter,page,both]=view.select(i)
    history.push(filter);paging.push(page);combined.push(both)
    peak=Math.max(peak,mb())
    if((i+1)%125===0)hourly.push(await collect())
  }
  const elapsedHours=(ui.now()-start)/3600000
  assert.equal(elapsedHours,hours)
  view.close()
  view=null
  const closed=await checkRelease(t,'close',weak)
  const close=closed[0].heapMiB
  // Avoid retaining the last mounted component in this async function's
  // suspension record while checking the host and virtual row weak refs.
  function reopen(i){
    const window=ui.open()
    mounts.push(window.initialMs)
    weak.push(...window.memory)
    assert.deepEqual(window.base,stable)
    window.select(i)
    window.close()
  }
  for(let i=0;i<4;i++)reopen(i)
  const reopened=await checkRelease(t,'remounts',weak)
  const after=reopened[0].heapMiB
  const retained=reopened.at(-1).retained.length
  const times=stats(combined)
  const slowest=combined.map((ms,i)=>({switch:i+1,key:'u:q'+(i*7919%10000),ms:Number(ms.toFixed(2))}))
    .sort((a,b)=>b.ms-a.ms).slice(0,3)
  t.diagnostic('ui '+JSON.stringify({simulatedHours:elapsedHours,historyAndJumpMs:stats(history),sidebarPageMs:stats(paging),
    combinedMs:times,mountMs:stats(mounts),over150ms:combined.filter(v=>v>150).length,slowest,
    subscriptionsObserversTimers:{mounted:stable,closed:ui.counts()},
    heapMiB:{baseline,mounted:first,sampledPeak:peak,hourly,afterClose:close,afterRemounts:after},
    weakProbes:weak.length,retainedAtFirstSample:reopened[0].retained.length,retained}))
  assert.ok(times.p95<=150,'P95 above 150 ms')
  assert.equal(retained,0,'closed windows or row indexes retained')
  assert.ok(hourly.at(-1)-hourly[0]<8,'heap growth across hourly collections')

  // Model a host retaining old cleanup callbacks after slot replacement.
  // Keep the callbacks live across the collection, but never the view itself.
  const stale=[],extra=[],rapid=[]
  function remount(i){
    const window=ui.open()
    extra.push(...window.memory)
    assert.deepEqual(window.base,stable)
    for(let j=0;j<64;j++)rapid.push(window.select(i*64+j)[2])
    window.close(stale)
  }
  for(let i=0;i<16;i++){
    remount(i)
    if((i+1)%4===0)await checkRelease(t,'rapid-'+(i+1),extra)
  }
  for(const stop of stale){stop.update?.();stop()}
  assert.deepEqual(ui.counts(),[0,0,0])
  const stress=stats(rapid)
  t.diagnostic('rapid '+JSON.stringify({mounts:16,callbacks:stale.length,switchMs:stress}))
  assert.ok(stress.p95<=150,'remount P95 above 150 ms')
}
