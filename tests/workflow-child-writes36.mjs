// DSH_BIN=... node --test tests/workflow-child-writes36.mjs
import assert from 'node:assert/strict'
import {writeFileSync,readFileSync,linkSync} from 'node:fs'
import {join} from 'node:path'
import test from 'node:test'
import {setTimeout as sleep} from 'node:timers/promises'
import {exercise,file,lines,format,entry,edit,done} from './workflow-write-fixture.mjs'

const options={timeout:45000}
for(const scope of [file,'src'])test('36 parent declaration, same-profile copy and fixed member '+scope,options,t=>
  exercise(t,{scope},async({f,parents:[p],actor,script,child,count})=>{
    const batch=await script(p,[entry('甲'),entry('乙','price')])
    const jobs=await child(p,2,batch)
    const actors=[f.main,actor(p),...jobs.map(actor)]
    await Promise.all(actors.map(a=>f.ok(a,'read')))
    const members=actors.map((a,i)=>f.ok(a,'edit',edit(i)))
    const owner=scope==='src'?members.shift():null
    owner?.catch(()=>{})
    await Promise.all(members)
    assert.equal(f.text(),format(lines.map((v,i)=>i<4&&(i||!owner)?edit(i).new_string:v)))
    assert.deepEqual(count(),{commits:owner?3:4,peak:1})
    await Promise.all(actors.slice(1).map(a=>f.ok(a,'read')))
    for(const job of jobs)assert.equal((await done(f,job)).status,'done')
    const first=await batch.finish()
    assert.deepEqual(await batch.submit(),first)
    assert.equal((await done(f,p)).status,'done')
    await owner
    assert.equal(f.text(),format(lines.map((v,i)=>i<4?edit(i).new_string:v)))
    assert.equal(f.calls.length,3)
  }))

test('36 child reads between sibling physical save and receipt without breaking parent version chain',options,t=>
  exercise(t,{},async({f,parents:[p],actor,script,child,count})=>{
    const batch=await script(p,[entry('甲'),entry('乙','price')])
    const [a,b]=await child(p,2,batch)
    await Promise.all([p,a].map(call=>f.ok(actor(call),'read')))
    const saved=Promise.withResolvers(),release=Promise.withResolvers()
    f.afterCommit=async()=>{saved.resolve();await release.promise}
    const first=f.ok(actor(a),'edit',edit(2))
    await Promise.race([first,saved.promise])
    const read=f.ok(actor(b),'read')
    try{await Promise.race([read,sleep(180)])}finally{release.resolve()}
    await first
    assert.equal((await read).meta.lines[2].text,edit(2).new_string)
    await f.ok(actor(p),'edit',edit(1))
    await f.ok(actor(b),'edit',edit(3))
    assert.equal(f.text(),format(lines.map((v,i)=>i&&i<4?edit(i).new_string:v)))
    assert.deepEqual(count(),{commits:3,peak:1})
    for(const job of [a,b,p])await f.ok(actor(job),'read')
    for(const job of [a,b])assert.equal((await done(f,job)).status,'done')
    await batch.finish()
    assert.equal((await done(f,p)).status,'done')
  }))

test('36 parent scope frozen, undeclared target and external files denied before disk access',options,t=>
  exercise(t,{},async({f,parents:[p],actor,script,child,count})=>{
    const unapproved=await script(p,[entry('乙','other','修改 src/config.txt 的库存数量')])
    await assert.rejects(unapproved.promise,/上级已声明/)
    assert.equal(f.calls.length,1)
    const batch=await script(p,[entry('乙')])
    const [a]=await child(p,1,batch)
    const other=join(f.repo,'src','config.txt'),external=join(f.path,'config.txt'),alias=join(f.repo,'alias.txt')
    writeFileSync(other,'limit=0\n')
    writeFileSync(external,'outside\n')
    linkSync(external,alias)
    for(const file_path of [external,alias]){
      const result=await f.run(actor(a),'read',{file_path})
      assert.ok(result.isError)
      assert.doesNotMatch(JSON.stringify(result),/outside/)
    }
    await f.ok(actor(a),'read',{file_path:other})
    const denied=await f.run(actor(a),'edit',{file_path:other,old_string:'limit=0',new_string:'limit=1'})
    assert.ok(denied.isError)
    assert.match(denied.error.message,/上级已声明/)
    assert.equal(readFileSync(other,'utf8'),'limit=0\n')
    assert.equal(count().commits,0)
    for(const [i,call] of [a,p].entries()){
      await f.ok(actor(call),'read')
      await f.ok(actor(call),'edit',edit(i?1:2))
      await f.ok(actor(call),'read')
      assert.equal((await done(f,call)).status,'done')
      if(!i)await batch.finish()
    }
    assert.equal(count().commits,2)
  }))

