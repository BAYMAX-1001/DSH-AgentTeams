// DSH_BIN=... node --test tests/workflow-watch42.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {dispatch} from '../plugin/index.js'
import {closeWorkflowWatch} from '../plugin/workflow-watch.js'
import {exercise,done} from './workflow-write-fixture.mjs'

const options={timeout:60000,skip:!process.env.DSH_BIN&&'Set DSH_BIN to the local DSH entry point'}
test('42 workflow · idle progress subscriptions are scoped and coalesced without a second dispatch',options,t=>
  exercise(t,{readOnly:true,scope:null,sessions:['main','other']},async({f,parents,db})=>{
    const env={team:f.room}
    const call=(p,signal)=>dispatch(db,f.flow,null,p,env,signal)
    const read=(session,revision)=>call({action:'sessionInfo',session,protocol:1,revision,watchWorkflow:true})
    const request=(session,packet)=>({action:'watchWorkflow',session,team:f.team,
      bindingId:f.room.group.current(session).bindingId,cursor:packet.workflowCursor})
    const main=await read('main'),other=await read('other')
    assert.ok(main.workflowCursor&&other.workflowCursor)
    assert.notEqual(main.workflowCursor,other.workflowCursor)
    const watch=request('main',main),watchOther=request('other',other)
    await assert.rejects(call({...watch,bindingId:'old-binding'}))
    await assert.rejects(call({...watch,team:'other-team'}))
    assert.deepEqual(await call({...watch,cursor:watchOther.cursor}),{changed:true})
    const peers=Array.from({length:32},()=>new AbortController())
    const pending=peers.map(controller=>call(watch,controller.signal))
    const idle=new AbortController()
    const waiting=call(watchOther,idle.signal)
    peers.slice(0,8).forEach(c=>c.abort())
    assert.equal((await done(f,parents[0])).status,'done')
    assert.deepEqual(await Promise.all(pending),peers.map((_,i)=>({changed:i>=8})))
    assert.deepEqual(await call(watch),{changed:true})
    const latest=await read('main',main.revision)
    assert.notEqual(latest.workflowCursor,main.workflowCursor)
    assert.equal((await read('other',other.revision)).workflowCursor,other.workflowCursor)
    idle.abort()
    assert.deepEqual(await waiting,{changed:false})
    assert.equal((await done(f,parents[1])).status,'done')
    assert.deepEqual(await call(watchOther),{changed:true})
    const end=request('main',latest),closing=call(end)
    closeWorkflowWatch(db)
    assert.deepEqual(await closing,{changed:false})
    // New server epoch invalidates the cursor without exposing another room.
    assert.deepEqual(await call(end),{changed:true})
    assert.equal(f.calls.length,2)
    assert.equal(db.get('SELECT count(*) n FROM group_deliveries').n,2)
  }))

test('42 workflow · one watch per mounted room, hidden windows catch up without refetching idle history',options,t=>
  exercise(t,{readOnly:true,scope:null,sessions:['main','other']},async({f,parents,db,wait})=>{
    const env={team:f.room},sid='main'
    const call=(p,signal)=>dispatch(db,f.flow,null,p,env,signal)
    const read=()=>call({action:'sessionInfo',session:sid,protocol:1,watchWorkflow:true})
    const initial=await read()
    const st={listeners:new Set([1]),workflowCursor:initial.workflowCursor,view:{data:initial.data}}
    const document=Object.assign(new EventTarget(),{hidden:false})
    const hide=hidden=>{
      document.hidden=hidden
      document.dispatchEvent(new Event('visibilitychange'))
    }
    const signals=[],updates=[]
    const api=(action,p,signal)=>{
      signals.push(signal)
      return call({action,...p},signal)
    }
    const refresh=async session=>{
      const packet=await read()
      st.workflowCursor=packet.workflowCursor
      updates.push([session,packet.data.workflows[0].state])
    }
    const source=readFileSync(new URL('../frontend/sessions/room-store.js',import.meta.url),'utf8')
    const watch=runInNewContext(source.slice(source.indexOf('function watchProgress42('),
      source.indexOf('function releaseStream149('))+';watchProgress42',{
      api,refresh,streams:new Map([[sid,st]]),disposed:false,document,AbortController,setTimeout,clearTimeout
    })
    const mount=()=>watch(sid,initial.data.team,initial.data.bindingId)
    const left=mount(),right=mount()
    try{
      await wait(()=>signals.length>0)
      left()
      assert.equal(signals.length,1)
      assert.equal(signals[0].aborted,false)
      assert.equal((await done(f,parents[1])).status,'done')
      assert.deepEqual(updates,[])
      hide(true)
      assert.equal(signals[0].aborted,true)
      assert.equal((await done(f,parents[0])).status,'done')
      await wait(()=>f.room.group.workflow.read(parents[0].task.planId).state==='done')
      assert.deepEqual(updates,[])
      hide(false)
      await wait(()=>updates.length>0&&signals.length>=3)
      assert.deepEqual(updates,[[sid,'done']])
      assert.equal(f.calls.length,2)
    }finally{right()}
    assert.equal(signals.at(-1).aborted,true)
  }))
