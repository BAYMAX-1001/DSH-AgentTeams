// DSH_BIN=<local DSH entry point> node --test tests/isolated-pressure20.mjs
// ROOM_COUNT=10 ROOM_ROUNDS=6 ROOM_COMPACT=1 ROOM_REPO=both|git|plain ROOM_ON_DEMAND=0|1
import assert from 'node:assert/strict'
import {AsyncLocalStorage} from 'node:async_hooks'
import {execFileSync} from 'node:child_process'
import {existsSync,lstatSync,readFileSync,readdirSync,realpathSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import test from 'node:test'
import {mergeHost} from './merge-host-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {writerWaiting} from '../plugin/group-writers.js'

const sessions=Number(process.env.ROOM_COUNT??10),width=3,total=sessions*width
const rounds=Number(process.env.ROOM_ROUNDS??6)
const onDemand=process.env.ROOM_ON_DEMAND==='1'
const compact=process.env.ROOM_COMPACT??'1',repo=process.env.ROOM_REPO??'both'
assert.ok(process.env.DSH_BIN,'Set DSH_BIN to the local DSH entry point')
assert.ok(Number.isInteger(sessions)&&sessions>=2&&sessions<=40,'ROOM_COUNT must be 2..40')
assert.ok(Number.isInteger(rounds)&&rounds>=1&&rounds<=14,'ROOM_ROUNDS must be 1..14')
assert.ok(['0','1'].includes(compact),'ROOM_COMPACT must be 0 or 1')
assert.ok(['both','git','plain'].includes(repo),'ROOM_REPO must be both, git or plain')
const file='src/orders.txt'
const format=lines=>lines.join('\n')+'\n'
const read=path=>readFileSync(path,'utf8')

// Keep HEAD, index and working copies deliberately distinct, including an
// unrelated dirty file and an untracked file. Ignore any parent Git context.
function prepare(f,base,git){
  const other=join(f.repo,'notes.txt'),extra=join(f.repo,'untracked.txt')
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^GIT_/i.test(key)))
  Object.assign(env,{GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:join(f.path,'empty-config')})
  const root=realpathSync.native(f.repo).replaceAll('\\','/')
  const run=(...args)=>execFileSync('git',['-c','safe.directory='+root,'-c','core.autocrlf=false',...args],
    {cwd:f.repo,env,windowsHide:true,encoding:'utf8'})
  const index=join(f.repo,'.git','index')
  const staged=base.replace('dirty=local','dirty=staged')
  let head,bytes
  if(git){
    run('init','-q','--template=')
    writeFileSync(f.pathname,'original\n')
    writeFileSync(other,'original notes\n')
    run('add','--',file,'notes.txt')
    run('-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','baseline')
    head=run('rev-parse','HEAD')
    writeFileSync(f.pathname,staged)
    run('add','--',file)
    bytes=readFileSync(index)
    writeFileSync(f.pathname,base)
  }
  writeFileSync(other,'local notes\n')
  writeFileSync(extra,'未提交 🐟\n')
  return (final=false)=>{
    assert.equal(read(other),'local notes\n')
    assert.equal(read(extra),'未提交 🐟\n')
    assert.deepEqual(readdirSync(f.repo).sort(),[...git?['.git']:[],'notes.txt','src','untracked.txt'])
    assert.deepEqual(readdirSync(join(f.repo,'src')),['orders.txt'])
    if(git){
      assert.deepEqual(readFileSync(index),bytes)
      assert.equal(existsSync(index+'.lock'),false)
      if(final){
        assert.equal(run('rev-parse','HEAD'),head)
        assert.equal(run('show',':'+file),staged)
      }
    }
  }
}