test('36 no parent declaration is not an unrestricted write grant',options,t=>
  exercise(t,{scope:null,readOnly:true},async({f,parents:[p],actor,script,child,count})=>{
    const batch=await script(p,[entry('乙','read','只读核对订单记录')])
    const [a]=await child(p,1,batch)
    await f.ok(actor(a),'read')
    const denied=await f.run(actor(a),'edit',edit(1))
    assert.equal(denied.isError,true)
    assert.match(denied.error.message,/上级已声明/)
    assert.equal(f.text(),format(lines))
    assert.equal(count().commits,0)
    assert.equal((await done(f,a)).status,'done')
    await batch.finish()
    assert.equal((await done(f,p)).status,'done')
  }))

test('36 child contribution never substitutes for a mandatory parent write',options,t=>
  exercise(t,{},async({f,parents:[p],actor,script,child,count})=>{
    const batch=await script(p,[entry('乙')])
    const [a]=await child(p,1,batch)
    await f.ok(actor(a),'read')
    await f.ok(actor(a),'edit',edit(2))
    await f.ok(actor(a),'read')
    assert.equal((await done(f,a)).status,'done')
    await batch.finish()
    await f.ok(actor(p),'read')
    const parent=await done(f,p)
    assert.equal(parent.status,'blocked')
    assert.match(JSON.stringify(parent),/必改文件待核对/)
    assert.equal(count().commits,1)
  }))

const rounds=Number(process.env.CHILD_FILE_ROUNDS||1)
assert.ok(Number.isSafeInteger(rounds)&&rounds>=1&&rounds<=80)
for(let round=0;round<rounds;round++)test('36 two sessions, matching parent copies and fixed members after repeated compaction '+round,options,t=>
  exercise(t,{sessions:['main','other']},async({f,parents,actor,connect,script,child,count})=>{
    const batches=await Promise.all(parents.map(p=>script(p,[entry('甲'),entry('乙','price')])))
    const jobs=await Promise.all(parents.map((p,i)=>child(p,2,batches[i])))
    const actors=[f.main,...parents.flatMap((p,i)=>[p,...jobs[i]].map(actor))]
    const compactors=await Promise.all(f.calls.map(connect))
    const compact=()=>Promise.all(compactors.map(compact=>compact()))
    const read=()=>Promise.all(actors.map(a=>f.ok(a,'read')))
    const proposals=actors.map((a,i)=>(round+i)%2?['write',{content:format(lines.with(i,edit(i).new_string))}]:['edit',edit(i)])
    const retries=batches.map(b=>b.submit())
    for(const r of retries)r.catch(()=>{})
    await read()
    await compact()
    await compact()
    await Promise.all(actors.map((a,i)=>f.ok(a,...proposals[i])))
    await compact()
    await read()
    assert.equal(f.text(),format(lines.map((v,i)=>i<7?edit(i).new_string:v)))
    const repeats=await Promise.all(actors.map((a,i)=>f.run(a,...proposals[i])))
    for(const result of repeats){
      assert.equal(result.isError,true)
      assert.match(result.error.message,/拦截重复执行/)
    }
    assert.deepEqual(count(),{commits:7,peak:1})
    for(const job of jobs.flat())assert.equal((await done(f,job)).status,'done')
    for(const [i,b] of batches.entries()){
      const before=await b.finish()
      assert.deepEqual(await retries[i],before)
      assert.deepEqual(await b.submit(),before)
    }
    for(const p of parents)assert.equal((await done(f,p)).status,'done')
    assert.equal(f.calls.length,6)
    assert.equal(new Set(f.calls.map(c=>c.task.run)).size,6)
  }))


test('36 read delayed between tool guard and dispatch uses the actually observed version',options,t=>
  exercise(t,{},async({f,parents:[p],actor,script,child,count})=>{
    const batch=await script(p,[entry('乙')])
    const [a]=await child(p,1,batch)
    await f.ok(actor(p),'read')
    const queued=Promise.withResolvers(),release=Promise.withResolvers()
    const prior=f.ctx.waterfall
    f.ctx.waterfall=(...args)=>{
      const exec=args[2]
      if(args[1]==='tools/execute'&&exec.agent===actor(a)&&exec.name==='read'){
        queued.resolve()
        return release.promise.then(()=>prior(...args))
      }
      return prior(...args)
    }
    const read=f.ok(actor(a),'read')
    await Promise.race([read,queued.promise])
    try{await f.ok(actor(p),'edit',edit(1))}finally{release.resolve()}
    assert.equal((await read).meta.lines[1].text,edit(1).new_string)
    await f.ok(actor(a),'edit',edit(2))
    assert.equal(f.text(),format(lines.map((v,i)=>i&&i<3?edit(i).new_string:v)))
    assert.deepEqual(count(),{commits:2,peak:1})
    for(const job of [a,p])await f.ok(actor(job),'read')
    assert.equal((await done(f,a)).status,'done')
    await batch.finish()
    assert.equal((await done(f,p)).status,'done')
  }))
