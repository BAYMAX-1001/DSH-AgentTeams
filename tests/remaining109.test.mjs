import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {composeClient} from '../frontend/build.mjs'
import {fixture,item} from './dispatch-fixture.mjs'
import {agentPresetId} from '../plugin/presets.js'
import {writeCheckpoint} from '../plugin/write-proof.js'
import {fileVeto} from '../plugin/policy.js'
import {Notice} from '../plugin/store.js'

const scope='只整理检查结论，不重复原步骤'
const operation={op:'remaining',text:scope,confirmed:true,reviewed:true}
const info=async(f,job)=>(await f.room.sessionInfo('main')).projects.find(p=>p.run===job.run)
function actor(f,call,events=[]){
  const {task,branch,member,signal}=call,root=f.db.detail(task.id).cwd
  const session={id:branch,header:{id:branch,origin:'side',parentSession:'main',cwd:root,
    agentPreset:agentPresetId(member.id)},snapshotEvents:()=>events}
  f.ctx.workingDirectory={get:s=>s.header.cwd}
  return {session,root,exec:(name,file_path)=>({name,signal,arguments:{file_path},agent:{session}})}
}
async function failed(t,{approval=false,group=false,read=false,ambiguous=false,drift=false,plan=false}={}){
  const f=fixture(t,{approval})
  const original='PRIVATE-ORIGINAL'
  let job
  if(group){
    f.user('handover','核对文件')
    ;[job]=await f.send([item(original)])
  }else job=await f.room.sessionPost('main',plan?{text:'@甲 核对文件，然后 @乙 汇总'}:{text:original,target:f.a})
  if(approval){await f.wait(job);f.flow.approve(job.thread,job.run,'plan',true)}
  await f.pending(1)
  const call=f.calls[0],events=[{type:'user/message',data:{source:{kind:'user',rpcId:call.request}}}]
  const {root,session,exec}=actor(f,call,events)
  f.ctx.agents.set(call.branch,{session,status:'idle',inbox:{nextTurn:[],nextStep:[]}})
  mkdirSync(join(root,'deliverables'),{recursive:true})
  const name=read?'read':'write',file='deliverables/result.txt',path=join(root,file)
  const write=exec(name,file)
  if(read)writeFileSync(path,'verified')
  assert.equal(f.hooks.guard(write),undefined)
  events.push({type:'tool/call',data:{name,arguments:JSON.stringify(write.arguments)}})
  if(!read)writeFileSync(path,'verified')
  f.hooks['tools/result'](write,ambiguous?{}:{isError:false})
  writeFileSync(join(root,'deliverables/other.txt'),'PRIVATE-UNRELATED')
  if(drift)writeFileSync(path,'after')
  const writes=writeCheckpoint(f.db,job.run,{root,guard:fileVeto,events})
  call.output.resolve(Object.assign(new Notice('NETWORK'),{interruption:'NETWORK',writes}))
  assert.equal((await f.wait(job)).status,'blocked')
  const p=await info(f,job)
  const submit=extra=>f.room.group.control.act({...operation,member:f.a,thread:job.thread,run:job.run,
    team:f.team,session:'main',bindingId:f.room.workspace.route('main').bindingId,version:p.receipt.version,...extra})
  return {f,p,submit,path,job}
}

