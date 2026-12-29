// Set DSH_BIN to the DSH entry point. All files and dispatch tables are temporary.
// node --test tests/plan-files-pressure145.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {setImmediate as tick} from 'node:timers/promises'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {planCapacity} from '../plugin/group-workflow.js'

const file='src/orders.txt',copy='src/auxiliary.txt'
const names=['甲','乙','丙']
const format=lines=>lines.join('\n')+'\n'
const timings=arr=>Object.fromEntries([.5,.95,1].map(q=>['p'+Math.round(100*q),+arr.toSorted((a,b)=>a-b)[Math.ceil(q*arr.length)-1].toFixed(2)]))
function drained(f){
  for(const table of ['group_writer_queue','group_writer_checks','group_main_writes','group_merge_conflicts'])
    assert.equal(f.db.get('SELECT count(*) n FROM '+table).n,0,table)
}
const edit=(old_string,new_string)=>({old_string,new_string})
const waitFor=async check=>{
  for(let i=0;i<100;i++){
    if(check())return
    await tick()
  }
  assert.ok(check(),'scheduler did not reach the requested state')
}
const scope=f=>({session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true})
async function plan(f,tasks){
  const flow=f.room.group.workflow
  const draft=await flow.act({...scope(f),op:'draft',goal:'核对并调整订单导出清单',tasks})
  const confirm=()=>flow.act({...scope(f),...draft,op:'confirm',stepwise:false})
  const attempts=await Promise.allSettled(Array.from({length:12},confirm))
  assert.equal(attempts.filter(a=>a.status==='fulfilled').length,1,attempts.find(a=>a.reason)?.reason?.message)
  return {flow,id:draft.id,rows:()=>flow.runs(draft.id)}
}
const wake=(flow,n)=>Promise.all(Array.from({length:n},()=>flow.wake('main')))
async function read(f,actor,expected,path=f.pathname){
  const result=await f.ok(actor,'read',{file_path:path})
  assert.equal(format(result.meta.lines.map(l=>l.text)),expected)
}
const limit={...hostOptions,timeout:480000}
const waves=Number(process.env.PLAN_FILE_WAVES??42)
const iterations=Number(process.env.PLAN_FILE_ITERATIONS??6)
const policies=process.env.PLAN_FILE_POLICY==null?[true,false]:[process.env.PLAN_FILE_POLICY==='1']
for(const nativePolicy of policies)test('multi-step DAG under contention, native observation policy='+nativePolicy,limit,async t=>{
  assert.ok(Number.isInteger(waves)&&waves>=2&&waves*3+2<=planCapacity)
  assert.ok(Number.isInteger(iterations)&&iterations>=1&&iterations<=12)
  const lines=['保留顶部 🐟',...Array.from({length:waves*iterations*3},(_,i)=>'ORDER['+i+']=before_'+i),'保留底部 🦊']
  const f=await mergeHost(t,{file,nativePolicy,base:format(lines)})
  const tasks=[],members=[f.a,f.b,f.db.snapshot(f.team).agents.find(a=>a.name===names[2]).id]
  let after=[]
  for(let i=0;i<waves;i++){
    const ids=members.map((_,n)=>'W'+i+'A'+n)
    for(const [n,member] of members.entries()){
      const reader=n===2&&i%2===0
      tasks.push({id:ids[n],member,task:(reader?'只读检查 ':'修改 ')+file+' 第'+i+'组第'+n+'区',
        writeScopes:reader?[]:[file],after})
    }
    after=ids
  }
  tasks.push({id:'verify',after,member:f.a,task:'只读核对 '+file+' 的完整内容'},
    {id:'finish',after:['verify'],member:f.b,task:'检查最终交付顺序'})
  const started=performance.now()
  const {flow,id,rows}=await plan(f,tasks)
  let accepted=0,conflicts=0,corrected=0,reads=0,wakeups=0,prior
  const latencies=[],settlements=[]
  const commits=[]
  for(const key of ['writeText','editText']){
    const apply=f.fs[key].bind(f.fs)
    f.fs[key]=async(target,body,expected,...rest)=>{
      assert.ok(expected?.version,'no version at commit')
      if(prior)assert.equal(expected.version,prior,'discontinuous version chain')
      const result=await apply(target,body,expected,...rest)
      prior=result.version
      commits.push(f.text())
      return result
    }
  }
  for(let wave=0;wave<waves;wave++){
    await waitFor(()=>f.calls.length>=3*(wave+1))
    const current=rows()
    const jobs=members.map((_,n)=>current.find(r=>r.node==='W'+wave+'A'+n))
    assert.equal(current.length,3*(wave+1))
    assert.deepEqual(jobs.map(r=>r.member),members)
    assert.equal(current.filter(r=>r.status==='running').length,3)
    if(wave)for(const row of jobs)assert.deepEqual(new Set(flow.step(row.run).afterRuns),
      new Set(current.filter(r=>r.node.startsWith('W'+(wave-1)+'A')).map(r=>r.run)))
    const actors=jobs.map(f.agent)
    const writers=wave%2===0?2:3
    for(let it=0;it<iterations;it++){
      const index=wave*iterations+it,base=format(lines),offset=1+index*3
      const hot=index%3===1
      await Promise.all(actors.map(a=>read(f,a,base)))
      reads+=actors.length
      const begin=performance.now()
      const props=Array.from({length:writers},(_,k)=>{
        const n=(k+index)%writers
        const slot=offset+(hot?0:n),before=lines[slot],after='ORDER['+(slot-1)+']=after_'+index+'_'+n
        const full=(index+n)%2===0
        return {slot,n,after,name:full?'write':'edit',args:full?{content:base.replace(before,after)}:edit(before,after)}
      })
      const results=await Promise.all(props.map(async p=>({...p,result:await f.run(actors[p.n],p.name,p.args)})))
      latencies.push(performance.now()-begin)
      const won=new Set(),denied=[]
      const shadow=lines.slice()
      for(const {slot,after,n,result} of results){
        if(result.isError){
          assert.ok(hot,'independent mutation failed '+result.error?.message)
          assert.match(result.error?.message||'',/冲突|同一位置|重叠|合并/)
          denied.push(n);conflicts++
        }else{
          assert.ok(!won.has(slot),'two acknowledged owners on one cell')
          won.add(slot);lines[slot]=after;accepted++
        }
      }
      assert.equal(won.size,hot?1:writers)
      assert.equal(commits.length,won.size)
      for(const snapshot of commits){
        const actual=snapshot.split('\n')
        const changed=shadow.findIndex((line,i)=>line!==actual[i])
        assert.ok(won.delete(changed),'unexpected transient disk change')
        shadow[changed]=lines[changed]
        assert.equal(snapshot,format(shadow))
      }
      assert.equal(f.text(),format(lines))
      commits.length=0
      if(denied.length){
        assert.equal(f.db.get('SELECT count(*) n FROM group_merge_conflicts').n,denied.length)
        // Read latest versions and move each rejected edit to its own untouched cell.
        await Promise.all(denied.map(n=>read(f,actors[n],format(lines))))
        reads+=denied.length
        await Promise.all(denied.map((n,j)=>{
          const slot=offset+1+j,from=lines[slot]
          lines[slot]='ORDER['+(slot-1)+']=corrected_'+index+'_'+n
          return f.ok(actors[n],'edit',edit(from,lines[slot]))
        }))
        corrected+=denied.length
        assert.equal(commits.length,denied.length)
        commits.length=0
      }
      assert.equal(f.text(),format(lines))
      drained(f)
      f.audit.length=0
    }
    const time=performance.now()
    await Promise.all([wake(flow,8),...jobs.toReversed().map(row=>f.deliver(row,'已核对 '+row.node))])
    await wake(flow,8);wakeups+=16
    settlements.push(performance.now()-time)
    assert.equal(rows().filter(r=>r.status==='done').length,3*(wave+1))
  }
  await waitFor(()=>f.calls.length===tasks.length-1)
  const verify=rows().find(r=>r.node==='verify')
  await read(f,f.agent(verify),format(lines));reads++
  assert.ok(!rows().some(r=>r.node==='finish'))
  await f.deliver(verify,'已逐项比对')
  await waitFor(()=>f.calls.length===tasks.length)
  const last=rows().find(r=>r.node==='finish')
  await f.deliver(last,'核对完毕')
  await wake(flow,32);wakeups+=32
  assert.equal(rows().length,tasks.length)
  assert.equal(new Set(rows().map(r=>r.node)).size,tasks.length)
  assert.equal(new Set(f.calls.map(c=>c.task.run)).size,tasks.length)
  assert.equal(f.calls.length,tasks.length)
  assert.equal(flow.read(id).state,'done')
  assert.equal(f.text(),format(lines))
  drained(f)
  t.diagnostic(JSON.stringify({nativePolicy,nodes:tasks.length,waves,iterations,reads,accepted,conflicts,corrected,wakeups,
    writes:accepted+conflicts+corrected,writeWaveMs:timings(latencies),settleMs:timings(settlements),elapsedMs:Math.round(performance.now()-started)}))
})

