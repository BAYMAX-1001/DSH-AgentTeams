import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeRules,mergeVerdict} from '../plugin/merge-constraints.js'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'

const prefix='业务约束：minQty <= defaultQty'
const suffixes=[
  ' 且 defaultQty 不可超过 maxQty',' 且 defaultQty 不允许超过 maxQty',
  '（例如 1 和 30），defaultQty <= maxQty','，且 defaultQty 应小于等于 maxQty',
  '，且 defaultQty 不可大于 maxQty','，defaultQty 不得超出 maxQty',
  '，业务约束：defaultQty 不可超过 maxQty',
  ' (for example low < high, a > b), maxQty 不允许低于 defaultQty',
  '（示例：a < b，b < c）同时 defaultQty 不超出 maxQty',
  ' 并且 maxQty 必须大于等于 defaultQty','，defaultQty 不得超过 maxQty',
  '，defaultQty 不能超过 maxQty'
]
const verdict=(rules,minQty,defaultQty,maxQty)=>
  mergeVerdict(rules,'orders.json',JSON.stringify({minQty,defaultQty,maxQty}))

test('both bounds apply to named operands in a goal, a task or an acceptance criterion',()=>{
  for(const suffix of suffixes){
    const s=prefix+suffix
    for(const rules of [mergeRules(s),mergeRules('调整',[s]),mergeRules('调整',[],s)]){
      assert.equal(rules.length,2,s)
      assert.equal(verdict(rules,1,70,50),'conflict',s)
      assert.equal(verdict(rules,60,50,70),'conflict',s)
      assert.equal(verdict(rules,50,50,50),'passed',s)
    }
    assert.equal(mergeVerdict(mergeRules('调整',[],s),'other.json','{"amount":42}'),'unrelated',s)
  }
})

test('an ambiguous second bound requires review even when the first bound passed',()=>{
  for(const clause of ['defaultQty 不允许超过 getMax()','defaultQty 应位于指定范围内',
    'defaultQty <= maxQty + 1','defaultQty 不可超过 maxQty.total','defaultQty 按库存动态计算']){
    const rules=mergeRules('调整',[],prefix+'，且 '+clause)
    assert.equal(verdict(rules,1,30,80),'unknown',clause)
  }
  const strict=mergeRules(prefix+' 且 defaultQty 必须小于 maxQty')
  assert.equal(verdict(strict,1,30,30),'conflict')
  assert.equal(verdict(strict,1,30,31),'passed')
  assert.deepEqual(mergeRules(prefix+'，例如 a <= b，b <= c'),mergeRules(prefix))
  assert.deepEqual(mergeRules(prefix+'，可选 defaultQty 不允许超过 maxQty'),mergeRules(prefix))
})

const file='src/orders.js'
const base='const minQty = 1;\n\nconst defaultQty = 30;\n\nconst maxQty = 80;\n'
for(const suffix of suffixes.slice(0,6))for(const reread of [false,true])
test('concurrent edits violate the second bound, block delivery and stop dependent work '+[suffix,reread],hostOptions,async t=>{
  const f=await mergeHost(t,{file,base})
  const wf=f.room.group.workflow
  const p=await f.call('group_plan',{op:'draft',goal:prefix+suffix,tasks:[
    {id:'A',member:'甲',task:'必须修改 '+file+' 调整第一处',writeScopes:[file]},
    {id:'B',member:'乙',task:'必须修改 '+file+' 调整第二处',writeScopes:[file]},
    {id:'C',member:'丙',task:'核对结果',after:['A','B']} ]})
  await f.pending(2)
  const [r,s]=['A','B'].map(n=>wf.runs(p.id).find(j=>j.node===n))
  const [a,b]=[r,s].map(f.agent)
  await f.ok(a,'read')
  await f.ok(b,'read')
  await f.ok(a,'edit',{old_string:'defaultQty = 30',new_string:'defaultQty = 70'})
  if(reread)await f.ok(b,'read')
  await f.ok(b,'write',{content:base.replace('maxQty = 80','maxQty = 50')})
  assert.equal((await f.deliver(r,'已完成')).status,'done')
  assert.equal((await f.deliver(s,'已完成')).status,'blocked')
  assert.equal(f.room.group.control.summary('main',s.run).code,'merge_business')
  await wf.wake('main')
  assert.equal(f.text(),base.replace('defaultQty = 30','defaultQty = 70').replace('maxQty = 80','maxQty = 50'))
  assert.equal(wf.runs(p.id).some(n=>n.node==='C'),false)
})
