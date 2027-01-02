// DSH_BIN=... node --test tests/workflow-delivery42.mjs
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import test from 'node:test'
import {setTimeout as sleep} from 'node:timers/promises'
import {writerWaiting} from '../plugin/group-writers.js'
import {done,edit,entry,exercise,format,lines} from './workflow-write-fixture.mjs'

const options={timeout:45000}
const changed=(...ids)=>format(lines.map((line,i)=>ids.includes(i)?edit(i).new_string:line))
const settled=async(f,job)=>assert.equal((await done(f,job)).status,'done')
const rounds=Number(process.env.WORKFLOW_DELIVERY_ROUNDS||1)
assert.ok(Number.isSafeInteger(rounds)&&rounds>=1&&rounds<=80)

// Delay only the return of an actual native write. The first author must
// retain their original attempt while another writer's bytes are visible.
async function overlap({f,db,wait},author,write,mode='normal'){
  const entered=Promise.withResolvers(),release=Promise.withResolvers()
  f.afterCommit=async()=>{entered.resolve();await release.promise}
  const next=write()
  const {run,id}=author.task
  const before=db.get('SELECT request,attempt FROM stages WHERE run=?',run)
  let delivery
  try{
    await Promise.race([entered.promise,next.then(()=>assert.fail('no native publication'))])
    delivery=done(f,author)
    await wait(()=>writerWaiting(db,run)||db.get('SELECT status FROM threads WHERE run=?',run).status!=='running')
    assert.match(writerWaiting(db,run)||'',/等待写入回执/)
    assert.equal(db.db.isTransaction,false)
    assert.equal(db.get('SELECT count(*) n FROM messages WHERE thread=? AND json_extract(data,\'$.kind\')=\'reply\'',id).n,0)
    if(mode==='outside')writeFileSync(f.pathname,f.text()+'外部新增内容\n')
    if(mode==='cancel')f.flow.active.get(id).controller.abort()
    if(mode==='cancel'||mode==='timeout'){
      await delivery
      assert.equal(writerWaiting(db,run),undefined)
    }else await sleep(25)
  }finally{release.resolve()}
  await next
  const result=await delivery
  assert.deepEqual(db.get('SELECT request,attempt FROM stages WHERE run=?',run),before)
  assert.equal(writerWaiting(db,run),undefined)
  assert.equal(result.status,mode==='normal'?'done':mode==='cancel'?'interrupted':'blocked')
  if(result.status==='blocked')assert.match(JSON.stringify(result),/必改文件待核对/)
  assert.equal(db.get('SELECT count(*) n FROM messages WHERE thread=? AND json_extract(data,\'$.kind\')=\'reply\'',id).n,Number(mode==='normal'))
}

