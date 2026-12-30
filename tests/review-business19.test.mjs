import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeShape} from '../plugin/merge-shape.js'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'

const file='src/orders.js'
const source=(items='items:[1]',body='return read().size;')=>
  'const label=1*2;\nconst config={limit:10};\n\n'+
  'const read=(id=0)=>({'+items+',size:1,meta:{v:1}});\n\n'+
  'function count(){'+body+'}\n'


async function check(t,{label,goal='核对数量',base,x,y,method='write',reread=false}){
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

 const probe=txt=>{try{new Function(txt+'\nreturn count();')();return 'ok'}catch(e){return e.name}}
 assert.equal(probe(base.replace(...x)),'ok')
 assert.equal(probe(base.replace(...y)),'ok')
 const defect=probe(f.text())
 assert.equal(defect,'TypeError')
 const state=business(),sa=(await f.deliver(r,'已完成')).status,sb=(await f.deliver(s,'已完成')).status
 assert.ok(state&&state!=='passed',label)
 assert.equal(sa,'done')
 assert.notEqual(mergeShape(file,f.text()),'unrelated')
 await wf.wake('main')
 assert.equal(f.calls.length,2)
 assert.equal(sb,'blocked')
 assert.ok(!wf.runs(p.id).some(n=>n.node==='C'))
}
const change=['items:[1]','rows:[1]'],consume=['return read().size;','return read().items.length;']

const examples=[
 ['direct','return read().items.length;'],
 ['variable','const result=read();return result.items.length;'],
 ['nested','return {count:read().items.length};'],
 ['optional-call','return read()?.items.length;'],
 ['optional-arg','return read()?.items.map(x=>x*2);'],
 ['if','if(read())return read().items.length;return 0;'],
 ['for','let total=0;for(const item of read().items)total+=item;return total;'],
 ['callback','return [0].map(i=>read(i).items.length);'],
 ['switch','return read().items.length || 0;'],
 ['methods','return read().items.at(0).toString();'],
 ['computed','return read()["items"].length;'],
 ['chain','return read().items.filter(x=>x>0).length;'],
 ['helper','return countItems(read());','function countItems(data){return data.items.length;}\n'],
 ['global','return read().items.length;',null,'const count=()=>read().size;\n'],
 ['method','return read().items.length;',null,'const app={count(){return read().size;}};\nfunction count(){return app.count()}\n'],
 ['array-element','return read().items[0].toFixed(1);',null,null,['items:[1]','items:["1"]']],
 ['object','return read().items[0].id.length;',null,null,['items:[{id:"a"}]','items:[{key:"a"}]']],
 ['json','return JSON.stringify(read().items.length);']
]
for(const [label,body,helper,replace,diff] of examples)for(const reread of [false,true]){
 const x=diff||change
 let base=(helper||'')+source(x[0])
 if(replace)base=base.replace('function count(){return read().size;}\n',replace)
 const y=['return read().size;',body]
 if(label==='global')y.splice(0,2,'read().size','read().items.length')
 test(label+' '+reread,hostOptions,t=>check(t,{label,reread,base,x,y}))
}
