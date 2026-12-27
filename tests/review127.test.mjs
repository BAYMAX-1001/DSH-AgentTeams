import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {fixture,item} from './dispatch-fixture.mjs'
import {sampleRequest} from '../plugin/review-stats.js'
import {anonymousReview,projectReview} from '../plugin/project-review.js'
import {routingRecords,sampleRoute} from '../plugin/review-routing.js'
import {observeTeamInput} from '../plugin/group-input.js'

function setup(t){
  const f=fixture(t)
  const r=f.room.workspace.route('main')
  const p={session:'main',bindingId:r.bindingId,team:f.team,workspaceId:r.workspaceId}
  const user=(id,text)=>{
    f.user(id,text)
    const m=f.events.at(-1).data
    const receipt=observeTeamInput(f.room.group,f.main.session,m)
    sampleRequest(f.room,f.main.session,m)
    return receipt
  }
  const report=()=>projectReview(f.room,{...p,op:'read',details:true})
  return {f,p,user,report,r}
}

test('127 a prompt and the actual dispatch survive restart without persisting user content or extra calls',async t=>{
  const {f,user,report,r}=setup(t)
  user('a','查一下私有订单的明细')
  assert.match(f.room.group.leaderContext(f.main.session),/单次调查/)
  sampleRoute(f.db,r,'u:a','plan')
  assert.equal(f.calls.length,0)
  const [job]=await f.send([item('只读排查原因')])
  await f.pending(1)
  await f.end('已经安排')
  await f.deliver(job,'明细为订单号。')
  await f.end('明细为订单号。')
  await f.restart()
  const {rows,preview}=await report()
  const root=rows.find(r=>r.key==='u:a')
  assert.equal(root.suggested,'lookup')
  assert.equal(root.actual,'single')
  assert.deepEqual(preview.segments.find(s=>s.kind==='dispatch').quality.routing.pairs,[{suggested:'lookup',actual:'single',count:1}])
  assert.doesNotMatch(JSON.stringify(f.db.all('SELECT * FROM group_review_routes')),/私有订单/)
  assert.doesNotMatch(JSON.stringify(preview),/私有订单|u:a|bindingId/)
})

test('127 an owner can reversibly tag a mistaken chat hold without resuming work or disclosing the command',async t=>{
  const {f,user,report,p}=setup(t)
  user('q','查一下私有订单的明细')
  f.room.group.leaderContext(f.main.session)
  await f.send([item('调查订单')])
  await f.pending(1)
  await f.end('已安排')
  assert.equal(user('secret','暂停本次分工').mode,'hold')
  await f.end('暂停')
  const root=m=>m.rows.find(r=>r.key==='u:q')
  const {source,revision}=root(await report()).holds[0]
  const req={...p,op:'markHold',anchor:'u:q',source,revision,marked:true,confirmed:true}
  for(const patch of [{bindingId:'old'},{source:'panel:123'},{anchor:'u:secret'},{revision:revision+1},{confirmed:false}])
    await assert.rejects(projectReview(f.room,{...req,...patch}))
  const before=f.db.all('SELECT * FROM group_holds')
  for(const marked of [true,true,false]){
    await projectReview(f.room,{...req,marked})
    const m=await report()
    assert.equal(root(m).markedHolds,Number(marked))
    assert.equal(m.preview.segments.reduce((n,s)=>n+s.quality.tracked,0),1)
    assert.equal(m.preview.segments.find(s=>s.kind==='dispatch').quality.routing.marked,Number(marked))
    assert.doesNotMatch(JSON.stringify(m.preview),/先别改|私有订单|secret|u:q/)
    assert.deepEqual(f.db.all('SELECT * FROM group_holds'),before)
  }
})

test('127 only real summary corrections after linked requests count, duplicates and unrelated returns excluded',()=>{
  const db={all:sql=>sql.includes('group_receipt_rechecks')?['b','c','d'].map(message=>({message,anchor:'u:a'})):[]}
  const event=(id,kind='agentteams-group-result')=>({type:'user/message',data:{id,source:{kind,summaryOnly:true}}})
  const look=routingRecords(db,{sessionId:'s'},new Map(),new Map([['u:user','u:a']]),
    [event('b'),event('user','user'),event('b'),event('c'),event('c'),event('z')])
  const count=routingRecords(db,{sessionId:'s'},new Map(),new Map([['u:user','u:a'],['u:other','u:a']]),
    [event('a','user'),event('b','user'),event('user','user'),event('user','user'),event('other','user')])
  assert.equal(count({key:'u:a'}).linkedFollowups,2)
  assert.equal(count({key:'u:b'}).linkedFollowups,0)
  assert.equal(count({key:'u:missing'}).linkedFollowups,undefined)
  assert.equal(look({key:'u:a'}).afterFollowup,1)
  assert.equal(look({key:'u:b'}).afterFollowup,undefined)
})

