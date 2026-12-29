import test from 'node:test'
import assert from 'node:assert/strict'
import {linkSync,mkdirSync,renameSync,symlinkSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture} from './dispatch-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {reserveWriter} from '../plugin/group-writers.js'
import {continueAction144,planContinuations144} from '../frontend/composer/continue-plan.mjs'

const first='one/file.js',second='two/file.js'
async function interrupted(t,scope){
  const f=fixture(t),repo=join(f.path,'repo')
  for(const dir of ['one','two']){
    mkdirSync(join(repo,dir),{recursive:true})
    writeFileSync(join(repo,dir,'file.js'),'same length')
  }
  const junction=dir=>symlinkSync(join(repo,dir),join(repo,'active'),'junction')
  if(scope.startsWith('active/'))try{junction('one')}catch(error){
    if(error.code!=='EPERM')throw error
    t.skip('Directory junctions are unavailable in this sandbox')
    return
  }
  for(const sid of ['main','other']){
    const r=f.room.group.current(sid)
    f.db.tx(()=>saveBinding(f.room,r,{path:repo,confirmed:true,scope:'session',locationVersion:locations(f.room,r).locationVersion}))
  }
  const old=await f.room.sessionPost('other',{text:'@甲 修改 '+first+' 和 '+second})
  await f.pending(1)
  f.db.sql(`INSERT INTO workspace_tool_events(run,agent,slot,request,path,name,state,started,ended)
    SELECT run,?,'legacy',request,'','pwsh','done',1,2 FROM group_deliveries WHERE run=?`,f.a,old.run)
  await f.restart()
  const wf=f.room.group.workflow
  const flow=body=>wf.act({session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true,...body})
  const draft=await flow({op:'draft',goal:'检查单个文件',tasks:[
    {id:'A',task:'更新指定文件',member:f.b,writeScopes:[scope]},
    {id:'B',task:'复核',member:f.b,after:['A']}]})
  await flow({...draft,op:'confirm',stepwise:false})
  const action=continueAction144(planContinuations144(await f.room.sessionInfo('main')).find(x=>x.w.id===draft.id)).body
  const confirm=fileApproval=>flow({...action,...fileApproval&&{fileApproval}})
  const rows=()=>wf.runs(draft.id)
  const verify=observed=>{
    const [{run}]=rows()
    return f.db.tx(()=>reserveWriter(f.room,'main',run,{replace:run,supplement:true,observed,preview:true}))
  }
  const releases=()=>f.db.get('SELECT count(*) n FROM group_writer_releases').n
  return {f,repo,junction,confirm,rows,old,verify,releases}
}

test('an approved pathname cannot transfer its release to a hard link to a second, unreviewed file',async t=>{
  const {f,repo,confirm,verify,releases}=await interrupted(t,first)
  const {fileReview}=await confirm()
  assert.deepEqual(fileReview.paths,[first])
  await confirm(fileReview.token)
  await f.pending(2)
  assert.doesNotThrow(()=>verify(first))
  assert.throws(()=>verify(second),/并行修改/)
  renameSync(join(repo,first),join(repo,first+'.prior'))
  linkSync(join(repo,second),join(repo,first))
  assert.throws(()=>verify(first),/并行修改/)
  assert.equal(releases(),1)
})

test('a retargeted junction invalidates a cross-session preview, and 64 matching approvals produce one release',async t=>{
  const scope='active/file.js'
  const context=await interrupted(t,scope)
  if(!context)return
  const {f,repo,confirm,rows,old,verify,releases,junction}=context
  const prior=(await confirm()).fileReview
  assert.deepEqual(prior.paths,[scope])
  renameSync(join(repo,'active'),join(repo,'prior'))
  junction('two')
  const next=(await confirm(prior.token)).fileReview
  for(const review of [prior,next]){
    assert.deepEqual(review.owners,[])
    for(const text of [first,second,old.run])assert.ok(!JSON.stringify(review).includes(text))
  }
  assert.notEqual(prior.token,next.token)
  assert.equal(releases(),0)
  assert.equal(rows().length,0)
  await Promise.allSettled(Array.from({length:64},()=>confirm(next.token)))
  await f.pending(2)
  assert.equal(rows().length,1)
  assert.equal(releases(),1)
  assert.equal(f.db.get("SELECT count(*) n FROM events WHERE action='核对并解除中断占用'").n,1)
  assert.doesNotThrow(()=>verify(scope))
  assert.throws(()=>verify(first),/并行修改/)
  assert.equal(f.db.detail(old.thread).status,'interrupted')
})
