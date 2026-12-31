// DSH_BIN=/path/to/@deepseek-ai/dsh/lib/bin.js node --test tests/external-files33.mjs
// Real workflow-ptc, fixed provider, group_plan, SQLite, compaction and file
// tools. The fixture supplies offline model replies and a private workspace.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {existsSync,readFileSync,realpathSync,writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
import test from 'node:test'
import {setImmediate as tick,setTimeout as delay} from 'node:timers/promises'
import {createScriptEngine} from '../plugin/external-script.js'
import {ExternalWorkflows} from '../plugin/external-workflows.js'
import {nativePlanRunner} from '../plugin/native-workflow.js'
import {providerName} from '../plugin/native-workflow-provider.js'
import {installPolicy} from '../plugin/policy.js'
import {workerHost} from './compaction-host.mjs'
import {mergeHost} from './merge-host-fixture.mjs'

assert.ok(process.env.DSH_BIN,'Set DSH_BIN to the local DSH entry point')
const load=createRequire(resolve(process.env.DSH_BIN))
const anchor=load.resolve('@deepseek-ai/dsh/package.json')
const rounds=Number(process.env.EXTERNAL_FILE_ROUNDS??12)
assert.ok(Number.isInteger(rounds)&&rounds>=2&&rounds<=50,'EXTERNAL_FILE_ROUNDS must be 2..50')
const restartEvery=Math.min(4,Math.floor(rounds/2))
const file='src/orders.txt'
const format=lines=>lines.join('\n')+'\n'
const members=['甲','乙','丙']

async function connect(f,trace){
  const {Context}=load('@deepseek-ai/cordis')
  const ctx=new Context()
  ctx.provide('profileContext',{installAnchor:anchor})
  ctx.provide('workingDirectory',{ensure:async agent=>{assert.equal(agent,f.main);return f.repo}})
  ctx.provide('sandboxPolicy',{defaultMode:'read-only',resolve({session}){
    assert.equal(session,f.main.session)
    return {mode:'read-only',workspaceRoot:f.repo,sessionId:session.id}
  }})
  ctx.provide('sessionProjections',{register:async()=>({stateOf:()=>({})})})
  ctx.provide('agents',f.ctx.agents)
  for(const name of ['fs-local','subprocess-local','sandbox-local','ptc-runtime-node','subagent'])
    await ctx.plugin(load('@deepseek-ai/dsh-'+name).default,{})
  ctx.on('workflow/start',({id,meta})=>trace.starts.push({id,name:meta.name}))
  ctx.on('workflow/end',({id},result)=>{
    trace.ends.push({id,...result})
    if(result.stopReason!=='completed')console.error(result)
  })
  ctx.on('subagent/start',({id,provider,parentSessionId})=>trace.children.push({id,provider,parentSessionId}),{global:true})
  const runner=f.flow.runtime.nativeWorkflow=nativePlanRunner(ctx,f.db)
  const ext=f.room.group.external=new ExternalWorkflows(f.room.group,{engine:createScriptEngine(ctx)})
  await tick()
  assert.ok(ext.engine.get())
  return async()=>{
    await ext.close()
    await runner.close()
    await ctx.fiber.dispose()
    trace.stats.push(runner.stats())
  }
}

// Keep HEAD, index, working copy and untracked content distinct throughout
// the run. Never pick up a caller's GIT_DIR, index, credentials or hooks.
function prepare(f,git){
  const notes=join(f.repo,'notes.txt'),index=join(f.repo,'.git','index')
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^GIT_/i.test(key)))
  Object.assign(env,{GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:join(f.path,'empty-config')})
  const root=realpathSync.native(f.repo).replaceAll('\\','/')
  const run=(...args)=>execFileSync('git',['-c','safe.directory='+root,'-c','core.autocrlf=false',...args],
    {cwd:f.repo,env,windowsHide:true,encoding:'utf8'})
  let head,bytes
  if(git){
    const base=f.text()
    run('init','-q','--template=')
    writeFileSync(f.pathname,'original\n')
    run('add','--',file)
    run('-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','baseline')
    head=run('rev-parse','HEAD')
    writeFileSync(f.pathname,'staged\n')
    run('add','--',file)
    bytes=readFileSync(index)
    writeFileSync(f.pathname,base)
  }
  writeFileSync(notes,'保留本地笔记 🐟\n')
  return final=>{
    assert.equal(readFileSync(notes,'utf8'),'保留本地笔记 🐟\n')
    if(!git)return assert.equal(existsSync(join(f.repo,'.git')),false)
    assert.deepEqual(readFileSync(index),bytes)
    assert.equal(existsSync(index+'.lock'),false)
    if(final){
      assert.equal(run('rev-parse','HEAD'),head)
      assert.equal(run('show',':'+file),'staged\n')
    }
  }
}

