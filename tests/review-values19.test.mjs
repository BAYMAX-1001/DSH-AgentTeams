import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeShape} from '../plugin/merge-shape.js'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'

const file='src/orders.js'
const source=(items='items:[1]',body='return read().size;')=>
  'const label=1*2;\nconst config={limit:10};\n\n'+
  'const read=(id=0)=>({'+items+',size:1,meta:{v:1}});\n\n'+
  'function count(){'+body+'}\n'


async function check(t,{label,goal='保持订单总价为 10 元',base,x,y,method='write',reread=false}){
  const f=await mergeHost(t,{file,base}),wf=f.room.group.workflow
  const p=await f.call('group_plan',{op:'draft',goal,tasks:[
    {id:'A',member:'甲',task:'必须修改 '+file+' 第一处',writeScopes:[file]},
    {id:'B',member:'乙',task:'必须修改 '+file+' 第二处',writeScopes:[file]},
    {id:'C',member:'丙',task:'核对结果',after:['A','B']} ]})
  await f.pending(2)
  const [r,s]=['A','B'].map(n=>wf.runs(p.id).find(j=>j.node===n))
  const [a,b]=[r,s].map(f.agent)
  await f.ok(a,'read')
  await f.ok(b,'read')
  await f.ok(a,'edit',{old_string:x[0],new_string:x[1]})
  if(reread)await f.ok(b,'read')
  if(method==='write')await f.ok(b,'write',{content:base.replace(...y)})
  else await f.ok(b,'edit',{old_string:y[0],new_string:y[1]})
  assert.equal(f.text(),base.replace(...x).replace(...y))
  const business=()=>f.db.get('SELECT business FROM group_writer_targets WHERE run=?',s.run).business


 const run=txt=>new Function(txt+'\nreturn count();')()
 assert.equal(run(base),10)
 assert.equal(run(base.replace(...x)),10)
 assert.equal(run(base.replace(...y)),10)
 const actual=run(f.text())
 assert.equal(actual,0.1)
 const state=business(),sa=(await f.deliver(r,'已完成')).status,sb=(await f.deliver(s,'已完成')).status
 assert.ok(state&&state!=='passed',label)
 assert.equal(sa,'done')
 assert.notEqual(mergeShape(file,f.text()),'unrelated')
 await wf.wake('main');assert.equal(sb,'blocked');assert.equal(f.calls.length,2);assert.ok(!wf.runs(p.id).some(n=>n.node==='C'))
}
const x=["amount:1000,unit:'cent'","amount:10,unit:'yuan'"]
const y=["const q=read();return q.unit==='cent'?q.amount/100:q.amount;","return read().amount/100;"]

for(const [label,code] of [
 ['direct','function count(){'+y[0]+'}'],
 ['method','const price={amount(){'+y[0]+'}};\nfunction count(){return price.amount()}'],
 ['separate','function count(){return price(read())}\nfunction price(q){return q.unit==="cent"?q.amount/100:q.amount;}']
]){
 const base='function read(){return {'+x[0]+'};}\n\n'+code+'\n'
 const patch=label==='separate'?['return q.unit==="cent"?q.amount/100:q.amount;','return q.amount/100;']:y
 for(const method of ['write','edit'])for(const reread of [false,true]){
  test('numeric value '+label+' '+method+' '+reread,hostOptions,t=>check(t,{label,base,x,y:patch,method,reread}))
 }
}
