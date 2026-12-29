// DSH_BIN must point to the local DSH entry point. Uses a temporary workspace,
// SQLite-backed dispatch, native host tools and simulated model transports.
// node --expose-gc --test tests/merge-pressure144.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {writerWaiting} from '../plugin/group-writers.js'

const names=[...'甲乙丙丁戊己庚辛']
const width=names.length
const nativePolicy=process.env.MERGE_NATIVE_POLICY!=='0'
const rounds=Number(process.env.MERGE_ROUNDS??96)
const file='src/orders.txt'
const format=lines=>lines.join('\n')+'\n'
const ms=n=>+n.toFixed(2)
function timing(values){
  const t=values.slice().sort((a,b)=>a-b)
  const percentile=p=>ms(t[Math.ceil(t.length*p)-1])
  return {samples:t.length,p50:percentile(.5),p95:percentile(.95),max:percentile(1)}
}
function drained(f,jobs){
  for(const table of ['group_writer_queue','group_writer_checks','group_main_writes']){
    assert.equal(f.db.get('SELECT count(*) n FROM '+table).n,0,table+' not drained')
  }
  for(const job of jobs)assert.equal(writerWaiting(f.db,job.run),undefined)
}
function exact(f,lines,round){
  const bytes=readFileSync(f.pathname),expected=Buffer.from(format(lines))
  if(bytes.equals(expected))return
  const actual=bytes.toString('utf8').split('\n')
  const i=lines.findIndex((line,i)=>actual[i]!==line)
  assert.fail('round '+round+' unexpected bytes at '+i+': '+JSON.stringify({expected:lines[i],actual:actual[i],bytes:bytes.length,size:expected.length}))
}

async function startTeam(f){
  const jobs=[]
  // Respect the real per-dispatch cap. No member is allowed to return
  // until the final round has verified every other member's changes.
  for(let i=0;i<width;i+=3){
    const tasks=names.slice(i,i+3).map(member=>({member,task:'修改 '+file+' 的'+member+'区',writeScopes:[file]}))
    jobs.push(...await f.send(tasks))
  }
  await f.pending(width)
  assert.equal(new Set(jobs.map(j=>j.run)).size,width)
  const actors=jobs.map(f.agent)
  assert.equal(new Set(actors.map(a=>a.session.id)).size,width)
  drained(f,jobs)
  return {actors,jobs}
}

