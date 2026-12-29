import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {fixture,item} from './dispatch-fixture.mjs'

test('only an active member of this turn can preview an undecided branch tool',async t=>{
  const f=fixture(t)
  f.user('q','让甲测试')
  const [job]=await f.send([item('任务')])
  await f.pending(1)
  const {request,branch}=f.calls[0]
  const events=[{type:'user/message',data:{source:{rpcId:request}}},
    {type:'tool/call',data:{callId:'id',name:'pwsh',arguments:JSON.stringify({command:'test   1\n  2'})}},
    {type:'approval/asked',data:{id:'ticket',toolName:'pwsh',callId:'id'}}]
  const header={id:branch,origin:'side',parentSession:'main'}
  f.ctx.agents.set(branch,{session:{id:branch,header,snapshotEvents:()=>events}})
  const p={session:'main',team:f.team,member:f.a,run:job.run,branch,tool:'pwsh',callId:'id',
    bindingId:f.room.workspace.route('main').bindingId}
  const read=(over={})=>f.room.group.monitor.toolApproval({...p,...over})
  assert.deepEqual(read(),{ticket:'ticket',detail:'test   1\n  2',needsOriginal:false})
  for(const field of Object.keys(p))assert.throws(()=>read({[field]:'other'}),field)
  header.parentSession='other'
  assert.throws(()=>read())
  header.parentSession='main'
  events[0].data.source.rpcId='old'
  assert.throws(()=>read())
  events[0].data.source.rpcId=request
  events[1].data.arguments={command:'x'.repeat(8193)}
  assert.deepEqual(read(),{ticket:'ticket',detail:'',needsOriginal:true})
  for(const type of ['approval/decided','turn/end']){
    events.push({type,data:{id:'ticket'}})
    assert.throws(()=>read())
    events.pop()
  }
  f.ctx.agents.delete(branch)
  assert.throws(()=>read())
})

function harness(){
  const source=readFileSync(new URL('../frontend/composer/member-approval.js',import.meta.url),'utf8')
  const data={leader:'a',canPost:true,team:'t',projects:[]}
  const registry=new Map(),answers=[]
  for(let i=0;i<32;i++){
    const id='b'+i
    data.projects.push({status:'running',sessionId:id,run:'r'+i,member:'m'+i,thread:'t'+i})
    registry.set(id,{sessionId:id,key:id,toolName:'pwsh',kind:'approval',answerable:true,
      answer:outcome=>answers.push([i,outcome])})
  }
  const preview={ticket:'a',detail:'cmd'}
  const ctx={scope43:s=>s==='s',activeFlow75:()=>data,pendingActions55:{getSnapshot:()=>registry},
    useState:value=>[value===null?preview:value,()=>{}],useEffect:()=>{},useRef:value=>({current:value??{isConnected:true}}),
    api:async()=>preview,h:()=>{},btn:()=>{},box:()=>{},nativeComposer144:()=>false}
  const {memberApprovals16:list,MemberDecision16:render}=runInNewContext(source+';({memberApprovals16,MemberDecision16})',ctx)
  const queue=()=>list('s',data,registry)
  function card(i){
    let props
    render({sid:'s',data,...queue()[i],renderFactorySlot:(slot,p)=>{assert.equal(slot,'conversation.approval.card');props=p}})
    return props
  }
  return {card,data,registry,answers,ctx,queue,list}
}

test('32 branches keep their own action, excluding ambiguous, stopped and superseded projects',async()=>{
  const {data,registry,answers,queue,card,list}=harness()
  assert.equal(list('other',data,registry).length,0)
  assert.equal(queue().length,32)
  data.projects[0].status='done'
  data.projects[1].receipt={nextRun:'r'}
  data.projects[2].receipt={state:'stopping'}
  data.projects.push(data.projects[3])
  registry.get('b4').answerable=false
  registry.get('b5').kind='choice'
  assert.equal(queue().length,26)
  const a=card(0),b=card(25)
  await Promise.all([a.onReject(),b.onAllow()])
  assert.deepEqual(answers,[[6,'rejected'],[31,'allowed-once']])
})

test('concurrent clicks, changed requests, native parent, changed commands and interrupted turns',async()=>{
  for(const change of ['twice','reused','parent','ticket','detail','needsOriginal','stopped']){
    const {ctx,card,registry,answers,data}=harness(),a=card(0)
    assert.equal(a.canAnswer(),true)
    const promise=a.onAllow()
    if(change==='twice'){
      assert.equal(a.canAnswer(),false)
      await Promise.all([promise,assert.rejects(a.onReject())])
      assert.deepEqual(answers,[[0,'allowed-once']])
      continue
    }
    if(change==='reused')registry.set('b0',{...registry.get('b0')})
    else if(change==='parent')ctx.nativeComposer144=()=>true
    else if(change==='stopped')data.projects[0].status='stopped'
    else {
      await promise
      ctx.api=async()=>({ticket:'a',detail:'cmd',[change]:'changed'})
      await assert.rejects(a.onAllow())
      assert.equal(answers.length,1)
      continue
    }
    await assert.rejects(promise)
    assert.deepEqual(answers,[])
  }
})