async function until(f,predicate){
  const runner=f.flow.runtime.nativeWorkflow
  for(const end=Date.now()+20000;Date.now()<end;){
    const {fallback,failed}=runner.stats()
    if(fallback)assert.fail(JSON.stringify(f.db.all("SELECT detail FROM events WHERE action='沿用固定成员调度'")))
    assert.equal(failed,0)
    const failure=f.db.get("SELECT name,status,message FROM group_external_runs WHERE status='failed'")
    assert.equal(failure,undefined,JSON.stringify(failure))
    if(predicate())return
    await delay(10)
  }
  assert.fail(JSON.stringify({stats:runner.stats(),external:f.db.all("SELECT name,status,message FROM group_external_runs WHERE status<>'done'"),calls:f.calls.length,wait:f.db.all('SELECT * FROM group_workflow_wait')}))
}

// Count physical commits separately from tool receipts. A rejected edit
// cannot briefly mutate the file, even if later writes restore its contents.
function observeWrites(f){
  let version,commits=0
  for(const op of ['writeText','editText']){
    const write=f.fs[op].bind(f.fs)
    f.fs[op]=async(path,body,expected,...rest)=>{
      assert.ok(expected?.version)
      if(version)assert.equal(expected.version,version)
      const result=await write(path,body,expected,...rest)
      version=result.version
      assert.ok(version)
      commits++
      return result
    }
  }
  return ()=>commits
}

const name='分区更新'
const script=`
phase('并行写入')
const {workers,version}=args.params
const receipts=await parallel(workers.map((member,i)=>()=>agent({
  id:'W'+i,member,task:'修改 src/orders.txt 的 '+member+' 行，版本号 '+version
})))
if(receipts.some(text=>!text.includes('已完成修改并核对')))throw Error('写入未核对')
if(workers.length===1)return '单项完成 '+version
phase('独立验收')
const answer=await agent({id:'verify',member:'丁',task:'只读核对 src/orders.txt 的版本 '+version+'，验证 '+workers.join('、')+' 的修改是否全部保留。'})
return '核对 '+version+' · '+answer
`
function act(f,p){
  return f.room.group.external.act({session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,...p})
}
function run(f,requestId){
  return f.db.get('SELECT * FROM group_external_runs WHERE requestId=?',requestId)
}

async function launch(f,entry,r){
  const input=workers=>JSON.stringify({workers,version:r+1})
  const fromPanel={op:'run',id:entry.id,version:entry.version,input:input(members.slice(0,2)),requestId:'pair-'+r}
  const fromChat={op:'command',text:'使用「'+name+'」工作流，'+input(members.slice(2)),requestId:'single-'+r}
  // A retried submit must never start a second plan or consume an additional slot.
  const launches=await Promise.all([fromChat,fromPanel,fromPanel,fromChat].map(p=>act(f,p)))
  assert.equal(launches[0].matched,true)
  assert.equal(launches[0].run,launches[3].run)
  assert.equal(launches[1].run,launches[2].run)
  assert.notEqual(launches[0].run,launches[1].run)
  await until(f,()=>f.calls.length>=r*4+3)
  const pair=run(f,fromPanel.requestId),single=run(f,fromChat.requestId)
  assert.ok(pair.planId&&single.planId&&pair.planId!==single.planId)
  return [pair,single]
}