test('8 live writers alternate native write and edit on the same baseline, losing only explicit conflicts',
  {...hostOptions,timeout:360000},async t=>{
    assert.ok(Number.isInteger(rounds)&&rounds>=4&&rounds<=224,'MERGE_ROUNDS must be in [4,224]')
    // Each round addresses fresh cells, so the oracle checks all previous
    // accepted changes as well as untouched cells and both file boundaries.
    const lines=['核对订单 · 🐟',...Array.from({length:rounds*width},(_,i)=>'record'+i+'=initial'+i),'未修改的尾行']
    const f=await mergeHost(t,{nativePolicy,base:format(lines),extras:names.slice(2),file})
    const start=performance.now()
    const {jobs,actors}=await startTeam(f)
    const dispatchMs=ms(performance.now()-start)
    const batches=[],writes=[],reads=[]
    // Inspect every accepted native version, including transient versions
    // that a later successful edit might otherwise mask.
    const commits=[]
    let prior
    for(const method of ['writeText','editText']){
      const invoke=f.fs[method].bind(f.fs)
      f.fs[method]=async(target,body,expected,...rest)=>{
        const next=await invoke(target,body,expected,...rest)
        commits.push({prior:expected?.version,after:next.version,text:f.text()})
        return next
      }
    }
    let accepted=0,conflicts=0
    let unresolved
    const wins=Array(width).fill(0)
    for(let round=0;round<rounds;round++){
      const begin=performance.now(),signal=AbortSignal.timeout(30000)
      await Promise.all(actors.map(async actor=>{
        const result=await f.ok(actor,'read',{},signal)
        const observed=result.meta.lines
        assert.equal(observed.length,lines.length)
        for(let i=0;i<lines.length;i++)assert.equal(observed[i].text,lines[i],'stale host snapshot at row '+i)
      }))
      const baseTime=performance.now()
      reads.push(baseTime-begin)
      // Rotate the submitter order and alternate the intentional collision
      // between all-write and mixed write/edit rounds. Do not assume a winner.
      const collide=round%4===3
      const proposals=Array.from({length:width},(_,p)=>{
        const lane=(round+p*3)%width
        const slot=1+round*width+(collide&&lane===1?0:lane)
        const from=lines[slot],to=from.split('=')[0]+'=winner_'+round+'_'+lane
        const full=round%8===3||(round%8!==1&&(lane+round)%2===0)
        const name=full?'write':'edit'
        const args=full?{content:format(lines.with(slot,to))}:{old_string:from,new_string:to}
        return {lane,slot,to,name,args}
      })
      const outcomes=await Promise.all(proposals.map(async p=>{
        const call=performance.now()
        const result=await f.run(actors[p.lane],p.name,p.args,signal)
        writes.push(performance.now()-call)
        return {...p,result}
      }))
      batches.push(performance.now()-baseTime)
      const changed=new Set()
      unresolved=undefined
      const expected=lines.slice()
      for(const {lane,slot,to,result} of outcomes){
        if(result.isError){
          assert.ok(collide&&lane<2,'round '+round+' unrelated lane '+lane+' failed: '+result.error?.message)
          assert.match(result.error?.message||'',/冲突|同一位置|重叠|合并|重新读取/)
          conflicts++
          unresolved=jobs[lane].run
          continue
        }
        assert.equal(result.isError,false)
        assert.ok(!changed.has(slot),'two members claimed success for the same cell')
        changed.add(slot)
        lines[slot]=to
        wins[lane]++
        accepted++
      }
      assert.equal(changed.size,width-Number(collide),'one winner per changed cell')
      assert.equal(commits.length,changed.size,'exactly one physical file change per acknowledged write')
      for(const commit of commits){
        assert.ok(commit.prior&&commit.after)
        if(prior)assert.equal(commit.prior,prior,'native compare and swap version chain is continuous')
        prior=commit.after
        const actual=commit.text.split('\n')
        assert.equal(actual.pop(),'')
        assert.equal(actual.length,expected.length)
        const row=actual.findIndex((line,j)=>line!==expected[j])
        assert.ok(changed.delete(row),'native commit must only change one expected, previously unmodified cell')
        expected[row]=lines[row]
        assert.ok(commit.text===format(expected),'transient file content lost or changed a different cell')
      }
      commits.length=0
      assert.equal(changed.size,0)
      exact(f,lines,round)
      drained(f,jobs)
      assert.equal(f.calls.length,width)
      // The test harness retains an audit trail. Drop completed rounds to
      // avoid charging that harness memory to the product under stress.
      f.audit.length=0
    }
    assert.equal(conflicts,Math.floor(rounds/4))
    assert.equal(accepted,width*rounds-conflicts)
    assert.ok(wins.every(n=>n>=rounds-conflicts))
    await Promise.all(jobs.map(j=>f.deliver(j,'已保存各自负责的修改')))
    for(const {run} of jobs)assert.equal(f.db.get('SELECT status FROM threads WHERE run=?',run).status,run===unresolved?'blocked':'done')
    drained(f,jobs)
    exact(f,lines,'after delivery')
    assert.equal(f.calls.length,width)
    assert.equal(f.db.get('PRAGMA quick_check').quick_check,'ok')
    t.diagnostic(JSON.stringify({nativePolicy,width,rounds,accepted,conflicts,dispatchMs,readBarrierMs:timing(reads),
      writeCallMs:timing(writes),writeBarrierMs:timing(batches),elapsedMs:ms(performance.now()-start)}))
  })

test('hot cell accepts one winner, then all 8 can re-read and change separate tokens on the very same line',
  hostOptions,async t=>{
    const cells=names.map((_,i)=>'slot'+i+'=token'+i)
    const base='head\n'+cells.join(' ; ')+'\ntail\n'
    const f=await mergeHost(t,{nativePolicy,base,extras:names.slice(2),file})
    const {actors,jobs}=await startTeam(f)
    const signal=AbortSignal.timeout(20000)
    const reread=()=>Promise.all(actors.map(actor=>f.ok(actor,'read',{},signal)))
    const race=(snapshot,from,to)=>Promise.all(actors.map((actor,i)=>i%2
      ?f.run(actor,'edit',{old_string:from(i),new_string:to(i)},signal)
      :f.run(actor,'write',{content:snapshot.replace(from(i),to(i))},signal)))
    await reread()
    const wins=i=>'owner'+i
    const results=await race(base,()=>'token0',wins)
    const winner=results.findIndex(reply=>!reply.isError)
    assert.equal(results.filter(reply=>!reply.isError).length,1)
    for(const result of results)if(result.isError)assert.match(result.error?.message||'',/冲突|同一位置|重叠|合并/)
    const current=base.replace('token0',wins(winner))
    assert.equal(f.text(),current)
    drained(f,jobs)
    await reread()
    const from=i=>i?'token'+i:wins(winner)
    const to=i=>'confirmed'+i
    for(const result of await race(current,from,to))assert.equal(result.isError,false,result.error?.message)
    const final='head\n'+names.map((_,i)=>'slot'+i+'='+to(i)).join(' ; ')+'\ntail\n'
    assert.equal(f.text(),final)
    drained(f,jobs)
    await Promise.all(jobs.map(j=>f.deliver(j,'已重新核对并提交')))
    for(const {run} of jobs)assert.equal(f.db.get('SELECT status FROM threads WHERE run=?',run).status,'done')
    assert.equal(f.db.get('SELECT count(*) n FROM group_merge_conflicts').n,0)
    assert.equal(f.text(),final)
    drained(f,jobs)
  })