test('only the explicit remainder reaches one new member, with a checked snapshot and no broader tool grants',async t=>{
  const {f,p,submit,path,job}=await failed(t,{group:true})
  assert.ok(p.receipt.recovery?.allowed,JSON.stringify(p.receipt))
  assert.ok(p.receipt.actions.includes('remaining'))
  for(const values of [{reviewed:false},{confirmed:false},{text:' '},{target:f.leader},{member:f.b},{version:'old'}])
    await assert.rejects(submit(values),Notice)
  const outcomes=await Promise.allSettled([submit({target:f.b}),submit({target:f.b})])
  assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1,JSON.stringify(outcomes))
  const next=outcomes.find(x=>x.status==='fulfilled').value
  await f.pending(2)
  const call=f.calls[1]
  assert.equal(call.member.id,f.b)
  assert.ok(call.prompt.includes(scope))
  assert.doesNotMatch(call.prompt,/PRIVATE-|result\.txt|verified/)
  const {root,exec}=actor(f,call)
  const copy='shared/previous/deliverables/result.txt'
  assert.equal(readFileSync(join(root,copy),'utf8'),'verified')
  assert.equal(existsSync(join(root,'shared/previous/deliverables/other.txt')),false)
  assert.equal(readFileSync(path,'utf8'),'verified')
  const guard=(name,file)=>f.hooks.guard(exec(name,file))
  assert.equal(guard('read',copy),undefined)
  assert.equal(guard('write','deliverables/remaining/new.txt'),undefined)
  for(const [name,file] of [['edit',copy],['write','deliverables/result.txt'],['pwsh'],['bash'],['group_send'],['group_mention'],['web_fetch']])
    assert.ok(guard(name,file),name)
  const current=await info(f,next)
  assert.equal(current.anchor,p.anchor)
  assert.equal(current.receipt.previousRun,job.run)
  assert.equal((await info(f,job)).receipt.nextRun,next.run)
  await f.deliver(next,'仅完成剩余范围')
  await assert.rejects(submit({target:f.b}),Notice)
  assert.equal(f.calls.length,2)
})

test('drift, missing proof and ambiguous completion cannot start a new execution',async t=>{
  for(const options of [{drift:true},{ambiguous:true},{},{read:true}]){
    const {f,p,path,submit}=await failed(t,options)
    if(options.drift||options.ambiguous)assert.equal(p.receipt.recovery.allowed,false)
    else{
      assert.equal(p.receipt.recovery.allowed,true)
      writeFileSync(path,'newer content')
    }
    await assert.rejects(submit(),Notice)
    assert.equal(f.calls.length,1)
  }
})

test('continuing with the original worker revalidates read proofs and does not replay its old input',async t=>{
  const {f,submit}=await failed(t,{read:true})
  const next=await submit()
  await f.pending(2)
  assert.equal(f.calls[1].member.id,f.a)
  assert.ok(f.calls[1].prompt.includes(scope))
  assert.doesNotMatch(f.calls[1].prompt,/PRIVATE-ORIGINAL/)
  await f.deliver(next,'已核对')
})

test('approval is repeated and source or snapshot drift while waiting blocks admission',async t=>{
  for(const source of [true,false]){
    const {f,path,submit}=await failed(t,{approval:true})
    const next=await submit()
    const d=await f.wait(next)
    assert.equal(d.status,'approval')
    assert.equal(f.calls.length,1)
    writeFileSync(source?path:join(d.cwd,'shared/previous/deliverables/result.txt'),'modified')
    f.flow.approve(next.thread,next.run,'plan',true)
    assert.equal((await f.wait(next)).status,'blocked')
    assert.equal(f.calls.length,1)
  }
})

test('a permission revision or a hold prevents an old confirmation from assigning the remainder',async t=>{
  for(const target of ['source','target','held']){
    const {f,p,submit}=await failed(t)
    if(target==='held'){
      const control=f.room.group.control,anchor=control.work.key('main',p.run)
      f.db.sql('INSERT INTO group_holds VALUES(?,?,?,?,?)','main',anchor,1,'hold','[]')
    }else{
      const old=f.db.profiles().find(a=>a.id===(target==='source'?f.a:f.b))
      f.db.save({...old,policy:'none'},f.models)
    }
    await assert.rejects(submit({target:f.b}),Notice)
    const current=await info(f,p)
    await assert.rejects(submit({target:f.b,version:current.receipt.version}),Notice)
    assert.equal(f.calls.length,1)
  }
})

