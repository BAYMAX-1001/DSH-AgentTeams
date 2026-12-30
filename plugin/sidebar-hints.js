import {open,writeFile,rename,unlink} from 'node:fs/promises'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'

// Per-installation display hints, separate from the team database and the
// scheduler. Do not persist bodies, paths, identities or host revision tokens.
// Host tokens are comparable only for the lifetime of one provider.
const stores=new WeakMap()
const states=new Set(['done','failed','stopped','review','attention','input','decision','approval'])
const limit=1024,age=7*86400000
const valid=(item,now)=>Array.isArray(item)&&item.length===4&&typeof item[0]==='string'&&
  /^[a-f0-9]{64}$/.test(item[0])&&states.has(item[1])&&Number.isSafeInteger(item[2])&&item[2]>=0&&
  Number.isSafeInteger(item[3])&&item[3]<=now&&item[3]>now-age

async function load(store){
  let file
  try{
    file=await open(store.path,'r')
    const buf=Buffer.alloc(160001)
    const {bytesRead}=await file.read(buf)
    if(bytesRead===buf.length)return
    const items=JSON.parse(buf.toString('utf8',0,bytesRead))
    if(!Array.isArray(items))return
    const now=Date.now(),saved=new Map()
    for(const item of items.slice(-limit))if(valid(item,now)&&!store.touched.has(item[0]))saved.set(item[0],item)
    store.map=new Map([...saved,...store.map].slice(-limit))
  }catch{/* Cache misses and unusable files do not block a status response. */}
  finally{store.touched=null;await file?.close().catch(()=>{})}
}

async function write(store){
  await store.ready
  if(!store.dirty)return
  store.dirty=false
  const tmp=store.path+'.'+randomUUID()+'.tmp'
  try{
    await writeFile(tmp,JSON.stringify([...store.map.values()]),{flag:'wx',mode:0o600})
    await rename(tmp,store.path)
  }catch{await unlink(tmp).catch(()=>{})}
}
function flush(store){
  clearTimeout(store.timer)
  store.timer=null
  return store.writes=store.writes.then(()=>write(store))
}
export function closeHints(room){
  const store=stores.get(room)
  if(!store)return
  stores.delete(room)
  return flush(store)
}
export function sidebarHints(room,result){
  if(room.closing||!room.db.base||!result.entries.some(r=>r.badgeVersion))return result
  let store=stores.get(room)
  if(!store){
    stores.set(room,store={path:join(room.db.base,'sidebar-hints.json'),map:new Map(),touched:new Set(),writes:Promise.resolve()})
    store.ready=load(store)
  }
  const now=Date.now()
  for(const row of result.entries){
    const key=row.badgeVersion
    if(!key)continue
    const saved=store.map.get(key)
    if(!row.discardBadge&&!row.historyUnavailable&&row.state==='checking'){
      if(!row.preview&&valid(saved,now))row.preview={state:saved[1],pending:saved[2]}
      continue
    }
    store.touched?.add(key)
    const count=row.pending||0
    if(!row.discardBadge&&states.has(row.state)){
      if(saved&&saved[1]===row.state&&saved[2]===count&&now-saved[3]<86400000)continue
      store.map.delete(key)
      store.map.set(key,[key,row.state,count,now])
      if(store.map.size>limit)store.map.delete(store.map.keys().next().value)
    }else if(!store.map.delete(key))continue
    store.dirty=true
  }
  if(store.dirty&&!store.timer){
    store.timer=setTimeout(()=>flush(store),1200)
    store.timer.unref?.()
  }
  return result
}
