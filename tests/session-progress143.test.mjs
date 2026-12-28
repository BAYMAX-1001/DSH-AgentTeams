import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'
import {dispatch,handler} from '../plugin/index.js'
import {Notice} from '../plugin/store.js'
import {teamPresetId} from '../plugin/presets.js'

function setup(t,options){
  const f=fixture(t,options)
  const owner={session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId}
  const env={team:f.room}
  function api(action,params){
    env.team=f.room
    return dispatch(f.db,f.flow,f.flow.runtime,{action,...params},env)
  }
  const set=(progress,overrides)=>api('setSessionProgress',{...owner,progress,...overrides})
  const info=(options={})=>api('sessionInfo',{session:'main',...options})
  const rows=async(includeIdle=true)=>(await api('sessionActivity',{
    sessions:['main','main','other','unbound',...f.calls.map(c=>c.branch)],includeIdle})).entries
  const badge=async()=> (await rows()).find(r=>r.session==='main')
  return {f,owner,set,info,rows,badge}
}

test('manual main-task progress survives completed turns and cold restart, auto removes the override',async t=>{
  const {f,owner,set,info,rows,badge}=setup(t)
  assert.deepEqual(await rows(false),[])
  assert.deepEqual(await badge(),{...owner,state:'idle',count:0,total:0,done:0,items:[]})
  assert.equal((await rows()).length,2)
  assert.deepEqual(await set('ongoing'),{...owner,manualProgress:'ongoing'})
  assert.equal((await rows(false))[0].manualProgress,'ongoing')
  assert.equal((await info()).manualProgress,'ongoing')
  f.user('first','第一步')
  assert.equal((await badge()).state,'running')
  await f.end('第一步已处理')
  assert.deepEqual(await badge(),{...owner,manualProgress:'ongoing',state:'done',count:1,total:1,done:1,
    items:[{state:'done',name:'负责人',detail:'已完成'}]})
  assert.equal((await rows()).find(r=>r.session==='other').manualProgress,undefined)
  await f.restart({dormant:true})
  assert.equal((await info()).manualProgress,'ongoing')
  assert.equal((await badge()).manualProgress,'ongoing')
  await set('paused')
  assert.equal((await badge()).manualProgress,'paused')
  assert.deepEqual(await set('auto'),{...owner,manualProgress:'auto'})
  assert.equal((await info()).manualProgress,undefined)
  assert.equal((await badge()).manualProgress,undefined)
  assert.equal(f.db.get('SELECT count(*) n FROM team_session_progress').n,0)
  assert.deepEqual(f.restores,[])
  assert.deepEqual(f.calls,[])
})

test('a label can never pause a worker, approve a pending decision or close a delivery',async t=>{
  const {f,set,info,badge,rows}=setup(t)
  f.user('root','private instruction')
  const [job]=await f.send([item('private task')])
  await f.pending(1)
  await f.end('已派发')
  const control=f.room.group.control
  const receipt=()=>control.receipt(control.row('main',job.run),f.db.snapshot(f.team))
  const before=receipt().version
  await set('paused')
  assert.equal((await badge()).state,'running')
  assert.equal((await badge()).manualProgress,'paused')
  assert.equal(control.isPaused('main',job.run),false)
  assert.equal(receipt().version,before)
  assert.equal((await info({run:job.run})).manualProgress,'paused')
  assert.equal((await rows()).length,2)
  assert.equal(f.calls[0].signal.aborted,false)
  await f.deliver(job,'private result')
  await f.end('private summary')
  const pending=await badge()
  assert.equal(pending.state,'review')
  assert.equal(pending.pending,1)
  const old=receipt().version
  const snapshots=t.mock.method(f.room,'sessionInfo')
  await set('done')
  assert.deepEqual(await badge(),{...pending,manualProgress:'done'})
  assert.equal(snapshots.mock.callCount(),0)
  assert.equal(receipt().version,old)
  assert.equal(f.db.get('SELECT count(*) n FROM group_user_acceptance').n,0)
  assert.equal(f.calls.length,1)
  assert.doesNotMatch(JSON.stringify(await rows()),/private|side-/)
  await set('auto')
  assert.equal((await badge()).pending,1)
})

