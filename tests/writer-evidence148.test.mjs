import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {writeFileSync} from 'node:fs'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {item} from './dispatch-fixture.mjs'
import {installPolicy} from '../plugin/policy.js'
import {planContinuations144,continueAction144} from '../frontend/composer/continue-plan.mjs'

const records=f=>f.db.all(`SELECT p.*,e.state,e.run FROM workspace_tool_events e
  LEFT JOIN workspace_write_proofs p ON p.event=e.id WHERE e.name IN ('edit','write') ORDER BY e.id`)
async function one(t){
  const f=await mergeHost(t,{base:'before\n'})
  const [old]=await f.send([item('修改 '+f.file)])
  await f.pending(1)
  const agent=f.agent(old)
  await f.ok(agent,'read')
  return {f,agent,old}
}
for(const method of ['write','edit'])test('native shared '+method+' has byte evidence after restart, no replay',hostOptions,async t=>{
  const {f,agent,old}=await one(t)
  await f.ok(agent,method,method==='write'?{content:'after\n'}:{old_string:'before',new_string:'after'})
  const [proof]=records(f)
  for(const field of ['target','prior','result'])assert.match(proof[field],/^[0-9a-f]{64}$/)
  assert.notEqual(proof.prior,proof.result)
  assert.equal(proof.run,old.run)
  assert.equal(f.db.get('SELECT count(*) n FROM workspace_delivery_operations WHERE event=?',proof.event).n,0)
  await f.restart()
  installPolicy(f.ctx,f.db,f.flow.health)
  await f.room.group.plan.recover()
  const act=body=>f.room.group.workflow.act({session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true,...body})
  const plan=await act({op:'draft',goal:'处理新订单',tasks:[
    {id:'A',task:'更新订单',member:f.b,writeScopes:[f.file]},
    {id:'B',task:'复核',member:f.a,after:['A']}]})
  await act({...plan,op:'confirm',stepwise:false})
  const next=planContinuations144(await f.room.sessionInfo('main')).find(x=>x.w.id===plan.id)
  assert.equal(next.kind,'pending')
  await act(continueAction144(next).body)
  assert.equal(f.db.get("SELECT count(*) n FROM group_workflow_runs WHERE workflow=?",plan.id).n,1)
  assert.equal(f.db.get("SELECT status FROM threads WHERE run=?",old.run).status,'interrupted')
  assert.equal(f.text(),'after\n')
  assert.equal(records(f).length,1)
})
test('new file in the bound repository has a witnessed creation receipt',hostOptions,async t=>{
  const {f,agent}=await one(t)
  await f.ok(agent,'write',{file_path:join(f.repo,'src/new.txt'),content:'new'})
  const [proof]=records(f)
  assert.equal(proof.prior,'missing')
  assert.match(proof.result,/^[0-9a-f]{64}$/)
})
for(const kind of ['failed','unobserved','drift','sensitive'])test('no shared receipt for '+kind,hostOptions,async t=>{
  const {f,agent}=await one(t)
  if(kind==='failed'){
    assert.ok((await f.run(agent,'edit',{old_string:'missing',new_string:'none'})).isError)
  }else if(kind==='sensitive'){
    await f.ok(agent,'write',{file_path:join(f.repo,'.env'),content:'fixture'})
  }else{
    const observed=f.hooks['fs/observed']
    f.hooks['fs/observed']=(...args)=>{
      if(args[2]?.name==='write'){
        if(kind==='unobserved')return
        writeFileSync(f.pathname,'external\n')
      }
      return observed(...args)
    }
    const outcome=await f.run(agent,'write',{content:'after\n'})
    if(kind==='drift'){
      // Even a native success cannot publish a body changed during commit.
      assert.equal(outcome.isError,true)
      assert.match(outcome.error.message,/落盘内容与校验结果不一致/)
      assert.equal(f.text(),'external\n')
      assert.ok(f.db.get('SELECT 1 FROM group_merge_conflicts WHERE path=?',f.file))
    }else assert.equal(outcome.isError,false)
  }
  assert.equal(records(f).length,1)
  assert.equal(records(f)[0].result,null)
})

for(const method of ['write','edit'])test('native '+method+' rebase has evidence for every successful tool',hostOptions,async t=>{
  const f=await mergeHost(t)
  const jobs=await f.send(['甲','乙'].map((member,i)=>({member,task:'调整第'+(i+1)+'行',writeScopes:[f.file]})))
  await f.pending(2)
  const [a,b]=jobs.map(f.agent)
  await Promise.all([f.ok(a,'read'),f.ok(b,'read')])
  await f.ok(a,'edit',{old_string:'first=1',new_string:'first=10'})
  await f.ok(b,method,method==='write'?{content:'const first=1;\nconst second=20;\n'}:{old_string:'second=2',new_string:'second=20'})
  assert.equal(f.text(),'const first=10;\nconst second=20;\n')
  const proofs=records(f)
  assert.deepEqual(new Set(proofs.map(r=>r.run)),new Set(jobs.map(j=>j.run)))
  assert.ok(proofs.every(r=>r.result&&r.prior!==r.result&&r.state==='done'),JSON.stringify(proofs))
})
