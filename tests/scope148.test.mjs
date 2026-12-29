import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync,renameSync} from 'node:fs'
import {join} from 'node:path'
import {fixture} from './dispatch-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {reserveWriter,writePaths} from '../plugin/group-writers.js'
import {planContinuations144,continueAction144} from '../frontend/composer/continue-plan.mjs'

const a='src/orders.js',b='src/payments.js'
function setup(t){
  const f=fixture(t),repo=join(f.path,'repo')
  mkdirSync(join(repo,'src'),{recursive:true})
  for(const path of [a,b])writeFileSync(join(repo,path),path)
  for(const sid of ['main','other']){
    const r=f.room.group.current(sid)
    f.db.tx(()=>saveBinding(f.room,r,{path:repo,confirmed:true,scope:'session',locationVersion:locations(f.room,r).locationVersion}))
  }
  const flow=body=>f.room.group.workflow.act({session:'main',team:f.team,
    bindingId:f.room.workspace.route('main').bindingId,confirmed:true,...body})
  const request=async(writeScopes,member=f.b,task='处理指定范围',kind='general')=>{
    const plan=await flow({op:'draft',goal:'核对订单与付款',tasks:[
      {id:'A',task,member,writeScopes,kind,acceptance:['说明依据']},{id:'B',task:'复核',member,after:['A']}]})
    await flow({...plan,op:'confirm',stepwise:false})
    const command=async()=>continueAction144(planContinuations144(await f.room.sessionInfo('main')).find(x=>x.w.id===plan.id)).body
    return {id:plan.id,rows:()=>f.room.group.workflow.runs(plan.id),
      proceed:async token=>flow({...await command(),...(token?{fileApproval:token}:{})})}
  }
  const owner=async(paths,sid='main')=>{
    const old=await f.room.sessionPost(sid,{text:'@甲 修改 '+paths})
    await f.pending(1)
    return old
  }
  const interrupt=async(paths,sid)=>{
    const old=await owner(paths,sid)
    f.db.sql(`INSERT INTO workspace_tool_events(run,agent,slot,request,path,name,state,started,ended)
      SELECT run,?,'legacy',request,'','pwsh','done',1,2 FROM group_deliveries WHERE run=?`,f.a,old.run)
    await f.restart()
    return old
  }
  const released=()=>f.db.get('SELECT count(*) n FROM group_writer_releases').n
  return {f,repo,owner,interrupt,request,released}
}

test('advisory nouns do not reserve the repository or suppress a later explicit edit',async t=>{
  for(const text of ['整理 '+a+' 修改建议','请先梳理 '+a+' 的更新记录','列出 '+a+' 修复方案','总结 '+a+' 调整意见'])
    assert.deepEqual(writePaths(text),[])
  for(const text of ['整理并更新 '+a,'修改 '+a+' 的建议字段','检查并修复 '+a,'整理修改建议，然后编辑 '+a])
    assert.deepEqual(writePaths(text),[a])
  assert.deepEqual(writePaths('整理 '+a+' 修改建议',[a]),[a])
  const {f,owner,request}=setup(t)
  await owner(a)
  const advisory=await request([],f.b,'整理 '+a+' 修改建议','fix')
  await f.pending(2)
  assert.equal(f.db.get('SELECT paths FROM group_writer_claims WHERE run=?',advisory.rows()[0].run).paths,'[]')
  const modify=await request([a],f.b,'整理 '+a+' 修改建议')
  assert.equal(modify.rows().length,0)
})

for(const original of [a+' 和 '+b,'src 目录'])test('review releases only the approved path in '+original,async t=>{
  const {f,interrupt,request,released}=setup(t)
  const old=await interrupt(original)
  const first=await request([a])
  const {fileReview}=await first.proceed()
  assert.deepEqual(fileReview.paths,[a])
  await first.proceed(fileReview.token)
  await f.pending(2)
  assert.equal(released(),1)
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_retired').n,0)
  const [{run}]=first.rows()
  const check=observed=>f.db.tx(()=>reserveWriter(f.room,'main',run,
    {replace:run,supplement:true,observed,preview:true}))
  assert.doesNotThrow(()=>check(a))
  assert.throws(()=>check(b),/并行修改/)
  const second=await request([b],f.a)
  assert.equal(second.rows().length,0)
  const next=(await second.proceed(fileReview.token)).fileReview
  assert.deepEqual(next.paths,[b])
  assert.equal(released(),1)
  await second.proceed(next.token)
  await f.pending(3)
  assert.equal(released(),2)
  assert.equal(f.calls.filter(c=>c.task.run===old.run).length,1)
  assert.equal(f.db.detail(old.thread).status,'interrupted')
})