async function work(t,f,lines,calls,round,counts){
  const actors=calls.map(({task})=>f.agent({run:task.run}))
  const hosts=await Promise.all(calls.map(call=>workerHost(t,f,call)))
  hosts.forEach((h,i)=>{actors[i].session.snapshotEvents=()=>h.session.snapshotEvents()})
  const read=()=>Promise.all(actors.map(async actor=>{
    const result=await f.ok(actor,'read')
    assert.deepEqual(result.meta.lines.map(line=>line.text),lines)
    counts.reads++
  }))
  const compact=()=>Promise.all(hosts.map(async h=>{
    if(h.requests.length)h.chunks()
    assert.ok(await h.compact())
    assert.equal(h.session.deriveMessages()[0].source.kind,'compact-checkpoint')
    counts.compactions++
  }))
  try{
    await read()
    await compact()
    // One overlapping write wins. Losers must reread before submitting
    // disjoint changes, even when the original prompt has been compacted.
    if(round%3===0){
      const results=await Promise.all(actors.map((actor,i)=>f.run(actor,'edit',
        {old_string:lines[1],new_string:'hot='+round+'-'+i})))
      const winners=results.flatMap((r,i)=>r.isError?[]:[i])
      assert.equal(winners.length,1)
      lines[1]='hot='+round+'-'+winners[0]
      assert.equal(f.text(),format(lines))
      const rejected=[]
      results.forEach((r,i)=>{
        if(r.isError){
          assert.match(r.error.message,/冲突|同一位置|重叠/)
          rejected.push(calls[i].task.run)
        }
      })
      assert.deepEqual(f.db.all('SELECT run FROM group_merge_conflicts').map(r=>r.run).sort(),rejected.sort())
      counts.conflicts+=rejected.length
      counts.writes++
      await read()
    }
    const next=[...lines]
    await Promise.all(actors.map(async(actor,i)=>{
      const row=i+2
      next[row]=members[i]+'='+(round+1)
      if((round+i)%2)await f.ok(actor,'write',{content:format(lines.with(row,next[row]))})
      else await f.ok(actor,'edit',{old_string:lines[row],new_string:next[row]})
      counts.writes++
    }))
    assert.equal(f.text(),format(next))
    await compact()
    lines.splice(0,lines.length,...next)
    await read()
    await Promise.all(calls.map(async({task})=>{
      const result=await f.deliver({run:task.run,thread:task.id},'已完成修改并核对。')
      assert.equal(result.status,'done')
    }))
  }finally{
    for(const h of hosts){
      h.dispose()
      f.ctx.agents.delete(h.session.id)
      await h.ctx.fiber.dispose()
    }
  }
}