for(let n=0;n<rounds;n++){
  test('42 four child deliveries share one live leader publication '+n,options,t=>
    exercise(t,{sessions:['main','other']},async({f,db,parents,actor,script,child,count,connect,wait})=>{
      const requests=await Promise.all(parents.map(p=>script(p,[entry('甲'),entry('乙','price')])))
      const jobs=(await Promise.all(parents.map((p,i)=>child(p,2,requests[i])))).flat()
      const members=[...parents,...jobs],actors=members.map(actor)
      const compactors=await Promise.all(members.map(connect))
      const compact=()=>Promise.all(compactors.map(c=>c()))
      await Promise.all(actors.map(a=>f.ok(a,'read')))
      await compact()
      await Promise.all(actors.map((a,i)=>(i+n)%2?f.ok(a,'edit',edit(i+1)):f.ok(a,'write',{content:changed(i+1)})))
      await compact()
      await Promise.all([...actors,f.main].map(a=>f.ok(a,'read')))
      await compact()
      const entered=Promise.withResolvers(),release=Promise.withResolvers()
      f.afterCommit=async()=>{entered.resolve();await release.promise}
      const leader=f.ok(f.main,'edit',edit(0))
      const repeated=requests.flatMap(q=>Array.from({length:8},()=>q.submit()))
      for(const promise of repeated)promise.catch(()=>{})
      let replies
      try{
        await Promise.race([entered.promise,leader.then(()=>assert.fail('missing leader publication'))])
        replies=jobs.map(j=>done(f,j))
        await wait(()=>jobs.every(j=>writerWaiting(db,j.task.run)||db.detail(j.task.id).status!=='running'))
        for(const j of jobs)assert.match(writerWaiting(db,j.task.run)||'',/等待写入回执/)
        assert.equal(db.db.isTransaction,false)
        await sleep(40)
      }finally{release.resolve()}
      await leader
      for(const reply of replies)assert.equal((await reply).status,'done')
      for(const [i,q] of requests.entries()){
        const delivered=await q.finish()
        for(const replay of repeated.slice(8*i,8*i+8))assert.deepEqual(await replay,delivered)
      }
      for(const p of parents)await settled(f,p)
      assert.equal(f.text(),changed(0,1,2,3,4,5,6))
      assert.deepEqual(count(),{commits:7,peak:1})
      assert.equal(f.calls.length,6)
      assert.equal(new Set(f.calls.map(c=>c.task.run)).size,6)
      for(const c of members)assert.equal(db.get('SELECT sum(attempt) n FROM stages WHERE run=?',c.task.run).n,1)
    }))

  for(const method of ['edit','write'])test('42 two sessions settle during '+method+' '+n,options,t=>
    exercise(t,{sessions:['main','other']},async ctx=>{
      const {f,parents:[a,b],actor,connect,count}=ctx
      const p=actor(a),q=actor(b)
      const compact=await connect(a)
      await Promise.all([f.ok(p,'read'),f.ok(q,'read')])
      await f.ok(p,'edit',edit(1))
      await f.ok(p,'read')
      await compact()
      await compact()
      await overlap(ctx,a,()=>f.ok(q,method,method==='write'?{content:changed(2)}:edit(2)))
      await f.ok(q,'read')
      await settled(f,b)
      assert.equal(f.text(),changed(1,2))
      assert.deepEqual(count(),{commits:2,peak:1})
      assert.equal(f.calls.length,2)
    }))

  test('42 child settles while a sibling publishes, repeated dispatch stays idempotent '+n,options,t=>
    exercise(t,{},async ctx=>{
      const {f,parents:[parent],actor,script,child,count,connect}=ctx
      const request=await script(parent,[entry('甲'),entry('乙','price')])
      const [a,b]=await child(parent,2,request)
      const p=actor(parent),x=actor(a),y=actor(b)
      const extra=Array.from({length:8},()=>request.submit())
      for(const promise of extra)promise.catch(()=>{})
      await Promise.all([p,x,y].map(a=>f.ok(a,'read')))
      await f.ok(p,'edit',edit(1))
      await f.ok(x,'edit',edit(2))
      await f.ok(x,'read')
      const compactors=await Promise.all([parent,a,b].map(connect))
      for(let i=0;i<3;i++)await Promise.all(compactors.map(compact=>compact()))
      await overlap(ctx,a,()=>f.ok(y,'edit',edit(3)))
      await f.ok(y,'read')
      await settled(f,b)
      const result=await request.finish()
      for(const repeat of extra)assert.deepEqual(await repeat,result)
      assert.deepEqual(await request.submit(),result)
      await f.ok(p,'read')
      await settled(f,parent)
      assert.equal(f.text(),changed(1,2,3))
      assert.deepEqual(count(),{commits:3,peak:1})
      assert.equal(f.calls.length,3)
    }))
}

for(const mode of ['normal','outside','cancel',...(process.env.WORKFLOW_LONG42?['timeout']:[])])
  test('42 member delivery during leader publication '+mode,options,t=>
    exercise(t,{batchStop:mode==='cancel'?'cancelled':'completed'},async ctx=>{
      const {f,parents:[a],actor,count}=ctx
      const p=actor(a)
      await f.ok(p,'read')
      await f.ok(p,'edit',edit(1))
      await Promise.all([f.ok(p,'read'),f.ok(f.main,'read')])
      await overlap(ctx,a,()=>f.run(f.main,'edit',edit(0)),mode)
      assert.equal(f.text(),changed(0,1)+(mode==='outside'?'外部新增内容\n':''))
      assert.deepEqual(count(),{commits:2,peak:1})
      assert.equal(f.calls.length,1)
    }))

test('42 external drift without a live publication never advances a proof',options,t=>
  exercise(t,{},async({f,parents:[a],actor,count})=>{
    const p=actor(a)
    await f.ok(p,'read')
    await f.ok(p,'edit',edit(1))
    await f.ok(p,'read')
    writeFileSync(f.pathname,changed(1,3))
    const result=await done(f,a)
    assert.equal(result.status,'blocked')
    assert.match(JSON.stringify(result),/必改文件待核对/)
    assert.equal(f.text(),changed(1,3))
    assert.deepEqual(count(),{commits:1,peak:1})
  }))
