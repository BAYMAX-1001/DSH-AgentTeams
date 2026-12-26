import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {writeFileSync} from 'node:fs'
import {fixture} from './dispatch-fixture.mjs'
import {fileVeto} from '../plugin/policy.js'
import {readStamp,unchangedReads} from '../plugin/read-proof.js'
import {DshRuntime} from '../plugin/runtime.js'

test('provider catalog handles asynchronous envelopes, coalesces concurrent work and never caches revocations',async()=>{
  let queries=0,online=true
  const rt=new DshRuntime({llm:{
    async listProviders(){queries++;return {items:[null,{id:'p'}]}},
    async listModels(){return online?[{id:'a'},null]:[]},
    async resolveModelInfo(){return {reasoning:{efforts:['medium',{id:'high'}]},inputModalities:['image']}}
  }},{})
  const [one,two]=await Promise.all([rt.catalog(),rt.catalog()])
  assert.equal(queries,1)
  one[0].efforts[0].id='modified'
  assert.equal(two[0].efforts[0].id,'medium')
  assert.equal(two[0].image,true)
  online=false
  assert.deepEqual(await rt.catalog(),[])
  assert.equal(queries,2)
})
test('long tasks verify more than 64 repeated reads without treating stale or partial evidence as a match',t=>{
  const {path}=fixture(t),file=join(path,'scope.md')
  writeFileSync(file,'same')
  const args={path:'scope.md'},stamp=readStamp(path,args,fileVeto)
  const db={all:()=>Array.from({length:100},()=>({request:'r',name:'read',stamp}))}
  const events=[{type:'user/message',data:{source:{kind:'user',rpcId:'r'}}},
    ...db.all().map(()=>({type:'tool/call',data:{name:'read',arguments:JSON.stringify(args)}}))]
  assert.equal(unchangedReads(db,'run',path,events,fileVeto),true)
  assert.equal(unchangedReads(db,'run',path,events.slice(0,-1),fileVeto),false)
  writeFileSync(file,'different')
  assert.equal(unchangedReads(db,'run',path,events,fileVeto),false)
})
