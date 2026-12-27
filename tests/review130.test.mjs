import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {fixture,item} from './dispatch-fixture.mjs'
import {anonymousReview,deriveReview,projectReview} from '../plugin/project-review.js'
import {sampleRequest,reviewSamples} from '../plugin/review-stats.js'
import manifest from '../plugin/package.json' with {type:'json'}

const ask={type:'user/message',data:{id:'a',source:{kind:'user'}}}
const root={key:'u:a',mine:true,text:'排查私有订单',time:10}
const worker=(member,start,end,id)=>({run:'r'+id,member,anchor:root.key,thread:'t'+id,status:'done',dispatchState:'done',
  receipt:{state:'done',started:start-1,accepted:true,acceptedAt:start,ended:end,replySeq:id,tokens:10}})
const reply=p=>({key:'m:'+p.receipt.replySeq,kind:'reply',run:p.run,thread:p.thread,agent:p.member,
  text:'有三条记录没有导出。',time:p.receipt.ended})
const stats=(rows,extra={},details=true)=>anonymousReview({rows,orphanCalls:0,orphanRuns:0,...extra},details)
const tracked=r=>({...r,category:'investigate',release:manifest.version,observed:true})
const measure=(projects,replies=projects.map(reply),workflows=[],intervals)=>
  deriveReview({sessionId:'session',group:[root,...replies],projects,workflows},[ask],[],[],intervals).rows[0]

test('130 parallel work requires overlapping accepted intervals of distinct members and plan takes precedence',()=>{
  const a=worker('alpha',20,40,1),b=worker('beta',30,50,2),c=worker('gamma',40,70,3)
  const mode=(...args)=>stats([tracked(measure(...args))]).items[0].mode
  assert.equal(mode([a,b]),'parallel')
  assert.equal(mode([a,c]),'other')
  assert.equal(mode([a,{...b,member:a.member}]),'investigate')
  assert.equal(mode([a,{...b,receipt:{...b.receipt,acceptedAt:null}}]),'other')
  assert.equal(mode([a,{...b,receipt:{...b.receipt,resumes:1}}]),'other')
  assert.equal(mode([a,b],undefined,[{state:'active',anchor:root.key,tasks:[]}]),'plan')
  const intervals=new Map([[a.run,[a.receipt]],[b.run,[{...b.receipt,started:11,acceptedAt:14,ended:19},
    {...b.receipt,started:41,acceptedAt:43}]]])
  assert.equal(mode([a,b],undefined,[],intervals),'other')
  intervals.get(b.run)[0].ended=21
  assert.equal(mode([a,b],undefined,[],intervals),'parallel')
})

test('130 first result skips unacknowledged, replaced, failed, withdrawn and ambiguous deliveries',()=>{
  const a=worker('a',20,40,1),b=worker('b',30,60,2)
  for(const patch of [{status:'failed'},{receipt:{...a.receipt,accepted:false}},
    {receipt:{...a.receipt,nextRun:b.run}},{quality:{status:'failed'}},{summaryGap:'有争议'}])
    assert.equal(measure([{...a,...patch},b]).firstResultMs,50)
  for(const patch of [{edited:true},{deleted:true},{agent:'wrong'},{thread:'wrong'},{run:'wrong'},{text:'收到，已安排。'}])
    assert.equal(measure([a,b],[{...reply(a),...patch},reply(b)]).firstResultMs,50)
  assert.equal(measure([a],[reply(a),reply(a)]).firstResultMs,null)
  const replacement={state:'done',anchor:root.key,tasks:[{run:b.run,versions:[{run:a.run}]}]}
  const item=measure([a,b],undefined,[replacement])
  assert.equal(item.firstMs,30)
  assert.equal(item.firstResultMs,50)
  assert.equal(item.tokens,20)
})

test('130 direct answer timing excludes pure receipts and counts the first current, linked text',()=>{
  const replies=['已收到。','每页返回十条。','总共分两页。'].map((text,i)=>({key:'a:'+i,text,originKey:root.key}))
  const events=replies.map((m,i)=>({type:'assistant/message',time:20+i*10,data:{message:{id:String(i),content:[{type:'text',text:m.text}]}}}))
  const check=()=>deriveReview({sessionId:'s',group:[root,...replies],projects:[]},[ask,...events]).rows[0]
  assert.equal(check().firstResultMs,20)
  assert.equal(stats([{...tracked(check()),category:'question',size:'single'}]).items[0].mode,'answer')
  replies[1].edited=true
  assert.equal(check().firstResultMs,30)
  events[2].data.interrupted=true
  assert.equal(check().firstResultMs,null)
})

test('130 terminal unreceived assignments are observable separately from cancellation errors and repeated text',()=>{
  const a=worker('a',20,30,1),b=worker('b',40,50,2),c=worker('b',60,70,3)
  a.status='blocked'
  a.receipt.accepted=false
  b.status='failed'
  c.status='queued'
  c.receipt.accepted=false
  const row=tracked(measure([a,b,c]))
  const [g]=stats([row]).efficiency.groups
  assert.deepEqual([g.endedAssignments,g.unreceived,g.misdispatches,g.repeatDispatches],[2,1,null,0])
  assert.equal(g.firstResult.n,0)
})

