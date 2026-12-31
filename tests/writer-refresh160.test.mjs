import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {writerHistory} from '../plugin/writer-history.js'

const file='src/orders.txt',base='first=old\nmiddle\nlast=old\n'
const last=text=>text.replace('last=old','last=new')
const first=base.replace('first=old','first=new')

async function writers(t,{cross=false,nativePolicy=true,leader=false,original=base,window={}}={}){
  const f=await mergeHost(t,{file,base:original,nativePolicy}),wf=f.room.group.workflow
  const session=cross?'other':'main'
  if(cross){
    const route=f.room.group.current(session)
    f.db.tx(()=>saveBinding(f.room,route,{path:f.repo,confirmed:true,scope:'session',
      locationVersion:locations(f.room,route).locationVersion}))
  }
  const start=async(session,tasks)=>{
    const act=body=>wf.act({session,team:f.team,bindingId:f.room.workspace.route(session).bindingId,confirmed:true,...body})
    const draft=await act({op:'draft',goal:'分别更新两个字段并保留对方的修改',tasks})
    await act({...draft,op:'confirm',stepwise:false})
    return draft.id
  }
  const a={id:'A',member:f.a,task:'必须修改 '+file+' 的首行',writeScopes:[file]}
  const b={id:'B',member:f.b,task:'必须修改 '+file+' 的末行',writeScopes:[file]}
  const check={id:'C',member:f.a,task:'只读核对结果',after:cross?['B']:['A','B']}
  const left=await start(session,leader||cross?[a]:[a,b,check])
  const right=!leader&&cross?await start('main',[b,check]):left
  await f.pending(leader?1:2)
  const one=wf.runs(left).find(r=>r.node==='A'),two=wf.runs(right).find(r=>r.node==='B')
  const x=f.agent(one),y=leader?f.main:f.agent(two)
  x.session.header.parentSession=session
  await Promise.all([f.ok(x,'read'),f.ok(y,'read',window)])
  return {f,wf,right,one,two,x,y}
}

for(const cross of [false,true])for(const nativePolicy of [false,true])for(const method of ['edit','write'])
test('160 leader preserves the delivered version '+[cross,nativePolicy,method],hostOptions,async t=>{
  const {f,x,y,one}=await writers(t,{leader:true,cross,nativePolicy})
  await f.ok(x,method,method==='write'?{content:first}:{old_string:'first=old',new_string:'first=new'})
  assert.equal((await f.deliver(one,'已更新首行')).status,'done')
  const old={content:last(base)}
  // An exact, independent old draft may now merge directly. A competing
  // first-line change must still fail, including before the first refresh.
  assert.match((await f.run(y,'write',{content:base.replace('first=old','first=competing')})).error.message,/冲突/)
  assert.equal(f.text(),first)
  await f.ok(y,'read',{limit:1})
  assert.match((await f.run(y,'write',old)).error.message,/完整读取/)
  await f.ok(y,'read',{offset:2})
  for(const content of [base,last(base).replace('first=old','first=competing')]){
    assert.match((await f.run(y,'write',{content})).error.message,/edit/)
    assert.equal(f.text(),first)
  }
  const merged=await f.ok(y,'write',old)
  assert.match(JSON.stringify(merged.content),/已自动合并/)
  assert.equal(f.text(),last(first))
  await f.ok(y,'read')
  assert.match((await f.run(y,'write',{content:last(base).replace('middle','changed')})).error.message,/edit/)
  await f.ok(y,'write',{content:last(first).replace('middle','changed')})
  await f.ok(y,'read')
  await f.ok(y,'edit',{old_string:'first=new',new_string:'first=old'})
  assert.equal(f.text(),last(base).replace('middle','changed'))
  assert.equal(f.db.get('SELECT count(*) n FROM group_main_writes').n,0)
})

test('160 a leader rebase requires approval of the combined bytes',hostOptions,async t=>{
  const {f,x,y,one}=await writers(t,{leader:true})
  await f.ok(x,'write',{content:first})
  assert.equal((await f.deliver(one,'已更新首行')).status,'done')
  await f.ok(y,'read')
  const submitted=[]
  f.gate=async(exec,next)=>{
    if(exec.name!=='write')return next()
    submitted.push(exec.arguments.content)
    return {kind:'ask',reason:'核对要写入的内容'}
  }
  f.approve=async()=>submitted.length===1?'allowed-once':'rejected'
  assert.equal((await f.run(y,'write',{content:last(base)})).isError,true)
  assert.deepEqual(submitted,[last(base),last(first)])
  assert.equal(f.text(),first)
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_checks').n,0)
})

