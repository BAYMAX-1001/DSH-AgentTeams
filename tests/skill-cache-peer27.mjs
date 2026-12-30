import {readFileSync,writeFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {cacheSlot} from '../plugin/skill-cache-store.js'

// Each process uses its own SQLite connections. Only the synthetic integer
// publisher is a stub. Exit without cleanup to test the real OS/SQLite locks.
process.on('message',async ({base,rule,fault,hold=0})=>{
  const slot=cacheSlot(base,rule)
  const check=()=>{}
  try{
    const ticket=await slot.acquire(randomUUID(),undefined,check,{wait:15000})
    if(ticket.phase==='ready')return process.send({hit:true,value:+readFileSync(rule.path)})
    if(fault==='reserved')process.exit(71)
    const started=await slot.begin(ticket,undefined,check)
    if(fault==='started')process.exit(72)
    await delay(10)
    const result=await slot.publish(started,undefined,check,async()=>{
      if(hold)await delay(hold)
      const value=Number(readFileSync(rule.path))+1
      writeFileSync(rule.path,String(value))
      if(fault==='written')process.exit(73)
      return {isError:false,value}
    })
    if(fault==='saved')process.exit(74)
    process.send({hit:false,value:result.value})
  }catch(e){process.send({error:e.message,detail:e.code==='ERR_SQLITE_ERROR'?e.stack:undefined})}
})
process.send({ready:true})
