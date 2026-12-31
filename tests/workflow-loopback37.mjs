import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createServer} from 'node:http'

export async function listenFixture(server,role){
  // The OS can allocate ports rejected by the HTTP client. Probe only the
  // fixture's own listener before launching Web or configuring the model.
  const first=Number(process.env[role==='model'?'WEB37_MODEL_PORT':'WEB37_WEB_PORT']??0)
  for(let i=0;i<10;i++){
    server.listen(i?0:first,'127.0.0.1')
    await once(server,'listening')
    const port=server.address().port
    try{
      const r=await fetch('http://127.0.0.1:'+port+'/health',{method:'HEAD',signal:AbortSignal.timeout(3000)})
      assert.equal(r.status,204)
      return port
    }catch(e){
      await new Promise(resolve=>server.close(resolve))
      if(e.cause?.message!=='bad port')throw e
      console.warn('Rejected fixture port',port)
    }
  }
  assert.fail('No usable fixture port')
}

export async function reserveWebPort(){
  const reserve=createServer((req,res)=>res.writeHead(204,{connection:'close'}).end())
  const port=await listenFixture(reserve,'web')
  await new Promise(done=>reserve.close(done))
  return port
}
