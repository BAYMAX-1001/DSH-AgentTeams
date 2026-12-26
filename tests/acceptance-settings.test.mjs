import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {fixture} from './dispatch-fixture.mjs'
import {acceptanceSettings,settingsFor,approvalFor,permitsApproval} from '../plugin/acceptance-settings.js'
import {homeKey} from '../plugin/workspace-knowledge.js'

function source(f,session='main'){
  const {team,bindingId}=f.room.group.current(session)
  return {session,team,bindingId}
}
test('a revoked grant cannot be restored by toggling it back and narrower grants stay narrow',async t=>{
  const f=fixture(t),r=f.room.group.current('main')
  const change=(version,patch)=>acceptanceSettings(f.room,{...r,op:'save',version,patch})
  const legacy={mode:'isolated'}
  assert.equal(permitsApproval(f.room,r,legacy),true)
  const initial=approvalFor(f.room,r)
  const off=await change('',{allowEdit:false})
  const restricted=approvalFor(f.room,r)
  await change(off.version,{allowEdit:true})
  for(const previous of [initial,legacy])assert.equal(permitsApproval(f.room,r,previous),false)
  assert.equal(permitsApproval(f.room,r,restricted),true)
  assert.equal(restricted.permissions.allowEdit,false)
  assert.equal(permitsApproval(f.room,r,approvalFor(f.room,r)),true)
})
test('workspace permission changes account for active jobs of other teams sharing the same home',async t=>{
  const f=fixture(t),r=f.room.group.current('main')
  const jobs=new Map([[JSON.stringify([r.workspaceId,r.workspace,'another-team']),{}]])
  f.room.browser={jobs}
  const change=patch=>acceptanceSettings(f.room,{...r,op:'save',version:'',patch})
  await assert.rejects(change({allowDelete:false}),/停止/)
  await assert.rejects(change({mode:'paired'}),/停止/)
  assert.equal((await change({allowDelete:true})).version,'')
  jobs.clear()
  assert.equal((await change({allowDelete:false})).allowDelete,false)
})
test('acceptance preferences follow workspace identity across sessions and restarts, without starting a task',async t=>{
  const f=fixture(t),who=source(f)
  const original=await acceptanceSettings(f.room,{...who,op:'status'})
  assert.deepEqual(original,{version:'',mode:'isolated',reviewDocuments:true,reviewCases:true,
    autoPlan:true,autoRepair:false,autoLearn:true,maxRetests:2,allowCreate:true,allowEdit:true,allowDelete:true,
    allowScreenshots:true,allowEvidence:true,allowReports:true,allowServices:true})
  const patch={mode:'paired',reviewDocuments:false,autoRepair:true,maxRetests:1,autoPlan:false,autoLearn:false}
  const saved=await acceptanceSettings(f.room,{...who,op:'save',patch,version:''})
  assert.ok(saved.version)
  assert.deepEqual(saved,{...original,...patch,version:saved.version})
  assert.deepEqual(await acceptanceSettings(f.room,{...source(f,'other'),op:'status'}),saved)
  const r=f.room.group.current('main')
  assert.deepEqual(settingsFor(f.room,{...r,workspaceId:'other'}),original)
  assert.deepEqual(settingsFor(f.room,{...r,workspace:join(f.path,'moved')}),original)
  assert.equal(f.calls.length,0)
  await f.restart()
  assert.deepEqual(await acceptanceSettings(f.room,{...who,op:'status'}),saved)
})
test('acceptance preferences reject stale sessions, conflicting saves and non-settings fields',async t=>{
  const f=fixture(t),who=source(f)
  const save=(patch,params={})=>acceptanceSettings(f.room,{...who,op:'save',version:'',patch,...params})
  for(const patch of [{},{mode:'auto'},{reviewDocuments:1},{autoRepair:'true'},{maxRetests:0},{maxRetests:3},
    {maxRetests:'1'},{maxRetests:1.1},{autoPlan:'off'},{tester:f.leader},{confirmed:true},{url:'https://example.org/'},
    JSON.parse('{"__proto__":{"reviewCases":false}}')]){
    await assert.rejects(save(patch))
  }
  await assert.rejects(save({autoLearn:false},{bindingId:'stale'}))
  await assert.rejects(save({autoLearn:false},{team:'other'}))
  const saved=await save({autoLearn:false})
  await assert.rejects(save({reviewCases:false}),/已更新/)
  assert.deepEqual(await save({autoLearn:false},{version:saved.version}),saved)
  const next=await save({reviewCases:false},{version:saved.version})
  assert.notEqual(next.version,saved.version)
  assert.equal(next.autoLearn,false)
  assert.equal(next.reviewCases,false)
})
test('acceptance knowledge shortcut only serves local control and review notes',async t=>{
  const f=fixture(t),who=source(f)
  const read=()=>acceptanceSettings(f.room,{...who,op:'notes'})
  assert.deepEqual(await read(),{items:[]})
  f.db.db.exec('CREATE TABLE IF NOT EXISTS browser_controls(path TEXT PRIMARY KEY,home TEXT,url TEXT,mode TEXT,updated INTEGER);'+
    'CREATE TABLE IF NOT EXISTS browser_reviews(path TEXT PRIMARY KEY,home TEXT,target TEXT,text TEXT,updated INTEGER)')
  const r=f.room.group.current('main')
  for(const [name,home] of [['mine',homeKey(r)],['foreign',homeKey({...r,workspaceId:'other'})]])
    f.db.sql('INSERT INTO browser_reviews VALUES(?,?,?,?,?)',name,home,'test','# Test\n\n'+name,Date.now())
  const {items}=await read()
  assert.deepEqual(items.map(x=>x.title),['mine'])
  assert.ok(items[0].readonly)
})