for(const git of [false,true])test('external PTC concurrent file writers across independent plans, compaction and restart · Git '+git,
  {timeout:480000},async t=>{
  const lines=['dirty=local','hot=original',...members.map(name=>name+'=0'),'边界 🐟']
  const f=await mergeHost(t,{file,base:format(lines)})
  const checkRepo=prepare(f,git)
  const commits=observeWrites(f)
  const trace={starts:[],ends:[],children:[],stats:[]},plans=new Set()
  const counts={reads:0,writes:0,conflicts:0,compactions:0,restarts:0}
  await f.end('已核对订单。')
  let close=await connect(f,trace)
  try{
    const draft=(await act(f,{op:'save',name,source:script})).item
    assert.equal(draft.enabled,false)
    const entry=(await act(f,{op:'toggle',id:draft.id,version:draft.version,enabled:true})).item
    for(let r=0;r<rounds;r++){
      const [pair,single]=await launch(f,entry,r)
      const first=pair.planId,second=single.planId
      plans.add(first).add(second)
      assert.equal(plans.size,3*r+2)
      const calls=f.calls.slice(r*4).sort((a,b)=>members.indexOf(a.member.name)-members.indexOf(b.member.name))
      assert.deepEqual(calls.map(c=>c.member.name),members)
      assert.deepEqual(calls.map(c=>c.task.planId),[first,first,second])
      assert.equal(f.flow.runtime.nativeWorkflow.stats().active,2)
      const restart=(r+1)%restartEvery===0&&r+1<rounds
      // Freeze script advancement before delivery. Reopen SQLite after the
      // writes commit but before any script has consumed those receipts.
      if(restart)await f.room.group.external.close()
      await work(t,f,lines,calls,r,counts)
      // On slow hosts the scheduler may have already started the verifier. Only frozen rounds must drain to zero here.
      if(restart)await until(f,()=>f.flow.runtime.nativeWorkflow.stats().active===0)
      await until(f,()=>[first,second].every(id=>f.room.group.workflow.read(id).state==='done'))
      assert.equal(commits(),counts.writes)
      for(const table of ['group_writer_queue','group_writer_checks','group_merge_conflicts','group_stage_changes'])
        assert.equal(f.db.get('SELECT count(*) n FROM '+table).n,0,table)
      assert.equal(f.db.get("SELECT count(*) n FROM jobs WHERE json_extract(payload,'$.nativePending') IS NOT NULL").n,0)
      checkRepo()
      if(restart){
        await close()
        await f.restart()
        installPolicy(f.ctx,f.db,f.flow.health)
        close=await connect(f,trace)
        await f.room.group.plan.recover()
        counts.restarts++
        assert.equal(f.calls.length,r*4+3)
        assert.equal(f.text(),format(lines))
      }
      f.room.group.external.recover()
      await until(f,()=>f.calls.length>=r*4+4)
      const verify=f.calls[r*4+3]
      assert.equal(verify.member.name,'丁')
      const last=run(f,pair.requestId).planId
      assert.equal(verify.task.planId,last)
      plans.add(last)
      assert.equal(plans.size,3*(r+1))
      const check=await f.ok(f.agent({run:verify.task.run}),'read')
      counts.reads++
      assert.deepEqual(check.meta.lines.map(line=>line.text),lines)
      assert.equal((await f.deliver({run:verify.task.run,thread:verify.task.id},'全部保留。')).status,'done')
      await until(f,()=>f.flow.runtime.nativeWorkflow.stats().active===0&&f.room.group.workflow.read(last).state==='done')
      f.room.group.external.recover()
      await until(f,()=>[pair,single].every(row=>run(f,row.requestId).status==='done'))
      assert.equal(run(f,pair.requestId).message,'核对 '+(r+1)+' · 全部保留。')
      assert.equal(run(f,single.requestId).message,'单项完成 '+(r+1))
      assert.equal(f.db.get('SELECT count(*) n FROM group_external_waves WHERE receipts IS NULL').n,0)
      assert.equal(commits(),counts.writes)
      assert.equal(f.calls.length,(r+1)*4)
    }
  }finally{await close()}
  checkRepo(true)
  const total=rounds*4
  const sum=key=>trace.stats.reduce((n,s)=>n+s[key],0)
  assert.equal(sum('batches'),plans.size)
  assert.equal(sum('admitted'),total)
  assert.equal(sum('started'),total)
  assert.equal(sum('completed'),total)
  assert.equal(sum('fallback'),0)
  assert.equal(sum('failed'),0)
  const batches=trace.starts.filter(s=>s.name==='agent-teams-batch')
  const scripts=trace.starts.filter(s=>s.name==='team-script')
  assert.equal(batches.length,plans.size)
  assert.equal(scripts.length,rounds*5)
  assert.equal(trace.ends.length,batches.length+scripts.length)
  assert.ok(trace.ends.every(r=>r.stopReason==='completed'))
  assert.equal(trace.children.length,total)
  assert.equal(new Set(trace.children.map(c=>c.id)).size,total)
  assert.ok(trace.children.every(c=>c.provider===providerName&&c.parentSessionId==='main'))
  assert.equal(f.calls.length,total)
  assert.equal(new Set(f.calls.map(c=>c.task.run)).size,total)
  const audit=f.db.all("SELECT thread,action,detail FROM events WHERE action LIKE '原生工作流%' OR action='沿用固定成员调度' ORDER BY rowid")
  assert.equal(audit.length,2*total)
  const ids=new Set()
  for(const id of plans){
    assert.equal(f.room.group.workflow.read(id).state,'done')
    const jobs=f.room.group.workflow.runs(id)
    const batch=new Set()
    for(const {thread} of jobs){
      const rows=audit.filter(r=>r.thread===thread)
      assert.deepEqual(rows.map(r=>r.action),['原生工作流启动','原生工作流回执'])
      const run=rows[0].detail.split(' · ')[1]
      assert.equal(rows[0].detail,id+' · '+run)
      assert.equal(rows[1].detail,id+' · '+run+' · 已返回')
      batch.add(run)
    }
    assert.equal(batch.size,1)
    const [run]=batch
    ids.add(run)
    assert.ok(trace.starts.some(s=>s.id===run&&s.name==='agent-teams-batch'))
    const end=trace.ends.find(s=>s.id===run)
    assert.equal(end.stopReason,'completed')
    assert.equal(end.agentsStarted,jobs.length)
  }
  assert.equal(ids.size,plans.size)
  assert.equal(f.db.get('PRAGMA integrity_check').integrity_check,'ok')
  t.diagnostic(JSON.stringify({git,rounds,plans:plans.size,batches:batches.length,scriptPasses:scripts.length,nativeStarts:sum('started'),
    completed:sum('completed'),fallback:sum('fallback'),...counts}))
})
