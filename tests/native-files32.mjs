// DSH_BIN=/path/to/@deepseek-ai/dsh/lib/bin.js node --test tests/native-files32.mjs
// Real workflow-ptc, fixed provider, group_plan, SQLite, compaction and file
// tools. The fixture supplies offline model replies and a private workspace.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {existsSync,readFileSync,realpathSync,writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
import test from 'node:test'
import {setImmediate as tick,setTimeout as delay} from 'node:timers/promises'
import {observeTeamInput} from '../plugin/group-input.js'
import {nativePlanRunner} from '../plugin/native-workflow.js'
import {providerName} from '../plugin/native-workflow-provider.js'
import {installPolicy} from '../plugin/policy.js'
import {workerHost} from './compaction-host.mjs'
import {mergeHost} from './merge-host-fixture.mjs'

assert.ok(process.env.DSH_BIN,'Set DSH_BIN to the local DSH entry point')
const load=createRequire(resolve(process.env.DSH_BIN))
const anchor=load.resolve('@deepseek-ai/dsh/package.json')
const rounds=Number(process.env.NATIVE_FILE_ROUNDS??12)
assert.ok(Number.isInteger(rounds)&&rounds>=2&&rounds<=50,'NATIVE_FILE_ROUNDS must be 2..50')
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
  await tick()
  return async()=>{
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
    if(predicate())return
    await delay(10)
  }
  assert.fail(JSON.stringify({stats:runner.stats(),calls:f.calls.length,wait:f.db.all('SELECT * FROM group_workflow_wait')}))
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

async function plan(f,request,workers){
  f.user(request,'再创建一个计划，派发给'+workers.join('、')+'修改 '+file+' 的版本号。')
  observeTeamInput(f.room.group,f.main.session,f.events.at(-1).data,{warn:assert.fail})
  const tasks=workers.map((member,i)=>({id:'W'+i,member,task:'修改 '+file+' 的 '+member+' 行',writeScopes:[file]}))
  const p=await f.call('group_plan',{op:'draft',goal:'更新订单',tasks})
  const flow=f.room.group.workflow
  if(p.state==='draft')await flow.act({...p,op:'confirm',session:'main',team:f.team,
    bindingId:f.room.workspace.route('main').bindingId,confirmed:true,stepwise:false})
  assert.equal(flow.read(p.id).anchor,'u:'+request)
  await f.end('已安排本次修改。')
  return p.id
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

for(const git of [false,true])test('native group_plan concurrent file writers across restarts · Git '+git,
  {timeout:300000},async t=>{
  const lines=['dirty=local','hot=original',...members.map(name=>name+'=0'),'边界 🐟']
  const f=await mergeHost(t,{file,base:format(lines)})
  const checkRepo=prepare(f,git)
  const commits=observeWrites(f)
  const trace={starts:[],ends:[],children:[],stats:[]},plans=new Set()
  const counts={reads:0,writes:0,conflicts:0,compactions:0,restarts:0}
  await f.end('已核对订单。')
  let close=await connect(f,trace)
  try{
    for(let r=0;r<rounds;r++){
      const first=await plan(f,'pair-'+r,members.slice(0,2))
      const second=await plan(f,'single-'+r,members.slice(2))
      plans.add(first).add(second)
      assert.equal(plans.size,2*(r+1))
      await until(f,()=>f.calls.length>=(r+1)*3)
      const calls=f.calls.slice(r*3).sort((a,b)=>members.indexOf(a.member.name)-members.indexOf(b.member.name))
      assert.deepEqual(calls.map(c=>c.member.name),members)
      assert.deepEqual(calls.map(c=>c.task.planId),[first,first,second])
      assert.equal(f.flow.runtime.nativeWorkflow.stats().active,2)
      await work(t,f,lines,calls,r,counts)
      await until(f,()=>f.flow.runtime.nativeWorkflow.stats().active===0)
      assert.equal(commits(),counts.writes)
      for(const id of [first,second])assert.equal(f.room.group.workflow.read(id).state,'done')
      for(const table of ['group_writer_queue','group_writer_checks','group_merge_conflicts','group_stage_changes'])
        assert.equal(f.db.get('SELECT count(*) n FROM '+table).n,0,table)
      assert.equal(f.db.get("SELECT count(*) n FROM jobs WHERE json_extract(payload,'$.nativePending') IS NOT NULL").n,0)
      checkRepo()
      if((r+1)%restartEvery===0&&r+1<rounds){
        await close()
        await f.restart()
        installPolicy(f.ctx,f.db,f.flow.health)
        close=await connect(f,trace)
        await f.room.group.plan.recover()
        counts.restarts++
        assert.equal(f.calls.length,(r+1)*3)
        assert.equal(f.text(),format(lines))
      }
    }
  }finally{await close()}
  checkRepo(true)
  const total=rounds*3
  const sum=key=>trace.stats.reduce((n,s)=>n+s[key],0)
  assert.equal(sum('batches'),plans.size)
  assert.equal(sum('admitted'),total)
  assert.equal(sum('started'),total)
  assert.equal(sum('completed'),total)
  assert.equal(sum('fallback'),0)
  assert.equal(sum('failed'),0)
  assert.equal(trace.starts.length,plans.size)
  assert.equal(trace.ends.length,plans.size)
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
  t.diagnostic(JSON.stringify({git,rounds,plans:plans.size,batches:trace.starts.length,nativeStarts:sum('started'),
    completed:sum('completed'),fallback:sum('fallback'),...counts}))
})