async function dispatch(f){
  const ws=f.ctx.workspaceRegistry.get(),wf=f.room.group.workflow
  const members=[f.a,f.b,f.db.snapshot(f.team).agents.find(a=>a.name==='丙').id]
  const plans=[]
  for(let i=0;i<sessions;i++){
    const sid=ws.sessionIds[i]||'pressure-'+i
    if(!ws.sessionIds.includes(sid)){
      const session={id:sid,header:{...f.main.session.header,id:sid},snapshotEvents:()=>[]}
      ws.sessionIds.push(sid)
      f.ctx.agents.set(sid,{...f.main,id:sid,session})
      f.room.workspace.usePreset(session,f.team)
    }
    if(i){
      const route=f.room.group.current(sid)
      f.db.tx(()=>saveBinding(f.room,route,{path:f.repo,confirmed:true,scope:'session',
        locationVersion:locations(f.room,route).locationVersion}))
    }
    const act=body=>wf.act({session:sid,team:f.team,bindingId:f.room.workspace.route(sid).bindingId,confirmed:true,...body})
    const tasks=members.map((member,j)=>({member,id:'W'+j,...onDemand?
      {task:'修改订单第'+(i*width+j)+'项'}:{task:'修改 '+file+' 第'+(i*width+j)+'项',writeScopes:[file]}}))
    const draft=await act({op:'draft',goal:'核对订单',tasks})
    await act({...draft,op:'confirm',stepwise:false})
    plans.push({id:draft.id,sid})
  }
  await f.pending(total)
  const jobs=plans.flatMap(({id,sid})=>{
    const runs=wf.runs(id)
    assert.equal(runs.length,width)
    for(const job of runs){
      assert.equal(job.status,'running')
      f.agent(job).session.header.parentSession=sid
    }
    return runs
  })
  const actors=jobs.map(f.agent)
  assert.equal(new Set(actors.map(a=>a.session.id)).size,total)
  assert.equal(new Set(jobs.map(j=>j.run)).size,total)
  return {plans,jobs,actors}
}

async function checkpoints(t,f,actors){
  if(compact==='0')return []
  const {host}=await import('./compaction-host.mjs')
  const {createUserMessage}=await import('@deepseek-ai/dsh-llm')
  // Compact one branch per room, with all other branches still writing.
  return Promise.all(actors.filter((_,i)=>i%width===1).map(async actor=>{
    const call=f.calls.find(c=>c.branch===actor.session.id)
    const initial=createUserMessage({source:{kind:'user',rpcId:call.request},content:[{type:'text',text:call.prompt}]})
    const h=await host(t,{sessionId:call.branch,initial})
    actor.session.snapshotEvents=()=>h.session.snapshotEvents()
    return h
  }))
}

