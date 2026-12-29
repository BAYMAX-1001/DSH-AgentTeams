import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import assert from 'node:assert/strict'

const source=name=>readFileSync(new URL('../frontend/sessions/'+name+'.js',import.meta.url),'utf8')
const room=source('room-store'),activity=source('activity')
function harness(){
  const reads=[],seen=[],listeners=new Set([view=>seen.push(view.data.label)])
  const team=label=>({label,sessionId:'live',kind:'team',members:[],projects:[]})
  const st={view:{data:team('before')},listeners}
  const streams=new Map([['live',st]])
  const entries=[{session:'live',state:'done'},{session:'cold',state:'done'}]
  const api=async(name,args)=>{
    if(name==='sessionActivity')return {entries:structuredClone(entries)}
    assert.equal(args.session,'live')
    const pending=Promise.withResolvers()
    reads.push(label=>pending.resolve(team(label)))
    return pending.promise
  }
  const ui=Function('api','streams',`
    const document=new EventTarget(),changes=new EventTarget()
    const setTimeout=()=>0,clearTimeout=()=>{},unpack49=(_,data)=>data,isWorkspace=()=>false,currentRun=()=>false
    const ctx={effect(fn){this.dispose=fn()}}
    const cache=new Map(),pending=new Map(),intents=new Map()
    let disposed=false
    ${activity.slice(0,activity.indexOf('const visibility56'))}
    return (function mount(){
      ${room.slice(room.indexOf('const reviewPrefs'),room.indexOf('function useRoom'))}
      ${room.slice(room.indexOf('const invalidate='))}
      for(const id of ['live','cold'])activity56.set(id,{listeners:new Set()})
      return {refresh:()=>refresh('live',true),poll:pollActivity56,dispose:ctx.dispose,mounted:mountedActivity144}
    })()
  `)(api,streams)
  return {...ui,reads,seen,streams,entries}
}
test('sidebar changes wake only an already mounted team, ignore counters unrelated to progress and detach on disposal',async()=>{
  const h=harness()
  await h.poll()
  for(const row of h.entries)row.state='waiting'
  await h.poll()
  assert.equal(h.reads.length,1)
  assert.equal(h.streams.size,1)
  h.reads[0]('waiting')
  await h.poll()
  h.entries[0].lastSeen=103
  await h.poll()
  assert.equal(h.reads.length,1)
  assert.deepEqual(h.seen,['waiting'])
  h.dispose()
  assert.equal(h.mounted.size,0)
})
test('256 overlapping refreshes after approval await one fresh read and never republish a pre-click pending badge',async()=>{
  const h=harness()
  const stale=h.refresh()
  let done=false
  const all=Promise.all(Array.from({length:256},h.refresh)).then(()=>done=true)
  h.reads[0]('pending')
  await stale
  assert.equal(done,false)
  assert.deepEqual(h.seen,[])
  assert.equal(h.reads.length,2)
  h.reads[1]('answered')
  await all
  assert.deepEqual(h.seen,['answered'])
  h.dispose()
})
test('closing the conversation releases coalesced refresh promises and suppresses stale results',async()=>{
  const h=harness()
  const pending=[h.refresh(),h.refresh()]
  h.dispose()
  h.reads[0]('pending')
  await Promise.all(pending)
  assert.equal(h.reads.length,1)
  assert.deepEqual(h.seen,[])
})

test('last unmount frees the previous snapshot, timers and waiting refreshes before the transport replies',async()=>{
  const timers=new Map(),reads=[],seen=[]
  let id=0,cleanup
  function schedule(fn){timers.set(++id,fn);return id}
  const h=Function('ctx','api','setTimeout','clearTimeout','useState','useEffect',
    'const state={parts:{}},changes=new EventTarget(),document=new EventTarget(),isWorkspace=()=>false,currentRun=()=>false\n'+
    room+'\nreturn {streamFor,streams,useRoom,refresh}')({effect:fn=>fn()},(_name,_args,signal)=>{
      const read=Promise.withResolvers()
      reads.push({...read,signal})
      return read.promise
    },schedule,k=>timers.delete(k),()=>[null,v=>seen.push(v)],fn=>{cleanup=fn()})
  const sid='main',st=h.streamFor(sid)
  st.view.data={group:Array(10000)}
  st.display43={flowHost:{}}
  st.nativeTimer=schedule(()=>{})
  h.useRoom(sid)
  const closeFirst=cleanup
  h.useRoom(sid)
  closeFirst()
  assert.equal(reads.length,1)
  assert.equal(reads[0].signal.aborted,false)
  assert.equal(timers.size,2)
  const forced=Promise.all(Array.from({length:128},()=>h.refresh(sid,true)))
  cleanup()
  assert.equal(reads[0].signal.aborted,true)
  assert.equal(st.display43,null)
  assert.equal(st.view.data,undefined)
  assert.equal(st.listeners.size,0)
  assert.equal(h.streams.size,0)
  assert.equal(timers.size,0)
  await forced
  h.useRoom(sid)
  const replacement=h.streams.get(sid)
  const data={sessionId:sid,kind:'team',members:[],projects:[]}
  reads[1].resolve({...data,label:'new'})
  reads[0].resolve({...data,label:'stale'})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(reads.length,2)
  assert.equal(replacement.view.data.label,'new')
  assert.equal(seen.at(-1).data.label,'new')
  assert.equal(timers.size,1)
  cleanup()
  assert.equal(timers.size,0)
})
