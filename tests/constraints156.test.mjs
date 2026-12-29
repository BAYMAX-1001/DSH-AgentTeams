import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeRules,mergeVerdict} from '../plugin/merge-constraints.js'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'

const file='src/orders.js'
const data=(lo,hi)=>'const minQty = '+lo+';\n\nconst defaultQty = 30;\n\nconst maxQty = '+hi+';\n'
const forms=['minQty <= maxQty.','minQty <= maxQty (含边界)','minQty <= maxQty（例如下限1、上限80）','minQty 不得大于 maxQty']
const goal=body=>'业务约束：'+body

test('the same named comparison survives punctuation, comments and trailing examples in every instruction source',()=>{
  for(const body of [...forms,'minQty <= maxQty。','minQty <= maxQty(含边界)','minQty <= maxQty （含边界）',
    'minQty <= maxQty (例如 a <= b, b <= c)','minQty <= maxQty，例如 1 和 80','minQty <= maxQty 例如 high < low',
    'minQty <= maxQty // 注释中有 high < low','minQty <= maxQty，其他无需修改',
    '\nminQty <= maxQty','\r\n- minQty <= maxQty','\x60minQty\x60不能高于\x60maxQty\x60。',
    'minQty不得超过maxQty','minQty小于等于maxQty','minQty ≤ maxQty.']){
    const s=goal(body)
    for(const rules of [mergeRules(s),mergeRules('调整',[s]),mergeRules('调整',[],s)]){
      assert.equal(rules.length,1,s)
      assert.equal(mergeVerdict(rules,file,data(25,20)),'conflict',s)
      assert.equal(mergeVerdict(rules,file,data(25,25)),'passed',s)
      assert.equal(mergeVerdict(rules,'orders.json','{"minQty":10,"maxQty":20}'),'passed',s)
    }
  }
})

test('verbal operators preserve the direction, strictness and adjacent operands of a chain',()=>{
  for(const body of ['maxQty不得低于minQty','maxQty 不应小于 minQty','maxQty大于等于minQty']){
    const rules=mergeRules(goal(body))
    assert.equal(mergeVerdict(rules,file,data(21,20)),'conflict')
    assert.equal(mergeVerdict(rules,file,data(21,21)),'passed')
  }
  const rules=mergeRules(goal('minQty 不得大于 defaultQty 小于 maxQty.'))
  assert.equal(mergeVerdict(rules,file,data(30,31)),'passed')
  assert.equal(mergeVerdict(rules,file,data(31,41)),'conflict')
  assert.equal(mergeVerdict(rules,file,data(29,30)),'conflict')
})

test('examples, opt-outs and narrative references do not invent numeric requirements',()=>{
  for(const s of ['调整订单，核对原有业务约束','合并后必须执行测试','说明合并约束和注意事项','时间约束：今晚交付',
    '例如：minQty <= maxQty.','示例：业务约束 minQty <= maxQty','业务约束：例如 minQty <= maxQty',
    '业务约束：（示例 minQty <= maxQty）','示例：minQty <= maxQty，a <= b','可选业务约束：minQty <= maxQty','无需检查业务约束：minQty 不得大于 maxQty',
    '> 业务约束：minQty <= maxQty','讨论 API 不得超过 HTTP 请求时限','讨论 a > b 的写法']){
    assert.deepEqual(mergeRules(s),[],s)
    assert.deepEqual(mergeRules('修改',[],s),[],s)
  }
  const rules=mergeRules('调整页面',[],goal(forms[0]))
  assert.equal(mergeVerdict(rules,'page.json','{"total":10}'),'unrelated')
  assert.deepEqual(mergeRules('参考示例，'+goal(forms[0])),mergeRules(goal(forms[0])))
})

test('an explicit but unverifiable goal cannot be discarded or shortened to a simpler comparison',()=>{
  for(const body of ['minQty <= getMax()','minQty <= maxQty(coupon)','minQty <= maxQty.total',
    'minQty <= maxQty[0]','minQty <= maxQty + 5','minQty <= maxQty <=','minQty 不得大于 getMax()',
    'minQty <= maxQty .total','minQty <= maxQty?.total','- minQty <= maxQty',
    '按库存动态计算','minQty 应位于指定范围内']){
    const rules=mergeRules('同步数量',[],goal(body))
    assert.equal(mergeVerdict(rules,file,data(1,80)),'unknown',body)
  }
})

test('long ordinary text and repeated punctuation stay bounded',{timeout:3000},()=>{
  for(const s of ['x'.repeat(120000),'('.repeat(120000),'a > b 或者 '.repeat(10000),'业务'.repeat(60000)]){
    assert.deepEqual(mergeRules(s),[])
  }
  assert.deepEqual(mergeRules(goal('x <= '.repeat(10000)+'y')),[{unknown:true}])
})

for(const body of forms)for(const reread of [false,true])
test('a contradictory final range stops delivery and all downstream work '+[body,reread],hostOptions,async t=>{
  const f=await mergeHost(t,{file,base:data(1,80)})
  const wf=f.room.group.workflow
  const plan=await f.call('group_plan',{op:'draft',goal:goal(body),tasks:[
    {id:'A',member:'甲',task:'必须修改 '+file+' 调整下限',writeScopes:[file]},
    {id:'B',member:'乙',task:'必须修改 '+file+' 调整上限',writeScopes:[file]},
    {id:'C',member:'丙',task:'生成清单',after:['A','B']}]})
  await f.pending(2)
  const [a,b]=['A','B'].map(id=>wf.runs(plan.id).find(j=>j.node===id))
  const x=f.agent(a),y=f.agent(b)
  await f.ok(x,'read')
  await f.ok(y,'read')
  await f.ok(x,'edit',{old_string:'minQty = 1',new_string:'minQty = 25'})
  if(reread){
    assert.equal((await f.deliver(a,'完成')).status,'done')
    await f.ok(y,'read')
  }
  await f.ok(y,'edit',{old_string:'maxQty = 80',new_string:'maxQty = 20'})
  if(!reread)assert.equal((await f.deliver(a,'完成')).status,'done')
  assert.equal(f.text(),data(25,20))
  assert.equal((await f.deliver(b,'完成')).status,'blocked')
  assert.equal(f.room.group.control.summary('main',b.run).code,'merge_business')
  await Promise.all(Array.from({length:3},()=>wf.wake('main')))
  assert.equal(f.calls.length,2)
})
