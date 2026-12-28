import assert from 'node:assert/strict'
import test from 'node:test'
import {fixture} from './dispatch-fixture.mjs'
function setup(t,opts) {
 const f=fixture(t,opts)
 const wf=()=>f.room.group.workflow
 const keys=()=>({team:f.team,session:'main',bindingId:f.room.workspace.route('main').bindingId,confirmed:true})
 const act=(op,args)=>wf().act({...keys(),op,...args})
 const data=()=>f.room.sessionInfo('main')
 const read=async id=>(await data()).workflows.find(w=>w.id===id)
 const tasks=[{id:'A',member:f.a,task:'核对订单号和金额'},{id:'B',member:f.b,task:'整理结果',after:['A']}]
 const create=async (goal,stepwise=true,params={})=>{let draft=await act('draft',{goal,tasks,...params});await act('confirm',{...draft,stepwise});return draft.id}
 const key=({id,version,focus:{phase,revision,stamp}})=>({id,version,phase,revision,stamp})
 return {f,wf,act,data,read,tasks,create,key}
}


test('144.1 transient catalog loss at startup and after each accepted phase never replays a predecessor',async t=>{
  const {f,act,wf,key,read}=setup(t)
  const size=12
  const tasks=Array.from({length:size},(_,i)=>({id:'p'+i,member:i%2?f.a:f.b,task:'核对第 '+i+' 组记录',after:i?['p'+(i-1)]:[]}))
  const draft=await act('draft',{goal:'分批核对',tasks})
  const runtime=f.room.runtime,catalog=runtime.catalog
  let remaining=2
  runtime.catalog=async()=>{
    if(!--remaining)throw new Error('model list interrupted')
    return catalog()
  }
  await act('confirm',{...draft,stepwise:true})
  for(let i=0;i<size;i++){
    await f.pending(i+1)
    const row=wf().runs(draft.id).find(r=>r.node==='p'+i)
    assert.ok(row)
    await f.deliver(row,'第 '+i+' 组已查')
    const w=await read(draft.id)
    assert.equal(w.snapshot.todos[0].kind,'review')
    remaining=1
    const args={...key(w),...i+1===size?{afterAccept:'finish'}:{afterAccept:'advance',target:'p'+(i+1)}}
    const clicks=await Promise.allSettled(Array.from({length:8},()=>act('acceptStep',args)))
    assert.equal(clicks.filter(r=>r.status==='fulfilled').length,1)
  }
  assert.equal(f.calls.length,size)
  assert.equal((await read(draft.id)).focus.notice,'已归档')
})

test('144.1 persistent loss after step confirmation gives a retry for unclaimed tasks',async t=>{
  const {f,act,wf,key,read,create}=setup(t)
  const id=await create('核实交付')
  await f.pending(1)
  await f.deliver(wf().runs(id)[0],'确认')
  const w=await read(id)
  const runtime=f.room.runtime,catalog=runtime.catalog
  runtime.catalog=async()=>{throw new Error('offline')}
  await act('acceptStep',{...key(w),target:'B',afterAccept:'advance'})
  const pending=await read(id)
  assert.equal(pending.focus.phase,'B')
  assert.match(pending.snapshot.reason,/模型列表/)
  assert.ok(pending.snapshot.todos[0].actions.includes('resumePending'))
  assert.equal(f.calls.length,1)
  runtime.catalog=catalog
  await Promise.all(Array.from({length:16},()=>act('resumePending',key(pending))))
  await f.pending(2)
  assert.deepEqual(wf().runs(id).map(r=>r.node),['A','B'])
})

test('144.1 list uses the signed off step state and pages historical records',async t=>{
  const {f,act,read,create,wf,tasks,key}=setup(t)
  const id=await create('核对记录',true,{tasks:tasks.slice(0,1)})
  await f.pending(1)
  await f.deliver(wf().runs(id)[0],'核实完成')
  for(const kind of ['review','archive','done']){
    const plan=await read(id)
    if(kind!=='review')await act(kind==='archive'?'acceptStep':'finishStep',key(plan))
    f.user('q'+kind,'计划进度如何？')
    const result=await f.call('group_plan',{op:'list',id})
    assert.equal(result.workflows[0].executionState,'done')
    assert.equal(result.workflows[0].state,kind==='done'?'done':'pending')
    assert.equal(result.workflows[0].pending?.[0],kind==='done'?undefined:kind)
    await f.end('核对完毕')
  }
  const history=new Set([id])
  for(let i=0;i<10;i++){
    const h=await create('记录 '+i,false,{tasks:tasks.slice(0,1)})
    await f.pending(2+i)
    await f.deliver(wf().runs(h)[0],'已核对')
    history.add(h)
  }
  const current=await act('draft',{goal:'新增',tasks})
  f.user('list','检查全部记录')
  const list=opts=>f.call('group_plan',{op:'list',...opts})
  let page=await list()
  assert.equal(page.workflows[0].id,current.id)
  assert.equal(page.workflows.length,5)
  for(;;){
    for(const w of page.workflows){
      if(w.id===current.id)continue
      assert.equal(w.summary,true)
      assert.equal(w.tasks,undefined)
      assert.ok(history.delete(w.id))
    }
    if(!page.nextOffset)break
    page=await list({offset:page.nextOffset})
  }
  assert.equal(history.size,0)
  assert.equal((await list({id})).workflows[0].tasks.length,1)
  await assert.rejects(list({limit:1000}))
  await assert.rejects(list({offset:-1}))
})