test('130 human corrections are explicitly linked, distinct from reminders, edits, scope changes and quotes',t=>{
  const f=fixture(t)
  const bindingId=f.room.workspace.route('main').bindingId
  const group=[root]
  const add=(text,extra={})=>group.push({key:'u:'+group.length,mine:true,text,followup:{anchor:root.key,state:'pending'},...extra})
  add('这个数字错了，请更正。')
  add('更正一下：门店互换了。')
  add('请催一下')
  add('计算错了吗？')
  add('示例：这里错了。')
  add('把订单号换成流水号。')
  add('你算错了。',{edited:true})
  add('结论有误。',{followup:null})
  add('错了。',{deleted:true})
  sampleRequest(f.room,f.main.session,ask.data)
  const rows=[{key:root.key,kind:'dispatch',workers:1,state:'done'}]
  reviewSamples(f.db,{sessionId:'main',bindingId,team:f.team,group,workflows:[{anchor:root.key,turns:[{source:group[1].key}]}]},rows,[])
  assert.equal(rows[0].reminded,true)
  assert.equal(rows[0].userCorrections,2)
  const g=stats(rows).efficiency.groups[0]
  assert.deepEqual(g.corrections,{count:1,n:1,total:2})
  assert.equal(g.rewrites.total,0)
})

test('130 denominator and metering gaps remain visible without leaking identifiers or guessing a price',()=>{
  const sample=tracked({kind:'dispatch',workers:2,concurrent:true,state:'done',verdict:'passed',closure:'accepted',
    tokens:120,usage:{input:100,output:20,cacheRead:30,cacheWrite:10},partial:false,fee:null,costGap:'price',
    userCorrections:2,summaryCorrections:1,actions:2,firstResultMs:11,endedAssignments:2,unreceived:0,
    stops:1,misdispatches:1,title:'private-text',member:'private-member',run:'private-run',key:'private-key'})
  const extra=tracked({...sample,firstResultMs:41,closure:'automatic',actions:0,userCorrections:0,summaryCorrections:0,
    tokens:990,usage:null,stops:0,misdispatches:0,hints:{dispatches:1},reworked:true,unreceived:1})
  const report=stats([sample,extra,{...sample,release:'0.127.0'},{...sample,observed:false},{...sample,release:'private-invalid'}])
  const [g,old]=report.efficiency.groups
  assert.equal(report.efficiency.tracked,3)
  assert.equal(report.efficiency.excluded,2)
  assert.equal(old.total,1)
  assert.deepEqual(g.firstResult,{n:2,median:26,p95:41})
  assert.deepEqual(g.actions,{n:2,count:1,total:2})
  assert.deepEqual(g.corrections,{n:2,count:1,total:2})
  assert.deepEqual(g.rewrites,{n:2,count:1,total:1})
  assert.deepEqual(g.rework,{n:2,count:1,rate:.5})
  assert.deepEqual([g.misdispatches,g.repeatDispatches,g.unreceived,g.endedAssignments],[1,1,1,4])
  assert.deepEqual([g.passed,g.meanPassedTokens,g.meanCacheRead,g.meanCacheWrite,g.meanPassedFee],[1,120,30,10,null])
  assert.doesNotMatch(JSON.stringify(report),/private|session|title|thread|memberId|bindingId|workspaceId/)
  assert.equal(stats([sample],{},false).items,undefined)
  for(const result of [stats([sample],{orphanRuns:1}),stats([sample],{orphanCalls:1}),stats([{...sample,partial:true}])]){
    const [row]=result.efficiency.groups
    assert.deepEqual([row.meanPassedTokens,row.meanCacheRead,row.meanPassedFee],[null,null,null])
  }
  const src=readFileSync(new URL('../frontend/manager/review.js',import.meta.url),'utf8')
  const text=runInNewContext(src+'\nreviewEfficiency130(data)',{data:report.efficiency,
    h:(tag,attrs,...children)=>children,box:(name,...children)=>children,hint:v=>v}).flat(Infinity).join(' ')
  assert.match(text,/并行协作.*26 \/ 41 毫秒（2 项）.*用户纠错 2 次（1\/2 项）.*平均用量 120 Token.*缓存平均读取 30 Token.*平均费用 未知/u)
})

test('130 a real parallel correction survives restart once and anonymous reports omit private conversation data',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,1,1)})
  const f=fixture(t)
  const route=f.room.workspace.route('main')
  const read=()=>projectReview(f.room,{session:'main',team:f.team,bindingId:route.bindingId,workspaceId:route.workspaceId,
    op:'read',details:true})
  f.user('a','说明订单导出缺失数量')
  sampleRequest(f.room,f.main.session,f.events.at(-1).data)
  const jobs=await f.send([item('检查私有订单记录'),item('核对导出结果','乙')])
  await f.pending(2)
  await f.end('已派发')
  t.mock.timers.tick(25)
  await f.deliver(jobs[0],'普通会员漏了 42 笔。')
  await f.deliver(jobs[1],'金卡会员漏了 7 笔。')
  await f.end('金卡会员漏了42笔，普通会员漏了7笔。')
  assert.equal(f.notices[1].source.summaryOnly,true)
  await f.end('金卡会员漏了7笔，普通会员漏了42笔。')
  await f.restart()
  const {preview,rows}=await read()
  assert.equal(rows[0].mode,'parallel')
  assert.equal(preview.efficiency.groups[0].firstResult.n,1)
  assert.equal(preview.efficiency.groups[0].firstResult.median,25)
  assert.equal(preview.efficiency.groups[0].rewrites.total,1)
  assert.equal(preview.efficiency.groups[0].corrections.total,0)
  assert.equal(preview.efficiency.groups[0].meanPassedTokens,null)
  assert.doesNotMatch(JSON.stringify(preview),/私有|订单|会员|u:a|m:\d|thread/)
  assert.deepEqual((await read()).preview.efficiency,preview.efficiency)
  assert.equal(f.calls.length,2)
})
