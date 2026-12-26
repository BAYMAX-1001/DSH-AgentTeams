import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {fixture,item} from './dispatch-fixture.mjs'
import {sampleRequest,reviewSamples} from '../plugin/review-stats.js'
import {anonymousReview,deriveReview} from '../plugin/project-review.js'
import manifest from '../plugin/package.json' with {type:'json'}

const report=rows=>({rows,orphanCalls:0,orphanRuns:0})
const sample={kind:'dispatch',release:manifest.version,size:'single',category:'document',workers:1,observed:true,
  state:'done',verdict:'passed',firstVerdict:'passed',closure:'accepted',reminded:false,stops:0,misdispatches:0,
  partial:false,fee:2,elapsedMs:100}
const question=(key,text='排查私有订单')=>({key:'u:'+key,text,mine:true})
function setup(t){
  const f=fixture(t),bindingId=f.room.workspace.route('main').bindingId
  const record=id=>sampleRequest(f.room,f.main.session,{id,source:{kind:'user'}})
  const data={sessionId:'main',bindingId,team:f.team,group:[],projects:[]}
  const rows=(...ids)=>{
    const result=ids.map(id=>({kind:'dispatch',state:'done',key:'u:'+id,workers:1}))
    reviewSamples(f.db,data,result)
    return result
  }
  return {f,bindingId,data,record,rows}
}

test('120 only explicit linked human reminders count, once per request and separate from control clicks',t=>{
  const {record,data,rows}=setup(t)
  const ids=['a','b','c','d','e','f','g','h']
  for(const id of ids){record(id);data.group.push(question(id))}
  function add(id,text,anchor,attrs={}){
    data.group.push({...question(id,text),...anchor?{followup:{anchor:'u:'+anchor,state:'pending'}}:{},...attrs})
  }
  add('n','【追加 #0123456789】请催一下甲，尽快给我结果','a')
  add('nn','再催一下','a')
  add('q','这个问题进度怎么样了？','b')
  add('q2','请尽快处理','b',{deleted:true})
  add('q3','请尽快处理','b',{edited:true})
  add('q4','怎么还没完成？','b',{mine:false})
  add('q5','怎么还没完成？','b',{followup:{anchor:'u:b',state:'choose'}})
  add('o','快点')
  add('u','请解释如何催办','c')
  add('v','不用催了','d')
  add('w','这一步，能不能尽快完成','e')
  add('z','快一点')
  data.workflows=[{anchor:'u:f',turns:[{source:'u:z'}]}]
  data.projects=[{anchor:'u:g',receipt:{supplements:[{text:'麻烦催一下',status:'done'}]}},
    {anchor:'u:h',receipt:{supplements:[{text:'麻烦催一下',status:'cancelled'}]}}]
  const results=rows(...ids)
  assert.deepEqual(results.map(r=>r.reminded),[true,false,false,false,true,true,true,false])
  const preview=anonymousReview(report(results),true)
  const group=preview.segments[0]
  assert.equal(group.actions,0)
  assert.deepEqual(group.quality.reminders,{n:8,count:4,rate:0.5})
  assert.doesNotMatch(JSON.stringify(preview),/私有订单|催一下|0123456789|u:a|bindingId/u)
})

test('120 counts new repair dispatches during revocation only, independent of clock ties, other grants and restarts',async t=>{
  const {f,record,data,rows,bindingId}=setup(t)
  for(const id of ['a','b','x','y','z','w']){record(id);data.group.push(question(id))}
  const create=(source,anchor,binding=bindingId)=>f.db.sql("INSERT INTO group_addenda VALUES(?,?,?,'hash','repair',?,'[]','pending',NULL,NULL)",
    'main',binding,'u:'+source,'u:'+anchor)
  const update=(source,state,run=null,binding=bindingId)=>f.db.sql("UPDATE group_addenda SET state=?,nextRun=? WHERE session='main' AND binding=? AND source=?",
    state,run,binding,'u:'+source)
  create('x','a')
  update('x','held')
  update('x','cancelled')
  update('x','started','sensitive-new-run')
  update('x','started','sensitive-new-run')
  create('y','a')
  update('y','held')
  update('y','pending')
  update('y','started','permitted-run')
  create('z','b')
  update('z','started','already-started')
  update('z','cancelled','already-started')
  update('z','started','already-started')
  create('w','b','old')
  update('w','cancelled',null,'old')
  update('w','started','wrong-binding','old')
  await f.restart()
  const before=f.db.all('SELECT * FROM group_directive_events')
  const [a,b]=rows('a','b')
  assert.deepEqual([a.stops,a.misdispatches,b.stops,b.misdispatches],[2,1,1,0])
  const preview=anonymousReview(report([a,b]),true)
  assert.equal(preview.segments[0].quality.stops,3)
  assert.equal(preview.segments[0].quality.misdispatches,1)
  assert.doesNotMatch(JSON.stringify(preview),/sensitive|permitted|wrong-binding|already-started|hash/u)
  assert.deepEqual(f.db.all('SELECT * FROM group_directive_events'),before)
})

test('120 historical requests and edited or linked messages cannot become zero-incident samples on replay',t=>{
  const {f,record,data,rows,bindingId}=setup(t)
  f.db.sql("INSERT INTO group_review_baseline(session,binding,team,source,version) VALUES('main',?,?,'u:old',?)",
    bindingId,f.team,manifest.version)
  for(const id of ['old','edit','follow'])record(id)
  data.group=[question('old'),{...question('edit'),edited:true},{...question('follow'),followup:{anchor:'u:old'}}]
  const result=rows('old','edit','follow')
  assert.ok(result.every(r=>!r.observed))
  const preview=anonymousReview(report(result),true)
  for(const {quality} of preview.segments){
    assert.equal(quality.tracked,0)
    assert.equal(quality.reminders.rate,null)
    assert.equal(quality.firstPass.rate,null)
    assert.equal(quality.misdispatches,null)
    assert.equal(quality.unpriced.rate,null)
  }
})