const person=f=>f.db.snapshot(f.team).agents.find(a=>a.name==='丙').id
const work=(id,member,path=file,after=[])=>({id,member,task:'修改 '+path+' 的 '+id,writeScopes:[path],after})
const verify=(ids,member)=>({id:'verify',member,task:'只读复核最终内容',after:ids})
const sample='顶部\nqty=10\nprice=8\n尾部\n'

for(const nativePolicy of policies){
  test('hold one commit open while reading the same file and writing another file, native='+nativePolicy,hostOptions,async t=>{
    const f=await mergeHost(t,{file,nativePolicy,base:sample})
    const other=join(f.repo,copy)
    writeFileSync(other,sample)
    const {flow,id,rows}=await plan(f,[
      work('A',f.a),work('B',f.b),work('C',person(f),copy),verify(['A','B','C'],f.a)])
    await f.pending(3)
    const jobs=['A','B','C'].map(node=>rows().find(r=>r.node===node))
    const [a,b,c]=jobs.map(f.agent)
    await Promise.all([read(f,a,sample),read(f,c,sample,other)])
    const entered=Promise.withResolvers(),release=Promise.withResolvers()
    const apply=f.fs.editText.bind(f.fs)
    f.fs.editText=async(...args)=>{
      entered.resolve()
      await release.promise
      return apply(...args)
    }
    const primary=f.ok(a,'edit',edit('qty=10','qty=25'))
    await Promise.race([entered.promise,primary.then(()=>assert.fail('missed held write'))])
    let secondary
    try{
      const otherContent=sample.replace('price=8','price=18')
      await Promise.all([read(f,b,sample),f.ok(c,'write',{file_path:other,content:otherContent}),wake(flow,32)])
      assert.equal(readFileSync(other,'utf8'),otherContent)
      secondary=f.run(b,'write',{content:sample.replace('price=8','price=28')})
      await tick()
      await f.deliver(jobs[2],'已更新独立文件')
      assert.equal(f.text(),sample)
      assert.equal(f.calls.length,3)
    }finally{release.resolve()}
    await primary
    const result=await secondary
    assert.equal(result.isError,false,result.error?.message)
    const expected=sample.replace('qty=10','qty=25').replace('price=8','price=28')
    assert.equal(f.text(),expected)
    await Promise.all(jobs.slice(0,2).map(row=>f.deliver(row,'已交付')))
    await f.pending(4)
    const last=rows().find(r=>r.node==='verify')
    await read(f,f.agent(last),expected)
    await f.deliver(last,'完毕')
    assert.equal(flow.read(id).state,'done')
    drained(f)
  })

  test('external mutation cannot be hidden by a stale submission or a text-only completion, native='+nativePolicy,hostOptions,async t=>{
    const f=await mergeHost(t,{file,nativePolicy,base:sample})
    const {flow,id,rows}=await plan(f,[work('A',f.a),work('B',f.b),verify(['A','B'],person(f))])
    await f.pending(2)
    const [ja,jb]=['A','B'].map(node=>rows().find(r=>r.node===node))
    const a=f.agent(ja),b=f.agent(jb)
    await Promise.all([read(f,a,sample),read(f,b,sample)])
    await f.ok(a,'edit',edit('qty=10','qty=11'))
    const outside=sample.replace('qty=10','qty=11').replace('顶部','外部')
    writeFileSync(f.pathname,outside)
    const change={content:sample.replace('price=8','price=98')}
    assert.equal((await f.run(b,'write',change)).isError,true)
    assert.equal((await f.run(b,'edit',edit('price=8','price=98'))).isError,true)
    await Promise.all([f.deliver(ja,'成功'),f.deliver(jb,'已完成')])
    await wake(flow,64)
    assert.equal(rows().find(r=>r.run===ja.run).status,'done')
    assert.equal(rows().find(r=>r.run===jb.run).status,'blocked')
    assert.notEqual(flow.read(id).state,'done')
    assert.equal(f.calls.length,2)
    assert.equal(f.text(),outside)
    assert.equal(f.db.get('SELECT count(*) n FROM group_writer_checks').n,0)
  })
}

