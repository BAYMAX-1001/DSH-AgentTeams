import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'

const base='first=1\nmid=2\nlast=3\n'
async function parallel(t,nativePolicy=true,source=base,file='src/orders.txt'){
  const f=await mergeHost(t,{base:source,file,nativePolicy})
  const route=f.room.group.current('other')
  f.db.tx(()=>saveBinding(f.room,route,{path:f.repo,confirmed:true,scope:'session',
    locationVersion:locations(f.room,route).locationVersion}))
  const start=async(session,member)=>{
    const flow=body=>f.room.group.workflow.act({session,team:f.team,
      bindingId:f.room.workspace.route(session).bindingId,confirmed:true,...body})
    const draft=await flow({op:'draft',goal:'修改并检查',tasks:[
      {id:'A',task:'修改 '+f.file,member,writeScopes:[f.file]},
      {id:'B',task:'检查结果',member,after:['A']} ]})
    await flow({...draft,op:'confirm',stepwise:false})
    return f.room.group.workflow.runs(draft.id)
  }
  const [first]=await start('main',f.a)
  await f.pending(1)
  const [second]=await start('other',f.b)
  assert.ok(second,'other plan starts before first writer delivers')
  await f.pending(2)
  const a=f.agent(first),b=f.agent(second)
  b.session.header.parentSession='other'
  return {f,a,b,first,second}
}
for(const nativePolicy of [true,false]){
  for(const [one,two] of [['write','write'],['edit','write'],['write','edit'],['edit','edit']]){
    test('same bound repository across live plans '+one+'/'+two+' native='+nativePolicy,hostOptions,async t=>{
      const {f,a,b}=await parallel(t,nativePolicy)
      await Promise.all([f.ok(a,'read'),f.ok(b,'read')])
      const update=(actor,name,from,to)=>f.ok(actor,name,name==='write'?
        {content:base.replace(from,to)}:{old_string:from,new_string:to})
      await Promise.all([update(a,one,'first=1','first=10'),update(b,two,'last=3','last=30')])
      assert.equal(f.text(),'first=10\nmid=2\nlast=30\n')
      assert.equal(f.db.get('SELECT count(*) n FROM group_writer_checks').n,0)
      assert.equal(f.db.get('SELECT count(*) n FROM group_merge_conflicts').n,0)
    })
  }
  test('cross-session same-position edits never overwrite one another, native='+nativePolicy,hostOptions,async t=>{
    const {f,a,b}=await parallel(t,nativePolicy)
    await Promise.all([f.ok(a,'read'),f.ok(b,'read')])
    const results=await Promise.all([a,b].map((actor,i)=>f.run(actor,'write',{content:base.replace('mid=2','mid='+i)})))
    assert.equal(results.filter(r=>r.isError).length,1)
    const winner=results.findIndex(r=>!r.isError)
    assert.equal(f.text(),base.replace('mid=2','mid='+winner))
    assert.equal(f.db.get('SELECT count(*) n FROM group_merge_conflicts').n,1)
  })
  test('a different session cannot borrow a read or rebase over an external edit, native='+nativePolicy,hostOptions,async t=>{
    const {f,a,b}=await parallel(t,nativePolicy)
    await f.ok(a,'read')
    assert.equal((await f.run(b,'write',{content:'overwrite'})).isError,true)
    await f.ok(b,'read')
    writeFileSync(f.pathname,'external change\n')
    assert.equal((await f.run(b,'write',{content:'overwrite'})).isError,true)
    assert.equal(f.text(),'external change\n')
  })
}