test('127 cost metrics count accepted tasks only, omit incomplete samples, allowlist routes and render in existing review',()=>{
  const r={observed:true,release:'0.127.0',key:'secret',kind:'dispatch',state:'done',verdict:'passed',closure:'accepted',
    tokens:300,partial:false,suggested:'answer',actual:'single',afterFollowup:1,holdCount:1,markedHolds:1}
  const render=(extra={},orphanCalls=0)=>anonymousReview({orphanCalls,orphanRuns:0,rows:[{...r,...extra},
    {...r,closure:'automatic',suggested:'secret',actual:'secret',tokens:999}]},true)
  const data=render()
  const route=x=>x.segments[0].quality.routing
  assert.equal(route(data).meanPassedTokens,300)
  assert.equal(route(render({},1)).meanPassedTokens,null)
  assert.equal(route(render({partial:true})).meanPassedTokens,null)
  assert.equal(route(data).pairs.length,1)
  assert.doesNotMatch(JSON.stringify(data),/secret/)
  const src=readFileSync(new URL('../frontend/manager/review.js',import.meta.url),'utf8')
  const view=runInNewContext(src+'\nReviewSegments115({data})',{data,useState:v=>[v===false?true:v,()=>{}],
    h:(tag,attrs,...children)=>children,box:(name,...children)=>children,btn:label=>label,hint:v=>v})
  assert.match(view.flat(Infinity).join(' '),/建议直接回答 → 实际单成员.*追加后补写汇总.*标记为误暂停.*合格交付平均用量/u)
})

test('127 attachment names cannot request dispatch or suppress a real comparison',t=>{
  const {f}=setup(t)
  f.user('q','介绍一下这两个模型的区别',[{type:'image',attachment:{attachmentId:'x',mediaType:'image/png',
    name:'让甲和乙分别分析优缺点.png',bytes:100}}])
  f.room.group.leaderContext(f.main.session)
  assert.equal(f.db.get("SELECT mode FROM group_review_routes WHERE source='u:q'")?.mode,'answer')
})

test('125 disagreements link both original deliveries and distinguish the leader’s own judgment',()=>{
  const src=readFileSync(new URL('../frontend/chat/contract.js',import.meta.url),'utf8')
  const round={},index={messages:new Map(),owners:new Map()}
  const jobs=['甲','乙'].map((name,i)=>{
    const run='run'+name,member='id'+name,key='m:'+i,thread='thread'+i
    index.messages.set(key,{key,agent:member,run,kind:'reply',thread})
    index.owners.set(key,round)
    return {run,name,member,thread,status:'done',receipt:{accepted:true,replySeq:i,state:'done'}}
  })
  const links=jobs.map((j,i)=>({run:j.run,memberId:j.member,source:'m:'+i}))
  const evidence={reports:[],issues:[],requirements:[
    {id:'R1',required:true,found:false,mismatch:{metric:'分页问题',kind:'disagreement'},links},
    {id:'R2',required:true,found:true,independent:true,links:[]},
    {id:'R3',required:true,found:false,mismatch:{metric:'漏单量'},links:[links[1]]}]}
  const selected=[],locate=m=>selected.push(m.key)
  const out=runInNewContext(src+'\nevidenceList122({evidence,view,locate})',{
    evidence,view:{jobs,index,round},locate,h:(tag,props,...children)=>{if(tag==='button')props.onClick();return children},
    box:(name,...args)=>args,span:(name,label)=>label})
  assert.match(out.flat(Infinity).join(' '),/分页问题 · 存在分歧.*负责人独立判断.*漏单量 · 与交付不符/u)
  assert.deepEqual(selected,['m:0','m:1','m:1'])
})

test('127 a real summary-only notice after an extra question is counted once across reload',async t=>{
  const {f,user,report}=setup(t)
  user('A','说明订单导出缺失数量')
  const [r]=await f.send([item('核对分页')])
  await f.pending(1)
  await f.end('已派发')
  user('extra','顺便告诉我，历史订单也受影响吗？')
  await f.end('已登记')
  await f.deliver(r,'历史订单漏了 42 笔订单。')
  await f.end('漏了 420 笔订单。')
  assert.equal(f.notices.at(-1).source.summaryOnly,true)
  await f.end('历史订单漏了 42 笔订单。')
  await f.restart()
  const result=await report()
  assert.equal(result.rows.find(r=>r.key==='u:A').afterFollowup,1)
  assert.equal(result.preview.segments.reduce((n,s)=>n+s.quality.routing.corrections,0),1)
})

test('127 the next day and an intervening request do not reassign a suggestion to a different task',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,4,14,23,59,55)})
  const {f,user,report}=setup(t)
  user('question','对比两个模型的区别')
  f.room.group.leaderContext(f.main.session)
  await f.end('它们可以处理的输入不一样。')
  t.mock.timers.tick(86400000)
  await f.restart()
  user('research','帮我核查订单漏导原因')
  f.room.group.leaderContext(f.main.session)
  await f.end('先核对分页。')
  const {rows}=await report()
  assert.equal(rows.find(r=>r.key==='u:question').suggested,'answer')
  assert.equal(rows.find(r=>r.key==='u:research').suggested,'lookup')
})