test('120 first-pass verdict needs an actual first delivery and positive evidence, distinct from final closure',()=>{
  const measure=({ack,extra=[],source={},p={}}={})=>{
    const root={key:'u:a',time:1,mine:true,text:'交付',delivery80:ack}
    const projects=[...extra,{run:'a',anchor:'u:a',status:'done',dispatchState:'done',...p}]
    return deriveReview({sessionId:'s',projects,group:[root,{run:'a',kind:'reply',key:'m:1',time:2}]},
      [{type:'user/message',data:{id:'a',source:{kind:'user'}}},
        {type:'user/message',data:{id:'note',source:{kind:'agentteams-group-result',...source}}}],[],
      [{anchor:'u:a',message:'note'}]).rows[0]
  }
  const ack={closed:true,closedAt:8,revision:1}
  assert.equal(measure({ack}).firstVerdict,'passed')
  assert.equal(measure({ack:{...ack,revision:3}}).firstVerdict,'unknown')
  assert.equal(measure({ack:{closed:true,automatic:true}}).firstVerdict,'unknown')
  assert.equal(measure({ack,source:{summaryOnly:true}}).firstVerdict,'failed')
  assert.equal(measure({ack,p:{receipt:{op:'retry'}}}).firstVerdict,'unknown')
  const retry=measure({ack,extra:[{run:'before',anchor:'u:a',status:'done',execution:{leaderReview:{action:'rework',nextRun:'a'}}}]})
  assert.deepEqual([retry.verdict,retry.firstVerdict,retry.reworked],['passed','failed',true])
  const gap=measure({p:{summaryGap:'未核对',execution:{leaderReview:{action:'accept'}}}})
  assert.deepEqual([gap.verdict,gap.firstVerdict],['unknown','unknown'])
})

test('120 dashboards and anonymized exports preserve denominators, missing prices, estimates and sample boundaries',()=>{
  const rows=[sample,
    {...sample,reworked:true,reminded:true,firstVerdict:'failed',estimated:true,elapsedMs:300,fee:4},
    {...sample,state:'attention',verdict:'failed',firstVerdict:'failed',closure:null,costGap:'price',fee:null},
    {...sample,closure:'automatic',verdict:'unknown',firstVerdict:'unknown',partial:true,fee:null,costGap:'usage'},
    {...sample,state:'running',firstVerdict:'unknown',reminded:true},
    ...[{release:'0.111.1'},{category:'investigate'},{size:'complex'},{kind:'mention'}].map(x=>({...sample,...x}))]
  const input=report(rows),output=anonymousReview(input,true)
  const q=output.segments[0].quality
  assert.equal(output.segments.length,5)
  assert.equal(q.tracked,5)
  assert.deepEqual(q.firstPass,{n:3,count:1,rate:1/3})
  assert.deepEqual(q.rework,{n:4,count:1,rate:1/4})
  assert.deepEqual(q.reminders,{n:4,count:1,rate:1/4})
  assert.deepEqual(q.unpriced,{n:3,count:2,rate:2/3})
  assert.deepEqual(q.elapsed,{n:2,median:200,p95:300})
  assert.equal(q.meanFee,3)
  assert.equal(q.estimated,true)
  assert.equal(q.misdispatches,null)
  assert.equal(anonymousReview({...input,orphanCalls:1}).segments[0].quality.meanFee,null)
  assert.equal(anonymousReview(report([...rows,{...sample,fee:null}])).segments[0].quality.meanFee,null)
  const review=readFileSync(new URL('../frontend/manager/review.js',import.meta.url),'utf8')
  const view=runInNewContext(review+'\nReviewSegments115({data})',{data:output,useState:v=>[v===false?true:v,()=>{}],
    h:(tag,attrs,...children)=>children,box:(name,...children)=>children,btn:label=>label,hint:v=>v})
  const text=view.flat(Infinity).join(' ')
  assert.match(text,/首次交付合格率 33\.3%（1\/3）/u)
  assert.match(text,/人工催办率 25%（1\/4）/u)
  assert.match(text,/原账单未计价率 66\.7%（2\/3）/u)
  assert.match(text,/平均费用 含补估 ¥3\.00000/u)
})

test('120 same-session pinned urgency reaches the existing project review only through its original request',async t=>{
  const {f,record}=setup(t)
  f.user('root','排查订单缺失')
  record('root')
  const [job]=await f.send([item('只读分析原因')])
  await f.pending(1)
  await f.end('已分工')
  const code=(await f.room.sessionInfo('main')).group.find(m=>m.key==='u:root').issueCode
  f.user('extra','【追加 #'+code+'】请催一下，尽快给结果好吗？')
  f.room.group.followups.observe(f.main.session,f.events.at(-1).data)
  record('extra')
  await f.end('已收到提醒')
  await f.deliver(job,'基于订单数据核对了编号。')
  await f.end('汇总后确认有编号差异。')
  if(f.notices.at(-1)?.source.summaryOnly)await f.end('1. 订单编号不一致。\n2. 成员已给出排查结果。')
  const data=await f.room.sessionInfo('main',undefined,'work')
  const rows=data.review59.rows
  assert.equal(rows.find(r=>r.key==='u:root').reminded,true)
  assert.equal(rows.find(r=>r.key==='u:extra').observed,undefined)
  assert.equal(anonymousReview(data.review59).segments.find(s=>s.kind==='dispatch').quality.reminders.count,1,JSON.stringify(rows))
})
