import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeShape} from '../plugin/merge-shape.js'
import {mergeRules,mergeVerdict} from '../plugin/merge-constraints.js'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'

const file='src/orders.js'
const source=(items='items:[1]',body='return read().size;')=>
  'const label=1*2;\nconst config={limit:10};\n\n'+
  'const read=(id=0)=>({'+items+',size:1,meta:{v:1}});\n\n'+
  'function count(){'+body+'}\n'

test('literal return fields are checked through aliases, destructuring, grouping and arrow functions',()=>{
  for(const body of [
    'let row=read();return row.items.length;', 'var row=(read());return (row.items).length;',
    'const {items}=read();return items.length;', 'const {items:list}=read();return list.length;',
    'return ((read()).items).length;', 'return read()?.items.length;',
    'return "总数" + read(0).items.length;', 'return read()["items"].length+1;'
  ]){
    assert.equal(mergeShape(file,source('rows:[]',body)),'member',body)
    assert.equal(mergeShape(file,source('items:null',body)),'member',body)
    assert.equal(mergeShape(file,source('items:[1]',body)),'passed',body)
  }
  const consumer='const count=()=>read().items.length;'
  const text='export function read(id=0){return {rows:[],nested:{n:1}}}\n'+consumer
  assert.equal(mergeShape(file,text),'member')
  assert.equal(mergeShape(file,text.replace('rows','items')),'passed')
  assert.equal(mergeShape(file,text.replace('items.length','items?.length')),'unrelated')
  assert.equal(mergeShape(file,'/* '+text+' */'),'unrelated')
  assert.equal(mergeShape(file,JSON.stringify(text)),'unrelated')
  assert.equal(mergeShape('doc.md',text),'unrelated')
})

test('an opaque second call must not inherit a passing result from another function',()=>{
  const extra='function other(){return read().size}'
  for(const body of ['return read()[field].length;', 'const row=read();convert(row);return row.items.length;']){
    const text=source('rows:[]',body)+extra
    assert.equal(mergeShape(file,text),'unknown')
    assert.equal(mergeShape(file,text,()=>false),'passed')
  }
  assert.equal(mergeShape(file,source('...state','return read().items.length;')),'unknown')
  assert.equal(mergeShape(file,source('rows:[]','return read().items.length;')
    .replace('count()','count(read)')),'unrelated')
})

const prefix='业务约束：minQty <= defaultQty'
const limits=(value,top)=>'const minQty = 1;\n\nconst defaultQty = '+value+';\n\nconst maxQty = '+top+';\n'
const suffixes=['，例如 1 <= 30，defaultQty <= maxQty','，默认值 defaultQty 至多为 maxQty',
  '，defaultQty 上限为 maxQty','；defaultQty 应在 maxQty 以内','，defaultQty 必须在 maxQty 之内',
  '，maxQty 的下限是 defaultQty','，maxQty 至少为 defaultQty','，defaultQty 严禁超过 maxQty']
const unresolved=['，默认值以 maxQty 为上限','，例如 1 <= 30，defaultQty 上限为 getMax()',
  '，defaultQty 上限为 maxQty.total','；defaultQty 应在指定区间内','，例如 1 和 30，默认值以 maxQty 为上限']
test('a second bound after a sample or punctuation is verified in every instruction source',()=>{
  for(const suffix of [...suffixes,...unresolved]){
    const goal=prefix+suffix,shared=mergeRules('调整',[],goal)
    for(const rules of [mergeRules(goal),mergeRules('调整',[goal]),shared]){
      const opaque=unresolved.includes(suffix)
      assert.equal(mergeVerdict(rules,file,limits(70,50)),opaque?'unknown':'conflict',goal)
      assert.equal(mergeVerdict(rules,file,limits(50,50)),opaque?'unknown':'passed',goal)
      assert.equal(mergeVerdict(rules,file,limits(0,50)),'conflict',goal)
    }
    assert.equal(mergeVerdict(shared,'unrelated.json','{"total":1}'),'unrelated',goal)
  }
  for(const note of ['，例如 a <= b，b <= c','，无需调整 defaultQty 上限','，可选 defaultQty 上限为 maxQty'])
    assert.deepEqual(mergeRules(prefix+note),mergeRules(prefix))
})

async function check(t,{goal='核对数量',base,x,y,method,reread,expected,repair,first='done'}){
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
  assert.equal(business(),expected)
  await f.ok(b,'read')
  assert.equal(business(),expected)
  if(repair){
    await f.ok(b,'edit',{old_string:repair[0],new_string:repair[1]})
    assert.equal(business(),'passed')
  }
  const ok=!!repair||expected===null||expected==='passed'
  assert.equal((await f.deliver(r,'已完成')).status,first)
  assert.equal((await f.deliver(s,'已完成')).status,ok?'done':'blocked')
  if(!ok)assert.equal(f.room.group.control.summary('main',s.run).code,'merge_business')
  await wf.wake('main')
  assert.equal(wf.runs(p.id).filter(n=>n.node==='C').length,Number(ok))
}

const x=['items:[1]','rows:[1]'],y=['return read().size;','const {items}=read();return items.length;']
const opaque=['return read().size;','return read()[field].length;']
for(const reread of [false,true])for(const method of ['write','edit']){
  for(const [name,options] of Object.entries({
    missing:{x,y,expected:'member'},
    reverse:{x:opaque,y:x,expected:'unknown'},
    compatible:{x:['items:[1]','items:[2]'],y,expected:null},
    unrelated:{x:['label=1','label=2'],y:opaque,expected:null},
    repaired:{x,y:opaque,expected:'unknown',repair:['[field]','.rows']}
  }))test('delivery rechecks related object and call edits '+[name,reread,method],hostOptions,t=>
    check(t,{base:source(),method,reread,...options}))
}
for(const reread of [false,true])for(const suffix of [...suffixes.slice(0,4),unresolved[0]])
  test('the second range condition gates dependent work '+[suffix,reread],hostOptions,t=>
    check(t,{base:limits(30,80),goal:prefix+suffix,method:'write',reread,
      x:['defaultQty = 30','defaultQty = 70'],y:['maxQty = 80','maxQty = 50'],
      expected:unresolved.includes(suffix)?'unknown':'conflict',first:unresolved.includes(suffix)?'blocked':'done'}))