test('cross-session writes maintain all previously accepted changes over alternating plans', {...hostOptions,timeout:180000},async t=>{
  const {f,a,b}=await parallel(t)
  // Exercise both writers beyond the bounded 32-operation proof archive.
  const rounds=Number(process.env.CROSS_ROUNDS||36)
  assert.ok(Number.isInteger(rounds)&&rounds>0&&rounds<=256)
  const start=performance.now()
  let first='first=1',last='last=3',expected=base
  for(let n=0;n<rounds;n++){
    await Promise.all([f.ok(a,'read'),f.ok(b,'read')])
    const next='first=A'+n,end='last=B'+n
    const update=(actor,from,to,full)=>full?f.ok(actor,'write',{content:expected.replace(from,to)}):
      f.ok(actor,'edit',{old_string:from,new_string:to})
    const runA=()=>update(a,first,next,n%2===0)
    const runB=()=>update(b,last,end,n%3===0)
    await Promise.all((n%2===0?[runA,runB]:[runB,runA]).map(fn=>fn()))
    expected=expected.replace(first,next).replace(last,end)
    first=next;last=end
    assert.equal(f.text(),expected,'round '+n)
    assert.equal(f.db.get('SELECT count(*) n FROM group_writer_checks').n,0)
    assert.equal(f.db.get('SELECT count(*) n FROM group_merge_conflicts').n,0)
  }
  t.diagnostic(rounds+' cross-session rounds, '+(2*rounds)+' writes in '+Math.round(performance.now()-start)+' ms')
})

const orderSource='function order(item) {\n  const fee = 1;\n  const tax = 2;\n  return item + fee + tax;\n}\n'
const alive=({f,first,second})=>[first,second].map(({run})=>f.db.get('SELECT status FROM threads WHERE run=?',run).status)
const running=['running','running']
test('B commits while A has not delivered, A rebases in the same function',hostOptions,async t=>{
  const both=await parallel(t,true,orderSource,'src/orders.js'),{f,a,b}=both
  assert.deepEqual(alive(both),running)
  await Promise.all([f.ok(a,'read'),f.ok(b,'read')])
  await f.ok(b,'write',{content:orderSource.replace('tax = 2','tax = 20')})
  assert.equal(f.text(),orderSource.replace('tax = 2','tax = 20'))
  assert.deepEqual(alive(both),running)
  await f.ok(a,'write',{content:orderSource.replace('fee = 1','fee = 10')})
  assert.deepEqual(alive(both),running)
  assert.equal(f.text(),orderSource.replace('tax = 2','tax = 20').replace('fee = 1','fee = 10'))
})
test('B reads while A is waiting at the native write permission stage',hostOptions,async t=>{
  const both=await parallel(t,true,orderSource,'src/orders.js'),{f,a,b}=both
  await f.ok(a,'read')
  const wait=Promise.withResolvers(),entered=Promise.withResolvers()
  f.gate=async(exec,next)=>{
    if(exec.name==='write'&&exec.agent.session.id===a.session.id){
      entered.resolve()
      await wait.promise
    }
    return next()
  }
  const aw=f.run(a,'write',{content:orderSource.replace('fee = 1','fee = 7')})
  try{
    await Promise.race([entered.promise,aw.then(()=>assert.fail('missed A'))])
    const br=await f.ok(b,'read',{},AbortSignal.timeout(8000))
    assert.match(JSON.stringify(br.content),/fee = 1;/)
    assert.equal(f.text(),orderSource)
    assert.deepEqual(alive(both),running)
  }finally{wait.resolve();assert.equal((await aw).isError,false)}
  await f.ok(b,'edit',{old_string:'tax = 2;',new_string:'tax = 9;'})
  assert.equal(f.text(),orderSource.replace('fee = 1','fee = 7').replace('tax = 2','tax = 9'))
})
test('conflicting writes to same statement under two live plans',hostOptions,async t=>{
  const both=await parallel(t,true,orderSource,'src/orders.js'),{f,a,b}=both
  await Promise.all([f.ok(a,'read'),f.ok(b,'read')])
  const choices=[10,20].map(n=>orderSource.replace('fee = 1;', 'fee = '+n+';'))
  const results=await Promise.all([a,b].map((agent,i)=>f.run(agent,'write',{content:choices[i]})))
  assert.equal(results.filter(x=>x.isError).length,1)
  assert.equal(f.text(),choices[results.findIndex(x=>!x.isError)])
})