test('the existing plan slot and original receipt survive, and a dependent member starts once after delivery',async t=>{
  const {f,p,submit,job}=await failed(t,{plan:true})
  const rows=()=>f.room.group.plan.rows(job.run)
  assert.equal(rows().length,2)
  assert.ok(p.receipt.recovery?.allowed)
  await assert.rejects(submit({target:f.b}),Notice)
  const next=await submit()
  await f.pending(2)
  assert.equal(rows()[0].run,next.run)
  assert.equal(rows()[0].previous,job.run)
  assert.equal(rows()[1].member,f.b)
  assert.equal((await info(f,job)).receipt.nextRun,next.run)
  await f.deliver(next,'核对结果')
  await f.pending(3)
  assert.equal(f.calls[2].member.id,f.b)
  assert.match(f.calls[2].prompt,/核对结果/)
  await f.deliver(rows()[1],'汇总完成')
  assert.equal(f.calls.length,3)
})

test('the menu requires a scoped confirmation and clears it on a new recipient, text change or stale receipt',async()=>{
  const {code}=composeClient()
  const part=(a,b)=>code.slice(code.indexOf(a),code.indexOf(b,code.indexOf(a)))
  const hooks=[],requests=[]
  let offset
  const h=(type,props,...children)=>({type,props:props||{},children})
  const box=(className,...children)=>h('div',{className},...children)
  const rows=node=>Array.isArray(node)?node.flatMap(rows):node?.type?[node,...rows(node.children)]:[]
  const text=node=>Array.isArray(node)?node.map(text).join(''):node?.type?text(node.children):typeof node==='string'?node:''
  const noop=()=>{}
  const GroupControls=runInNewContext(part('const groupOps=','function ExecutionDetails(')+
    part('function workerWrites104(','function deadlineTarget(')+';GroupControls',{
    h,box,btn:(label,onClick,className,disabled)=>h('button',{onClick,className,disabled},label),
    opts:(values,value,change)=>h('select',{values,value,change}),useEffect:noop,useRef:()=>({}),
    useState:value=>{const n=offset++;if(!(n in hooks))hooks[n]=value;return [hooks[n],v=>hooks[n]=v]},
    replacementMembers:()=>[{id:'b',name:'乙'}],deadlineAction:noop,refresh:noop,
    api:async(action,p)=>{requests.push({action,p})}
  })
  const p={name:'甲',run:'run',member:'a',thread:'thread',receipt:{version:'v1',actions:['remaining'],
    recovery:{allowed:true,confirmed:2,reads:1,writes:1,unknown:0}},execution:{task:'原分工',
    monitor:{checkpoint:{writes:{changed:1,checked:1,verified:true}}}},
    progress:[{steps:[{title:'原步骤',state:'done'},{title:'核对说明',state:'active'},{title:'整理结论',state:'next'}]}]}
  const render=()=>{offset=0;return GroupControls({sid:'main',data:{team:'team',bindingId:'binding',canPost:true},p})}
  const field=type=>rows(render()).find(n=>n.type===type).props
  const confirm=()=>rows(render()).find(n=>n.props.className?.includes('at26-apply')).props
  field('button').onClick()
  assert.match(text(render()),/已确认.*内容已变 1 次.*未确认.*剩余步骤.*核对说明.*整理结论/)
  assert.doesNotMatch(text(render()),/原步骤/)
  assert.ok(confirm().disabled)
  field('textarea').onChange({target:{value:scope}})
  field('input').onChange({target:{checked:true}})
  assert.equal(confirm().disabled,false)
  field('select').change('b')
  assert.equal(field('input').checked,false)
  assert.ok(confirm().disabled)
  field('input').onChange({target:{checked:true}})
  field('textarea').onChange({target:{value:scope+'。'}})
  assert.equal(field('input').checked,false)
  field('input').onChange({target:{checked:true}})
  p.receipt.version='v2'
  assert.ok(confirm().disabled)
  assert.equal(requests.length,0)
  p.receipt.version='v1'
  await confirm().onClick()
  assert.equal(requests.length,1)
  assert.deepEqual({...requests[0].p},{...operation,text:scope+'。',target:'b',session:'main',team:'team',
    bindingId:'binding',thread:p.thread,run:p.run,version:'v1'})
})
