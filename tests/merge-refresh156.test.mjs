import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'

const file='src/orders.txt',base='first=old\nmiddle\nlast=old\n'
const left=base.replace('first=old','first=new'),right=base.replace('last=old','last=new')
const both=left.replace('last=old','last=new')

async function readers(t,{cross=false,nativePolicy=true,done=false}={}){
  const f=await mergeHost(t,{file,base,nativePolicy}),wf=f.room.group.workflow
  const start=async(session,tasks)=>{
    const act=body=>wf.act({session,team:f.team,bindingId:f.room.workspace.route(session).bindingId,confirmed:true,...body})
    const draft=await act({op:'draft',goal:'分别更新并保留其他成员改动',tasks:[
      ...tasks,{id:'C',member:f.a,task:'核对结果',after:tasks.map(r=>r.id)}]})
    await act({...draft,op:'confirm',stepwise:false})
    return draft.id
  }
  const a={id:'A',member:f.a,task:'必须修改 '+file+' 首行',writeScopes:[file]}
  const b={id:'B',member:f.b,task:'必须修改 '+file+' 末行',writeScopes:[file]}
  let first,second
  if(cross){
    const route=f.room.group.current('other')
    f.db.tx(()=>saveBinding(f.room,route,{path:f.repo,confirmed:true,scope:'session',
      locationVersion:locations(f.room,route).locationVersion}))
    first=await start('main',[a])
    second=await start('other',[b])
  }else first=second=await start('main',[a,b])
  await f.pending(2)
  const one=wf.runs(first).find(r=>r.node==='A'),two=wf.runs(second).find(r=>r.node==='B')
  const x=f.agent(one),y=f.agent(two)
  if(cross)y.session.header.parentSession='other'
  await Promise.all([f.ok(x,'read'),f.ok(y,'read')])
  await f.ok(x,'edit',{old_string:'first=old',new_string:'first=new'})
  if(done)assert.equal((await f.deliver(one,'已修改首行')).status,'done')
  return {f,x,y,one,two}
}

for(const cross of [false,true])for(const nativePolicy of [false,true])for(const done of [false,true])
test('refreshed read preserves a peer when submitting the old draft '+JSON.stringify({cross,nativePolicy,done}),hostOptions,async t=>{
  const {f,y,one,two}=await readers(t,{cross,nativePolicy,done})
  await f.ok(y,'read')
  await f.ok(y,'read')
  const result=await f.ok(y,'write',{content:right})
  assert.equal(f.text(),both)
  assert.match(JSON.stringify(result.content),/已自动合并/)
  assert.equal(f.audit.filter(r=>r.phase==='nested'&&r.name==='write').length,1)
  if(!done)assert.equal((await f.deliver(one,'已修改首行')).status,'done')
  assert.equal((await f.deliver(two,'已修改末行')).status,'done')
})

test('a rejected stale edit and partial refresh cannot reset the earlier draft',hostOptions,async t=>{
  const {f,y}=await readers(t)
  assert.equal((await f.run(y,'edit',{old_string:'first=old',new_string:'competing'})).isError,true)
  await f.ok(y,'read',{limit:1})
  assert.match((await f.run(y,'write',{content:right})).error.message,/完整读取/)
  assert.equal(f.text(),left)
  await f.ok(y,'read',{offset:2})
  await f.ok(y,'write',{content:right})
  assert.equal(f.text(),both)
  assert.equal(f.db.get('SELECT count(*) n FROM group_merge_conflicts').n,0)
})

test('reject pure rollback and overlapping drafts, allow precise rollback and own revisions',hostOptions,async t=>{
  const {f,x,y}=await readers(t)
  await f.ok(x,'read')
  const revision=left.replace('first=new','first=reviewed')
  await f.ok(x,'write',{content:revision})
  await f.ok(y,'read')
  for(const content of [base,right.replace('first=old','first=competing')]){
    assert.match((await f.run(y,'write',{content})).error.message,/重新读取.*edit/)
    assert.equal(f.text(),revision)
    await f.ok(y,'read')
  }
  await f.ok(y,'edit',{old_string:'first=reviewed',new_string:'first=old'})
  assert.equal(f.text(),base)
})

test('refreshed merge is approved on the combined bytes, and a refusal keeps the peer',hostOptions,async t=>{
  const {f,y}=await readers(t)
  await f.ok(y,'read')
  const inputs=[]
  f.gate=async(exec,next)=>{
    if(exec.name!=='write')return next()
    inputs.push(exec.arguments.content)
    return {kind:'ask',reason:'Confirm replacement'}
  }
  f.approve=async()=>inputs.length===1?'allowed-once':'rejected'
  assert.equal((await f.run(y,'write',{content:right})).isError,true)
  assert.deepEqual(inputs,[right,both])
  assert.equal(f.text(),left)
})

test('two intervening peer versions are retained even when the second follows refresh',hostOptions,async t=>{
  const {f,x,y}=await readers(t)
  await f.ok(y,'read')
  await f.ok(x,'read')
  await f.ok(x,'edit',{old_string:'middle',new_string:'confirmed'})
  await f.ok(y,'write',{content:right})
  assert.equal(f.text(),both.replace('middle','confirmed'))
})

test('an intermediate draft cannot replay a change a peer explicitly reverted',hostOptions,async t=>{
  const {f,x,y}=await readers(t)
  await f.ok(y,'read')
  await f.ok(x,'read')
  await f.ok(x,'edit',{old_string:'first=new',new_string:'first=old'})
  await f.ok(y,'read')
  assert.match((await f.run(y,'write',{content:both})).error.message,/重新读取.*edit/)
  assert.equal(f.text(),base)
})

test('evicting the draft bytes never turns a refresh into permission to overwrite',hostOptions,async t=>{
  const {f,y}=await readers(t)
  const filler=('x'.repeat(1023)+'\n').repeat(960)
  for(let i=0;i<9;i++){
    const file_path=join(f.repo,'src','other'+i+'.txt')
    writeFileSync(file_path,filler)
    await f.ok(y,'read',{file_path,limit:1})
  }
  await f.ok(y,'read')
  assert.match((await f.run(y,'write',{content:right})).error.message,/重新读取.*edit/)
  assert.equal(f.text(),left)
  await f.ok(y,'edit',{old_string:'last=old',new_string:'last=new'})
  assert.equal(f.text(),both)
})
