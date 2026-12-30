import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'

const request='请让甲完成订单导出，让乙检查库存对账。'

import {host} from './compaction-host.mjs'
const lines=['订单导出和库存对账均已派发。','已分给甲和乙，分别处理订单导出和库存对账。','订单导出我已经安排给甲了，库存对账也安排给乙了。','订单导出已交给甲，库存对账也交给了乙。','甲负责订单导出，乙负责库存对账，均已派单。','已分别委托甲做订单导出和乙做库存对账。']
for(const rounds of [0,4])for(const text of lines)for(const mode of ['none','one','both'])
test('compound dispatch · '+rounds+' · '+mode+' · '+text,async t=>{
  const f=fixture(t)
  f.user('q',request)
  const tasks=[item('订单导出'),item('库存对账','乙')].slice(0,mode==='both'?2:mode==='none'?0:1)
  const jobs=tasks.length?await f.send(tasks):[]
  await f.pending(jobs.length)
  if(rounds){const h=await host(t,{f}); for(let i=0;i<rounds;i++){if(i)h.chunks();assert.ok(await h.compact())} h.sync()}
  await f.end(text)
  const answer=(await f.room.sessionInfo('main')).group.find(m=>m.key.startsWith('a:'))
  assert.equal(answer.text,text)
  assert.equal(answer.dispatchCheck?.state,({none:'missing',one:'partial'})[mode])
  if(answer.dispatchCheck)assert.doesNotMatch(answer.dispatchCheck.detail,/PRIVATE|订单导出|库存对账|[0-9a-f-]{32}/u)
  assert.equal(f.calls.length,tasks.length)
  assert.equal(f.db.get('SELECT count(*) n FROM group_dispatches').n,tasks.length)
})
