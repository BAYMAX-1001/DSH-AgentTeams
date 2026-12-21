import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item,parse} from './dispatch-fixture.mjs'

test('prioritise pending summaries without cancelling work or crossing user prompts',async t=>{
  const f=fixture(t)
  f.user('one','整理第一项')
  const [first]=await f.send([item('第一份')])
  f.user('two','整理第二项')
  const [second]=await f.send([item('第二份')])
  await f.pending(2)
  await f.act(second,'priority',{member:f.a,priority:'high'})
  await f.deliver(first,'原始交付一')
  await f.deliver(second,'原始交付二')
  assert.equal(f.notices.length,0)
  await f.end('已派发')
  assert.equal(parse(f.notices[0]).anchor,'u:two')
  assert.equal(parse(f.notices[0]).results[0].run,second.run)
  await f.end('第二项总结')
  assert.equal(parse(f.notices[1]).anchor,'u:one')
  await f.end('第一项总结')
  assert.equal(f.calls.length,2)
  assert.equal(f.notices.length,2)
})
