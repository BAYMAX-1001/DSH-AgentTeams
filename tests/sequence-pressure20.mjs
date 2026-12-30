// A new plan can have exactly the same goal, scope and worker as a completed one.
// The next task intentionally edits the very same row that was just delivered.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import test from 'node:test'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {installPolicy} from '../plugin/policy.js'
import {workerHost} from './compaction-host.mjs'

const n=Number(process.env.SEQUENCE_PLANS||24)
const file='src/orders.txt',goal='更新订单',task='修改 '+file
const source=i=>'local=uncommitted\nversion='+i+'\n'
for(const git of [false,true])test('independent sequential plans change one row in one main session · Git '+git,
 {...hostOptions,timeout:240000},async t=>{
  assert.ok(n>1&&n<=100)
  const f=await mergeHost(t,{file,base:source(0)})
  const runGit=(...args)=>execFileSync('git',['-c','safe.directory='+f.repo.replaceAll('\\','/'),...args],
    {cwd:f.repo,windowsHide:true,encoding:'utf8'})
  if(git){runGit('init','-q');runGit('add',file)}
  const index=git&&runGit('ls-files','-s')
  await f.end('已核对订单。')
  const ids=new Set(),starts=new Set()
  let resets=0,compressed=0
  for(let i=0;i<n;i++){
    const member=i%4<2?'甲':'乙'
    f.user('request-'+i,(i?'再创建一个计划':'先创建一个计划')+'，派发给'+member+'修改 '+file+' 的版本号。')
    observeTeamInput(f.room.group,f.main.session,f.events.at(-1).data,{warn:assert.fail})
    const p=await f.call('group_plan',{op:'draft',goal,tasks:[{id:'A',member,task,writeScopes:[file]}]})
    if(p.state==='draft')await f.room.group.workflow.act({...p,op:'confirm',session:'main',team:f.team,
       bindingId:f.room.workspace.route('main').bindingId,confirmed:true})
    assert.ok(!ids.has(p.id));ids.add(p.id)
    await f.pending(i+1)
    assert.equal(f.calls.length,i+1)
    const call=f.calls.at(-1)
    const job={run:call.task.run,thread:call.task.id},actor=f.agent(job)
    assert.equal(call.member.name,member)
    assert.ok(!starts.has(job.run));starts.add(job.run)
    await f.end('已安排本次修改。')
    const h=await workerHost(t,f,call)
    actor.session.snapshotEvents=()=>h.session.snapshotEvents()
    await f.ok(actor,'read')
    assert.equal(f.text(),source(i))
    for(let k=0;k<3;k++){
      if(k)h.chunks()
      assert.ok(await h.compact())
      compressed++
    }
    const args={old_string:'version='+i,new_string:'version='+(i+1)}
    if(i%2)await f.ok(actor,'write',{content:source(i+1)})
    else await f.ok(actor,'edit',args)
    assert.equal(f.text(),source(i+1))
    assert.equal((await f.deliver(job,'修改成功')).status,'done')
    h.dispose()
    assert.equal(f.room.group.workflow.read(p.id).state,'done')
    if((i+1)%4===0&&i+1<n){
      await f.restart()
      installPolicy(f.ctx,f.db,f.flow.health)
      await f.room.group.plan.recover()
      resets++
    }
    assert.equal(f.db.get('SELECT count(*) n FROM group_merge_conflicts').n,0)
    assert.equal(f.db.get('SELECT count(*) n FROM group_writer_checks').n,0)
    assert.equal(f.db.get('SELECT count(*) n FROM group_stage_changes').n,0)
    if(git)assert.equal(runGit('ls-files','-s'),index)
  }
  assert.equal(f.db.get('PRAGMA integrity_check').integrity_check,'ok')
  t.diagnostic(JSON.stringify({git,plans:ids.size,runs:starts.size,resets,compressed,version:n}))
})
