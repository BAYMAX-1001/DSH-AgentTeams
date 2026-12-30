import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeShape} from '../plugin/merge-shape.js'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'

const file='src/orders.js'
const source=(items='items:[1]',body='return read().size;',meta='meta:{v:1,sub:{v:2}}')=>
  'const label=1*2;\nconst config={limit:10};\n\n'+
  'const read=(id=0)=>({'+items+',size:1,'+meta+'});\n\n'+
  'function count(){'+body+'}\n'
const status=(items,expr,meta)=>mergeShape(file,source(items,'return '+expr+';',meta))
const pad=n=>('// '+'p'.repeat(999)+'\n').repeat(Math.floor(n/1003))+' '.repeat(n%1003)

test('shape analysis covers the full merge window and dense declarations',()=>{
  for(const [items,expected] of [['rows:[1]','member'],['items:[2]','passed']]){
    const text=source(items,'return read().items.length;')
    for(const n of [131072,131073,300000,1048576]){
      const padding=pad(n-text.length)
      assert.equal(mergeShape(file,text+padding),expected)
      assert.equal(mergeShape(file,padding+text),expected)
    }
    assert.equal(mergeShape(file,'var extra=1;\n'.repeat(20000)+text),expected)
    assert.equal(mergeShape(file,text+pad(1048577-text.length)),'unknown')
  }
})

test('nested literal keys, bracket members and primitive methods are checked at the access site',()=>{
  for(const expr of ['read().meta.sub.v','read()["meta"]["sub"].v','((read()).meta.sub).v']){
    assert.equal(status('items:[1]',expr,'meta:{v:1}'),'member')
    assert.equal(status('items:[1]',expr,'meta:{sub:null}'),'member')
    assert.equal(status('items:[1]',expr,'meta:{sub:{v:1}}'),'passed')
    assert.equal(status('items:[1]',expr,'meta:{...state}'),'unknown')
  }
  for(const expr of ['read().items.map(x=>x*2)','read().items.reduce((a,b)=>a+b,0)','read().items.length']){
    for(const items of ['items:42','items:false','items:null','items:{}'])assert.equal(status(items,expr),'member')
    assert.equal(status('items:[1]',expr),'passed')
  }
  assert.equal(status('items:{map:42}','read().items.map(x=>x)'),'member')
  assert.equal(status('items:42','read().items.toFixed(2)'),'passed')
  assert.equal(status('items:"ok"','read().items.length'),'passed')
  assert.equal(status('items:[1]','read().items[0]'),'passed')
  assert.equal(status('items:[1]','read().meta.sub?.v','meta:{}'),'unrelated')
  assert.equal(status('items:[1]','read().meta[dynamic].v'),'unknown')
  assert.equal(status('items:[1]','read().items.length','meta:{...state}'),'passed')
  const deep='meta:'+'{sub:'.repeat(80)+'{}'+'}'.repeat(80)
  assert.equal(status('items:[]','read().meta'+'.sub'.repeat(80)+'.v',deep),'unknown')
})

test('template interpolations are code but their escaped markers, text, strings and comments are opaque',()=>{
  for(const expr of [
    '`rows=${read().items.length}`','`${read().size} ${read().items.length}`',
    '`outer ${`inner ${read().items.length}`}`','`html ${/* } */ read()["items"].length}`'
  ]){
    assert.equal(status('rows:[]',expr),'member')
    assert.equal(status('items:[1]',expr),'passed')
  }
  for(const expr of ['`read().items.length`','`\\${read().items.length}`','`${"read().items.length"}`',
    '"${read().items.length}"','0 /* `${read().items.length}` */']){
    assert.equal(status('rows:[]',expr),'unrelated')
  }
  assert.equal(mergeShape(file,source('rows:[]','const {items:a}=read();return `${a.length}`;')),'member')
})

const rename=['items:[1]','rows:[1]']
const cases=[
  ['length',rename,'read().items.length','member',131073],
  ['large',rename,'read().items.length','member',300000],
  ['nested',['meta:{v:1,sub:{v:2}}','meta:{v:1}'],'read().meta.sub.v','member'],
  ['numeric',['items:[1]','items:42'],'read().items.map(x=>x*2)','member'],
  ['template',rename,'`rows=${read().items.length}`','member'],
  ['repaired',['items:[1]','items:42'],'read().items.map(x=>x)','member'],
  ['reverse',rename,'`rows=${read().items.length}`','member',300000],
  ['dynamic',['meta:{v:1,sub:{v:2}}','meta:{v:1}'],'read().meta[field].v','unknown'],
  ['compatible',['items:[1]','items:[2]'],'`rows=${read().items.length}`',null,300000],
  ['optional',rename,'read().items?.length',null],
  ['template text',rename,'`read().items.length`',null],
  ['unrelated',['label=1','label=2'],'read().meta[field].v',null,300000],
  ['preexisting',['label=1','label=2'],'read().items.length',null]
]
for(const reread of [false,true])for(const [name,first,expr,expected,n] of cases)
test('two writers, '+name+', reread='+reread,hostOptions,async t=>{
  const second=['return read().size;','return '+expr+';']
  const [x,y]=name==='reverse'?[second,first]:[first,second]
  const size=source().replace(...first).replace(...second).length
  const unrelated=name==='preexisting'?'function other(){return read().missing.length}\n':''
  const base=source()+(n?pad(n-size):unrelated)
  const f=await mergeHost(t,{file,base}),wf=f.room.group.workflow
  const plan=await f.call('group_plan',{op:'draft',goal:'核对数量',tasks:[
    {id:'A',member:'甲',task:'必须修改 '+file+' 第一处',writeScopes:[file]},
    {id:'B',member:'乙',task:'必须修改 '+file+' 第二处',writeScopes:[file]},
    {id:'C',member:'丙',task:'核对结果',after:['A','B']} ]})
  await f.pending(2)
  const [r,s]=['A','B'].map(node=>wf.runs(plan.id).find(j=>j.node===node))
  const [a,b]=[r,s].map(f.agent)
  await f.ok(a,'read')
  await f.ok(b,'read')
  await f.ok(a,'edit',{old_string:x[0],new_string:x[1]})
  if(reread)await f.ok(b,'read')
  if(name==='reverse')await f.ok(b,'edit',{old_string:y[0],new_string:y[1]})
  else await f.ok(b,'write',{content:base.replace(...y)})
  assert.equal(f.text(),base.replace(...first).replace(...second))
  const business=()=>f.db.get('SELECT business FROM group_writer_targets WHERE run=?',s.run).business
  assert.equal(business(),expected)
  await f.ok(b,'read')
  assert.equal(business(),expected)
  if(name==='repaired'){
    await f.ok(b,'edit',{old_string:expr,new_string:'read().items.toFixed(2)'})
    assert.equal(business(),'passed')
  }
  const blocked=!!expected&&name!=='repaired'
  assert.equal((await f.deliver(r,'已完成')).status,'done')
  assert.equal((await f.deliver(s,'已完成')).status,blocked?'blocked':'done')
  if(blocked)assert.equal(f.room.group.control.summary('main',s.run).code,'merge_business')
  await wf.wake('main')
  assert.equal(wf.runs(plan.id).filter(j=>j.node==='C').length,blocked?0:1)
})