for(const mode of repo==='both'?['git','plain']:[repo])
test('isolated member workspaces under concurrent writes · '+mode,{timeout:300000},async t=>{
  const started=performance.now()
  // Fresh rows ensure a later round can never conceal a lost earlier change.
  const lines=['dirty=local','hot=original',...Array.from({length:total*rounds},(_,i)=>'row['+i+']=old'),'边界 🐟']
  const f=await mergeHost(t,{file,base:format(lines)})
  const checkRepo=prepare(f,format(lines),mode==='git')
  const {plans,jobs,actors}=await dispatch(f)
  const claims=()=>f.db.all('SELECT paths FROM group_writer_claims WHERE onDemand=1').map(r=>JSON.parse(r.paths))
  assert.deepEqual(claims(),onDemand?Array.from({length:total},()=>[]):[])
  const hosts=await checkpoints(t,f,actors)
  const storage=join(f.db.base,'isolated-workspaces')
  const folders=new Map()
  let prior,commits=0,conflicts=0,compactions=0,peakDrafts=0
  const changes=new Map(),active=new AsyncLocalStorage()
  // Observe the real file operation while the isolated copy still exists.
  // Match the draft to a submitted proposal independently of scheduler order.
  for(const method of ['writeText','editText']){
    const native=f.fs[method].bind(f.fs)
    f.fs[method]=async(target,body,expected,...rest)=>{
      const homes=readdirSync(storage)
      peakDrafts=Math.max(peakDrafts,homes.length)
      const proposal=active.getStore()
      const staged=new Set()
      for(const home of homes){
        const path=join(storage,home,'files',file)
        assert.equal(lstatSync(path).nlink,1)
        const draft=changes.get(read(path))
        assert.ok(draft&&!staged.has(draft),'unrecognized or duplicate private draft')
        staged.add(draft)
        if(folders.has(draft.lane))assert.equal(home,folders.get(draft.lane))
        folders.set(draft.lane,home)
      }
      assert.ok(staged.has(proposal),'missing isolated draft for the committing member')
      const {row,value,old}=proposal
      assert.equal(lines[row],old,'repeated physical mutation of one row')
      assert.equal(f.text(),format(lines))
      assert.ok(expected?.version)
      if(prior)assert.equal(expected.version,prior)
      if(!commits)await Promise.all(hosts.map(async h=>{
        const result=await h.compact()
        assert.ok(result?.shadowedSeqs.includes(h.session.eventAt(1).seq))
        assert.equal(h.session.deriveMessages()[0].source.kind,'compact-checkpoint')
        compactions++
      }))
      const next=await native(target,body,expected,...rest)
      prior=next.version
      assert.ok(prior)
      lines[row]=value
      assert.equal(f.text(),format(lines),'a transient write lost another change')
      proposal.saved=true
      commits++
      return next
    }
  }
  function drained(){
    assert.deepEqual(readdirSync(storage),[],'isolated workspace was not disposed')
    for(const table of ['group_writer_queue','group_writer_checks','group_main_writes'])
      assert.equal(f.db.get('SELECT count(*) n FROM '+table).n,0,table)
    for(const job of jobs)assert.equal(writerWaiting(f.db,job.run),undefined)
    assert.equal(f.calls.length,total)
    assert.equal(f.text(),format(lines))
    checkRepo()
  }
  // In the middle of the run all rooms contest one cell. A fresh read and
  // disjoint correction by every loser must clear only its own conflict.
  for(let n=0;n<=rounds;n++){
    const collide=n===Math.floor(rounds/2),signal=AbortSignal.timeout(90000)
    await Promise.all(actors.map(async actor=>{
      const result=await f.ok(actor,'read',{},signal)
      assert.deepEqual(result.meta.lines.map(line=>line.text),lines)
    }))
    changes.clear()
    const round=n-Number(n>Math.floor(rounds/2))
    for(let i=0;i<total;i++){
      const lane=(i+n)%total,row=collide?1:2+round*total+lane
      const old=lines[row],value=old.split('=')[0]+'=done_'+n+'_'+lane
      changes.set(format(lines.with(row,value)),{lane,row,old,value})
    }
    const before=commits
    const replies=await Promise.all([...changes].map(async([content,p])=>{
      const edit=(n+p.lane)%2
      const result=await active.run(p,()=>f.run(actors[p.lane],edit?'edit':'write',
        edit?{old_string:p.old,new_string:p.value}:{content},signal))
      return {...p,result}
    }))
    const rejected=[]
    for(const {lane,result,saved} of replies){
      if(result.isError){
        assert.ok(collide,result.error?.message)
        assert.match(result.error?.message||'',/冲突|同一位置|重叠/)
        rejected.push(jobs[lane].run)
      }
      assert.equal(result.isError,!saved,'receipt must agree with physical commit')
    }
    assert.equal(commits-before,collide?1:total)
    assert.equal(rejected.length,collide?total-1:0)
    conflicts+=rejected.length
    assert.deepEqual(f.db.all('SELECT run FROM group_merge_conflicts').map(r=>r.run).sort(),rejected.sort())
    drained()
  }
  assert.equal(new Set(folders.values()).size,total,'every branch has an independent directory')
  assert.ok(peakDrafts>=Math.min(total,64),'concurrent proposals must coexist up to the staging limit')
  assert.equal(compactions,compact==='1'?sessions:0)
  if(onDemand)assert.deepEqual(claims(),Array.from({length:total},()=>[file]))
  await Promise.all(jobs.map(async job=>assert.equal((await f.deliver(job,'已核对修改')).status,'done')))
  for(const plan of plans)assert.equal(f.room.group.workflow.read(plan.id).state,'done')
  drained()
  checkRepo(true)
  assert.equal(f.db.get('PRAGMA quick_check').quick_check,'ok')
  t.diagnostic(JSON.stringify({mode,onDemand,sessions,branches:total,rounds,commits,conflicts,compactions,
    workspaces:folders.size,peakDrafts,elapsedMs:Math.round(performance.now()-started)}))
})
