import {test} from 'node:test'
import assert from 'node:assert/strict'
import {cpSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture} from './dispatch-fixture.mjs'
import {BrowserChecks} from '../plugin/browser-check.js'
import {coverage,testProfile,suiteFor} from '../plugin/browser-profile.js'
import {fileVeto} from '../plugin/policy.js'
import {readStamp,unchangedReads} from '../plugin/read-proof.js'
import {leanContext,setContextMode,efficiencyHints} from '../plugin/workspace-efficiency.js'

test('workspace context preferences are opt-in, isolated, and reject stale bindings',async t=>{
  const {room}=fixture(t),r=room.group.current('main')
  assert.equal(leanContext(room.db,r),false)
  const p={session:'main',team:r.team,bindingId:r.bindingId,workspaceId:r.workspaceId,lean:true}
  await assert.rejects(setContextMode(room,{...p,bindingId:'stale'}))
  await assert.rejects(setContextMode(room,{...p,lean:'no'}))
  await setContextMode(room,p)
  assert.equal(leanContext(room.db,r),true)
  assert.equal(leanContext(room.db,{...r,workspaceId:'other'}),false)
  await setContextMode(room,{...p,lean:false})
  assert.equal(leanContext(room.db,r),false)
})
test('duplicate suggestions respect original member, request and rework boundaries',()=>{
  const projects=[{},{},{member:'b'},{receipt:{previousRun:'0'}},{anchor:'u:b'},{workflow:'w'}]
    .map((x,i)=>({run:String(i),member:'a',anchor:'u:a',dispatchState:'sent',...x}))
  const group=projects.map(p=>({run:p.run,text:'same',kind:'user'}))
  const rows=efficiencyHints({projects,group},[{run:'1',repeats:3}])
  assert.deepEqual(rows.get('u:a'),{reads:3,dispatches:1})
  assert.deepEqual(rows.get('u:b'),{reads:0,dispatches:0})
})
test('read evidence is single-request, range-specific and fails closed on changed or absent input',t=>{
  const {path}=fixture(t)
  const dest=join(path,'readable.txt'),args={file_path:'readable.txt',offset:1}
  writeFileSync(dest,'original')
  const stamp=readStamp(path,args,fileVeto)
  assert.match(stamp,/^[a-f0-9]{64}$/)
  assert.notEqual(stamp,readStamp(path,{...args,offset:2},fileVeto))
  assert.equal(readStamp(path,{path:'../other'},fileVeto),undefined)
  const db={all:()=>[{name:'read',request:'r',stamp}]}
  const events=[{type:'user/message',data:{source:{kind:'user',rpcId:'r'}}},
    {type:'tool/call',data:{name:'read',arguments:JSON.stringify(args)}}]
  assert.equal(unchangedReads(db,'test',path,events,fileVeto),true)
  assert.equal(unchangedReads(db,'test',path,events.slice(1),fileVeto),false)
  assert.equal(unchangedReads({all:()=>[{stamp:null}]},'test',path,events,fileVeto),false)
  writeFileSync(dest,'modified')
  assert.equal(unchangedReads(db,'test',path,events,fileVeto),false)
})
test('browser project guards fail closed and the read mode cannot mutate an approved plan',()=>{
  for(const invalid of [{role:'operator'},{marker:'user'},{environment:'production'},{entry:'//bad'},{entry:'/delete'},{entry:'/orders?user=1'},{access:'all'}])
    assert.throws(()=>testProfile(invalid))
  const profile=testProfile({role:'管理员',marker:'current',expected:'待发货',access:'read',entry:'/orders'})
  const design={resources:[{root:'/api/orders',list:'/api/orders',write:true,create:'/api/orders',delete:'/api/orders/:id',ops:['create','delete']}],
    cases:[{root:'/api/orders',layer:'API',key:'list'},{root:'/api/orders',layer:'UI',key:'open'}],goal:'核对导出'}
  const [r]=suiteFor({design},profile)
  assert.equal(r.write,false)
  assert.deepEqual(r.ops,[])
  assert.equal(r.create,undefined)
  assert.equal(design.resources[0].write,true)
  assert.throws(()=>suiteFor({design},testProfile({...profile,resource:'/api/other'})))
  const ok=(layer,key)=>({layer,key,ok:true,root:r.root})
  const result=coverage({design},profile,[ok('API','api-list'),ok('UI','identity')])
  assert.ok(result.missingGuard)
  assert.equal(result.missing,1)
  assert.equal(result.manual.length,2)
  const full=coverage({design},profile,[ok('API','api-list'),ok('UI','identity'),ok('UI','open'),ok('UI','entry')])
  assert.equal(full.missingGuard,false)
  assert.equal(full.missing,0)
})
test('lost write acknowledgement survives service restart and cannot be bypassed or replayed',async t=>{
  const f=fixture(t),r=f.room.group.current('main')
  cpSync('examples/browser-tasks',r.workspace,{recursive:true})
  const identity={session:'main',team:r.team,bindingId:r.bindingId}
  let calls=0
  const driver=async(config,emit)=>{
    calls++
    assert.ok(config.suite.some(r=>r.write))
    await emit({root:'/api/tasks',key:'api-list',layer:'API',ok:true,requests:[]})
    throw new Error('模拟中断')
  }
  let checks=new BrowserChecks(f.room,driver)
  t.after(()=>checks.close())
  const call=(op,opts)=>checks.handle({...identity,op,...opts})
  const requirement='创建任务，支持增删改查、分页、模糊搜索'
  const {plan}=await call('scan',{requirement})
  const config={...(await call('status')).config,url:'http://127.0.0.1:4128/',auto:true,requirement}
  const save={config,confirmed:true,hash:plan.hash,version:''}
  const {version}=await call('save',save)
  await call('run',{version})
  await Promise.all([...checks.jobs.values()].map(j=>j.done))
  await checks.close()
  checks=new BrowserChecks(f.room,driver)
  const {barrier,paused}=await call('status')
  assert.ok(paused&&barrier)
  assert.equal(barrier.stage,'api-list')
  assert.equal(barrier.received,1)
  for(const op of ['save','run','forget','disable'])await assert.rejects(call(op,{...save,version}),/缺少清理回执/)
  await assert.rejects(call('acknowledge',{version,tag:'old',confirmed:true}))
  await assert.rejects(call('acknowledge',{version,tag:barrier.tag,confirmed:false}))
  await checks.tick()
  const unlocked=await call('acknowledge',{version,tag:barrier.tag,confirmed:true})
  assert.notEqual(unlocked.version,version)
  assert.ok(unlocked.paused&&!unlocked.barrier)
  await checks.tick()
  assert.equal(calls,1)
})
