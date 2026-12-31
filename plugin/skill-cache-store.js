import {DatabaseSync} from 'node:sqlite'
import {createHash,randomUUID} from 'node:crypto'
import {lstatSync,mkdirSync,realpathSync} from 'node:fs'
import {dirname,join,relative} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {need,Notice} from './notice.js'

const digest=x=>createHash('sha256').update(x).digest('hex')
export const foldPath=p=>process.platform==='win32'?p.toLowerCase():p
const stale='缓存版本或更新者已变化。请重新核对，不能沿用旧结果写入。'
const unknown='缓存刷新可能已执行，结果待核对。请先核实原操作，勿重复获取或强制覆盖。'
const invalid='技能缓存必须是本机专用的普通文件，不能使用链接、别名或共享配置目录。'
const busy='缓存正在提交，请稍后重新核对。'
const same=(a,b)=>!relative(a,b)
const locked=e=>[5,6].includes(e?.errcode&255)

// A registered target has one physical identity, regardless of the skill or tenant.
// The host and the team writer use the same dev/ino/size/mtime/ctime version.
export function observe(path){
  need(same(dirname(path),realpathSync.native(dirname(path))),invalid)
  const s=lstatSync(path,{bigint:true,throwIfNoEntry:false})
  if(!s)return {version:'-',time:0}
  need(s.isFile()&&s.nlink===1n&&same(path,realpathSync.native(path)),invalid)
  return {version:[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join(':'),time:s.size?Number(s.mtimeMs):0}
}

export function cacheSlot(base,rule){
  const folder=join(base,'skill-cache-state')
  const path=rule.path
  const file=join(folder,digest(foldPath(path))+'.sqlite')
  const scope=digest(JSON.stringify([rule.team,rule.skill,rule.provider,rule.scope,rule.name,rule.members,
    rule.mode,rule.ttl,rule.lease,rule.idempotent]))
  // A local notification is only a reason to recheck. It never grants a
  // read, elects a writer or substitutes for the persisted generation.
  let local
  const listeners=new Set()
  function notified(ms,signal){
    signal?.throwIfAborted()
    return new Promise(resolve=>{
      function wake(){
        clearTimeout(timer)
        listeners.delete(wake)
        signal?.removeEventListener('abort',wake)
        resolve()
      }
      const timer=setTimeout(wake,ms)
      listeners.add(wake)
      signal?.addEventListener('abort',wake,{once:true})
    })
  }
  function connect(){
    mkdirSync(folder,{recursive:true,mode:0o700})
    need(same(folder,realpathSync.native(folder))&&!lstatSync(folder).isSymbolicLink(),invalid)
    const meta=lstatSync(file,{throwIfNoEntry:false})
    need(!meta||meta.isFile()&&meta.nlink===1,invalid)
    const db=new DatabaseSync(file)
    try{
      // In rollback-journal mode IMMEDIATE still allows a competing SHARED
      // lock to fail COMMIT. Acquire the per-record EXCLUSIVE lock up front,
      // while it is still safe to retry. Never replay the native publisher.
      db.exec('PRAGMA busy_timeout=0; BEGIN EXCLUSIVE; CREATE TABLE IF NOT EXISTS slot (id INTEGER PRIMARY KEY CHECK(id=1),data TEXT NOT NULL)')
      const row=db.prepare('SELECT data FROM slot WHERE id=1').get()
      const state=row?JSON.parse(row.data):null
      need(!state||state.scope===scope,'该缓存路径已绑定其他身份或规则，请使用独立路径或离线核对配置。')
      return {db,state,save(value){
        db.prepare('INSERT OR REPLACE INTO slot VALUES(1,?)').run(JSON.stringify({...value,scope}))
        db.exec('COMMIT')
        local=value.until>Date.now()?value:undefined
        if(!local)for(const wake of listeners)wake()
      }}
    }catch(e){db.close();throw e}
  }
  // All waits are outside SQLite and outside the business-file writer. The
  // sole asynchronous transaction surrounds one already approved native write.
  async function transaction(signal,timeout,action){
    const until=performance.now()+timeout
    let tx
    for(let attempt=0;!tx;attempt++){
      signal?.throwIfAborted()
      try{tx=connect()}catch(e){
        if(!locked(e))throw e
        need(performance.now()<until,busy)
        await delay(Math.min(80,5+attempt*5)+Math.floor(Math.random()*9),undefined,{signal})
      }
    }
    try{
      const result=action(tx)
      // Do not yield a synchronous transaction to another caller in this
      // process while still holding an exclusive OS lock.
      return result?.then?await result:result
    }finally{tx.db.close()}
  }
  const valid=(s,ticket,stamp)=>s&&s.owner===ticket.owner&&s.generation===ticket.generation&&
    s.operation===ticket.operation&&s.version===stamp&&s.until>Date.now()
  async function acquire(owner,signal,check,{wait=Math.max(30000,2*rule.lease+1000),readOnly=false,canRefresh,onWait}={}){
    const until=performance.now()+wait
    for(let attempt=0;;attempt++){
      if(local&&local.owner!==owner&&local.until>Date.now()){
        check()
        onWait?.()
        const remaining=until-performance.now()
        need(remaining>0,'其他成员正在刷新缓存。请稍后重新读取，不要自行获取或写入。')
        await notified(Math.min(500,remaining,local.until-Date.now()),signal)
        continue
      }
      const result=await transaction(signal,Math.max(0,until-performance.now()),({state:s,save})=>{
        check()
        const {version,time}=observe(path),now=Date.now()
        if(s&&s.phase!=='ready'){
          if(s.owner===owner&&s.until>now){
            need(s.version===version,stale)
            return {...s,joined:true}
          }
          if(s.until>now)return null
          // Never steal an uncertain external action. An explicitly idempotent
          // provider can retry the same operation only on the unchanged base.
          need(s.phase==='reserved'||rule.idempotent&&version===s.version,unknown)
        }else{
          if(s&&s.version!==version&&version!=='-')throw new Notice(unknown)
          const written=s?.version===version?s.written:time
          if(time>0&&written>0&&written<=now&&now-written<rule.ttl){
            const ready={phase:'ready',version,written}
            if(!s)save(ready)
            return ready
          }
        }
        need(!readOnly,'缓存需要刷新。请先用 skill_cache acquire 取得更新资格，再按技能说明操作。')
        const allowed=canRefresh?.()
        if(allowed==='wait')return 'wait'
        need(!canRefresh||allowed,'该成员不能更新此缓存。请由有写入权限的成员刷新后再读取。')
        const ticket={phase:'reserved',owner,version,generation:randomUUID(),until:now+rule.lease,
          operation:s&&s.phase!=='ready'&&s.version===version?s.operation:randomUUID()}
        save(ticket)
        return ticket
      })
      if(result==='wait'){
        need(performance.now()<until,'缓存文件仍由原分工占用，尚未发起刷新。请核对原分工。')
      }else if(result)return result
      else onWait?.()
      need(performance.now()<until,'其他成员正在刷新缓存。请稍后重新读取，不要自行获取或写入。')
      await delay(Math.min(250,15+attempt*12),undefined,{signal})
    }
  }
  function begin(ticket,signal,check){
    return transaction(signal,1500,({state:s,save})=>{
      need(valid(s,ticket,observe(path).version)&&s.phase==='reserved',stale)
      const started={...s,phase:'refreshing',until:Date.now()+rule.lease}
      check(started)
      save(started)
      return started
    })
  }
  // Cancelling a reservation is safe. After begin, preserve the uncertain
  // operation even when the owner explicitly aborts or loses its turn.
  function abandon(ticket,reservedOnly=false){
    return transaction(undefined,1000,({state:s,save})=>{
      if(s?.owner===ticket.owner&&s.generation===ticket.generation&&(!reservedOnly||s.phase==='reserved'))save({...s,until:0})
    })
  }
  function publish(ticket,signal,check,next){
    return transaction(signal,1500,async({state:s,save})=>{
      check()
      need(valid(s,ticket,observe(path).version)&&s.phase==='refreshing',stale)
      const result=await next()
      if(result.isError)return result
      const {version,time}=observe(path)
      need(version!==s.version&&time>0,unknown)
      // Persist success even if notification or the caller is subsequently lost.
      save({phase:'ready',version,written:Date.now()})
      return result
    })
  }
  // Offline administrative reconciliation only. Never exposed as a model tool.
  const revision=(s,version)=>digest(JSON.stringify([scope,s,version]))
  function status(){
    return transaction(undefined,1000,({state:s})=>{
      const {version,time}=observe(path),now=Date.now()
      const active=s?.until>now
      const written=s?.written??time
      const phase=active?s.phase:s?.phase==='refreshing'||s&&s.version!==version&&version!=='-'?'verify':
        s?.phase==='reserved'||!time||!written||written>now||now-written>=rule.ttl?'expired':'ready'
      return {phase,revision:revision(s,version)}
    })
  }
  function reconcile(expected,accept){
    return transaction(undefined,1000,({state:s,save})=>{
      const {version,time}=observe(path)
      need(expected===revision(s,version)&&(!s?.owner||s.until<=Date.now())&&(!accept||time>0),stale)
      save({phase:'ready',version,written:accept?Date.now():0})
    })
  }
  return {acquire,begin,abandon,publish,status,reconcile}
}