test('marking an approval as done leaves every approval and execution guard in place',async t=>{
  const {f,set,badge}=setup(t,{approval:true})
  const job=await f.room.sessionPost('main',{text:'需审批',target:f.a})
  await f.wait(job)
  const before=await badge()
  assert.equal(before.state,'approval')
  await set('done')
  assert.deepEqual(await badge(),{...before,manualProgress:'done'})
  assert.equal(f.db.detail(job.thread).status,'approval')
  assert.equal(f.calls.length,0)
})

test('unchanged polls see same revisions, changes and resets update even sparse snapshots immediately',async t=>{
  const {set,info}=setup(t)
  const poll=revision=>info({protocol:1,indexSections:true,sparseRows:true,revision})
  const first=await poll()
  assert.equal(first.format,'full')
  assert.equal((await poll(first.revision)).format,'same')
  await set('ongoing')
  const next=await poll(first.revision)
  assert.equal(next.format,'delta')
  assert.equal(next.rest.manualProgress,'ongoing')
  await set('ongoing')
  assert.equal((await poll(next.revision)).format,'same')
  await set('auto')
  const reset=await poll(next.revision)
  assert.equal(reset.format,'delta')
  assert.equal('manualProgress' in reset.rest,false)
})

test('switching teams, switching back and stale browser submissions cannot transfer manual labels',async t=>{
  const {f,owner,set,badge,info}=setup(t)
  const other=f.db.save({name:'独立团队',kind:'team',leader:f.b,members:[f.b,f.a].map(id=>({id}))},f.models)
  function change(team){
    const s=f.main.session
    s.header.agentPreset=teamPresetId(team)
    f.room.workspace.usePreset(s,team)
    return {team,bindingId:f.room.workspace.route('main').bindingId}
  }
  await set('ongoing')
  const fresh=change(other)
  assert.equal((await badge()).manualProgress,undefined)
  assert.equal((await info()).manualProgress,undefined)
  await assert.rejects(set('done'),Notice)
  await set('paused',fresh)
  assert.equal((await badge()).manualProgress,'paused')
  const again=change(f.team)
  assert.notEqual(again.bindingId,owner.bindingId)
  assert.equal((await badge()).manualProgress,undefined)
  await assert.rejects(set('done'),Notice)
  await assert.rejects(set('auto',fresh),Notice)
  assert.equal(f.db.get('SELECT count(*) n FROM team_session_progress').n,0)
  await set('done',again)
  assert.equal((await info()).manualProgress,'done')
})

test('only the current owner and active team root may write, including after a host read races retirement',async t=>{
  const {f,owner,set,badge}=setup(t)
  let code
  await handler(assert.fail)({}, {writeHead:status=>code=status,end(){}},{principal:{kind:'member'}})
  assert.equal(code,403)
  for(const progress of [null,undefined,1,'pause','running','completed','',{},['done']])
    await assert.rejects(set(progress),Notice)
  for(const overrides of [{bindingId:'wrong'},{bindingId:undefined},{team:f.b},{session:'other'},{session:'unknown'}])
    await assert.rejects(set('done',overrides),Notice)
  await set('ongoing')
  f.ctx.workspaceRegistry.archivedSessionIds=['main']
  await assert.rejects(set('done'),Notice)
  assert.equal(await badge(),undefined)
  f.ctx.workspaceRegistry.archivedSessionIds=[]
  const check=f.room.sessions.check.bind(f.room.sessions)
  t.mock.method(f.room.sessions,'check',async(...args)=>{
    const result=await check(...args)
    f.db.sql('UPDATE workspace_bindings SET active=0 WHERE id=?',owner.bindingId)
    return result
  })
  await assert.rejects(set('auto'),Notice)
  assert.equal(await badge(),undefined)
  assert.equal(f.db.get('SELECT progress FROM team_session_progress WHERE session=?','main').progress,'ongoing')
})
