import {test} from 'node:test'
import assert from 'node:assert/strict'
import {fork} from 'node:child_process'
import {once} from 'node:events'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {mkdtempSync,mkdirSync,rmSync,readFileSync,writeFileSync,realpathSync,utimesSync,linkSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {cacheSlot,observe} from '../plugin/skill-cache-store.js'
import {cacheRules} from '../plugin/skill-cache.js'

const check=()=>{}
const host={timeout:90000}
function setup(t,config={}){
  const base=realpathSync.native(mkdtempSync(join(tmpdir(),'demo-cache27-')))
  const folder=join(base,'data')
  mkdirSync(folder)
  const path=join(folder,'demo.txt')
  writeFileSync(path,'0')
  utimesSync(path,10,10)
  const rule={path,name:'test',scope:'fixture',team:'team',skill:'counter',provider:'fixture',
    mode:'explicit',members:[],ttl:60000,lease:5000,idempotent:false,...config}
  const peers=[]
  t.after(async()=>{
    await Promise.all(peers.map(async p=>{
      if(p.exitCode!==null||p.signalCode!==null)return
      const exit=once(p,'exit')
      p.kill()
      await exit
    }))
    rmSync(base,{recursive:true,force:true,maxRetries:5,retryDelay:100})
  })
  const spawn=async()=>{
    const p=fork(new URL('./skill-cache-peer27.mjs',import.meta.url),[],{execArgv:['--no-warnings'],windowsHide:true})
    peers.push(p)
    assert.ok((await once(p,'message'))[0].ready)
    return async(fault,hold)=>{
      const answer=once(p,fault?'exit':'message')
      p.send({base,rule,fault,hold})
      return (await answer)[0]
    }
  }
  return {base,rule,path,slot:cacheSlot(base,rule),spawn}
}

test('27 multi-process contention, one publish per expired version',host,async t=>{
  const {spawn,path,slot}=setup(t)
  const count=Number(process.env.CACHE_WORKERS||6),rounds=Number(process.env.CACHE_ROUNDS||10)
  const workers=await Promise.all(Array.from({length:count},spawn))
  for(let round=1;round<=rounds;round++){
    if(round>1)await slot.reconcile((await slot.status()).revision,false)
    const all=await Promise.all(workers.map(call=>call()))
    assert.deepEqual(all.filter(a=>a.error),[])
    assert.equal(all.filter(a=>!a.hit).length,1)
    assert.ok(all.every(a=>a.value===round))
    assert.equal(+readFileSync(path),round)
  }
  t.diagnostic(JSON.stringify({processes:count,requests:count*rounds,writes:rounds,reused:(count-1)*rounds}))
})
for(const [phase,code] of Object.entries({reserved:71,started:72,written:73,saved:74})){
  test('27 process lost at '+phase,host,async t=>{
    const {spawn,path,slot}=setup(t,{lease:400})
    const [lost,other]=await Promise.all([spawn(),spawn()])
    assert.equal(await lost(phase),code)
    const r=await other()
    if(phase==='reserved')assert.deepEqual(r,{hit:false,value:1})
    else if(phase==='saved')assert.deepEqual(r,{hit:true,value:1})
    else{
      assert.match(r.error,/待核对/)
      assert.equal(+readFileSync(path),phase==='written'?1:0)
      const status=await slot.status()
      assert.equal(status.phase,'verify')
      await slot.reconcile(status.revision,phase==='written')
      await assert.rejects(slot.reconcile(status.revision,false),/变化/)
      assert.deepEqual(await other(),{hit:phase==='written',value:1})
    }
    assert.equal(+readFileSync(path),1)
  })
}
test('27 old generation cannot act on a replacement even with identical operation and owner',async t=>{
  const {slot}=setup(t,{idempotent:true})
  const first=await slot.begin(await slot.acquire('a',undefined,check),undefined,check)
  await slot.abandon(first)
  const second=await slot.begin(await slot.acquire('a',undefined,check),undefined,check)
  assert.equal(second.operation,first.operation)
  assert.notEqual(second.generation,first.generation)
  await slot.abandon(first)
  await assert.rejects(slot.publish(first,undefined,check,()=>assert.fail('old writer')),/变化/)
  assert.equal((await slot.acquire('a',undefined,check)).generation,second.generation)
})
test('27 slow publish fences another process beyond lease without blocking another path',host,async t=>{
  const {slot,path,spawn}=setup(t,{lease:450,idempotent:true})
  const competitor=await spawn()
  const start=await slot.begin(await slot.acquire('a',undefined,check),undefined,check)
  const started=Promise.withResolvers()
  const publishing=slot.publish(start,undefined,check,async()=>{
    started.resolve()
    await delay(720)
    writeFileSync(path,'1')
    return {isError:false}
  })
  await started.promise
  const waiting=competitor()
  const other=setup(t)
  assert.equal((await other.slot.acquire('b',undefined,check)).phase,'reserved')
  await publishing
  assert.deepEqual(await waiting,{hit:true,value:1})
})
test('27 registration is unique per file, identities never share on reconfiguration, links rejected',async t=>{
  const {base,rule,slot,path}=setup(t)
  await slot.acquire('a',undefined,check)
  for(const key of ['team','skill','scope','provider','name']){
    await assert.rejects(cacheSlot(base,{...rule,[key]:'another'}).acquire('a',undefined,check),/其他身份/)
  }
  const entry={...rule,ttlSeconds:60}
  writeFileSync(join(base,'skill-cache.json'),JSON.stringify({version:1,entries:[entry,{...entry,name:'another'}]}))
  assert.throws(()=>cacheRules(base),/核对/)
  linkSync(path,join(base,'alias.txt'))
  assert.throws(()=>observe(path),/普通文件/)
})
