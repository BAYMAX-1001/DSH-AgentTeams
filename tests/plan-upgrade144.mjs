// node tests/plan-upgrade144.mjs [path/to/previous/plugin]
// Deliberately outside *.test.mjs: release validation needs the previous
// package. Only its source is copied, never a workspace or a user database.
import assert from 'node:assert/strict'
import {copyFileSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {setImmediate as tick} from 'node:timers/promises'

const fromHere=path=>fileURLToPath(new URL(path,import.meta.url))
const previous=process.argv[2]?resolve(process.argv[2]):fromHere('../../plugin/')
const current=fromHere('../plugin/')
const version=path=>JSON.parse(readFileSync(join(path,'package.json'),'utf8')).version
const load=(dir,file)=>import(pathToFileURL(join(dir,file)).href)
const root=mkdtempSync(join(tmpdir(),'plan-upgrade144-'))
const old=join(root,'plugin')
let cleanup

// Keep the same in-memory DSH session and simulated provider. Reopen every
// SQLite/plugin object using the target package, including recovery jobs.
async function reopen(f,dir){
  const {ctx,path,main}=f,runtime=f.flow.runtime
  const [{Store},{Flow},{TeamRoom},{TaskWindows},{MemberHealth},{installPolicy}]=await Promise.all(
    ['store','flow','teamroom','task-windows','member-health','policy'].map(name=>load(dir,name+'.js')))
  f.dispatch.close()
  f.dispose()
  await f.flow.close()
  await f.flow.health.close()
  await f.room.close()
  f.db.close()
  const db=f.db=new Store(path)
  const flow=f.flow=new Flow(db,runtime)
  const room=f.room=new TeamRoom(db,runtime,{},ctx)
  room.flow=flow
  flow.team=room
  flow.windows=new TaskWindows(flow,room.workspace)
  flow.health=new MemberHealth(room)
  f.dispatch=room.group.dispatch
  installPolicy(ctx,db)
  f.dispose=room.group.install(main)
  await flow.recover()
  await f.dispatch.recover()
  await room.group.workflow.recover()
  await tick()
}

async function validate(){
  const legacy=version(previous)==='0.143.3'
  assert.ok(legacy||version(previous)==='0.144.0','pass a v0.143.3 or v0.144.0 plugin directory as argv[2]')
  mkdirSync(old)
  for(const entry of readdirSync(previous,{withFileTypes:true})){
    if(entry.isFile()&&(entry.name.endsWith('.js')||entry.name==='package.json'))
      copyFileSync(join(previous,entry.name),join(old,entry.name))
  }
  assert.equal(version(old),legacy?'0.143.3':'0.144.0')
  assert.equal(version(previous),version(old),'the deployed package changed while it was being copied')
  const harness=join(root,'tests')
  mkdirSync(harness)
  // Preserve the original relative imports so seeding really runs the previous version.
  copyFileSync(fromHere('./dispatch-fixture.mjs'),join(harness,'dispatch-fixture.mjs'))
  const {fixture}=await load(harness,'dispatch-fixture.mjs')
  const f=fixture({after(fn){cleanup=fn}})
  const scope={session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true}
  const act=(op,args={})=>f.room.group.workflow.act({...scope,op,...args})
  const list=async()=> (await f.room.sessionInfo('main')).workflows
  const read=async id=>(await list()).find(w=>w.id===id)
  const task=(id,member,task,after=[])=>({id,member,phase:id,task,after})
  const limited=f.db.profiles().find(p=>p.id===f.b)
  f.db.save({...limited,policy:'read',allowDelegate:false},f.models)
  const permissions=()=>{
    const snap=f.db.snapshot(f.team,'main',scope.bindingId)
    return {approval:snap.approval,leader:snap.leader,agents:snap.agents.map(
      ({id,policy,allowDelegate,tools,teamGrant,sessionGrant})=>({id,policy,allowDelegate,tools,teamGrant,sessionGrant}))}
  }
  const granted=permissions()
  assert.equal(granted.agents.find(p=>p.id===f.b).allowDelegate,false)
  const oldDraft=await act('draft',{goal:'待确认 · 核对税率',tasks:[task('T',f.b,'核对税率')]})
  const draft=await act('draft',{goal:'逐步核对订单',tasks:[
    task('A',f.a,'核对订单号'),task('B',f.b,'复查订单金额',['A'])]})
  await act('confirm',{...draft,stepwise:true})
  await f.pending(1)
  const first=(await read(draft.id)).tasks[0]
  await f.deliver(first,'第一轮核对完成。')
  const action=async(op,args={})=>{
    const {id,version}=await read(draft.id)
    return act(op,{id,version,phase:'A',...args})
  }
  const preview=await action('previewRerun',{run:first.run,includeSource:true})
  await act('rerun',preview)
  await f.pending(2)
  const second=(await read(draft.id)).tasks[0]
  await f.deliver(second,'第二轮已核对订单号。')
  const {stamp,revision}=(await read(draft.id)).focus
  await action('acceptStep',{stamp,revision})
  const signed=await read(draft.id)
  assert.equal(signed.focus.accepted,true)
  assert.equal(signed.focus.next[0].id,'B')
  const history=async()=> (await action('history')).rounds.map(r=>[r.round,r.tasks[0].run,r.tasks[0].status])
  const expected=[[2,second.run,'done'],[1,first.run,'done']]
  assert.deepEqual(await history(),expected)
  const jobs=()=>f.db.all('SELECT run,thread FROM jobs ORDER BY run')
  const baseline=jobs()
  assert.equal(baseline.length,2)
  const unique=()=>f.db.all('PRAGMA index_list(group_workflow_focus)').find(r=>r.name==='focus_by_binding').unique
  assert.equal(unique(),legacy?1:0)
  const drafts=[oldDraft]
  for(const [dir,phase] of [[current,'upgrade'],[old,'rollback'],[current,'re-upgrade']]){
    await reopen(f,dir)
    assert.equal(f.room.workspace.route('main').bindingId,scope.bindingId)
    assert.deepEqual(permissions(),granted)
    assert.equal(unique(),0)
    const plan=await read(draft.id)
    assert.deepEqual([plan.id,plan.version,plan.anchor],[signed.id,signed.version,signed.anchor])
    assert.deepEqual([plan.focus.phase,plan.focus.stamp,plan.focus.revision,plan.focus.accepted],
      ['A',signed.focus.stamp,signed.focus.revision,true])
    assert.equal(plan.focus.next[0].id,'B')
    assert.ok(!plan.tasks[1].run)
    assert.deepEqual(await history(),expected)
    await assert.rejects(action('history',{session:'other',bindingId:f.room.workspace.route('other').bindingId}))
    if(dir===current){
      assert.equal(plan.policy.stepwise,true)
      assert.equal(plan.policy.source,legacy?'legacy':signed.policy.source)
    }
    if(phase==='upgrade')drafts.push(await act('draft',{goal:'新版待确认 · 核对发票',
      stepwise:true,tasks:[task('T',f.b,'核对发票')]}))
    for(const [i,{id,version}] of drafts.entries()){
      const pending=await read(id)
      assert.equal(pending.version,version)
      assert.equal(pending.draft[0].task,i?'核对发票':'核对税率')
      assert.equal(pending.tasks.length,0)
      if(i&&dir===current)assert.equal(pending.policy.stepwise,true)
    }
    await tick()
    assert.deepEqual(jobs(),baseline)
    assert.equal(f.calls.length,2)
    assert.equal(f.db.get('PRAGMA integrity_check').integrity_check,'ok')
    console.log(phase,version(dir),'OK · 2 drafts, 2 history rounds, signed step, scoped permissions, 0 new jobs')
  }
}

try{await validate()}finally{
  try{await cleanup?.()}finally{rmSync(root,{recursive:true,force:true})}
}
