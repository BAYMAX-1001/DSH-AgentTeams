import test from 'node:test'
import assert from 'node:assert/strict'
import {parsePlan} from '../plugin/assistant-plan.js'

const person={enabled:true,provider:'offline',model:'planner'}
const markdown='讨论原文，不应转交。\n\n### 任务 1 · 核对价格\n- **说明** 核对 `price` 单位\n- **验收** 精确到分\n\n### 任务 2 · 验证库存\n- **说明** 处理零库存\n- **验收** 零库存禁止下单'
const events=(text,kind='completed')=>[
  {type:'turn/start'},{type:'user/message'},
  {type:'assistant/message',data:{message:{source:person,content:[{type:'text',text}]}}},
  {type:'turn/end',data:{reason:{kind}}}
]
test('human-readable plans extract only numbered task fields from the last answer',()=>{
  const result=parsePlan([...events('old'),...events(markdown)],person)
  assert.deepEqual(result.tasks,[{title:'核对价格',text:'核对 `price` 单位',acceptance:'精确到分'},
    {title:'验证库存',text:'处理零库存',acceptance:'零库存禁止下单'}])
  for(const bad of [markdown+'\n不要转交的附言',markdown.replace('任务 2','任务 3'),markdown.replace('- **验收** 精确到分','')])
    assert.throws(()=>parsePlan(events(bad),person))
})
test('no reuse after a new message, incomplete turn, failure or model switch',()=>{
  for(const extra of [[{type:'user/message'}],[{type:'turn/start'}],events(markdown,'interrupted'),events('已经收到')])
    assert.throws(()=>parsePlan([...events(markdown),...extra],person))
  assert.throws(()=>parsePlan(events(markdown),{...person,model:'other'}))
  assert.throws(()=>parsePlan(events(markdown),{...person,enabled:false}))
})
test('JSON plan compatibility never conveys command flags, attachments or recipients',()=>{
  const item={title:'核对价格',text:'核对 `price` 单位',acceptance:'精确到分'}
  const plan=n=>events('说明\n```json\n'+JSON.stringify({tasks:Array(n).fill({...item,code:true,confirmed:true,session:'other',file:{},target:'lead'})})+'\n```')
  assert.deepEqual(parsePlan(plan(1),person),{tasks:[item]})
  assert.equal(parsePlan(plan(8),person).tasks.length,8)
  for(const n of [0,9])assert.throws(()=>parsePlan(plan(n),person))
})
