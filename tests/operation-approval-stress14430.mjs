import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'
import {installPolicy} from '../plugin/policy.js'
import {observeTeamInput} from '../plugin/group-input.js'
for(const choice of [0,1,2,3])test('DSH simultaneous tool claims '+choice,async t=>{
  const f=fixture(t)
  installPolicy(f.ctx,f.db,f.flow.health)
  let asked=0
  f.ctx.get=name=>name==='userQuestions'?{ask:async({questions})=>{
    asked++
    assert.equal(questions.length,1)
    assert.equal(questions[0].question,'该操作涉及“提交、推送、发布、外发”，是否允许？')
    return {answers:[{id:questions[0].id,selected:[questions[0].options[choice].label]}]}
  }}:undefined
  for(let turn=0;turn<3;turn++){
    f.user('anchor'+turn,'修复问题编号 '+turn)
    observeTeamInput(f.room.group,f.main.session,f.events.at(-1).data,{warn:assert.fail})
    const calls=Array.from({length:32},(_,i)=>({agent:f.main,name:['git_commit','git_push','deploy','send_email'][i%4],
      arguments:i%4===2?{environment:'test'}:{},callId:'tool-'+turn+'-'+i,signal:new AbortController().signal}))
    const pre=await Promise.all(calls.map(c=>f.hooks['tools/pre-execute'](c,async()=>({kind:'allow'}))))
    const passed=calls.filter((c,i)=>pre[i].kind==='allow'&&!f.hooks.guard(c)).map(c=>c.name)
    assert.deepEqual(passed,choice===3?[]:['git_commit','git_push','deploy','send_email'])
    assert.equal(asked,choice===1||choice===2?1:turn+1)
    await f.end('测试结束')
  }
  assert.equal(f.db.all('SELECT * FROM group_publication_calls').length,choice===3?0:3)
  assert.equal(f.db.all('SELECT * FROM group_operation_uses').length,choice===3?0:9)
})