test('160 a partial first read cannot borrow the member’s unobserved rows',hostOptions,async t=>{
  const {f,x,y,one}=await writers(t,{leader:true,window:{limit:1}})
  await f.ok(x,'write',{content:first})
  assert.equal((await f.deliver(one,'已更新首行')).status,'done')
  await f.ok(y,'read')
  assert.equal((await f.run(y,'write',{content:last(base)})).isError,true)
  assert.equal(f.text(),first)
  await f.ok(y,'write',{content:last(first)})
  assert.equal(f.text(),last(first))
})

test('160 a clipped row on a leader refresh still requires a precise edit',hostOptions,async t=>{
  const original=base.replace('middle','x'.repeat(300000))
  const {f,x,y,one}=await writers(t,{leader:true,original})
  await f.ok(x,'edit',{old_string:'first=old',new_string:'first=new'})
  assert.equal((await f.deliver(one,'已更新首行')).status,'done')
  const current=f.text(),page=await f.ok(y,'read')
  assert.match(page.meta.lines[1].text,/line truncated/)
  assert.match((await f.run(y,'write',{content:last(original)})).error.message,/完整读取/)
  assert.ok(f.text()===current)
  await f.ok(y,'edit',{old_string:'last=old',new_string:'last=new'})
  assert.ok(f.text()===last(current))
})

const shifts={insert:'first=new\nnote\n',drop:'',prepend:'note\nfirst=old\n'}
for(const mode of ['insert','drop'])
test('160 adjacent edits use only retained rows on a complete reread '+mode,hostOptions,async t=>{
  const original=base.replace('middle\n','')
  const {f,wf,right,x,y,one,two}=await writers(t,{original})
  await f.ok(x,'edit',{old_string:'first=old\n',new_string:shifts[mode]})
  await f.ok(y,'read')
  const current=f.text(),content=last(current)
  const rollback=mode==='drop'?'first=old\n':content.replace('note','contested')
  assert.equal((await f.run(y,'write',{content:rollback})).isError,true)
  assert.equal(f.text(),current)
  await f.ok(y,'read')
  await f.ok(y,'write',{content})
  assert.equal(f.text(),content)
  assert.equal((await f.deliver(one,'已更新首行')).status,'done')
  assert.equal((await f.deliver(two,'已更新末行')).status,'done')
  await wf.wake('main')
  assert.equal(wf.runs(right).filter(r=>r.node==='C').length,1)
})

for(const cross of [false,true])for(const [mode,new_string] of Object.entries(shifts))
test('160 a refreshed whole write after '+mode+' advances the plan, cross='+cross,hostOptions,async t=>{
  const {f,wf,right,x,y,one,two}=await writers(t,{cross,nativePolicy:!cross})
  const old_string='first=old\n'
  await f.ok(x,'edit',{old_string,new_string})
  const deliver=async()=>assert.equal((await f.deliver(one,'已更新首行')).status,'done')
  if(cross)await deliver()
  await f.ok(y,'read')
  const content=last(base.replace(old_string,new_string))
  await f.ok(y,'write',{content})
  assert.equal(f.text(),content)
  if(!cross)await deliver()
  assert.equal((await f.deliver(two,'已更新末行')).status,'done')
  await wf.wake('main')
  assert.equal(wf.runs(right).filter(r=>r.node==='C').length,1)
  assert.equal(f.db.get('SELECT count(*) n FROM group_merge_conflicts').n,0)
})

function journal(before,after){
  const h=writerHistory(),target='file',actor={},leader={}
  const p={target,owner:'member',session:actor,stamp:0},q={target,owner:'leader',main:true,session:leader,stamp:0}
  h.observe(p,'x')
  h.observe(q,'y')
  const exec={name:'write'}
  assert.equal(h.prepare(p,'x',exec,before,after),true)
  h.record(p,exec,{...p,stamp:1})
  q.stamp=1
  h.observe(q,'y')
  return (draft,name='write')=>h.prepare(q,'y',{name},after,draft)
}

test('160 journal tracks multiple shifts across hundreds of CRLF rows without a final newline',()=>{
  const rows=Array.from({length:540},(_,i)=>'行 '+i+' 🌐')
  const before=rows.join('\r\n')
  const after=['标题',...rows.slice(0,240),...rows.slice(241,480),'说明',...rows.slice(480)].join('\r\n')
  const allowed=journal(before,after)
  assert.equal(allowed(after.replace('行 340','独立').replace('行 539','尾行')),true)
  for(const draft of [before,after.replace('标题','旧标题'),after.replace('说明',''),after.replace('行 241','行 240 🌐\r\n行 241')])
    assert.equal(allowed(draft),false)
})

test('160 duplicate rows and crossed anchors cannot authorize a silent rollback',()=>{
  const before='a\nx\nx\nb\n'
  for(const after of ['a\nx\nb\n','a\nx\nx\nx\nb\n','b\nx\nx\na\n']){
    const allowed=journal(before,after)
    assert.equal(allowed(before),false)
    assert.equal(allowed(after.replace('x','changed')),false)
    assert.equal(allowed(before,'edit'),true)
  }
})