test('eight simultaneous plans share one file, wake concurrently and drain without duplicate fan-in',limit,async t=>{
  const count=8
  const lines=Array.from({length:count*2},(_,i)=>'ORDER['+i+']=old')
  const f=await mergeHost(t,{file,base:format(lines)})
  const plans=await Promise.all(Array.from({length:count},async (_,i)=>{
    const data=await plan(f,[work('A',f.a),work('B',f.b),verify(['A','B'],person(f))])
    return {...data,i}
  }))
  const {flow}=plans[0],visited=new Set()
  let peak=0,batches=0
  while(visited.size<count*3){
    await wake(flow,32)
    await waitFor(()=>f.calls.length>visited.size)
    const jobs=plans.flatMap(p=>p.rows().filter(r=>!visited.has(r.run)).map(r=>({p,r})))
    assert.ok(jobs.length>0)
    await f.pending(visited.size+jobs.length)
    const base=format(lines)
    peak=Math.max(peak,jobs.length);batches++
    await Promise.all(jobs.map(({r})=>read(f,f.agent(r),base)))
    await Promise.all(jobs.map(async({p,r})=>{
      if(r.node==='verify'){
        assert.equal(p.rows().filter(row=>row.status==='done').length,2)
        for(const j of [2*p.i,2*p.i+1])assert.equal(lines[j],'ORDER['+j+']=new')
      }else{
        const index=2*p.i+Number(r.node==='B'),from=lines[index]
        assert.equal(from,'ORDER['+index+']=old')
        lines[index]='ORDER['+index+']=new'
        const actor=f.agent(r)
        if(index%2)await f.ok(actor,'edit',edit(from,lines[index]))
        else await f.ok(actor,'write',{content:base.replace(from,lines[index])})
      }
      visited.add(r.run)
    }))
    assert.equal(f.text(),format(lines))
    await Promise.all([wake(flow,32),...jobs.toReversed().map(({r})=>f.deliver(r,'已核对'))])
  }
  await wake(flow,64)
  assert.equal(f.calls.length,3*count)
  for(const p of plans)assert.equal(flow.read(p.id).state,'done')
  drained(f)
  assert.equal(f.db.get('PRAGMA quick_check').quick_check,'ok')
  t.diagnostic(JSON.stringify({plans:count,peak,batches,dispatched:f.calls.length}))
})