test('a directory never substitutes for an unknown list of files',async t=>{
  const {interrupt,request,released}=setup(t)
  await interrupt('src 目录')
  const plan=await request(['src'])
  const result=await plan.proceed()
  assert.equal(result.fileReview,undefined)
  assert.equal(result.fileBlock.code,'scope')
  assert.match(result.fileBlock.reason,/具体文件/)
  assert.equal(plan.rows().length,0)
  assert.equal(released(),0)
})

test('a directory over known same-session files binds the review to each child metadata snapshot',async t=>{
  const {repo,interrupt,request,released}=setup(t)
  await interrupt(a+' 和 '+b)
  const plan=await request(['src'])
  const one=(await plan.proceed()).fileReview
  assert.deepEqual(one.paths,[a,b])
  writeFileSync(join(repo,b),'the payment file changed')
  const two=(await plan.proceed(one.token)).fileReview
  assert.notEqual(one.token,two.token)
  assert.equal(released(),0)
  await plan.proceed(two.token)
  assert.equal(plan.rows().length,1)
  assert.equal(released(),2)
})

test('a broad new claim cannot expose another session’s file list or run id',async t=>{
  const {interrupt,request,released}=setup(t)
  const old=await interrupt(a+' 和 '+b,'other')
  const plan=await request(['src'])
  const {fileBlock}=await plan.proceed()
  assert.deepEqual(fileBlock.owners,[])
  assert.deepEqual(fileBlock.paths,['src'])
  for(const privateValue of [a,b,old.run])assert.ok(!JSON.stringify(fileBlock).includes(privateValue))
  assert.equal(released(),0)
})

test('changing a proposed file into a directory does not release its descendants',async t=>{
  const {repo,interrupt,request,released}=setup(t)
  await interrupt(a)
  const plan=await request([a])
  const {fileReview}=await plan.proceed()
  renameSync(join(repo,a),join(repo,a+'.old'))
  mkdirSync(join(repo,a))
  writeFileSync(join(repo,a,'sub.js'),'new')
  const result=await plan.proceed(fileReview.token)
  assert.equal(result.fileBlock.code,'scope')
  assert.equal(plan.rows().length,0)
  assert.equal(released(),0)
})

test('rollback of a failed claim also restores all approved paths and the audit log',async t=>{
  const {f,interrupt,request,released}=setup(t)
  await interrupt(a+' 和 '+b)
  const plan=await request([a,b])
  const {fileReview}=await plan.proceed()
  f.db.db.exec(`CREATE TEMP TRIGGER scope_fail BEFORE INSERT ON group_workflow_runs
    BEGIN SELECT RAISE(ABORT,'simulated failure after reserveWriter'); END`)
  await plan.proceed(fileReview.token)
  assert.equal(released(),0)
  assert.equal(f.db.get("SELECT count(*) n FROM events WHERE action='核对并解除中断占用'").n,0)
  assert.equal(plan.rows().length,0)
})

test('an orphan write marker still requests a readback when the owner no longer holds a live claim',async t=>{
  const {f,owner,request,released}=setup(t)
  const old=await owner(a,'other')
  await f.deliver(old,'已完成')
  f.db.sql(`INSERT INTO group_writer_checks(session,run,root,aliases)
    SELECT 'other',NULL,root,aliases FROM group_writer_claims WHERE run=?`,old.run)
  const plan=await request([a])
  const {fileBlock}=await plan.proceed()
  assert.equal(fileBlock.code,'readback')
  assert.equal(fileBlock.sameSession,false)
  assert.deepEqual(fileBlock.owners,[])
  assert.equal(plan.rows().length,0)
  assert.equal(released(),0)
})
