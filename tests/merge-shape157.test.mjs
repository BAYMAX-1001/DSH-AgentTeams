import test from 'node:test'
import assert from 'node:assert/strict'
import {missingMember} from '../plugin/merge-shape.js'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'

test('recognize definite field mismatches without executing application code',()=>{
  const check=(body,fields='rows:[]',arg='id')=>missingMember('orders.js',
    'const version=1\nexport function read(id){return {'+fields+'}}\nfunction count('+arg+'){'+body+'}',true,true)
  for(const body of ['return read().items.length','return read(id)["items"].length',
    'const row=read(1)\nreturn row.items[0]','const row=read();return row.items.length']){
    assert.equal(check(body),true)
    assert.equal(check(body,'items:null'),true)
    assert.equal(check(body,'items:[1]'),false)
    assert.equal(check(body,'...data'),undefined)
  }
  assert.equal(check('return read().items.length','rows:[]','read'),undefined)
  assert.equal(check('return read()[id].length'),undefined)
  assert.equal(check('return read().items?.length'),undefined)
  assert.equal(check('const row=read();row.items=[];return row.items.length'),undefined)
  assert.equal(check('return read().toString()'),false)
  assert.equal(check('return read().items','items:null'),false)
  assert.equal(check('return read().items.length','get items(){return []}'),undefined)
})

const file='src/orders.js'
for(const context of ['control','plain','const','local','param','array','bracket','null','unrelated'])for(const refresh of [false,true])for(const method of ['write','edit'])test('combined changes require matching return fields '+[context,refresh,method],hostOptions,async t=>{
 const goal='同步订单'
 const original=(context==='const'?'const version = 1;\n\n':context==='unrelated'?'function unrelated(x){ return x; }\n\n':'')+'function read('+(context==='param'?'id':'')+'){ return {items:[1],size:1}; }\n\nfunction count(){ return read().size; }\n'
 const f=await mergeHost(t,{file,base:original})
 const wf=f.room.group.workflow
 const p=await f.call('group_plan',{op:'draft',goal,tasks:[
 {id:'A',member:'甲',task:'必须修改 '+file+' 调整第一处',writeScopes:[file]},
 {id:'B',member:'乙',task:'必须修改 '+file+' 调整第二处',writeScopes:[file]},
 {id:'C',member:'丙',task:'核对结果',after:['A','B']}]})
 await f.pending(2)
 const [r,s]=['A','B'].map(n=>wf.runs(p.id).find(j=>j.node===n))
 const [a,b]=[r,s].map(f.agent)
 await f.ok(a,'read');await f.ok(b,'read')

 const x=['items:[1]',context==='control'?'items:[2]':context==='null'?'items:null':'rows:[1]']
 const y=['return read().size;',context==='local'?'const data = read(); return data.items.length;':context==='bracket'?"return read()['items'].length;":context==='array'?'return read().items[0];':'return read().items.length;']
 await f.ok(a,'edit',{old_string:x[0],new_string:x[1]})
 if(refresh)await f.ok(b,'read')
 method==='write'?await f.ok(b,'write',{content:original.replace(...y)}):await f.ok(b,'edit',{old_string:y[0],new_string:y[1]})
 const first=(await f.deliver(r,'已完成')).status,second=(await f.deliver(s,'已完成')).status
 await wf.wake('main')
 assert.equal(f.text(),original.replace(...x).replace(...y))
 assert.equal(first,'done')
 assert.equal(second,context==='control'?'done':'blocked')
 assert.equal(wf.runs(p.id).filter(n=>n.node==='C').length,context==='control'?1:0)
})