test('two conflicts on the same run require two fresh, path-specific corrections before fan-in',hostOptions,async t=>{
  const f=await mergeHost(t,{file,base:sample})
  const other=join(f.repo,copy)
  writeFileSync(other,sample)
  const {flow,rows,id}=await plan(f,[
    ...[f.a,f.b].map((member,i)=>({...work('W'+i,member),task:'修改 '+file+' 和 '+copy,writeScopes:[file,copy]})),
    verify(['W0','W1'],person(f))])
  await f.pending(2)
  const jobs=rows(),[a,b]=jobs.map(f.agent)
  const targets=[other,f.pathname]
  const pending=()=>f.db.get('SELECT count(*) n FROM group_merge_conflicts WHERE run=?',jobs[1].run).n
  await Promise.all(targets.map(async path=>{
    await Promise.all([a,b].map(w=>read(f,w,sample,path)))
    await f.ok(a,'edit',{file_path:path,...edit('qty=10','qty=11')})
    assert.equal((await f.run(b,'edit',{file_path:path,...edit('qty=10','qty=9')})).isError,true)
  }))
  assert.equal(pending(),2)
  await f.deliver(jobs[0],'已交付')
  const latest=sample.replace('qty=10','qty=11')
  for(const [i,path] of targets.entries()){
    await read(f,b,latest,path)
    assert.equal(pending(),2-i)
    await f.ok(b,'edit',{file_path:path,...edit('price=8','price=9')})
    assert.equal(pending(),1-i)
    await wake(flow,16)
    assert.equal(f.calls.length,2)
    assert.equal(readFileSync(path,'utf8'),latest.replace('price=8','price=9'))
  }
  await f.deliver(jobs[1],'已核对两个文件')
  await f.pending(3)
  await f.deliver(rows().find(r=>r.node==='verify'),'验收完成')
  assert.equal(flow.read(id).state,'done')
  drained(f)
})
