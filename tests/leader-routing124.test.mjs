import test from 'node:test'
import assert from 'node:assert/strict'
import {leaderRoute} from '../plugin/leader-routing.js'
import {fixture} from './dispatch-fixture.mjs'

test('routing suggestions use session policy and never issue a tool request',t=>{
  const f=fixture(t)
  f.user('A','请查一下导出的数据')
  assert.match(f.room.group.leaderContext(f.main.session),/单次调查/)
  assert.equal(f.calls.length,0)
  const decide=(text,options)=>leaderRoute(text,{policy:{autoPlan:true},...options})?.mode
  assert.equal(decide('这两项区别是什么'),'answer')
  assert.equal(decide('请甲和乙分别核对数据'),'collaborate')
  assert.equal(decide('先查找问题再修复'),'plan')
  assert.equal(decide('先查找问题再修复',{policy:{autoPlan:false}}),'collaborate')
  assert.equal(decide('先查找问题再修复',{policy:{progress:'qa',autoPlan:true}}),'collaborate')
  assert.equal(decide('先查找问题再修复',{hasWork:true}),'follow')
  assert.equal(decide('你亲自核对数据'),'answer')
  assert.equal(decide('请核对数据',{canSend:false}),'answer')
  assert.equal(decide('核对数据',{policy:{progress:'plan'}}),'plan')
  assert.equal(decide('“先查找问题再修复”是什么意思'),'answer')
})
