import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Store} from '../plugin/store.js'
import {Flow,plan} from '../plugin/flow.js'
import {handler} from '../plugin/index.js'

const models=['text','vision','other'].map(model=>({provider:'lab',model,efforts:[],image:model==='vision'}))
const image={mediaType:'image/png',data:'YWJj'}
function setup(t, request) {
  const dir=mkdtempSync(join(tmpdir(),'dsh-teams-'))
  const db=new Store(dir)
  const agent=(name,model)=>db.save({kind:'agent',name,model,provider:'lab'},models)
  const code=agent('code','text'),view=agent('view','vision')
  const add=label=>db.save({kind:'team',name:label,leader:code,members:[{id:code},{id:view}]},models)
  const team=add('dev')
  const flow=new Flow(db,{request})
  const find=id=>db.profiles().find(a=>a.id===id)
  t.after(async()=>{await flow.close();db.close();rmSync(dir,{recursive:true,force:true})})
  return {db,flow,code,view,team,find,add}
}
async function done(flow,id){await flow.active.get(id).job;return flow.db.detail(id)}
const echo=async(task,a,text,img)=>({text:a.name+':'+(img?'image':'text'),model:a.model,provider:a.provider})

test('single chats and team snapshots keep models when a shared agent is edited',async t=>{
  const {db,flow,code,team,find,add}=setup(t,echo)
  const t2=add('ops')
  const id=flow.start({owner:code,text:'first'},models)
  const original=find(code)
  db.save({...original,model:'other'},models)
  assert.throws(()=>db.save(original,models),/变更/)
  assert.equal((await done(flow,id)).messages.at(-1).model,'text')
  assert.equal((await done(flow,flow.start({thread:id,text:'continue'},models))).messages.at(-1).model,'text')
  for(const owner of [team,t2]) {
    const d=await done(flow,flow.start({owner,target:code,text:'test'},models))
    assert.equal(d.messages.at(-1).model,'other')
    assert.equal(d.snapshot.agents[1].model,'vision')
  }
})
test('rosters persist, member removal and team deletion preserve the agent and history',async t=>{
  const {db,flow,view,code,team,find}=setup(t,echo)
  const d=await done(flow,flow.start({owner:view,text:'read',image},models))
  assert.throws(()=>db.remove(find(view)),/移出/)
  db.save({...find(team),members:[{id:code}]},models)
  const db2=new Store(db.base)
  try {
    assert.equal(db2.profiles().find(p=>p.id===team).members.length,1)
    assert.equal(db2.detail(d.id).messages.at(-1).text,'view:image')
  } finally {db2.close()}
  db.remove(find(team))
  assert.ok(find(view) && find(code))
  assert.equal((await done(flow,flow.start({owner:view,text:'again'},models))).status,'done')
})
test('misconfigured models, image inputs, disabled members and nonmembers are rejected before dispatch',t=>{
  const {db,flow,view,code,team,find}=setup(t,echo)
  assert.throws(()=>flow.start({owner:code,text:'test',image},models),/图片/)
  assert.throws(()=>flow.start({owner:view,text:'test'},[]),/未在 DSH/)
  assert.throws(()=>flow.start({owner:team,target:'unknown',text:'test'},models),/指定成员/)
  assert.throws(()=>db.save({...find(code),vision:true},models),/图片/)
  db.save({...find(view),enabled:false},models)
  assert.throws(()=>flow.start({owner:team,text:'test'},models),/停用/)
  assert.equal(db.list().length,0)
  assert.equal(find(team).members.length,2)
})
test('reject invalid plans with cycles, outsiders and repeated workers',()=>{
  for (const tasks of [[{member:'a',after:['a']}],[{member:'outside'}],[{member:'a',task:'ok'},{member:'a'}]]) {
    assert.throws(()=>plan(JSON.stringify({tasks}),[{name:'a'},{name:'b'}]))
  }
})
test('only vision member receives picture, review can request one correction',async t=>{
  const calls=[]
  let review=0
  const {flow,team}=setup(t,async (task,a,text,img)=>{
    calls.push([a.name,!!img])
    if(a.name==='code')return {text:JSON.stringify({decision:review++?'accept':'revise',member:'view',answer:'反馈'})}
    return {text:'done'}
  })
  const result=await done(flow,flow.start({owner:team,text:'read',image},models))
  assert.equal(result.status,'done')
  assert.equal(review,2)
  assert.deepEqual(calls.filter(c=>c[1]),[['view',true]])
  assert.ok(result.messages.some(m=>m.phase==='返工'))
})
test('a running turn cannot be duplicated, stop is persisted',async t=>{
  const {flow,view}=setup(t,async(_task,_a,_text,_img,signal)=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason))))
  const id=flow.start({owner:view,text:'one'},models)
  assert.throws(()=>flow.start({thread:id,text:'two'},models),/运行/)
  flow.stop(id)
  assert.equal((await done(flow,id)).status,'interrupted')
})
test('owner and same-origin boundary',async()=>{
  let status
  const res={writeHead:s=>{status=s},end(){}}
  const gate=handler(()=>assert.fail('must reject'))
  await gate({},res,{principal:{kind:'guest'}})
  assert.equal(status,403)
  await gate({method:'POST',headers:{'content-type':'application/json','x-dsh-teams':'1','sec-fetch-site':'cross-site'}},res,{principal:{kind:'owner'}})
  assert.equal(status,403)
})
